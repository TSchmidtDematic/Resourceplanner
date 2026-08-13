# Lastenheft: Serveranfrage "Resource Planner"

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

**Technischer Aufbau:** Zwei schlanke Prozesse auf einem Server —
ein Python/FastAPI-Backend (REST-API) und ein statisch ausgeliefertes
React-Frontend. Als Datenbank kommt eine lokale SQLite-Datei zum Einsatz,
es wird **kein separater Datenbankserver benötigt**.

## 2. Angeforderte Ressourcen

### 2.1 Server

- 1× (virtueller) Server, dauerhaft im Firmennetz erreichbar
- **Betriebssystem:** Windows Server (2019 oder neuer) bevorzugt — die
  Anwendung ist plattformunabhängig (Python/Node.js), ein Linux-Server ist
  ebenso möglich, falls das dem IT-Standard entspricht
- **Hardware:** sehr geringe Anforderungen, da kleines internes Tool ohne
  externen Datenbankserver:
  - CPU: 2 vCPU ausreichend
  - RAM: 4 GB ausreichend
  - Festplatte: 20 GB (Anwendung + Datenbank + Backups sind klein; für
    Backups zusätzlich Platz einplanen, siehe 3.2)

### 2.2 Laufzeitumgebung (einmalig zu installieren)

- **Python 3.11 oder neuer** (inkl. pip)
- **Node.js (aktuelle LTS-Version)** — wird nur einmalig benötigt, um das
  Frontend zu bauen; kann alternativ auch extern gebaut werden, dann
  entfällt diese Anforderung auf dem Server selbst
- Lokale Administratorrechte für die Erstinstallation und für spätere
  Updates der Anwendung

### 2.3 Netzwerk

- **Feste IP-Adresse** für den Server (oder DNS-Eintrag, siehe Hinweis
  unten) — wird von den Kolleg:innen zum Aufruf im Browser benötigt
- Freigabe folgender Ports für eingehende Verbindungen **aus dem internen
  Firmennetz** (kein Internet-Zugriff nötig):
  - **8000/TCP** — Backend-API
  - **80/TCP** (oder ein anderer von IT vorgegebener Port) — Frontend
- Kein ausgehender Internetzugriff der Anwendung selbst nötig (nach der
  Erstinstallation der Abhängigkeiten)
- *Hinweis:* Aktuell ist die Anwendung so konfiguriert, dass sie nur über
  eine IP-Adresse (nicht per Servername/DNS) und nur über HTTP (kein HTTPS)
  erreichbar ist. Falls IT einen Servernamen oder HTTPS/Reverse-Proxy
  vorschreibt, bitte vorab Rücksprache mit dem Anwendungsentwickler halten,
  da dafür eine kleine Anpassung in der Anwendung nötig ist.

### 2.4 Speicher / Datensicherung

- Ein Ordner (lokal auf dem Server oder ein Netzlaufwerk/eine Freigabe, auf
  die der Server schreibend zugreifen kann) als Ziel für automatische
  Datenbank-Backups. Die Anwendung bringt eine eingebaute Backup-Funktion
  mit (konfigurierbare Häufigkeit/Uhrzeit), es wird lediglich ein
  beschreibbarer Zielpfad benötigt — idealerweise **nicht** auf derselben
  Festplatte wie die Anwendung selbst, damit ein Festplattendefekt nicht
  gleichzeitig Datenbank und Backup vernichtet.

### 2.5 Berechtigungen

- Ein Dienstkonto bzw. Nutzerkonto, unter dem die beiden Anwendungs-
  prozesse dauerhaft laufen (Windows-Dienst oder geplante Aufgabe)
- Zugriff/Rechte für den Anwendungsentwickler, um die Anwendung initial
  einzurichten sowie künftige Updates einzuspielen (Dateien kopieren,
  Prozess neu starten)

## 3. Betrieb

- **Autostart:** Die beiden Prozesse (Backend, Frontend) sollen nach einem
  Server-Neustart automatisch wieder starten — z. B. als Windows-Dienst
  oder über die Aufgabenplanung ("bei Systemstart ausführen").
- **Wartungsfenster:** Bei Windows-Updates mit Neustart kommt es zu kurzer
  Ausfallzeit; ein reguläres Wartungsfenster außerhalb der Kernarbeitszeit
  ist ausreichend, es gibt keine 24/7-Verfügbarkeitsanforderung.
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
- [ ] Windows Server oder Linux (falls IT-Vorgabe abweicht):
- [ ] Ansprechpartner IT für Einrichtung:
