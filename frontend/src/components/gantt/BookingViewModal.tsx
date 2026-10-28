import { Dialog } from '@headlessui/react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { format, parseISO } from 'date-fns'
import { bookingApi } from '../../api/endpoints'
import { BookingTypeBadge } from '../shared/StatusBadge'
import type { GanttBooking } from '../../types'
import { notify } from '../shared/feedbackStore'

interface Props {
  isOpen: boolean
  onClose: () => void
  booking: GanttBooking | null
  currentUserId?: number
}

// Reine Lese-Ansicht für Mitarbeiter (RESOURCE) — bewusst eine eigene,
// separate Komponente statt BookingModal.tsx um einen Nur-Lese-Modus zu
// erweitern: BookingModal biegt seinen Formular-Zustand für RESOURCE immer
// auf "neue Abwesenheit anlegen" um (siehe dort), eine bestehende Buchung
// ließe sich darüber nicht sauber nur anzeigen. Einzige erlaubte Aktion
// hier: die eigene Buchung als (nicht mehr) abgeschlossen melden.
export default function BookingViewModal({ isOpen, onClose, booking, currentUserId }: Props) {
  const { t } = useTranslation()
  const qc = useQueryClient()

  const completeMutation = useMutation({
    mutationFn: (completed: boolean) => bookingApi.setCompleted(booking!.id, completed),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gantt'] })
      qc.invalidateQueries({ queryKey: ['my-gantt'] })
      onClose()
    },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  if (!booking) return null
  const isOwn = booking.employee_id != null && booking.employee_id === currentUserId

  return (
    <Dialog open={isOpen} onClose={onClose} className="relative z-50">
      <div className="fixed inset-0 bg-black/40" aria-hidden="true" />
      <div className="fixed inset-0 flex items-center justify-center p-4">
        <Dialog.Panel className="bg-white dark:bg-gray-900 hc:bg-black hc:border-2 hc:border-white rounded-xl shadow-xl w-full max-w-md">
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700 hc:border-white">
            <Dialog.Title className="text-lg font-semibold text-gray-900 dark:text-gray-100 hc:text-white">
              {t('bookingModal.viewTitle')}
            </Dialog.Title>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hc:text-gray-200 hc:hover:text-white text-xl leading-none">×</button>
          </div>

          <div className="p-6 space-y-3 text-sm">
            <Row label={t('bookingModal.project')}>
              {booking.project_number} — {booking.project_name}
            </Row>
            <Row label={t('bookingModal.bookingType')}>
              <BookingTypeBadge type={booking.booking_type} />
            </Row>
            <Row label={t('bookingModal.start')}>{format(parseISO(booking.start_date), 'dd.MM.yyyy')}</Row>
            <Row label={t('bookingModal.end')}>{format(parseISO(booking.end_date), 'dd.MM.yyyy')}</Row>
            <Row label={t('bookingModal.hoursPerDay')}>{booking.hours_per_day}h</Row>
            {booking.total_hours != null && <Row label={t('bookingModal.totalHours')}>{booking.total_hours}h</Row>}
            <Row label={t('bookingModal.workLocation')}>{t(`enums.workLocation.${booking.work_location}`)}</Row>
            {(booking.travel_out || booking.travel_back) && (
              <Row label={t('bookingModal.travelTimes')}>
                {[
                  booking.travel_out && t('bookingModal.departure'),
                  booking.travel_back && t('bookingModal.arrival'),
                ].filter(Boolean).join(' · ')}
              </Row>
            )}
            {booking.notes && <Row label={t('bookingModal.notes')}>{booking.notes}</Row>}

            <div className="pt-3 mt-3 border-t border-gray-100 dark:border-gray-800 hc:border-white">
              <Row label={t('bookingModal.completedLabel')}>
                <span className={booking.completed ? 'badge-green' : 'badge-gray'}>
                  {booking.completed ? t('bookingModal.completedYes') : t('bookingModal.completedNo')}
                </span>
              </Row>
              {isOwn && (
                <button
                  className="btn-primary text-xs py-1.5 mt-3 w-full"
                  onClick={() => completeMutation.mutate(!booking.completed)}
                  disabled={completeMutation.isPending}
                >
                  {completeMutation.isPending
                    ? t('common.saving')
                    : booking.completed ? t('bookingModal.markIncomplete') : t('bookingModal.markComplete')}
                </button>
              )}
            </div>
          </div>

          <div className="px-6 py-4 border-t border-gray-200 dark:border-gray-700 hc:border-white flex justify-end">
            <button className="btn-secondary" onClick={onClose}>{t('common.close')}</button>
          </div>
        </Dialog.Panel>
      </div>
    </Dialog>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-0.5">
      <span className="text-gray-500 dark:text-gray-400 hc:text-gray-300 shrink-0">{label}</span>
      <span className="text-gray-900 dark:text-gray-100 hc:text-white text-right">{children}</span>
    </div>
  )
}
