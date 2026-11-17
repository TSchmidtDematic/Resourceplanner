"""Rollenrechte bei Mitarbeiterdaten und Widerruf von Login-Tokens."""
from app.models.models import UserRole

from tests.conftest import login, make_department, make_employee


def _new_employee(**overrides):
    data = {"first_name": "Neu", "last_name": "Person", "email": "neu@example.com"}
    data.update(overrides)
    return data


# ─── Planer dürfen sich nicht zum Admin machen ──────────────────────────────

def test_planner_cannot_create_admin(client, db):
    login(client, make_employee(db, role=UserRole.PLANNER))
    resp = client.post("/api/employees/", json=_new_employee(role="ADMIN"))
    assert resp.status_code == 403


def test_planner_can_create_resource(client, db):
    login(client, make_employee(db, role=UserRole.PLANNER))
    resp = client.post("/api/employees/", json=_new_employee())
    assert resp.status_code == 201


def test_planner_can_edit_resource_when_form_resends_role(client, db):
    target = make_employee(db, role=UserRole.RESOURCE)
    login(client, make_employee(db, role=UserRole.PLANNER))
    resp = client.put(f"/api/employees/{target.id}", json={"first_name": "Neu", "role": "RESOURCE"})
    assert resp.status_code == 200


def test_planner_cannot_deactivate_or_edit_admin(client, db):
    admin = make_employee(db, role=UserRole.ADMIN)
    login(client, make_employee(db, role=UserRole.PLANNER))
    assert client.delete(f"/api/employees/{admin.id}").status_code == 403
    assert client.put(f"/api/employees/{admin.id}", json={"email": "x@example.com"}).status_code == 403


def test_duplicate_email_is_case_insensitive(client, db):
    make_employee(db, email="Max.Muster@example.com")
    login(client, make_employee(db, role=UserRole.ADMIN))
    resp = client.post("/api/employees/", json=_new_employee(email="max.muster@example.com"))
    assert resp.status_code == 400


# ─── Mitarbeiter (RESOURCE) sehen keine fremden Personaldaten ────────────────

def test_resource_cannot_read_other_employees_details(client, db):
    other = make_employee(db)
    me = make_employee(db)
    login(client, me)
    for path in ("", "/visas", "/skills", "/vacation-summary?year=2026"):
        assert client.get(f"/api/employees/{other.id}{path}").status_code == 403, path
        assert client.get(f"/api/employees/{me.id}{path}").status_code == 200, path


def test_resource_list_is_limited_to_own_department(client, db):
    dept, other_dept = make_department(db), make_department(db, name="Mechanik", code=1)
    colleague = make_employee(db, department_id=dept.id)
    stranger = make_employee(db, department_id=other_dept.id)
    me = make_employee(db, department_id=dept.id)
    login(client, me)
    ids = {e["id"] for e in client.get("/api/employees/").json()}
    assert ids == {me.id, colleague.id}
    # Ein anderer department_id-Parameter hebelt die Einschränkung nicht aus
    ids = {e["id"] for e in client.get(f"/api/employees/?department_id={other_dept.id}").json()}
    assert stranger.id not in ids


# ─── Tokens lassen sich widerrufen ──────────────────────────────────────────

def test_logout_revokes_copied_token(client, db):
    emp = make_employee(db)
    login(client, emp)
    stolen = client.cookies.get("access_token")
    client.post("/api/auth/logout")
    client.cookies.set("access_token", stolen)
    assert client.get("/api/auth/me").status_code == 401


def test_password_change_revokes_old_tokens_but_keeps_session(client, db):
    emp = make_employee(db)
    login(client, emp)
    old = client.cookies.get("access_token")
    resp = client.post("/api/auth/change-password",
                       json={"current_password": "Password123", "new_password": "Neues123pw"})
    assert resp.status_code == 204
    assert client.get("/api/auth/me").status_code == 200
    # clear() zuerst: set() ohne Domain legt sonst ein zweites Cookie neben
    # das neue, und der Server liest weiter das neue Token.
    client.cookies.clear()
    client.cookies.set("access_token", old)
    assert client.get("/api/auth/me").status_code == 401


# ─── Upload-Grenzen ─────────────────────────────────────────────────────────

def test_ics_upload_rejects_oversized_file(client, db):
    from app.core.ics_parser import MAX_ICS_BYTES
    login(client, make_employee(db, role=UserRole.ADMIN))
    big = b"X" * (MAX_ICS_BYTES + 1)
    for path in ("/api/holidays/import-ics", "/api/school-holidays/import-ics"):
        resp = client.post(path, data={"country_code": "DE"}, files={"file": ("big.ics", big)})
        assert resp.status_code == 413, (path, resp.text)


def test_ics_upload_accepts_normal_file(client, db):
    login(client, make_employee(db, role=UserRole.ADMIN))
    ics = (b"BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20261225\r\n"
           b"SUMMARY:Weihnachten\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n")
    resp = client.post("/api/holidays/import-ics", data={"country_code": "DE"}, files={"file": ("ok.ics", ics)})
    assert resp.status_code == 200, resp.text


def test_restore_upload_rejects_oversized_file(client, db, monkeypatch):
    from app.api.endpoints import backup
    monkeypatch.setattr(backup, "MAX_RESTORE_BYTES", 10)
    login(client, make_employee(db, role=UserRole.ADMIN))
    resp = client.post("/api/backup/restore-upload", files={"file": ("x.db", b"0" * 11)})
    assert resp.status_code == 413


# ─── Protokoll für Admin-Aktionen ───────────────────────────────────────────

def _log(client):
    resp = client.get("/api/audit-log/")
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_role_change_and_deactivation_are_logged(client, db):
    target = make_employee(db, role=UserRole.RESOURCE)
    login(client, make_employee(db, role=UserRole.ADMIN))
    client.put(f"/api/employees/{target.id}", json={"role": "PLANNER"})
    client.delete(f"/api/employees/{target.id}")
    entries = _log(client)
    assert [e["action"] for e in entries[:2]] == ["EMPLOYEE_DEACTIVATED", "ROLE_CHANGED"]
    assert entries[1]["details"] == "RESOURCE → PLANNER"


def test_unchanged_role_in_form_is_not_logged(client, db):
    target = make_employee(db, role=UserRole.RESOURCE)
    login(client, make_employee(db, role=UserRole.ADMIN))
    client.put(f"/api/employees/{target.id}", json={"first_name": "Neu", "role": "RESOURCE"})
    assert _log(client) == []


def test_password_reset_is_logged(client, db):
    target = make_employee(db)
    login(client, make_employee(db, role=UserRole.ADMIN))
    client.post("/api/auth/set-password", json={"employee_id": target.id, "new_password": "Neues123pw"})
    assert _log(client)[0]["action"] == "PASSWORD_RESET"


def test_restore_is_logged_in_restored_database(client, db, tmp_path):
    import sqlite3
    from app.core.backup import get_live_db_path
    login(client, make_employee(db, role=UserRole.ADMIN))
    snapshot = tmp_path / "snapshot.db"
    with sqlite3.connect(get_live_db_path()) as src, sqlite3.connect(snapshot) as dst:
        src.backup(dst)
    resp = client.post("/api/backup/restore-upload", files={"file": ("snapshot.db", snapshot.read_bytes())})
    assert resp.status_code == 200, resp.text
    entry = _log(client)[0]
    assert (entry["action"], entry["target"]) == ("DB_RESTORED", "Upload: snapshot.db")


def test_audit_log_is_admin_only(client, db):
    login(client, make_employee(db, role=UserRole.PLANNER))
    assert client.get("/api/audit-log/").status_code == 403
