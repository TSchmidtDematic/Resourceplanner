# Resource Planner – Windows-Betrieb (Archiv)

> ## ⚠️ Diese Anleitung ist überholt
>
> Der produktive Betrieb läuft auf Linux. Aktuelle Anleitungen:
> **[DEPLOYMENT_DOCKER.md](DEPLOYMENT_DOCKER.md)** (empfohlen) oder
> **[DEPLOYMENT.md](DEPLOYMENT.md)** (Linux nativ, systemd + Caddy).
> Der Weg vom alten zum neuen Aufbau steht in
> [MIGRATION_LINUX.md](MIGRATION_LINUX.md).
>
> **Wichtig, falls jemand diesen Aufbau doch noch einmal braucht:** Das
> Frontend ruft die API inzwischen unter der relativen URL `/api` auf statt
> unter `http://<host>:8000/api` (`frontend/src/api/client.ts`). Der hier
> beschriebene Aufbau „statischer Datei-Server auf Port 80 + Backend auf Port
> 8000" funktioniert damit **nicht mehr unverändert**. Es braucht entweder
> - einen Reverse Proxy, der `/api/*` an Port 8000 weiterreicht (so wie
>   `deploy/Caddyfile` es auf Linux tut), oder
> - einen Frontend-Build mit gesetztem `VITE_API_BASE`, z. B.
>   `VITE_API_BASE=http://<server-ip>:8000/api npm run build` — dann muss
>   im Backend zusätzlich `ALLOWED_ORIGINS=http://<server-ip>` gesetzt sein.
>   Die frühere Standardregel, die jede private IP zuließ, gibt es nicht mehr.
>
> Die frühere Windows-Server-Anleitung (NSSM-Dienste, IIS, Windows-Firewall)
> steckt in der Git-Historie: `git show b17e40e:DEPLOYMENT.md`.

Statt eines richtigen Servers läuft die App hier dauerhaft auf einem normalen
(älteren) Windows-Rechner im Büro, den alle Kolleg:innen im Netzwerk
erreichen. Zwei Prozesse: Backend Port 8000, Frontend als statische Dateien.

## 1. Eignung des PCs prüfen

- Windows 10 oder 11 (Home reicht, Pro ist nicht nötig).
- Mind. ~2 GB freier Speicherplatz, 4 GB RAM aufwärts reichen für dieses
  kleine Tool völlig aus — die Anforderungen sind gering.
- **Der PC muss durchgehend an und im Netzwerk erreichbar sein**, solange die
  App genutzt werden soll. Am besten per **Netzwerkkabel (LAN)** statt WLAN
  anschließen — stabiler und die IP-Adresse ändert sich seltener.
- Ein Benutzerkonto mit Administratorrechten zur Einrichtung.

## 2. Benötigte Software installieren

### Python
1. https://www.python.org/downloads/ → aktuelle Version (3.11 oder neuer)
   herunterladen und installieren.
2. **Wichtig beim Installer:** Häkchen bei **"Add python.exe to PATH"**
   setzen, bevor auf "Install Now" geklickt wird.
3. Prüfen: neue Eingabeaufforderung (`cmd`) öffnen, `python --version`
   eingeben — es sollte eine Versionsnummer erscheinen.

### Node.js
Nur einmalig nötig, um das Frontend zu bauen (siehe Schritt 4.1) — kann auch
auf einem anderen PC passieren, wenn nur der fertige `dist`-Ordner auf den
Büro-PC kopiert wird.
1. https://nodejs.org/ → LTS-Version herunterladen und installieren
   (Standardeinstellungen reichen).
2. Prüfen: `node --version` in der Eingabeaufforderung.

## 3. Dateien auf den PC kopieren

Gleiches Vorgehen wie in der Server-Anleitung, Abschnitt 3:

- Kompletten `backend`-Ordner kopieren, z. B. nach `C:\ResourcePlanner\backend`
  (ohne `__pycache__` und ohne alte `.db`-Dateien aus der Entwicklung).
- Den fertig gebauten Frontend-Ordner `dist` (siehe unten) nach
  `C:\ResourcePlanner\frontend-dist`.

## 4. Einrichtung

### 4.1 Frontend bauen
Im `frontend`-Ordner (auf diesem PC oder einem anderen mit Node.js):
```bash
npm install
npm run build
```
Ergebnis-Ordner `dist` auf den Büro-PC kopieren (falls woanders gebaut).

### 4.2 Backend-Abhängigkeiten
Im `backend`-Ordner:
```bash
pip install -r requirements.txt
```

