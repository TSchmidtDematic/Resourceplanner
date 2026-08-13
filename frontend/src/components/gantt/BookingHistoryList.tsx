import { useTranslation } from 'react-i18next'
import { format, parseISO } from 'date-fns'
import { getDateFnsLocale } from '../../i18n/dateFnsLocale'
import type { BookingHistoryEntry } from '../../types'

const DATE_FIELDS = new Set(['start_date', 'end_date'])
const BOOL_FIELDS = new Set(['travel_out', 'travel_back', 'overtime_planned'])

function formatHistoryValue(field: string, value: unknown, t: (k: string) => string): string {
  if (value === null || value === undefined || value === '') return '–'
  if (DATE_FIELDS.has(field)) {
    try { return format(parseISO(String(value)), 'dd.MM.yyyy') } catch { return String(value) }
  }
  if (BOOL_FIELDS.has(field)) return value ? t('common.yes') : t('common.no')
  if (field === 'employee_id') return `#${value}`
  if (field === 'booking_type') return t(`enums.bookingType.${value}`)
  if (field === 'work_location') return t(`enums.workLocation.${value}`)
  return String(value)
}

const ACTION_BADGE: Record<string, string> = {
  CREATED: 'badge-green',
  UPDATED: 'badge-blue',
  DELETED: 'badge-red',
}

interface Props {
  entries: BookingHistoryEntry[]
  loading?: boolean
  showBookingLabel?: boolean
}

export default function BookingHistoryList({ entries, loading, showBookingLabel }: Props) {
  const { t, i18n } = useTranslation()
  const locale = getDateFnsLocale(i18n.language)

  if (loading) {
    return <p className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300">{t('bookingHistory.loading')}</p>
  }
  if (entries.length === 0) {
    return <p className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300">{t('bookingHistory.empty')}</p>
  }

  return (
    <ul className="space-y-2.5">
      {entries.map(entry => (
        <li key={entry.id} className="text-xs border-l-2 border-gray-200 dark:border-gray-700 hc:border-white pl-2.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-medium text-gray-700 dark:text-gray-200 hc:text-white">
              {format(parseISO(entry.changed_at), 'dd.MM.yyyy HH:mm', { locale })}
            </span>
            <span className="text-gray-400 dark:text-gray-500 hc:text-gray-300">
              {entry.changed_by ? `${entry.changed_by.last_name}, ${entry.changed_by.first_name}` : t('bookingHistory.unknownUser')}
            </span>
            <span className={ACTION_BADGE[entry.action] ?? 'badge-gray'}>
              {t(`bookingHistory.action.${entry.action}`)}
            </span>
            {showBookingLabel && (
              <span className="text-gray-500 dark:text-gray-400 hc:text-gray-200">{entry.booking_label}</span>
            )}
          </div>
          {entry.changes.length > 0 && (
            <ul className="mt-1 ml-0.5 space-y-0.5">
              {entry.changes.map((c, i) => (
                <li key={i} className="text-gray-500 dark:text-gray-400 hc:text-gray-200">
                  {t(`bookingHistory.field.${c.field}`, c.field)}:{' '}
                  <span className="line-through opacity-60">{formatHistoryValue(c.field, c.old, t)}</span>
                  {' → '}
                  <span>{formatHistoryValue(c.field, c.new, t)}</span>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  )
}
