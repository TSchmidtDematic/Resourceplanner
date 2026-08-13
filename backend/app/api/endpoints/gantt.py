import enum
from datetime import date, timedelta
from typing import List, Optional
from pydantic import BaseModel
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, joinedload

from app.db.database import get_db
from app.models.models import (
    Absence, Booking, BookingType, WorkLocation, Employee, Visa,
    MachineType, MachineTypeSkill, Project, PublicHoliday, UserRole, AbsenceType,
)
from app.schemas.schemas import AbsenceRead, EmployeeListRead, PublicHolidayRead
from app.core.deps import get_current_user
from app.core.planning_settings import get_or_create_planning_settings

router = APIRouter()


# ─── Clash types ─────────────────────────────────────────────────────────────

class ClashType(str, enum.Enum):
    DAILY_HOURS_EXCEEDED   = "DAILY_HOURS_EXCEEDED"
    MISSING_SKILL          = "MISSING_SKILL"
    EXPIRED_SKILL          = "EXPIRED_SKILL"
    MISSING_VISA           = "MISSING_VISA"
    EXPIRED_VISA           = "EXPIRED_VISA"
    ABSENCE_CONFLICT       = "ABSENCE_CONFLICT"
    OUTSIDE_PROJECT_DATES  = "OUTSIDE_PROJECT_DATES"


class ClashDetail(BaseModel):
    clash_type: ClashType
    message: str
    severity: str  # "ERROR" | "WARNING"


# ─── Gantt response models ────────────────────────────────────────────────────

class CapacityInfo(BaseModel):
    available_hours: float
    booked_hours: float
    utilization_pct: float
    # Produktivitätsbereinigte Kennzahl fürs Reporting/Controlling — beeinflusst
    # keine Verplan-Obergrenzen, sondern zeigt zusätzlich an, wie viele der
    # gebuchten Stunden nach Abzug der (Büro-/Baustellen-)Produktivität real
    # als Leistung zu erwarten sind.
    productive_hours: float


class GanttBooking(BaseModel):
    id: int
    project_id: int
    project_number: str
    project_name: str
    psp_element_id: Optional[int] = None
    employee_id: Optional[int] = None
    booking_type: BookingType
    placeholder_name: Optional[str] = None
    start_date: date
    end_date: date
    travel_out: bool = False
    travel_back: bool = False
    work_location: WorkLocation = WorkLocation.OFFICE
    overtime_planned: bool = False
    hours_per_day: float
    total_hours: Optional[float] = None
    notes: Optional[str] = None
    completed: bool = False
    has_conflict: bool = False
    conflict_booking_ids: List[int] = []
    clash_reasons: List[ClashDetail] = []

    model_config = {"from_attributes": True}


class GanttRow(BaseModel):
    employee: EmployeeListRead
    bookings: List[GanttBooking]
    absences: List[AbsenceRead]
    capacity: CapacityInfo


class GanttData(BaseModel):
    rows: List[GanttRow]
    holidays: List[PublicHolidayRead]


# ─── Availability search models ───────────────────────────────────────────────

class SkillStatus(str, enum.Enum):
    NONE = "NONE"        # kein Skill-Filter aktiv, oder Mitarbeiter hat den Skill nicht
    EXPIRED = "EXPIRED"  # Skill vorhanden, aber vor Zeitraumstart abgelaufen
    EXPIRING = "EXPIRING"  # läuft während des Zeitraums ab
    VALID = "VALID"


class AvailableEmployee(BaseModel):
    employee: EmployeeListRead
    skill_status: SkillStatus
    skill_valid_until: Optional[date] = None
    absence_days_in_range: int
    capacity: CapacityInfo


# ─── Date helpers ─────────────────────────────────────────────────────────────

def _working_days(start: date, end: date, holiday_set: set, extra_off_weekday: Optional[int] = None) -> int:
    count = 0
    d = start
    while d <= end:
        if d.weekday() < 5 and d.weekday() != extra_off_weekday and d not in holiday_set:
            count += 1
        d += timedelta(days=1)
    return count


