"""Excel-Export-Endpunkte für Berichte."""
import io
from datetime import date, timedelta

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from sqlalchemy.orm import Session, joinedload

from app.db.database import get_db
from app.core.deps import require_planner
from app.models.models import (
    Booking, BookingType, Employee, Project, ProjectStatus,
    PublicHoliday, Absence,
)

router = APIRouter()

# ─── Hilfsfunktionen ─────────────────────────────────────────────────────────

HEADER_FILL = PatternFill("solid", fgColor="1E3A5F")
HEADER_FONT = Font(bold=True, color="FFFFFF", size=10)
SUBHEADER_FILL = PatternFill("solid", fgColor="2E6DA4")
SUBHEADER_FONT = Font(bold=True, color="FFFFFF", size=9)
ACCENT_FILL = PatternFill("solid", fgColor="EBF3FB")
THIN_BORDER = Border(
    left=Side(style="thin", color="CCCCCC"),
    right=Side(style="thin", color="CCCCCC"),
    top=Side(style="thin", color="CCCCCC"),
    bottom=Side(style="thin", color="CCCCCC"),
)


def _style_header_row(ws, row: int, col_count: int):
    for col in range(1, col_count + 1):
        cell = ws.cell(row=row, column=col)
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = THIN_BORDER


def _style_data_row(ws, row: int, col_count: int, accent: bool = False):
    for col in range(1, col_count + 1):
        cell = ws.cell(row=row, column=col)
        if accent:
            cell.fill = ACCENT_FILL
        cell.border = THIN_BORDER
        cell.font = Font(size=9)
        cell.alignment = Alignment(vertical="center")


def _auto_width(ws, min_width=10, max_width=40):
    for col in ws.columns:
        col_letter = get_column_letter(col[0].column)
        width = max(
            min_width,
            min(max_width, max((len(str(c.value or "")) for c in col), default=min_width) + 2),
        )
        ws.column_dimensions[col_letter].width = width


def _working_days(start: date, end: date, holiday_set: set) -> int:
    count = 0
    current = start
    while current <= end:
        if current.weekday() < 5 and current not in holiday_set:
            count += 1
        current += timedelta(days=1)
    return count


def _excel_response(wb: Workbook, filename: str) -> StreamingResponse:
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    headers = {"Content-Disposition": f'attachment; filename="{filename}"'}
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers=headers,
    )


# ─── 1. Buchungsliste ─────────────────────────────────────────────────────────

@router.get("/bookings")
def export_bookings(
    start: date = Query(default=None),
    end: date = Query(default=None),
    project_id: int = Query(default=None),
    employee_id: int = Query(default=None),
    _user=Depends(require_planner),
    db: Session = Depends(get_db),
):
    """Exportiert alle Buchungen als Excel-Datei."""
    q = (
        db.query(Booking)
        .options(
            joinedload(Booking.employee),
            joinedload(Booking.project),
            joinedload(Booking.psp_element),
        )
        .order_by(Booking.start_date)
    )
    if start:
        q = q.filter(Booking.end_date >= start)
    if end:
        q = q.filter(Booking.start_date <= end)
    if project_id:
        q = q.filter(Booking.project_id == project_id)
    if employee_id:
        q = q.filter(Booking.employee_id == employee_id)

    bookings = q.all()

    wb = Workbook()
    ws = wb.active
    ws.title = "Buchungsliste"
    ws.freeze_panes = "A2"
    ws.row_dimensions[1].height = 30

    headers = [
        "ID", "Mitarbeiter", "Projekt-Nr.", "Projektname", "PSP-Element",
        "Typ", "Start", "Ende", "Hinreise", "Rückreise",
        "Std./Tag", "Gesamt-Std.", "Notizen",
    ]
    for col, h in enumerate(headers, 1):
        ws.cell(row=1, column=col, value=h)
    _style_header_row(ws, 1, len(headers))

    for i, b in enumerate(bookings, 1):
        row = i + 1
        emp_name = (
            f"{b.employee.last_name}, {b.employee.first_name}" if b.employee
            else (b.placeholder_name or "–")
        )
        data = [
            b.id,
            emp_name,
            b.project.project_number if b.project else "–",
            b.project.name if b.project else "–",
            b.psp_element.code if b.psp_element else "–",
            "Hard" if b.booking_type == BookingType.HARD else "Soft",
            b.start_date,
            b.end_date,
            "Ja" if b.travel_out else "–",
            "Ja" if b.travel_back else "–",
            b.hours_per_day,
            b.total_hours or "–",
            b.notes or "",
        ]
        for col, val in enumerate(data, 1):
            ws.cell(row=row, column=col, value=val)
        _style_data_row(ws, row, len(headers), accent=(i % 2 == 0))

    _auto_width(ws)
    fname = f"Buchungsliste_{date.today().isoformat()}.xlsx"
    return _excel_response(wb, fname)


