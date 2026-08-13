import type { ProjectStatus, EquipmentStatus, VisaStatus, BookingType } from '../../types'

const PROJECT_STATUS_MAP: Record<ProjectStatus, { label: string; cls: string }> = {
  PLANNING:  { label: 'Planung',      cls: 'badge-blue'   },
  ACTIVE:    { label: 'Aktiv',        cls: 'badge-green'  },
  ON_HOLD:   { label: 'Pausiert',     cls: 'badge-yellow' },
  COMPLETED: { label: 'Abgeschlossen',cls: 'badge-gray'   },
  CANCELLED: { label: 'Abgebrochen',  cls: 'badge-red'    },
}

const EQUIPMENT_STATUS_MAP: Record<EquipmentStatus, { label: string; cls: string }> = {
  OK:            { label: 'Verfügbar',  cls: 'badge-green'  },
  IN_USE:        { label: 'In Benutzung',cls: 'badge-blue'  },
  DEFECT:        { label: 'Defekt',     cls: 'badge-red'    },
  IN_INSPECTION: { label: 'In Prüfung', cls: 'badge-yellow' },
  RETIRED:       { label: 'Ausgemustert',cls: 'badge-gray'  },
}

const VISA_STATUS_MAP: Record<VisaStatus, { label: string; cls: string }> = {
  VALID:          { label: 'Gültig',       cls: 'badge-green'  },
  EXPIRING_SOON:  { label: 'Läuft bald ab',cls: 'badge-yellow' },
  EXPIRED:        { label: 'Abgelaufen',   cls: 'badge-red'    },
  PENDING:        { label: 'Beantragt',    cls: 'badge-blue'   },
}

const BOOKING_TYPE_MAP: Record<BookingType, { label: string; cls: string }> = {
  SOFT: { label: 'Soft-Booking', cls: 'badge-yellow' },
  HARD: { label: 'Hard-Booking', cls: 'badge-green'  },
}

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  const { label, cls } = PROJECT_STATUS_MAP[status]
  return <span className={cls}>{label}</span>
}

export function EquipmentStatusBadge({ status }: { status: EquipmentStatus }) {
  const { label, cls } = EQUIPMENT_STATUS_MAP[status]
  return <span className={cls}>{label}</span>
}

export function VisaStatusBadge({ status }: { status: VisaStatus }) {
  const { label, cls } = VISA_STATUS_MAP[status]
  return <span className={cls}>{label}</span>
}

export function BookingTypeBadge({ type }: { type: BookingType }) {
  const { label, cls } = BOOKING_TYPE_MAP[type]
  return <span className={cls}>{label}</span>
}
