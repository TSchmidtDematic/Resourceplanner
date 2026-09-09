"""Regressionstests für die Eigenheiten, die beim Wechsel von Windows auf
Linux/Docker gebissen haben.

Unter Windows lieferte `datetime.now()` automatisch die Ortszeit und die App
lief ausschließlich über HTTP. Ein Linux-Container läuft dagegen in UTC und
hinter Caddy über HTTPS — beides muss explizit konfiguriert sein, sonst feuert
der Backup-Job zur falschen Uhrzeit bzw. trägt das Login-Cookie kein
Secure-Flag.
"""
import logging
from datetime import datetime, timezone

import pytest
from fastapi import HTTPException

from app.core import backup, backup_scheduler, clock
from app.core.config import settings
from app.models.models import BackupSettings

from tests.conftest import make_employee


def _utc_naive() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def test_local_now_folgt_der_konfigurierten_zone_statt_der_systemzeit(monkeypatch):
    """Kern des Container-Problems: die App darf sich nicht auf die Systemzeit
    verlassen, sonst verschieben sich Backup-Zeiten um den UTC-Versatz."""
    monkeypatch.setattr(settings, "timezone", "UTC")
    assert abs((clock.local_now() - _utc_naive()).total_seconds()) < 5

    # Asia/Tokyo liegt ganzjährig exakt 9 Stunden vor UTC (keine Sommerzeit),
    # eignet sich also als versatzfester Vergleichswert.
    monkeypatch.setattr(settings, "timezone", "Asia/Tokyo")
    versatz = (clock.local_now() - _utc_naive()).total_seconds()
    assert abs(versatz - 9 * 3600) < 5


def test_local_from_timestamp_nutzt_dieselbe_zone(monkeypatch):
    """Sonst wichen die angezeigten Backup-Zeiten von den Zeitstempeln in den
    Dateinamen ab."""
    monkeypatch.setattr(settings, "timezone", "Asia/Tokyo")
    jetzt = datetime.now(timezone.utc).timestamp()
    assert abs((clock.local_from_timestamp(jetzt) - clock.local_now()).total_seconds()) < 5


def test_backup_scheduler_ist_an_die_konfigurierte_zone_gebunden():
    """APScheduler würde sonst die Systemzeit des Containers (UTC) verwenden."""
    from app.core.backup_scheduler import scheduler

    assert str(scheduler.timezone) == settings.timezone


def test_login_cookie_traegt_secure_flag_wenn_konfiguriert(client, db, monkeypatch):
    """Hinter dem HTTPS-Proxy muss das Cookie Secure sein; ohne die Einstellung
    bliebe es dauerhaft auf dem alten HTTP-Standard stehen."""
    monkeypatch.setattr(settings, "cookie_secure", True)
    mitarbeiter = make_employee(db)

    resp = client.post(
        "/api/auth/login",
        data={"username": mitarbeiter.email, "password": "Password123"},
    )

    assert resp.status_code == 200, resp.text
    set_cookie = resp.headers["set-cookie"]
    assert "Secure" in set_cookie
    assert "HttpOnly" in set_cookie


def test_windows_backup_pfad_wird_auf_linux_abgelehnt(monkeypatch):
    """Der gefährlichste Fall beim Datenumzug: Eine von Windows übernommene
    Datenbank bringt einen Pfad wie 'D:\\Backups' mit. Auf Linux ist das kein
    absoluter Pfad, sondern ein gewöhnlicher Verzeichnisname — `mkdir` legte
    ihn klaglos unter /app an, die Oberfläche meldete Erfolg und die Backups
    verschwänden beim nächsten Rebuild.
    """
    monkeypatch.setattr(backup.os, "name", "posix")

    for pfad in (r"D:\Backups", r"C:/Backups", r"\\fileserver\share\backups"):
        assert backup.looks_like_windows_path(pfad), pfad
        problem = backup.check_folder_path(pfad)
        assert problem is not None, f"{pfad} wurde nicht beanstandet"
        assert "Windows-Pfad" in problem

        with pytest.raises(HTTPException) as fehler:
            backup.validate_folder_writable(pfad)
        assert fehler.value.status_code == 400


def test_relativer_backup_pfad_wird_abgelehnt(monkeypatch):
    """Ein relativer Pfad läge im Container und wäre beim Rebuild weg."""
    monkeypatch.setattr(backup.os, "name", "posix")

    problem = backup.check_folder_path("backups")
    assert problem is not None and "relativer Pfad" in problem


def test_absoluter_linux_pfad_wird_akzeptiert(monkeypatch):
    monkeypatch.setattr(backup.os, "name", "posix")

    assert backup.check_folder_path("/data/backups") is None
    assert backup.check_folder_path("/var/backups/resourceplanner") is None


def test_beschreibbarer_ordner_wird_weiterhin_akzeptiert(tmp_path):
    """Ohne gepatchtes os.name, also mit den Pfadregeln des Testsystems: die
    zusätzliche Prüfung darf den regulären Fall nicht blockieren."""
    ziel = tmp_path / "backups"

    assert backup.validate_folder_writable(str(ziel)) == ziel
    assert ziel.is_dir()


def test_windows_pfad_bleibt_auf_windows_gueltig(monkeypatch):
    """Die Prüfung darf den Windows-Entwicklungsbetrieb nicht kaputt machen."""
    monkeypatch.setattr(backup.os, "name", "nt")

    assert backup.check_folder_path(r"D:\Backups") is None


def test_migrationslauf_schaltet_die_anwendungslogger_nicht_ab():
    """Alembics `fileConfig()` deaktiviert per Default *alle* bereits
    angelegten Logger. Die Migrationen laufen bei jedem Backend-Start mit, und
    zwar erst nachdem app/main.py die Endpunkte importiert hat — mit dem
    Default verstummte damit ausgerechnet die Fehlermeldung des
    Backup-Schedulers. Gegenmaßnahme: disable_existing_loggers=False in
    alembic/env.py.

    conftest importiert app.main bereits, dieser Test prüft also den Zustand
    nach einem echten Startvorgang.
    """
    assert not backup_scheduler.logger.disabled, (
        "Der Logger wurde vom Migrationslauf abgeschaltet — Backup-Fehler "
        "würden nie im Log erscheinen."
    )


def test_unbrauchbarer_zielordner_wird_beim_start_protokolliert(db, monkeypatch, caplog):
    """Sonst fiele die kaputte Einstellung erst beim nächsten nächtlichen Lauf
    auf — und auch dann nur in der Oberfläche."""
    monkeypatch.setattr(backup.os, "name", "posix")
    row = BackupSettings(id=1, enabled=True, folder_path=r"D:\Backups")

    with caplog.at_level(logging.ERROR):
        backup_scheduler.warn_if_target_unusable(row)

    assert "Windows-Pfad" in caplog.text
    assert "KEINE Backups" in caplog.text


def test_login_cookie_ohne_secure_flag_im_http_betrieb(client, db, monkeypatch):
    """Default bleibt aus, damit ein reiner HTTP-Zugriff im LAN nicht
    stillschweigend das Login bricht."""
    monkeypatch.setattr(settings, "cookie_secure", False)
    mitarbeiter = make_employee(db)

    resp = client.post(
        "/api/auth/login",
        data={"username": mitarbeiter.email, "password": "Password123"},
    )

    assert resp.status_code == 200, resp.text
    assert "Secure" not in resp.headers["set-cookie"]
