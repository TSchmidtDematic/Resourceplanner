"""Pure-logic tests for the booking clash/overload helpers in gantt.py — no DB,
no HTTP. These are the riskiest hand-rolled algorithms in the app (date-range
math, overtime limits) and were previously only checked manually."""
from datetime import date, timedelta
from types import SimpleNamespace

from app.api.endpoints.gantt import (
    ClashType,
    _absence_days_in_period,
    _check_absence_clash,
    _check_project_date_clash,
    _check_skill_clashes,
    _check_visa_clashes,
    _detect_daily_overload,
    _working_days,
    compute_clashes_for_booking,
)
from app.models.models import BookingType, WorkLocation

MON, TUE, WED, THU, FRI, SAT, SUN = range(7)


def _booking(id, start, end, hours_per_day=10.0, work_location=WorkLocation.OFFICE,
             overtime_planned=False, employee_id=1, booking_type=BookingType.HARD,
             travel_out=False, travel_back=False):
    return SimpleNamespace(
        id=id, start_date=start, end_date=end, hours_per_day=hours_per_day,
        work_location=work_location, overtime_planned=overtime_planned,
        employee_id=employee_id, booking_type=booking_type,
        travel_out=travel_out, travel_back=travel_back,
    )


def _absence(start, end):
    return SimpleNamespace(start_date=start, end_date=end)


def _visa(country, valid_until=None):
    return SimpleNamespace(country=country, valid_until=valid_until)


class TestWorkingDays:
    def test_full_business_week(self):
        assert _working_days(date(2026, 9, 7), date(2026, 9, 11), set()) == 5

    def test_excludes_weekend(self):
        # Monday 2026-09-07 through Sunday 2026-09-13 = 5 working days
        assert _working_days(date(2026, 9, 7), date(2026, 9, 13), set()) == 5

    def test_excludes_holiday(self):
        holiday = date(2026, 9, 9)  # Wednesday
        assert _working_days(date(2026, 9, 7), date(2026, 9, 11), {holiday}) == 4

    def test_excludes_extra_off_weekday(self):
        # Reduced-day-off employee: Wednesday (=2) also off
        assert _working_days(date(2026, 9, 7), date(2026, 9, 11), set(), extra_off_weekday=WED) == 4

    def test_single_day_range(self):
        assert _working_days(date(2026, 9, 7), date(2026, 9, 7), set()) == 1


class TestAbsenceDaysInPeriod:
    def test_absence_fully_inside_period(self):
        absences = [_absence(date(2026, 9, 8), date(2026, 9, 9))]
        assert _absence_days_in_period(absences, date(2026, 9, 7), date(2026, 9, 11), set()) == 2

    def test_absence_clipped_to_period_bounds(self):
        absences = [_absence(date(2026, 9, 1), date(2026, 9, 30))]
        assert _absence_days_in_period(absences, date(2026, 9, 7), date(2026, 9, 11), set()) == 5

    def test_absence_weekend_days_not_counted(self):
        absences = [_absence(date(2026, 9, 5), date(2026, 9, 13))]  # Sat..Sun
        assert _absence_days_in_period(absences, date(2026, 9, 5), date(2026, 9, 13), set()) == 5

    def test_overlapping_absences_not_double_counted(self):
        absences = [
            _absence(date(2026, 9, 7), date(2026, 9, 9)),
            _absence(date(2026, 9, 8), date(2026, 9, 10)),
        ]
        assert _absence_days_in_period(absences, date(2026, 9, 7), date(2026, 9, 11), set()) == 4


