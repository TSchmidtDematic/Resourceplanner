import shutil
import tempfile
from pathlib import Path
from typing import List

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from sqlalchemy.orm import Session

from app.db.database import SessionLocal, get_db
from app.models.models import AuditLog, Employee, BackupSettings
from app.core.clock import local_now
from app.core.deps import require_admin
from app.core.backup import (
    validate_folder_writable, create_backup, list_backups, restore_from_file,
)
from app.core.backup_scheduler import reschedule
from app.schemas.schemas import (
    BackupSettingsRead, BackupSettingsUpdate, BackupFileInfo,
    BackupFolderCheck, BackupRestoreExisting,
)

router = APIRouter()

MAX_RESTORE_BYTES = 200 * 1024 * 1024

_admin = Depends(require_admin)


def _get_or_create(db: Session) -> BackupSettings:
    row = db.get(BackupSettings, 1)
    if not row:
        row = BackupSettings(id=1)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


@router.get("/settings", response_model=BackupSettingsRead)
def get_settings(_: Employee = _admin, db: Session = Depends(get_db)):
    return _get_or_create(db)


@router.put("/settings", response_model=BackupSettingsRead)
def update_settings(data: BackupSettingsUpdate, _: Employee = _admin, db: Session = Depends(get_db)):
    if data.enabled:
        validate_folder_writable(data.folder_path)
    row = _get_or_create(db)
    for k, v in data.model_dump().items():
        setattr(row, k, v)
    db.commit()
    db.refresh(row)
    reschedule(row)
    return row


@router.post("/test-folder")
def test_folder(data: BackupFolderCheck, _: Employee = _admin):
    validate_folder_writable(data.folder_path)
    return {"ok": True}


@router.post("/run-now", response_model=BackupSettingsRead)
def run_now(_: Employee = _admin, db: Session = Depends(get_db)):
    row = _get_or_create(db)
    if not row.folder_path:
        raise HTTPException(400, "Bitte zuerst einen Zielordner festlegen.")
    try:
        create_backup(row.folder_path)
        row.last_run_at = local_now()
        row.last_run_status = "OK"
        row.last_run_message = None
    except HTTPException as exc:
        row.last_run_at = local_now()
        row.last_run_status = "ERROR"
        row.last_run_message = str(exc.detail)[:500]
        db.commit()
        raise
    db.commit()
    db.refresh(row)
    return row


@router.get("/list", response_model=List[BackupFileInfo])
def list_all(_: Employee = _admin, db: Session = Depends(get_db)):
    row = _get_or_create(db)
    return list_backups(row.folder_path)


@router.post("/restore-existing")
def restore_existing(data: BackupRestoreExisting, admin: Employee = _admin, db: Session = Depends(get_db)):
    row = _get_or_create(db)
    if not row.folder_path:
        raise HTTPException(400, "Kein Backup-Ordner konfiguriert.")
    safe_name = Path(data.filename).name
    path = Path(row.folder_path).expanduser() / safe_name
    actor = f"{admin.first_name} {admin.last_name}"
    restore_from_file(path)
    _audit_restore(actor, safe_name)
    return {"ok": True}


@router.post("/restore-upload")
async def restore_upload(admin: Employee = _admin, file: UploadFile = File(...)):
    # Die Datenbank liegt bei wenigen MB; 200 MB lassen viel Luft und halten
    # trotzdem eine versehentlich gewählte Riesendatei von der Platte fern.
    if file.size is not None and file.size > MAX_RESTORE_BYTES:
        raise HTTPException(413, "Die Sicherungsdatei ist zu groß (maximal 200 MB).")
    with tempfile.NamedTemporaryFile(delete=False, suffix=".db") as tmp:
        tmp_path = Path(tmp.name)
        shutil.copyfileobj(file.file, tmp)
    actor = f"{admin.first_name} {admin.last_name}"
    try:
        restore_from_file(tmp_path)
    finally:
        tmp_path.unlink(missing_ok=True)
    _audit_restore(actor, f"Upload: {Path(file.filename or '').name}")
    return {"ok": True}


def _audit_restore(actor_name: str, source: str) -> None:
    """Eintrag erst *nach* der Wiederherstellung und in einer neuen Sitzung —
    die alte Datenbank ist ersetzt, ein vorher geschriebener Eintrag wäre weg.
    Ohne actor_id, weil das Konto in der Sicherung fehlen kann (Fremdschlüssel)."""
    with SessionLocal() as session:
        session.add(AuditLog(actor_id=None, actor_name=actor_name, action="DB_RESTORED", target=source))
        session.commit()
