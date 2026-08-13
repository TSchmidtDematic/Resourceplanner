from datetime import datetime

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger

from app.core.backup import create_backup
from app.models.models import BackupFrequency, BackupSettings

_JOB_ID = "auto_backup"
_WEEKDAY_NAMES = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]

scheduler = BackgroundScheduler()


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
            row.last_run_at = datetime.now()
            row.last_run_status = "OK"
            row.last_run_message = None
        except Exception as exc:
            row.last_run_at = datetime.now()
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


def start_scheduler() -> None:
    from app.db.database import SessionLocal

    if not scheduler.running:
        scheduler.start()

    db = SessionLocal()
    try:
        row = _get_or_create_settings(db)
        reschedule(row)
    finally:
        db.close()