def _absence_days_in_period(
    absences: list, period_start: date, period_end: date, holiday_set: set,
    extra_off_weekday: Optional[int] = None,
) -> int:
    covered: set[date] = set()
    for a in absences:
        s = max(a.start_date, period_start)
        e = min(a.end_date, period_end)
        d = s
        while d <= e:
            if d.weekday() < 5 and d.weekday() != extra_off_weekday and d not in holiday_set:
                covered.add(d)
            d += timedelta(days=1)
    return len(covered)


# ─── Clash helpers ───────────────────────────────────────────────────────────

def _daily_hours_totals(bookings: List[Booking]) -> dict:
    """date -> Summe hours_per_day aller übergebenen Buchungen, die an diesem Tag aktiv sind."""
    totals: dict = {}
    for b in bookings:
        d = b.start_date
        while d <= b.end_date:
            totals[d] = totals.get(d, 0.0) + (b.hours_per_day or 0.0)
            d += timedelta(days=1)
    return totals


def _daily_bool_flags(bookings: List[Booking], predicate) -> dict:
    """date -> True, wenn an diesem Tag mind. eine Buchung aktiv ist, für die predicate(b) zutrifft."""
    flags: dict = {}
    for b in bookings:
        if not predicate(b):
            continue
        d = b.start_date
        while d <= b.end_date:
            flags[d] = True
            d += timedelta(days=1)
    return flags


def _detect_daily_overload(
    bookings: List[Booking], daily_hours: float, overtime_quota_pct: float,
    max_daily_hours_overtime: float,
) -> dict:
    """Mehrere gleichzeitig laufende Buchungen desselben Mitarbeiters sind erlaubt
    (z.B. 80% auf Projekt A, 20% auf Projekt B) — überschritten wird das Tageslimit
    erst, wenn die Summe aller Tagesstunden das für den Tag geltende Limit übersteigt.
    Das Limit ist normalerweise die tägliche Arbeitszeit, zzgl. Baustellen-
    Überstundenquote (nur an Tagen mit Baustellentätigkeit) UND ggf. angehoben auf
    den festen Überstunden-Deckel (nur an Tagen mit mind. einer Buchung, bei der
    "Überstunden geplant" aktiviert ist) — je nachdem, was am jeweiligen Tag mehr
    Spielraum gibt. Gibt je Buchung die überschrittenen Tage sowie die IDs der
    daran beteiligten anderen Buchungen zurück (für Konflikt-Ring + Konfliktliste)."""
    totals = _daily_hours_totals(bookings)
    site_flags = _daily_bool_flags(bookings, lambda b: b.work_location == WorkLocation.SITE)
    overtime_flags = _daily_bool_flags(bookings, lambda b: b.overtime_planned)

    def _limit_for_day(d) -> float:
        limit = daily_hours + (daily_hours * overtime_quota_pct / 100 if site_flags.get(d) else 0)
        if overtime_flags.get(d):
            limit = max(limit, max_daily_hours_overtime)
        return limit

    overloaded_days = {d for d, total in totals.items() if total > _limit_for_day(d)}

    result: dict = {}
    for b in bookings:
        b_days: set = set()
        d = b.start_date
        while d <= b.end_date:
            if d in overloaded_days:
                b_days.add(d)
            d += timedelta(days=1)

        other_ids: set = set()
        if b_days:
            for other in bookings:
                if other.id == b.id:
                    continue
                od = other.start_date
                while od <= other.end_date:
                    if od in b_days:
                        other_ids.add(other.id)
                        break
                    od += timedelta(days=1)

        result[b.id] = {"days": sorted(b_days), "other_ids": sorted(other_ids)}
    return result


def _check_skill_clashes(
    booking: Booking,
    required_skills: list,
    employee_skills: dict,
) -> List[ClashDetail]:
    clashes = []
    for skill_id, skill_name in required_skills:
        if skill_id not in employee_skills:
            clashes.append(ClashDetail(
                clash_type=ClashType.MISSING_SKILL,
                message=f"Fehlende Qualifikation: {skill_name}",
                severity="ERROR",
            ))
        else:
            valid_until = employee_skills[skill_id]
            if valid_until and valid_until < booking.end_date:
                severity = "WARNING" if valid_until >= booking.start_date else "ERROR"
                clashes.append(ClashDetail(
                    clash_type=ClashType.EXPIRED_SKILL,
                    message=f"Qualifikation läuft ab: {skill_name} (gültig bis {valid_until})",
                    severity=severity,
                ))
    return clashes