# ─── 2. Kapazitätsübersicht ───────────────────────────────────────────────────

@router.get("/capacity")
def export_capacity(
    start: date = Query(...),
    end: date = Query(...),
    department_id: int = Query(default=None),
    _user=Depends(require_planner),
    db: Session = Depends(get_db),
):
    """Kapazitätsübersicht je Mitarbeiter für den gewählten Zeitraum."""
    emp_q = (
        db.query(Employee)
        .options(joinedload(Employee.department), joinedload(Employee.absences))
        .filter(Employee.is_active == True)
        .order_by(Employee.last_name)
    )
    if department_id:
        emp_q = emp_q.filter(Employee.department_id == department_id)
    employees = emp_q.all()

    holidays = db.query(PublicHoliday).filter(
        PublicHoliday.date >= start,
        PublicHoliday.date <= end,
    ).all()
    holiday_set = {h.date for h in holidays}

    bookings = (
        db.query(Booking)
        .filter(Booking.end_date >= start, Booking.start_date <= end)
        .all()
    )
    # {employee_id: [booking, ...]}
    emp_bookings: dict[int, list[Booking]] = {}
    for b in bookings:
        if b.employee_id:
            emp_bookings.setdefault(b.employee_id, []).append(b)

    wb = Workbook()
    ws = wb.active
    ws.title = "Kapazitätsübersicht"
    ws.freeze_panes = "A2"
    ws.row_dimensions[1].height = 30

    headers = [
        "Mitarbeiter", "Abteilung", "Std./Woche",
        "Arbeitstage", "Abwesenheitstage", "Verfügbare Tage",
        "Gebuchte Tage", "Auslastung %", "Std. verfügbar", "Std. gebucht",
    ]
    for col, h in enumerate(headers, 1):
        ws.cell(row=1, column=col, value=h)
    _style_header_row(ws, 1, len(headers))

    for i, emp in enumerate(employees, 1):
        row = i + 1

        total_working_days = _working_days(start, end, holiday_set, emp.reduced_day_off)

        # Absence days in period
        absence_days = 0
        for ab in emp.absences:
            ab_start = max(ab.start_date, start)
            ab_end = min(ab.end_date, end)
            if ab_start <= ab_end:
                absence_days += _working_days(ab_start, ab_end, holiday_set, emp.reduced_day_off)

        available_days = max(0, total_working_days - absence_days)

        booked_days = 0.0
        for b in emp_bookings.get(emp.id, []):
            b_start = max(b.start_date, start)
            b_end = min(b.end_date, end)
            if b_start <= b_end:
                booked_days += _working_days(b_start, b_end, holiday_set, emp.reduced_day_off)

        hours_per_day = emp.hours_per_day or 10.0
        available_hours = available_days * hours_per_day
        booked_hours = booked_days * hours_per_day
        utilization = round(booked_hours / available_hours * 100, 1) if available_hours > 0 else 0.0

        data = [
            f"{emp.last_name}, {emp.first_name}",
            emp.department.name if emp.department else "–",
            emp.work_hours_per_week,
            total_working_days,
            absence_days,
            available_days,
            round(booked_days, 1),
            utilization,
            round(available_hours, 1),
            round(booked_hours, 1),
        ]
        for col, val in enumerate(data, 1):
            ws.cell(row=row, column=col, value=val)
        _style_data_row(ws, row, len(headers), accent=(i % 2 == 0))

        # Color utilization cell
        util_cell = ws.cell(row=row, column=8)
        util_cell.number_format = "0.0"
        if utilization > 100:
            util_cell.fill = PatternFill("solid", fgColor="FCA5A5")
        elif utilization >= 80:
            util_cell.fill = PatternFill("solid", fgColor="FDE68A")
        else:
            util_cell.fill = PatternFill("solid", fgColor="BBF7D0")

    _auto_width(ws)
    fname = f"Kapazitaet_{start.isoformat()}_{end.isoformat()}.xlsx"
    return _excel_response(wb, fname)


