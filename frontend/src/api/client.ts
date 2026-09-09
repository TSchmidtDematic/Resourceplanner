import axios from 'axios'

// Relative Basis-URL: Frontend und API kommen über denselben Reverse Proxy
// (proxy/Caddyfile leitet /api/* an das Backend weiter), im Dev-Betrieb macht
// der Vite-Proxy dasselbe (vite.config.ts). Dadurch
//   - kein fest verdrahteter Port, der nach außen geöffnet werden müsste,
//   - kein Mixed-Content-Fehler, wenn die Seite über HTTPS ausgeliefert wird,
//   - keine CORS-Sonderregeln, also auch Zugriff über DNS-Namen statt nur IP.
// VITE_API_BASE nur setzen, wenn die API ausnahmsweise woanders liegt.
const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE || '/api',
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
