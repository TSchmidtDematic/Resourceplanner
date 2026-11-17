import { describe, expect, it } from 'vitest'
import { addWorkingDays, computeWorkingDays, subtractWorkingDays, type WorkDayOptions } from './workingDays'
import { reducedDayOffToJsDay } from './weekdays'

// 2026-10-26 ist ein Montag, 2026-10-30 Freitag, 2026-11-01 Sonntag
const STANDARD: WorkDayOptions = { reducedDayOffJsDay: null, includeSaturday: false, includeSunday: false }
const FREITAG_FREI: WorkDayOptions = { ...STANDARD, reducedDayOffJsDay: reducedDayOffToJsDay(4) }

describe('computeWorkingDays', () => {
  it('zählt Montag bis Sonntag als 5 Arbeitstage', () => {
    expect(computeWorkingDays('2026-10-26', '2026-11-01', STANDARD)).toBe(5)
  })

  it('lässt den vertraglich freien Tag aus', () => {
    expect(computeWorkingDays('2026-10-26', '2026-11-01', FREITAG_FREI)).toBe(4)
  })

  it('zählt Wochenendtage nur, wenn eingeschlossen', () => {
    expect(computeWorkingDays('2026-10-26', '2026-11-01', { ...STANDARD, includeSaturday: true })).toBe(6)
    expect(computeWorkingDays('2026-10-26', '2026-11-01', { ...STANDARD, includeSaturday: true, includeSunday: true })).toBe(7)
  })

  it('liefert mindestens 1, auch für einen reinen Wochenendzeitraum', () => {
    expect(computeWorkingDays('2026-10-31', '2026-11-01', STANDARD)).toBe(1)
  })

  it('liefert 0 ohne Start- oder Enddatum', () => {
    expect(computeWorkingDays('', '2026-11-01', STANDARD)).toBe(0)
  })
})

describe('addWorkingDays', () => {
  it('Montag + 5 Arbeitstage endet am Freitag', () => {
    expect(addWorkingDays('2026-10-26', 5, STANDARD)).toBe('2026-10-30')
  })

  it('überspringt das Wochenende', () => {
    expect(addWorkingDays('2026-10-29', 3, STANDARD)).toBe('2026-11-02')
  })

  it('überspringt den freien Tag', () => {
    expect(addWorkingDays('2026-10-26', 5, FREITAG_FREI)).toBe('2026-11-02')
  })

  it('beginnt bei einem Start am Wochenende mit dem nächsten Arbeitstag', () => {
    expect(addWorkingDays('2026-10-31', 1, STANDARD)).toBe('2026-11-02')
  })

  it('ist die Umkehrung von computeWorkingDays', () => {
    const tage = computeWorkingDays('2026-10-26', '2026-11-13', STANDARD)
    expect(addWorkingDays('2026-10-26', tage, STANDARD)).toBe('2026-11-13')
  })
})

describe('subtractWorkingDays', () => {
  it('Freitag - 5 Arbeitstage beginnt am Montag', () => {
    expect(subtractWorkingDays('2026-10-30', 5, STANDARD)).toBe('2026-10-26')
  })

  it('überspringt das Wochenende rückwärts', () => {
    expect(subtractWorkingDays('2026-11-02', 2, STANDARD)).toBe('2026-10-30')
  })
})
