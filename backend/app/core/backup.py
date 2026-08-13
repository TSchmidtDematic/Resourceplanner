import sqlite3
from datetime import datetime
from pathlib import Path
from typing import List, Optional

from fastapi import HTTPException

from app.core.config import settings

BACKUP_PREFIX = "resource_planner_backup_"
PRE_RESTORE_PREFIX = "pre_restore_"


def get_live_db_path() -> Path:
    url = settings.database_url
    if not url.startswith("sqlite:///"):
        raise HTTPException(400, "Backup wird nur für SQLite-Datenbanken unterstützt.")
    return Path(url.removeprefix("sqlite:///")).resolve()


def validate_folder_writable(folder_path: Optional[str]) -> Path:
    if not folder_path or not folder_path.strip():
        raise HTTPException(400, "Bitte einen Zielordner angeben.")
    folder = Path(folder_path).expanduser()
    try:
        folder.mkdir(parents=True, exist_ok=True)
        probe = folder / ".backup_write_test"
        probe.write_text("ok")
        probe.unlink()
    except OSError as exc:
        raise HTTPException(400, f"Ordner nicht beschreibbar: {exc}")
    return folder


def create_backup(folder_path: str) -> Path:
    folder = validate_folder_writable(folder_path)
    src_path = get_live_db_path()
    if not src_path.exists():
        raise HTTPException(400, f"Datenbankdatei nicht gefunden: {src_path}")

    filename = f"{BACKUP_PREFIX}{datetime.now().strftime('%Y%m%d_%H%M%S')}.db"
    dest_path = folder / filename

    src_conn = sqlite3.connect(str(src_path))
    dest_conn = sqlite3.connect(str(dest_path))
    try:
        src_conn.backup(dest_conn)
    finally:
        dest_conn.close()
        src_conn.close()
    return dest_path


def list_backups(folder_path: Optional[str]) -> List[dict]:
    if not folder_path or not folder_path.strip():
        return []
    folder = Path(folder_path).expanduser()
    if not folder.is_dir():
        return []
    files = sorted(folder.glob(f"{BACKUP_PREFIX}*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
    return [
        {
            "filename": f.name,
            "size_bytes": f.stat().st_size,
            "created_at": datetime.fromtimestamp(f.stat().st_mtime),
        }
        for f in files
    ]


def _validate_sqlite_file(path: Path) -> None:
    if not path.is_file():
        raise HTTPException(400, "Backup-Datei nicht gefunden.")
    try:
        conn = sqlite3.connect(str(path))
        try:
            result = conn.execute("PRAGMA integrity_check").fetchone()
            if not result or result[0] != "ok":
                raise HTTPException(400, "Backup-Datei ist beschädigt oder keine gültige Datenbank.")
        finally:
            conn.close()
    except sqlite3.DatabaseError:
        raise HTTPException(400, "Backup-Datei ist keine gültige SQLite-Datenbank.")


def restore_from_file(source_path: Path) -> None:
    _validate_sqlite_file(source_path)
    live_path = get_live_db_path()

    # Best-effort Sicherheitskopie der aktuellen (evtl. beschädigten) Live-DB —
    # falls die Live-DB bereits defekt ist, wird das übersprungen statt den Restore zu blockieren.
    try:
        if live_path.exists():
            snapshot_name = f"{PRE_RESTORE_PREFIX}{datetime.now().strftime('%Y%m%d_%H%M%S')}.db"
            snapshot_path = live_path.parent / snapshot_name
            snap_src = sqlite3.connect(str(live_path))
            snap_dest = sqlite3.connect(str(snapshot_path))
            try:
                snap_src.backup(snap_dest)
            finally:
                snap_dest.close()
                snap_src.close()
    except Exception:
        pass

    from app.db.database import engine
    engine.dispose()

    restore_src = sqlite3.connect(str(source_path))
    restore_dest = sqlite3.connect(str(live_path))
    try:
        restore_src.backup(restore_dest)
    finally:
        restore_dest.close()
        restore_src.close()
