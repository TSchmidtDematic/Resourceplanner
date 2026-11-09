# Resource Planner – Umstellung von Windows auf Linux

Analyse und Roadmap für den Wechsel des Betriebs von Windows auf einen
Linux-Server.

## Stand

**Phase 1 und 2 sind umgesetzt, Phase 3 (Dokumentation) ebenfalls.** Der Code
läuft auf Linux; offen sind nur noch die Schritte, die einen echten Server
brauchen.

| Phase | Status |
|---|---|
| 0 – Betriebsmodell | ✅ entschieden: **Docker Compose**, nativer systemd-Weg als Rückfallebene dokumentiert |
| 1 – Code-Blocker | ✅ API-URL, Zeitzone und Cookie-Flag behoben, 5 Regressionstests ergänzt |
| 2 – Runtime/Repo | ✅ Non-root-Image, `tzdata`, `.gitattributes`, Shell-Skripte, Duplikat-Clone entfernt |
| 3 – Dokumentation | ✅ `DEPLOYMENT.md` (Linux nativ), `DEPLOYMENT_DOCKER.md` (empfohlen), IT-Serveranfrage, Windows-Doku archiviert |
| 4 – Testlauf + Datenumzug | ⬜ offen — braucht den Ziel-Server |
| 5 – Cutover | ⬜ offen |

**Noch nicht verifiziert:** Der Container-Stack wurde lokal nicht gestartet —
auf dem Entwicklungsrechner ist kein Docker installiert. Diese Lücke schließt
inzwischen die CI: Der Job `docker-smoke-test` fährt den kompletten Stack hoch
und prüft ihn von außen durch Caddy hindurch (Frontend, `/api/*`, Login samt
Cookie-Flags, geschlossener Port 8000, Non-root-Benutzer, Zeitzone,
Volume-Rechte). Lokal geprüft wurden die Test-Suite (104 Tests), der
Frontend-Build und der komplette Login-Flow über einen Reverse Proxy mit
derselben Topologie wie Caddy.

## Zusätzlich umgesetzte Optimierungen

Beim Umbau aufgefallen und mit erledigt:

| Thema | Änderung |
|---|---|
| **Fremdschlüssel** | SQLite prüfte sie gar nicht (`PRAGMA foreign_keys` stand auf `0`), sämtliche `ondelete="CASCADE"` waren wirkungslos. Jetzt aktiv; die Löschendpunkte melden Blockaden verständlich (HTTP 409) statt mit einem 500er. `check_integrity.py` findet Altlasten in einer bestehenden Datenbank. |
| **WAL-Modus** | Statt `journal_mode=delete`, wo ein Schreiber alle Leser blockiert. Nebeneffekt: Die Test-Suite lief von 75 s auf 18 s. |
| **Healthcheck** | Prüft jetzt die Datenbank mit, statt blind `ok` zu melden — sonst hätte der Container bei unbeschreibbarem Datenverzeichnis „gesund" gemeldet. |
| **Wiederherstellung** | Läuft im Wartungsmodus: Neue Anfragen werden abgewiesen, laufende laufen aus, erst dann wird überschrieben. Vorher konnten Anfragen einen halb wiederhergestellten Stand lesen. |
| **Startvorgang** | Migrationen, Seeding und Scheduler hängen am `lifespan` statt am Modulimport. Jeder Import von `app.main` startete zuvor einen Scheduler und migrierte die Datenbank. |
| **Abhängigkeiten** | `python-jose` (letzter Release 2021, signiert die Login-Tokens) ersetzt durch PyJWT. `passlib` entfernt — wurde nirgends importiert und hing am `crypt`-Modul, das in Python 3.13 wegfällt. |
| **Login-Bremse** | Nach 8 Fehlversuchen je IP und Konto eine Sperre (HTTP 429). Gleiche Fehlermeldung für unbekanntes Konto und falsches Passwort. |
| **Frontend-Bundle** | Routenweise nachgeladen: Eintrittspunkt von 1319 kB (363 kB gzip) auf 341 kB (109 kB gzip). Die Diagrammbibliothek lädt nur noch, wer das Dashboard öffnet. |
| **`datetime.utcnow()`** | Ersetzt durch `utc_now()` — die Funktion ist deprecated und wird entfernt. |
| **Repo** | `resource-planner-source.zip` (776 kB, ein ZIP des Quellcodes im Quellcode) nicht mehr versioniert. |

