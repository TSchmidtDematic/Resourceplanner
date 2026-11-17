FROM python:3.12-slim

# tzdata: python:3.12-slim (Debian slim) bringt keine Zeitzonen-Datenbank mit.
# Ohne sie liefe der Container in UTC und Log-/Systemzeit wichen von der
# Ortszeit ab, mit der die App rechnet (app/core/clock.py).
RUN apt-get update \
 && apt-get install -y --no-install-recommends tzdata \
 && rm -rf /var/lib/apt/lists/*

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app/ ./app/
COPY alembic/ ./alembic/
COPY alembic.ini .
COPY seed.py .

# Nicht als root laufen. /data ist der Mountpunkt des benannten Volumes
# (docker-compose.yml) und muss dem App-User gehören, sonst lässt sich weder
# die SQLite-Datei noch ein Backup schreiben. Docker übernimmt Inhalt *und*
# Eigentümer dieses Verzeichnisses beim ersten Anlegen des Volumes — ein
# bereits bestehendes, root-eigenes Volume muss einmalig umgestellt werden
# (siehe DEPLOYMENT_DOCKER.md, Abschnitt "Upgrade").
RUN useradd --system --create-home --uid 1000 app \
 && mkdir -p /data \
 && chown -R app:app /data /app
USER app

EXPOSE 8000

# No --reload (production), no --workers (the backup scheduler in
# app/core/backup_scheduler.py assumes a single process — see DEPLOYMENT.md).
# --forwarded-allow-ips: Uvicorn übernimmt die Client-IP aus X-Forwarded-For
# sonst nur von 127.0.0.1. Im Docker-Netz kommt Caddy von einer anderen IP —
# ohne die Option sähe die Login-Sperre (app/core/rate_limit.py) für alle
# Nutzer dieselbe Proxy-IP. "*" ist unbedenklich, weil Port 8000 nicht
# veröffentlicht ist (docker-compose.yml) und nur Caddy ihn erreicht.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--forwarded-allow-ips", "*"]