def _check_visa_clashes(
    booking: Booking,
    project_country: Optional[str],
    employee_visas: list,
) -> List[ClashDetail]:
    if not project_country:
        return []

    matching = [v for v in employee_visas if v.country.lower() == project_country.lower()]
    if not matching:
        return [ClashDetail(
            clash_type=ClashType.MISSING_VISA,
            message=f"Kein Visum für: {project_country}",
            severity="ERROR",
        )]

    valid_at_start = [
        v for v in matching
        if v.valid_until is None or v.valid_until >= booking.start_date
    ]
    if not valid_at_start:
        return [ClashDetail(
            clash_type=ClashType.EXPIRED_VISA,
            message=f"Visum für '{project_country}' ist abgelaufen",
            severity="ERROR",
        )]

    if any(v.valid_until and v.valid_until < booking.end_date for v in valid_at_start):
        return [ClashDetail(
            clash_type=ClashType.EXPIRED_VISA,
            message=f"Visum für '{project_country}' läuft während des Einsatzes ab",
            severity="WARNING",
        )]

    return []


def _check_absence_clash(booking: Booking, absences: list) -> List[ClashDetail]:
    overlapping = [
        a for a in absences
        if max(a.start_date, booking.start_date) <= min(a.end_date, booking.end_date)
    ]
    if not overlapping:
        return []
    return [ClashDetail(
        clash_type=ClashType.ABSENCE_CONFLICT,
        message=f"Buchung überschneidet sich mit Abwesenheit ({overlapping[0].start_date} – {overlapping[0].end_date})",
        severity="ERROR",
    )]


# ─── Shared clash logic (reused by validate endpoint) ────────────────────────

def _check_project_date_clash(
    booking: Booking,
    project_start: Optional[date],
    project_end: Optional[date],
) -> List[ClashDetail]:
    if not project_start and not project_end:
        return []
    msgs = []
    if project_start and booking.start_date < project_start:
        msgs.append(f"Buchung beginnt vor Projektstart ({project_start})")
    if project_end and booking.end_date > project_end:
        msgs.append(f"Buchung endet nach Projektende ({project_end})")
    return [
        ClashDetail(clash_type=ClashType.OUTSIDE_PROJECT_DATES, message=m, severity="WARNING")
        for m in msgs
    ]


def compute_clashes_for_booking(
    booking: Booking,
    overloaded_dates: List[date],
    required_skills: list,
    employee_skills: dict,
    employee_visas: list,
    project_country: Optional[str],
    employee_absences: list = [],
    project_start: Optional[date] = None,
    project_end: Optional[date] = None,
) -> List[ClashDetail]:
    clashes: List[ClashDetail] = []

    if overloaded_dates:
        first = min(overloaded_dates)
        day_word = "Tag" if len(overloaded_dates) == 1 else "Tagen"
        clashes.append(ClashDetail(
            clash_type=ClashType.DAILY_HOURS_EXCEEDED,
            message=(
                f"Tagesstunden überschritten an {len(overloaded_dates)} {day_word} "
                f"(z.B. {first.isoformat()}) — Summe übersteigt Arbeitszeit zzgl. Überstunden"
            ),
            severity="ERROR",
        ))

    clashes += _check_project_date_clash(booking, project_start, project_end)

    if booking.employee_id and booking.booking_type == BookingType.HARD:
        clashes += _check_skill_clashes(booking, required_skills, employee_skills)
        # Visa-Prüfung deaktiviert — Mitarbeiter sind EU-Bürger, Nicht-EU-Einsätze
        # werden von einer separaten Abteilung abgewickelt.
        clashes += _check_absence_clash(booking, employee_absences)

    return clashes


