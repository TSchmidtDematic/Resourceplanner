# Resource Planner – Deployment mit Docker Compose (empfohlen)

**Das ist der empfohlene Weg für den produktiven Betrieb.** Statt Python und
Node.js direkt auf dem Server zu installieren, laufen Backend und Frontend in
Docker-Containern, und **HTTPS ist von Anfang an aktiv** (selbstsigniertes
Zertifikat, siehe Abschnitt 4).

Voraussetzung ist ein Linux-Server mit **Docker Engine** (auf Linux
kostenlos, keine Docker-Desktop-Lizenzfrage). Darf der Server keine Container
ausführen, beschreibt [DEPLOYMENT.md](DEPLOYMENT.md) den nativen Weg mit
systemd und Caddy.

> Der frühere Windows-Betrieb ist in
> [DEPLOYMENT_WINDOWS_LEGACY.md](DEPLOYMENT_WINDOWS_LEGACY.md) archiviert; der
> Umstellungsweg steht in [MIGRATION_LINUX.md](MIGRATION_LINUX.md).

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

  Das Frontend ruft die API unter der relativen URL `/api` auf
  (`frontend/src/api/client.ts`), Browser sehen Frontend und API also auf
  demselben Origin. Damit gibt es **keine CORS-Einschränkung**: Der Server
  darf über IP *oder* DNS-Namen aufgerufen werden. Port 8000 wird bewusst
  **nicht** nach außen veröffentlicht.

Es gibt **keinen** separaten Frontend-Container — Caddy übernimmt das mit.

Beide Container laufen in der Zeitzone aus `TZ` (Default `Europe/Berlin`,
siehe `.env.docker.example`). Ohne das liefen sie in UTC und ein auf 02:00
gestellter Backup-Job feuerte real um 03:00/04:00 Ortszeit. Das Backend läuft
außerdem als unprivilegierter Benutzer (`app`, UID 1000) statt als root.

## 2. Voraussetzungen

- Linux-Server mit Docker Engine + Docker-Compose-Plugin
- Ports **80** und **443** frei und in der Firewall für eingehende
  LAN-Verbindungen freigegeben:

  ```bash
  sudo ufw allow 80/tcp && sudo ufw allow 443/tcp
  ```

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

Außerdem **`RP_SITE_ADDRESS` auf die Adresse des Servers setzen**, unter der
die Kolleg:innen die Anwendung aufrufen — Servername und IP, durch Komma
getrennt:

```ini
RP_SITE_ADDRESS=planserver.firma.local, 192.168.1.50
RP_DEFAULT_SNI=192.168.1.50
```

Caddy stellt sein Zertifikat für genau die in `RP_SITE_ADDRESS` genannten
Adressen aus. Bleibt der Wert leer, gilt der Vorgabewert
`localhost, 127.0.0.1` und die Anwendung ist nur vom Server selbst erreichbar
— von anderen Rechnern scheitert dann bereits der TLS-Handshake, noch vor der
ersten Anfrage.

`RP_DEFAULT_SNI` ist dabei kein Beiwerk: Beim Aufruf über eine **IP-Adresse**
sendet der Browser keinen Servernamen mit (RFC 6066 verbietet das für
IP-Literale). Caddy weiß dann nicht, welches Zertifikat es ausliefern soll,
und bricht den Handshake ab. Der Wert gibt vor, welches Zertifikat in diesem
Fall gilt — er muss in `RP_SITE_ADDRESS` enthalten sein.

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
- **Passwort:** wird von `seed.py` zufällig erzeugt und einmalig ausgegeben — direkt nach dem ersten Login ändern.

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

Sollen die Backups zusätzlich auf ein Netzlaufwerk, den Share auf dem Host
mounten und als Bind-Mount in den Backend-Container legen:

```yaml
    volumes:
      - backend_data:/data
      - /mnt/fileserver/resourceplanner-backups:/data/backups
```

Die **Live-Datenbank** darf dagegen niemals auf einem Netzlaufwerk liegen —
SQLite braucht funktionierendes Datei-Locking, das CIFS/NFS nicht zuverlässig
bieten. Sie bleibt im `backend_data`-Volume.

Nach jeder Änderung einmal **„Jetzt ausführen"** drücken und prüfen, dass eine
Datei am Zielort landet.

## 6. Updates einspielen

```bash
git pull
docker compose up -d --build
```

