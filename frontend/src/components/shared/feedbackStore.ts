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

export function subscribe(listener: () => void) {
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

export function dismiss(id: number) {
  update({ toasts: snapshot.toasts.filter(t => t.id !== id) })
}

export function askConfirm(message: string): Promise<boolean> {
  snapshot.pending?.resolve(false)
  return new Promise(resolve => update({ pending: { message, resolve } }))
}

export function answer(ok: boolean) {
  snapshot.pending?.resolve(ok)
  update({ pending: null })
}

export function getSnapshot() {
  return snapshot
}
