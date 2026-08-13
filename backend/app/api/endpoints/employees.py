from typing import List, Optional
from datetime import date, timedelta
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload

from app.db.database import get_db
from app.models.models import (
    Employee, EmployeeSkill, Visa, Booking, Project, ProjectStatus,
    Absence, AbsenceType, PublicHoliday, UserRole,
)
from app.schemas.schemas import (
    EmployeeCreate, EmployeeRead, EmployeeUpdate, EmployeeListRead,
    EmployeeSkillCreate, EmployeeSkillRead,
    VisaCreate, VisaRead, VacationSummary,
)
from app.core.deps import require_admin, require_planner
from app.core.project_status import sync_completed_projects
from app.core.german_holidays import holiday_dates_for_state
from app.api.endpoints.gantt import _absence_days_in_period

router = APIRouter()


@router.get("/", response_model=List[EmployeeListRead])
def list_employees(
    active_only: bool = True,
    department_id: Optional[int] = None,
    location_id: Optional[int] = None,
    db: Session = Depends(get_db),
):
    q = db.query(Employee).options(
        joinedload(Employee.department),
        joinedload(Employee.location),
    )
    if active_only:
        q = q.filter(Employee.is_active == True)
    if department_id:
        q = q.filter(Employee.department_id == department_id)
    if location_id:
        q = q.filter(Employee.location_id == location_id)
    return q.order_by(Employee.last_name, Employee.first_name).all()


