# Resource Planner – Deployment-Anleitung

Diese Anleitung beschreibt, wie die App auf einem (Windows-)Server im
Firmennetz dauerhaft betrieben wird, sodass Kolleg:innen im LAN sie über den
Browser erreichen können.

**Alternative:** Falls der Zielrechner Docker ausführen kann, siehe
[DEPLOYMENT_DOCKER.md](DEPLOYMENT_DOCKER.md) — dort läuft die App in
Containern und **HTTPS ist von Anfang an aktiv** (im Gegensatz zu dieser
Anleitung, siehe §6 unten).

## 1. Architektur (kurz)

Die App besteht aus zwei unabhängigen Prozessen, die auf demselben Server
laufen:

- **Backend**: Python/FastAPI, läuft über `uvicorn` auf Port **8000**,
  speichert alles in einer lokalen SQLite-Datei (`resource_planner.db`).
- **Frontend**: eine statische Datei-Sammlung (HTML/JS/CSS), die aus dem
  React-Quellcode gebaut wird (`npm run build` → Ordner `frontend/dist`) und
  von einem beliebigen Webserver ausgeliefert wird.

Das Frontend spricht das Backend automatisch über denselben Hostnamen an,
über den es selbst aufgerufen wurde, nur auf Port 8000
(`frontend/src/api/client.ts`) — dafür ist **keine** Konfiguration nötig,
solange beide Prozesse auf demselben Server laufen.

## 2. Voraussetzungen auf dem Server

- **Python 3.11 oder neuer** (getestet mit 3.12), inkl. `pip`.
- **Node.js LTS (mind. Version 20)** — wird nur einmalig gebraucht, um das
  Frontend zu bauen. Das kann auch auf einem anderen Rechner passieren; auf
  den Server muss dann nur der fertige `dist`-Ordner kopiert werden.
- Ein Weg, die gebauten Frontend-Dateien statisch auszuliefern, z. B.
  `npx serve`, IIS als statische Website, oder ein vorhandener Webserver
  (Nginx/Apache, falls schon im Einsatz).
- Freigegebene Ports in der Windows-Firewall: **8000** (Backend) und der Port,
  auf dem das Frontend läuft (z. B. **80**), jeweils für eingehende
  Verbindungen aus dem LAN.

## 3. Welche Dateien auf den Server kopieren

| Was | Woher | Wohin |
|---|---|---|
| Kompletter `backend`-Ordner | Quellcode-Repo | z. B. `C:\ResourcePlanner\backend` |
| Gebauter Frontend-Ordner `dist` (Ergebnis von `npm run build`, siehe unten) | `frontend/dist` | z. B. `C:\ResourcePlanner\frontend-dist` |

**Nicht** mitkopieren bzw. vorher löschen:
- `backend/__pycache__` und alle `__pycache__`-Unterordner
- vorhandene `backend/*.db`-Dateien aus der Entwicklung (`resource_planner.db`,
  `pre_restore_*.db`) — auf dem Server soll mit einer frischen, leeren
  Datenbank gestartet werden (siehe Schritt 4.3)
- den kompletten `frontend`-Quellcode-Ordner ist **nicht** nötig, wenn der
  `dist`-Ordner bereits fertig gebaut mitgeliefert wird

## 4. Einrichtung Schritt für Schritt

### 4.1 Frontend bauen (einmalig, vor dem Kopieren)

Auf einem Rechner mit Node.js, im `frontend`-Ordner:

```bash
npm install
npm run build
```

Ergebnis liegt in `frontend/dist/` — diesen Ordner auf den Server kopieren.

### 4.2 Backend-Abhängigkeiten installieren

Auf dem Server, im `backend`-Ordner:

```bash
pip install -r requirements.txt
```

### 4.3 Konfiguration (`backend/.env`)

Im `backend`-Ordner eine Datei `.env` anlegen (existiert noch nicht, muss neu
erstellt werden):

```ini
SECRET_KEY=<langer-zufälliger-string>
```

Einen sicheren Wert erzeugen:

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

