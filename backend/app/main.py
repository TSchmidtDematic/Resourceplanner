from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.core.migrations import run_migrations
from app.db.database import get_db, SessionLocal
from app.core.deps import get_current_user
from app.models.models import PSPTemplate, MachineCategory
from app.api.endpoints import (
    master_data, employees, equipment, projects,
    dashboard, bookings, gantt, absences, holidays, school_holidays, auth, reports, backup,
)

# Schema-Migrationen laufen jetzt über Alembic (backend/alembic/) statt über
# handgeschriebene ALTER-TABLE-Blöcke — siehe backend/alembic/versions/ für die
# Historie. Läuft beim Start automatisch bis "head" durch (wie zuvor bei den
# ALTER-TABLE-Aufrufen), damit ein Neustart weiterhin genügt, um eine neue
# Version einzuspielen (siehe DEPLOYMENT.md).
run_migrations()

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
