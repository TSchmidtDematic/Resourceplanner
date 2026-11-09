import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core import maintenance
from app.core.backup_scheduler import start_scheduler, stop_scheduler
from app.core.config import settings
from app.core.migrations import run_migrations
from app.db.database import get_db, SessionLocal
from app.core.deps import get_current_user
from app.models.models import PSPTemplate, MachineCategory
from app.api.endpoints import (
    master_data, employees, equipment, projects,
    dashboard, bookings, gantt, absences, holidays, school_holidays, auth, reports, backup,
)


def _seed_psp_templates() -> None:
    """Standard-PSP-Nummernschema, nur beim allerersten Start."""
    with SessionLocal() as session:
        if session.query(PSPTemplate).count() > 0:
            return
        session.add_all([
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
        session.commit()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Start- und Abschaltvorgang der Anwendung.

    Migrationen, Seeding und Scheduler liefen früher direkt beim *Import*
    dieses Moduls. Das hatte drei handfeste Nachteile:

    1. Jeder Import von `app.main` — ein Hilfsskript, ein Alembic-Autogenerate,
       ein Editor mit Autovervollständigung — migrierte die Datenbank und
       startete einen Backup-Scheduler.
    2. Die Reihenfolge war nicht steuerbar. Genau daraus entstand der Fehler,
       dass Alembics `fileConfig()` die zuvor angelegten Anwendungslogger
       abschaltete (siehe alembic/env.py).
    3. Fehler beim Start ließen sich nicht abfangen, weil sie schon während
       des Imports auftraten.

    Schema-Migrationen laufen weiterhin bei jedem Start bis "head" durch, ein
    Neustart genügt also nach wie vor zum Einspielen einer neuen Version
    (siehe DEPLOYMENT.md).
    """
    run_migrations()
    _seed_psp_templates()
    start_scheduler()
    try:
        yield
    finally:
        stop_scheduler()


app = FastAPI(
    title="Resource Planner API",
    description="Ressourcenplanungssystem für Engineering & Inbetriebnahme",
    version="1.0.0",
    lifespan=lifespan,
)

_configured_origins = [o.strip() for o in settings.allowed_origins.split(",") if o.strip()]

# Hinweis: Beim empfohlenen Betrieb hinter dem Reverse Proxy (proxy/Caddyfile)
# liefert derselbe Origin Frontend und API aus — der Browser stellt dann gar
# keine Cross-Origin-Anfrage und keine der folgenden Regeln greift jemals.
# Sie sind nur noch für abweichende Setups da, in denen die API unter einer
# anderen Origin liegt (z. B. VITE_API_BASE auf einen anderen Host gesetzt).
if _configured_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_configured_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
else:
    app.add_middleware(
        CORSMiddleware,
        # Erlaubt localhost sowie jeden Rechner im privaten Netzwerk, über HTTP
        # wie HTTPS und mit oder ohne expliziten Port — feste IP-Listen wären
        # bei per DHCP vergebenen Adressen unpraktisch.
        allow_origin_regex=r"https?://(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})(:\d+)?",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

# Die Restore-Endpunkte lösen den Wartungsmodus selbst aus und dürfen sich
# deshalb nicht selbst aussperren.
_WARTUNG_AUSGENOMMEN = "/api/backup/restore"


@app.middleware("http")
async def wartungsmodus(request: Request, call_next):
    """Weist Anfragen ab, solange eine Wiederherstellung läuft.

    Ohne das läsen normale Anfragen mitten in eine Datenbank hinein, die
    gerade Seite für Seite überschrieben wird (app/core/maintenance.py).
    """
    if request.url.path.startswith(_WARTUNG_AUSGENOMMEN):
        return await call_next(request)

    if not maintenance.try_begin_request():
        # Der Healthcheck muss weiterhin 200 liefern, sonst stuft Docker den
        # Container während der Wiederherstellung als ungesund ein und startet
        # ihn mitten im Vorgang neu.
        if request.url.path == "/api/health":
            return JSONResponse({"status": "maintenance"})
        return JSONResponse(
            {"detail": "Die Datenbank wird gerade wiederhergestellt. "
                       "Bitte in einem Moment erneut versuchen."},
            status_code=503,
            headers={"Retry-After": "10"},
        )

    try:
        return await call_next(request)
    finally:
        maintenance.end_request()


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

@app.get("/api/health")
def health(db: Session = Depends(get_db)):
    """Prüft die Datenbank mit, nicht nur den Webserver.

    Der Docker-Healthcheck hängt hieran, und der Reverse Proxy startet über
    `depends_on: service_healthy` erst, wenn dieser Endpunkt grün meldet. Eine
    reine "ok"-Antwort hätte den praktisch wichtigsten Ausfall verschwiegen:
    ein Datenverzeichnis, in das der Dienst nicht schreiben darf — dann liefe
    die App scheinbar gesund, jede Buchung schlüge aber fehl.
    """
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:
        raise HTTPException(503, f"Datenbank nicht erreichbar: {exc}")

    # Lesen allein genügt nicht: Bei fehlenden Schreibrechten auf dem
    # Verzeichnis kann SQLite die Journal-/WAL-Datei nicht anlegen, SELECT
    # funktioniert aber weiterhin.
    if settings.database_url.startswith("sqlite"):
        db_dir = Path(settings.database_url.removeprefix("sqlite:///")).resolve().parent
        if not os.access(db_dir, os.W_OK):
            raise HTTPException(503, f"Datenverzeichnis nicht beschreibbar: {db_dir}")

    return {"status": "ok"}
