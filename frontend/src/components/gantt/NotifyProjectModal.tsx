import { Dialog } from '@headlessui/react'
import { useTranslation } from 'react-i18next'
import { openMailDraft } from '../../utils/mailto'
import { buildBilingualProjectEmail, type ProjectEmailBookingRow } from '../../utils/notificationText'
import { EnvelopeIcon } from '@heroicons/react/24/outline'

export interface EmployeeBookingGroup {
  employeeId: number
  employeeName: string
  email?: string
  countryCode?: string
  bookings: ProjectEmailBookingRow[]
}

interface ProjectInfo {
  project_number: string
  name: string
  start_date?: string | null
  end_date?: string | null
  country?: string | null
}

interface Props {
  isOpen: boolean
  onClose: () => void
  project: ProjectInfo
  groups: EmployeeBookingGroup[]
}

export default function NotifyProjectModal({ isOpen, onClose, project, groups }: Props) {
  const { t } = useTranslation()

  function handleOpen(group: EmployeeBookingGroup) {
    if (!group.email) return
    const data = {
      employeeName: group.employeeName,
      projectNumber: project.project_number,
      projectName: project.name,
      projectStart: project.start_date ?? undefined,
      projectEnd: project.end_date ?? undefined,
      country: project.country ?? undefined,
      bookings: group.bookings,
    }
    const { subject, body } = buildBilingualProjectEmail(data, group.countryCode)
    openMailDraft(group.email, subject, body)
  }

  return (
    <Dialog open={isOpen} onClose={onClose} className="relative z-50">
      <div className="fixed inset-0 bg-black/40" aria-hidden="true" />

      <div className="fixed inset-0 flex items-center justify-center p-4">
        <Dialog.Panel className="bg-white dark:bg-gray-900 hc:bg-black hc:border-2 hc:border-white rounded-xl shadow-xl w-full max-w-lg max-h-[80vh] flex flex-col">
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700 hc:border-white shrink-0">
            <Dialog.Title className="text-lg font-semibold text-gray-900 dark:text-gray-100 hc:text-white">
              {t('projects.notifyModalTitle')} ({groups.length})
            </Dialog.Title>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hc:text-gray-200 hc:hover:text-white text-xl leading-none">×</button>
          </div>

          <p className="px-6 pt-4 text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 shrink-0">
            {t('projects.notifyModalHint')}
          </p>

          <div className="overflow-y-auto p-4 space-y-2">
            {groups.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('projects.notifyModalEmpty')}</p>
            ) : (
              groups.map(group => (
                <div
                  key={group.employeeId}
                  className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 dark:border-gray-700 hc:border-white px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-sm text-gray-900 dark:text-gray-100 hc:text-white truncate">{group.employeeName}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300">
                      {group.email
                        ? t('projects.notifyModalBookingCount', { count: group.bookings.length })
                        : t('projects.notifyModalNoEmail')}
                    </p>
                  </div>
                  <button
                    className="btn-secondary text-xs py-1 shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={!group.email}
                    onClick={() => handleOpen(group)}
                  >
                    <EnvelopeIcon className="inline w-4 h-4 mr-1 align-[-3px]" aria-hidden="true" />{t('projects.notifyModalOpen')}
                  </button>
                </div>
              ))
            )}
          </div>
        </Dialog.Panel>
      </div>
    </Dialog>
  )
}