# ─── Capacity helper (reused by get_gantt and the availability search) ───────

def _capacity_for_employee(
    emp: Employee,
    emp_bookings: List[Booking],
    emp_absences: list,
    start: date,
    end: date,
    emp_holiday_set: set,
    planning_settings,
) -> tuple[CapacityInfo, int, int]:
    """Verfügbare/gebuchte Stunden + Auslastung eines Mitarbeiters für einen
    Zeitraum. Gibt zusätzlich available_days (0 = im gesamten Zeitraum
    durchgehend abwesend) und absence_days zurück, die die Verfügbarkeitssuche
    braucht."""
    emp_working_days = _working_days(start, end, emp_holiday_set, emp.reduced_day_off)
    absence_days = _absence_days_in_period(emp_absences, start, end, emp_holiday_set, emp.reduced_day_off)
    available_days = max(0, emp_working_days - absence_days)
    days_per_week = 4 if emp.reduced_day_off is not None else 5
    daily_rate = emp.work_hours_per_week / days_per_week
    available_hours = round(available_days * daily_rate, 1)

    booked_hours = 0.0
    productive_hours = 0.0
    for b in emp_bookings:
        b_start = max(b.start_date, start)
        b_end = min(b.end_date, end)
        b_days = _working_days(b_start, b_end, emp_holiday_set, emp.reduced_day_off)
        b_hours = b.hours_per_day * b_days
        booked_hours += b_hours
        productivity_pct = (
            planning_settings.site_productivity_pct if b.work_location == WorkLocation.SITE
            else planning_settings.office_productivity_pct
        )
        productive_hours += b_hours * productivity_pct / 100
    booked_hours = round(booked_hours, 1)
    productive_hours = round(productive_hours, 1)

    utilization_pct = round((booked_hours / available_hours * 100) if available_hours > 0 else 0, 1)

    return CapacityInfo(
        available_hours=available_hours,
        booked_hours=booked_hours,
        utilization_pct=utilization_pct,
        productive_hours=productive_hours,
    ), available_days, absence_days


# ─── Gantt endpoint ──────────────────────────────────────────────────────────

def _build_absence_read(a: Absence, mask: bool) -> AbsenceRead:
    """Return AbsenceRead, masking type/notes for privacy when mask=True."""
    return AbsenceRead(
        id=a.id,
        employee_id=a.employee_id,
        absence_type=AbsenceType.OTHER if mask else a.absence_type,
        start_date=a.start_date,
        end_date=a.end_date,
        notes=None if mask else a.notes,
    )