---

## 1. Kernaussage der Analyse

**Der Anwendungscode selbst ist praktisch plattformneutral.** Es gibt keine
`os.name`/`sys.platform`-Abfragen, keine `subprocess`-Aufrufe, keine
hartkodierten Windows-Pfade und keine Windows-only-Abhängigkeiten in
`backend/requirements.txt` oder `frontend/package.json`.

Der Aufwand liegt fast vollständig in **Betrieb, Konfiguration und
Dokumentation** — plus drei echten Code-Blockern, von denen einer schon
heute den (Windows- wie Linux-)Docker-Weg funktionsunfähig macht.

### Was bereits Linux-tauglich ist (geprüft)

| Bereich | Befund |
|---|---|
| Pfad-Handling | Durchgängig `pathlib`, relativ zum Modul (`config.py:11`, `migrations.py:11`, `alembic/env.py:12`) — kein Trennzeichen-Problem |
| Frontend-Imports | Alle relativen TS-Imports lösen case-korrekt auf → kein Bruch auf case-sensitivem Dateisystem |
| Excel-Export | `reports.py` arbeitet komplett in `io.BytesIO`, schreibt keine Temp-Dateien |
| CSV-/ICS-Upload | `holidays.py:78`, `school_holidays.py:61` dekodieren explizit UTF-8 mit Latin-1-Fallback — keine cp1252-Falle |
| Zeitstempel Benutzer | `last_seen_at`/`created_at` durchgängig `datetime.utcnow()` → konsistent, kein TZ-Bruch |
| CI | `.github/workflows/ci.yml` läuft bereits auf `ubuntu-latest`, inkl. `docker compose build` |
| Docker-Grundgerüst | `docker-compose.yml`, `backend/Dockerfile`, `proxy/` (Caddy mit `tls internal`) existieren und sind Linux-nativ |

---

## 2. Gefundene Änderungsbedarfe

### A. Code-Blocker

#### A1 — API-Basis-URL ist hartkodiert auf Port 8000 (kritisch)

`frontend/src/api/client.ts:8`

```ts
baseURL: `http://${window.location.hostname}:8000/api`,
```

Das passt zum alten Zwei-Prozess-Setup, **bricht aber den Docker-/Caddy-Weg
vollständig**:

- `docker-compose.yml` veröffentlicht für den `backend`-Service **keine
  Ports** — 8000 ist nur im Compose-Netz erreichbar, nicht vom Browser.
- Die Seite wird über `https://` ausgeliefert; ein `http://`-Aufruf daraus
  ist Mixed Content und wird vom Browser ohnehin blockiert.

Fix: relative Basis-URL `'/api'` (Caddy leitet `/api/*` bereits an
`backend:8000` weiter, siehe `proxy/Caddyfile`), optional per
`import.meta.env.VITE_API_BASE` übersteuerbar für den Dev-Server. Der
Vite-Dev-Server braucht dann eine `server.proxy`-Regel in
`frontend/vite.config.ts`.

Nebeneffekt: Damit entfällt auch die CORS-Einschränkung aus `DEPLOYMENT.md`
§6 (Zugriff nur über IP, nicht über DNS-Namen) ersatzlos.

#### A2 — Zeitzone: Backups laufen im Container zur falschen Uhrzeit

`backend/app/core/backup_scheduler.py` nutzt `BackgroundScheduler()` ohne
explizite Zeitzone, `backup.py:41` und `:94` nutzen `datetime.now()` für die
Dateinamen, `backup_scheduler.py:35/39` für `last_run_at`.

