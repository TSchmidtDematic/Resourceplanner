from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app.core.config import settings
from app.db.database import Base, engine, get_db, SessionLocal
from app.core.deps import get_current_user
from app.models.models import PSPTemplate, MachineCategory
from app.api.endpoints import (
    master_data, employees, equipment, projects,
    dashboard, bookings, gantt, absences, holidays, school_holidays, auth, reports, backup,
)

Base.metadata.create_all(bind=engine)


def _add_column(table: str, column_ddl: str) -> bool:
    """Fügt per ALTER TABLE eine Spalte hinzu, falls sie noch fehlt (einfache
    Alternative zu echten Migrationen für dieses kleine SQLite-Tool).
    Gibt True zurück, wenn die Spalte neu angelegt wurde. Nur den erwarteten
    "Spalte existiert bereits"-Fehler abfangen — alle anderen Fehler (z. B.
    Tabelle fehlt, Tippfehler in der DDL) sollen den Start sichtbar
    fehlschlagen lassen statt sie stillschweigend zu verschlucken."""
    with engine.connect() as conn:
        try:
            conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column_ddl}"))
            conn.commit()
            return True
        except OperationalError as e:
            if "duplicate column name" in str(e).lower():
                return False
            raise


_add_column("employees", "password_hash VARCHAR(200)")

# Replace travel_start_date/travel_end_date with travel_out/travel_back booleans
_add_column("bookings", "travel_out BOOLEAN DEFAULT 0")
_add_column("bookings", "travel_back BOOLEAN DEFAULT 0")

# Replace commissioning_hours_per_day with hours_per_day + add reduced_day_off
if _add_column("employees", "hours_per_day FLOAT DEFAULT 10.0"):
    with engine.connect() as conn:
        conn.execute(text(
            "UPDATE employees SET hours_per_day = commissioning_hours_per_day "
            "WHERE commissioning_hours_per_day IS NOT NULL"
        ))
        conn.commit()
_add_column("employees", "reduced_day_off INTEGER")

# Move budget_hours from Project to PSPElement (per-element instead of per-project)
_add_column("psp_elements", "budget_hours FLOAT")

# Ausrüstung einem Projekt zuordnen können
_add_column("equipment", "assigned_project_id INTEGER")

# LAM-Typ (Lastaufnahmemittel) einem Projekt zuordnen können
_add_column("projects", "load_handling_device_id INTEGER")

# Büro/Baustelle je Buchung — steuert Produktivität und Überstundenquote
_add_column("bookings", "work_location VARCHAR(10) DEFAULT 'OFFICE'")

# Bundesland je Mitarbeiter (für landesspezifische Feiertage)
_add_column("employees", "german_state VARCHAR(2)")

# Land je Mitarbeiter (steuert, welche Feiertage/Schulferien im Urlaubsplaner gelten)
_add_column("employees", "country_code VARCHAR(2) DEFAULT 'DE'")

# Land je Schulferien-Eintrag (bisher implizit nur Deutschland/Bundesland)
_add_column("school_holidays", "country_code VARCHAR(2) DEFAULT 'DE'")

# Jährlicher Urlaubsanspruch je Mitarbeiter (für Urlaubsplanner/Resturlaub)
_add_column("employees", "annual_vacation_days FLOAT DEFAULT 30.0")

# Explizites Überstunden-Flag je Buchung
_add_column("bookings", "overtime_planned BOOLEAN DEFAULT 0")

# Selbstmeldung des zugewiesenen Mitarbeiters, dass sein Einsatz erledigt ist
_add_column("bookings", "completed BOOLEAN DEFAULT 0")

# Fester Stunden-Deckel für Tage mit explizit geplanten Überstunden
_add_column("planning_settings", "max_daily_hours_overtime FLOAT DEFAULT 10.0")

# Online-Status: letzten Zeitstempel einer authentifizierten Anfrage je Nutzer merken
_add_column("employees", "last_seen_at DATETIME")

# Qualifikationen als jährlich zu wiederholende Schulung kennzeichnen können
_add_column("skills", "requires_annual_training BOOLEAN DEFAULT 0")

# Manuelle Übersetzungen für Stammdaten-Namen (Abteilung, Standort,
# Qualifikation, LAM) — name (Deutsch) bleibt Basis-/Fallback-Wert
for _table in ("departments", "locations", "skills", "load_handling_devices"):
    for _lang in ("en", "es", "lt"):
        _add_column(_table, f"name_{_lang} VARCHAR(150)")

# Stundensatz je Abteilung (Stammdaten) — Vorbelegung für die VR/CR-Kalkulation
_add_column("departments", "hourly_rate FLOAT")

# Welche Abteilung den Stundensatz eines VR/CR-Eintrags vorbelegt hat
_add_column("change_requests", "department_id INTEGER")

# Projekte manuell archivierbar (unabhängig vom Status), blendet sie aus
# Listen/Dropdowns aus statt sie zu löschen
_add_column("projects", "is_archived BOOLEAN DEFAULT 0")

