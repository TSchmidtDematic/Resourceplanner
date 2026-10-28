import { useSyncExternalStore } from 'react'
import { Dialog } from '@headlessui/react'
import { useTranslation } from 'react-i18next'

// Ersatz für window.alert/confirm: Die Browser-Popups blockierten die Seite
// und passten nicht ins Design. notify()/askConfirm() lassen sich wie bisher
// von überall aufrufen (auch aus Mutation-Callbacks); angezeigt wird beides
// zentral über <FeedbackHost /> in App.tsx.

type Toast = { id: number; message: string; kind: 'error' | 'success' }
type PendingConfirm = { message: string; resolve: (ok: boolean) => void }

let snapshot: { toasts: Toast[]; pending: PendingConfirm | null } = { toasts: [], pending: null }
let nextId = 0
const listeners = new Set<() => void>()

function update(next: Partial<typeof snapshot>) {
  snapshot = { ...snapshot, ...next }
  listeners.forEach(l => l())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

// FastAPI liefert bei Validierungsfehlern (422) eine Liste statt eines Textes
function toText(message: unknown): string {
  if (typeof message === 'string') return message
  if (Array.isArray(message)) return message.map(m => m?.msg ?? String(m)).join('\n')
  return String(message)
}

export function notify(message: unknown, kind: Toast['kind'] = 'error') {
  const id = ++nextId
  update({ toasts: [...snapshot.toasts, { id, message: toText(message), kind }] })
  setTimeout(() => dismiss(id), kind === 'error' ? 8000 : 4000)
}

function dismiss(id: number) {
  update({ toasts: snapshot.toasts.filter(t => t.id !== id) })
}

export function askConfirm(message: string): Promise<boolean> {
  snapshot.pending?.resolve(false)
  return new Promise(resolve => update({ pending: { message, resolve } }))
}

function answer(ok: boolean) {
  snapshot.pending?.resolve(ok)
  update({ pending: null })
}

export function FeedbackHost() {
  const { t } = useTranslation()
  const { toasts, pending } = useSyncExternalStore(subscribe, () => snapshot)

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
