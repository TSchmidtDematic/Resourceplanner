# Lastenheft: Serveranfrage "Resource Planner"

> **Überholt (Stand 2026-11-24):** Dieses Dokument beschreibt die frühere
> Planung mit einem einzelnen Linux-Server und Docker Compose. Der aktuelle
> Zielbetrieb ist ein Kubernetes-Namespace (DEV und PRD, Azure Sweden Central).
> Maßgeblich sind jetzt `DEPLOYMENT_KUBERNETES.md` und die Manifeste in `k8s/`.
> Die Beschreibung der Software in Abschnitt 1 gilt weiter.

Dieses Dokument beschreibt, was für den produktiven Betrieb der Anwendung
"Resource Planner" von der IT bereitgestellt werden muss. Es richtet sich
an die IT-Abteilung im Rahmen einer Serveranfrage.

## 1. Kurzbeschreibung der Software

**Resource Planner** ist ein selbst entwickeltes, internes Web-Tool zur
Ressourcenplanung für Engineering und Inbetriebnahme. Es bildet ab:

- Mitarbeiterverwaltung (Abteilungen, Standorte, Qualifikationen, Visa)
- Projektverwaltung (Projekte, PSP-Struktur, Maschinentypen, Ausrüstung)
- Personaleinsatzplanung als Gantt-Chart (Buchungen, Abwesenheiten,
  Kapazitäts-/Auslastungsauswertung, Konflikterkennung)
- Auswertungen/Berichte (Excel-Export) und ein rollenbasiertes,
  mehrsprachiges (DE/EN/ES/LT) Web-Frontend

Genutzt wird die Anwendung von einer überschaubaren Anzahl interner
Mitarbeiter:innen (Planer, Administratoren, sowie lesend/eingeschränkt durch
die eingeplanten Mitarbeiter selbst) ausschließlich **innerhalb des
Firmennetzes** — kein Zugriff von außen/aus dem Internet vorgesehen.

**Technischer Aufbau:** Zwei schlanke Container auf einem Linux-Server —
ein Python/FastAPI-Backend (REST-API) und ein Reverse Proxy (Caddy), der das
statisch gebaute React-Frontend ausliefert und die API unter demselben
Origin bereitstellt. Als Datenbank kommt eine lokale SQLite-Datei zum
Einsatz, es wird **kein separater Datenbankserver benötigt**.

## 2. Angeforderte Ressourcen

### 2.1 Server

- 1× (virtueller) Server, dauerhaft im Firmennetz erreichbar
- **Betriebssystem:** **Linux** (Debian 12 / Ubuntu 22.04 LTS oder neuer,
  gerne nach IT-Standard). Die Anwendung wird als Docker-Container
  betrieben; unter Linux ist die Docker Engine lizenzkostenfrei, während
  Docker Desktop unter Windows kostenpflichtige Lizenzbedingungen für den
  Firmeneinsatz hat.
- **Hardware:** sehr geringe Anforderungen, da kleines internes Tool ohne
  externen Datenbankserver:
  - CPU: 2 vCPU ausreichend
  - RAM: 4 GB ausreichend
  - Festplatte: 20 GB (Anwendung + Datenbank + Backups sind klein; für
    Backups zusätzlich Platz einplanen, siehe 3.2)

### 2.2 Laufzeitumgebung (einmalig zu installieren)

- **Docker Engine** inkl. Docker-Compose-Plugin (Paket aus dem
  Distributions-Repository)
- Sonst **nichts** — Python, Node.js und alle Bibliotheken stecken in den
  Container-Images und müssen nicht auf dem Server gepflegt werden
- `sudo`-Rechte für den Anwendungsentwickler zur Erstinstallation und für
  spätere Updates

*Falls Container im Firmenstandard nicht zulässig sind:* Ein nativer Betrieb
mit systemd + Caddy ist ebenfalls dokumentiert und braucht dann Python 3.11+
und Caddy auf dem Server (Node.js nur zum Bauen, kann extern erfolgen).

### 2.3 Netzwerk

- **Feste IP-Adresse** für den Server (oder DNS-Eintrag, siehe Hinweis
  unten) — wird von den Kolleg:innen zum Aufruf im Browser benötigt
- Freigabe folgender Ports für eingehende Verbindungen **aus dem internen
  Firmennetz** (kein Internet-Zugriff nötig):
  - **443/TCP** — Anwendung (HTTPS)
  - **80/TCP** — nur zur automatischen Weiterleitung auf HTTPS
