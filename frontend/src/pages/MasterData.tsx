import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { masterApi, backupApi, schoolHolidayApi, holidayApi } from '../api/endpoints'
import type { SkillCategory, MachineCategory, PSPTemplate, BackupSettings, BackupFrequency, Skill, Department, Location, LoadHandlingDevice, PlanningSettings, GermanState, EmployeeCountry } from '../types'
import { format } from 'date-fns'
import { localizedName } from '../utils/localizedName'
import { GERMAN_STATES } from '../utils/germanStates'
import { EMPLOYEE_COUNTRIES } from '../utils/countries'

type Tab = 'skills' | 'machines' | 'lhd' | 'departments' | 'locations' | 'psp' | 'planning' | 'holidays' | 'schoolHolidays' | 'backup'

const SKILL_CATEGORIES: SkillCategory[] = ['MACHINE_TYPE', 'SAFETY', 'LANGUAGE', 'CERTIFICATION', 'OTHER']

export default function MasterData() {
  const [tab, setTab] = useState<Tab>('skills')
  const { t } = useTranslation()

  const TAB_LABELS: Record<Tab, string> = {
    skills:      t('masterData.tabSkills'),
    machines:    t('masterData.tabMachineTypes'),
    lhd:         t('masterData.tabLAM'),
    departments: t('masterData.tabDepartments'),
    locations:   t('masterData.tabLocations'),
    psp:         t('masterData.tabPSP'),
    planning:    t('masterData.tabPlanning'),
    holidays:    t('masterData.tabHolidays'),
    schoolHolidays: t('masterData.tabSchoolHolidays'),
    backup:      t('masterData.tabBackup'),
  }

  return (
    <div className="p-8">
      <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 hc:text-white mb-6">{t('masterData.title')}</h2>

      <div className="flex gap-1 mb-6 border-b border-gray-200 dark:border-gray-700 hc:border-white">
        {(['skills', 'machines', 'lhd', 'departments', 'locations', 'psp', 'planning', 'holidays', 'schoolHolidays', 'backup'] as Tab[]).map(tabKey => (
          <button
            key={tabKey}
            onClick={() => setTab(tabKey)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              tab === tabKey
                ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400 hc:border-blue-300 hc:text-blue-300'
                : 'border-transparent text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100 hc:text-gray-300 hc:hover:text-white'
            }`}
          >
            {TAB_LABELS[tabKey]}
          </button>
        ))}
      </div>

      {tab === 'skills'      && <SkillsTab />}
      {tab === 'machines'    && <MachineTypesTab />}
      {tab === 'lhd'         && <LHDTab />}
      {tab === 'departments' && <DepartmentsTab />}
      {tab === 'locations'   && <LocationsTab />}
      {tab === 'psp'         && <PSPTemplatesTab />}
      {tab === 'planning'    && <PlanningTab />}
      {tab === 'holidays'    && <HolidaysTab />}
      {tab === 'schoolHolidays' && <SchoolHolidaysTab />}
      {tab === 'backup'      && <BackupTab />}
    </div>
  )
}

function SkillsTab() {
  const qc = useQueryClient()
  const { t, i18n } = useTranslation()
  const [showForm, setShowForm] = useState(false)
  const { data: skills = [] } = useQuery({ queryKey: ['skills'], queryFn: masterApi.getSkills })

  const [editingId, setEditingId] = useState<number | null>(null)
  const [editForm, setEditForm] = useState<{ name: string; name_en: string; name_es: string; name_lt: string; category: SkillCategory; description: string; requires_annual_training: boolean } | null>(null)

  const createMutation = useMutation({
    mutationFn: masterApi.createSkill,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['skills'] }); setShowForm(false) },
  })
  const updateMutation = useMutation({
    mutationFn: ({ id, d }: { id: number; d: Omit<Skill, 'id'> }) => masterApi.updateSkill(id, d),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['skills'] }); setEditingId(null) },
  })
  const deleteMutation = useMutation({
    mutationFn: masterApi.deleteSkill,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['skills'] }),
  })

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    createMutation.mutate({
      name: fd.get('name') as string,
      name_en: fd.get('name_en') as string || undefined,
      name_es: fd.get('name_es') as string || undefined,
      name_lt: fd.get('name_lt') as string || undefined,
      category: fd.get('category') as SkillCategory,
      description: fd.get('description') as string || undefined,
      requires_annual_training: fd.get('requires_annual_training') === 'on',
    } as any)
  }

  function startEdit(s: Skill) {
    setEditingId(s.id)
    setEditForm({
      name: s.name,
      name_en: s.name_en ?? '',
      name_es: s.name_es ?? '',
      name_lt: s.name_lt ?? '',
      category: s.category,
      description: s.description ?? '',
      requires_annual_training: s.requires_annual_training,
    })
  }
  function saveEdit(id: number) {
    if (!editForm) return
    updateMutation.mutate({
      id,
      d: {
        name: editForm.name,
        name_en: editForm.name_en || undefined,
        name_es: editForm.name_es || undefined,
        name_lt: editForm.name_lt || undefined,
        category: editForm.category,
        description: editForm.description || undefined,
        requires_annual_training: editForm.requires_annual_training,
      },
    })
  }

  return (
    <div>
      <div className="flex justify-end mb-4">
        <button className="btn-primary" onClick={() => setShowForm(s => !s)}>{t('masterData.addSkill')}</button>
      </div>
      {showForm && (
        <div className="card mb-4">
          <form onSubmit={handleCreate} className="flex gap-4 items-end flex-wrap">
            <div className="flex-1">
              <label className="label">{t('masterData.nameDe')}</label>
              <input name="name" required className="input" />
            </div>
            <div className="flex-1">
              <label className="label">{t('masterData.nameEn')}</label>
              <input name="name_en" className="input" />
            </div>
            <div className="flex-1">
              <label className="label">{t('masterData.nameEs')}</label>
              <input name="name_es" className="input" />
            </div>
            <div className="flex-1">
              <label className="label">{t('masterData.nameLt')}</label>
              <input name="name_lt" className="input" />
            </div>
            <div className="w-48">
              <label className="label">{t('masterData.category')}</label>
              <select name="category" required className="input">
                {SKILL_CATEGORIES.map(c => (
                  <option key={c} value={c}>{t(`enums.skillCategory.${c}`)}</option>
                ))}
              </select>
            </div>
            <div className="flex-1">
              <label className="label">{t('common.description')}</label>
              <input name="description" className="input" />
            </div>
            <label className="flex items-center gap-2 text-sm cursor-pointer pb-2">
              <input type="checkbox" name="requires_annual_training" className="accent-blue-600" />
              {t('masterData.requiresAnnualTraining')}
            </label>
            <button type="submit" className="btn-primary">{t('common.save')}</button>
            <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>{t('common.cancel')}</button>
          </form>
        </div>
      )}
      <div className="space-y-4">
        {SKILL_CATEGORIES.map(cat => {
          const items = skills.filter(s => s.category === cat)
          if (items.length === 0) return null
          return (
            <div key={cat} className="card">
              <h4 className="font-medium text-gray-700 dark:text-gray-300 hc:text-white mb-3">{t(`enums.skillCategory.${cat}`)}</h4>
              <div className="space-y-1">
                {items.map(s => editingId === s.id ? (
                  <div key={s.id} className="flex gap-2 items-center py-1.5 border-b border-gray-100 dark:border-gray-800 hc:border-gray-700 last:border-0 flex-wrap">
                    <input
                      className="input text-sm flex-1"
                      placeholder={t('masterData.nameDe')}
                      value={editForm!.name}
                      onChange={e => setEditForm({ ...editForm!, name: e.target.value })}
                    />
                    <input
                      className="input text-sm flex-1"
                      placeholder={t('masterData.nameEn')}
                      value={editForm!.name_en}
                      onChange={e => setEditForm({ ...editForm!, name_en: e.target.value })}
                    />
                    <input
                      className="input text-sm flex-1"
                      placeholder={t('masterData.nameEs')}
                      value={editForm!.name_es}
                      onChange={e => setEditForm({ ...editForm!, name_es: e.target.value })}
                    />
                    <input
                      className="input text-sm flex-1"
                      placeholder={t('masterData.nameLt')}
                      value={editForm!.name_lt}
                      onChange={e => setEditForm({ ...editForm!, name_lt: e.target.value })}
                    />
                    <select
                      className="input text-sm w-48"
                      value={editForm!.category}
                      onChange={e => setEditForm({ ...editForm!, category: e.target.value as SkillCategory })}
                    >
                      {SKILL_CATEGORIES.map(c => (
                        <option key={c} value={c}>{t(`enums.skillCategory.${c}`)}</option>
                      ))}
                    </select>
                    <input
                      className="input text-sm flex-1"
                      placeholder={t('common.description')}
                      value={editForm!.description}
                      onChange={e => setEditForm({ ...editForm!, description: e.target.value })}
                    />
                    <label className="flex items-center gap-1 text-xs cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        className="accent-blue-600"
                        checked={editForm!.requires_annual_training}
                        onChange={e => setEditForm({ ...editForm!, requires_annual_training: e.target.checked })}
                      />
                      {t('masterData.requiresAnnualTraining')}
                    </label>
                    <button className="btn-primary text-xs py-1" onClick={() => saveEdit(s.id)}>{t('common.save')}</button>
                    <button className="btn-secondary text-xs py-1" onClick={() => setEditingId(null)}>{t('common.cancel')}</button>
                  </div>
                ) : (
                  <div key={s.id} className="flex justify-between items-center py-1.5 border-b border-gray-100 dark:border-gray-800 hc:border-gray-700 last:border-0">
                    <span className="text-sm text-gray-800 dark:text-gray-200 hc:text-white">
                      {localizedName(s, i18n.language)}
                      {s.requires_annual_training && (
                        <span className="badge-blue ml-2 text-xs">{t('masterData.annualBadge')}</span>
                      )}
                    </span>
                    <div>
                      <button className="text-xs text-blue-600 dark:text-blue-400 hc:text-blue-300 hover:underline mr-2" onClick={() => startEdit(s)}>{t('common.edit')}</button>
                      <button
                        onClick={() => { if (confirm(t('masterData.deleteConfirm', { name: s.name }))) deleteMutation.mutate(s.id) }}
                        className="text-red-400 hover:text-red-600 dark:text-red-500 dark:hover:text-red-400 hc:text-red-400 hc:hover:text-red-300 text-xs"
                      >{t('common.delete')}</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function MachineTypesTab() {
  const qc = useQueryClient()
  const { t } = useTranslation()
  const [showForm, setShowForm] = useState(false)
  const { data: mts = [] } = useQuery({ queryKey: ['machine-types'], queryFn: masterApi.getMachineTypes })

  const createMutation = useMutation({
    mutationFn: masterApi.createMachineType,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['machine-types'] }); setShowForm(false) },
  })
  const deleteMutation = useMutation({
    mutationFn: masterApi.deleteMachineType,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['machine-types'] }),
  })

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    createMutation.mutate({
      name: fd.get('name') as string,
      model_code: fd.get('model_code') as string,
      category: fd.get('category') as MachineCategory,
      description: fd.get('description') as string || undefined,
    } as any)
  }

  const unitloads = mts.filter(m => m.category === 'UNITLOAD')
  const miniloads = mts.filter(m => m.category === 'MINILOAD')

  return (
    <div>
      <div className="flex justify-end mb-4">
        <button className="btn-primary" onClick={() => setShowForm(s => !s)}>{t('masterData.addMachineType')}</button>
      </div>
      {showForm && (
        <div className="card mb-4">
          <form onSubmit={handleCreate} className="flex gap-4 items-end">
            <div>
              <label className="label">{t('common.name')} *</label>
              <input name="name" required className="input" />
            </div>
            <div>
              <label className="label">{t('masterData.modelCode')}</label>
              <input name="model_code" required placeholder={t('masterData.modelCodePlaceholder')} className="input" />
            </div>
            <div>
              <label className="label">{t('masterData.category')}</label>
              <select name="category" className="input">
                <option value="UNITLOAD">{t('enums.machineCategory.UNITLOAD')}</option>
                <option value="MINILOAD">{t('enums.machineCategory.MINILOAD')}</option>
              </select>
            </div>
            <div className="flex-1">
              <label className="label">{t('common.description')}</label>
              <input name="description" className="input" />
            </div>
            <button type="submit" className="btn-primary">{t('common.save')}</button>
            <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>{t('common.cancel')}</button>
          </form>
        </div>
      )}
      <div className="grid grid-cols-2 gap-4">
        {[{ cat: 'UNITLOAD', items: unitloads }, { cat: 'MINILOAD', items: miniloads }].map(({ cat, items }) => (
          <div key={cat} className="card">
            <h4 className="font-medium text-gray-700 dark:text-gray-300 hc:text-white mb-3">{t(`enums.machineCategory.${cat}`)}</h4>
            {items.map(m => (
              <div key={m.id} className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-800 hc:border-gray-700 last:border-0">
                <div>
                  <span className="font-medium text-sm text-gray-800 dark:text-gray-200 hc:text-white">{m.model_code}</span>
                  {m.description && <span className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 ml-2">{m.description}</span>}
                </div>
                <button
                  onClick={() => { if (confirm(t('masterData.deleteConfirm', { name: m.model_code }))) deleteMutation.mutate(m.id) }}
                  className="text-red-400 hover:text-red-600 dark:text-red-500 dark:hover:text-red-400 hc:text-red-400 hc:hover:text-red-300 text-xs"
                >{t('common.delete')}</button>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

function LHDTab() {
  const qc = useQueryClient()
  const { t, i18n } = useTranslation()
  const [showForm, setShowForm] = useState(false)
  const { data: lhds = [] } = useQuery({ queryKey: ['lhds'], queryFn: masterApi.getLHDs })

  const [editingId, setEditingId] = useState<number | null>(null)
  const [editForm, setEditForm] = useState<{ name: string; name_en: string; name_es: string; name_lt: string; code: string; description: string } | null>(null)

  const createMutation = useMutation({
    mutationFn: masterApi.createLHD,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['lhds'] }); setShowForm(false) },
  })
  const updateMutation = useMutation({
    mutationFn: ({ id, d }: { id: number; d: Omit<LoadHandlingDevice, 'id'> }) => masterApi.updateLHD(id, d),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['lhds'] }); setEditingId(null) },
  })
  const deleteMutation = useMutation({
    mutationFn: masterApi.deleteLHD,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lhds'] }),
  })

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    createMutation.mutate({
      name: fd.get('name') as string,
      name_en: fd.get('name_en') as string || undefined,
      name_es: fd.get('name_es') as string || undefined,
      name_lt: fd.get('name_lt') as string || undefined,
      code: fd.get('code') as string || undefined,
    } as any)
  }

  function startEdit(l: LoadHandlingDevice) {
    setEditingId(l.id)
    setEditForm({ name: l.name, name_en: l.name_en ?? '', name_es: l.name_es ?? '', name_lt: l.name_lt ?? '', code: l.code ?? '', description: l.description ?? '' })
  }
  function saveEdit(id: number) {
    if (!editForm) return
    updateMutation.mutate({
      id,
      d: {
        name: editForm.name,
        name_en: editForm.name_en || undefined,
        name_es: editForm.name_es || undefined,
        name_lt: editForm.name_lt || undefined,
        code: editForm.code || undefined,
        description: editForm.description || undefined,
      },
    })
  }

  return (
    <div>
      <div className="flex justify-end mb-4">
        <button className="btn-primary" onClick={() => setShowForm(s => !s)}>{t('masterData.addLAM')}</button>
      </div>
      {showForm && (
        <div className="card mb-4">
          <form onSubmit={handleCreate} className="flex gap-4 items-end flex-wrap">
            <div className="flex-1">
              <label className="label">{t('masterData.nameDe')}</label>
              <input name="name" required className="input" />
            </div>
            <div className="flex-1">
              <label className="label">{t('masterData.nameEn')}</label>
              <input name="name_en" className="input" />
            </div>
            <div className="flex-1">
              <label className="label">{t('masterData.nameEs')}</label>
              <input name="name_es" className="input" />
            </div>
            <div className="flex-1">
              <label className="label">{t('masterData.nameLt')}</label>
              <input name="name_lt" className="input" />
            </div>
            <div>
              <label className="label">{t('masterData.lamCode')}</label>
              <input name="code" className="input" />
            </div>
            <button type="submit" className="btn-primary">{t('common.save')}</button>
            <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>{t('common.cancel')}</button>
          </form>
        </div>
      )}
      <div className="card">
        {lhds.map(l => editingId === l.id ? (
          <div key={l.id} className="flex gap-2 items-center py-2 border-b border-gray-100 dark:border-gray-800 hc:border-gray-700 last:border-0 flex-wrap">
            <input
              className="input text-sm flex-1"
              placeholder={t('masterData.nameDe')}
              value={editForm!.name}
              onChange={e => setEditForm({ ...editForm!, name: e.target.value })}
            />
            <input
              className="input text-sm flex-1"
              placeholder={t('masterData.nameEn')}
              value={editForm!.name_en}
              onChange={e => setEditForm({ ...editForm!, name_en: e.target.value })}
            />
            <input
              className="input text-sm flex-1"
              placeholder={t('masterData.nameEs')}
              value={editForm!.name_es}
              onChange={e => setEditForm({ ...editForm!, name_es: e.target.value })}
            />
            <input
              className="input text-sm flex-1"
              placeholder={t('masterData.nameLt')}
              value={editForm!.name_lt}
              onChange={e => setEditForm({ ...editForm!, name_lt: e.target.value })}
            />
            <input
              className="input text-sm w-24 font-mono"
              value={editForm!.code}
              onChange={e => setEditForm({ ...editForm!, code: e.target.value })}
            />
            <button className="btn-primary text-xs py-1" onClick={() => saveEdit(l.id)}>{t('common.save')}</button>
            <button className="btn-secondary text-xs py-1" onClick={() => setEditingId(null)}>{t('common.cancel')}</button>
          </div>
        ) : (
          <div key={l.id} className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-gray-800 hc:border-gray-700 last:border-0">
            <div>
              <span className="text-sm font-medium text-gray-800 dark:text-gray-200 hc:text-white">{localizedName(l, i18n.language)}</span>
              {l.code && <span className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 ml-2 font-mono">{l.code}</span>}
            </div>
            <div>
              <button className="text-xs text-blue-600 dark:text-blue-400 hc:text-blue-300 hover:underline mr-2" onClick={() => startEdit(l)}>{t('common.edit')}</button>
              <button
                onClick={() => { if (confirm(t('masterData.deleteConfirm', { name: l.name }))) deleteMutation.mutate(l.id) }}
                className="text-red-400 hover:text-red-600 dark:text-red-500 dark:hover:text-red-400 hc:text-red-400 hc:hover:text-red-300 text-xs"
              >{t('common.delete')}</button>
            </div>
          </div>
        ))}
        {lhds.length === 0 && <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('masterData.noLAM')}</p>}
      </div>
    </div>
  )
}

function DepartmentsTab() {
  const qc = useQueryClient()
  const { t, i18n } = useTranslation()
  const [showForm, setShowForm] = useState(false)
  const { data: depts = [] } = useQuery({ queryKey: ['departments'], queryFn: masterApi.getDepartments })

  const [editingId, setEditingId] = useState<number | null>(null)
  const [editForm, setEditForm] = useState<{ name: string; name_en: string; name_es: string; name_lt: string; code: number } | null>(null)

  const createMutation = useMutation({
    mutationFn: masterApi.createDepartment,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['departments'] }); setShowForm(false) },
  })
  const updateMutation = useMutation({
    mutationFn: ({ id, d }: { id: number; d: Omit<Department, 'id'> }) => masterApi.updateDepartment(id, d),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['departments'] }); setEditingId(null) },
  })

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    createMutation.mutate({
      name: fd.get('name') as string,
      name_en: fd.get('name_en') as string || undefined,
      name_es: fd.get('name_es') as string || undefined,
      name_lt: fd.get('name_lt') as string || undefined,
      code: Number(fd.get('code')),
    } as any)
  }

  function startEdit(d: Department) {
    setEditingId(d.id)
    setEditForm({ name: d.name, name_en: d.name_en ?? '', name_es: d.name_es ?? '', name_lt: d.name_lt ?? '', code: d.code })
  }
  function saveEdit(id: number) {
    if (!editForm) return
    updateMutation.mutate({
      id,
      d: {
        name: editForm.name,
        name_en: editForm.name_en || undefined,
        name_es: editForm.name_es || undefined,
        name_lt: editForm.name_lt || undefined,
        code: editForm.code,
      },
    })
  }

  return (
    <div>
      <div className="flex justify-end mb-4">
        <button className="btn-primary" onClick={() => setShowForm(s => !s)}>{t('masterData.addDepartment')}</button>
      </div>
      {showForm && (
        <div className="card mb-4">
          <form onSubmit={handleCreate} className="flex gap-4 items-end flex-wrap">
            <div><label className="label">{t('masterData.deptCode')}</label><input name="code" type="number" className="input w-24" /></div>
            <div className="flex-1"><label className="label">{t('masterData.nameDe')}</label><input name="name" required className="input" /></div>
            <div className="flex-1"><label className="label">{t('masterData.nameEn')}</label><input name="name_en" className="input" /></div>
            <div className="flex-1"><label className="label">{t('masterData.nameEs')}</label><input name="name_es" className="input" /></div>
            <div className="flex-1"><label className="label">{t('masterData.nameLt')}</label><input name="name_lt" className="input" /></div>
            <button type="submit" className="btn-primary">{t('common.save')}</button>
            <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>{t('common.cancel')}</button>
          </form>
        </div>
      )}
      <div className="card">
        {depts.map(d => editingId === d.id ? (
          <div key={d.id} className="flex gap-2 items-center py-2 border-b border-gray-100 dark:border-gray-800 hc:border-gray-700 last:border-0 flex-wrap">
            <input
              type="number"
              className="input text-sm w-20"
              value={editForm!.code}
              onChange={e => setEditForm({ ...editForm!, code: Number(e.target.value) })}
            />
            <input
              className="input text-sm flex-1"
              placeholder={t('masterData.nameDe')}
              value={editForm!.name}
              onChange={e => setEditForm({ ...editForm!, name: e.target.value })}
            />
            <input
              className="input text-sm flex-1"
              placeholder={t('masterData.nameEn')}
              value={editForm!.name_en}
              onChange={e => setEditForm({ ...editForm!, name_en: e.target.value })}
            />
            <input
              className="input text-sm flex-1"
              placeholder={t('masterData.nameEs')}
              value={editForm!.name_es}
              onChange={e => setEditForm({ ...editForm!, name_es: e.target.value })}
            />
            <input
              className="input text-sm flex-1"
              placeholder={t('masterData.nameLt')}
              value={editForm!.name_lt}
              onChange={e => setEditForm({ ...editForm!, name_lt: e.target.value })}
            />
            <button className="btn-primary text-xs py-1" onClick={() => saveEdit(d.id)}>{t('common.save')}</button>
            <button className="btn-secondary text-xs py-1" onClick={() => setEditingId(null)}>{t('common.cancel')}</button>
          </div>
        ) : (
          <div key={d.id} className="flex items-center gap-3 py-2 border-b border-gray-100 dark:border-gray-800 hc:border-gray-700 last:border-0">
            <span className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300 hc:bg-black hc:text-blue-300 hc:border hc:border-blue-400 text-xs font-bold flex items-center justify-center">{d.code}</span>
            <span className="text-sm text-gray-800 dark:text-gray-200 hc:text-white flex-1">{localizedName(d, i18n.language)}</span>
            <button className="text-xs text-blue-600 dark:text-blue-400 hc:text-blue-300 hover:underline" onClick={() => startEdit(d)}>{t('common.edit')}</button>
          </div>
        ))}
      </div>
    </div>
  )
}

function LocationsTab() {
  const qc = useQueryClient()
  const { t, i18n } = useTranslation()
  const [showForm, setShowForm] = useState(false)
  const { data: locations = [] } = useQuery({ queryKey: ['locations'], queryFn: masterApi.getLocations })

  const [editingId, setEditingId] = useState<number | null>(null)
  const [editForm, setEditForm] = useState<{ name: string; name_en: string; name_es: string; name_lt: string; country_code: string } | null>(null)

  const createMutation = useMutation({
    mutationFn: masterApi.createLocation,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['locations'] }); setShowForm(false) },
  })
  const updateMutation = useMutation({
    mutationFn: ({ id, d }: { id: number; d: Omit<Location, 'id'> }) => masterApi.updateLocation(id, d),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['locations'] }); setEditingId(null) },
  })

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    createMutation.mutate({
      name: fd.get('name') as string,
      name_en: fd.get('name_en') as string || undefined,
      name_es: fd.get('name_es') as string || undefined,
      name_lt: fd.get('name_lt') as string || undefined,
      country_code: fd.get('country_code') as string || undefined,
    } as any)
  }

  function startEdit(l: Location) {
    setEditingId(l.id)
    setEditForm({ name: l.name, name_en: l.name_en ?? '', name_es: l.name_es ?? '', name_lt: l.name_lt ?? '', country_code: l.country_code ?? '' })
  }
  function saveEdit(id: number) {
    if (!editForm) return
    updateMutation.mutate({
      id,
      d: {
        name: editForm.name,
        name_en: editForm.name_en || undefined,
        name_es: editForm.name_es || undefined,
        name_lt: editForm.name_lt || undefined,
        country_code: editForm.country_code || undefined,
      },
    })
  }

  return (
    <div>
      <div className="flex justify-end mb-4">
        <button className="btn-primary" onClick={() => setShowForm(s => !s)}>{t('masterData.addLocation')}</button>
      </div>
      {showForm && (
        <div className="card mb-4">
          <form onSubmit={handleCreate} className="flex gap-4 items-end flex-wrap">
            <div className="flex-1"><label className="label">{t('masterData.nameDe')}</label><input name="name" required className="input" /></div>
            <div className="flex-1"><label className="label">{t('masterData.nameEn')}</label><input name="name_en" className="input" /></div>
            <div className="flex-1"><label className="label">{t('masterData.nameEs')}</label><input name="name_es" className="input" /></div>
            <div className="flex-1"><label className="label">{t('masterData.nameLt')}</label><input name="name_lt" className="input" /></div>
            <div>
              <label className="label">{t('masterData.locationCountry')}</label>
              <input name="country_code" placeholder={t('masterData.locationCountryPlaceholder')} maxLength={5} className="input w-24" />
            </div>
            <button type="submit" className="btn-primary">{t('common.save')}</button>
            <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>{t('common.cancel')}</button>
          </form>
        </div>
      )}
      <div className="card">
        {locations.map(l => editingId === l.id ? (
          <div key={l.id} className="flex gap-2 items-center py-2 border-b border-gray-100 dark:border-gray-800 hc:border-gray-700 last:border-0 flex-wrap">
            <input
              className="input text-sm flex-1"
              placeholder={t('masterData.nameDe')}
              value={editForm!.name}
              onChange={e => setEditForm({ ...editForm!, name: e.target.value })}
            />
            <input
              className="input text-sm flex-1"
              placeholder={t('masterData.nameEn')}
              value={editForm!.name_en}
              onChange={e => setEditForm({ ...editForm!, name_en: e.target.value })}
            />
            <input
              className="input text-sm flex-1"
              placeholder={t('masterData.nameEs')}
              value={editForm!.name_es}
              onChange={e => setEditForm({ ...editForm!, name_es: e.target.value })}
            />
            <input
              className="input text-sm flex-1"
              placeholder={t('masterData.nameLt')}
              value={editForm!.name_lt}
              onChange={e => setEditForm({ ...editForm!, name_lt: e.target.value })}
            />
            <input
              className="input text-sm w-20"
              maxLength={5}
              value={editForm!.country_code}
              onChange={e => setEditForm({ ...editForm!, country_code: e.target.value })}
            />
            <button className="btn-primary text-xs py-1" onClick={() => saveEdit(l.id)}>{t('common.save')}</button>
            <button className="btn-secondary text-xs py-1" onClick={() => setEditingId(null)}>{t('common.cancel')}</button>
          </div>
        ) : (
          <div key={l.id} className="flex items-center gap-3 py-2 border-b border-gray-100 dark:border-gray-800 hc:border-gray-700 last:border-0">
            <span className="badge-blue">{l.country_code}</span>
            <span className="text-sm text-gray-800 dark:text-gray-200 hc:text-white flex-1">{localizedName(l, i18n.language)}</span>
            <button className="text-xs text-blue-600 dark:text-blue-400 hc:text-blue-300 hover:underline" onClick={() => startEdit(l)}>{t('common.edit')}</button>
          </div>
        ))}
        {locations.length === 0 && <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('masterData.noLocations')}</p>}
      </div>
    </div>
  )
}

const PSP_CATEGORY_GROUPS: Array<{ key: string; category: MachineCategory | null; labelKey: string }> = [
  { key: 'general', category: null, labelKey: 'masterData.pspGeneral' },
  { key: 'UNITLOAD', category: 'UNITLOAD', labelKey: 'enums.machineCategory.UNITLOAD' },
  { key: 'MINILOAD', category: 'MINILOAD', labelKey: 'enums.machineCategory.MINILOAD' },
]

function PSPTemplatesTab() {
  const qc = useQueryClient()
  const { t } = useTranslation()
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [rowForm, setRowForm] = useState<{ code_template: string; description: string; trade_id: string; sort_order: number } | null>(null)

  const { data: templates = [] } = useQuery({ queryKey: ['psp-templates'], queryFn: masterApi.getPSPTemplates })

  const createMutation = useMutation({
    mutationFn: masterApi.createPSPTemplate,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['psp-templates'] }); setShowForm(false) },
  })
  const updateMutation = useMutation({
    mutationFn: ({ id, d }: { id: number; d: Partial<Omit<PSPTemplate, 'id'>> }) => masterApi.updatePSPTemplate(id, d),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['psp-templates'] }); setEditingId(null) },
  })
  const deleteMutation = useMutation({
    mutationFn: masterApi.deletePSPTemplate,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['psp-templates'] }),
  })

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const category = fd.get('machine_category') as string
    createMutation.mutate({
      machine_category: category ? (category as MachineCategory) : null,
      code_template: fd.get('code_template') as string,
      description: fd.get('description') as string || undefined,
      trade_id: fd.get('trade_id') as string || undefined,
      sort_order: Number(fd.get('sort_order')) || 0,
    } as any)
  }

  function startEdit(tpl: PSPTemplate) {
    setEditingId(tpl.id)
    setRowForm({
      code_template: tpl.code_template,
      description: tpl.description ?? '',
      trade_id: tpl.trade_id ?? '',
      sort_order: tpl.sort_order,
    })
  }
  function saveRow(id: number) {
    if (!rowForm) return
    updateMutation.mutate({
      id,
      d: {
        code_template: rowForm.code_template,
        description: rowForm.description || undefined,
        trade_id: rowForm.trade_id || undefined,
        sort_order: rowForm.sort_order,
      },
    })
  }

  return (
    <div>
      <div className="flex justify-end mb-4">
        <button className="btn-primary" onClick={() => setShowForm(s => !s)}>{t('masterData.addPSPTemplate')}</button>
      </div>
      {showForm && (
        <div className="card mb-4">
          <form onSubmit={handleCreate} className="flex gap-3 items-end flex-wrap">
            <div>
              <label className="label">{t('masterData.category')}</label>
              <select name="machine_category" className="input">
                <option value="">{t('masterData.pspGeneral')}</option>
                <option value="UNITLOAD">{t('enums.machineCategory.UNITLOAD')}</option>
                <option value="MINILOAD">{t('enums.machineCategory.MINILOAD')}</option>
              </select>
            </div>
            <div>
              <label className="label">{t('masterData.pspCodeTemplate')}</label>
              <input name="code_template" required placeholder="{num}-20-350-440-100" className="input font-mono text-xs w-56" />
            </div>
            <div className="flex-1">
              <label className="label">{t('common.description')}</label>
              <input name="description" className="input" />
            </div>
            <div>
              <label className="label">{t('projects.pspTrade')}</label>
              <input name="trade_id" className="input w-20" />
            </div>
            <div>
              <label className="label">{t('masterData.pspSortOrder')}</label>
              <input name="sort_order" type="number" defaultValue={0} className="input w-20" />
            </div>
            <button type="submit" className="btn-primary">{t('common.save')}</button>
            <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>{t('common.cancel')}</button>
          </form>
          <p className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300 mt-2">{t('masterData.pspCodeTemplateHint')}</p>
        </div>
      )}
      <div className="space-y-4">
        {PSP_CATEGORY_GROUPS.map(g => {
          const items = templates.filter(tpl => tpl.machine_category === g.category)
            .sort((a, b) => a.sort_order - b.sort_order)
          if (items.length === 0) return null
          return (
            <div key={g.key} className="card">
              <h4 className="font-medium text-gray-700 dark:text-gray-300 hc:text-white mb-3">{t(g.labelKey)}</h4>
              <div className="space-y-1">
                {items.map(tpl => editingId === tpl.id ? (
                  <div key={tpl.id} className="flex gap-2 items-center py-1.5 border-b border-gray-100 dark:border-gray-800 hc:border-gray-700 last:border-0">
                    <input
                      className="input text-xs font-mono w-48"
                      value={rowForm!.code_template}
                      onChange={e => setRowForm({ ...rowForm!, code_template: e.target.value })}
                    />
                    <input
                      className="input text-xs flex-1"
                      value={rowForm!.description}
                      onChange={e => setRowForm({ ...rowForm!, description: e.target.value })}
                    />
                    <input
                      className="input text-xs w-16"
                      value={rowForm!.trade_id}
                      onChange={e => setRowForm({ ...rowForm!, trade_id: e.target.value })}
                    />
                    <input
                      className="input text-xs w-14"
                      type="number"
                      value={rowForm!.sort_order}
                      onChange={e => setRowForm({ ...rowForm!, sort_order: Number(e.target.value) })}
                    />
                    <button className="btn-primary text-xs py-1" onClick={() => saveRow(tpl.id)}>{t('common.save')}</button>
                    <button className="btn-secondary text-xs py-1" onClick={() => setEditingId(null)}>{t('common.cancel')}</button>
                  </div>
                ) : (
                  <div key={tpl.id} className="flex justify-between items-center py-1.5 border-b border-gray-100 dark:border-gray-800 hc:border-gray-700 last:border-0">
                    <code className="text-xs text-gray-700 bg-gray-100 dark:bg-gray-800 dark:text-gray-300 hc:bg-black hc:text-white hc:border hc:border-white px-2 py-0.5 rounded">{tpl.code_template}</code>
                    <span className="text-sm text-gray-600 dark:text-gray-400 hc:text-gray-200 flex-1 px-2 truncate">{tpl.description}</span>
                    <span className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300 w-12 text-center">{tpl.trade_id}</span>
                    <button className="text-xs text-blue-600 dark:text-blue-400 hc:text-blue-300 hover:underline mr-2" onClick={() => startEdit(tpl)}>{t('common.edit')}</button>
                    <button
                      onClick={() => { if (confirm(t('masterData.deleteConfirm', { name: tpl.code_template }))) deleteMutation.mutate(tpl.id) }}
                      className="text-red-400 hover:text-red-600 dark:text-red-500 dark:hover:text-red-400 hc:text-red-400 hc:hover:text-red-300 text-xs"
                    >{t('common.delete')}</button>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
        {templates.length === 0 && <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('masterData.noPSPTemplates')}</p>}
      </div>
    </div>
  )
}

function PlanningTab() {
  const qc = useQueryClient()
  const { t } = useTranslation()

  const { data: settings } = useQuery({ queryKey: ['planning-settings'], queryFn: masterApi.getPlanningSettings })
  const [form, setForm] = useState<PlanningSettings | null>(null)
  const active = form ?? settings ?? null
  if (!form && settings) setForm(settings)

  const saveMutation = useMutation({
    mutationFn: (d: PlanningSettings) => masterApi.updatePlanningSettings(d),
    onSuccess: data => { setForm(data); qc.invalidateQueries({ queryKey: ['planning-settings'] }) },
  })

  if (!active) return <div className="text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('common.loading')}</div>

  function update<K extends keyof PlanningSettings>(key: K, value: PlanningSettings[K]) {
    setForm({ ...active!, [key]: value })
  }

  return (
    <div className="card max-w-xl">
      <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-1">{t('planningSettings.title')}</h3>
      <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-300 mb-4">{t('planningSettings.hint')}</p>

      <div className="space-y-4">
        <div>
          <label className="label">{t('planningSettings.officeProductivity')}</label>
          <div className="flex items-center gap-2">
            <input
              type="number" min={1} max={100} step={1}
              value={active.office_productivity_pct}
              onChange={e => update('office_productivity_pct', Number(e.target.value))}
              className="input max-w-[8rem]"
            />
            <span className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-300">%</span>
          </div>
        </div>

        <div>
          <label className="label">{t('planningSettings.siteProductivity')}</label>
          <div className="flex items-center gap-2">
            <input
              type="number" min={1} max={100} step={1}
              value={active.site_productivity_pct}
              onChange={e => update('site_productivity_pct', Number(e.target.value))}
              className="input max-w-[8rem]"
            />
            <span className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-300">%</span>
          </div>
        </div>

        <div>
          <label className="label">{t('planningSettings.siteOvertimeQuota')}</label>
          <div className="flex items-center gap-2">
            <input
              type="number" min={0} max={100} step={1}
              value={active.site_overtime_quota_pct}
              onChange={e => update('site_overtime_quota_pct', Number(e.target.value))}
              className="input max-w-[8rem]"
            />
            <span className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-300">%</span>
          </div>
          <p className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300 mt-1">{t('planningSettings.siteOvertimeQuotaHint')}</p>
        </div>

        <div>
          <label className="label">{t('planningSettings.maxDailyHoursOvertime')}</label>
          <div className="flex items-center gap-2">
            <input
              type="number" min={1} max={24} step={0.5}
              value={active.max_daily_hours_overtime}
              onChange={e => update('max_daily_hours_overtime', Number(e.target.value))}
              className="input max-w-[8rem]"
            />
            <span className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-300">h</span>
          </div>
          <p className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300 mt-1">{t('planningSettings.maxDailyHoursOvertimeHint')}</p>
        </div>
      </div>

      <div className="mt-6 flex items-center gap-3">
        <button className="btn-primary" onClick={() => saveMutation.mutate(active)} disabled={saveMutation.isPending}>
          {saveMutation.isPending ? t('common.saving') : t('common.save')}
        </button>
        {saveMutation.isSuccess && (
          <span className="text-sm text-green-600 dark:text-green-400 hc:text-green-400">✓ {t('common.saved')}</span>
        )}
      </div>
    </div>
  )
}

function HolidaysTab() {
  const qc = useQueryClient()
  const { t } = useTranslation()
  const [countryFilter, setCountryFilter] = useState<EmployeeCountry | ''>('')
  const [showForm, setShowForm] = useState(false)

  const [importCountry, setImportCountry] = useState<EmployeeCountry>('DE')
  const [importState, setImportState] = useState('')
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const { data: holidays = [], isLoading } = useQuery({
    queryKey: ['holidays', countryFilter],
    queryFn: () => holidayApi.list(countryFilter ? { country_code: countryFilter } : undefined),
  })

  const createMutation = useMutation({
    mutationFn: holidayApi.create,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['holidays'] }); setShowForm(false) },
  })
  const deleteMutation = useMutation({
    mutationFn: holidayApi.delete,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['holidays'] }),
  })
  const importMutation = useMutation({
    mutationFn: () => holidayApi.importIcs(importCountry, importState || undefined, importFile!),
    onSuccess: result => {
      qc.invalidateQueries({ queryKey: ['holidays'] })
      setImportMsg({ ok: true, text: t('masterData.icsImportSuccess', { added: result.added, total: result.total }) })
      setImportFile(null)
    },
    onError: (err: any) => {
      setImportMsg({ ok: false, text: err?.response?.data?.detail || t('masterData.icsImportError') })
    },
  })

  function handleImport(e: React.FormEvent) {
    e.preventDefault()
    setImportMsg(null)
    if (!importCountry || !importFile) return
    importMutation.mutate()
  }

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    createMutation.mutate({
      country_code: fd.get('country_code') as string,
      state_code: (fd.get('state_code') as string) || undefined,
      name: fd.get('name') as string,
      date: fd.get('date') as string,
    } as any)
    e.currentTarget.reset()
  }

  const sorted = [...holidays].sort((a, b) => a.date.localeCompare(b.date))

  return (
    <div>
      <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200 mb-4">{t('masterData.holidaysHint')}</p>

      <div className="card mb-4">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-1">{t('masterData.icsImportTitle')}</h3>
        <p className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 mb-3">{t('masterData.icsImportHint')}</p>
        <form onSubmit={handleImport} className="flex gap-4 items-end flex-wrap">
          <div>
            <label className="label">{t('employees.country')}</label>
            <select
              value={importCountry}
              onChange={e => setImportCountry(e.target.value as EmployeeCountry)}
              required
              className="input"
            >
              {EMPLOYEE_COUNTRIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">{t('employees.germanState')}</label>
            {importCountry === 'DE' ? (
              <select value={importState} onChange={e => setImportState(e.target.value)} className="input">
                <option value="">– {t('masterData.allStates')} –</option>
                {GERMAN_STATES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            ) : (
              <input
                value={importState}
                onChange={e => setImportState(e.target.value)}
                placeholder={t('masterData.regionOptional')}
                className="input"
              />
            )}
          </div>
          <div className="flex-1 min-w-48">
            <label className="label">{t('masterData.icsFile')}</label>
            <input
              type="file"
              accept=".ics,text/calendar"
              onChange={e => setImportFile(e.target.files?.[0] ?? null)}
              required
              className="input py-1.5"
            />
          </div>
          <button type="submit" className="btn-primary" disabled={importMutation.isPending || !importCountry || !importFile}>
            {importMutation.isPending ? t('common.saving') : t('masterData.icsImportButton')}
          </button>
        </form>
        {importMsg && (
          <p className={`mt-2 text-sm ${importMsg.ok ? 'text-green-600 dark:text-green-400 hc:text-green-400' : 'text-red-600 dark:text-red-400 hc:text-red-400'}`}>
            {importMsg.ok ? '✓' : '⚠'} {importMsg.text}
          </p>
        )}
      </div>

      <div className="flex justify-between items-end mb-4 flex-wrap gap-3">
        <div>
          <label className="label">{t('employees.country')}</label>
          <select value={countryFilter} onChange={e => setCountryFilter(e.target.value as EmployeeCountry | '')} className="input text-sm w-auto">
            <option value="">– {t('masterData.allCountries')} –</option>
            {EMPLOYEE_COUNTRIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>
        <button className="btn-primary" onClick={() => setShowForm(s => !s)}>{t('masterData.addHoliday')}</button>
      </div>

      {showForm && (
        <div className="card mb-4">
          <form onSubmit={handleCreate} className="flex gap-4 items-end flex-wrap">
            <div>
              <label className="label">{t('employees.country')}</label>
              <select name="country_code" defaultValue="DE" required className="input">
                {EMPLOYEE_COUNTRIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label className="label">{t('employees.germanState')}</label>
              <input name="state_code" placeholder={t('masterData.regionOptional')} className="input" />
            </div>
            <div className="flex-1 min-w-40">
              <label className="label">{t('masterData.holidayName')}</label>
              <input name="name" required placeholder={t('masterData.holidayNamePlaceholder')} className="input" />
            </div>
            <div>
              <label className="label">{t('masterData.holidayDate')}</label>
              <input name="date" type="date" required className="input" />
            </div>
            <button type="submit" className="btn-primary" disabled={createMutation.isPending}>
              {createMutation.isPending ? t('common.saving') : t('common.save')}
            </button>
          </form>
          {createMutation.isError && (
            <p className="mt-2 text-sm text-red-600 dark:text-red-400 hc:text-red-400">{t('common.errorSave')}</p>
          )}
        </div>
      )}

      {isLoading ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('common.loading')}</p>
      ) : sorted.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('masterData.noHolidays')}</p>
      ) : (
        <div className="card p-0 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-800 hc:bg-black border-b border-gray-200 dark:border-gray-700 hc:border-b-2 hc:border-white">
              <tr>
                <th className="text-left px-4 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('employees.country')}</th>
                <th className="text-left px-4 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('employees.germanState')}</th>
                <th className="text-left px-4 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('masterData.holidayName')}</th>
                <th className="text-left px-4 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('masterData.holidayDate')}</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {sorted.map(h => (
                <tr key={h.id} className="hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800">
                  <td className="px-4 py-2 text-gray-800 dark:text-gray-200 hc:text-white">{EMPLOYEE_COUNTRIES.find(c => c.value === h.country_code)?.label ?? h.country_code}</td>
                  <td className="px-4 py-2 text-gray-800 dark:text-gray-200 hc:text-white">{h.state_code ? (GERMAN_STATES.find(s => s.value === h.state_code)?.label ?? h.state_code) : '–'}</td>
                  <td className="px-4 py-2 text-gray-800 dark:text-gray-200 hc:text-white">{h.name}</td>
                  <td className="px-4 py-2 text-gray-600 dark:text-gray-400 hc:text-gray-200 text-xs">
                    {format(new Date(h.date), 'dd.MM.yyyy')}
                  </td>
                  <td className="px-4 py-2 text-right">
                    <button
                      onClick={() => { if (confirm(t('masterData.deleteHolidayConfirm'))) deleteMutation.mutate(h.id) }}
                      className="text-red-600 dark:text-red-400 hc:text-red-400 hover:underline text-xs"
                    >
                      {t('common.delete')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function SchoolHolidaysTab() {
  const qc = useQueryClient()
  const { t } = useTranslation()
  const [countryFilter, setCountryFilter] = useState<EmployeeCountry | ''>('')
  const [stateFilter, setStateFilter] = useState<GermanState | ''>('')
  const [showForm, setShowForm] = useState(false)

  const [importCountry, setImportCountry] = useState<EmployeeCountry>('DE')
  const [importState, setImportState] = useState('')
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const { data: holidays = [], isLoading } = useQuery({
    queryKey: ['school-holidays', countryFilter, stateFilter],
    queryFn: () => schoolHolidayApi.list({
      ...(countryFilter ? { country_code: countryFilter } : {}),
      ...(stateFilter ? { state_code: stateFilter } : {}),
    }),
  })

  const createMutation = useMutation({
    mutationFn: schoolHolidayApi.create,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['school-holidays'] }); setShowForm(false) },
  })
  const deleteMutation = useMutation({
    mutationFn: schoolHolidayApi.delete,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['school-holidays'] }),
  })
  const importMutation = useMutation({
    mutationFn: () => schoolHolidayApi.importIcs(importCountry, importState || undefined, importFile!),
    onSuccess: result => {
      qc.invalidateQueries({ queryKey: ['school-holidays'] })
      setImportMsg({ ok: true, text: t('masterData.icsImportSuccess', { added: result.added, total: result.total }) })
      setImportFile(null)
    },
    onError: (err: any) => {
      setImportMsg({ ok: false, text: err?.response?.data?.detail || t('masterData.icsImportError') })
    },
  })

  function handleImport(e: React.FormEvent) {
    e.preventDefault()
    setImportMsg(null)
    if (!importCountry || !importFile) return
    importMutation.mutate()
  }

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    createMutation.mutate({
      country_code: fd.get('country_code') as EmployeeCountry,
      state_code: (fd.get('state_code') as string) || undefined,
      name: fd.get('name') as string,
      start_date: fd.get('start_date') as string,
      end_date: fd.get('end_date') as string,
    } as any)
    e.currentTarget.reset()
  }

  const sorted = [...holidays].sort((a, b) => a.start_date.localeCompare(b.start_date))

  return (
    <div>
      <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200 mb-4">{t('masterData.schoolHolidaysHint')}</p>

      <div className="card mb-4">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-1">{t('masterData.icsImportTitle')}</h3>
        <p className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 mb-3">{t('masterData.icsImportHint')}</p>
        <form onSubmit={handleImport} className="flex gap-4 items-end flex-wrap">
          <div>
            <label className="label">{t('employees.country')}</label>
            <select
              value={importCountry}
              onChange={e => setImportCountry(e.target.value as EmployeeCountry)}
              required
              className="input"
            >
              {EMPLOYEE_COUNTRIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">{t('employees.germanState')}</label>
            {importCountry === 'DE' ? (
              <select value={importState} onChange={e => setImportState(e.target.value)} className="input">
                <option value="">– {t('masterData.allStates')} –</option>
                {GERMAN_STATES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            ) : (
              <input
                value={importState}
                onChange={e => setImportState(e.target.value)}
                placeholder={t('masterData.regionOptional')}
                className="input"
              />
            )}
          </div>
          <div className="flex-1 min-w-48">
            <label className="label">{t('masterData.icsFile')}</label>
            <input
              type="file"
              accept=".ics,text/calendar"
              onChange={e => setImportFile(e.target.files?.[0] ?? null)}
              required
              className="input py-1.5"
            />
          </div>
          <button type="submit" className="btn-primary" disabled={importMutation.isPending || !importCountry || !importFile}>
            {importMutation.isPending ? t('common.saving') : t('masterData.icsImportButton')}
          </button>
        </form>
        {importMsg && (
          <p className={`mt-2 text-sm ${importMsg.ok ? 'text-green-600 dark:text-green-400 hc:text-green-400' : 'text-red-600 dark:text-red-400 hc:text-red-400'}`}>
            {importMsg.ok ? '✓' : '⚠'} {importMsg.text}
          </p>
        )}
      </div>

      <div className="flex justify-between items-end mb-4 flex-wrap gap-3">
        <div className="flex gap-3 flex-wrap">
          <div>
            <label className="label">{t('employees.country')}</label>
            <select value={countryFilter} onChange={e => setCountryFilter(e.target.value as EmployeeCountry | '')} className="input text-sm w-auto">
              <option value="">– {t('masterData.allCountries')} –</option>
              {EMPLOYEE_COUNTRIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">{t('employees.germanState')}</label>
            <select value={stateFilter} onChange={e => setStateFilter(e.target.value as GermanState | '')} className="input text-sm w-auto">
              <option value="">– {t('masterData.allStates')} –</option>
              {GERMAN_STATES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
        </div>
        <button className="btn-primary" onClick={() => setShowForm(s => !s)}>{t('masterData.addSchoolHoliday')}</button>
      </div>

      {showForm && (
        <div className="card mb-4">
          <form onSubmit={handleCreate} className="flex gap-4 items-end flex-wrap">
            <div>
              <label className="label">{t('employees.country')}</label>
              <select name="country_code" defaultValue="DE" required className="input">
                {EMPLOYEE_COUNTRIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label className="label">{t('employees.germanState')}</label>
              <input name="state_code" placeholder={t('masterData.regionOptional')} className="input" />
            </div>
            <div className="flex-1 min-w-40">
              <label className="label">{t('masterData.schoolHolidayName')}</label>
              <input name="name" required placeholder={t('masterData.schoolHolidayNamePlaceholder')} className="input" />
            </div>
            <div>
              <label className="label">{t('common.from')}</label>
              <input name="start_date" type="date" required className="input" />
            </div>
            <div>
              <label className="label">{t('common.to')}</label>
              <input name="end_date" type="date" required className="input" />
            </div>
            <button type="submit" className="btn-primary" disabled={createMutation.isPending}>
              {createMutation.isPending ? t('common.saving') : t('common.save')}
            </button>
          </form>
          {createMutation.isError && (
            <p className="mt-2 text-sm text-red-600 dark:text-red-400 hc:text-red-400">{t('common.errorSave')}</p>
          )}
        </div>
      )}

      {isLoading ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('common.loading')}</p>
      ) : sorted.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('masterData.noSchoolHolidays')}</p>
      ) : (
        <div className="card p-0 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-800 hc:bg-black border-b border-gray-200 dark:border-gray-700 hc:border-b-2 hc:border-white">
              <tr>
                <th className="text-left px-4 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('employees.country')}</th>
                <th className="text-left px-4 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('employees.germanState')}</th>
                <th className="text-left px-4 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('masterData.schoolHolidayName')}</th>
                <th className="text-left px-4 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('common.from')} / {t('common.to')}</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {sorted.map(h => (
                <tr key={h.id} className="hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800">
                  <td className="px-4 py-2 text-gray-800 dark:text-gray-200 hc:text-white">{EMPLOYEE_COUNTRIES.find(c => c.value === h.country_code)?.label ?? h.country_code}</td>
                  <td className="px-4 py-2 text-gray-800 dark:text-gray-200 hc:text-white">{h.state_code ? (GERMAN_STATES.find(s => s.value === h.state_code)?.label ?? h.state_code) : '–'}</td>
                  <td className="px-4 py-2 text-gray-800 dark:text-gray-200 hc:text-white">{h.name}</td>
                  <td className="px-4 py-2 text-gray-600 dark:text-gray-400 hc:text-gray-200 text-xs">
                    {format(new Date(h.start_date), 'dd.MM.yyyy')} – {format(new Date(h.end_date), 'dd.MM.yyyy')}
                  </td>
                  <td className="px-4 py-2 text-right">
                    <button
                      onClick={() => { if (confirm(t('masterData.deleteSchoolHolidayConfirm'))) deleteMutation.mutate(h.id) }}
                      className="text-red-600 dark:text-red-400 hc:text-red-400 hover:underline text-xs"
                    >
                      {t('common.delete')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

const WEEKDAY_KEYS = ['weekday0', 'weekday1', 'weekday2', 'weekday3', 'weekday4', 'weekday5', 'weekday6'] as const

function BackupTab() {
  const qc = useQueryClient()
  const { t } = useTranslation()

  const { data: settings } = useQuery({ queryKey: ['backup-settings'], queryFn: backupApi.getSettings })
  const { data: backups = [] } = useQuery({ queryKey: ['backup-list'], queryFn: backupApi.list })

  const [form, setForm] = useState<BackupSettings | null>(null)
  const active = form ?? settings ?? null

  if (!form && settings) setForm(settings)

  const [folderTestMsg, setFolderTestMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [restoreMsg, setRestoreMsg] = useState<string | null>(null)
  const [uploadFile, setUploadFile] = useState<File | null>(null)

  const testFolderMutation = useMutation({
    mutationFn: (folder: string) => backupApi.testFolder(folder),
    onSuccess: () => setFolderTestMsg({ ok: true, text: t('backup.testOk') }),
    onError: (err: any) => setFolderTestMsg({ ok: false, text: err?.response?.data?.detail || t('backup.testError') }),
  })

  const saveMutation = useMutation({
    mutationFn: (d: BackupSettings) => backupApi.updateSettings(d),
    onSuccess: data => { setForm(data); qc.invalidateQueries({ queryKey: ['backup-settings'] }) },
  })

  const runNowMutation = useMutation({
    mutationFn: backupApi.runNow,
    onSuccess: data => {
      setForm(data)
      qc.invalidateQueries({ queryKey: ['backup-settings'] })
      qc.invalidateQueries({ queryKey: ['backup-list'] })
    },
  })

  function afterRestoreSuccess() {
    setRestoreMsg(t('backup.restoreSuccess'))
    qc.clear()
    setTimeout(() => window.location.reload(), 1500)
  }

  const restoreExistingMutation = useMutation({
    mutationFn: (filename: string) => backupApi.restoreExisting(filename),
    onSuccess: afterRestoreSuccess,
    onError: (err: any) => setRestoreMsg(err?.response?.data?.detail || t('backup.restoreError')),
  })

  const restoreUploadMutation = useMutation({
    mutationFn: (file: File) => backupApi.restoreUpload(file),
    onSuccess: afterRestoreSuccess,
    onError: (err: any) => setRestoreMsg(err?.response?.data?.detail || t('backup.restoreError')),
  })

  if (!active) return <div className="text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('common.loading')}</div>

  function update<K extends keyof BackupSettings>(key: K, value: BackupSettings[K]) {
    setForm({ ...active!, [key]: value })
    setFolderTestMsg(null)
  }

  function formatSize(bytes: number) {
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  return (
    <div className="space-y-6">
      <div className="card">
        <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-4">{t('masterData.tabBackup')}</h3>
        <div className="space-y-4 max-w-xl">
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={active.enabled}
              onChange={e => update('enabled', e.target.checked)}
              className="accent-blue-600"
            />
            {t('backup.enabled')}
          </label>

          <div>
            <label className="label">{t('backup.folderLabel')}</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={active.folder_path ?? ''}
                onChange={e => update('folder_path', e.target.value)}
                placeholder={t('backup.folderPlaceholder')}
                className="input flex-1"
              />
              <button
                type="button"
                className="btn-secondary shrink-0"
                onClick={() => active.folder_path && testFolderMutation.mutate(active.folder_path)}
                disabled={!active.folder_path || testFolderMutation.isPending}
              >
                {t('backup.testButton')}
              </button>
            </div>
            {folderTestMsg && (
              <p className={`text-xs mt-1 ${folderTestMsg.ok ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400 hc:text-red-400'}`}>
                {folderTestMsg.text}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{t('backup.frequencyLabel')}</label>
              <select
                className="input"
                value={active.frequency}
                onChange={e => update('frequency', e.target.value as BackupFrequency)}
              >
                <option value="DAILY">{t('backup.frequencyDaily')}</option>
                <option value="WEEKLY">{t('backup.frequencyWeekly')}</option>
                <option value="MONTHLY">{t('backup.frequencyMonthly')}</option>
              </select>
            </div>
            <div>
              <label className="label">{t('backup.timeLabel')}</label>
              <input
                type="time"
                className="input"
                value={active.time_of_day}
                onChange={e => update('time_of_day', e.target.value)}
              />
            </div>
          </div>

          {active.frequency === 'WEEKLY' && (
            <div>
              <label className="label">{t('backup.weekdayLabel')}</label>
              <select
                className="input"
                value={active.weekday}
                onChange={e => update('weekday', Number(e.target.value))}
              >
                {WEEKDAY_KEYS.map((key, i) => (
                  <option key={key} value={i}>{t(`backup.${key}`)}</option>
                ))}
              </select>
            </div>
          )}

          {active.frequency === 'MONTHLY' && (
            <div>
              <label className="label">{t('backup.dayOfMonthLabel')}</label>
              <input
                type="number"
                min={1}
                max={28}
                className="input w-24"
                value={active.day_of_month}
                onChange={e => update('day_of_month', Number(e.target.value))}
              />
            </div>
          )}

          <div className="flex gap-2 pt-2">
            <button
              className="btn-primary"
              onClick={() => saveMutation.mutate(active)}
              disabled={saveMutation.isPending}
            >
              {saveMutation.isPending ? t('common.saving') : t('common.save')}
            </button>
            <button
              className="btn-secondary"
              onClick={() => runNowMutation.mutate()}
              disabled={runNowMutation.isPending || !active.folder_path}
            >
              {runNowMutation.isPending ? t('backup.runningNow') : t('backup.runNow')}
            </button>
          </div>

          <div className="text-xs text-gray-500 dark:text-gray-400 hc:text-gray-300 pt-2 border-t border-gray-100 dark:border-gray-800">
            {active.last_run_at ? (
              <>
                {t('backup.lastRun')}: {format(new Date(active.last_run_at), 'dd.MM.yyyy HH:mm')}
                {' — '}
                <span className={active.last_run_status === 'ERROR' ? 'text-red-600 dark:text-red-400 hc:text-red-400' : 'text-green-600 dark:text-green-400'}>
                  {active.last_run_status === 'ERROR' ? t('backup.statusError') : t('backup.statusOk')}
                </span>
                {active.last_run_message && ` (${active.last_run_message})`}
              </>
            ) : t('backup.lastRunNever')}
          </div>
        </div>
      </div>

      <div className="card">
        <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-4">{t('backup.existingTitle')}</h3>
        {backups.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400 hc:text-gray-200">{t('backup.noBackups')}</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-800 hc:bg-black border-b border-gray-200 dark:border-gray-700 hc:border-b-2 hc:border-white">
              <tr>
                <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('backup.colFilename')}</th>
                <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('backup.colSize')}</th>
                <th className="text-left px-3 py-2 font-medium text-gray-700 dark:text-gray-300 hc:text-white">{t('backup.colDate')}</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {backups.map(b => (
                <tr key={b.filename} className="hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-800">
                  <td className="px-3 py-2 font-mono text-xs text-gray-800 dark:text-gray-200 hc:text-white">{b.filename}</td>
                  <td className="px-3 py-2 text-gray-600 dark:text-gray-400 hc:text-gray-200">{formatSize(b.size_bytes)}</td>
                  <td className="px-3 py-2 text-gray-600 dark:text-gray-400 hc:text-gray-200 text-xs">{format(new Date(b.created_at), 'dd.MM.yyyy HH:mm')}</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      className="text-red-500 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 hc:text-red-400 hc:hover:text-red-300 text-xs"
                      onClick={() => { if (confirm(t('backup.restoreConfirm'))) restoreExistingMutation.mutate(b.filename) }}
                      disabled={restoreExistingMutation.isPending}
                    >
                      {t('backup.restore')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h3 className="font-semibold text-gray-900 dark:text-gray-100 hc:text-white mb-2">{t('backup.uploadTitle')}</h3>
        <p className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300 mb-3">{t('backup.uploadHint')}</p>
        <div className="flex items-center gap-3">
          <input
            type="file"
            accept=".db"
            onChange={e => setUploadFile(e.target.files?.[0] ?? null)}
            className="text-sm text-gray-700 dark:text-gray-300 hc:text-white"
          />
          <button
            className="btn-secondary shrink-0"
            disabled={!uploadFile || restoreUploadMutation.isPending}
            onClick={() => {
              if (uploadFile && confirm(t('backup.restoreConfirm'))) restoreUploadMutation.mutate(uploadFile)
            }}
          >
            {t('backup.uploadButton')}
          </button>
        </div>
        {restoreMsg && (
          <p className="text-sm mt-3 text-gray-700 dark:text-gray-300 hc:text-white">{restoreMsg}</p>
        )}
      </div>
    </div>
  )
}
