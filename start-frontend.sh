#!/usr/bin/env bash
# Entwicklungs-Start des Frontends (Linux/macOS). Pendant zu start-frontend.bat.
# Der Vite-Dev-Server proxyt /api an das Backend (vite.config.ts), das Backend
# muss also parallel laufen (./start-backend.sh).
set -euo pipefail
cd "$(dirname "$0")/frontend"
exec npm run dev