class TestDetectDailyOverload:
    def test_single_booking_under_limit_no_overload(self):
        bookings = [_booking(1, date(2026, 9, 7), date(2026, 9, 7), hours_per_day=8.0)]
        result = _detect_daily_overload(bookings, daily_hours=10.0, overtime_quota_pct=20.0,
                                         max_daily_hours_overtime=10.0)
        assert result[1]["days"] == []

    def test_exactly_at_limit_is_not_overload(self):
        bookings = [_booking(1, date(2026, 9, 7), date(2026, 9, 7), hours_per_day=10.0)]
        result = _detect_daily_overload(bookings, daily_hours=10.0, overtime_quota_pct=20.0,
                                         max_daily_hours_overtime=10.0)
        assert result[1]["days"] == []

    def test_two_office_bookings_exceed_daily_limit(self):
        d = date(2026, 9, 7)
        bookings = [
            _booking(1, d, d, hours_per_day=6.0),
            _booking(2, d, d, hours_per_day=6.0),
        ]
        result = _detect_daily_overload(bookings, daily_hours=10.0, overtime_quota_pct=20.0,
                                         max_daily_hours_overtime=10.0)
        assert result[1]["days"] == [d]
        assert result[1]["other_ids"] == [2]
        assert result[2]["other_ids"] == [1]

    def test_site_overtime_quota_extends_limit(self):
        d = date(2026, 9, 7)
        # 10h base + 20% site quota = 12h limit; 11h booked on SITE stays under it
        bookings = [_booking(1, d, d, hours_per_day=11.0, work_location=WorkLocation.SITE)]
        result = _detect_daily_overload(bookings, daily_hours=10.0, overtime_quota_pct=20.0,
                                         max_daily_hours_overtime=10.0)
        assert result[1]["days"] == []

    def test_site_quota_does_not_apply_to_office_bookings(self):
        d = date(2026, 9, 7)
        bookings = [_booking(1, d, d, hours_per_day=11.0, work_location=WorkLocation.OFFICE)]
        result = _detect_daily_overload(bookings, daily_hours=10.0, overtime_quota_pct=20.0,
                                         max_daily_hours_overtime=10.0)
        assert result[1]["days"] == [d]

    def test_overtime_planned_raises_limit_to_fixed_cap(self):
        d = date(2026, 9, 7)
        bookings = [_booking(1, d, d, hours_per_day=13.0, overtime_planned=True)]
        result = _detect_daily_overload(bookings, daily_hours=10.0, overtime_quota_pct=20.0,
                                         max_daily_hours_overtime=14.0)
        assert result[1]["days"] == []

    def test_non_overlapping_bookings_do_not_conflict(self):
        bookings = [
            _booking(1, date(2026, 9, 7), date(2026, 9, 7), hours_per_day=8.0),
            _booking(2, date(2026, 9, 8), date(2026, 9, 8), hours_per_day=8.0),
        ]
        result = _detect_daily_overload(bookings, daily_hours=10.0, overtime_quota_pct=20.0,
                                         max_daily_hours_overtime=10.0)
        assert result[1]["days"] == []
        assert result[2]["days"] == []


