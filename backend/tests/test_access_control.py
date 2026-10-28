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
    client.cookies.set("access_token", old)
    assert client.get("/api/auth/me").status_code == 401
