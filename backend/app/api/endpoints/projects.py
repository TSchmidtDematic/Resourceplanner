from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from app.db.database import get_db
from app.models.models import Project, PSPElement, PSPTemplate, ProjectStatus, Booking, Employee, ChangeRequest
from app.schemas.schemas import (
    ProjectCreate, ProjectRead, ProjectUpdate, ProjectListRead,
    PSPElementCreate, PSPElementRead,
    ChangeRequestCreate, ChangeRequestRead,
)
from app.core.project_status import sync_completed_projects
from app.core.deps import require_planner

router = APIRouter()


def _generate_psp_elements(project: Project, db: Session) -> List[PSPElement]:
    """Automatische PSP-Generierung anhand der in Stammdaten gepflegten Vorlagen."""
    category = project.machine_type.category if project.machine_type else None
    templates = (
        db.query(PSPTemplate)
        .filter(or_(PSPTemplate.machine_category.is_(None), PSPTemplate.machine_category == category))
        .order_by(PSPTemplate.sort_order)
        .all()
    )
    elements = []
    for tpl in templates:
        try:
            code = tpl.code_template.format(num=project.project_number)
        except (KeyError, IndexError):
            continue  # fehlerhafte Vorlage überspringen, nicht das ganze Projekt blockieren
        elements.append(PSPElement(
            project_id=project.id,
            code=code,
            description=tpl.description,
            trade_id=tpl.trade_id,
        ))
    return elements


@router.get("/", response_model=List[ProjectListRead])
def list_projects(
    status: Optional[ProjectStatus] = None,
    include_archived: bool = False,
    db: Session = Depends(get_db),
):
    sync_completed_projects(db)
    q = db.query(Project).options(joinedload(Project.machine_type))
    if status:
        q = q.filter(Project.status == status)
    if not include_archived:
        q = q.filter(Project.is_archived.is_(False))
    projects = q.order_by(Project.start_date.desc().nullslast(), Project.project_number).all()

    assigned_project_ids = {
        pid for (pid,) in db.query(Booking.project_id).filter(Booking.employee_id.isnot(None)).distinct().all()
    }
    for p in projects:
        p.has_assigned_employee = p.id in assigned_project_ids
    return projects


