"""Minimaler iCalendar (.ics, RFC 5545) VEVENT-Parser — bewusst schlank statt einer
vollen ICS-Bibliothek, da hier nur einfache, ganztägige Termine (Schulferien-
Exporte) gelesen werden müssen, keine Wiederholungsregeln, Zeitzonen o.ä."""
import re
from datetime import date, timedelta
from typing import List, NamedTuple, Optional, Tuple

from fastapi import HTTPException, UploadFile


class IcsEvent(NamedTuple):
    summary: str
    start: date
    end: date  # inklusiv


def _unfold_lines(text: str) -> List[str]:
    """RFC 5545: Zeilen, die mit Leerzeichen/Tab beginnen, sind Fortsetzungen der vorigen Zeile."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines: List[str] = []
    for raw_line in text.split("\n"):
        if raw_line.startswith((" ", "\t")) and lines:
            lines[-1] += raw_line[1:]
        else:
            lines.append(raw_line)
    return lines


def _parse_date(value: str) -> Tuple[Optional[date], bool]:
    """value z.B. '20260727' (ganztägig) oder '20260727T000000Z' (mit Zeit)."""
    match = re.match(r"(\d{4})(\d{2})(\d{2})", value.strip())
    if not match:
        return None, True
    y, m, d = (int(g) for g in match.groups())
    is_all_day = "T" not in value
    return date(y, m, d), is_all_day


def _unescape(value: str) -> str:
    return (
        value.replace("\\,", ",").replace("\\;", ";")
        .replace("\\n", " ").replace("\\N", " ").replace("\\\\", "\\")
    ).strip()


def parse_ics_events(content: str) -> List[IcsEvent]:
    events: List[IcsEvent] = []
    in_event = False
    summary: Optional[str] = None
    dtstart: Optional[date] = None
    dtend: Optional[date] = None
    dtend_is_all_day = True

    for line in _unfold_lines(content):
        stripped = line.strip()
        if stripped == "BEGIN:VEVENT":
            in_event = True
            summary, dtstart, dtend, dtend_is_all_day = None, None, None, True
            continue
        if stripped == "END:VEVENT":
            if summary and dtstart:
                end = dtstart
                if dtend:
                    # Bei ganztägigen Terminen ist DTEND exklusiv (erster Tag danach)
                    end = (dtend - timedelta(days=1)) if dtend_is_all_day else dtend
                    if end < dtstart:
                        end = dtstart
                events.append(IcsEvent(summary=summary, start=dtstart, end=end))
            in_event = False
            continue
        if not in_event or ":" not in stripped:
            continue

        key, _, value = stripped.partition(":")
        key_name = key.split(";")[0].upper()
        if key_name == "SUMMARY":
            summary = _unescape(value)
        elif key_name == "DTSTART":
            dtstart, _ = _parse_date(value)
        elif key_name == "DTEND":
            dtend, dtend_is_all_day = _parse_date(value)

    return events


# Echte Feiertags-/Ferienkalender haben wenige KB; die Grenze verhindert, dass
# eine versehentlich gewählte Riesendatei komplett in den Speicher gelesen wird.
MAX_ICS_BYTES = 2 * 1024 * 1024


async def read_ics_upload(file: UploadFile) -> str:
    raw = await file.read(MAX_ICS_BYTES + 1)
    if len(raw) > MAX_ICS_BYTES:
        raise HTTPException(413, "Die ICS-Datei ist zu groß (maximal 2 MB).")
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("latin-1")