### 4.3 `.env`-Datei anlegen
Wie in der Server-Anleitung, Abschnitt 4.3: `backend\.env` mit eigenem
`SECRET_KEY` anlegen (Erzeugung: `python -c "import secrets; print(secrets.token_hex(32))"`).
Das ist unabhängig davon, ob es ein Server oder ein Büro-PC ist, genauso
wichtig.

### 4.4 Datenbank anlegen
Im `backend`-Ordner einmalig:
```bash
python seed.py
```
Erstellt Grunddaten und den Standard-Admin `admin@resource-planner.de` mit
einem zufälligen Passwort, das einmalig ausgegeben wird — nach dem ersten
Login sofort ändern.

### 4.5 Manuell testen, bevor der Autostart eingerichtet wird
Backend (aus `backend`-Ordner):
```bash
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```
Frontend (aus dem Ordner mit den gebauten Dateien, separate Eingabeaufforderung):
```bash
npx serve -s dist -l 80
```
Danach von einem anderen Rechner im Netzwerk `http://<IP-des-Büro-PCs>`
aufrufen und prüfen, ob Login und Daten funktionieren. Erst wenn das klappt,
weiter zu Schritt 5 (Autostart).

## 5. Feste IP-Adresse einrichten

Ohne feste Adresse würde sich die vom PC per DHCP zugewiesene IP irgendwann
ändern (z. B. nach einem Neustart des Routers), wodurch alle Lesezeichen/
Verknüpfungen der Kolleg:innen ins Leere laufen.

Zwei Möglichkeiten (eine davon reicht):

- **DHCP-Reservierung im Router** (empfohlen, einfacher zu warten): im
  Router-Interface die MAC-Adresse des Büro-PCs dauerhaft an eine feste IP
  binden. Die MAC-Adresse steht in `ipconfig /all` unter der genutzten
  Netzwerkkarte ("Physische Adresse").
- **Statische IP direkt am PC**: Windows-Einstellungen → Netzwerk & Internet
  → Ethernet → IP-Zuweisung auf "Manuell" stellen und eine feste Adresse aus
  demselben Subnetz vergeben, die der Router nicht per DHCP verteilt (sonst
  Adresskonflikt möglich).

Die ermittelte/vergebene IP-Adresse (`ipconfig`, Zeile "IPv4-Adresse") an
alle Kolleg:innen weitergeben, z. B. als Browser-Lesezeichen
`http://192.168.x.x`.

## 6. Windows-Firewall freigeben

