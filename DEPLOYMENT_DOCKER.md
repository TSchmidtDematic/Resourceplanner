# Resource Planner – Deployment mit Docker Compose (mit HTTPS)

Alternative zu [DEPLOYMENT.md](DEPLOYMENT.md) und
[DEPLOYMENT_OFFICE_PC.md](DEPLOYMENT_OFFICE_PC.md): Statt Python/Node.js
direkt auf dem Zielrechner zu installieren, laufen Backend und Frontend hier
in Docker-Containern. Zusätzlicher Vorteil gegenüber den beiden anderen
Anleitungen: **HTTPS ist von Anfang an aktiv** (selbstsigniertes Zertifikat,
siehe Abschnitt 4).

Diese Anleitung setzt voraus, dass der Zielrechner Docker ausführen kann
(Docker Desktop unter Windows — Lizenzbedingungen für den Firmeneinsatz
prüfen — oder Docker Engine unter Linux). Falls das noch nicht feststeht,
eine der beiden anderen Anleitungen verwenden.

## 1. Architektur

Zwei Container statt zwei einzelner Prozesse:

- **`backend`**: dasselbe FastAPI/uvicorn-Backend wie in den anderen
  Anleitungen, in einem eigenen Image (`backend/Dockerfile`). Die SQLite-
  Datenbank liegt in einem benannten Docker-Volume (`backend_data`), damit
  sie einen Container-Neustart/-Rebuild übersteht.
- **`proxy`**: ein [Caddy](https://caddyserver.com/)-Container
  (`proxy/Dockerfile`, `proxy/Caddyfile`), der zwei Dinge übernimmt:
  1. liefert das fertig gebaute Frontend als statische Dateien aus,
  2. leitet `/api/*` intern an `backend:8000` weiter.

  Da Browser dadurch Frontend und API auf demselben Origin sehen, entfällt
  die in `DEPLOYMENT.md` §6 beschriebene CORS-Einschränkung (Server nur über
  IP statt Servername erreichbar) für diesen Weg komplett.

Es gibt **keinen** separaten Frontend-Container — Caddy übernimmt das mit.

## 2. Voraussetzungen

- Docker + Docker Compose (Docker Desktop unter Windows bringt beides mit)
- Ports **80** und **443** frei und in der Firewall für eingehende
  LAN-Verbindungen freigegeben

## 3. Einrichtung

Im Repo-Wurzelverzeichnis:

```bash
cp .env.docker.example .env
```

`.env` öffnen und **`SECRET_KEY` setzen** (Pflicht, siehe Kommentar in der
Datei — anders als bei den anderen Anleitungen gibt es hier keinen
automatischen Fallback, der einen Neustart übersteht):

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

Danach bauen und starten:

```bash
docker compose up -d --build
```

Einmalig die Grunddaten (Abteilungen, Standorte, Skills, Standard-Admin)
einspielen:

```bash
docker compose exec backend python seed.py
```

- **E-Mail:** `admin@resource-planner.de`
- **Passwort:** `Admin123!` — direkt nach dem ersten Login ändern.

Danach `https://<server-ip>` aufrufen (siehe Abschnitt 4 zum
Zertifikats-Warnhinweis).

## 4. HTTPS / Zertifikat

Caddy erzeugt beim ersten Start automatisch eine **eigene lokale
Zertifizierungsstelle (CA)** und signiert damit ein Zertifikat für die
jeweils aufgerufene Adresse (`tls internal` in `proxy/Caddyfile`) — es ist
keine öffentliche Domain und keine Internetverbindung nötig, passend zum
reinen LAN/IP-Zugriff dieser App.

**Folge:** Browser zeigen beim ersten Aufruf eine Zertifikatswarnung, da
diese CA nicht in ihrem Vertrauensspeicher ist. Zwei Optionen:

- **Einfach ignorieren** (bei einem kleinen internen Tool im Firmen-LAN oft
  ausreichend): Warnung akzeptieren / Ausnahme hinzufügen, einmal pro
  Browser/Gerät.
- **CA-Zertifikat verteilen**, um die Warnung dauerhaft loszuwerden:
  ```bash
  docker compose exec proxy cat /data/caddy/pki/authorities/local/root.crt
  ```
  Die Ausgabe in eine `.crt`-Datei speichern und auf den Rechnern der
  Kolleg:innen in den vertrauenswürdigen Stammzertifizierungsstellen
  installieren (Windows: Doppelklick auf die Datei → "Zertifikat
  installieren" → "Vertrauenswürdige Stammzertifizierungsstellen").

Das Zertifikat liegt im Docker-Volume `caddy_data` und bleibt über Neustarts
hinweg gültig (wird nicht bei jedem `docker compose up` neu erzeugt).

## 5. Backups

Unter **Stammdaten → Backup** als Zielordner einen Pfad **innerhalb des
`backend_data`-Volumes** eintragen, z. B. `/data/backups` — nur so übersteht
das Backup einen Container-Neustart. Ein Pfad außerhalb (z. B. `/tmp/...`)
wäre nach einem Rebuild verloren.

## 6. Updates einspielen

```bash
git pull
docker compose up -d --build
```

Datenbank-Schemaänderungen laufen wie gehabt automatisch beim Backend-Start
durch (Alembic, siehe `DEPLOYMENT.md` §8). Die SQLite-Datei im
`backend_data`-Volume bleibt beim Rebuild erhalten.

## 7. Nützliche Befehle

```bash
docker compose logs -f backend    # Backend-Logs live verfolgen
docker compose logs -f proxy      # Caddy-Logs live verfolgen
docker compose down               # Container stoppen (Volumes bleiben erhalten)
docker compose down -v            # Container UND Volumes löschen (Datenverlust!)
```

## 8. Checkliste

- [ ] `.env` aus `.env.docker.example` erstellt, `SECRET_KEY` gesetzt
- [ ] `docker compose up -d --build` erfolgreich
- [ ] `docker compose exec backend python seed.py` einmalig ausgeführt
- [ ] Admin-Passwort nach erstem Login geändert
- [ ] Ports 80/443 in der Firewall freigegeben
- [ ] CA-Zertifikat verteilt (optional, siehe Abschnitt 4) oder
      Browser-Warnung als akzeptabel eingestuft
- [ ] Backup-Zielordner innerhalb von `/data` (nicht außerhalb) konfiguriert
