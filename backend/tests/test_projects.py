from app.models.models import MachineCategory, UserRole

from tests.conftest import login, make_employee, make_machine_type


def _planner_client(client, db):
    login(client, make_employee(db, role=UserRole.PLANNER))
    return client


def test_create_project_generates_psp_elements_for_machine_category(client, db):
    _planner_client(client, db)
    machine_type = make_machine_type(db, category=MachineCategory.UNITLOAD)

    resp = client.post("/api/projects/", json={
        "project_number": "24-001",
        "name": "Testprojekt",
        "machine_type_id": machine_type.id,
    })
    assert resp.status_code == 201
    body = resp.json()
    codes = {psp["code"] for psp in body["psp_elements"]}
    # Generic PM element (machine_category=None) + 4 UNITLOAD-specific elements
    assert codes == {
        "24-001-20-200-220-100",
        "24-001-20-350-440-100",
        "24-001-20-350-440-200",
        "24-001-20-350-440-300",
        "24-001-20-350-440-400",
    }


def test_create_project_without_machine_type_gets_generic_psp_only(client, db):
    _planner_client(client, db)
    resp = client.post("/api/projects/", json={"project_number": "24-002", "name": "Ohne Maschine"})
    assert resp.status_code == 201
    codes = [psp["code"] for psp in resp.json()["psp_elements"]]
    assert codes == ["24-002-20-200-220-100"]


def test_duplicate_project_number_rejected(client, db):
    _planner_client(client, db)
    payload = {"project_number": "24-003", "name": "Erstes"}
    assert client.post("/api/projects/", json=payload).status_code == 201
    resp = client.post("/api/projects/", json={"project_number": "24-003", "name": "Zweites"})
    assert resp.status_code == 400


def test_regenerate_psp_replaces_existing_elements(client, db):
    _planner_client(client, db)
    mt_unitload = make_machine_type(db, category=MachineCategory.UNITLOAD)
    create_resp = client.post("/api/projects/", json={
        "project_number": "24-004", "name": "Wechsel", "machine_type_id": mt_unitload.id,
    })
    project_id = create_resp.json()["id"]
    assert len(create_resp.json()["psp_elements"]) == 5

    mt_miniload = make_machine_type(db, category=MachineCategory.MINILOAD, model_code="ML-1")
    client.put(f"/api/projects/{project_id}", json={"machine_type_id": mt_miniload.id})

    resp = client.post(f"/api/projects/{project_id}/regenerate-psp")
    assert resp.status_code == 200
    codes = {psp["code"] for psp in resp.json()}
    assert codes == {
        "24-004-20-200-220-100",
        "24-004-20-350-450-100",
        "24-004-20-350-450-200",
        "24-004-20-350-450-300",
        "24-004-20-350-450-400",
    }


def test_archived_project_hidden_from_default_list(client, db):
    _planner_client(client, db)
    create_resp = client.post("/api/projects/", json={"project_number": "24-005", "name": "Archiv-Test"})
    project_id = create_resp.json()["id"]

    client.put(f"/api/projects/{project_id}", json={"is_archived": True})

    default_list = client.get("/api/projects/").json()
    assert project_id not in [p["id"] for p in default_list]

    with_archived = client.get("/api/projects/?include_archived=true").json()
    assert project_id in [p["id"] for p in with_archived]
    assert next(p for p in with_archived if p["id"] == project_id)["is_archived"] is True


def test_reactivating_project_makes_it_visible_again(client, db):
    _planner_client(client, db)
    create_resp = client.post("/api/projects/", json={"project_number": "24-006", "name": "Reaktivierung"})
    project_id = create_resp.json()["id"]
    client.put(f"/api/projects/{project_id}", json={"is_archived": True})

    client.put(f"/api/projects/{project_id}", json={"is_archived": False})

    default_list = client.get("/api/projects/").json()
    assert project_id in [p["id"] for p in default_list]
