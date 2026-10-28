import { addDays, format, parseISO } from 'date-fns'

// Arbeitstage-Rechnung des Buchungsdialogs: Dauer in Arbeitstagen <-> Enddatum.
// Wochenenden zählen nur, wenn ausdrücklich eingeschlossen; der vertraglich
// freie Tag (reduzierte Vollzeit) zählt nie.

export interface WorkDayOptions {
  reducedDayOffJsDay: number | null
  includeSaturday: boolean
  includeSunday: boolean
}

export function isWorkingDay(d: Date, opts: WorkDayOptions): boolean {
  const dow = d.getDay()
  if (dow === 6) return opts.includeSaturday
  if (dow === 0) return opts.includeSunday
  if (opts.reducedDayOffJsDay !== null && dow === opts.reducedDayOffJsDay) return false
  return true
}

export function computeWorkingDays(start: string, end: string, opts: WorkDayOptions): number {
  if (!start || !end) return 0
  let count = 0
  let current = parseISO(start)
  const endDt = parseISO(end)
  while (current <= endDt) {
    if (isWorkingDay(current, opts)) count++
    current = addDays(current, 1)
  }
  return Math.max(count, 1)
}

export function addWorkingDays(start: string, workingDays: number, opts: WorkDayOptions): string {
  let count = 0
  let current = parseISO(start)
  let result = current
  while (count < workingDays) {
    if (isWorkingDay(current, opts)) {
      count++
      result = current
    }
    if (count < workingDays) current = addDays(current, 1)
  }
  return format(result, 'yyyy-MM-dd')
}

export function subtractWorkingDays(end: string, workingDays: number, opts: WorkDayOptions): string {
  let count = 0
  let current = parseISO(end)
  let result = current
  while (count < workingDays) {
    if (isWorkingDay(current, opts)) {
      count++
      result = current
    }
    if (count < workingDays) current = addDays(current, -1)
  }
  return format(result, 'yyyy-MM-dd')
}