Auf Windows ist die lokale Zeit Europe/Berlin. Ein `python:3.12-slim`-Container
läuft in **UTC** → ein auf `02:00` gestellter Backup-Job feuert real um
03:00/04:00 Ortszeit, Backup-Dateinamen und die Anzeige „zuletzt gelaufen"
sind um 1–2 Stunden verschoben.

Fix: `TZ=Europe/Berlin` als Environment im Compose-File **plus** `tzdata` im
Image (in `python:3.12-slim` nicht enthalten), oder — robuster — explizit
`BackgroundScheduler(timezone=ZoneInfo("Europe/Berlin"))` und eine
zentrale `now()`-Hilfsfunktion.

#### A3 — Session-Cookie ohne `Secure`-Flag

`backend/app/api/endpoints/auth.py:96`

```python
secure=False,  # App läuft laut Lastenheft bewusst nur über HTTP im LAN
```

Der Kommentar ist mit dem Caddy-Setup überholt — dort läuft alles über HTTPS.
Fix: über eine Setting (`cookie_secure: bool`) steuerbar machen, im
Docker-/Linux-Betrieb auf `True`.

### B. Betrieb und Infrastruktur

| # | Thema | Heute (Windows) | Ziel (Linux) |
|---|---|---|---|
| B1 | Startskripte | `start-backend.bat`, `start-frontend.bat` | `.sh`-Äquivalente oder `Makefile`; die `.bat` bleiben optional für Windows-Entwickler |
| B2 | Autostart | NSSM-Dienst / Aufgabenplanung (`DEPLOYMENT.md` §5) | Docker `restart: unless-stopped` (existiert bereits) bzw. systemd-Units beim nativen Weg |
| B3 | Firewall | Windows-Firewall, Ports 8000 + 80 | `ufw`/`firewalld`, nur noch 80/443 (Port 8000 wird nicht mehr veröffentlicht) |
| B4 | Frontend-Auslieferung | IIS bzw. `npx serve -s dist` | Caddy im `proxy`-Container (existiert bereits) |
| B5 | Backup-Zielordner | Windows-Pfad (`D:\Backups`) oder UNC-Share (`\\fileserver\share`) | Linux-Pfad **innerhalb** `/data` (Docker-Volume). Ein UNC-Share braucht einen CIFS-Mount auf dem Host, der ins Volume gemountet wird — der in der DB gespeicherte `backup_settings.folder_path` muss beim Umzug umgeschrieben werden |
| B6 | Datenbankdatei | `backend/resource_planner.db` neben dem Code | Ins `backend_data`-Volume; Dateirechte müssen zum Container-User passen. **SQLite niemals auf CIFS/NFS legen** (Locking) |
| B7 | Container-Härtung | – | Non-root-User im `backend/Dockerfile`, `/data` mit passendem Owner, `tzdata` installieren |
| B8 | Zeilenenden | keine `.gitattributes` im Repo | `.gitattributes` mit `* text=auto` und `*.sh text eol=lf` — sonst baut Git auf Windows-Arbeitsplätzen CRLF in neue Shell-Skripte ein (`bash: \r: command not found`) |
| B9 | Aufräumen | untracked Duplikat-Clone `Resourceplanner/` im Arbeitsverzeichnis | vor dem Umzug entfernen; ebenso `resource-planner-source.zip` und die eingecheckte `backend/resource_planner.db` prüfen |

### C. Dokumentation

| Dokument | Status |
|---|---|
| `LASTENHEFT_IT_SERVERANFRAGE.md` | ✅ auf Linux + Docker umgeschrieben: Betriebssystem, entfallende Laufzeitanforderungen (Python/Node), nur noch Ports 80/443, HTTPS, Zeitzone, Berechtigungen |
| `DEPLOYMENT.md` | ✅ neu geschrieben als nativer Linux-Weg (systemd + Caddy), mit Vorlagen in `deploy/` |
| `DEPLOYMENT_OFFICE_PC.md` | ✅ umbenannt in `DEPLOYMENT_WINDOWS_LEGACY.md`, mit Archiv-Hinweis und der nötigen `VITE_API_BASE`-Anmerkung |
| `DEPLOYMENT_DOCKER.md` | ✅ zur empfohlenen Anleitung gemacht; Zeitzone, Volume-Rechte beim Upgrade, Netzlaufwerk-Backups und Windows-Umzug ergänzt |
| `Lastenheft_IT.docx` / `.pdf` / `ENGLISH_Lastenheft_IT.pdf` | ⬜ **offen** — Binärdokumente, müssen parallel nachgezogen werden |