# Seed default PSP-Nummernschema (nur beim allerersten Start, solange leer)
with SessionLocal() as _session:
    if _session.query(PSPTemplate).count() == 0:
        _session.add_all([
            PSPTemplate(machine_category=None, code_template="{num}-20-200-220-100",
                        description="Projektmanagement", trade_id="PM", sort_order=0),
            PSPTemplate(machine_category=MachineCategory.UNITLOAD, code_template="{num}-20-350-440-100",
                        description="Mechanik", trade_id="100", sort_order=10),
            PSPTemplate(machine_category=MachineCategory.UNITLOAD, code_template="{num}-20-350-440-200",
                        description="Elektrik", trade_id="200", sort_order=20),
            PSPTemplate(machine_category=MachineCategory.UNITLOAD, code_template="{num}-20-350-440-300",
                        description="Software", trade_id="300", sort_order=30),
            PSPTemplate(machine_category=MachineCategory.UNITLOAD, code_template="{num}-20-350-440-400",
                        description="Inbetriebnahme", trade_id="400", sort_order=40),
            PSPTemplate(machine_category=MachineCategory.MINILOAD, code_template="{num}-20-350-450-100",
                        description="Mechanik", trade_id="100", sort_order=10),
            PSPTemplate(machine_category=MachineCategory.MINILOAD, code_template="{num}-20-350-450-200",
                        description="Elektrik", trade_id="200", sort_order=20),
            PSPTemplate(machine_category=MachineCategory.MINILOAD, code_template="{num}-20-350-450-300",
                        description="Software", trade_id="300", sort_order=30),
            PSPTemplate(machine_category=MachineCategory.MINILOAD, code_template="{num}-20-350-450-400",
                        description="Inbetriebnahme", trade_id="400", sort_order=40),
        ])
        _session.commit()

app = FastAPI(
    title="Resource Planner API",
    description="Ressourcenplanungssystem für Engineering & Inbetriebnahme",
    version="1.0.0",
)

_configured_origins = [o.strip() for o in settings.allowed_origins.split(",") if o.strip()]

if _configured_origins:
    # Produktivbetrieb: nur die in backend/.env fest hinterlegten Origins.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_configured_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
else:
    print(
        "WARNUNG: Keine ALLOWED_ORIGINS in backend/.env gesetzt — CORS erlaubt "
        "vorübergehend jeden Rechner im privaten LAN (Beta-Betrieb). Für "
        "produktive Umgebungen ALLOWED_ORIGINS setzen (siehe DEPLOYMENT.md 4.3)."
    )
    app.add_middleware(
        CORSMiddleware,
        # Erlaubt localhost sowie jeden Rechner im privaten Netzwerk (für Kollegen im
        # selben Büro-/Heimnetz als Beta-Tester) — feste IP-Listen wären bei per DHCP
        # vergebenen Adressen unpraktisch. Nur als Fallback, solange ALLOWED_ORIGINS
        # nicht gesetzt ist.
        allow_origin_regex=r"http://(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}):\d+",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

_auth_dep = [Depends(get_current_user)]

# Public — no auth required
app.include_router(auth.router, prefix="/api/auth", tags=["Authentifizierung"])

# Protected — require valid JWT
app.include_router(master_data.router, prefix="/api/master",     tags=["Stammdaten"],    dependencies=_auth_dep)
app.include_router(employees.router,   prefix="/api/employees",  tags=["Mitarbeiter"],   dependencies=_auth_dep)
app.include_router(equipment.router,   prefix="/api/equipment",  tags=["Ausrüstung"],    dependencies=_auth_dep)
app.include_router(projects.router,    prefix="/api/projects",   tags=["Projekte"],      dependencies=_auth_dep)
app.include_router(dashboard.router,   prefix="/api/dashboard",  tags=["Dashboard"],     dependencies=_auth_dep)
app.include_router(bookings.router,    prefix="/api/bookings",   tags=["Buchungen"],     dependencies=_auth_dep)
app.include_router(gantt.router,       prefix="/api/gantt",      tags=["Gantt"],         dependencies=_auth_dep)
app.include_router(absences.router,    prefix="/api/absences",   tags=["Abwesenheiten"], dependencies=_auth_dep)
app.include_router(holidays.router,    prefix="/api/holidays",   tags=["Feiertage"],     dependencies=_auth_dep)
app.include_router(school_holidays.router, prefix="/api/school-holidays", tags=["Schulferien"], dependencies=_auth_dep)
app.include_router(reports.router,        prefix="/api/reports",        tags=["Berichte"],         dependencies=_auth_dep)
app.include_router(backup.router,         prefix="/api/backup",         tags=["Backup"],           dependencies=_auth_dep)

from app.core.backup_scheduler import start_scheduler
start_scheduler()


@app.get("/api/health")
def health():
    return {"status": "ok"}
