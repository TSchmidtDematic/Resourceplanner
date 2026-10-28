# Resource Planner – Deployment auf Linux (ohne Docker)

Diese Anleitung beschreibt den Betrieb auf einem Linux-Server im Firmennetz
mit systemd und Caddy — ohne Container.

**Empfohlene Alternative:** Wenn der Server Docker ausführen darf, ist
[DEPLOYMENT_DOCKER.md](DEPLOYMENT_DOCKER.md) der einfachere Weg (weniger
Einzelschritte, keine Python-/Node-Installation auf dem Server). Diese
Anleitung ist für Umgebungen gedacht, in denen Container nicht erlaubt sind.

> Der frühere Windows-Betrieb ist in
> [DEPLOYMENT_WINDOWS_LEGACY.md](DEPLOYMENT_WINDOWS_LEGACY.md) archiviert.

## 1. Architektur

Drei Bausteine auf demselben Server:

- **Backend**: Python/FastAPI über `uvicorn`, gebunden an **127.0.0.1:8000**,
  Daten in einer lokalen SQLite-Datei (`resource_planner.db`).
- **Frontend**: statische Dateien, gebaut aus dem React-Quellcode
  (`npm run build` → `frontend/dist`).
- **Caddy** als Reverse Proxy: liefert das Frontend aus, reicht `/api/*` an
  das Backend weiter und terminiert HTTPS.

Entscheidend ist der letzte Punkt: Das Frontend ruft die API unter der
**relativen** URL `/api` auf (`frontend/src/api/client.ts`). Ein reiner
Datei-Server ohne Proxy-Regel liefert deshalb 404 auf alle API-Aufrufe.

Weil Frontend und API dadurch aus Browsersicht dieselbe Origin haben, gibt es
**keine CORS-Einschränkung**: Der Server darf über IP *oder* DNS-Namen
aufgerufen werden, und Port 8000 muss nicht nach außen geöffnet werden.

## 2. Voraussetzungen

- Linux-Server (getestete Basis: Debian 12 / Ubuntu 22.04 oder neuer)
- **Python 3.11 oder neuer** (getestet mit 3.12), inkl. `pip` und `venv`
- **Caddy** (Paket aus dem Distributions-Repository)
- **Node.js LTS (mind. 20)** — nur zum Bauen des Frontends. Kann auch auf
  einem anderen Rechner passieren; dann muss nur `frontend/dist` auf den
  Server kopiert werden und Node wird hier gar nicht gebraucht.
- Offene Ports: **80** und **443** aus dem LAN. **Nicht** 8000 — das Backend
  ist nur lokal gebunden.

## 3. Verzeichnisse und Benutzer

Die mitgelieferten Vorlagen in [deploy/](deploy/) gehen von diesem Layout aus:

| Pfad | Inhalt |
|---|---|
| `/opt/resourceplanner/backend` | Inhalt des `backend`-Ordners aus dem Repo |
| `/opt/resourceplanner/frontend-dist` | Ergebnis von `npm run build` |
| `/opt/resourceplanner/venv` | Python-Virtualenv |
| `/var/backups/resourceplanner` | Zielordner der Datenbank-Backups |

Dienstkonto anlegen und Verzeichnisse vorbereiten:

```bash
sudo useradd --system --home /opt/resourceplanner --shell /usr/sbin/nologin resourceplanner
sudo mkdir -p /opt/resourceplanner /var/backups/resourceplanner
sudo chown -R resourceplanner:resourceplanner /opt/resourceplanner /var/backups/resourceplanner
```

**Nicht** mitkopieren: `__pycache__`-Ordner sowie `*.db`-Dateien aus der
Entwicklung — auf dem Server wird mit einer frischen Datenbank gestartet
(Schritt 4.4) bzw. die produktive Datei gezielt übernommen (Abschnitt 8).

## 4. Einrichtung

### 4.1 Frontend bauen

Im `frontend`-Ordner (auf dem Server oder einem anderen Rechner mit Node.js):

```bash
npm ci
npm run build
```

Ergebnis nach `/opt/resourceplanner/frontend-dist` kopieren.

### 4.2 Python-Umgebung

```bash
sudo python3 -m venv /opt/resourceplanner/venv
sudo /opt/resourceplanner/venv/bin/pip install -r /opt/resourceplanner/backend/requirements.txt
sudo chown -R resourceplanner:resourceplanner /opt/resourceplanner
```

### 4.3 Konfiguration (`backend/.env`)

`/opt/resourceplanner/backend/.env` anlegen:

```ini
SECRET_KEY=<langer-zufälliger-string>
DATABASE_URL=sqlite:////opt/resourceplanner/backend/resource_planner.db
```

Sicheren Wert erzeugen:

```bash
python3 -c "import secrets; print(secrets.token_hex(32))"
```

