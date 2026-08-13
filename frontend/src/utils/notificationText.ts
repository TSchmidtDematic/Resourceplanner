import i18n from '../i18n'

type Translate = (key: string, options?: Record<string, unknown>) => string

// Die Sprache der E-Mail richtet sich nach dem Standort des Mitarbeiters, nicht
// nach der UI-Sprache des Planers, der die Benachrichtigung öffnet.
const COUNTRY_TO_LANG: Record<string, string> = { DE: 'de', LT: 'lt', ES: 'es' }

export function getEmployeeLanguage(countryCode?: string | null): string {
  if (!countryCode) return 'en'
  return COUNTRY_TO_LANG[countryCode.toUpperCase()] ?? 'en'
}

export interface BookingEmailData {
  employeeName: string
  projectNumber: string
  projectName: string
  bookingType: 'HARD' | 'SOFT'
  startDate: string
  endDate: string
  hoursPerDay: number
  pspCode?: string
  notes?: string
  travelOut?: boolean
  travelBack?: boolean
}

export function bookingEmailSubject(data: BookingEmailData, t: Translate): string {
  return t('bookingModal.emailText.subject', { number: data.projectNumber, name: data.projectName })
}

export function buildBookingEmailText(data: BookingEmailData, t: Translate): string {
  const lines = [
    t('bookingModal.emailText.greeting', { name: data.employeeName }),
    '',
    t('bookingModal.emailText.intro'),
    '',
    t('bookingModal.emailText.projectLine', { number: data.projectNumber, name: data.projectName }),
    t('bookingModal.emailText.typeLine', { type: t(`enums.bookingType.${data.bookingType}`) }),
    t('bookingModal.emailText.periodLine', { start: data.startDate, end: data.endDate }),
    t('bookingModal.emailText.hoursLine', { hours: data.hoursPerDay }),
  ]
  if (data.pspCode) lines.push(t('bookingModal.emailText.pspLine', { code: data.pspCode }))
  if (data.travelOut) lines.push(t('bookingModal.emailText.travelOutLine', { date: data.startDate }))
  if (data.travelBack) lines.push(t('bookingModal.emailText.travelBackLine', { date: data.endDate }))
  if (data.notes) lines.push(t('bookingModal.emailText.notesLine', { notes: data.notes }))
  return lines.join('\n')
}

// Baut den Text primär in der Sprache des Standorts des Mitarbeiters, zusätzlich
// immer auf Englisch darunter (außer der Standort ist ohnehin Englisch).
export function buildBilingualBookingEmail(
  data: BookingEmailData, employeeCountryCode?: string | null
): { subject: string; body: string } {
  const lang = getEmployeeLanguage(employeeCountryCode)
  const primaryT = i18n.getFixedT(lang)
  const subject = bookingEmailSubject(data, primaryT)
  const body = buildBookingEmailText(data, primaryT)
  if (lang === 'en') return { subject, body }
  const enT = i18n.getFixedT('en')
  return {
    subject: `${subject} / ${bookingEmailSubject(data, enT)}`,
    body: `${body}\n\n----------\n\n${buildBookingEmailText(data, enT)}`,
  }
}

export interface ProjectEmailBookingRow {
  startDate: string
  endDate: string
  bookingType: 'HARD' | 'SOFT'
  hoursPerDay: number
}

export interface ProjectEmailData {
  employeeName: string
  projectNumber: string
  projectName: string
  projectStart?: string
  projectEnd?: string
  country?: string
  bookings: ProjectEmailBookingRow[]
}

export function projectEmailSubject(data: ProjectEmailData, t: Translate): string {
  return t('projects.emailText.subject', { number: data.projectNumber, name: data.projectName })
}

export function buildProjectEmailText(data: ProjectEmailData, t: Translate): string {
  const lines = [
    t('projects.emailText.greeting', { name: data.employeeName }),
    '',
    t('projects.emailText.intro'),
    '',
    t('projects.emailText.projectLine', { number: data.projectNumber, name: data.projectName }),
  ]
  if (data.projectStart && data.projectEnd) {
    lines.push(t('projects.emailText.periodLine', { start: data.projectStart, end: data.projectEnd }))
  }
  if (data.country) lines.push(t('projects.emailText.countryLine', { country: data.country }))
  lines.push('', t('projects.emailText.bookingsHeader'))
  for (const b of data.bookings) {
    lines.push(t('projects.emailText.bookingLine', {
      start: b.startDate,
      end: b.endDate,
      type: t(`enums.bookingType.${b.bookingType}`),
      hours: b.hoursPerDay,
    }))
  }
  return lines.join('\n')
}

// Baut den Text primär in der Sprache des Standorts des Mitarbeiters, zusätzlich
// immer auf Englisch darunter (außer der Standort ist ohnehin Englisch).
export function buildBilingualProjectEmail(
  data: ProjectEmailData, employeeCountryCode?: string | null
): { subject: string; body: string } {
  const lang = getEmployeeLanguage(employeeCountryCode)
  const primaryT = i18n.getFixedT(lang)
  const subject = projectEmailSubject(data, primaryT)
  const body = buildProjectEmailText(data, primaryT)
  if (lang === 'en') return { subject, body }
  const enT = i18n.getFixedT('en')
  return {
    subject: `${subject} / ${projectEmailSubject(data, enT)}`,
    body: `${body}\n\n----------\n\n${buildProjectEmailText(data, enT)}`,
  }
}
