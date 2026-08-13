import calendar
from datetime import date, timedelta
from typing import List
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, joinedload

from app.db.database import get_db
from app.models.models import (
    Employee, EmployeeSkill, Equipment, Project, ProjectStatus,
    Booking, Absence, AbsenceType, PublicHoliday,
)
from app.schemas.schemas import DashboardStats, EquipmentWarning, MyDashboardData, MyProjectRead, MyQualificationWarning, VacationSummary
from app.core.deps import get_current_user
from app.core.german_holidays import holiday_dates_for_state
from app.api.endpoints.gantt import _working_days, _absence_days_in_period

router = APIRouter()

WARNING_DAYS = 30
QUALIFICATION_WARNING_DAYS = 90


@router.get("/stats", response_model=DashboardStats)
def get_stats(db: Session = Depends(get_db)):
    total_employees = db.query(Employee).filter(Employee.is_active == True).count()
    active_projects = db.query(Project).filter(
        Project.status.in_([ProjectStatus.ACTIVE, ProjectStatus.PLANNING])
    ).count()

    cutoff = date.today() + timedelta(days=WARNING_DAYS)
    expiring_equipment = (
        db.query(Equipment)
        .filter(
            Equipment.next_inspection_date != None,
            Equipment.next_inspection_date <= cutoff,
        )
        .all()
    )
    equipment_warnings = [
        EquipmentWarning(
            equipment_id=eq.id,
            name=eq.name,
            next_inspection_date=eq.next_inspection_date,
            days_until_due=(eq.next_inspection_date - date.today()).days,
        )
        for eq in expiring_equipment
    ]

    # Visa-Prüfung deaktiviert — Mitarbeiter sind EU-Bürger, Nicht-EU-Einsätze
    # werden von einer separaten Abteilung abgewickelt.
    visa_warnings: list = []

    return DashboardStats(
        total_employees=total_employees,
        active_projects=active_projects,
        equipment_warnings=equipment_warnings,
        visa_warnings=visa_warnings,
    )


@router.get("/utilization")
def get_utilization(months: int = 3, db: Session = Depends(get_db)):
    today = date.today()

    # Build month ranges
    month_ranges: list[tuple[date, date]] = []
    for i in range(months):
        m = today.month + i
        y = today.year + (m - 1) // 12
        m = ((m - 1) % 12) + 1
        start = date(y, m, 1)
        end = date(y, m, calendar.monthrange(y, m)[1])
        month_ranges.append((start, end))

    period_start, period_end = month_ranges[0][0], month_ranges[-1][1]

    employees = (
        db.query(Employee)
        .filter(Employee.is_active == True)
        .options(joinedload(Employee.department))
        .all()
    )
    bookings = (
        db.query(Booking)
        .filter(
            Booking.employee_id != None,
            Booking.end_date >= period_start,
            Booking.start_date <= period_end,
        )
        .all()
    )
    absences = (
        db.query(Absence)
        .filter(Absence.end_date >= period_start, Absence.start_date <= period_end)
        .all()
    )
    holidays = (
        db.query(PublicHoliday)
        .filter(PublicHoliday.date >= period_start, PublicHoliday.date <= period_end)
        .all()
    )

    emp_bookings: dict = {e.id: [] for e in employees}
    for b in bookings:
        if b.employee_id in emp_bookings:
            emp_bookings[b.employee_id].append(b)

    emp_absences: dict = {e.id: [] for e in employees}
    for a in absences:
        emp_absences.setdefault(a.employee_id, []).append(a)

    result = []
    for month_start, month_end in month_ranges:
        month_holidays = [h for h in holidays if month_start <= h.date <= month_end]

        dept_data: dict = {}
        for emp in employees:
            dept_name = emp.department.name if emp.department else "–"
            if dept_name not in dept_data:
                dept_data[dept_name] = {"available": 0.0, "booked": 0.0, "count": 0}

            # Bundesweite + (falls gesetzt) bundeslandspezifische Feiertage dieses Mitarbeiters
            h_set = holiday_dates_for_state(month_holidays, emp.german_state)

            emp_wd = _working_days(month_start, month_end, h_set, emp.reduced_day_off)
            absence_days = _absence_days_in_period(
                emp_absences.get(emp.id, []), month_start, month_end, h_set, emp.reduced_day_off
            )
            days_per_week = 4 if emp.reduced_day_off is not None else 5
            avail_hours = round(max(0, emp_wd - absence_days) * emp.work_hours_per_week / days_per_week, 1)

            booked = 0.0
            for b in emp_bookings.get(emp.id, []):
                b_s = max(b.start_date, month_start)
                b_e = min(b.end_date, month_end)
                if b_e >= b_s:
                    booked += b.hours_per_day * _working_days(b_s, b_e, h_set, emp.reduced_day_off)

            dept_data[dept_name]["available"] += avail_hours
            dept_data[dept_name]["booked"] += round(booked, 1)
            dept_data[dept_name]["count"] += 1

        result.append({
            "month": month_start.strftime("%Y-%m"),
            "label": month_start.strftime("%b %Y"),
            "departments": [
                {
                    "name": name,
                    "available_hours": round(v["available"], 1),
                    "booked_hours": round(v["booked"], 1),
                    "utilization_pct": round(
                        (v["booked"] / v["available"] * 100) if v["available"] > 0 else 0, 1
                    ),
                    "employee_count": v["count"],
                }
                for name, v in sorted(dept_data.items())
            ],
        })

    return result


