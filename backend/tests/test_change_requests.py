from app.models.models import UserRole

from tests.conftest import login, make_employee


def _setup_project_with_psp(client, db, project_number="24-100"):
    login(client, make_employee(db, role=UserRole.PLANNER))
    create_resp = client.post("/api/projects/", json={"project_number": project_number, "name": "Budget-Test"})
    project = create_resp.json()
    psp_id = project["psp_elements"][0]["id"]
    return project["id"], psp_id


def test_change_request_total_hours_and_cost(client, db):
    project_id, psp_id = _setup_project_with_psp(client, db)
    resp = client.post(f"/api/projects/{project_id}/change-requests", json={
        "psp_element_id": psp_id, "number": "VR-1", "description": "Zusatzaufwand",
        "hours": 5, "persons": 2, "hourly_rate": 80,
    })
    assert resp.status_code == 201
    body = resp.json()
    assert body["total_hours"] == 10
    assert body["total_cost"] == 800


def test_change_request_for_psp_of_other_project_rejected(client, db):
    project_id, _ = _setup_project_with_psp(client, db, "24-101")
    _, other_psp_id = _setup_project_with_psp(client, db, "24-102")
    resp = client.post(f"/api/projects/{project_id}/change-requests", json={
        "psp_element_id": other_psp_id, "number": "VR-1", "description": "x",
    })
    assert resp.status_code == 400


def test_project_kpis_budget_only_counts_approved_change_requests(client, db):
    project_id, psp_id = _setup_project_with_psp(client, db, "24-103")
    client.put(f"/api/projects/{project_id}/psp/{psp_id}", json={
        "code": "24-103-20-200-220-100", "budget_hours": 20,
    })
    client.post(f"/api/projects/{project_id}/change-requests", json={
        "psp_element_id": psp_id, "number": "VR-approved", "description": "approved",
        "hours": 5, "persons": 2, "hourly_rate": 50, "is_approved": True,
    })
    client.post(f"/api/projects/{project_id}/change-requests", json={
        "psp_element_id": psp_id, "number": "VR-pending", "description": "pending",
        "hours": 100, "persons": 1, "hourly_rate": 50, "is_approved": False,
    })

    kpis = client.get("/api/dashboard/project-kpis").json()
    entry = next(k for k in kpis if k["id"] == project_id)
    # 20 (PSP budget) + 5*2 (approved VR) = 30 — the 100h pending VR must not count
    assert entry["budget_hours"] == 30


def test_project_kpis_utilization_reflects_booked_hours(client, db):
    project_id, psp_id = _setup_project_with_psp(client, db, "24-104")
    client.put(f"/api/projects/{project_id}/psp/{psp_id}", json={
        "code": "24-104-20-200-220-100", "budget_hours": 20,
    })
    client.post("/api/bookings/", json={
        "project_id": project_id, "psp_element_id": psp_id,
        "placeholder_name": "N.N.", "start_date": "2026-09-07", "end_date": "2026-09-07",
        "total_hours": 10,
    })

    kpis = client.get("/api/dashboard/project-kpis").json()
    entry = next(k for k in kpis if k["id"] == project_id)
    assert entry["budget_hours"] == 20
    assert entry["booked_hours"] == 10
    assert entry["budget_utilization_pct"] == 50.0
    assert entry["is_over_budget"] is False
