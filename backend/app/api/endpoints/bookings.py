import json
from datetime import date, datetime
from typing import List, Optional
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, joinedload

from app.db.database import get_db
from app.models.models import (
    Absence, Booking, Project, Employee, EmployeeSkill, Visa,
    MachineType, MachineTypeSkill, BookingType, WorkLocation, UserRole,
    BookingHistory, BookingHistoryAction,
)
from app.schemas.schemas import BookingCreate, BookingRead, BookingUpdate, BookingHistoryRead
from app.core.deps import require_planner, get_current_user
from app.core.planning_settings import get_or_create_planning_settings
from app.api.endpoints.gantt import ClashDetail, compute_clashes_for_booking, _detect_daily_overload

router = APIRouter()


def _serialize_value(v):
    if isinstance(v, (date, datetime)):
        return v.isoformat()
    if hasattr(v, "value"):  # Enum
        return v.value
    return v


def _booking_label(booking: Booking, db: Session) -> str:
    project = db.get(Project, booking.project_id)
    project_label = f"{project.project_number} — {project.name}" if project else f"Projekt #{booking.project_id}"
    if booking.employee_id:
        emp = db.get(Employee, booking.employee_id)
        person = f"{emp.last_name}, {emp.first_name}" if emp else f"Mitarbeiter #{booking.employee_id}"
    else:
        person = booking.placeholder_name or "Platzhalter"
    return f"{project_label} — {person}"


def _record_history(
    db: Session, booking: Booking, action: BookingHistoryAction,
    changed_by: Employee, changes: Optional[list] = None,
) -> None:
    db.add(BookingHistory(
        booking_id=booking.id,
        project_id=booking.project_id,
        action=action,
        changed_by_id=changed_by.id,
        booking_label=_booking_label(booking, db),
        changes_json=json.dumps(changes) if changes else None,
    ))


def _to_history_read(entry: BookingHistory) -> BookingHistoryRead:
    return BookingHistoryRead(
        id=entry.id,
        booking_id=entry.booking_id,
        project_id=entry.project_id,
        action=entry.action,
        changed_at=entry.changed_at,
        booking_label=entry.booking_label,
        changed_by=entry.changed_by,
        changes=json.loads(entry.changes_json) if entry.changes_json else [],
    )


def _query_history(db: Session, **filters) -> List[BookingHistoryRead]:
    q = db.query(BookingHistory).options(joinedload(BookingHistory.changed_by))
    for attr, value in filters.items():
        q = q.filter(getattr(BookingHistory, attr) == value)
    entries = q.order_by(BookingHistory.changed_at.desc()).all()
    return [_to_history_read(e) for e in entries]


class ValidateResponse(BaseModel):
    clashes: List[ClashDetail]
    is_blocking: bool


@router.get("/validate", response_model=ValidateResponse)
def validate_booking(
    employee_id: int,
    project_id: int,
    start_date: date,
    end_date: date,
    hours_per_day: float = 10.0,
    work_location: WorkLocation = WorkLocation.OFFICE,
    overtime_planned: bool = False,
    booking_id: Optional[int] = None,  # exclude this booking in overlap check (edit mode)
    db: Session = Depends(get_db),
):
    """Real-time clash check called from the BookingModal before saving."""
    employee = (
        db.query(Employee)
        .options(
            joinedload(Employee.skills),
            joinedload(Employee.visas),
            joinedload(Employee.absences),
        )
        .filter(Employee.id == employee_id)
        .first()
    )
    if not employee:
        raise HTTPException(404, "Mitarbeiter nicht gefunden")

    project = (
        db.query(Project)
        .options(
            joinedload(Project.machine_type)
            .joinedload(MachineType.required_skills)
            .joinedload(MachineTypeSkill.skill)
        )
        .filter(Project.id == project_id)
        .first()
    )
    if not project:
        raise HTTPException(404, "Projekt nicht gefunden")

    # Build a temporary Booking-like object for the helpers
    class _TempBooking:
        pass
    temp = _TempBooking()
    temp.id = -1  # sentinel, never collides with real (positive) booking ids
    temp.start_date = start_date
    temp.end_date = end_date
    temp.travel_out = False
    temp.travel_back = False
    temp.employee_id = employee_id
    temp.booking_type = BookingType.HARD
    temp.hours_per_day = hours_per_day
    temp.work_location = work_location
    temp.overtime_planned = overtime_planned

    # Andere Buchungen desselben Mitarbeiters, die sich mit dem geprüften Zeitraum
    # überschneiden — Grundlage für die Tagesstunden-Prüfung (nicht mehr reiner
    # Datumsüberlapp, siehe _detect_daily_overload).
    existing = (
        db.query(Booking)
        .filter(
            Booking.employee_id == employee_id,
            Booking.end_date >= start_date,
            Booking.start_date <= end_date,
        )
        .all()
    )
    if booking_id:
        existing = [b for b in existing if b.id != booking_id]

    planning_settings = get_or_create_planning_settings(db)
    overload_info = _detect_daily_overload(
        [temp] + existing,  # type: ignore[list-item]
        daily_hours=employee.hours_per_day,
        overtime_quota_pct=planning_settings.site_overtime_quota_pct,
        max_daily_hours_overtime=planning_settings.max_daily_hours_overtime,
    )

    emp_skills = {es.skill_id: es.valid_until for es in employee.skills}
    required_skills = [
        (mts.skill_id, mts.skill.name)
        for mts in (project.machine_type.required_skills if project.machine_type else [])
    ]

    clashes = compute_clashes_for_booking(
        booking=temp,  # type: ignore[arg-type]
        overloaded_dates=overload_info[temp.id]["days"],
        required_skills=required_skills,
        employee_skills=emp_skills,
        employee_visas=list(employee.visas),
        project_country=project.country,
        employee_absences=list(employee.absences),
    )

    is_blocking = any(c.severity == "ERROR" for c in clashes)
    return ValidateResponse(clashes=clashes, is_blocking=is_blocking)


