import { Outlet } from 'react-router-dom'
import Sidebar from './Sidebar'
import OnlineUsersWidget from './OnlineUsersWidget'

export default function Layout() {
  return (
    <div className="flex min-h-screen bg-gray-50 dark:bg-gray-950 hc:bg-black">
      <Sidebar />
      <main className="flex-1 overflow-auto">
        <Outlet />
      </main>
      <OnlineUsersWidget />
    </div>
  )
}
