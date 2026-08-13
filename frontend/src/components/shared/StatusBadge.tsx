import { useTranslation } from 'react-i18next'
import type { ProjectStatus, EquipmentStatus, VisaStatus, BookingType } from '../../types'

const PROJECT_STATUS_CLS: Record<ProjectStatus, string> = {
  PLANNING:  'badge-blue',
  ACTIVE:    'badge-green',
  ON_HOLD:   'badge-yellow',
  COMPLETED: 'badge-gray',
  CANCELLED: 'badge-red',
}

const EQUIPMENT_STATUS_CLS: Record<EquipmentStatus, string> = {
  OK:            'badge-green',
  IN_USE:        'badge-blue',
  DEFECT:        'badge-red',
  IN_INSPECTION: 'badge-yellow',
  RETIRED:       'badge-gray',
}

const VISA_STATUS_CLS: Record<VisaStatus, string> = {
  VALID:         'badge-green',
  EXPIRING_SOON: 'badge-yellow',
  EXPIRED:       'badge-red',
  PENDING:       'badge-blue',
}

const BOOKING_TYPE_CLS: Record<BookingType, string> = {
  SOFT: 'badge-yellow',
  HARD: 'badge-green',
}

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  const { t } = useTranslation()
  return <span className={PROJECT_STATUS_CLS[status]}>{t(`enums.projectStatus.${status}`)}</span>
}

export function EquipmentStatusBadge({ status }: { status: EquipmentStatus }) {
  const { t } = useTranslation()
  return <span className={EQUIPMENT_STATUS_CLS[status]}>{t(`enums.equipmentStatus.${status}`)}</span>
}

export function VisaStatusBadge({ status }: { status: VisaStatus }) {
  const { t } = useTranslation()
  return <span className={VISA_STATUS_CLS[status]}>{t(`enums.visaStatus.${status}`)}</span>
}

export function BookingTypeBadge({ type }: { type: BookingType }) {
  const { t } = useTranslation()
  return <span className={BOOKING_TYPE_CLS[type]}>{t(`enums.bookingType.${type}`)}</span>
}