**Das ist der wichtigste Schritt.** `SECRET_KEY` signiert die Login-Tokens —
mit dem Standardwert aus dem Quellcode könnte theoretisch jeder gültige
Tokens fälschen. Ohne eigene `.env` generiert die App beim ersten Start
automatisch einen zufälligen Schlüssel und speichert ihn in
`backend/.runtime_secret_key` (läuft also sicher, aber der Schlüssel liegt
dann auf dem Server statt versioniert in `.env` — für produktive Umgebungen
trotzdem einen eigenen `SECRET_KEY` setzen).

Optional in derselben `.env` (nur setzen, falls abweichend vom Standard
gewünscht):

```ini
# Alternativer Speicherort der Datenbank (Default: ./resource_planner.db,
# relativ zum Arbeitsverzeichnis, aus dem uvicorn gestartet wird)
DATABASE_URL=sqlite:///./resource_planner.db

# Gültigkeitsdauer des Login-Tokens in Minuten (Default: 600 = 10 Stunden)
ACCESS_TOKEN_EXPIRE_MINUTES=600

# Feste, kommagetrennte Liste erlaubter Origins für CORS (Default: leer —
# dann sind vorübergehend alle privaten LAN-Adressen erlaubt, siehe Warnung
# beim Start). Für Produktivbetrieb auf die tatsächliche Frontend-URL setzen:
ALLOWED_ORIGINS=http://<server-ip-oder-name>
```

### 4.4 Datenbank initial anlegen

Einmalig, im `backend`-Ordner:

```bash
python seed.py
```

Legt zunächst per Alembic (`backend/alembic/`) das komplette Datenbankschema
an (funktioniert unabhängig davon, ob dieser Schritt oder der erste
Backend-Start zuerst passiert — beide führen dieselbe, idempotente Migration
aus) und danach Abteilungen, Standorte, Skills, Maschinentypen, LAM-Typen sowie
einen Standard-Admin:

- **E-Mail:** `admin@resource-planner.de`
- **Passwort:** `Admin123!`

**Direkt nach dem ersten Login dieses Passwort über "Passwort ändern" in der
Seitenleiste ändern.**

### 4.5 Backend starten (Produktionsmodus)

Aus dem `backend`-Ordner, **ohne** `--reload` (das ist nur für die
Entwicklung gedacht):

```bash
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Wichtig:
- Immer aus dem `backend`-Ordner heraus starten, da der SQLite-Pfad relativ
  ist (`./resource_planner.db`) und die App dort auch die `.env` sucht.
- **Nicht** mit `--workers > 1` starten. Die App startet beim Hochfahren
  einen Hintergrund-Scheduler für die automatischen Backups
  (`app/core/backup_scheduler.py`); mit mehreren Worker-Prozessen würde
  dieser mehrfach laufen und doppelte Backups erzeugen.

### 4.6 Frontend ausliefern

Den kopierten `dist`-Ordner mit einem statischen Webserver auf Port 80 (oder
einem anderen Port) bereitstellen. Am einfachsten mit Node.js:

```bash
npx serve -s dist -l 80
```

Das `-s` ist wichtig (SPA-Modus): unbekannte Pfade werden auf `index.html`
umgeleitet, was für das clientseitige Routing (React Router) nötig ist. Bei
Nutzung von IIS/Nginx/Apache muss diese "Fallback auf index.html"-Regel
entsprechend eingerichtet werden.

## 5. Dauerbetrieb (automatischer Start)

Die mitgelieferten `start-backend.bat`/`start-frontend.bat` sind für die
lokale Entwicklung gedacht (`--reload`, Vite-Dev-Server) und sollten auf dem
Server **nicht** unverändert verwendet werden. Für einen echten Server, der
auch nach einem Neustart automatisch wieder hochfährt, empfiehlt sich:

- Beide Prozesse (Backend-`uvicorn`-Befehl und Frontend-`serve`-Befehl) als
  Windows-Dienst einrichten, z. B. mit **NSSM** (Non-Sucking Service
  Manager) — damit starten sie automatisch beim Server-Boot und laufen im
  Hintergrund weiter, auch ohne angemeldeten Benutzer.
- Alternativ als geplante Aufgabe ("bei Systemstart ausführen") in der
  Windows-Aufgabenplanung, falls kein Dienst gewünscht ist.

## 6. Zugriff aus dem Netzwerk

Kolleg:innen rufen `http://<server-ip>` (bzw. den gewählten Frontend-Port)
im Browser auf. Das Frontend holt sich die Daten dann automatisch von
`http://<server-ip>:8000/api`.