---

## 3. Roadmap

### Phase 0 — Entscheidung Betriebsmodell (0,5 Tage)

Zwei Wege, die Folgearbeit unterscheidet sich deutlich:

| | **Docker Compose** *(Empfehlung)* | **Nativ + systemd** |
|---|---|---|
| Basis | existiert bereits (`docker-compose.yml`, `proxy/`) | müsste neu gebaut werden |
| HTTPS | ab Start aktiv (Caddy, `tls internal`) | zusätzlich einzurichten |
| Anforderung an IT | nur Docker Engine | Python 3.12, Node (Build), Reverse Proxy |
| Restaufwand | gering | mittel |

**Empfehlung: Docker Compose.** Das Gerüst ist vorhanden und getestet
(CI baut die Images), und es löst die CORS-/HTTPS-Themen mit.

*Ergebnis: Entscheidung dokumentiert, Ziel-Distribution und Hostname/IP mit
der IT abgestimmt.*

### Phase 1 — Code-Blocker beheben (1–1,5 Tage)

1. `client.ts` auf relative Basis-URL `'/api'` umstellen, `VITE_API_BASE`
   als Override, `server.proxy` in `vite.config.ts` für den Dev-Server.
2. Zeitzone: `tzdata` ins Backend-Image, `TZ` als Compose-Environment,
   `BackgroundScheduler(timezone=…)` explizit setzen.
3. `cookie_secure` als Setting einführen, Default für den Docker-Weg `True`,
   Kommentar in `auth.py` korrigieren.
4. CORS-Fallback-Regex in `main.py` überprüfen — bei same-origin-Betrieb
   wird sie nicht mehr gebraucht und die Startwarnung sollte entsprechend
   angepasst werden.

*Abnahme: `docker compose up -d --build`, Login über `https://<ip>` und
`https://<dns-name>` funktioniert, Netzwerk-Tab zeigt Requests auf `/api/*`
ohne Port 8000, `pytest` und `npm run build` grün.*

### Phase 2 — Runtime und Repo härten (1 Tag)

1. `backend/Dockerfile`: Non-root-User, `tzdata`, `/data` mit korrektem Owner.
2. `.gitattributes` anlegen (`* text=auto`, `*.sh text eol=lf`).
3. `start-backend.sh` / `start-frontend.sh` ergänzen.
4. Repo aufräumen: Duplikat-Clone `Resourceplanner/`, `resource-planner-source.zip`,
   eingecheckte `backend/resource_planner.db`.
5. Optional: `docker compose` Logrotation/`logging`-Limits setzen.

*Abnahme: Container läuft als non-root und schreibt weiterhin erfolgreich ins
`backend_data`-Volume; `date` im Container zeigt Europe/Berlin.*

### Phase 3 — Dokumentation (1–1,5 Tage)

1. `LASTENHEFT_IT_SERVERANFRAGE.md` auf Linux + Docker umschreiben
   (Betriebssystem, entfallende Laufzeitanforderungen, nur noch Ports 80/443,
   Backup-Ablage, Wartungs-/Update-Prozess).
2. `DEPLOYMENT_DOCKER.md` zur führenden Anleitung machen und um den
   Linux-Teil ergänzen (Docker-Installation, Firewall, Autostart nach Reboot,
   Backup-Mount).
3. `DEPLOYMENT.md` auf Linux/systemd umschreiben, die Windows-Anleitungen
   nach `DEPLOYMENT_WINDOWS_LEGACY.md` archivieren.

