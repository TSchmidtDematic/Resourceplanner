import logging

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger

from app.core.backup import check_folder_path, create_backup, validate_folder_writable
from app.core.clock import local_now
from app.core.config import settings
from app.models.models import BackupFrequency, BackupSettings

logger = logging.getLogger(__name__)

_JOB_ID = "auto_backup"
_WEEKDAY_NAMES = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]

# Zeitzone explizit setzen statt der Systemzeit zu folgen: ein Linux-Container
# läuft in UTC, ein auf 02:00 gestellter Job liefe dort real um 03:00/04:00
# Ortszeit. APScheduler löst den String über das mitgelieferte pytz auf, das
# funktioniert auch ohne Zeitzonen-Datenbank des Betriebssystems.
scheduler = BackgroundScheduler(timezone=settings.timezone)


def _get_or_create_settings(db) -> BackupSettings:
    row = db.get(BackupSettings, 1)
    if not row:
        row = BackupSettings(id=1)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def run_backup_job() -> None:
    from app.db.database import SessionLocal

    db = SessionLocal()
    try:
        row = _get_or_create_settings(db)
        if not row.enabled or not row.folder_path:
            return
        try:
            create_backup(row.folder_path)
            row.last_run_at = local_now()
            row.last_run_status = "OK"
            row.last_run_message = None
        except Exception as exc:
            # Zusätzlich ins Log, nicht nur in die Datenbank: Der Status in der
            # Oberfläche fällt niemandem auf, solange nicht gerade jemand auf
            # die Backup-Seite schaut. Im Log landet er in `docker compose logs`
            # bzw. im journal und damit im Blickfeld des Betriebs.
            logger.error(
                "Automatisches Backup nach %r fehlgeschlagen: %s", row.folder_path, exc
            )
            row.last_run_at = local_now()
            row.last_run_status = "ERROR"
            row.last_run_message = str(exc)[:500]
        db.commit()
    finally:
        db.close()


def reschedule(row: BackupSettings) -> None:
    if scheduler.get_job(_JOB_ID):
        scheduler.remove_job(_JOB_ID)

    if not row.enabled or not row.folder_path:
        return

    try:
        hour, minute = (int(p) for p in row.time_of_day.split(":"))
    except (ValueError, AttributeError):
        hour, minute = 2, 0

    if row.frequency == BackupFrequency.WEEKLY:
        trigger = CronTrigger(day_of_week=_WEEKDAY_NAMES[row.weekday % 7], hour=hour, minute=minute)
    elif row.frequency == BackupFrequency.MONTHLY:
        trigger = CronTrigger(day=row.day_of_month, hour=hour, minute=minute)
    else:
        trigger = CronTrigger(hour=hour, minute=minute)

    scheduler.add_job(run_backup_job, trigger, id=_JOB_ID, replace_existing=True)


def warn_if_target_unusable(row: BackupSettings) -> None:
    """Beim Start einmal laut prüfen, ob der hinterlegte Zielordner auf diesem
    System überhaupt funktioniert.

    Wird eine von Windows übernommene Datenbank eingespielt, steht dort noch
    ein Pfad wie 'D:\\Backups'. Ohne diese Prüfung fiele das erst beim nächsten
    nächtlichen Lauf auf — und auch dann nur jemandem, der die Backup-Seite
    öffnet.
    """
    if not row.enabled or not row.folder_path:
        return

    problem = check_folder_path(row.folder_path)
    if problem is None:
        try:
            validate_folder_writable(row.folder_path)
            return
        except Exception as exc:
            problem = str(getattr(exc, "detail", exc))

    logger.error(
        "Automatische Backups sind eingeschaltet, der Zielordner ist aber "
        "unbrauchbar: %s Es werden KEINE Backups geschrieben, bis das unter "
        "Stammdaten -> Backup korrigiert ist.",
        problem,
    )


def stop_scheduler() -> None:
    """Gegenstück zu start_scheduler() für das Herunterfahren.

    Ohne das bliebe der Hintergrund-Thread beim Beenden hängen; in der
    Test-Suite, die die Anwendung dutzendfach startet und stoppt, würden sich
    die Scheduler sonst aufsummieren.
    """
    if scheduler.running:
        scheduler.shutdown(wait=False)


def start_scheduler() -> None:
    from app.db.database import SessionLocal

    if not scheduler.running:
        scheduler.start()

    db = SessionLocal()
    try:
        row = _get_or_create_settings(db)
        reschedule(row)
        warn_if_target_unusable(row)
    finally:
        db.close()
