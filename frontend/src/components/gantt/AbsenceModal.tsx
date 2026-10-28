import { useState, useEffect } from 'react'
import { Dialog } from '@headlessui/react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { absenceApi } from '../../api/endpoints'
import type { Absence, AbsenceType } from '../../types'
import { askConfirm } from '../shared/feedbackStore'

const ABSENCE_TYPES: AbsenceType[] = ['VACATION', 'SICK', 'OTHER']

interface Props {
  isOpen: boolean
  onClose: () => void
  employeeId: number
  employeeName: string
  editAbsence?: Absence
  defaultAbsenceType?: AbsenceType
  defaultStartDate?: string
  defaultEndDate?: string
}

export default function AbsenceModal({
  isOpen, onClose, employeeId, employeeName, editAbsence,
  defaultAbsenceType, defaultStartDate, defaultEndDate,
}: Props) {
  const qc = useQueryClient()
  const { t } = useTranslation()

  const [editingId, setEditingId] = useState<number | null>(null)
  const [absenceType, setAbsenceType] = useState<AbsenceType>('VACATION')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [notes, setNotes] = useState('')
  const [formError, setFormError] = useState('')

  useEffect(() => {
    if (!isOpen) return
    if (editAbsence) {
      setEditingId(editAbsence.id)
      setAbsenceType(editAbsence.absence_type)
      setStartDate(editAbsence.start_date)
      setEndDate(editAbsence.end_date)
      setNotes(editAbsence.notes ?? '')
    } else {
      setEditingId(null)
      setAbsenceType(defaultAbsenceType ?? 'VACATION')
      setStartDate(defaultStartDate ?? '')
      setEndDate(defaultEndDate ?? '')
      setNotes('')
    }
    setFormError('')
  }, [isOpen, editAbsence, defaultAbsenceType, defaultStartDate, defaultEndDate])

  function resetForm() {
    setEditingId(null)
    setAbsenceType('VACATION')
    setStartDate('')
    setEndDate('')
    setNotes('')
    setFormError('')
  }

  const { data: absences = [] } = useQuery({
    queryKey: ['absences', employeeId],
    queryFn: () => absenceApi.list({ employee_id: employeeId }),
    enabled: isOpen && !!employeeId,
  })

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['absences', employeeId] })
    qc.invalidateQueries({ queryKey: ['gantt'] })
  }

  const createMutation = useMutation({
    mutationFn: () => absenceApi.create(employeeId, {
      absence_type: absenceType,
      start_date: startDate,
      end_date: endDate,
      notes: notes || undefined,
    }),
    onSuccess: () => {
      invalidate()
      resetForm()
    },
    onError: () => setFormError(t('gantt.savingError')),
  })

  const updateMutation = useMutation({
    mutationFn: (id: number) => absenceApi.update(id, {
      absence_type: absenceType,
      start_date: startDate,
      end_date: endDate,
      notes: notes || undefined,
    }),
    onSuccess: () => {
      invalidate()
      resetForm()
    },
    onError: () => setFormError(t('gantt.savingError')),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => absenceApi.delete(id),
    onSuccess: (_data, id) => {
      invalidate()
      if (editingId === id) resetForm()
    },
    onError: () => setFormError(t('gantt.savingError')),
  })

  function handleAdd(e: React.FormEvent) {
    e.preventDefault()
    if (!startDate || !endDate) { setFormError(t('gantt.startEndRequired')); return }
    if (endDate < startDate)    { setFormError(t('gantt.endBeforeStart')); return }
    setFormError('')
    if (editingId) {
      updateMutation.mutate(editingId)
    } else {
      createMutation.mutate()
    }
  }

  const sorted = [...absences].sort((a, b) => a.start_date.localeCompare(b.start_date))

  return (
    <Dialog open={isOpen} onClose={onClose} className="relative z-50">
      <div className="fixed inset-0 bg-black/40" aria-hidden="true" />

      <div className="fixed inset-0 flex items-center justify-center p-4">
        <Dialog.Panel className="bg-white dark:bg-gray-900 hc:bg-black hc:border-2 hc:border-white rounded-xl shadow-xl w-full max-w-lg">
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700 hc:border-white">
            <Dialog.Title className="text-lg font-semibold text-gray-900 dark:text-gray-100 hc:text-white">
              {t('gantt.absencesFor', { name: employeeName })}
            </Dialog.Title>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hc:text-gray-200 hc:hover:text-white text-xl leading-none">×</button>
          </div>

          <div className="p-6 space-y-5">
            {/* Existing absences */}
            <div>
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 hc:text-gray-200 uppercase tracking-wide mb-2">
                {t('gantt.existingAbsences')}
              </p>
              {sorted.length === 0 ? (
                <p className="text-sm text-gray-400 dark:text-gray-500 hc:text-gray-300 italic">{t('gantt.noAbsences')}</p>
              ) : (
                <ul className="space-y-1">
                  {sorted.map(a => (
                    <li
                      key={a.id}
                      className="flex items-center gap-3 text-sm rounded-lg border border-gray-100 dark:border-gray-700 hc:border-white
                        bg-gray-50 dark:bg-gray-800 hc:bg-black px-3 py-2 dark:text-gray-100 hc:text-white"
                    >
                      <span className="shrink-0">{t(`enums.absenceType.${a.absence_type}`)}</span>
                      <span className="text-gray-600 dark:text-gray-300 hc:text-gray-200 flex-1">
                        {a.start_date} – {a.end_date}
                        {a.notes && <span className="text-gray-400 dark:text-gray-500 hc:text-gray-300"> · {a.notes}</span>}
                      </span>
                      <button
                        onClick={async () => {
                          if (await askConfirm(t('gantt.deleteAbsenceConfirm'))) deleteMutation.mutate(a.id)
                        }}
                        className="text-gray-300 hover:text-red-500 dark:text-gray-600 dark:hover:text-red-400 hc:text-gray-400 hc:hover:text-red-400 transition-colors text-sm leading-none"
                        title={t('gantt.deleteAbsence')}
                      >
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Add / edit absence */}
            <form onSubmit={handleAdd} className="border-t border-gray-100 dark:border-gray-700 hc:border-white pt-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 hc:text-gray-200 uppercase tracking-wide">
                  {editingId ? t('gantt.editAbsence') : t('gantt.newAbsence')}
                </p>
                {editingId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hc:text-gray-300 hc:hover:text-white"
                  >
                    {t('gantt.cancelEditAbsence')}
                  </button>
                )}
              </div>

              <div>
                <label className="label">{t('gantt.absenceType')}</label>
                <div className="flex gap-3">
                  {ABSENCE_TYPES.map(at => (
                    <label key={at} className="flex items-center gap-1.5 cursor-pointer text-sm">
                      <input
                        type="radio"
                        name="absence_type"
                        value={at}
                        checked={absenceType === at}
                        onChange={() => setAbsenceType(at)}
                        className="accent-blue-600"
                      />
                      {t(`enums.absenceType.${at}`)}
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">{t('gantt.absenceFrom')}</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={e => setStartDate(e.target.value)}
                    className="input"
                  />
                </div>
                <div>
                  <label className="label">{t('gantt.absenceTo')}</label>
                  <input
                    type="date"
                    required
                    value={endDate}
                    min={startDate || undefined}
                    onChange={e => setEndDate(e.target.value)}
                    className="input"
                  />
                </div>
              </div>

              <div>
                <label className="label">{t('gantt.absenceNote')}</label>
                <input
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder={t('gantt.absenceNotePlaceholder')}
                  className="input"
                />
              </div>

              {formError && <p className="text-sm text-red-600 dark:text-red-400 hc:text-red-400">{formError}</p>}

              <div className="flex justify-end gap-3 pt-1">
                <button type="button" className="btn-secondary" onClick={onClose}>
                  {t('common.close')}
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={createMutation.isPending || updateMutation.isPending}
                >
                  {createMutation.isPending || updateMutation.isPending
                    ? t('gantt.submitting')
                    : editingId ? t('gantt.updateAbsence') : t('gantt.submitAbsence')}
                </button>
              </div>
            </form>
          </div>
        </Dialog.Panel>
      </div>
    </Dialog>
  )
}
