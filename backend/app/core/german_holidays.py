"""Berechnet gesetzliche Feiertage in Deutschland — bundesweit und je Bundesland.

Bewegliche Feiertage (Karfreitag, Ostermontag, Christi Himmelfahrt, Pfingstmontag,
Fronleichnam, Buß- und Bettag) werden aus dem Ostersonntag berechnet (Gauß'sche
Osterformel), nicht hartkodiert — die Funktionen liefern damit für jedes Jahr
korrekte Daten, nicht nur bis 2030.
"""
from datetime import date, timedelta
from typing import List, NamedTuple, Optional


class HolidayEntry(NamedTuple):
    date: date
    name: str
    state_code: Optional[str]  # None = bundesweit


def easter_sunday(year: int) -> date:
    """Gaußsche Osterformel (gregorianischer Kalender)."""
    a = year % 19
    b = year % 4
    c = year % 7
    k = year // 100
    p = (13 + 8 * k) // 25
    q = k // 4
    m = (15 - p + k - q) % 30
    n = (4 + k - q) % 7
    d = (19 * a + m) % 30
    e = (2 * b + 4 * c + 6 * d + n) % 7
    if (d == 29 and e == 6) or (d == 28 and e == 6 and (11 * m + 11) % 30 < 19):
        d -= 7
    return date(year, 3, 22) + timedelta(days=d + e)


def _buss_und_bettag(year: int) -> date:
    """Mittwoch vor dem 23. November."""
    nov23 = date(year, 11, 23)
    offset = (nov23.weekday() - 2) % 7  # Mittwoch = weekday() 2
    if offset == 0:
        offset = 7
    return nov23 - timedelta(days=offset)


def german_holidays_for_year(year: int) -> List[HolidayEntry]:
    easter = easter_sunday(year)

    entries = [
        # Bundesweit
        HolidayEntry(date(year, 1, 1), "Neujahr", None),
        HolidayEntry(easter - timedelta(days=2), "Karfreitag", None),
        HolidayEntry(easter + timedelta(days=1), "Ostermontag", None),
        HolidayEntry(date(year, 5, 1), "Tag der Arbeit", None),
        HolidayEntry(easter + timedelta(days=39), "Christi Himmelfahrt", None),
        HolidayEntry(easter + timedelta(days=50), "Pfingstmontag", None),
        HolidayEntry(date(year, 10, 3), "Tag der deutschen Einheit", None),
        HolidayEntry(date(year, 12, 25), "1. Weihnachtstag", None),
        HolidayEntry(date(year, 12, 26), "2. Weihnachtstag", None),
    ]

    for state in ("BW", "BY", "ST"):
        entries.append(HolidayEntry(date(year, 1, 6), "Heilige Drei Könige", state))

    for state in ("BE", "MV"):
        entries.append(HolidayEntry(date(year, 3, 8), "Internationaler Frauentag", state))

    for state in ("BW", "BY", "HE", "NW", "RP", "SL"):
        entries.append(HolidayEntry(easter + timedelta(days=60), "Fronleichnam", state))

    entries.append(HolidayEntry(date(year, 8, 15), "Mariä Himmelfahrt", "SL"))
    entries.append(HolidayEntry(date(year, 9, 20), "Weltkindertag", "TH"))

    for state in ("BB", "HB", "HH", "MV", "NI", "SN", "ST", "SH", "TH"):
        entries.append(HolidayEntry(date(year, 10, 31), "Reformationstag", state))

    for state in ("BW", "BY", "NW", "RP", "SL"):
        entries.append(HolidayEntry(date(year, 11, 1), "Allerheiligen", state))

    entries.append(HolidayEntry(_buss_und_bettag(year), "Buß- und Bettag", "SN"))

    return entries


def german_holidays_for_years(start_year: int, end_year: int) -> List[HolidayEntry]:
    result: List[HolidayEntry] = []
    for y in range(start_year, end_year + 1):
        result.extend(german_holidays_for_year(y))
    return result


def holiday_dates_for_state(holidays, state_code: Optional[str]) -> set:
    """Filtert eine Liste von Objekten mit .date/.state_code auf bundesweite +
    die eines bestimmten Bundeslands. state_code=None → nur bundesweite Feiertage."""
    return {h.date for h in holidays if h.state_code is None or h.state_code == state_code}