@router.get("/", response_model=GanttData)
def get_gantt(
    start: date,
    end: date,
    department_ids: Optional[str] = None,
    project_id: Optional[int] = None,
    employee_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(get_current_user),
):
    # Load employees with skills, visas, absences
    emp_query = (
        db.query(Employee)
        .options(
            joinedload(Employee.department),
            joinedload(Employee.location),
            joinedload(Employee.skills),
            joinedload(Employee.visas),
            joinedload(Employee.absences),
        )
        .filter(Employee.is_active == True)
    )
    if department_ids:
        ids = [int(x) for x in department_ids.split(",") if x]
        emp_query = emp_query.filter(Employee.department_id.in_(ids))
    if employee_id:
        emp_query = emp_query.filter(Employee.id == employee_id)
    employees = emp_query.order_by(Employee.last_name, Employee.first_name).all()

    # Load bookings with project → machine_type → required_skills chain
    booking_query = (
        db.query(Booking)
        .options(
            joinedload(Booking.project)
            .joinedload(Project.machine_type)
            .joinedload(MachineType.required_skills)
            .joinedload(MachineTypeSkill.skill),
        )
        .filter(Booking.end_date >= start, Booking.start_date <= end)
    )
    if project_id:
        booking_query = booking_query.filter(Booking.project_id == project_id)
    all_bookings = booking_query.all()

    # Alle Feiertage im Zeitraum (bundesweit + alle Bundesländer) laden — für die
    # Kapazitätsberechnung braucht jeder Mitarbeiter sein eigenes, auf sein
    # Bundesland zugeschnittenes Set (siehe emp_holiday_set unten). Die im
    # GanttData-Response enthaltene Liste zeigt nur die bundesweiten Feiertage
    # (die Kopfzeile ist eine gemeinsame Zeitleiste für alle Mitarbeiter-Zeilen).
    all_holidays = (
        db.query(PublicHoliday)
        .filter(PublicHoliday.date >= start, PublicHoliday.date <= end)
        .order_by(PublicHoliday.date)
        .all()
    )
    national_holidays = [h for h in all_holidays if h.state_code is None]
    national_holiday_set = {h.date for h in national_holidays}

    planning_settings = get_or_create_planning_settings(db)

    # Pre-build lookup structures
    emp_id_set = {emp.id for emp in employees}

    emp_skills_map: dict = {
        emp.id: {es.skill_id: es.valid_until for es in emp.skills}
        for emp in employees
    }
    emp_visas_map: dict = {emp.id: list(emp.visas) for emp in employees}
    emp_absences_map: dict = {emp.id: list(emp.absences) for emp in employees}

    project_skills_map: dict = {}
    project_country_map: dict = {}
    project_dates_map: dict = {}
    for b in all_bookings:
        if b.project and b.project_id not in project_skills_map:
            mt = b.project.machine_type
            project_skills_map[b.project_id] = [
                (mts.skill_id, mts.skill.name)
                for mts in (mt.required_skills if mt else [])
            ]
            project_country_map[b.project_id] = b.project.country
            project_dates_map[b.project_id] = (b.project.start_date, b.project.end_date)

    # Group bookings by employee
    bookings_by_employee: dict = {emp.id: [] for emp in employees}
    for b in all_bookings:
        if b.employee_id and b.employee_id in emp_id_set:
            bookings_by_employee[b.employee_id].append(b)

    rows: list[GanttRow] = []
    for emp in employees:
        emp_bookings = bookings_by_employee[emp.id]
        emp_absences = emp_absences_map[emp.id]
        overload_info = _detect_daily_overload(
            emp_bookings, daily_hours=emp.hours_per_day,
            overtime_quota_pct=planning_settings.site_overtime_quota_pct,
            max_daily_hours_overtime=planning_settings.max_daily_hours_overtime,
        )

        # Bundesweite + (falls gesetzt) bundeslandspezifische Feiertage dieses Mitarbeiters
        emp_holiday_set = national_holiday_set | (
            {h.date for h in all_holidays if h.state_code == emp.german_state} if emp.german_state else set()
        )

        # Capacity calculation — accounts for a per-employee fixed day off (reduced full-time)
        capacity, _, _ = _capacity_for_employee(emp, emp_bookings, emp_absences, start, end, emp_holiday_set, planning_settings)

        gantt_bookings = []
        for b in emp_bookings:
            proj_start, proj_end = project_dates_map.get(b.project_id, (None, None))
            clash_reasons = compute_clashes_for_booking(
                booking=b,
                overloaded_dates=overload_info[b.id]["days"],
                required_skills=project_skills_map.get(b.project_id, []),
                employee_skills=emp_skills_map.get(b.employee_id or -1, {}),
                employee_visas=emp_visas_map.get(b.employee_id or -1, []),
                project_country=project_country_map.get(b.project_id),
                employee_absences=emp_absences,
                project_start=proj_start,
                project_end=proj_end,
            )
            gantt_bookings.append(GanttBooking(
                id=b.id,
                project_id=b.project_id,
                project_number=b.project.project_number if b.project else "",
                project_name=b.project.name if b.project else "",
                psp_element_id=b.psp_element_id,
                employee_id=b.employee_id,
                booking_type=b.booking_type,
                placeholder_name=b.placeholder_name,
                start_date=b.start_date,
                end_date=b.end_date,
                travel_out=b.travel_out,
                travel_back=b.travel_back,
                work_location=b.work_location,
                overtime_planned=b.overtime_planned,
                hours_per_day=b.hours_per_day,
                total_hours=b.total_hours,
                notes=b.notes,
                completed=b.completed,
                has_conflict=len(clash_reasons) > 0,
                conflict_booking_ids=overload_info[b.id]["other_ids"],
                clash_reasons=clash_reasons,
            ))

        # Absences visible in this period — mask type/notes for RESOURCE role (Datenschutz §2)
        is_resource = current_user.role == UserRole.RESOURCE
        visible_absences = [
            _build_absence_read(a, mask=is_resource and a.employee_id != current_user.id)
            for a in emp_absences
            if a.end_date >= start and a.start_date <= end
        ]

        rows.append(GanttRow(
            employee=emp,
            bookings=gantt_bookings,
            absences=visible_absences,
            capacity=capacity,
        ))

    return GanttData(rows=rows, holidays=national_holidays)