@router.get("/my", response_model=MyDashboardData)
def get_my_dashboard(
    current_user: Employee = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # Zugewiesene Projekte — anhand der eigenen Buchungen gruppiert
    bookings = (
        db.query(Booking)
        .options(joinedload(Booking.project))
        .filter(Booking.employee_id == current_user.id)
        .all()
    )
    by_project: dict[int, list[Booking]] = {}
    for b in bookings:
        if b.project:
            by_project.setdefault(b.project_id, []).append(b)

    projects = []
    for bs in by_project.values():
        proj = bs[0].project
        projects.append(MyProjectRead(
            id=proj.id,
            project_number=proj.project_number,
            name=proj.name,
            status=proj.status,
            client_name=proj.client_name,
            country=proj.country,
            my_start_date=min(b.start_date for b in bs),
            my_end_date=max(b.end_date for b in bs),
            my_total_hours=sum(b.total_hours or 0 for b in bs),
        ))
    projects.sort(key=lambda p: p.my_end_date, reverse=True)

    # Qualifikationen, die als "jährliche Schulung" markiert sind und
    # innerhalb der nächsten QUALIFICATION_WARNING_DAYS Tage ablaufen
    # (bzw. bereits abgelaufen sind)
    employee = (
        db.query(Employee)
        .options(joinedload(Employee.skills).joinedload(EmployeeSkill.skill))
        .filter(Employee.id == current_user.id)
        .first()
    )
    cutoff = date.today() + timedelta(days=QUALIFICATION_WARNING_DAYS)
    qualification_warnings = sorted(
        (
            MyQualificationWarning(
                skill_id=es.skill_id,
                skill_name=es.skill.name,
                valid_until=es.valid_until,
                days_left=(es.valid_until - date.today()).days,
            )
            for es in (employee.skills if employee else [])
            if es.skill.requires_annual_training and es.valid_until and es.valid_until <= cutoff
        ),
        key=lambda w: w.valid_until,
    )

    # Resturlaub im aktuellen Kalenderjahr
    year = date.today().year
    year_start, year_end = date(year, 1, 1), date(year, 12, 31)
    vac_year_holidays = (
        db.query(PublicHoliday)
        .filter(PublicHoliday.date >= year_start, PublicHoliday.date <= year_end)
        .all()
    )
    vac_holiday_set = holiday_dates_for_state(vac_year_holidays, current_user.german_state)
    vacation_absences = (
        db.query(Absence)
        .filter(
            Absence.employee_id == current_user.id,
            Absence.absence_type == AbsenceType.VACATION,
            Absence.end_date >= year_start,
            Absence.start_date <= year_end,
        )
        .all()
    )
    used_days = _absence_days_in_period(vacation_absences, year_start, year_end, vac_holiday_set, current_user.reduced_day_off)
    vacation = VacationSummary(
        year=year,
        entitlement=current_user.annual_vacation_days,
        used_days=used_days,
        remaining_days=round(current_user.annual_vacation_days - used_days, 1),
    )

    return MyDashboardData(projects=projects, qualification_warnings=qualification_warnings, vacation=vacation)