Datenbank-Schemaänderungen laufen wie gehabt automatisch beim Backend-Start
durch (Alembic, siehe `DEPLOYMENT.md` §7). Die SQLite-Datei im
`backend_data`-Volume bleibt beim Rebuild erhalten.

### 6.1 Upgrade von einer Version vor der Linux-Umstellung

Kein manueller Schritt nötig. Das Backend läuft seither nicht mehr als root;
ein `backend_data`-Volume aus der alten Version gehört aber root. Darum zieht
der Einmal-Service `data-init` (siehe `docker-compose.yml`) die
Eigentümerrechte bei jedem `docker compose up` gerade, bevor das Backend
startet:

```bash
docker compose up -d --build
```

Ist der Zielordner eine eingebundene CIFS-/NFS-Freigabe, deren Eigentümer über
Mount-Optionen feststeht, meldet `data-init` das und startet trotzdem durch —
in dem Fall müssen die Mount-Optionen `uid=1000,gid=1000` setzen.

## 6.2 Umzug einer bestehenden Windows-Installation

1. Backend auf dem Windows-Rechner stoppen.
2. Datenbank ins Volume kopieren:

   ```bash
   docker compose stop backend
   docker compose run --rm -T backend sh -c 'cat > /data/resource_planner.db' < resource_planner.db
   docker compose start backend
   ```

   `docker compose run` nutzt den App-Benutzer aus dem Image, die Datei gehört
   also von vornherein dem richtigen Benutzer — anders als bei
   `docker compose cp`, das als root schreibt. Alembic migriert die Datei beim
   Start automatisch bis `head`.

3. **Auf verwaiste Verweise prüfen.** SQLite prüfte Fremdschlüssel im alten
   Aufbau nicht; in einer gewachsenen Datenbank können deshalb Zeilen stehen,
   die auf gelöschte Datensätze zeigen (etwa Mitarbeiter mit einer Abteilung,
   die es nicht mehr gibt). Seit der Umstellung ist die Prüfung aktiv:

   ```bash
   docker compose exec -T backend python check_integrity.py
   ```

   Meldet das Skript Treffer, diese bereinigen — es gibt ein passendes
   `UPDATE`-Beispiel mit aus. Ohne Treffer ist nichts zu tun.
4. **Backup-Zielordner umstellen.** In der übernommenen Datenbank steht noch
   der Windows-Pfad (z. B. `D:\Backups`). Die App erkennt das inzwischen
   selbst: Sie lehnt einen solchen Pfad beim Speichern mit einer klaren
   Meldung ab und schreibt beim Start eine Fehlermeldung ins Log, solange die
   Einstellung ungültig ist. Unter **Stammdaten → Backup** auf `/data/backups`
   setzen und „Jetzt ausführen" testen. Prüfen mit:

   ```bash
   docker compose logs backend | grep -i backup
   ```

## 7. Nützliche Befehle

```bash
docker compose logs -f backend    # Backend-Logs live verfolgen
docker compose logs -f proxy      # Caddy-Logs live verfolgen
docker compose down               # Container stoppen (Volumes bleiben erhalten)
docker compose down -v            # Container UND Volumes löschen (Datenverlust!)
```

## 8. Checkliste

- [ ] `.env` aus `.env.docker.example` erstellt, `SECRET_KEY` gesetzt
- [ ] `TZ` geprüft (Default `Europe/Berlin`) —
      `docker compose exec backend date` zeigt die erwartete Ortszeit
- [ ] `docker compose up -d --build` erfolgreich
- [ ] `docker compose exec backend python seed.py` einmalig ausgeführt
- [ ] Admin-Passwort nach erstem Login geändert
- [ ] Ports 80/443 in der Firewall freigegeben, 8000 **nicht** veröffentlicht
- [ ] Aufruf über `https://<server>` funktioniert, im Netzwerk-Tab des
      Browsers gehen die API-Aufrufe an `/api/*` (nicht an Port 8000)
- [ ] CA-Zertifikat verteilt (optional, siehe Abschnitt 4) oder
      Browser-Warnung als akzeptabel eingestuft
- [ ] Backup-Zielordner innerhalb von `/data` (nicht außerhalb) konfiguriert
      und „Jetzt ausführen" erfolgreich getestet
- [ ] `docker compose logs backend | grep -i backup` zeigt keine Fehlermeldung
      zum Zielordner
