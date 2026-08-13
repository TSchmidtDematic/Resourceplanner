// Gespeicherter Wert folgt Python date.weekday(): 0=Montag..4=Freitag
export const WEEKDAYS = [
  { value: 0, key: 'weekdayMonday' },
  { value: 1, key: 'weekdayTuesday' },
  { value: 2, key: 'weekdayWednesday' },
  { value: 3, key: 'weekdayThursday' },
  { value: 4, key: 'weekdayFriday' },
] as const

// JS Date.getDay() verwendet 0=Sonntag..6=Samstag — daher +1 Offset für Mo-Fr (1-5)
export function reducedDayOffToJsDay(pythonWeekday: number): number {
  return pythonWeekday + 1
}
