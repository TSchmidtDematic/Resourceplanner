from app.models.models import UserRole

from tests.conftest import login, make_employee


def test_login_success_sets_cookie(client, db):
    emp = make_employee(db, role=UserRole.ADMIN, password="Secret123")
    resp = client.post("/api/auth/login", data={"username": emp.email, "password": "Secret123"})
    assert resp.status_code == 200
    assert "access_token" in resp.cookies


def test_login_wrong_password_rejected(client, db):
    emp = make_employee(db, role=UserRole.ADMIN, password="Secret123")
    resp = client.post("/api/auth/login", data={"username": emp.email, "password": "WrongPassword1"})
    assert resp.status_code == 401


def test_login_unknown_email_rejected(client):
    resp = client.post("/api/auth/login", data={"username": "nobody@example.com", "password": "Secret123"})
    assert resp.status_code == 401


def test_me_without_login_is_401(client):
    resp = client.get("/api/auth/me")
    assert resp.status_code == 401


def test_me_returns_current_user(client, db):
    emp = make_employee(db, role=UserRole.PLANNER, first_name="Ada")
    login(client, emp)
    resp = client.get("/api/auth/me")
    assert resp.status_code == 200
    assert resp.json()["first_name"] == "Ada"


def test_resource_role_cannot_create_project(client, db):
    emp = make_employee(db, role=UserRole.RESOURCE)
    login(client, emp)
    resp = client.post("/api/projects/", json={"project_number": "P-1", "name": "Test"})
    assert resp.status_code == 403


def test_planner_role_can_create_project(client, db):
    emp = make_employee(db, role=UserRole.PLANNER)
    login(client, emp)
    resp = client.post("/api/projects/", json={"project_number": "P-1", "name": "Test"})
    assert resp.status_code == 201


def test_logout_clears_cookie(client, db):
    emp = make_employee(db, role=UserRole.ADMIN)
    login(client, emp)
    resp = client.post("/api/auth/logout")
    assert resp.status_code == 204
    assert client.get("/api/auth/me").status_code == 401


def test_login_email_is_case_insensitive(client, db):
    emp = make_employee(db, role=UserRole.ADMIN, password="Secret123")
    emp.email = "Max.Muster@Example.com"
    db.commit()
    resp = client.post("/api/auth/login", data={"username": " max.muster@example.com", "password": "Secret123"})
    assert resp.status_code == 200