@router.get("/history/project/{project_id}", response_model=List[BookingHistoryRead])
def get_project_booking_history(project_id: int, db: Session = Depends(get_db)):
    """Änderungshistorie aller Buchungen eines Projekts, inkl. bereits gelöschter."""
    return _query_history(db, project_id=project_id)


@router.get("/", response_model=List[BookingRead])
def list_bookings(
    project_id: Optional[int] = None,
    employee_id: Optional[int] = None,
    start: Optional[date] = None,
    end: Optional[date] = None,
    db: Session = Depends(get_db),
):
    q = db.query(Booking).options(joinedload(Booking.employee))
    if project_id:
        q = q.filter(Booking.project_id == project_id)
    if employee_id:
        q = q.filter(Booking.employee_id == employee_id)
    if start:
        q = q.filter(Booking.end_date >= start)
    if end:
        q = q.filter(Booking.start_date <= end)
    return q.order_by(Booking.start_date).all()


@router.post("/", response_model=BookingRead, status_code=201)
def create_booking(data: BookingCreate, current_user: Employee = Depends(require_planner), db: Session = Depends(get_db)):
    if not db.get(Project, data.project_id):
        raise HTTPException(404, "Projekt nicht gefunden")
    if data.employee_id and not db.get(Employee, data.employee_id):
        raise HTTPException(404, "Mitarbeiter nicht gefunden")
    booking = Booking(**data.model_dump())
    db.add(booking)
    db.commit()
    db.refresh(booking)
    _record_history(db, booking, BookingHistoryAction.CREATED, current_user)
    db.commit()
    return _load_full(booking.id, db)


@router.get("/{booking_id}", response_model=BookingRead)
def get_booking(booking_id: int, db: Session = Depends(get_db)):
    booking = _load_full(booking_id, db)
    if not booking:
        raise HTTPException(404, "Buchung nicht gefunden")
    return booking


@router.get("/{booking_id}/history", response_model=List[BookingHistoryRead])
def get_booking_history(booking_id: int, db: Session = Depends(get_db)):
    return _query_history(db, booking_id=booking_id)


@router.put("/{booking_id}", response_model=BookingRead)
def update_booking(booking_id: int, data: BookingUpdate, current_user: Employee = Depends(require_planner), db: Session = Depends(get_db)):
    booking = db.get(Booking, booking_id)
    if not booking:
        raise HTTPException(404, "Buchung nicht gefunden")
    changes = []
    for k, v in data.model_dump(exclude_none=True).items():
        old = getattr(booking, k)
        if old != v:
            changes.append({"field": k, "old": _serialize_value(old), "new": _serialize_value(v)})
        setattr(booking, k, v)
    if changes:
        _record_history(db, booking, BookingHistoryAction.UPDATED, current_user, changes)
    db.commit()
    return _load_full(booking_id, db)


class BookingCompleteUpdate(BaseModel):
    completed: bool


@router.post("/{booking_id}/complete", response_model=BookingRead)
def set_booking_completed(
    booking_id: int, data: BookingCompleteUpdate,
    current_user: Employee = Depends(get_current_user), db: Session = Depends(get_db),
):
    """Self-Service: der zugewiesene Mitarbeiter meldet seinen Einsatz als
    (nicht mehr) abgeschlossen. Bewusst ein eigener, schmaler Endpoint statt
    RESOURCE Zugriff auf den allgemeinen PUT zu geben — damit kann nur genau
    dieses eine Feld geändert werden, nicht z.B. Zeitraum oder Projekt."""
    booking = db.get(Booking, booking_id)
    if not booking:
        raise HTTPException(404, "Buchung nicht gefunden")
    if current_user.role == UserRole.RESOURCE and booking.employee_id != current_user.id:
        raise HTTPException(403, "Nur die eigene Buchung kann als abgeschlossen gemeldet werden.")
    if booking.completed != data.completed:
        _record_history(db, booking, BookingHistoryAction.UPDATED, current_user, [
            {"field": "completed", "old": booking.completed, "new": data.completed},
        ])
        booking.completed = data.completed
    db.commit()
    return _load_full(booking_id, db)


@router.delete("/{booking_id}", status_code=204)
def delete_booking(booking_id: int, current_user: Employee = Depends(require_planner), db: Session = Depends(get_db)):
    booking = db.get(Booking, booking_id)
    if not booking:
        raise HTTPException(404, "Buchung nicht gefunden")
    _record_history(db, booking, BookingHistoryAction.DELETED, current_user)
    db.delete(booking)
    db.commit()


def _load_full(booking_id: int, db: Session) -> Optional[Booking]:
    return (
        db.query(Booking)
        .options(joinedload(Booking.employee))
        .filter(Booking.id == booking_id)
        .first()
    )
