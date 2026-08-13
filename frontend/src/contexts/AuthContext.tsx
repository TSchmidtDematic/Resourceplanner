import { createContext, useContext, useState, useEffect, type ReactNode } from 'react'
import api from '../api/client'
import type { UserRole, GermanState, EmployeeCountry } from '../types'

export interface AuthUser {
  id: number
  first_name: string
  last_name: string
  email: string
  role: UserRole
  department_id?: number | null
  country_code: EmployeeCountry
  german_state?: GermanState | null
}

interface AuthContextValue {
  user: AuthUser | null
  isAuthenticated: boolean
  isLoading: boolean
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  // Session-Cookie ist httpOnly (nicht per JS lesbar) — Login-Status wird
  // deshalb bei jedem App-Start frisch vom Server abgefragt statt aus einem
  // lokalen Cache übernommen. Das verhindert auch, dass eine im Browser
  // zwischengespeicherte Rolle nach einer Server-seitigen Änderung veraltet
  // bleibt.
  useEffect(() => {
    api.get<AuthUser>('/auth/me')
      .then(({ data }) => setUser(data))
      .catch(() => setUser(null))
      .finally(() => setIsLoading(false))
  }, [])

  async function login(email: string, password: string) {
    const form = new URLSearchParams()
    form.append('username', email)
    form.append('password', password)

    await api.post('/auth/login', form, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    })

    const { data: me } = await api.get<AuthUser>('/auth/me')
    setUser(me)
  }

  async function logout() {
    try {
      await api.post('/auth/logout')
    } finally {
      setUser(null)
    }
  }

  return (
    <AuthContext.Provider value={{ user, isAuthenticated: !!user, isLoading, login, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
