from datetime import date
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models.models import Employee, PublicHoliday
from app.core.deps import require_admin
from app.core.german_holidays import german_holidays_for_years
from app.core.ics_parser import parse_ics_events
from app.schemas.schemas import PublicHolidayCreate, PublicHolidayRead

_admin = Depends(require_admin)

router = APIRouter()

# Bereich, für den beim Seeden bundesweite + landesspezifische Feiertage angelegt
# werden (bewegliche Feiertage werden dabei aus dem Ostersonntag berechnet, siehe
# app.core.german_holidays — funktioniert auch über 2030 hinaus, falls needed).
_SEED_START_YEAR = 2025
_SEED_END_YEAR = 2030


@router.get("/", response_model=List[PublicHolidayRead])
def list_holidays(
    start: Optional[date] = None,
    end: Optional[date] = None,
    country_code: str = "DE",
    state_code: Optional[str] = None,
    db: Session = Depends(get_db),
):
    """Ohne state_code werden nur bundesweite Feiertage geliefert (state_code IS
    NULL); mit state_code zusätzlich die des angegebenen Bundeslands."""
    q = db.query(PublicHoliday).filter(PublicHoliday.country_code == country_code)
    if start:
        q = q.filter(PublicHoliday.date >= start)
    if end:
        q = q.filter(PublicHoliday.date <= end)
    if state_code:
        q = q.filter(or_(PublicHoliday.state_code.is_(None), PublicHoliday.state_code == state_code))
    else:
        q = q.filter(PublicHoliday.state_code.is_(None))
    return q.order_by(PublicHoliday.date).all()


@router.post("/", response_model=PublicHolidayRead, status_code=201)
def create_holiday(data: PublicHolidayCreate, _: Employee = _admin, db: Session = Depends(get_db)):
    h = PublicHoliday(**data.model_dump())
    db.add(h)
    db.commit()
    db.refresh(h)
    return h


@router.delete("/{holiday_id}", status_code=204)
def delete_holiday(holiday_id: int, _: Employee = _admin, db: Session = Depends(get_db)):
    h = db.get(PublicHoliday, holiday_id)
    if h:
        db.delete(h)
        db.commit()


@router.post("/import-ics")
async def import_ics(
    country_code: str = Form(...),
    state_code: Optional[str] = Form(None),
    file: UploadFile = File(...),
    _: Employee = _admin,
    db: Session = Depends(get_db),
):
    """Importiert gesetzliche Feiertage aus einer hochgeladenen .ics-Datei für ein
    beliebiges Land (z.B. Spanien, Litauen) — für Deutschland gibt es mit
    /seed-germany bereits eine berechnete, feinere Alternative je Bundesland,
    dieser generische Import funktioniert aber genauso für DE."""
    raw = await file.read()
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        text = raw.decode("latin-1")

    events = parse_ics_events(text)
    if not events:
        raise HTTPException(400, "Keine Termine in der Datei gefunden.")

    existing = {
        (h.date, h.state_code) for h in db.query(PublicHoliday).filter(PublicHoliday.country_code == country_code).all()
    }
    added = 0
    for ev in events:
        key = (ev.start, state_code or None)
        if key not in existing:
            db.add(PublicHoliday(date=ev.start, name=ev.summary, country_code=country_code, state_code=state_code or None))
            added += 1
            existing.add(key)
    db.commit()
    return {"added": added, "total": len(events)}


@router.post("/seed-germany", status_code=201)
def seed_german_holidays(_: Employee = _admin, db: Session = Depends(get_db)):
    """Lädt bundesweite + bundeslandspezifische Feiertage für {_SEED_START_YEAR}-
    {_SEED_END_YEAR} in die Datenbank (idempotent, überschreibt bereits vorhandene
    Bundesfeiertage aus früheren Seed-Läufen nicht doppelt)."""
    all_holidays = german_holidays_for_years(_SEED_START_YEAR, _SEED_END_YEAR)
    existing = {
        (h.date, h.state_code) for h in db.query(PublicHoliday).filter(PublicHoliday.country_code == "DE").all()
    }
    added = 0
    for entry in all_holidays:
        key = (entry.date, entry.state_code)
        if key not in existing:
            db.add(PublicHoliday(date=entry.date, name=entry.name, country_code="DE", state_code=entry.state_code))
            added += 1
    db.commit()
    return {"added": added, "total": len(all_holidays)}
