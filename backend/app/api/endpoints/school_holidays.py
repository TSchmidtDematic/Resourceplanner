from datetime import date
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models.models import Employee, SchoolHoliday, EmployeeCountry
from app.core.deps import require_admin
from app.core.ics_parser import parse_ics_events
from app.schemas.schemas import SchoolHolidayCreate, SchoolHolidayUpdate, SchoolHolidayRead

_admin = Depends(require_admin)

router = APIRouter()


@router.get("/", response_model=List[SchoolHolidayRead])
def list_school_holidays(
    start: Optional[date] = None,
    end: Optional[date] = None,
    country_code: Optional[str] = None,
    state_code: Optional[str] = None,
    db: Session = Depends(get_db),
):
    q = db.query(SchoolHoliday)
    if country_code:
        q = q.filter(SchoolHoliday.country_code == country_code)
    if state_code:
        q = q.filter(SchoolHoliday.state_code == state_code)
    if start:
        q = q.filter(SchoolHoliday.end_date >= start)
    if end:
        q = q.filter(SchoolHoliday.start_date <= end)
    return q.order_by(SchoolHoliday.start_date).all()


@router.post("/", response_model=SchoolHolidayRead, status_code=201)
def create_school_holiday(data: SchoolHolidayCreate, _: Employee = _admin, db: Session = Depends(get_db)):
    payload = data.model_dump()
    payload["state_code"] = payload.get("state_code") or ""
    h = SchoolHoliday(**payload)
    db.add(h)
    db.commit()
    db.refresh(h)
    return h


@router.post("/import-ics")
async def import_ics(
    country_code: EmployeeCountry = Form(...),
    state_code: Optional[str] = Form(None),
    file: UploadFile = File(...),
    _: Employee = _admin,
    db: Session = Depends(get_db),
):
    """Importiert Termine aus einer hochgeladenen .ics-Datei (z.B. von einer
    Schulferien-Website heruntergeladen) für das angegebene Land (bei
    Deutschland optional zusätzlich auf ein Bundesland eingegrenzt)."""
    raw = await file.read()
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        text = raw.decode("latin-1")

    events = parse_ics_events(text)
    if not events:
        raise HTTPException(400, "Keine Termine in der Datei gefunden.")

    state = state_code or ""
    existing = {
        (h.start_date, h.end_date, h.name)
        for h in db.query(SchoolHoliday)
        .filter(SchoolHoliday.country_code == country_code, SchoolHoliday.state_code == state)
        .all()
    }
    added = 0
    for ev in events:
        key = (ev.start, ev.end, ev.summary)
        if key not in existing:
            db.add(SchoolHoliday(country_code=country_code, state_code=state, name=ev.summary, start_date=ev.start, end_date=ev.end))
            added += 1
            existing.add(key)
    db.commit()
    return {"added": added, "total": len(events)}


@router.put("/{holiday_id}", response_model=SchoolHolidayRead)
def update_school_holiday(holiday_id: int, data: SchoolHolidayUpdate, _: Employee = _admin, db: Session = Depends(get_db)):
    h = db.get(SchoolHoliday, holiday_id)
    if not h:
        raise HTTPException(404, "Schulferien-Eintrag nicht gefunden")
    for k, v in data.model_dump(exclude_unset=True).items():
        if k == "state_code" and v is None:
            v = ""
        setattr(h, k, v)
    db.commit()
    db.refresh(h)
    return h


@router.delete("/{holiday_id}", status_code=204)
def delete_school_holiday(holiday_id: int, _: Employee = _admin, db: Session = Depends(get_db)):
    h = db.get(SchoolHoliday, holiday_id)
    if h:
        db.delete(h)
        db.commit()
