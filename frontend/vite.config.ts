import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // im Netzwerk erreichbar (nicht nur localhost)
    proxy: {
      // Spiegelt im Dev-Betrieb, was im Produktivbetrieb der Reverse Proxy
      // macht (proxy/Caddyfile): /api/* geht ans Backend, alles andere an
      // Vite. Dadurch ist die API auch hier same-origin und die relative
      // Basis-URL aus src/api/client.ts funktioniert unverändert.
      '/api': {
        target: process.env.VITE_DEV_API_TARGET || 'http://127.0.0.1:8000',
        changeOrigin: true,
        // Echte Client-IP als X-Forwarded-For an das Backend, sonst sieht die
        // Login-Sperre für alle Nutzer nur 127.0.0.1 (app/core/rate_limit.py).
        xfwd: true,
      },
    },
  },
})