1. **Windows-Sicherheit → Firewall- und Netzwerkschutz → Erweiterte
   Einstellungen** öffnen (oder "Windows Defender Firewall mit erweiterter
   Sicherheit" über die Suche).
2. **Eingehende Regeln → Neue Regel…**
3. Regeltyp **"Port"** → TCP → bestimmte lokale Ports: `8000` → Verbindung
   zulassen → für alle Profile (Domäne/Privat/Öffentlich, je nach Netzwerk-
   einstufung) → Namen vergeben (z. B. "Resource Planner Backend").
4. Gleiches wiederholen für Port `80` (Frontend), Regelname z. B.
   "Resource Planner Frontend".

## 7. Energieeinstellungen (wichtig, oft vergessen)

Ein normaler Büro-PC ist standardmäßig so eingestellt, dass er nach einer
gewissen Zeit ohne Mausbewegung in den **Ruhezustand/Standby** wechselt —
dann sind Backend und Frontend nicht mehr erreichbar, obwohl der PC
eingeschaltet aussieht. Das muss deaktiviert werden:

**Einstellungen → System → Netzbetrieb & Akku (bzw. "Energieoptionen")**
- "Bildschirm ausschalten nach": kann beliebig bleiben (spart Strom, betrifft
  die App nicht).
- **"PC in den Energiesparmodus versetzen nach": auf "Nie" setzen.**
- Falls vorhanden: **"Ruhezustand"** und **"Standby beim Schließen des
  Deckels"** (bei Laptops) ebenfalls deaktivieren, bzw. den Laptop-Deckel
  gar nicht zuklappen.

Zusätzlich empfehlenswert: in den erweiterten Energieplan-Einstellungen den
**USB-Selective-Suspend** deaktivieren, falls der PC per USB-Netzwerkadapter
angebunden ist.

## 8. Automatischer Start bei Systemstart (Aufgabenplanung)

Damit Backend und Frontend nach jedem Neustart (z. B. nach einem Windows-
Update) automatisch wieder hochfahren, ohne dass sich jemand einloggen und
die Befehle manuell eintippen muss:

1. Zwei kleine Start-Skripte anlegen (Beispiel):

   `C:\ResourcePlanner\start-backend.bat`
   ```bat
   @echo off
   cd /d C:\ResourcePlanner\backend
   python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
   ```

   `C:\ResourcePlanner\start-frontend.bat`
   ```bat
   @echo off
   cd /d C:\ResourcePlanner\frontend-dist
   npx serve -s . -l 80
   ```

2. **Aufgabenplanung** öffnen (Windows-Suche → "Aufgabenplanung").
3. **Aktion → Aufgabe erstellen…** (nicht den einfachen Assistenten, damit
   alle Optionen verfügbar sind).
4. Reiter **Allgemein**: Namen vergeben (z. B. "ResourcePlanner Backend"),
   Haken bei **"Unabhängig von der Benutzeranmeldung ausführen"** setzen und
   **"Mit höchsten Privilegien ausführen"** aktivieren. Beim Speichern wird
   nach dem Windows-Passwort des ausführenden Kontos gefragt.
5. Reiter **Trigger → Neu…**: "Bei Systemstart einrichten".
6. Reiter **Aktionen → Neu…**: Programm/Skript = Pfad zur jeweiligen
   `.bat`-Datei.
7. Reiter **Einstellungen**: sinnvoll ist zusätzlich "Bei Fehlschlag alle
   [1 Minute] neu starten, [3] Versuche" — damit ein Absturz automatisch
   behoben wird.
8. Das Ganze **zweimal** anlegen: einmal für `start-backend.bat`, einmal für
   `start-frontend.bat`.

Danach den PC einmal neu starten und von einem anderen Rechner testen, ob
die App ohne manuellen Eingriff wieder erreichbar ist.

*(Alternative für mehr Kontrolle/Log-Dateien: die Tools NSSM oder WinSW, die
die beiden Befehle als echten Windows-Dienst registrieren — für ein internes
Büro-Tool ist die Aufgabenplanung aber ausreichend und ohne Zusatzsoftware
möglich.)*

## 9. Windows-Updates

Windows kann nach Updates automatisch neu starten. Mit der Aufgabenplanung
aus Schritt 8 fahren Backend und Frontend danach von selbst wieder hoch —
es kommt aber zu ein paar Minuten Ausfallzeit während des Updates/Neustarts.
Falls das stört: in **Einstellungen → Windows Update → Erweiterte Optionen**
aktive Nutzungszeiten passend zu den Bürozeiten einstellen, damit Neustarts
möglichst außerhalb der Arbeitszeit passieren.

## 10. Zugriff & CORS-Hinweis

Wie in der Server-Anleitung (Abschnitt 6): Kolleg:innen rufen
`http://<IP-des-Büro-PCs>` auf, das Frontend spricht das Backend automatisch
auf Port 8000 an. Auch hier gilt: Zugriff nur über die **IP-Adresse**, nicht
über einen Rechnernamen, und nur über **HTTP** — siehe die CORS-Erklärung
und Anpassungsmöglichkeit in `DEPLOYMENT.md`, Abschnitt 6.

## 11. Backups

Unter **Stammdaten → Backup** einen Zielordner einstellen. Da ein alter
Büro-PC eher mal ausfallen kann als ein richtiger Server, hier besonders
empfehlenswert: **nicht auf dieselbe interne Festplatte sichern**, sondern
auf einen Netzwerkpfad (Freigabe auf einem anderen Rechner/NAS) oder einen
dauerhaft angeschlossenen externen USB-Datenträger — sonst sind bei einem
Festplattendefekt Datenbank und Backups gleichzeitig weg.

## 12. Checkliste

- [ ] Python + Node.js installiert, `python --version`/`node --version` ok
- [ ] Dateien kopiert, `pip install -r requirements.txt` ausgeführt
- [ ] `backend\.env` mit eigenem `SECRET_KEY` angelegt
- [ ] `python seed.py` ausgeführt, Admin-Passwort geändert
- [ ] Manueller Start getestet und von einem anderen PC im Netz erreichbar
- [ ] Feste IP-Adresse (DHCP-Reservierung oder statisch) eingerichtet
- [ ] Firewall-Regeln für Port 8000 und 80 angelegt
- [ ] Energiesparmodus/Ruhezustand deaktiviert
- [ ] Beide Aufgaben in der Aufgabenplanung für Autostart eingerichtet und
      nach Neustart getestet
- [ ] Backup-Ordner außerhalb der internen Festplatte konfiguriert
