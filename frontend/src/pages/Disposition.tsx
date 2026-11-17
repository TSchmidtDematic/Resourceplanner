import { useState, useMemo, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react'
import { format, addMonths, startOfMonth, endOfMonth, addWeeks, startOfWeek, endOfWeek, addDays, parseISO, differenceInDays } from 'date-fns'
import { ganttApi, masterApi, projectApi, holidayApi, bookingApi, absenceApi } from '../api/endpoints'
import GanttChart, { type ZoomLevel, type GanttSelection } from '../components/gantt/GanttChart'
import BookingModal from '../components/gantt/BookingModal'
import AbsenceModal from '../components/gantt/AbsenceModal'
import ConflictsModal from '../components/gantt/ConflictsModal'
import AvailabilitySearchModal from '../components/gantt/AvailabilitySearchModal'
import BookingViewModal from '../components/gantt/BookingViewModal'
import { useAuth } from '../contexts/AuthContext'
import { localizedName } from '../utils/localizedName'
import type { GanttBooking, Absence } from '../types'
import { askConfirm, notify } from '../components/shared/feedbackStore'
import { CalendarDaysIcon, ChartBarIcon } from '@heroicons/react/24/outline'

type ViewMode = 'month' | 'week'
const VIEW_RANGES: Record<ViewMode, number> = { month: 4, week: 6 }

function initialDayWidthForRange(days: number): number {
  if (days <= 45) return 24
  if (days <= 120) return 8
  if (days <= 250) return 4
  return 2.5
}

function parseIdsParam(value: string | null): number[] {
  if (!value) return []
  return value.split(',').map(Number).filter(n => !isNaN(n))
}

export default function Disposition() {
  const today = new Date()
  const qc = useQueryClient()
  const { t, i18n } = useTranslation()
  const { user } = useAuth()

  // Mitarbeiter mit reduzierten Rechten dürfen nur Abwesenheiten in ihrer
  // eigenen Zeile verwalten — Buchungen (Projekteinsätze) bleiben Planern/
  // Admins vorbehalten (serverseitig ohnehin so durchgesetzt).
  function canManage(kind: 'booking' | 'absence', employeeId: number): boolean {
    if (user?.role === 'RESOURCE') return kind === 'absence' && employeeId === user.id
    return true
  }
  const isResource = user?.role === 'RESOURCE'

  // Filter/Ansicht werden in der URL gespiegelt, damit sie einen Reload,
  // "Zurück" im Browser und geteilte Links überstehen (statt bei jeder
  // Navigation verloren zu gehen). Nur einmal beim Mount aus den
  // Such-Parametern gelesen — Aktualisierung danach über den Effekt unten.
  const [searchParams, setSearchParams] = useSearchParams()
  const initialZoom = (searchParams.get('zoom') as ZoomLevel) || 'week'
  const initialCustomRange = (() => {
    const start = searchParams.get('rangeStart')
    const end = searchParams.get('rangeEnd')
    return start && end ? { start, end } : null
  })()

  const [zoom, setZoom] = useState<ZoomLevel>(initialZoom)
  const [dayWidth, setDayWidth] = useState(() => {
    if (initialCustomRange) {
      const days = differenceInDays(parseISO(initialCustomRange.end), parseISO(initialCustomRange.start)) + 1
      return initialDayWidthForRange(days)
    }
    return initialZoom === 'month' ? 8 : 24
  })
  const [departmentIds, setDepartmentIds] = useState<number[]>(() => parseIdsParam(searchParams.get('dept')))
  const [projectId, setProjectId] = useState<number | ''>(() => {
    const p = searchParams.get('project')
    return p ? Number(p) : ''
  })
  const [employeeIds, setEmployeeIds] = useState<number[]>(() => parseIdsParam(searchParams.get('emp')))
  const [employeeSearch, setEmployeeSearch] = useState('')
  const [centerDate, setCenterDate] = useState(() => {
    const c = searchParams.get('center')
    return c ? parseISO(c) : today
  })

  const [customRange, setCustomRange] = useState<{ start: string; end: string } | null>(initialCustomRange)
  const [rangeStartInput, setRangeStartInput] = useState(initialCustomRange?.start ?? format(today, 'yyyy-MM-dd'))
  const [rangeEndInput, setRangeEndInput] = useState(initialCustomRange?.end ?? format(addMonths(today, 5), 'yyyy-MM-dd'))

  const [modalOpen, setModalOpen] = useState(false)
  const [defaultEmployeeId, setDefaultEmployeeId] = useState<number | undefined>()
  const [defaultStartDate, setDefaultStartDate] = useState<string | undefined>()
  const [defaultEndDate, setDefaultEndDate] = useState<string | undefined>()
  const [defaultHours, setDefaultHours] = useState<number | undefined>()
  const [editBooking, setEditBooking] = useState<GanttBooking | undefined>()

  const [absenceModalOpen, setAbsenceModalOpen] = useState(false)
  const [absenceEmployeeId, setAbsenceEmployeeId] = useState<number>(0)
  const [absenceEmployeeName, setAbsenceEmployeeName] = useState<string>('')
  const [editAbsence, setEditAbsence] = useState<Absence | undefined>()

  const [ganttSelection, setGanttSelection] = useState<GanttSelection | null>(null)
  const [conflictsModalOpen, setConflictsModalOpen] = useState(false)
  const [availabilityModalOpen, setAvailabilityModalOpen] = useState(false)
  const [viewBooking, setViewBooking] = useState<GanttBooking | null>(null)
  const [viewModalOpen, setViewModalOpen] = useState(false)

  // Mehrfachauswahl von Buchungen/Abwesenheiten (Strg/Cmd+Klick im Gantt-Chart)
  // für die Sammelverschiebung — Keys im Format "b{id}"/"a{id}".
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set())
  const [bulkShiftDays, setBulkShiftDays] = useState('')

  function toggleSelectKey(key: string) {
    setSelectedKeys(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }
  function clearSelection() {
    setSelectedKeys(new Set())
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setSelectedKeys(prev => (prev.size > 0 ? new Set() : prev))
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Filter/Ansicht zurück in die URL schreiben (replace, damit nicht bei
  // jedem Klick ein Browser-Verlaufseintrag entsteht). dayWidth bleibt
  // bewusst außen vor — ändert sich kontinuierlich beim Mausrad-Zoom.
  useEffect(() => {
    const next = new URLSearchParams()
    if (zoom !== 'week') next.set('zoom', zoom)
    if (departmentIds.length > 0) next.set('dept', departmentIds.join(','))
    if (projectId) next.set('project', String(projectId))
    if (employeeIds.length > 0) next.set('emp', employeeIds.join(','))
    if (customRange) {
      next.set('rangeStart', customRange.start)
      next.set('rangeEnd', customRange.end)
    } else if (format(centerDate, 'yyyy-MM-dd') !== format(today, 'yyyy-MM-dd')) {
      next.set('center', format(centerDate, 'yyyy-MM-dd'))
    }
    setSearchParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, departmentIds, projectId, employeeIds, centerDate, customRange])

  const { viewStart, viewEnd } = useMemo(() => {
    if (customRange) {
      return { viewStart: parseISO(customRange.start), viewEnd: parseISO(customRange.end) }
    }
    if (zoom === 'month') {
      const n = VIEW_RANGES.month
      const start = startOfMonth(addMonths(centerDate, -Math.floor(n / 2)))
      const end = endOfMonth(addMonths(start, n - 1))
      return { viewStart: start, viewEnd: end }
    }
    const n = VIEW_RANGES.week
    const start = startOfWeek(addWeeks(centerDate, -Math.floor(n / 2)), { weekStartsOn: 1 })
    const end = endOfWeek(addWeeks(start, n - 1), { weekStartsOn: 1 })
    return { viewStart: start, viewEnd: end }
  }, [zoom, centerDate, customRange])

  const ganttParams = {
    start: format(viewStart, 'yyyy-MM-dd'),
    end: format(viewEnd, 'yyyy-MM-dd'),
    department_ids: departmentIds.length > 0 ? departmentIds.join(',') : undefined,
    project_id: projectId || undefined,
  }

  const { data: ganttData, isLoading, isFetching } = useQuery({
    queryKey: ['gantt', ganttParams],
    queryFn: () => ganttApi.getData(ganttParams as any),
  })

  const rows = ganttData?.rows ?? []
  const holidays = ganttData?.holidays ?? []
  const visibleRows = employeeIds.length > 0 ? rows.filter(r => employeeIds.includes(r.employee.id)) : rows

  const employeeSearchTerm = employeeSearch.trim().toLowerCase()
  const employeeOptions = employeeSearchTerm
    ? rows.filter(r =>
        `${r.employee.last_name} ${r.employee.first_name}`.toLowerCase().includes(employeeSearchTerm)
      )
    : rows

  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: masterApi.getDepartments })
  const { data: projects = [] } = useQuery({ queryKey: ['projects', ''], queryFn: () => projectApi.list() })

  const seedMutation = useMutation({
    mutationFn: holidayApi.seedGermany,
    onSuccess: (result: any) => {
      qc.invalidateQueries({ queryKey: ['gantt'] })
      notify(t('disposition.seedSuccess', { added: result.added, total: result.total }), 'success')
    },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  function handleNewBooking() {
    if (ganttSelection) {
      setDefaultEmployeeId(ganttSelection.employeeId)
      setDefaultStartDate(ganttSelection.startDate)
      setDefaultEndDate(ganttSelection.endDate)
      setDefaultHours(undefined)
    } else {
      setDefaultEmployeeId(undefined)
      setDefaultStartDate(format(today, 'yyyy-MM-dd'))
      setDefaultEndDate(undefined)
      setDefaultHours(undefined)
    }
    setEditBooking(undefined)
    setModalOpen(true)
  }

  function handleSelectAvailableEmployee(employeeId: number, start: string, end: string) {
    setDefaultEmployeeId(employeeId)
    setDefaultStartDate(start)
    setDefaultEndDate(end)
    setDefaultHours(undefined)
    setEditBooking(undefined)
    setModalOpen(true)
  }

  function handleEditBooking(booking: GanttBooking) {
    if (isResource) {
      setViewBooking(booking)
      setViewModalOpen(true)
      return
    }
    setEditBooking(booking)
    setDefaultEmployeeId(undefined)
    setDefaultStartDate(undefined)
    setModalOpen(true)
  }

  const moveMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: Parameters<typeof bookingApi.update>[1] }) =>
      bookingApi.update(id, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['gantt'] }),
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  function handleResizeBooking(booking: GanttBooking, edge: 'start' | 'end', deltaDays: number) {
    const shift = (d: string) => format(addDays(parseISO(d), deltaDays), 'yyyy-MM-dd')
    const data = edge === 'start'
      ? { start_date: shift(booking.start_date) }
      : { end_date: shift(booking.end_date) }
    moveMutation.mutate({ id: booking.id, data })
  }

  function handleMoveBooking(booking: GanttBooking, deltaDays: number, newEmployeeId?: number) {
    const shift = (d: string) => format(addDays(parseISO(d), deltaDays), 'yyyy-MM-dd')
    moveMutation.mutate({
      id: booking.id,
      data: {
        start_date: shift(booking.start_date),
        end_date: shift(booking.end_date),
        ...(newEmployeeId !== undefined ? { employee_id: newEmployeeId } : {}),
      },
    })
  }

  function handleManageAbsences(employeeId: number, employeeName: string) {
    setEditAbsence(undefined)
    setAbsenceEmployeeId(employeeId)
    setAbsenceEmployeeName(employeeName)
    setAbsenceModalOpen(true)
  }

  function handleEditAbsence(absence: Absence, employeeId: number, employeeName: string) {
    setEditAbsence(absence)
    setAbsenceEmployeeId(employeeId)
    setAbsenceEmployeeName(employeeName)
    setAbsenceModalOpen(true)
  }

  const moveAbsenceMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: Partial<Omit<Absence, 'id'>> }) =>
      absenceApi.update(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gantt'] })
      qc.invalidateQueries({ queryKey: ['absences'] })
    },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  function handleMoveAbsence(absence: Absence, deltaDays: number, newEmployeeId?: number) {
    const shift = (d: string) => format(addDays(parseISO(d), deltaDays), 'yyyy-MM-dd')
    moveAbsenceMutation.mutate({
      id: absence.id,
      data: {
        start_date: shift(absence.start_date),
        end_date: shift(absence.end_date),
        ...(newEmployeeId !== undefined ? { employee_id: newEmployeeId } : {}),
      },
    })
  }

  function handleResizeAbsence(absence: Absence, edge: 'start' | 'end', deltaDays: number) {
    const shift = (d: string) => format(addDays(parseISO(d), deltaDays), 'yyyy-MM-dd')
    moveAbsenceMutation.mutate({
      id: absence.id,
      data: edge === 'start'
        ? { start_date: shift(absence.start_date) }
        : { end_date: shift(absence.end_date) },
    })
  }

  // Sammelverschiebung der aktuellen Mehrfachauswahl um eine feste Anzahl Tage.
  // Bewusst keine Wiederverwendung von moveMutation/moveAbsenceMutation per
  // Schleife: N mutate()-Aufrufe auf demselben Mutation-Objekt würden sich im
  // Pending-/Error-State gegenseitig überschreiben und N einzelne
  // Cache-Invalidierungen auslösen — hier eine eigene Bulk-Mutation mit
  // Promise.allSettled + einer einzigen Invalidierung am Ende.
  const bulkMoveMutation = useMutation({
    mutationFn: async (deltaDays: number) => {
      const shift = (d: string) => format(addDays(parseISO(d), deltaDays), 'yyyy-MM-dd')
      const allBookings = rows.flatMap(r => r.bookings)
      const allAbsences = rows.flatMap(r => r.absences)
      const tasks = [...selectedKeys].map(key => {
        const id = Number(key.slice(1))
        if (key.startsWith('b')) {
          const booking = allBookings.find(b => b.id === id)
          if (!booking) return Promise.resolve()
          return bookingApi.update(id, { start_date: shift(booking.start_date), end_date: shift(booking.end_date) })
        }
        const absence = allAbsences.find(a => a.id === id)
        if (!absence) return Promise.resolve()
        return absenceApi.update(id, { start_date: shift(absence.start_date), end_date: shift(absence.end_date) })
      })
      return Promise.allSettled(tasks)
    },
    onSuccess: settled => {
      qc.invalidateQueries({ queryKey: ['gantt'] })
      qc.invalidateQueries({ queryKey: ['absences'] })
      setSelectedKeys(new Set())
      setBulkShiftDays('')
      const failed = settled.filter(r => r.status === 'rejected').length
      if (failed > 0) notify(t('disposition.bulkMovePartialError', { failed, total: settled.length }))
    },
    onError: (err: any) => notify(err?.response?.data?.detail || t('common.errorSave')),
  })

  async function handleBulkMove() {
    const days = Number(bulkShiftDays)
    if (!days || selectedKeys.size === 0) return
    if (!await askConfirm(t('disposition.bulkMoveConfirm', { count: selectedKeys.size, days }))) return
    bulkMoveMutation.mutate(days)
  }

  function handleWheelZoom(delta: number) {
    setDayWidth(prev => {
      const factor = delta < 0 ? 1.15 : 0.87
      return Math.min(80, Math.max(5, Math.round(prev * factor * 10) / 10))
    })
  }

  function navigate(direction: -1 | 1) {
    if (zoom === 'month') {
      setCenterDate(d => addMonths(d, direction * VIEW_RANGES.month))
    } else {
      setCenterDate(d => addWeeks(d, direction * VIEW_RANGES.week))
    }
  }

  const dateRangeLabel = `${format(viewStart, 'dd.MM.yyyy')} – ${format(viewEnd, 'dd.MM.yyyy')}`
  const conflictBookings = visibleRows.flatMap(row =>
    row.bookings
      .filter(b => b.has_conflict)
      .map(booking => ({ booking, employeeName: `${row.employee.last_name}, ${row.employee.first_name}` }))
  )
  const totalConflicts = conflictBookings.length
  const overloaded = visibleRows.filter(r => r.capacity.utilization_pct > 100).length

  const deptAvailableHours = visibleRows.reduce((sum, r) => sum + r.capacity.available_hours, 0)
  const deptBookedHours = visibleRows.reduce((sum, r) => sum + r.capacity.booked_hours, 0)
  const deptUtilizationPct = deptAvailableHours > 0
    ? Math.round((deptBookedHours / deptAvailableHours) * 100 * 10) / 10
    : 0
  const singleSelectedDept = departmentIds.length === 1 ? departments.find(d => d.id === departmentIds[0]) : undefined
  const deptLabel = departmentIds.length === 0
    ? t('disposition.allDepartments')
    : departmentIds.length === 1
      ? singleSelectedDept ? localizedName(singleSelectedDept, i18n.language) : t('disposition.allDepartments')
      : t('disposition.departmentsSelected', { count: departmentIds.length })
  const deptBarColor = deptUtilizationPct > 100 ? 'bg-red-500' : deptUtilizationPct > 80 ? 'bg-yellow-400' : 'bg-green-400'
  const deptPctColor = deptUtilizationPct > 100
    ? 'text-red-700 dark:text-red-400 hc:text-red-400'
    : deptUtilizationPct > 80
      ? 'text-yellow-700 dark:text-yellow-400 hc:text-yellow-300'
      : 'text-green-700 dark:text-green-400 hc:text-green-400'

  const selectedEmployee = employeeIds.length === 1 ? rows.find(r => r.employee.id === employeeIds[0]) : undefined
  const employeeLabel = employeeIds.length === 0
    ? t('disposition.allEmployees')
    : employeeIds.length === 1 && selectedEmployee
      ? `${selectedEmployee.employee.last_name}, ${selectedEmployee.employee.first_name}`
      : t('disposition.employeesSelected', { count: employeeIds.length })

  return (
    <div className="flex flex-col h-full">
      <div className="border-b border-gray-200 dark:border-gray-700 hc:border-b-2 hc:border-white bg-white dark:bg-gray-900 hc:bg-black px-6 py-3 flex items-center gap-4 flex-wrap">
        <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 hc:text-white shrink-0">{t('disposition.title')}</h2>

        <div className="flex items-center gap-2">
          <button className="btn-secondary py-1 px-2 text-xs" onClick={() => navigate(-1)} disabled={!!customRange}>‹</button>
          <span className="text-sm font-medium text-gray-700 dark:text-gray-300 hc:text-white min-w-48 text-center">{dateRangeLabel}</span>
          <button className="btn-secondary py-1 px-2 text-xs" onClick={() => navigate(1)} disabled={!!customRange}>›</button>
          <button className="btn-secondary py-1 px-2 text-xs" onClick={() => { setCenterDate(today); setCustomRange(null) }}>
            {t('disposition.today')}
          </button>
        </div>

        <div className="flex rounded-lg border border-gray-300 dark:border-gray-600 hc:border-2 hc:border-white overflow-hidden">
          {(['month', 'week'] as ZoomLevel[]).map(z => (
            <button
              key={z}
              onClick={() => { setZoom(z); setDayWidth(z === 'month' ? 8 : 24); setCustomRange(null) }}
              className={`px-3 py-1.5 text-xs font-medium transition-colors ${
                zoom === z && !customRange
                  ? 'bg-blue-600 text-white hc:bg-blue-300 hc:text-black'
                  : 'bg-white text-gray-600 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700 hc:bg-black hc:text-white hc:hover:bg-gray-800'
              }`}
            >
              {z === 'month' ? t('disposition.monthView') : t('disposition.weekView')}
            </button>
          ))}
        </div>

        <div className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 ${customRange ? 'border-blue-400 bg-blue-50 dark:bg-blue-950/30 hc:bg-black hc:border-2' : 'border-gray-300 dark:border-gray-600 hc:border-2 hc:border-white'}`}>
          <input
            type="date"
            value={rangeStartInput}
            onChange={e => setRangeStartInput(e.target.value)}
            className="text-xs border-0 p-0 bg-transparent focus:ring-0 w-[6.5rem] dark:text-gray-200 hc:text-white"
          />
          <span className="text-gray-300 dark:text-gray-600 hc:text-gray-400">–</span>
          <input
            type="date"
            value={rangeEndInput}
            min={rangeStartInput || undefined}
            onChange={e => setRangeEndInput(e.target.value)}
            className="text-xs border-0 p-0 bg-transparent focus:ring-0 w-[6.5rem] dark:text-gray-200 hc:text-white"
          />
          <button
            className="btn-secondary py-0.5 px-2 text-xs"
            disabled={!rangeStartInput || !rangeEndInput || rangeEndInput < rangeStartInput}
            onClick={() => {
              setCustomRange({ start: rangeStartInput, end: rangeEndInput })
              const days = differenceInDays(parseISO(rangeEndInput), parseISO(rangeStartInput)) + 1
              setDayWidth(initialDayWidthForRange(days))
            }}
            title={t('disposition.showRangeHint')}
          >
            {t('disposition.showRange')}
          </button>
          {customRange && (
            <button
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hc:text-gray-300 hc:hover:text-white text-sm leading-none px-0.5"
              onClick={() => setCustomRange(null)}
              title={t('disposition.resetRange')}
            >
              ×
            </button>
          )}
        </div>

        <span className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300 tabular-nums">{Math.round(dayWidth)}px/Tag</span>

        <Popover className="relative">
          <PopoverButton className="input text-xs py-1.5 w-auto flex items-center gap-1.5 dark:text-gray-100 hc:text-white">
            {deptLabel}
            <span className="text-gray-400 dark:text-gray-500 hc:text-gray-300">▾</span>
          </PopoverButton>
          <PopoverPanel
            anchor="bottom start"
            className="z-20 mt-1 w-56 rounded-lg border border-gray-200 dark:border-gray-700 hc:border-2 hc:border-white bg-white dark:bg-gray-900 hc:bg-black shadow-lg p-2 space-y-0.5"
          >
            <label className="flex items-center gap-2 text-xs px-2 py-1.5 rounded hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800 cursor-pointer font-medium text-gray-700 dark:text-gray-200 hc:text-white">
              <input
                type="checkbox"
                checked={departmentIds.length === 0}
                onChange={() => setDepartmentIds([])}
                className="accent-blue-600"
              />
              {t('disposition.allDepartments')}
            </label>
            <div className="border-t border-gray-100 dark:border-gray-700 hc:border-white my-1" />
            {departments.map(d => (
              <label key={d.id} className="flex items-center gap-2 text-xs px-2 py-1.5 rounded hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800 cursor-pointer text-gray-700 dark:text-gray-300 hc:text-white">
                <input
                  type="checkbox"
                  checked={departmentIds.includes(d.id)}
                  onChange={() => setDepartmentIds(prev =>
                    prev.includes(d.id) ? prev.filter(id => id !== d.id) : [...prev, d.id]
                  )}
                  className="accent-blue-600"
                />
                {localizedName(d, i18n.language)}
              </label>
            ))}
          </PopoverPanel>
        </Popover>

        <Popover className="relative">
          <PopoverButton className="input text-xs py-1.5 w-auto flex items-center gap-1.5 dark:text-gray-100 hc:text-white">
            {employeeLabel}
            <span className="text-gray-400 dark:text-gray-500 hc:text-gray-300">▾</span>
          </PopoverButton>
          <PopoverPanel
            anchor="bottom start"
            className="z-20 mt-1 w-64 rounded-lg border border-gray-200 dark:border-gray-700 hc:border-2 hc:border-white bg-white dark:bg-gray-900 hc:bg-black shadow-lg p-2 space-y-0.5"
          >
            <input
              type="text"
              value={employeeSearch}
              onChange={e => setEmployeeSearch(e.target.value)}
              placeholder={t('disposition.searchEmployees')}
              className="input text-xs mb-1"
            />
            <label className="flex items-center gap-2 text-xs px-2 py-1.5 rounded hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800 cursor-pointer font-medium text-gray-700 dark:text-gray-200 hc:text-white">
              <input
                type="checkbox"
                checked={employeeIds.length === 0}
                onChange={() => setEmployeeIds([])}
                className="accent-blue-600"
              />
              {t('disposition.allEmployees')}
            </label>
            <div className="border-t border-gray-100 dark:border-gray-700 hc:border-white my-1" />
            <div className="max-h-60 overflow-y-auto space-y-0.5">
              {employeeOptions.map(r => (
                <label key={r.employee.id} className="flex items-center gap-2 text-xs px-2 py-1.5 rounded hover:bg-gray-50 cursor-pointer text-gray-700">
                  <input
                    type="checkbox"
                    checked={employeeIds.includes(r.employee.id)}
                    onChange={() => setEmployeeIds(prev =>
                      prev.includes(r.employee.id) ? prev.filter(id => id !== r.employee.id) : [...prev, r.employee.id]
                    )}
                    className="accent-blue-600"
                  />
                  {r.employee.last_name}, {r.employee.first_name}
                </label>
              ))}
              {employeeOptions.length === 0 && (
                <p className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300 px-2 py-1.5">{t('disposition.noEmployeesFound')}</p>
              )}
            </div>
          </PopoverPanel>
        </Popover>

        <select
          value={projectId}
          onChange={e => setProjectId(Number(e.target.value) || '')}
          className="input text-xs py-1.5 w-auto"
        >
          <option value="">{t('disposition.allProjects')}</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.project_number} — {p.name}</option>)}
        </select>

        {visibleRows.length > 0 && (
          <div className="flex items-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 hc:border-2 hc:border-white px-3 py-1.5 bg-white dark:bg-gray-900 hc:bg-black" title={t('disposition.deptUtilizationHint')}>
            <span className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-200 whitespace-nowrap">{t('disposition.deptUtilization')} ({deptLabel}):</span>
            <div className="w-20 h-1.5 bg-gray-100 dark:bg-gray-700 hc:bg-gray-800 rounded-full overflow-hidden">
              <div className={`h-full rounded-full transition-all ${deptBarColor}`} style={{ width: `${Math.min(deptUtilizationPct, 100)}%` }} />
            </div>
            <span className={`text-xs font-semibold ${deptPctColor}`}>{deptUtilizationPct}%</span>
          </div>
        )}

        <div className="ml-auto flex items-center gap-3">
          {isFetching && !isLoading && (
            <span className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300">{t('disposition.updating')}</span>
          )}
          {overloaded > 0 && (
            <span className="badge-red text-xs">
              <ChartBarIcon className="inline w-3.5 h-3.5 mr-1 align-[-2px]" aria-hidden="true" />{t('disposition.overbookedCount', { count: overloaded })}
            </span>
          )}
          {totalConflicts > 0 && (
            <button
              className="badge-red text-xs hover:bg-red-200 dark:hover:bg-red-900/60 hc:hover:bg-gray-900 transition-colors cursor-pointer"
              onClick={() => setConflictsModalOpen(true)}
            >
              ⚠ {t('disposition.conflictCount', { count: totalConflicts })}
            </button>
          )}
          {holidays.length === 0 && (
            <button
              className="btn-secondary text-xs py-1"
              onClick={() => seedMutation.mutate()}
              disabled={seedMutation.isPending}
              title={t('disposition.importHolidaysTitle')}
            >
              {t('disposition.importHolidays')}
            </button>
          )}
          {ganttSelection && (
            <span className="text-xs text-blue-700 bg-blue-50 border border-blue-200 dark:text-blue-300 dark:bg-blue-950/40 dark:border-blue-800 hc:bg-black hc:border-2 hc:border-blue-400 hc:text-blue-300 rounded px-2 py-1">
              <CalendarDaysIcon className="inline w-4 h-4 mr-1 align-[-3px]" aria-hidden="true" />{ganttSelection.startDate} – {ganttSelection.endDate}
              {' '}({ganttSelection.workingDays} AT)
            </span>
          )}
          {user?.role !== 'RESOURCE' && (
            <button className="btn-secondary text-xs py-1" onClick={() => setAvailabilityModalOpen(true)}>
              {t('employeeSearch.openButton')}
            </button>
          )}
          <button className="btn-primary" onClick={handleNewBooking}>
            {t('disposition.newBooking')}
          </button>
        </div>
      </div>

      {selectedKeys.size > 0 && (
        <div className="px-4 py-2 border-b border-blue-200 dark:border-blue-800 hc:border-blue-400 bg-blue-50 dark:bg-blue-950/30 hc:bg-black flex items-center gap-3 flex-wrap">
          <span className="text-sm text-blue-800 dark:text-blue-300 hc:text-blue-300 font-medium">
            {t('disposition.selectedCount', { count: selectedKeys.size })}
          </span>
          <label className="text-xs text-gray-600 dark:text-gray-300 hc:text-gray-200">
            {t('disposition.bulkMoveDaysLabel')}
          </label>
          <input
            type="number"
            value={bulkShiftDays}
            onChange={e => setBulkShiftDays(e.target.value)}
            className="input text-sm w-20 py-1"
            placeholder="±N"
          />
          <button
            className="btn-primary text-xs py-1"
            onClick={handleBulkMove}
            disabled={!bulkShiftDays || Number(bulkShiftDays) === 0 || bulkMoveMutation.isPending}
          >
            {bulkMoveMutation.isPending ? t('common.saving') : t('disposition.bulkMoveButton')}
          </button>
          <button className="btn-secondary text-xs py-1" onClick={clearSelection}>
            {t('disposition.clearSelection')}
          </button>
        </div>
      )}

      <div className="flex-1 p-4 overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center h-full text-gray-400 dark:text-gray-500 hc:text-gray-300">
            {t('disposition.loading')}
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 text-gray-400 dark:text-gray-500 hc:text-gray-300 gap-3">
            <CalendarDaysIcon className="w-10 h-10" aria-hidden="true" />
            <p>{t('disposition.noData')}</p>
            <p className="text-sm">{t('disposition.noDataHint')}</p>
          </div>
        ) : (
          <GanttChart
            rows={visibleRows}
            viewStart={viewStart}
            viewEnd={viewEnd}
            dayWidth={dayWidth}
            holidays={holidays}
            onEditBooking={handleEditBooking}
            onManageAbsences={handleManageAbsences}
            onMoveBooking={handleMoveBooking}
            onResizeBooking={handleResizeBooking}
            onEditAbsence={handleEditAbsence}
            onMoveAbsence={handleMoveAbsence}
            onResizeAbsence={handleResizeAbsence}
            onWheelZoom={handleWheelZoom}
            onSelectionChange={setGanttSelection}
            canManage={canManage}
            selectedKeys={selectedKeys}
            onToggleSelect={toggleSelectKey}
            onClearSelection={clearSelection}
          />
        )}
      </div>

      <BookingModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        defaultEmployeeId={defaultEmployeeId}
        defaultStartDate={defaultStartDate}
        defaultEndDate={defaultEndDate}
        defaultHours={defaultHours}
        editBooking={editBooking}
      />
      <AbsenceModal
        isOpen={absenceModalOpen}
        onClose={() => setAbsenceModalOpen(false)}
        employeeId={absenceEmployeeId}
        employeeName={absenceEmployeeName}
        editAbsence={editAbsence}
      />
      <ConflictsModal
        isOpen={conflictsModalOpen}
        onClose={() => setConflictsModalOpen(false)}
        conflicts={conflictBookings}
        onSelectBooking={booking => { setConflictsModalOpen(false); handleEditBooking(booking) }}
      />
      <AvailabilitySearchModal
        isOpen={availabilityModalOpen}
        onClose={() => setAvailabilityModalOpen(false)}
        departmentIds={departmentIds}
        initialRange={ganttSelection ? { start: ganttSelection.startDate, end: ganttSelection.endDate } : undefined}
        onSelectEmployee={handleSelectAvailableEmployee}
      />
      <BookingViewModal
        isOpen={viewModalOpen}
        onClose={() => setViewModalOpen(false)}
        booking={viewBooking}
        currentUserId={user?.id}
      />
    </div>
  )
}
