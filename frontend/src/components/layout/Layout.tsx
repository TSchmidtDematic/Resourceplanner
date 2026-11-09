import { Suspense } from 'react'
import { Outlet } from 'react-router-dom'
import Sidebar from './Sidebar'
import OnlineUsersWidget from './OnlineUsersWidget'

export default function Layout() {
  return (
    <div className="flex min-h-screen bg-gray-50 dark:bg-gray-950 hc:bg-black">
      <Sidebar />
      <main className="flex-1 overflow-auto">
        {/* Die Seiten werden einzeln nachgeladen (App.tsx). Die Suspense-Grenze
            sitzt bewusst hier und nicht um die Routen herum: So bleiben
            Seitenleiste und Kopfbereich beim Seitenwechsel stehen, statt kurz
            komplett zu verschwinden. */}
        <Suspense
          fallback={
            <div className="flex h-full items-center justify-center p-8">
              <span className="text-sm text-gray-400 dark:text-gray-500 hc:text-white">
                Lädt...
              </span>
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </main>
      <OnlineUsersWidget />
    </div>
  )
}
