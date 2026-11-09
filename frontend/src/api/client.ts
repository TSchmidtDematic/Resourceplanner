import axios from 'axios'

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || `http://${window.location.hostname}:8000/api`

// Nutzt denselben Hostnamen, über den die Seite aufgerufen wurde (z.B. eine
// LAN-IP), statt fest "localhost" — sonst würde bei einem Kollegen im
// Netzwerk das Frontend laden, aber jeder API-Aufruf ginge an dessen eigenen
// Rechner statt an den Server, auf dem das Backend tatsächlich läuft.
const api = axios.create({
  baseURL: apiBaseUrl,
  headers: { 'Content-Type': 'application/json' },
  // Login-Token liegt in einem httpOnly-Cookie (nicht in JS lesbar). Bei
  // gleicher Origin schickt der Browser es ohnehin mit; explizit gesetzt,
  // damit ein abweichendes VITE_API_BASE weiterhin funktioniert.
  withCredentials: true,
})

// Redirect to login on 401 (session cookie fehlt/abgelaufen)
api.interceptors.response.use(
  res => res,
  err => {
    if (err.response?.status === 401 && window.location.pathname !== '/login') {
      window.location.href = '/login'
    }
    return Promise.reject(err)
  }
)

export default api