@router.post("/", response_model=ProjectRead, status_code=201)
def create_project(
    data: ProjectCreate,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    existing = db.query(Project).filter(Project.project_number == data.project_number).first()
    if existing:
        raise HTTPException(400, f"Projektnummer {data.project_number} bereits vorhanden")

    project = Project(**data.model_dump())
    db.add(project)
    db.flush()  # ID erzeugen

    psp_elements = _generate_psp_elements(project, db)
    db.add_all(psp_elements)
    db.commit()
    db.refresh(project)
    return _load_full(project.id, db)


@router.get("/{project_id}", response_model=ProjectRead)
def get_project(project_id: int, db: Session = Depends(get_db)):
    sync_completed_projects(db)
    return _load_full_or_404(project_id, db)


@router.put("/{project_id}", response_model=ProjectRead)
def update_project(
    project_id: int, data: ProjectUpdate,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    project = db.get(Project, project_id)
    if not project:
        raise HTTPException(404, "Projekt nicht gefunden")
    # exclude_unset (not exclude_none) so optional text fields can be explicitly cleared
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(project, k, v)
    db.commit()
    return _load_full(project_id, db)


@router.delete("/{project_id}", status_code=204)
def delete_project(
    project_id: int,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    project = db.get(Project, project_id)
    if not project:
        raise HTTPException(404, "Projekt nicht gefunden")
    booking_count = db.query(Booking).filter(Booking.project_id == project_id).count()
    if booking_count > 0:
        raise HTTPException(
            400,
            f"Projekt hat {booking_count} Buchung(en) und kann nicht gelöscht werden. "
            "Setzen Sie den Status stattdessen auf 'Abgebrochen', um es zu archivieren.",
        )
    db.delete(project)
    db.commit()


# ─── PSP-Elemente ─────────────────────────────────────────────────────────────

@router.get("/{project_id}/psp", response_model=List[PSPElementRead])
def list_psp(project_id: int, db: Session = Depends(get_db)):
    _load_full_or_404(project_id, db)
    return db.query(PSPElement).filter(PSPElement.project_id == project_id).all()


@router.post("/{project_id}/psp", response_model=PSPElementRead, status_code=201)
def add_psp(
    project_id: int, data: PSPElementCreate,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    _load_full_or_404(project_id, db)
    psp = PSPElement(project_id=project_id, **data.model_dump())
    db.add(psp)
    db.commit()
    db.refresh(psp)
    return psp


@router.put("/{project_id}/psp/{psp_id}", response_model=PSPElementRead)
def update_psp(
    project_id: int, psp_id: int, data: PSPElementCreate,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    psp = db.get(PSPElement, psp_id)
    if not psp or psp.project_id != project_id:
        raise HTTPException(404, "PSP-Element nicht gefunden")
    for k, v in data.model_dump().items():
        setattr(psp, k, v)
    db.commit()
    db.refresh(psp)
    return psp


@router.delete("/{project_id}/psp/{psp_id}", status_code=204)
def delete_psp(
    project_id: int, psp_id: int,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    psp = db.get(PSPElement, psp_id)
    if not psp or psp.project_id != project_id:
        raise HTTPException(404, "PSP-Element nicht gefunden")
    booking_count = db.query(Booking).filter(Booking.psp_element_id == psp_id).count()
    if booking_count > 0:
        raise HTTPException(
            400,
            f"PSP-Element hat {booking_count} Buchung(en) und kann nicht gelöscht werden.",
        )
    db.delete(psp)
    db.commit()


# ─── VR/CR (Variance Request / Change Request) ────────────────────────────────

def _check_psp_belongs_to_project(psp_element_id: int, project_id: int, db: Session) -> None:
    psp = db.get(PSPElement, psp_element_id)
    if not psp or psp.project_id != project_id:
        raise HTTPException(400, "PSP-Element gehört nicht zu diesem Projekt")


@router.get("/{project_id}/change-requests", response_model=List[ChangeRequestRead])
def list_change_requests(project_id: int, db: Session = Depends(get_db)):
    _load_full_or_404(project_id, db)
    return (
        db.query(ChangeRequest)
        .filter(ChangeRequest.project_id == project_id)
        .order_by(ChangeRequest.created_at)
        .all()
    )


@router.post("/{project_id}/change-requests", response_model=ChangeRequestRead, status_code=201)
def add_change_request(
    project_id: int, data: ChangeRequestCreate,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    _load_full_or_404(project_id, db)
    _check_psp_belongs_to_project(data.psp_element_id, project_id, db)
    cr = ChangeRequest(project_id=project_id, **data.model_dump())
    db.add(cr)
    db.commit()
    db.refresh(cr)
    return cr


@router.put("/{project_id}/change-requests/{cr_id}", response_model=ChangeRequestRead)
def update_change_request(
    project_id: int, cr_id: int, data: ChangeRequestCreate,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    cr = db.get(ChangeRequest, cr_id)
    if not cr or cr.project_id != project_id:
        raise HTTPException(404, "VR/CR nicht gefunden")
    _check_psp_belongs_to_project(data.psp_element_id, project_id, db)
    for k, v in data.model_dump().items():
        setattr(cr, k, v)
    db.commit()
    db.refresh(cr)
    return cr


@router.delete("/{project_id}/change-requests/{cr_id}", status_code=204)
def delete_change_request(
    project_id: int, cr_id: int,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    cr = db.get(ChangeRequest, cr_id)
    if not cr or cr.project_id != project_id:
        raise HTTPException(404, "VR/CR nicht gefunden")
    db.delete(cr)
    db.commit()


@router.post("/{project_id}/regenerate-psp", response_model=List[PSPElementRead])
def regenerate_psp(
    project_id: int,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    """PSP-Elemente neu generieren (löscht bestehende)."""
    project = _load_full_or_404(project_id, db)
    db.query(PSPElement).filter(PSPElement.project_id == project_id).delete()
    db.flush()
    psp_elements = _generate_psp_elements(project, db)
    db.add_all(psp_elements)
    db.commit()
    return db.query(PSPElement).filter(PSPElement.project_id == project_id).all()


# ─── Helpers ─────────────────────────────────────────────────────────────────

def _load_full(project_id: int, db: Session) -> Project:
    return (
        db.query(Project)
        .options(
            joinedload(Project.machine_type),
            joinedload(Project.load_handling_device),
            joinedload(Project.psp_elements),
        )
        .filter(Project.id == project_id)
        .first()
    )


def _load_full_or_404(project_id: int, db: Session) -> Project:
    p = _load_full(project_id, db)
    if not p:
        raise HTTPException(404, "Projekt nicht gefunden")
    return p
