import { Dialog } from '@headlessui/react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { format, parseISO } from 'date-fns'
import type { ProjectList } from '../../types'

interface Props {
  isOpen: boolean
  onClose: () => void
  projects: ProjectList[]
}

export default function AssignmentWarningModal({ isOpen, onClose, projects }: Props) {
  const { t } = useTranslation()

  return (
    <Dialog open={isOpen} onClose={onClose} className="relative z-50">
      <div className="fixed inset-0 bg-black/40" aria-hidden="true" />

      <div className="fixed inset-0 flex items-center justify-center p-4">
        <Dialog.Panel className="bg-white dark:bg-gray-900 hc:bg-black hc:border-2 hc:border-white rounded-xl shadow-xl w-full max-w-lg max-h-[80vh] flex flex-col">
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700 hc:border-white shrink-0">
            <Dialog.Title className="text-lg font-semibold text-gray-900 dark:text-gray-100 hc:text-white">
              {t('projects.assignmentWarningModalTitle')} ({projects.length})
            </Dialog.Title>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hc:text-gray-200 hc:hover:text-white text-xl leading-none">×</button>
          </div>

          <div className="overflow-y-auto p-4 space-y-2">
            {projects.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('projects.assignmentWarningModalEmpty')}</p>
            ) : (
              projects.map(p => (
                <Link
                  key={p.id}
                  to={`/projects/${p.id}`}
                  onClick={onClose}
                  className="block rounded-lg border border-amber-200 dark:border-amber-800 hc:border-2 hc:border-amber-400 bg-amber-50 dark:bg-amber-950/30 hc:bg-black px-3 py-2 hover:bg-amber-100 dark:hover:bg-amber-900/40 hc:hover:bg-gray-900 transition-colors"
                >
                  <div className="flex justify-between items-baseline gap-2">
                    <span className="font-medium text-sm text-gray-900 dark:text-gray-100 hc:text-white">
                      {p.project_number} — {p.name}
                    </span>
                    <span className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 shrink-0">
                      {p.end_date ? format(parseISO(p.end_date), 'dd.MM.yyyy') : '–'}
                    </span>
                  </div>
                  {p.client_name && (
                    <p className="text-xs text-gray-600 dark:text-gray-400 hc:text-gray-200 truncate">{p.client_name}</p>
                  )}
                </Link>
              ))
            )}
          </div>
        </Dialog.Panel>
      </div>
    </Dialog>
  )
}
