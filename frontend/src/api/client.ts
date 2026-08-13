import axios from 'axios'

// Nutzt denselben Hostnamen, über den die Seite aufgerufen wurde (z.B. eine
// LAN-IP), statt fest "localhost" — sonst würde bei einem Kollegen im
// Netzwerk das Frontend laden, aber jeder API-Aufruf ginge an dessen eigenen
// Rechner statt an den Server, auf dem das Backend tatsächlich läuft.
const api = axios.create({
  baseURL: `http://${window.location.hostname}:8000/api`,
  headers: { 'Content-Type': 'application/json' },
})

// Attach JWT to every request
api.interceptors.request.use(config => {
  const token = localStorage.getItem('auth_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

// Redirect to login on 401
api.interceptors.response.use(
  res => res,
  err => {
    if (err.response?.status === 401) {
      localStorage.removeItem('auth_token')
      localStorage.removeItem('auth_user')
      window.location.href = '/login'
    }
    return Promise.reject(err)
  }
)

export default api
