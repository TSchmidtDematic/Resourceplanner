import {
  BuildingOffice2Icon, CalendarDaysIcon, ChartBarIcon, Cog6ToothIcon, DocumentChartBarIcon, SunIcon,
  UsersIcon, WrenchScrewdriverIcon,
} from '@heroicons/react/24/outline'

// Auch von App.tsx verwendet (RequireRole), damit Navigation und Routen-Zugriff
// nicht auseinanderlaufen können.
export const ALL_NAV = [
  { to: '/',                key: 'dashboard',       icon: ChartBarIcon, roles: ['ADMIN', 'PLANNER', 'RESOURCE'] },
  { to: '/disposition',     key: 'disposition',     icon: CalendarDaysIcon, roles: ['ADMIN', 'PLANNER', 'RESOURCE'] },
  { to: '/vacation-planner',key: 'vacationPlanner', icon: SunIcon, roles: ['ADMIN', 'PLANNER', 'RESOURCE'] },
  { to: '/employees',       key: 'employees',       icon: UsersIcon, roles: ['ADMIN', 'PLANNER'] },
  { to: '/projects',        key: 'projects',        icon: BuildingOffice2Icon, roles: ['ADMIN', 'PLANNER', 'RESOURCE'] },
  { to: '/equipment',       key: 'equipment',       icon: WrenchScrewdriverIcon, roles: ['ADMIN', 'PLANNER', 'RESOURCE'] },
  { to: '/reports',         key: 'reports',         icon: DocumentChartBarIcon, roles: ['ADMIN', 'PLANNER'] },
  { to: '/master',          key: 'masterData',      icon: Cog6ToothIcon, roles: ['ADMIN'] },
] as const
