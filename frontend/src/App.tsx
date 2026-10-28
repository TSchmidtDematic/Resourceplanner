// Die Suspense-Grenze für diese lazy-Routen sitzt in components/layout/Layout.tsx,
// damit die Seitenleiste beim Seitenwechsel stehen bleibt.
import { lazy } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { ThemeProvider } from './contexts/ThemeContext'
import Layout from './components/layout/Layout'
import { FeedbackHost } from './components/shared/Feedback'
import { ALL_NAV } from './components/layout/Sidebar'

// Login bleibt statisch: Es ist die erste Seite, die jede:r zu sehen bekommt —
// sie nachzuladen würde den Start nur verzögern.
import Login from './pages/Login'

// Alle übrigen Seiten werden erst beim Aufruf geladen. Vorher steckte die
// gesamte Anwendung in einem einzigen Bündel von ~1,3 MB, jede:r lud also auch
// die Diagrammbibliothek (nur Dashboard/Berichte) und die Gantt-Ansicht mit,
// selbst wer nur den eigenen Kalender öffnet.
const Dashboard = lazy(() => import('./pages/Dashboard'))
const MyDashboard = lazy(() => import('./pages/MyDashboard'))
const Employees = lazy(() => import('./pages/Employees'))
const EmployeeDetail = lazy(() => import('./pages/EmployeeDetail'))
const Projects = lazy(() => import('./pages/Projects'))
const ProjectDetail = lazy(() => import('./pages/ProjectDetail'))
const EquipmentPage = lazy(() => import('./pages/Equipment'))
const MasterData = lazy(() => import('./pages/MasterData'))
const Disposition = lazy(() => import('./pages/Disposition'))
const VacationPlanner = lazy(() => import('./pages/VacationPlanner'))
const Reports = lazy(() => import('./pages/Reports'))

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
})

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth()
  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-100 dark:bg-gray-950 hc:bg-black flex items-center justify-center">
        <span className="text-gray-400 dark:text-gray-500 hc:text-white text-sm">Lädt...</span>
      </div>
    )
  }
  if (!isAuthenticated) return <Navigate to="/login" replace />
  return <>{children}</>
}

function HomeRoute() {
  const { user } = useAuth()
  return user?.role === 'RESOURCE' ? <MyDashboard /> : <Dashboard />
}

// Route-Pfad -> erlaubte Rollen, aus derselben Liste wie die Sidebar-Navigation
// abgeleitet, damit ein Wechsel dort nicht vergessen werden kann.
const ROUTE_ROLES: Record<string, readonly string[]> = Object.fromEntries(
  ALL_NAV.map(item => [item.to, item.roles])
)

function RequireRole({ path, children }: { path: string; children: React.ReactNode }) {
  const { user } = useAuth()
  const roles = ROUTE_ROLES[path]
  if (user && roles && !roles.includes(user.role)) {
    return <Navigate to="/" replace />
  }
  return <>{children}</>
}

function AppRoutes() {
  const { isAuthenticated } = useAuth()

  return (
    <Routes>
      <Route
        path="/login"
        element={isAuthenticated ? <Navigate to="/" replace /> : <Login />}
      />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<HomeRoute />} />
        <Route path="employees" element={<RequireRole path="/employees"><Employees /></RequireRole>} />
        <Route path="employees/:id" element={<EmployeeDetail />} />
        <Route path="projects" element={<Projects />} />
        <Route path="projects/:id" element={<ProjectDetail />} />
        <Route path="equipment" element={<EquipmentPage />} />
        <Route path="master" element={<RequireRole path="/master"><MasterData /></RequireRole>} />
        <Route path="disposition" element={<Disposition />} />
        <Route path="vacation-planner" element={<VacationPlanner />} />
        <Route path="reports" element={<RequireRole path="/reports"><Reports /></RequireRole>} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </BrowserRouter>
        <FeedbackHost />
      </QueryClientProvider>
    </ThemeProvider>
  )
}
