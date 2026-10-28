import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../contexts/AuthContext'
import { useTheme, type Theme } from '../../contexts/ThemeContext'
import ChangePasswordModal from './ChangePasswordModal'
import type { UserRole } from '../../types'

const THEME_OPTIONS: { value: Theme; icon: string; labelKey: string }[] = [
  { value: 'light', icon: '☀️', labelKey: 'nav.themeLight' },
  { value: 'dark',  icon: '🌙', labelKey: 'nav.themeDark' },
  { value: 'hc',    icon: '◐', labelKey: 'nav.themeHighContrast' },
]

// Auch von App.tsx verwendet (RequireRole), damit Navigation und Routen-Zugriff
// nicht auseinanderlaufen können.
export const ALL_NAV = [
  { to: '/',                key: 'dashboard',       icon: '📊', roles: ['ADMIN', 'PLANNER', 'RESOURCE'] },
  { to: '/disposition',     key: 'disposition',     icon: '📅', roles: ['ADMIN', 'PLANNER', 'RESOURCE'] },
  { to: '/vacation-planner',key: 'vacationPlanner', icon: '🏖️', roles: ['ADMIN', 'PLANNER', 'RESOURCE'] },
  { to: '/employees',       key: 'employees',       icon: '👷', roles: ['ADMIN', 'PLANNER'] },
  { to: '/projects',        key: 'projects',        icon: '🏗️', roles: ['ADMIN', 'PLANNER', 'RESOURCE'] },
  { to: '/equipment',       key: 'equipment',       icon: '🔧', roles: ['ADMIN', 'PLANNER', 'RESOURCE'] },
  { to: '/reports',         key: 'reports',         icon: '📑', roles: ['ADMIN', 'PLANNER'] },
  { to: '/master',          key: 'masterData',      icon: '⚙️', roles: ['ADMIN'] },
] as const

const ROLE_COLORS: Record<UserRole, string> = {
  ADMIN:    'bg-red-900/60 text-red-200',
  PLANNER:  'bg-blue-900/60 text-blue-200',
  RESOURCE: 'bg-gray-700 text-gray-300',
}

export default function Sidebar() {
  const { user, logout } = useAuth()
  const { t, i18n } = useTranslation()
  const { theme, setTheme } = useTheme()
  const [pwModalOpen, setPwModalOpen] = useState(false)

  const navItems = ALL_NAV.filter(
    item => !user || item.roles.includes(user.role as any)
  )

  return (
    <aside className="w-64 min-h-screen bg-gray-900 text-white flex flex-col hc:border-r-2 hc:border-white">
      <div className="px-6 py-5 border-b-4 border-dematic-gold hc:border-b-2 hc:border-white">
        <h1 className="text-lg font-bold text-white">Resource Planner</h1>
        <p className="text-xs text-gray-400 hc:text-gray-200 mt-0.5">{t('nav.subtitle')}</p>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1">
        {navItems.map(item => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-dematic-gold text-black hc:bg-blue-300 hc:text-black hc:border-2 hc:border-white'
                  : 'text-gray-300 hover:bg-gray-800 hover:text-white hc:text-white hc:hover:bg-gray-800'
              }`
            }
          >
            <span className="text-base">{item.icon}</span>
            {t(`nav.${item.key}`)}
          </NavLink>
        ))}
      </nav>

      {/* User info + actions */}
      <div className="px-4 py-4 border-t border-gray-700 hc:border-t-2 hc:border-white space-y-3">
        {user && (
          <>
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-dematic-gold flex items-center justify-center
                text-xs font-bold text-black shrink-0 hc:bg-blue-300 hc:text-black hc:border hc:border-white">
                {user.first_name[0]}{user.last_name[0]}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-white truncate">
                  {user.first_name} {user.last_name}
                </p>
                <span className={`text-xs px-1.5 py-0.5 rounded font-medium hc:bg-black hc:border hc:border-current ${ROLE_COLORS[user.role]}`}>
                  {t(`enums.role.${user.role}`)}
                </span>
              </div>
            </div>

            {/* Language switcher */}
            <div className="flex gap-1 items-center">
              <span className="text-xs text-gray-500 hc:text-gray-300 mr-1">🌐</span>
              {(['de', 'en', 'es', 'lt'] as const).map(lang => (
                <button
                  key={lang}
                  onClick={() => i18n.changeLanguage(lang)}
                  className={`text-xs px-2 py-0.5 rounded font-mono uppercase transition-colors ${
                    i18n.language === lang
                      ? 'bg-dematic-gold text-black hc:bg-blue-300 hc:text-black hc:border hc:border-white'
                      : 'text-gray-400 hover:text-white hover:bg-gray-700 hc:text-gray-200 hc:hover:bg-gray-800'
                  }`}
                >
                  {lang.toUpperCase()}
                </button>
              ))}
            </div>

            {/* Theme switcher */}
            <div className="flex gap-1 items-center">
              <span className="text-xs text-gray-500 hc:text-gray-300 mr-1">🎨</span>
              {THEME_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  onClick={() => setTheme(opt.value)}
                  title={t(opt.labelKey)}
                  className={`text-xs px-2 py-0.5 rounded transition-colors ${
                    theme === opt.value
                      ? 'bg-dematic-gold text-black hc:bg-blue-300 hc:text-black hc:border hc:border-white'
                      : 'text-gray-400 hover:text-white hover:bg-gray-700 hc:text-gray-200 hc:hover:bg-gray-800'
                  }`}
                >
                  {opt.icon}
                </button>
              ))}
            </div>

            <button
              onClick={() => setPwModalOpen(true)}
              className="w-full text-left text-xs text-gray-400 hover:text-white hc:text-gray-200
                flex items-center gap-2 px-1 py-1 rounded hover:bg-gray-800 hc:hover:bg-gray-800 transition-colors"
            >
              <span>🔑</span> {t('nav.changePassword')}
            </button>
            <button
              onClick={logout}
              className="w-full text-left text-xs text-gray-400 hover:text-white hc:text-gray-200
                flex items-center gap-2 px-1 py-1 rounded hover:bg-gray-800 hc:hover:bg-gray-800 transition-colors"
            >
              <span>→</span> {t('nav.logout')}
            </button>
          </>
        )}
        <p className="text-xs text-gray-600 hc:text-gray-300">{t('nav.company')}</p>
      </div>

      <ChangePasswordModal isOpen={pwModalOpen} onClose={() => setPwModalOpen(false)} />
    </aside>
  )
}