- Die Backend-API ist **nicht** direkt erreichbar und braucht keine
  Firewall-Freigabe; sie wird intern über denselben Port 443 bereitgestellt.
- Kein ausgehender Internetzugriff der Anwendung im Betrieb nötig (nur
  einmalig beim Bauen der Container-Images für den Bezug der Abhängigkeiten)
- **HTTPS** ist aktiv. Verwendet wird standardmäßig ein selbstsigniertes
  Zertifikat aus der eingebauten lokalen CA des Reverse Proxy. Falls IT ein
  Zertifikat aus der firmeneigenen PKI bereitstellt, kann dieses stattdessen
  eingebunden werden — bitte kurz Rücksprache halten.
- Aufruf über **IP-Adresse oder DNS-Namen** ist gleichermaßen möglich.

### 2.4 Speicher / Datensicherung

- Ein Ordner (lokal auf dem Server oder ein Netzlaufwerk/eine Freigabe per
  CIFS/NFS, auf die der Server schreibend zugreifen kann) als Ziel für
  automatische Datenbank-Backups. Die Anwendung bringt eine eingebaute Backup-Funktion
  mit (konfigurierbare Häufigkeit/Uhrzeit), es wird lediglich ein
  beschreibbarer Zielpfad benötigt — idealerweise **nicht** auf derselben
  Festplatte wie die Anwendung selbst, damit ein Festplattendefekt nicht
  gleichzeitig Datenbank und Backup vernichtet.

### 2.5 Berechtigungen

- Die Container laufen unter einem unprivilegierten Benutzer (nicht als
  root); ein eigenes Dienstkonto muss die IT nicht anlegen.
- Zugriff/Rechte für den Anwendungsentwickler, um die Anwendung initial
  einzurichten sowie künftige Updates einzuspielen (SSH-Zugang, Mitglied der
  Gruppe `docker` bzw. `sudo`)

## 3. Betrieb

- **Autostart:** Die Container starten nach einem Server-Neustart selbst
  wieder (`restart: unless-stopped`), sofern der Docker-Dienst beim Systemstart
  aktiviert ist (`systemctl enable docker`). Es ist keine zusätzliche
  Einrichtung durch die IT nötig.
- **Zeitzone:** Der Server sollte auf `Europe/Berlin` stehen bzw. die
  Anwendung wird entsprechend konfiguriert — die eingebaute Backup-Automatik
  arbeitet mit Ortszeit.
- **Wartungsfenster:** Bei Betriebssystem-Updates mit Neustart kommt es zu
  kurzer Ausfallzeit; ein reguläres Wartungsfenster außerhalb der
  Kernarbeitszeit ist ausreichend, es gibt keine
  24/7-Verfügbarkeitsanforderung.
- **Monitoring:** Kein spezielles Monitoring erforderlich; ein einfacher
  Health-Check-Endpunkt (`/api/health`) ist vorhanden, falls IT das in ein
  bestehendes Monitoring einbinden möchte.

## 4. Sicherheit & Datenschutz

- Eigene Benutzerverwaltung mit Login (E-Mail/Passwort) innerhalb der
  Anwendung, keine Anbindung an Active Directory/SSO vorgesehen
- Zugriff ausschließlich aus dem internen Firmennetz (kein Internet-Zugang)
- Verarbeitet werden interne Mitarbeiter- und Projektdaten (u. a. Namen,
  Qualifikationen, Einsatzzeiten) — keine besonderen Kategorien
  personenbezogener Daten; ggf. Rücksprache mit Datenschutzbeauftragtem,
  ob eine Meldung/Freigabe nötig ist

## 5. Offene Punkte (bitte vor Einreichung ergänzen)

- [ ] Gewünschter/zugewiesener Servername bzw. IP-Adresse:
- [ ] Kostenstelle / Budgetverantwortlicher:
- [ ] Erwartete Anzahl gleichzeitiger Nutzer: ca. ____
- [ ] Linux-Distribution nach IT-Standard:
- [ ] Container zulässig (ja/nein — falls nein: nativer Betrieb, siehe 2.2):
- [ ] Zertifikat aus firmeneigener PKI gewünscht (ja/nein):
- [ ] Ansprechpartner IT für Einrichtung:
