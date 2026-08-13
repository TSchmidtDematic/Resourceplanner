import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { authApi } from '../../api/endpoints'
import { useAuth } from '../../contexts/AuthContext'

export default function OnlineUsersWidget() {
  const { t } = useTranslation()
  const { user } = useAuth()

  const { data: onlineUsers = [] } = useQuery({
    queryKey: ['online-users'],
    queryFn: authApi.getOnlineUsers,
    refetchInterval: 20_000,
    refetchIntervalInBackground: true,
    staleTime: 0,
  })

  return (
    <Popover className="fixed bottom-4 right-4 z-40">
      <PopoverButton
        className="flex items-center gap-1.5 rounded-full border border-gray-200 dark:border-gray-700 hc:border-2 hc:border-white bg-white dark:bg-gray-900 hc:bg-black shadow-lg px-3 py-1.5 text-xs font-medium text-gray-700 dark:text-gray-200 hc:text-white hover:bg-gray-50 dark:hover:bg-gray-800 hc:hover:bg-gray-900 transition-colors"
        title={t('onlineUsers.title')}
      >
        <span className="w-2 h-2 rounded-full bg-green-500 dark:bg-green-400 hc:bg-green-300 shrink-0" />
        {t('onlineUsers.count', { count: onlineUsers.length })}
      </PopoverButton>
      <PopoverPanel
        anchor="top end"
        className="z-40 mb-2 w-56 rounded-lg border border-gray-200 dark:border-gray-700 hc:border-2 hc:border-white bg-white dark:bg-gray-900 hc:bg-black shadow-lg p-2 space-y-0.5"
      >
        <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 hc:text-gray-200 uppercase tracking-wide px-2 py-1">
          {t('onlineUsers.title')}
        </p>
        {onlineUsers.length === 0 ? (
          <p className="text-xs text-gray-400 dark:text-gray-500 hc:text-gray-300 px-2 py-1.5">{t('onlineUsers.empty')}</p>
        ) : (
          onlineUsers.map(u => (
            <div key={u.id} className="flex items-center gap-2 text-xs px-2 py-1.5 rounded text-gray-700 dark:text-gray-200 hc:text-white">
              <span className="w-1.5 h-1.5 rounded-full bg-green-500 dark:bg-green-400 hc:bg-green-300 shrink-0" />
              <span className="truncate">
                {u.last_name}, {u.first_name}
                {u.id === user?.id && <span className="text-gray-400 dark:text-gray-500 hc:text-gray-300"> ({t('onlineUsers.you')})</span>}
              </span>
            </div>
          ))
        )}
      </PopoverPanel>
    </Popover>
  )
}