**Das ist der wichtigste Schritt.** `SECRET_KEY` signiert die Login-Tokens.
Ohne eigene `.env` erzeugt die App beim ersten Start selbst einen zufälligen
Schlüssel in `backend/.runtime_secret_key` — sie läuft also sicher, aber der
Schlüssel liegt dann unversioniert auf dem Server.

Beim `DATABASE_URL` auf die **vier** Schrägstriche achten: `sqlite:///` ist
das Schema, der vierte gehört zum absoluten Pfad. Ein relativer Pfad würde
vom Arbeitsverzeichnis des Dienstes abhängen.

Optional in derselben Datei:

```ini
# Gültigkeitsdauer des Login-Tokens in Minuten (Default: 600 = 10 Stunden)
ACCESS_TOKEN_EXPIRE_MINUTES=600

# Secure-Flag des Login-Cookies. Da Caddy hier HTTPS terminiert: einschalten.
COOKIE_SECURE=true

# Zeitzone für Backup-Scheduler und Backup-Dateinamen. Wird sonst aus der
# Umgebungsvariable TZ übernommen (in der systemd-Unit gesetzt), Default
# Europe/Berlin.
TIMEZONE=Europe/Berlin
```

`ALLOWED_ORIGINS` wird in diesem Aufbau **nicht** gebraucht — Frontend und API
teilen sich die Origin.

### 4.4 Datenbank initial anlegen

```bash
cd /opt/resourceplanner/backend
sudo -u resourceplanner /opt/resourceplanner/venv/bin/python seed.py
```

Legt per Alembic das komplette Schema an und danach Abteilungen, Standorte,
Skills, Maschinentypen, LAM-Typen sowie einen Standard-Admin:

- **E-Mail:** `admin@resource-planner.de`
- **Passwort:** wird von `seed.py` zufällig erzeugt und einmalig in der Konsole ausgegeben

**Direkt nach dem ersten Login dieses Passwort über "Passwort ändern" in der
Seitenleiste ändern.**

### 4.5 Backend als Dienst einrichten

```bash
sudo cp deploy/systemd/resourceplanner-backend.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now resourceplanner-backend
systemctl status resourceplanner-backend
```

Die Unit setzt `TZ=Europe/Berlin`, bindet an 127.0.0.1 und startet bewusst
**ohne** `--reload` und **ohne** `--workers > 1`: Die App startet einen
Hintergrund-Scheduler für die automatischen Backups
(`app/core/backup_scheduler.py`), der mit mehreren Worker-Prozessen mehrfach
liefe und doppelte Backups erzeugen würde.

### 4.6 Caddy einrichten

```bash
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile     # Adresse eintragen, siehe unten
sudo systemctl reload caddy
```

**In der ersten Zeile des Site-Blocks die Adresse des Servers eintragen** —
Servername und IP, durch Komma getrennt:

```
planserver.firma.local, 192.168.1.50 {
```

Und im Block darüber `default_sni` auf dieselbe Adresse setzen, die im
Browser eingetippt wird — meist die IP:

```
default_sni 192.168.1.50
```

Das ist kein Beiwerk: Beim Aufruf über eine IP-Adresse sendet der Browser
keinen Servernamen mit (RFC 6066 verbietet das für IP-Literale). Ohne diese
Vorgabe wüsste Caddy nicht, welches Zertifikat es ausliefern soll, und bräche
den Handshake ab.

Caddy stellt sein Zertifikat für genau diese Adressen aus. Der Vorgabewert
`localhost, 127.0.0.1` funktioniert nur für Zugriffe vom Server selbst; von
anderen Rechnern scheitert sonst bereits der TLS-Handshake, noch vor der
ersten Anfrage.

Caddy erzeugt beim ersten Start eine eigene lokale CA und signiert damit ein
Zertifikat für die aufgerufene Adresse (`tls internal`) — ohne öffentliche
Domain und ohne Internetzugang. Browser zeigen deshalb einmalig eine
Zertifikatswarnung; wie sich die CA verteilen lässt, steht in
[DEPLOYMENT_DOCKER.md](DEPLOYMENT_DOCKER.md) Abschnitt 4.

### 4.7 Firewall

```bash
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
```

(Bei `firewalld`: `sudo firewall-cmd --permanent --add-service=http
--add-service=https && sudo firewall-cmd --reload`.)

## 5. Zugriff aus dem Netzwerk

Kolleg:innen rufen `https://<server-ip>` **oder** `https://<servername>` auf.
Beides funktioniert; die frühere Einschränkung „nur über IP-Adresse" ist mit
dem Reverse-Proxy-Aufbau entfallen.

## 6. Backups

