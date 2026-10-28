import { useState, useEffect } from 'react'
import { addDays, parseISO, format } from 'date-fns'
import { Dialog } from '@headlessui/react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { projectApi, bookingApi, employeeApi, absenceApi } from '../../api/endpoints'
import { reducedDayOffToJsDay } from '../../utils/weekdays'
import { openMailDraft } from '../../utils/mailto'
import { buildBilingualBookingEmail, type BookingEmailData } from '../../utils/notificationText'
import { useAuth } from '../../contexts/AuthContext'
import { localizedName } from '../../utils/localizedName'
import BookingHistoryList from './BookingHistoryList'
import type { Booking, BookingType, WorkLocation, PSPElement, ValidateResponse, AbsenceType } from '../../types'
import { askConfirm } from '../shared/Feedback'

type EntryKind = BookingType | 'ABSENCE'
const ABSENCE_TYPES: AbsenceType[] = ['VACATION', 'SICK', 'OTHER']
const WORK_LOCATIONS: WorkLocation[] = ['OFFICE', 'SITE']

interface WorkDayOptions {
  reducedDayOffJsDay: number | null
  includeSaturday: boolean
  includeSunday: boolean
}

function isWorkingDay(d: Date, opts: WorkDayOptions): boolean {
  const dow = d.getDay()
  if (dow === 6) return opts.includeSaturday
  if (dow === 0) return opts.includeSunday
  if (opts.reducedDayOffJsDay !== null && dow === opts.reducedDayOffJsDay) return false
  return true
}

function computeWorkingDays(start: string, end: string, opts: WorkDayOptions): number {
  if (!start || !end) return 0
  let count = 0
  let current = parseISO(start)
  const endDt = parseISO(end)
  while (current <= endDt) {
    if (isWorkingDay(current, opts)) count++
    current = addDays(current, 1)
  }
  return Math.max(count, 1)
}

function addWorkingDays(start: string, workingDays: number, opts: WorkDayOptions): string {
  let count = 0
  let current = parseISO(start)
  let result = current
  while (count < workingDays) {
    if (isWorkingDay(current, opts)) {
      count++
      result = current
    }
    if (count < workingDays) current = addDays(current, 1)
  }
  return format(result, 'yyyy-MM-dd')
}

function subtractWorkingDays(end: string, workingDays: number, opts: WorkDayOptions): string {
  let count = 0
  let current = parseISO(end)
  let result = current
  while (count < workingDays) {
    if (isWorkingDay(current, opts)) {
      count++
      result = current
    }
    if (count < workingDays) current = addDays(current, -1)
  }
  return format(result, 'yyyy-MM-dd')
}

interface Props {
  isOpen: boolean
  onClose: () => void
  defaultEmployeeId?: number
  defaultProjectId?: number
  defaultStartDate?: string
  defaultEndDate?: string
  defaultHours?: number
  editBooking?: Booking
}