# ─── 3. Projektstatus ─────────────────────────────────────────────────────────

@router.get("/projects")
def export_projects(
    status: str = Query(default=None),
    _user=Depends(require_planner),
    db: Session = Depends(get_db),
):
    """Projektstatus-Übersicht als Excel."""
    q = (
        db.query(Project)
        .options(
            joinedload(Project.machine_type),
            joinedload(Project.bookings).joinedload(Booking.employee),
            joinedload(Project.psp_elements),
        )
        .order_by(Project.project_number)
    )
    if status:
        q = q.filter(Project.status == status)
    projects = q.all()

    STATUS_LABELS = {
        "PLANNING": "Planung", "ACTIVE": "Aktiv", "ON_HOLD": "Pausiert",
        "COMPLETED": "Abgeschlossen", "CANCELLED": "Abgebrochen",
    }

    wb = Workbook()
    ws = wb.active
    ws.title = "Projektstatus"
    ws.freeze_panes = "A2"
    ws.row_dimensions[1].height = 30

    headers = [
        "Projekt-Nr.", "Projektname", "Kunde", "Land", "Status",
        "Maschinentyp", "Anzahl MA", "Projektstart", "Projektende",
        "Budget-Std.", "Gebuchte Std.", "Soft-Buchungen", "Hard-Buchungen",
    ]
    for col, h in enumerate(headers, 1):
        ws.cell(row=1, column=col, value=h)
    _style_header_row(ws, 1, len(headers))

    for i, proj in enumerate(projects, 1):
        row = i + 1

        hard_bookings = [b for b in proj.bookings if b.booking_type == BookingType.HARD]
        soft_bookings = [b for b in proj.bookings if b.booking_type == BookingType.SOFT]
        booked_hours = sum(
            b.total_hours or 0 for b in proj.bookings
        )
        budget_hours = sum(psp.budget_hours or 0 for psp in proj.psp_elements)
        unique_employees = len({b.employee_id for b in hard_bookings if b.employee_id})

        data = [
            proj.project_number,
            proj.name,
            proj.client_name or "–",
            proj.country or "–",
            STATUS_LABELS.get(proj.status, proj.status),
            proj.machine_type.name if proj.machine_type else "–",
            unique_employees,
            proj.start_date,
            proj.end_date,
            budget_hours or "–",
            round(booked_hours, 1),
            len(soft_bookings),
            len(hard_bookings),
        ]
        for col, val in enumerate(data, 1):
            ws.cell(row=row, column=col, value=val)
        _style_data_row(ws, row, len(headers), accent=(i % 2 == 0))

        # Color status cell
        status_cell = ws.cell(row=row, column=5)
        status_colors = {
            "ACTIVE": "BBF7D0", "PLANNING": "BFDBFE",
            "ON_HOLD": "FDE68A", "COMPLETED": "E5E7EB", "CANCELLED": "FCA5A5",
        }
        fill_color = status_colors.get(proj.status, "FFFFFF")
        status_cell.fill = PatternFill("solid", fgColor=fill_color)
        status_cell.font = Font(size=9, bold=True)

    _auto_width(ws)
    fname = f"Projektstatus_{date.today().isoformat()}.xlsx"
    return _excel_response(wb, fname)
