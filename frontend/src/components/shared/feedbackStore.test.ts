import { describe, expect, it } from 'vitest'
import { answer, askConfirm, getSnapshot, notify } from './feedbackStore'

describe('notify', () => {
  it('zeigt bei FastAPI-Validierungsfehlern die Meldungstexte statt [object Object]', () => {
    notify([{ msg: 'Feld fehlt' }, { msg: 'Datum ungültig' }])
    expect(getSnapshot().toasts.at(-1)?.message).toBe('Feld fehlt\nDatum ungültig')
  })
})

describe('askConfirm', () => {
  it('liefert die Antwort des Nutzers', async () => {
    const result = askConfirm('Löschen?')
    expect(getSnapshot().pending?.message).toBe('Löschen?')
    answer(true)
    await expect(result).resolves.toBe(true)
    expect(getSnapshot().pending).toBeNull()
  })

  it('bricht eine offene Frage ab, wenn eine neue gestellt wird', async () => {
    const first = askConfirm('Erste?')
    const second = askConfirm('Zweite?')
    await expect(first).resolves.toBe(false)
    answer(true)
    await expect(second).resolves.toBe(true)
  })
})
