import { useSyncExternalStore } from 'react'
import { Dialog } from '@headlessui/react'
import { useTranslation } from 'react-i18next'
import { answer, dismiss, getSnapshot, subscribe } from './feedbackStore'

// Zeigt Meldungen und Bestätigungsdialoge aus feedbackStore.ts an (einmal in App.tsx).
export function FeedbackHost() {
  const { t } = useTranslation()
  const { toasts, pending } = useSyncExternalStore(subscribe, getSnapshot)

  return (
    <>
      <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 w-[min(24rem,calc(100vw-2rem))]" aria-live="polite">
        {toasts.map(toast => (
          <div
            key={toast.id}
            role={toast.kind === 'error' ? 'alert' : 'status'}
            className={`flex items-start gap-3 rounded-lg border-l-4 bg-white dark:bg-gray-900 hc:bg-black hc:border-2 shadow-lg px-4 py-3 text-sm text-gray-900 dark:text-gray-100 hc:text-white ${
              toast.kind === 'error' ? 'border-dematic-red hc:border-red-400' : 'border-dematic-green hc:border-green-400'
            }`}
          >
            <span className="flex-1 whitespace-pre-line">{toast.message}</span>
            <button
              onClick={() => dismiss(toast.id)}
              aria-label={t('common.close')}
              className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hc:text-white leading-none text-lg"
            >
              ×
            </button>
          </div>
        ))}
      </div>

      <Dialog open={pending !== null} onClose={() => answer(false)} className="relative z-50">
        <div className="fixed inset-0 bg-black/40" aria-hidden="true" />
        <div className="fixed inset-0 flex items-center justify-center p-4">
          <Dialog.Panel className="bg-white dark:bg-gray-900 hc:bg-black hc:border-2 hc:border-white rounded-xl shadow-xl w-full max-w-md p-6 border-t-4 border-dematic-gold">
            <Dialog.Description className="text-sm text-gray-800 dark:text-gray-200 hc:text-white whitespace-pre-line">
              {pending?.message}
            </Dialog.Description>
            <div className="mt-6 flex justify-end gap-2">
              <button className="btn-secondary" onClick={() => answer(false)}>{t('common.cancel')}</button>
              <button className="btn-primary" onClick={() => answer(true)} autoFocus>{t('common.confirm')}</button>
            </div>
          </Dialog.Panel>
        </div>
      </Dialog>
    </>
  )
}
