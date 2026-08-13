from datetime import date
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models.models import Absence, Employee, UserRole
from app.core.deps import get_current_user
from app.schemas.schemas import AbsenceCreate, AbsenceUpdate, AbsenceRead
from app.api.endpoints.gantt import _build_absence_read

router = APIRouter()


def _ensure_own_or_planner(current_user: Employee, target_employee_id: int) -> None:
    """Mitarbeiter (RESOURCE) dürfen nur ihre eigenen Abwesenheiten verwalten;
    Planer und Admins dürfen das für jeden Mitarbeiter."""
    if current_user.role == UserRole.RESOURCE and current_user.id != target_employee_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Mitarbeiter können nur eigene Abwesenheiten verwalten.",
        )


@router.get("/", response_model=List[AbsenceRead])
def list_absences(
    employee_id: Optional[int] = None,
    start: Optional[date] = None,
    end: Optional[date] = None,
    current_user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Absence)
    if employee_id:
        q = q.filter(Absence.employee_id == employee_id)
    if start:
        q = q.filter(Absence.end_date >= start)
    if end:
        q = q.filter(Absence.start_date <= end)
    absences = q.order_by(Absence.start_date).all()

    # Wie im Gantt-Chart: Mitarbeiter (RESOURCE) sehen bei Kolleg:innen nur, DASS
    # sie abwesend sind, nicht Art/Notizen (Datenschutz, siehe gantt.py).
    is_resource = current_user.role == UserRole.RESOURCE
    return [
        _build_absence_read(a, mask=is_resource and a.employee_id != current_user.id)
        for a in absences
    ]


@router.post("/", response_model=AbsenceRead, status_code=201)
def create_absence(
    data: AbsenceCreate, employee_id: int,
    current_user: Employee = Depends(get_current_user), db: Session = Depends(get_db),
):
    _ensure_own_or_planner(current_user, employee_id)
    if not db.get(Employee, employee_id):
        raise HTTPException(404, "Mitarbeiter nicht gefunden")
    absence = Absence(**data.model_dump(), employee_id=employee_id)
    db.add(absence)
    db.commit()
    db.refresh(absence)
    return absence


@router.put("/{absence_id}", response_model=AbsenceRead)
def update_absence(
    absence_id: int, data: AbsenceUpdate,
    current_user: Employee = Depends(get_current_user), db: Session = Depends(get_db),
):
    absence = db.get(Absence, absence_id)
    if not absence:
        raise HTTPException(404, "Abwesenheit nicht gefunden")
    _ensure_own_or_planner(current_user, absence.employee_id)
    if data.employee_id is not None:
        if not db.get(Employee, data.employee_id):
            raise HTTPException(404, "Mitarbeiter nicht gefunden")
        _ensure_own_or_planner(current_user, data.employee_id)
    for k, v in data.model_dump(exclude_none=True).items():
        setattr(absence, k, v)
    db.commit()
    db.refresh(absence)
    return absence


@router.delete("/{absence_id}", status_code=204)
def delete_absence(
    absence_id: int,
    current_user: Employee = Depends(get_current_user), db: Session = Depends(get_db),
):
    absence = db.get(Absence, absence_id)
    if not absence:
        raise HTTPException(404, "Abwesenheit nicht gefunden")
    _ensure_own_or_planner(current_user, absence.employee_id)
    db.delete(absence)
    db.commit()