# ─── Availability search ──────────────────────────────────────────────────────
# "Wer ist frei und qualifiziert?" — Suche über dieselben Daten, die der
# Gantt-Chart pro Mitarbeiter anzeigt, statt dass Planer manuell durchscrollen
# müssen. Kein Rollen-Gate: get_gantt selbst hat auch keins, und dieser
# Endpoint gibt strikt weniger preis (kein AbsenceRead, keine Buchungsdetails).

@router.get("/availability", response_model=List[AvailableEmployee])
def search_availability(
    start: date,
    end: date,
    skill_id: Optional[int] = None,
    department_ids: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: Employee = Depends(get_current_user),
):
    emp_query = (
        db.query(Employee)
        .options(
            joinedload(Employee.department),
            joinedload(Employee.location),
            joinedload(Employee.skills),
            joinedload(Employee.absences),
        )
        .filter(Employee.is_active == True)
    )
    if department_ids:
        ids = [int(x) for x in department_ids.split(",") if x]
        emp_query = emp_query.filter(Employee.department_id.in_(ids))
    employees = emp_query.order_by(Employee.last_name, Employee.first_name).all()
    emp_id_set = {emp.id for emp in employees}

    all_bookings = (
        db.query(Booking)
        .filter(Booking.end_date >= start, Booking.start_date <= end)
        .all()
    )
    bookings_by_employee: dict = {emp.id: [] for emp in employees}
    for b in all_bookings:
        if b.employee_id and b.employee_id in emp_id_set:
            bookings_by_employee[b.employee_id].append(b)

    all_holidays = (
        db.query(PublicHoliday)
        .filter(PublicHoliday.date >= start, PublicHoliday.date <= end)
        .all()
    )
    national_holiday_set = {h.date for h in all_holidays if h.state_code is None}

    planning_settings = get_or_create_planning_settings(db)

    results: List[AvailableEmployee] = []
    for emp in employees:
        emp_bookings = bookings_by_employee[emp.id]
        emp_absences = list(emp.absences)

        emp_holiday_set = national_holiday_set | (
            {h.date for h in all_holidays if h.state_code == emp.german_state} if emp.german_state else set()
        )

        capacity, available_days, absence_days = _capacity_for_employee(
            emp, emp_bookings, emp_absences, start, end, emp_holiday_set, planning_settings,
        )
        if available_days == 0:
            continue  # im gesamten angefragten Zeitraum durchgehend abwesend

        skill_status = SkillStatus.NONE
        skill_valid_until: Optional[date] = None
        if skill_id is not None:
            emp_skill = next((es for es in emp.skills if es.skill_id == skill_id), None)
            if emp_skill is not None:
                skill_valid_until = emp_skill.valid_until
                if emp_skill.valid_until is not None and emp_skill.valid_until < start:
                    skill_status = SkillStatus.EXPIRED
                elif emp_skill.valid_until is not None and emp_skill.valid_until < end:
                    skill_status = SkillStatus.EXPIRING
                else:
                    skill_status = SkillStatus.VALID

        results.append(AvailableEmployee(
            employee=emp,
            skill_status=skill_status,
            skill_valid_until=skill_valid_until,
            absence_days_in_range=absence_days,
            capacity=capacity,
        ))

    results.sort(key=lambda r: r.capacity.utilization_pct)
    return results