Nach dem Login als Admin unter **Stammdaten → Backup** als Zielordner
`/var/backups/resourceplanner` eintragen, Häufigkeit und Uhrzeit einstellen,
speichern und einmal **„Jetzt ausführen"** drücken.

Zwei Punkte, die leicht schiefgehen:

- Der Ordner muss dem Dienstkonto gehören **und** in `ReadWritePaths` der
  systemd-Unit stehen (in der Vorlage bereits enthalten). Ein anderer Pfad
  erfordert eine Anpassung der Unit, sonst schlägt der Schreibversuch trotz
  passender Dateirechte fehl.
- Ein Netzlaufwerk als **Backup-Ziel** ist in Ordnung (CIFS/NFS-Mount).
  Die **Live-Datenbank** darf dagegen niemals auf einem Netzlaufwerk liegen —
  SQLite braucht funktionierendes Datei-Locking.

Vor jeder Wiederherstellung legt die App zusätzlich automatisch eine
Sicherheitskopie der aktuellen Datenbank an.

## 7. Updates einspielen

```bash
sudo systemctl stop resourceplanner-backend
# neuen backend-Ordner kopieren, aber resource_planner.db und .env behalten
sudo /opt/resourceplanner/venv/bin/pip install -r /opt/resourceplanner/backend/requirements.txt
sudo systemctl start resourceplanner-backend
```

Nötige Datenbank-Schemaänderungen laufen beim Start automatisch bis zur
neuesten Version durch (Alembic, siehe `backend/alembic/versions/`).
Anschließend das Frontend neu bauen und `frontend-dist` ersetzen.

### 7.1 Neue Schema-Migration anlegen (für Entwickler)

Nach einer Änderung an `backend/app/models/models.py`:

```bash
cd backend
alembic revision --autogenerate -m "kurze Beschreibung der Änderung"
```

Die generierte Datei unter `backend/alembic/versions/` **immer prüfen**
(Autogenerate erkennt Spaltenumbenennungen nicht zuverlässig als Umbenennung,
sondern als Drop+Add — das würde bestehende Daten verlieren) und zusammen mit
der Modelländerung committen.

## 8. Umzug einer bestehenden Windows-Installation

1. Backend auf dem Windows-Rechner stoppen.
2. `resource_planner.db` auf den Linux-Server nach
   `/opt/resourceplanner/backend/` kopieren, dann
   `sudo chown resourceplanner:resourceplanner .../resource_planner.db`.
3. **Auf verwaiste Verweise prüfen.** SQLite prüfte Fremdschlüssel im alten
   Aufbau nicht; in einer gewachsenen Datenbank können deshalb Zeilen stehen,
   die auf gelöschte Datensätze zeigen (etwa Mitarbeiter mit einer Abteilung,
   die es nicht mehr gibt). Seit der Umstellung ist die Prüfung aktiv:

   ```bash
   sudo -u resourceplanner /opt/resourceplanner/venv/bin/python \
     /opt/resourceplanner/backend/check_integrity.py
   ```

   Meldet das Skript Treffer, diese vor dem Start bereinigen — es gibt ein
   passendes `UPDATE`-Beispiel mit aus. Ohne Treffer ist nichts zu tun.
4. Backend starten — Alembic migriert die Datei automatisch bis `head`.
5. **Backup-Zielordner in der App umstellen.** In der Datenbank steht noch der
   Windows-Pfad (z. B. `D:\Backups`). Die App erkennt das selbst: Sie lehnt
   einen solchen Pfad beim Speichern mit einer klaren Meldung ab und
   protokolliert beim Start einen Fehler, solange die Einstellung ungültig
   ist. Unter **Stammdaten → Backup** auf `/var/backups/resourceplanner`
   setzen.
6. Danach einmal „Jetzt ausführen" drücken und prüfen, dass eine Datei am
   Zielort landet:

   ```bash
   journalctl -u resourceplanner-backend | grep -i backup
   ls -l /var/backups/resourceplanner
   ```

## 9. Checkliste

- [ ] Dienstkonto und Verzeichnisse angelegt
- [ ] Virtualenv erstellt, `requirements.txt` installiert
- [ ] `backend/.env` mit eigenem `SECRET_KEY`, absolutem `DATABASE_URL` und
      `COOKIE_SECURE=true`
- [ ] `seed.py` einmalig ausgeführt, Admin-Passwort nach erstem Login geändert
- [ ] systemd-Unit aktiv, Dienst läuft ohne `--reload`/`--workers`
- [ ] Caddyfile installiert, `https://<server>` liefert die App aus
- [ ] Ports 80/443 freigegeben, 8000 **nicht** nach außen offen
- [ ] Backup-Ordner konfiguriert und „Jetzt ausführen" erfolgreich getestet
- [ ] Bei Umzug: `backup_settings.folder_path` auf einen Linux-Pfad geändert
