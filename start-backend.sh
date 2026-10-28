#!/usr/bin/env bash
# Entwicklungs-Start des Backends (Linux/macOS). Pendant zu start-backend.bat.
# Für den Produktivbetrieb stattdessen Docker verwenden (DEPLOYMENT_DOCKER.md)
# — dort läuft uvicorn ohne --reload.
set -euo pipefail
cd "$(dirname "$0")/backend"
exec python3 -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