**Wichtige Einschränkung:** Das Backend erlaubt Cross-Origin-Zugriffe aktuell
nur von `localhost`, `127.0.0.1` und privaten IP-Adressbereichen
(`192.168.x.x`, `10.x.x.x`, `172.16.x.x`–`172.31.x.x`) über **HTTP**
(`backend/app/main.py`, `allow_origin_regex`). Das heißt konkret:

- Der Server muss über seine **IP-Adresse** aufgerufen werden
  (z. B. `http://192.168.1.50`), **nicht** über einen Servernamen/DNS-Namen
  (z. B. `http://planserver` oder `http://planserver.firma.local`) — sonst
  blockiert der Browser die API-Aufrufe wegen CORS.
- **HTTPS wird aktuell nicht unterstützt.** Falls das gewünscht ist (z. B.
  weil ein Reverse-Proxy mit Zertifikat davor steht), muss die
  `allow_origin_regex` in `main.py` erweitert werden.

Falls ein Servername statt einer IP-Adresse verwendet werden soll, in
`backend/app/main.py` den gewünschten Namen zur Regex hinzufügen, z. B.:

```python
allow_origin_regex=r"http://(localhost|127\.0\.0\.1|planserver|192\.168\.\d{1,3}\.\d{1,3}|...)(:\d+)?",
```

## 7. Backups

Nach dem Login als Admin unter **Stammdaten → Backup** einen Zielordner
festlegen (ein Pfad, den der Server-Prozess beschreiben kann — z. B. ein
lokales Laufwerk oder ein Netzlaufwerk, auf das der Dienst-Account
Schreibrechte hat), Häufigkeit und Uhrzeit einstellen und speichern. Die
Funktion legt darüber hinaus vor jeder Wiederherstellung automatisch eine
Sicherheitskopie der aktuellen Datenbank an.

## 8. Updates einspielen

Bei künftigen Code-Änderungen:

1. Neue Version des `backend`-Ordners auf den Server kopieren, **außer**
   der laufenden `resource_planner.db` (die enthält die Live-Daten und darf
   nicht überschrieben werden) und der `.env`-Datei.
2. `pip install -r requirements.txt` erneut ausführen (falls neue
   Abhängigkeiten hinzugekommen sind).
3. Backend neu starten — nötige Datenbank-Schemaänderungen werden beim Start
   automatisch bis zur neuesten Version durchmigriert (Alembic, siehe
   `backend/alembic/versions/`).
4. Frontend neu bauen (`npm run build`) und den `dist`-Ordner ersetzen.

### 8.1 Neue Schema-Migration anlegen (für Entwickler)

Nach einer Änderung an `backend/app/models/models.py`:

```bash
cd backend
alembic revision --autogenerate -m "kurze Beschreibung der Änderung"
```

Die generierte Datei unter `backend/alembic/versions/` **immer prüfen**
(Autogenerate erkennt z. B. Spaltenumbenennungen nicht zuverlässig als
Umbenennung, sondern als Drop+Add — das würde bei einer Umbenennung
bestehende Daten verlieren) und dann zusammen mit der Modelländerung
committen. Migrationen laufen automatisch beim nächsten Backend-Start.

## 9. Checkliste

- [ ] Python + Abhängigkeiten installiert (`pip install -r requirements.txt`)
- [ ] `backend/.env` mit eigenem `SECRET_KEY` angelegt
- [ ] `python seed.py` einmalig ausgeführt
- [ ] Admin-Passwort nach erstem Login geändert
- [ ] Backend läuft ohne `--reload` und ohne `--workers`
- [ ] Frontend-`dist` gebaut und wird ausgeliefert (mit SPA-Fallback)
- [ ] Firewall-Ports 8000 und Frontend-Port freigegeben
- [ ] Server wird über IP-Adresse aufgerufen (nicht über Servername), außer
      die CORS-Regel wurde entsprechend erweitert
- [ ] Beide Prozesse als Dienst/geplante Aufgabe für Autostart eingerichtet
- [ ] Backup-Ordner in den Stammdaten konfiguriert