export default function BookingModal({
  isOpen, onClose, defaultEmployeeId, defaultProjectId, defaultStartDate, defaultEndDate, defaultHours, editBooking,
}: Props) {
  const qc = useQueryClient()
  const { t, i18n } = useTranslation()
  const { user } = useAuth()
  const isEdit = !!editBooking
  // Mitarbeiter mit reduzierten Rechten dürfen nur Abwesenheiten für sich selbst anlegen
  // (Projektbuchungen bleiben Planern/Admins vorbehalten, serverseitig ohnehin durchgesetzt).
  const isResource = user?.role === 'RESOURCE'

  const { data: employees = [] } = useQuery({
    queryKey: ['employees'],
    queryFn: () => employeeApi.list({ active_only: true }),
    enabled: isOpen,
  })

  const [projectId, setProjectId] = useState<number | ''>(editBooking?.project_id ?? defaultProjectId ?? '')
  const [pspId, setPspId] = useState<number | ''>(editBooking?.psp_element_id ?? '')
  const [employeeId, setEmployeeId] = useState<number | ''>(
    isResource ? user!.id : (editBooking?.employee_id ?? defaultEmployeeId ?? '')
  )
  const [entryKind, setEntryKind] = useState<EntryKind>(
    isResource ? 'ABSENCE' : (editBooking?.booking_type ?? 'HARD')
  )
  const [absenceType, setAbsenceType] = useState<AbsenceType>('VACATION')
  const [placeholderName, setPlaceholderName] = useState(editBooking?.placeholder_name ?? '')
  const [startDate, setStartDate] = useState(editBooking?.start_date ?? defaultStartDate ?? '')
  const [endDate, setEndDate] = useState(editBooking?.end_date ?? defaultEndDate ?? '')
  const [travelOut, setTravelOut] = useState(editBooking?.travel_out ?? false)
  const [travelBack, setTravelBack] = useState(editBooking?.travel_back ?? false)
  const [workLocation, setWorkLocation] = useState<WorkLocation>(editBooking?.work_location ?? 'OFFICE')
  const [overtimePlanned, setOvertimePlanned] = useState(editBooking?.overtime_planned ?? false)
  const [includeSaturday, setIncludeSaturday] = useState(false)
  const [includeSunday, setIncludeSunday] = useState(false)
  const [hoursPerDay, setHoursPerDay] = useState(() => {
    const initialEmployee = employees.find(e => e.id === (editBooking?.employee_id ?? defaultEmployeeId))
    return editBooking?.hours_per_day ?? initialEmployee?.hours_per_day ?? defaultHours ?? 10
  })
  const [totalHours, setTotalHours] = useState(() => {
    const initialEmployee = employees.find(e => e.id === (editBooking?.employee_id ?? defaultEmployeeId))
    const h = editBooking?.hours_per_day ?? initialEmployee?.hours_per_day ?? defaultHours ?? 10
    const wd = computeWorkingDays(
      editBooking?.start_date ?? defaultStartDate ?? '',
      editBooking?.end_date ?? defaultEndDate ?? '',
      {
        reducedDayOffJsDay: initialEmployee?.reduced_day_off != null ? reducedDayOffToJsDay(initialEmployee.reduced_day_off) : null,
        includeSaturday: false,
        includeSunday: false,
      },
    )
    return Math.round(h * wd)
  })
  const [notes, setNotes] = useState(editBooking?.notes ?? '')

  const selectedEmployee = employees.find(e => e.id === employeeId)
  const workDayOptions: WorkDayOptions = {
    reducedDayOffJsDay: selectedEmployee?.reduced_day_off != null ? reducedDayOffToJsDay(selectedEmployee.reduced_day_off) : null,
    includeSaturday,
    includeSunday,
  }

  useEffect(() => {
    if (!isOpen) return
    const empId = isResource ? user!.id : (editBooking?.employee_id ?? defaultEmployeeId ?? '')
    const emp = employees.find(e => e.id === empId)
    setProjectId(editBooking?.project_id ?? defaultProjectId ?? '')
    setPspId(editBooking?.psp_element_id ?? '')
    setEmployeeId(empId)
    setEntryKind(isResource ? 'ABSENCE' : (editBooking?.booking_type ?? 'HARD'))
    setAbsenceType('VACATION')
    setPlaceholderName(editBooking?.placeholder_name ?? '')
    setStartDate(editBooking?.start_date ?? defaultStartDate ?? '')
    setEndDate(editBooking?.end_date ?? defaultEndDate ?? '')
    setTravelOut(editBooking?.travel_out ?? false)
    setTravelBack(editBooking?.travel_back ?? false)
    setWorkLocation(editBooking?.work_location ?? 'OFFICE')
    setOvertimePlanned(editBooking?.overtime_planned ?? false)
    setIncludeSaturday(false)
    setIncludeSunday(false)
    const h = editBooking?.hours_per_day ?? emp?.hours_per_day ?? defaultHours ?? 10
    setHoursPerDay(h)
    const s = editBooking?.start_date ?? defaultStartDate ?? ''
    const e_ = editBooking?.end_date ?? defaultEndDate ?? ''
    setTotalHours(Math.round(h * computeWorkingDays(s, e_, {
      reducedDayOffJsDay: emp?.reduced_day_off != null ? reducedDayOffToJsDay(emp.reduced_day_off) : null,
      includeSaturday: false,
      includeSunday: false,
    })))
    setNotes(editBooking?.notes ?? '')
  }, [isOpen, editBooking, defaultEmployeeId, defaultProjectId, defaultStartDate, defaultEndDate, defaultHours, employees, isResource, user])

  const { data: projects = [] } = useQuery({
    queryKey: ['projects', ''],
    queryFn: () => projectApi.list(),
    enabled: isOpen,
  })

  const { data: pspElements = [] } = useQuery({
    queryKey: ['psp', projectId],
    queryFn: () => projectApi.getPSP(projectId as number),
    enabled: isOpen && !!projectId,
  })

  const canValidate = entryKind === 'HARD' && !!employeeId && !!projectId && !!startDate && !!endDate
  const { data: validationResult } = useQuery<ValidateResponse>({
    queryKey: ['booking-validate', employeeId, projectId, startDate, endDate, hoursPerDay, workLocation, overtimePlanned, editBooking?.id],
    queryFn: () => bookingApi.validateClashes({
      employee_id: employeeId as number,
      project_id: projectId as number,
      start_date: startDate,
      end_date: endDate,
      hours_per_day: hoursPerDay,
      work_location: workLocation,
      overtime_planned: overtimePlanned,
      booking_id: editBooking?.id,
    }),
    enabled: canValidate,
    staleTime: 10_000,
  })

  const [historyOpen, setHistoryOpen] = useState(false)
  const { data: historyEntries = [], isLoading: historyLoading } = useQuery({
    queryKey: ['booking-history', editBooking?.id],
    queryFn: () => bookingApi.history(editBooking!.id),
    enabled: isOpen && isEdit && historyOpen,
  })

  const [notifyMsg, setNotifyMsg] = useState<{ text: string; ok: boolean } | null>(null)

  // Öffnet einen E-Mail-Entwurf im Standard-Mailprogramm des Nutzers statt serverseitig
  // per SMTP zu versenden — der Nutzer entscheidet selbst, ob er den Text anpasst und
  // wann er sendet. Liefert true, wenn ein Entwurf geöffnet wurde.
  function buildAndOpenBookingEmail(): boolean {
    if (!selectedEmployee) return false
    if (!selectedEmployee.email) {
      setNotifyMsg({ text: t('bookingModal.notifyNoEmail'), ok: false })
      return false
    }
    const project = projects.find(p => p.id === projectId)
    const psp = pspElements.find(p => p.id === pspId)
    const data: BookingEmailData = {
      employeeName: `${selectedEmployee.first_name} ${selectedEmployee.last_name}`,
      projectNumber: project?.project_number ?? '',
      projectName: project?.name ?? '',
      bookingType: entryKind === 'SOFT' ? 'SOFT' : 'HARD',
      startDate,
      endDate,
      hoursPerDay,
      pspCode: psp?.code,
      notes: notes || undefined,
      travelOut,
      travelBack,
    }
    const { subject, body } = buildBilingualBookingEmail(data, selectedEmployee.location?.country_code)
    openMailDraft(selectedEmployee.email, subject, body)
    setNotifyMsg({ text: t('bookingModal.notifyDraftOpened'), ok: true })
    return true
  }

  const createMutation = useMutation({
    mutationFn: bookingApi.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gantt'] })
      qc.invalidateQueries({ queryKey: ['bookings'] })
      onClose()
    },
  })

  const createAndNotifyMutation = useMutation({
    mutationFn: bookingApi.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gantt'] })
      qc.invalidateQueries({ queryKey: ['bookings'] })
      const opened = buildAndOpenBookingEmail()
      if (opened) onClose()
      else setTimeout(onClose, 3000)
    },
  })

  const createAbsenceMutation = useMutation({
    mutationFn: () => absenceApi.create(employeeId as number, {
      absence_type: absenceType,
      start_date: startDate,
      end_date: endDate,
      notes: notes || undefined,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gantt'] })
      qc.invalidateQueries({ queryKey: ['absences', employeeId] })
      onClose()
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: any }) => bookingApi.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gantt'] })
      qc.invalidateQueries({ queryKey: ['bookings'] })
      onClose()
    },
  })

  const deleteMutation = useMutation({
    mutationFn: bookingApi.delete,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gantt'] })
      qc.invalidateQueries({ queryKey: ['bookings'] })
      onClose()
    },
  })

  function handleNotify() {
    setNotifyMsg(null)
    buildAndOpenBookingEmail()
  }

  const buildPayload = () => ({
    project_id: projectId as number,
    psp_element_id: pspId || undefined,
    employee_id: entryKind === 'HARD' ? (employeeId || undefined) : undefined,
    booking_type: entryKind as BookingType,
    placeholder_name: entryKind === 'SOFT' ? (placeholderName || undefined) : undefined,
    start_date: startDate,
    end_date: endDate,
    travel_out: travelOut,
    travel_back: travelBack,
    work_location: workLocation,
    overtime_planned: overtimePlanned,
    hours_per_day: hoursPerDay,
    notes: notes || undefined,
  })

  const handleComputeEndDate = () => {
    if (!startDate || hoursPerDay <= 0 || totalHours <= 0) return
    const daysNeeded = Math.max(1, Math.ceil(totalHours / hoursPerDay))
    setEndDate(addWorkingDays(startDate, daysNeeded, workDayOptions))
    setTotalHours(Math.round(hoursPerDay * daysNeeded))
  }

  const handleComputeStartDate = () => {
    if (!endDate || hoursPerDay <= 0 || totalHours <= 0) return
    const daysNeeded = Math.max(1, Math.ceil(totalHours / hoursPerDay))
    setStartDate(subtractWorkingDays(endDate, daysNeeded, workDayOptions))
    setTotalHours(Math.round(hoursPerDay * daysNeeded))
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (entryKind === 'ABSENCE') {
      if (!employeeId || !startDate || !endDate) return
      createAbsenceMutation.mutate()
      return
    }
    if (!projectId || !startDate || !endDate) return
    const payload = buildPayload()
    if (isEdit && editBooking) {
      updateMutation.mutate({ id: editBooking.id, data: payload })
    } else {
      createMutation.mutate(payload as any)
    }
  }

  const handleSaveAndNotify = () => {
    if (!projectId || !startDate || !endDate) return
    createAndNotifyMutation.mutate(buildPayload() as any)
  }

  const canNotify = entryKind === 'HARD' && !!employeeId
  const isPending = createMutation.isPending || updateMutation.isPending || createAndNotifyMutation.isPending || createAbsenceMutation.isPending
  const isError = createMutation.isError || updateMutation.isError || createAndNotifyMutation.isError || createAbsenceMutation.isError || deleteMutation.isError

  return (
    <Dialog open={isOpen} onClose={onClose} className="relative z-50">
      <div className="fixed inset-0 bg-black/40" aria-hidden="true" />

      <div className="fixed inset-0 flex items-center justify-center p-4">
        <Dialog.Panel className="bg-white dark:bg-gray-900 hc:bg-black hc:border-2 hc:border-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700 hc:border-white">
            <Dialog.Title className="text-lg font-semibold text-gray-900 dark:text-gray-100 hc:text-white">
              {isEdit
                ? t('bookingModal.titleEdit')
                : entryKind === 'ABSENCE'
                  ? t('bookingModal.titleNewAbsence')
                  : t('bookingModal.titleNew')}
            </Dialog.Title>
            <button
              onClick={onClose}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hc:text-gray-200 hc:hover:text-white text-xl leading-none"
            >×</button>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col overflow-hidden min-h-0">
            <div className="overflow-y-auto p-6 space-y-5">
            {/* Entry kind — Mitarbeiter mit reduzierten Rechten können nur Abwesenheiten anlegen */}
            {!isResource && (
              <div>
                <label className="label">{t('bookingModal.entryKind')}</label>
                <select
                  value={entryKind}
                  onChange={e => setEntryKind(e.target.value as EntryKind)}
                  className="input"
                >
                  <option value="HARD">{t('bookingModal.hardBooking')}</option>
                  <option value="SOFT">{t('bookingModal.softBooking')}</option>
                  {!isEdit && <option value="ABSENCE">{t('bookingModal.absenceEntry')}</option>}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              {entryKind !== 'ABSENCE' && (
                <>
                  {/* Project */}
                  <div className="col-span-2 sm:col-span-1">
                    <label className="label">{t('bookingModal.project')}</label>
                    <select
                      required
                      value={projectId}
                      onChange={e => { setProjectId(Number(e.target.value) || ''); setPspId('') }}
                      className="input"
                    >
                      <option value="">{t('bookingModal.selectProject')}</option>
                      {projects.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.project_number} — {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* PSP */}
                  <div className="col-span-2 sm:col-span-1">
                    <label className="label">{t('bookingModal.pspElement')}</label>
                    <select
                      value={pspId}
                      onChange={e => setPspId(Number(e.target.value) || '')}
                      className="input"
                      disabled={!projectId}
                    >
                      <option value="">{t('bookingModal.selectPSP')}</option>
                      {pspElements.map((p: PSPElement) => (
                        <option key={p.id} value={p.id}>{p.code} {p.description ? `(${p.description})` : ''}</option>
                      ))}
                    </select>
                  </div>

                  {/* Clash warnings */}
                  {validationResult && validationResult.clashes.length > 0 && (
                    <div className="col-span-2 rounded-lg border border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-950/40 hc:bg-black hc:border-2 p-3 space-y-1">
                      <p className="text-xs font-semibold text-orange-800 dark:text-orange-300 hc:text-orange-300">{t('bookingModal.clashWarnings')}</p>
                      {validationResult.clashes.map((c, i) => (
                        <div
                          key={i}
                          className={`text-xs ${c.severity === 'ERROR' ? 'text-red-700 dark:text-red-400 hc:text-red-400' : 'text-orange-700 dark:text-orange-400 hc:text-orange-300'}`}
                        >
                          {c.severity === 'ERROR' ? '🔴' : '⚠️'} {c.message}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {/* Employee / Placeholder */}
              {entryKind === 'SOFT' ? (
                <div className="col-span-2 sm:col-span-1">
                  <label className="label">{t('bookingModal.placeholderName')}</label>
                  <input
                    value={placeholderName}
                    onChange={e => setPlaceholderName(e.target.value)}
                    placeholder={t('bookingModal.placeholderNameHint')}
                    className="input"
                  />
                </div>
              ) : isResource ? (
                <div className="col-span-2 sm:col-span-1">
                  <label className="label">{t('bookingModal.employee')}</label>
                  <p className="input bg-gray-50 dark:bg-gray-800 hc:bg-black text-gray-700 dark:text-gray-300 hc:text-white">
                    {user!.first_name} {user!.last_name}
                  </p>
                </div>
              ) : (
                <div className="col-span-2 sm:col-span-1">
                  <label className="label">{t('bookingModal.employee')}</label>
                  <select
                    required={entryKind === 'ABSENCE'}
                    value={employeeId}
                    onChange={e => {
                      const id = Number(e.target.value) || ''
                      setEmployeeId(id)
                      if (!isEdit && entryKind === 'HARD') {
                        const emp = employees.find(x => x.id === id)
                        if (emp) {
                          const opts: WorkDayOptions = {
                            reducedDayOffJsDay: emp.reduced_day_off != null ? reducedDayOffToJsDay(emp.reduced_day_off) : null,
                            includeSaturday,
                            includeSunday,
                          }
                          setHoursPerDay(emp.hours_per_day)
                          const wd = computeWorkingDays(startDate, endDate, opts)
                          if (wd > 0) setTotalHours(Math.round(emp.hours_per_day * wd))
                        }
                      }
                    }}
                    className="input"
                  >
                    <option value="">{t('bookingModal.selectEmployee')}</option>
                    {employees.map(emp => (
                      <option key={emp.id} value={emp.id}>
                        {emp.last_name}, {emp.first_name}
                        {emp.department ? ` (${localizedName(emp.department, i18n.language)})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Absence type */}
              {entryKind === 'ABSENCE' && (
                <div className="col-span-2">
                  <label className="label">{t('gantt.absenceType')}</label>
                  <div className="flex gap-4">
                    {ABSENCE_TYPES.map(at => (
                      <label key={at} className="flex items-center gap-2 cursor-pointer text-sm">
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
              )}

              {/* Work location — steuert Produktivität und Überstundenquote */}
              {entryKind !== 'ABSENCE' && (
                <div className="col-span-2 sm:col-span-1">
                  <label className="label">{t('bookingModal.workLocation')}</label>
                  <select
                    value={workLocation}
                    onChange={e => setWorkLocation(e.target.value as WorkLocation)}
                    className="input"
                  >
                    {WORK_LOCATIONS.map(wl => (
                      <option key={wl} value={wl}>{t(`enums.workLocation.${wl}`)}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Hours per day */}
              {entryKind !== 'ABSENCE' && (
                <div className="col-span-2 sm:col-span-1">
                  <label className="label">{t('bookingModal.hoursPerDay')}</label>
                  <input
                    type="number"
                    value={hoursPerDay}
                    onChange={e => {
                      const h = Number(e.target.value)
                      setHoursPerDay(h)
                      const wd = computeWorkingDays(startDate, endDate, workDayOptions)
                      if (wd > 0) setTotalHours(Math.round(h * wd))
                    }}
                    step={0.1}
                    min={1}
                    max={24}
                    className="input"
                  />
                  <label className="flex items-center gap-2 text-sm mt-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={overtimePlanned}
                      onChange={e => setOvertimePlanned(e.target.checked)}
                      className="accent-blue-600"
                    />
                    {t('bookingModal.overtimePlanned')}
                  </label>
                </div>
              )}
            </div>

            {/* Total hours row */}
            {entryKind !== 'ABSENCE' && (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="label">{t('bookingModal.totalHours')}</label>
                  <input
                    type="number"
                    value={totalHours}
                    onChange={e => {
                      const total = Number(e.target.value)
                      setTotalHours(total)
                      const wd = computeWorkingDays(startDate, endDate, workDayOptions)
                      if (wd > 0) setHoursPerDay(Math.round((total / wd) * 10) / 10)
                    }}
                    step={1}
                    min={1}
                    className="input"
                  />
                </div>
                {startDate && endDate && (
                  <div className="flex items-end pb-2">
                    <span className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">
                      {t('bookingModal.workingDays', { count: computeWorkingDays(startDate, endDate, workDayOptions) })}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Date range */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="label">{t('bookingModal.start')}</label>
                <div className="relative">
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={e => {
                      const s = e.target.value
                      setStartDate(s)
                      const wd = computeWorkingDays(s, endDate, workDayOptions)
                      if (wd > 0) setTotalHours(Math.round(hoursPerDay * wd))
                    }}
                    className="input pr-7"
                  />
                  {startDate && (
                    <button
                      type="button"
                      onClick={() => setStartDate('')}
                      title={t('common.clear')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hc:text-gray-200 hc:hover:text-white text-sm leading-none"
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>
              <div>
                <label className="label">{t('bookingModal.end')}</label>
                <div className="relative">
                  <input
                    type="date"
                    required
                    value={endDate}
                    min={startDate}
                    onChange={e => {
                      const end = e.target.value
                      setEndDate(end)
                      const wd = computeWorkingDays(startDate, end, workDayOptions)
                      if (wd > 0) setTotalHours(Math.round(hoursPerDay * wd))
                    }}
                    className="input pr-7"
                  />
                  {endDate && (
                    <button
                      type="button"
                      onClick={() => setEndDate('')}
                      title={t('common.clear')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hc:text-gray-200 hc:hover:text-white text-sm leading-none"
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>
            </div>

            {entryKind !== 'ABSENCE' && (
              <div className="-mt-2 flex gap-4">
                <button
                  type="button"
                  onClick={handleComputeEndDate}
                  disabled={!startDate || hoursPerDay <= 0 || totalHours <= 0}
                  className="text-xs text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 hc:text-blue-300 hc:hover:text-blue-200 disabled:text-gray-300 dark:disabled:text-gray-600 hc:disabled:text-gray-500 disabled:cursor-not-allowed font-medium"
                  title={t('bookingModal.computeEndDateHint')}
                >
                  🧮 {t('bookingModal.computeEndDate')}
                </button>
                <button
                  type="button"
                  onClick={handleComputeStartDate}
                  disabled={!endDate || hoursPerDay <= 0 || totalHours <= 0}
                  className="text-xs text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 hc:text-blue-300 hc:hover:text-blue-200 disabled:text-gray-300 dark:disabled:text-gray-600 hc:disabled:text-gray-500 disabled:cursor-not-allowed font-medium"
                  title={t('bookingModal.computeStartDateHint')}
                >
                  🧮 {t('bookingModal.computeStartDate')}
                </button>
              </div>
            )}

            {/* Weekend as working days */}
            {entryKind !== 'ABSENCE' && (
              <div>
                <label className="label">{t('bookingModal.weekendWork')}</label>
                <div className="flex gap-6">
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeSaturday}
                      onChange={e => {
                        const checked = e.target.checked
                        setIncludeSaturday(checked)
                        const opts = { ...workDayOptions, includeSaturday: checked }
                        const wd = computeWorkingDays(startDate, endDate, opts)
                        if (wd > 0) setTotalHours(Math.round(hoursPerDay * wd))
                      }}
                      className="accent-blue-600"
                    />
                    {t('bookingModal.includeSaturday')}
                  </label>
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeSunday}
                      onChange={e => {
                        const checked = e.target.checked
                        setIncludeSunday(checked)
                        const opts = { ...workDayOptions, includeSunday: checked }
                        const wd = computeWorkingDays(startDate, endDate, opts)
                        if (wd > 0) setTotalHours(Math.round(hoursPerDay * wd))
                      }}
                      className="accent-blue-600"
                    />
                    {t('bookingModal.includeSunday')}
                  </label>
                </div>
              </div>
            )}

            {/* Travel days */}
            {entryKind !== 'ABSENCE' && (
              <div>
                <label className="label">{t('bookingModal.travelTimes')}</label>
                <div className="flex gap-6">
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={travelOut}
                      onChange={e => setTravelOut(e.target.checked)}
                      className="accent-blue-600"
                    />
                    {t('bookingModal.departure')}
                  </label>
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={travelBack}
                      onChange={e => setTravelBack(e.target.checked)}
                      className="accent-blue-600"
                    />
                    {t('bookingModal.arrival')}
                  </label>
                </div>
              </div>
            )}

            {/* Notes */}
            <div>
              <label className="label">{t('bookingModal.notes')}</label>
              <textarea
                value={notes}
                onChange={e => setNotes(e.target.value)}
                rows={2}
                className="input resize-none"
              />
            </div>

            {isEdit && (
              <div className="border-t border-gray-100 dark:border-gray-800 hc:border-gray-700 pt-3">
                <button
                  type="button"
                  onClick={() => setHistoryOpen(o => !o)}
                  className="text-xs font-medium text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 hc:text-gray-200 hc:hover:text-white flex items-center gap-1"
                >
                  <span className={`inline-block transition-transform ${historyOpen ? 'rotate-90' : ''}`}>▸</span>
                  {t('bookingHistory.title')}
                </button>
                {historyOpen && (
                  <div className="mt-2">
                    <BookingHistoryList entries={historyEntries} loading={historyLoading} />
                  </div>
                )}
              </div>
            )}

            </div>

            <div className="shrink-0 border-t border-gray-200 dark:border-gray-700 hc:border-white px-6 py-4 space-y-3">
              {isError && (
                <p className="text-sm text-red-600 dark:text-red-400 hc:text-red-400">{t('bookingModal.saveError')}</p>
              )}

              {notifyMsg && (
                <p className={`text-sm ${notifyMsg.ok ? 'text-green-600 dark:text-green-400 hc:text-green-400' : 'text-amber-600 dark:text-amber-400 hc:text-amber-300'}`}>
                  {notifyMsg.ok ? '✓' : '⚠'} {notifyMsg.text}
                </p>
              )}

              <div className="flex justify-between gap-2 flex-wrap">
                <div className="flex gap-2">
                  {isEdit && (
                    <button
                      type="button"
                      className="btn-danger"
                      onClick={async () => {
                        if (await askConfirm(t('bookingModal.deleteConfirm')))
                          deleteMutation.mutate(editBooking!.id)
                      }}
                      disabled={deleteMutation.isPending}
                    >
                      {t('bookingModal.deleteBooking')}
                    </button>
                  )}
                  {isEdit && canNotify && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleNotify}
                      title={t('bookingModal.notifySend')}
                    >
                      📧 {t('bookingModal.notifySend')}
                    </button>
                  )}
                </div>

                <div className="flex gap-2 ml-auto">
                  <button type="button" className="btn-secondary" onClick={onClose}>
                    {t('common.cancel')}
                  </button>
                  <button type="submit" className="btn-primary" disabled={isPending}>
                    {isPending
                      ? t('bookingModal.saving')
                      : isEdit
                        ? t('bookingModal.save')
                        : entryKind === 'ABSENCE'
                          ? t('bookingModal.createAbsence')
                          : t('bookingModal.create')}
                  </button>
                  {!isEdit && canNotify && (
                    <button
                      type="button"
                      className="btn-primary bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-600 hc:bg-emerald-300 hc:text-black hc:hover:bg-emerald-200"
                      onClick={handleSaveAndNotify}
                      disabled={isPending || !projectId || !startDate || !endDate}
                    >
                      {createAndNotifyMutation.isPending ? t('bookingModal.saving') : t('bookingModal.notifyAndSave')}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </form>
        </Dialog.Panel>
      </div>
    </Dialog>
  )
}
