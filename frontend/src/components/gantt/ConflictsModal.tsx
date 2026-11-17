import { Dialog } from '@headlessui/react'
import { useTranslation } from 'react-i18next'
import type { GanttBooking } from '../../types'
import { ExclamationCircleIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline'

export interface ConflictItem {
  booking: GanttBooking
  employeeName: string
}

interface Props {
  isOpen: boolean
  onClose: () => void
  conflicts: ConflictItem[]
  onSelectBooking: (booking: GanttBooking) => void
}

export default function ConflictsModal({ isOpen, onClose, conflicts, onSelectBooking }: Props) {
  const { t } = useTranslation()

  return (
    <Dialog open={isOpen} onClose={onClose} className="relative z-50">
      <div className="fixed inset-0 bg-black/40" aria-hidden="true" />

      <div className="fixed inset-0 flex items-center justify-center p-4">
        <Dialog.Panel className="bg-white dark:bg-gray-900 hc:bg-black hc:border-2 hc:border-white rounded-xl shadow-xl w-full max-w-lg max-h-[80vh] flex flex-col">
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700 hc:border-white shrink-0">
            <Dialog.Title className="text-lg font-semibold text-gray-900 dark:text-gray-100 hc:text-white">
              {t('disposition.conflictsModalTitle')} ({conflicts.length})
            </Dialog.Title>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hc:text-gray-200 hc:hover:text-white text-xl leading-none">×</button>
          </div>

          <div className="overflow-y-auto p-4 space-y-2">
            {conflicts.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('disposition.conflictsModalEmpty')}</p>
            ) : (
              conflicts.map(({ booking, employeeName }) => (
                <button
                  key={booking.id}
                  onClick={() => onSelectBooking(booking)}
                  className="w-full text-left rounded-lg border border-red-200 dark:border-red-800 hc:border-2 hc:border-red-400 bg-red-50 dark:bg-red-950/30 hc:bg-black px-3 py-2 hover:bg-red-100 dark:hover:bg-red-900/40 hc:hover:bg-gray-900 transition-colors"
                >
                  <div className="flex justify-between items-baseline gap-2">
                    <span className="font-medium text-sm text-gray-900 dark:text-gray-100 hc:text-white">{employeeName}</span>
                    <span className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 shrink-0">
                      {booking.start_date} – {booking.end_date}
                    </span>
                  </div>
                  <p className="text-xs text-gray-600 dark:text-gray-400 hc:text-gray-200 truncate">
                    {booking.project_number} — {booking.project_name}
                  </p>
                  <ul className="mt-1 space-y-0.5">
                    {booking.clash_reasons.map((c, i) => (
                      <li
                        key={i}
                        className={`text-xs ${c.severity === 'ERROR' ? 'text-red-700 dark:text-red-400 hc:text-red-300' : 'text-amber-700 dark:text-amber-400 hc:text-amber-300'}`}
                      >
                        {c.severity === 'ERROR'
                ? <ExclamationCircleIcon className="inline w-4 h-4 mr-1 align-[-3px] text-red-600 dark:text-red-400 hc:text-red-400" aria-hidden="true" />
                : <ExclamationTriangleIcon className="inline w-4 h-4 mr-1 align-[-3px] text-amber-500 hc:text-amber-300" aria-hidden="true" />}{c.message}
                      </li>
                    ))}
                  </ul>
                </button>
              ))
            )}
          </div>
        </Dialog.Panel>
      </div>
    </Dialog>
  )
}