class TestCheckSkillClashes:
    def test_missing_skill_is_error(self):
        clashes = _check_skill_clashes(_booking(1, date(2026, 9, 7), date(2026, 9, 11)),
                                        required_skills=[(1, "Schweißen")], employee_skills={})
        assert len(clashes) == 1
        assert clashes[0].clash_type == ClashType.MISSING_SKILL
        assert clashes[0].severity == "ERROR"

    def test_skill_present_no_expiry_no_clash(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        clashes = _check_skill_clashes(booking, required_skills=[(1, "Schweißen")],
                                        employee_skills={1: None})
        assert clashes == []

    def test_skill_expires_during_booking_is_warning(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        clashes = _check_skill_clashes(booking, required_skills=[(1, "Schweißen")],
                                        employee_skills={1: date(2026, 9, 9)})
        assert clashes[0].clash_type == ClashType.EXPIRED_SKILL
        assert clashes[0].severity == "WARNING"

    def test_skill_already_expired_before_booking_is_error(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        clashes = _check_skill_clashes(booking, required_skills=[(1, "Schweißen")],
                                        employee_skills={1: date(2026, 9, 1)})
        assert clashes[0].clash_type == ClashType.EXPIRED_SKILL
        assert clashes[0].severity == "ERROR"

    def test_skill_valid_past_booking_end_no_clash(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        clashes = _check_skill_clashes(booking, required_skills=[(1, "Schweißen")],
                                        employee_skills={1: date(2026, 12, 31)})
        assert clashes == []


class TestCheckVisaClashes:
    def test_no_project_country_no_clash(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        assert _check_visa_clashes(booking, None, []) == []

    def test_missing_visa_is_error(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        clashes = _check_visa_clashes(booking, "Spain", [])
        assert clashes[0].clash_type == ClashType.MISSING_VISA

    def test_expired_before_start_is_error(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        clashes = _check_visa_clashes(booking, "Spain", [_visa("Spain", date(2026, 9, 1))])
        assert clashes[0].clash_type == ClashType.EXPIRED_VISA
        assert clashes[0].severity == "ERROR"

    def test_expires_during_booking_is_warning(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        clashes = _check_visa_clashes(booking, "Spain", [_visa("Spain", date(2026, 9, 9))])
        assert clashes[0].clash_type == ClashType.EXPIRED_VISA
        assert clashes[0].severity == "WARNING"

    def test_valid_visa_no_clash(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        assert _check_visa_clashes(booking, "Spain", [_visa("Spain", None)]) == []

    def test_country_match_is_case_insensitive(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        assert _check_visa_clashes(booking, "SPAIN", [_visa("spain", None)]) == []


class TestCheckAbsenceClash:
    def test_no_absences_no_clash(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        assert _check_absence_clash(booking, []) == []

    def test_overlapping_absence_is_error(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        clashes = _check_absence_clash(booking, [_absence(date(2026, 9, 9), date(2026, 9, 20))])
        assert clashes[0].clash_type == ClashType.ABSENCE_CONFLICT
        assert clashes[0].severity == "ERROR"

    def test_non_overlapping_absence_no_clash(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        assert _check_absence_clash(booking, [_absence(date(2026, 9, 20), date(2026, 9, 25))]) == []


class TestCheckProjectDateClash:
    def test_no_project_dates_no_clash(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        assert _check_project_date_clash(booking, None, None) == []

    def test_booking_within_project_dates_no_clash(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        assert _check_project_date_clash(booking, date(2026, 9, 1), date(2026, 9, 30)) == []

    def test_booking_before_project_start(self):
        booking = _booking(1, date(2026, 8, 1), date(2026, 9, 11))
        clashes = _check_project_date_clash(booking, date(2026, 9, 1), None)
        assert len(clashes) == 1
        assert clashes[0].clash_type == ClashType.OUTSIDE_PROJECT_DATES

    def test_booking_after_project_end_and_before_start_gives_two_clashes(self):
        booking = _booking(1, date(2026, 8, 1), date(2026, 10, 1))
        clashes = _check_project_date_clash(booking, date(2026, 9, 1), date(2026, 9, 30))
        assert len(clashes) == 2


class TestComputeClashesForBooking:
    def test_soft_booking_skips_skill_and_absence_checks(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11),
                            employee_id=None, booking_type=BookingType.SOFT)
        clashes = compute_clashes_for_booking(
            booking=booking, overloaded_dates=[], required_skills=[(1, "Schweißen")],
            employee_skills={}, employee_visas=[], project_country=None,
            employee_absences=[_absence(date(2026, 9, 8), date(2026, 9, 8))],
        )
        assert clashes == []

    def test_hard_booking_reports_missing_skill_and_absence(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11), booking_type=BookingType.HARD)
        clashes = compute_clashes_for_booking(
            booking=booking, overloaded_dates=[], required_skills=[(1, "Schweißen")],
            employee_skills={}, employee_visas=[], project_country=None,
            employee_absences=[_absence(date(2026, 9, 8), date(2026, 9, 8))],
        )
        types = {c.clash_type for c in clashes}
        assert ClashType.MISSING_SKILL in types
        assert ClashType.ABSENCE_CONFLICT in types

    def test_overloaded_dates_produce_daily_hours_exceeded(self):
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        clashes = compute_clashes_for_booking(
            booking=booking, overloaded_dates=[date(2026, 9, 7)], required_skills=[],
            employee_skills={}, employee_visas=[], project_country=None,
        )
        assert clashes[0].clash_type == ClashType.DAILY_HOURS_EXCEEDED
        assert clashes[0].severity == "ERROR"

    def test_visa_check_is_not_applied_even_when_missing(self):
        """compute_clashes_for_booking deliberately skips visa checks (EU-only
        staffing per the inline comment) — a missing visa must not surface here
        even though _check_visa_clashes itself would flag it."""
        booking = _booking(1, date(2026, 9, 7), date(2026, 9, 11))
        clashes = compute_clashes_for_booking(
            booking=booking, overloaded_dates=[], required_skills=[],
            employee_skills={}, employee_visas=[], project_country="Spain",
        )
        assert clashes == []
