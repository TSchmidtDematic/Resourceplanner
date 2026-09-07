from datetime import date

from app.models.models import (
    AbsenceType, Absence, EmployeeSkill, MachineCategory, MachineType,
    MachineTypeSkill, Project, UserRole,
)

from tests.conftest import login, make_employee, make_machine_type, make_skill


def _planner(client, db):
    planner = make_employee(db, role=UserRole.PLANNER)
    login(client, planner)
    return planner


def _project(db, **overrides):
    defaults = dict(project_number=f"P-{overrides.pop('suffix', '1')}", name="Validate-Test")
    defaults.update(overrides)
    project = Project(**defaults)
    db.add(project)
    db.commit()
    db.refresh(project)
    return project


def _validate(client, employee_id, project_id, start, end, **params):
    return client.get("/api/bookings/validate", params={
        "employee_id": employee_id, "project_id": project_id,
        "start_date": start, "end_date": end, **params,
    })


def test_validate_clean_booking_has_no_clashes(client, db):
    _planner(client, db)
    resource = make_employee(db, role=UserRole.RESOURCE)
    project = _project(db, suffix="1")

    resp = _validate(client, resource.id, project.id, "2026-09-07", "2026-09-11")
    assert resp.status_code == 200
    body = resp.json()
    assert body["clashes"] == []
    assert body["is_blocking"] is False


def test_validate_flags_missing_required_skill(client, db):
    _planner(client, db)
    resource = make_employee(db, role=UserRole.RESOURCE)
    skill = make_skill(db, name="Schweißen")
    machine_type = make_machine_type(db, category=MachineCategory.UNITLOAD)
    db.add(MachineTypeSkill(machine_type_id=machine_type.id, skill_id=skill.id))
    db.commit()
    project = _project(db, suffix="2", machine_type_id=machine_type.id)

    resp = _validate(client, resource.id, project.id, "2026-09-07", "2026-09-11")
    body = resp.json()
    assert body["is_blocking"] is True
    assert any(c["clash_type"] == "MISSING_SKILL" for c in body["clashes"])


def test_validate_no_clash_when_employee_has_required_skill(client, db):
    _planner(client, db)
    resource = make_employee(db, role=UserRole.RESOURCE)
    skill = make_skill(db, name="Schweißen")
    machine_type = make_machine_type(db, category=MachineCategory.UNITLOAD)
    db.add(MachineTypeSkill(machine_type_id=machine_type.id, skill_id=skill.id))
    db.add(EmployeeSkill(employee_id=resource.id, skill_id=skill.id, valid_until=None))
    db.commit()
    project = _project(db, suffix="3", machine_type_id=machine_type.id)

    resp = _validate(client, resource.id, project.id, "2026-09-07", "2026-09-11")
    assert resp.json()["is_blocking"] is False


def test_validate_flags_absence_overlap(client, db):
    _planner(client, db)
    resource = make_employee(db, role=UserRole.RESOURCE)
    db.add(Absence(employee_id=resource.id, absence_type=AbsenceType.VACATION,
                    start_date=date(2026, 9, 9), end_date=date(2026, 9, 9)))
    db.commit()
    project = _project(db, suffix="4")

    resp = _validate(client, resource.id, project.id, "2026-09-07", "2026-09-11")
    body = resp.json()
    assert body["is_blocking"] is True
    assert any(c["clash_type"] == "ABSENCE_CONFLICT" for c in body["clashes"])


def test_validate_flags_daily_overload_against_existing_booking(client, db):
    _planner(client, db)
    resource = make_employee(db, role=UserRole.RESOURCE, hours_per_day=10.0)
    project = _project(db, suffix="5")
    client.post("/api/bookings/", json={
        "project_id": project.id, "employee_id": resource.id,
        "booking_type": "HARD", "start_date": "2026-09-07", "end_date": "2026-09-07",
        "hours_per_day": 6.0,
    })

    resp = _validate(client, resource.id, project.id, "2026-09-07", "2026-09-07", hours_per_day=6.0)
    body = resp.json()
    assert body["is_blocking"] is True
    assert any(c["clash_type"] == "DAILY_HOURS_EXCEEDED" for c in body["clashes"])


def test_validate_excludes_own_booking_id_in_edit_mode(client, db):
    _planner(client, db)
    resource = make_employee(db, role=UserRole.RESOURCE, hours_per_day=10.0)
    project = _project(db, suffix="6")
    created = client.post("/api/bookings/", json={
        "project_id": project.id, "employee_id": resource.id,
        "booking_type": "HARD", "start_date": "2026-09-07", "end_date": "2026-09-07",
        "hours_per_day": 6.0,
    }).json()

    # Editing the same booking to 6h should not clash with itself
    resp = _validate(client, resource.id, project.id, "2026-09-07", "2026-09-07",
                      hours_per_day=6.0, booking_id=created["id"])
    assert resp.json()["is_blocking"] is False


def test_validate_does_not_check_project_dates(client, db):
    """The /validate endpoint never passes project_start/project_end into
    compute_clashes_for_booking (see bookings.py validate_booking), so a
    booking outside the project's date range currently raises no clash here
    even though _check_project_date_clash itself supports it (see
    test_gantt_logic.py). This test locks in that current behavior; if the
    endpoint is later wired up to pass project dates through, this test should
    be updated to expect an OUTSIDE_PROJECT_DATES warning instead."""
    _planner(client, db)
    resource = make_employee(db, role=UserRole.RESOURCE)
    project = _project(db, suffix="7", start_date=date(2026, 9, 10), end_date=date(2026, 9, 20))

    resp = _validate(client, resource.id, project.id, "2026-09-07", "2026-09-11")
    body = resp.json()
    assert not any(c["clash_type"] == "OUTSIDE_PROJECT_DATES" for c in body["clashes"])
    assert body["is_blocking"] is False


def test_resource_role_can_view_but_not_create_booking(client, db):
    project = _project(db, suffix="8")
    resource = make_employee(db, role=UserRole.RESOURCE)
    login(client, resource)

    assert client.get("/api/bookings/").status_code == 200
    resp = client.post("/api/bookings/", json={
        "project_id": project.id, "start_date": "2026-09-07", "end_date": "2026-09-07",
    })
    assert resp.status_code == 403


def test_create_booking_then_fetch_it(client, db):
    _planner(client, db)
    project = _project(db, suffix="9")
    resource = make_employee(db, role=UserRole.RESOURCE)

    created = client.post("/api/bookings/", json={
        "project_id": project.id, "employee_id": resource.id,
        "start_date": "2026-09-07", "end_date": "2026-09-11", "hours_per_day": 8,
    })
    assert created.status_code == 201
    booking_id = created.json()["id"]

    fetched = client.get(f"/api/bookings/{booking_id}")
    assert fetched.status_code == 200
    assert fetched.json()["employee"]["id"] == resource.id
