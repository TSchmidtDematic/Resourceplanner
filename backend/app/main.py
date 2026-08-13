from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.db.database import Base, engine, get_db, SessionLocal
from app.core.deps import get_current_user
from app.models.models import PSPTemplate, MachineCategory
from app.api.endpoints import (
    master_data, employees, equipment, projects,
    dashboard, bookings, gantt, absences, holidays, school_holidays, auth, reports, backup,
)

Base.metadata.create_all(bind=engine)

# Add password_hash column to existing DBs that predate auth
with engine.connect() as conn:
    try:
        conn.execute(text("ALTER TABLE employees ADD COLUMN password_hash VARCHAR(200)"))
        conn.commit()
    except Exception:
        pass  # Column already exists

# Replace travel_start_date/travel_end_date with travel_out/travel_back booleans
with engine.connect() as conn:
    for stmt in (
        "ALTER TABLE bookings ADD COLUMN travel_out BOOLEAN DEFAULT 0",
        "ALTER TABLE bookings ADD COLUMN travel_back BOOLEAN DEFAULT 0",
    ):
        try:
            conn.execute(text(stmt))
            conn.commit()
        except Exception:
            pass  # Column already exists

# Replace commissioning_hours_per_day with hours_per_day + add reduced_day_off
with engine.connect() as conn:
    try:
        conn.execute(text("ALTER TABLE employees ADD COLUMN hours_per_day FLOAT DEFAULT 10.0"))
        conn.commit()
        conn.execute(text(
            "UPDATE employees SET hours_per_day = commissioning_hours_per_day "
            "WHERE commissioning_hours_per_day IS NOT NULL"
        ))
        conn.commit()
    except Exception:
        pass  # Column already exists
    try:
        conn.execute(text("ALTER TABLE employees ADD COLUMN reduced_day_off INTEGER"))
        conn.commit()
    except Exception:
        pass  # Column already exists

# Move budget_hours from Project to PSPElement (per-element instead of per-project)
with engine.connect() as conn:
    try:
        conn.execute(text("ALTER TABLE psp_elements ADD COLUMN budget_hours FLOAT"))
        conn.commit()
    except Exception:
        pass  # Column already exists

# Ausrüstung einem Projekt zuordnen können
with engine.connect() as conn:
    try:
        conn.execute(text("ALTER TABLE equipment ADD COLUMN assigned_project_id INTEGER"))
        conn.commit()
    except Exception:
        pass  # Column already exists

# LAM-Typ (Lastaufnahmemittel) einem Projekt zuordnen können
with engine.connect() as conn:
    try:
        conn.execute(text("ALTER TABLE projects ADD COLUMN load_handling_device_id INTEGER"))
        conn.commit()
    except Exception:
        pass  # Column already exists

# Büro/Baustelle je Buchung — steuert Produktivität und Überstundenquote
with engine.connect() as conn:
    try:
        conn.execute(text("ALTER TABLE bookings ADD COLUMN work_location VARCHAR(10) DEFAULT 'OFFICE'"))
        conn.commit()
    except Exception:
        pass  # Column already exists

# Bundesland je Mitarbeiter (für landesspezifische Feiertage)
with engine.connect() as conn:
    try:
        conn.execute(text("ALTER TABLE employees ADD COLUMN german_state VARCHAR(2)"))
        conn.commit()
    except Exception:
        pass  # Column already exists

# Land je Mitarbeiter (steuert, welche Feiertage/Schulferien im Urlaubsplaner gelten)
with engine.connect() as conn:
    try:
        conn.execute(text("ALTER TABLE employees ADD COLUMN country_code VARCHAR(2) DEFAULT 'DE'"))
        conn.commit()
    except Exception:
        pass  # Column already exists

# Land je Schulferien-Eintrag (bisher implizit nur Deutschland/Bundesland)
with engine.connect() as conn:
    try:
        conn.execute(text("ALTER TABLE school_holidays ADD COLUMN country_code VARCHAR(2) DEFAULT 'DE'"))
        conn.commit()
    except Exception:
        pass  # Column already exists

# Jährlicher Urlaubsanspruch je Mitarbeiter (für Urlaubsplanner/Resturlaub)
with engine.connect() as conn:
    try:
        conn.execute(text("ALTER TABLE employees ADD COLUMN annual_vacation_days FLOAT DEFAULT 30.0"))
        conn.commit()
    except Exception:
        pass  # Column already exists

# Explizites Überstunden-Flag je Buchung
with engine.connect() as conn:
    try:
        conn.execute(text("ALTER TABLE bookings ADD COLUMN overtime_planned BOOLEAN DEFAULT 0"))
        conn.commit()
    except Exception:
        pass  # Column already exists

# Fester Stunden-Deckel für Tage mit explizit geplanten Überstunden
with engine.connect() as conn:
    try:
        conn.execute(text("ALTER TABLE planning_settings ADD COLUMN max_daily_hours_overtime FLOAT DEFAULT 10.0"))
        conn.commit()
    except Exception:
        pass  # Column already exists

# Online-Status: letzten Zeitstempel einer authentifizierten Anfrage je Nutzer merken
with engine.connect() as conn:
    try:
        conn.execute(text("ALTER TABLE employees ADD COLUMN last_seen_at DATETIME"))
        conn.commit()
    except Exception:
        pass  # Column already exists

# Qualifikationen als jährlich zu wiederholende Schulung kennzeichnen können
with engine.connect() as conn:
    try:
        conn.execute(text("ALTER TABLE skills ADD COLUMN requires_annual_training BOOLEAN DEFAULT 0"))
        conn.commit()
    except Exception:
        pass  # Column already exists

# Manuelle Übersetzungen für Stammdaten-Namen (Abteilung, Standort,
# Qualifikation, LAM) — name (Deutsch) bleibt Basis-/Fallback-Wert
for _table in ("departments", "locations", "skills", "load_handling_devices"):
    for _lang in ("en", "es", "lt"):
        with engine.connect() as conn:
            try:
                conn.execute(text(f"ALTER TABLE {_table} ADD COLUMN name_{_lang} VARCHAR(150)"))
                conn.commit()
            except Exception:
                pass  # Column already exists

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

app.add_middleware(
    CORSMiddleware,
    # Erlaubt localhost sowie jeden Rechner im privaten Netzwerk (für Kollegen im
    # selben Büro-/Heimnetz als Beta-Tester) — feste IP-Listen wären bei per DHCP
    # vergebenen Adressen unpraktisch.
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