*Abnahme: Eine Kollegin kann anhand der Doku auf einem frischen Linux-Host
von null bis Login durchlaufen.*

### Phase 4 — Testlauf und Datenumzug (1–2 Tage)

1. Testinstallation auf der Ziel-Distribution (VM), komplett nach neuer Doku.
2. `docker compose exec backend python seed.py`, Admin-Passwort ändern,
   Funktionsdurchlauf: Gantt, Buchungen, Excel-Export, ICS-/CSV-Import,
   Backup „Jetzt ausführen", Restore aus Datei.
3. Produktive `resource_planner.db` vom Windows-Rechner ins `backend_data`-Volume
   kopieren (Backend gestoppt), Rechte setzen, Backend starten → Alembic
   migriert automatisch bis `head`.
4. **`backup_settings.folder_path` in der DB von Windows- auf Linux-Pfad
   umschreiben** (z. B. `/data/backups`) — sonst schlägt der erste
   automatische Backup-Lauf still fehl.
5. Falls Backups auf ein Netzlaufwerk sollen: CIFS-Mount auf dem Host und
   Bind-Mount ins Backend-Container-`/data/backups`.

*Abnahme: Datenbestand vollständig, geplanter Backup-Job erzeugt zur
richtigen Ortszeit eine Datei am Zielort.*

### Phase 5 — Cutover und Betrieb (0,5 Tage + Nachlauf)

1. Cutover-Fenster abstimmen, letzte Windows-Sicherung ziehen, umziehen.
2. Alten Windows-Host für ~2 Wochen als Rückfallebene stehen lassen
   (Dienste gestoppt, Daten unverändert).
3. Caddy-CA-Zertifikat an die Clients verteilen (siehe `DEPLOYMENT_DOCKER.md` §4).
4. Update-Prozess (`git pull` + `docker compose up -d --build`) mit der IT
   abstimmen, Monitoring auf `/api/health` (Healthcheck existiert bereits).

---

## 4. Aufwand und Risiken

**Gesamtaufwand: ca. 5–7 Personentage** zzgl. Wartezeiten auf die IT
(Serverbereitstellung, Firewall-Freigaben).

| Risiko | Bewertung | Gegenmaßnahme |
|---|---|---|
| A1 (Port 8000 hartkodiert) bleibt unbemerkt | **hoch** — die App wäre nach dem Umzug schlicht nicht bedienbar | Phase 1, Punkt 1; Abnahme über den Netzwerk-Tab des Browsers |
| Backup-Pfad nach Umzug ungültig | war **hoch** — auf Linux ist `D:\Backups` kein absoluter Pfad, sondern ein Verzeichnisname: `mkdir` legte ihn unter `/app` an, die Oberfläche meldete **Erfolg**, die Backups wären beim nächsten Rebuild weg gewesen | ✅ behoben: `check_folder_path()` lehnt Windows- und relative Pfade ab, der Scheduler protokolliert beim Start und bei jedem Fehlschlag |
| Backup-Fehler bleiben unbemerkt | mittel — Status stand nur in der Oberfläche | ✅ behoben: Fehlschläge gehen zusätzlich ins Log. Dabei fiel auf, dass Alembics `fileConfig()` die Anwendungslogger abschaltete (`disable_existing_loggers=False` in `alembic/env.py`) |
| Volume gehört root, Backend läuft non-root | mittel — Backend könnte nichts schreiben | ✅ behoben: Einmal-Service `data-init` in `docker-compose.yml` zieht die Rechte vor jedem Start gerade |
| Zeitzone im Container | mittel — verschobene Backup-Zeiten/Zeitstempel | ✅ behoben, Phase 1, Punkt 2 |
| SQLite auf Netzlaufwerk | hoch, falls jemand das versucht | In der Doku explizit ausschließen; nur Backups dürfen aufs Netzlaufwerk |
| Docker Desktop-Lizenz | entfällt auf Linux (Docker Engine) | in der IT-Anfrage erwähnen — spricht für Linux |