@router.post("/", response_model=EmployeeRead, status_code=201)
def create_employee(
    data: EmployeeCreate,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    existing = db.query(Employee).filter(Employee.email == data.email).first()
    if existing:
        raise HTTPException(400, f"E-Mail {data.email} bereits vorhanden")
    emp = Employee(**data.model_dump())
    db.add(emp)
    db.commit()
    db.refresh(emp)
    return _load_full(emp.id, db)


@router.get("/{emp_id}", response_model=EmployeeRead)
def get_employee(emp_id: int, db: Session = Depends(get_db)):
    return _load_full_or_404(emp_id, db)


@router.get("/{emp_id}/vacation-summary", response_model=VacationSummary)
def get_vacation_summary(emp_id: int, year: int, db: Session = Depends(get_db)):
    emp = db.get(Employee, emp_id)
    if not emp:
        raise HTTPException(404, "Mitarbeiter nicht gefunden")

    year_start = date(year, 1, 1)
    year_end = date(year, 12, 31)
    year_holidays = (
        db.query(PublicHoliday)
        .filter(PublicHoliday.date >= year_start, PublicHoliday.date <= year_end)
        .all()
    )
    holiday_set = holiday_dates_for_state(year_holidays, emp.german_state)
    vacation_absences = (
        db.query(Absence)
        .filter(
            Absence.employee_id == emp_id,
            Absence.absence_type == AbsenceType.VACATION,
            Absence.end_date >= year_start,
            Absence.start_date <= year_end,
        )
        .all()
    )
    used_days = _absence_days_in_period(vacation_absences, year_start, year_end, holiday_set, emp.reduced_day_off)
    return VacationSummary(
        year=year,
        entitlement=emp.annual_vacation_days,
        used_days=used_days,
        remaining_days=round(emp.annual_vacation_days - used_days, 1),
    )


@router.put("/{emp_id}", response_model=EmployeeRead)
def update_employee(
    emp_id: int, data: EmployeeUpdate,
    current_user: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    emp = db.get(Employee, emp_id)
    if not emp:
        raise HTTPException(404, "Mitarbeiter nicht gefunden")
    # exclude_unset (not exclude_none) so reduced_day_off can be explicitly cleared to None
    updates = data.model_dump(exclude_unset=True)
    if "role" in updates and current_user.role != UserRole.ADMIN:
        raise HTTPException(403, "Nur Administratoren dürfen Rollen ändern")
    for k, v in updates.items():
        setattr(emp, k, v)
    db.commit()
    return _load_full(emp_id, db)


@router.delete("/{emp_id}", status_code=204)
def delete_employee(
    emp_id: int,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    emp = db.get(Employee, emp_id)
    if not emp:
        raise HTTPException(404, "Mitarbeiter nicht gefunden")
    emp.is_active = False
    db.commit()


@router.delete("/{emp_id}/permanent", status_code=204)
def delete_employee_permanently(
    emp_id: int, _: Employee = Depends(require_admin), db: Session = Depends(get_db),
):
    emp = db.get(Employee, emp_id)
    if not emp:
        raise HTTPException(404, "Mitarbeiter nicht gefunden")
    if emp.is_active:
        raise HTTPException(400, "Mitarbeiter muss zuerst deaktiviert werden")

    sync_completed_projects(db)

    # Bookings in still-running projects block deletion; bookings in
    # COMPLETED/CANCELLED projects do not — those projects stay as history.
    blocking_count = (
        db.query(Booking)
        .join(Project, Booking.project_id == Project.id)
        .filter(
            Booking.employee_id == emp_id,
            Project.status.notin_([ProjectStatus.COMPLETED, ProjectStatus.CANCELLED]),
        )
        .count()
    )
    if blocking_count > 0:
        raise HTTPException(
            400,
            f"Mitarbeiter hat {blocking_count} Buchung(en) in laufenden Projekten "
            "und kann nicht endgültig gelöscht werden",
        )

    # Detach bookings from historical (completed/cancelled) projects instead of
    # deleting them, so the project/booking history is preserved.
    db.query(Booking).filter(Booking.employee_id == emp_id).update(
        {Booking.employee_id: None}, synchronize_session=False
    )

    db.delete(emp)
    db.commit()


# ─── Skills ───────────────────────────────────────────────────────────────────

@router.get("/{emp_id}/skills", response_model=List[EmployeeSkillRead])
def list_employee_skills(emp_id: int, db: Session = Depends(get_db)):
    _load_full_or_404(emp_id, db)
    return (
        db.query(EmployeeSkill)
        .options(joinedload(EmployeeSkill.skill))
        .filter(EmployeeSkill.employee_id == emp_id)
        .all()
    )


@router.post("/{emp_id}/skills", response_model=EmployeeSkillRead, status_code=201)
def add_employee_skill(
    emp_id: int, data: EmployeeSkillCreate,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    _load_full_or_404(emp_id, db)
    es = EmployeeSkill(employee_id=emp_id, **data.model_dump())
    db.add(es)
    db.commit()
    db.refresh(es)
    return db.query(EmployeeSkill).options(joinedload(EmployeeSkill.skill)).get(es.id)


@router.delete("/{emp_id}/skills/{skill_assignment_id}", status_code=204)
def remove_employee_skill(
    emp_id: int, skill_assignment_id: int,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    es = db.get(EmployeeSkill, skill_assignment_id)
    if not es or es.employee_id != emp_id:
        raise HTTPException(404, "Qualifikation nicht gefunden")
    db.delete(es)
    db.commit()


# ─── Visa ────────────────────────────────────────────────────────────────────

@router.get("/{emp_id}/visas", response_model=List[VisaRead])
def list_visas(emp_id: int, db: Session = Depends(get_db)):
    _load_full_or_404(emp_id, db)
    return db.query(Visa).filter(Visa.employee_id == emp_id).all()


@router.post("/{emp_id}/visas", response_model=VisaRead, status_code=201)
def add_visa(
    emp_id: int, data: VisaCreate,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    _load_full_or_404(emp_id, db)
    visa = Visa(employee_id=emp_id, **data.model_dump())
    db.add(visa)
    db.commit()
    db.refresh(visa)
    return visa


@router.put("/{emp_id}/visas/{visa_id}", response_model=VisaRead)
def update_visa(
    emp_id: int, visa_id: int, data: VisaCreate,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    visa = db.get(Visa, visa_id)
    if not visa or visa.employee_id != emp_id:
        raise HTTPException(404, "Visum nicht gefunden")
    for k, v in data.model_dump().items():
        setattr(visa, k, v)
    db.commit()
    db.refresh(visa)
    return visa


@router.delete("/{emp_id}/visas/{visa_id}", status_code=204)
def delete_visa(
    emp_id: int, visa_id: int,
    _: Employee = Depends(require_planner), db: Session = Depends(get_db),
):
    visa = db.get(Visa, visa_id)
    if not visa or visa.employee_id != emp_id:
        raise HTTPException(404, "Visum nicht gefunden")
    db.delete(visa)
    db.commit()


# ─── Helpers ─────────────────────────────────────────────────────────────────

def _load_full(emp_id: int, db: Session) -> Employee:
    return (
        db.query(Employee)
        .options(
            joinedload(Employee.department),
            joinedload(Employee.location),
            joinedload(Employee.skills).joinedload(EmployeeSkill.skill),
            joinedload(Employee.visas),
        )
        .filter(Employee.id == emp_id)
        .first()
    )


def _load_full_or_404(emp_id: int, db: Session) -> Employee:
    emp = _load_full(emp_id, db)
    if not emp:
        raise HTTPException(404, "Mitarbeiter nicht gefunden")
    return emp
