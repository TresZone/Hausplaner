# Hausplaner

Hausplaner im Browser (TypeScript, Vite, React, Three.js). Aktueller Stand: **Phase 9** plus installierbare Web-App (PWA). Enthalten u. a.: zwei Darstellungen der 3D-Ansicht: „Planung“ (schlicht, schnell) und „Realistisch“ (prozedurale PBR-Texturen, Himmel und Sonne nach Tageszeit, Lampen als Lichtquellen, weiche Schatten, Ambient Occlusion, Bloom, Qualitätsstufen, Fotomodus), Material pro Fläche (Wandseiten, Boden, Decke, Fassade); dazu Möbelkatalog mit 8 Kategorien (Platzieren, Verschieben, Drehen, Skalieren in 2D und 3D, Draufsicht-Symbole im Grundriss, Instancing in 3D), Ich-Perspektive (WASD + Maus am PC, Joystick am Handy, Kollision, Schwerkraft) sowie 2D-Grundriss-Editor (Wände, Türen, Fenster, Raumerkennung mit m², Rückgängig/Wiederholen, Speichern/Laden) und 3D-Ansicht mit Orbit-Kamera, Licht und Schatten. Bedienbar mit Maus und Touch (Handy/Tablet), Hell- und Dunkelmodus. Beim Start, bei einem neuen Projekt, beim Öffnen einer Datei und beim Beispielhaus ist immer das Werkzeug „Auswählen“ aktiv, damit ein erstes Tippen nichts versehentlich zeichnet.

**Türen:** Türen haben Zarge, Türdrücker und Bänder und es gibt fünf Designs (Glatt, Kassette, Landhaus, Glas, Haustür) in fünf Oberflächen; Türen in Außenwänden werden automatisch als Haustür gezeigt. Beim Begehen öffnet und schließt man Türen mit E, einem Klick oder der Tür-Taste (Handy), in der 3D-Ansicht mit einem Doppelklick; geschlossene Türen versperren den Weg. Das Dateiformat hat dafür die Version 3, ältere Dateien werden automatisch übernommen.

## Starten

Voraussetzung: [Node.js](https://nodejs.org) ab Version 20.

```bash
npm install      # einmalig
npm run dev      # Entwicklungsserver, Adresse wird im Terminal angezeigt (meist http://localhost:5173)
npm test         # automatische Tests
npm run build:single   # eine einzelne HTML-Datei in dist-single/ (per Doppelklick startbar)
```

## Als App auf GitHub Pages (PWA)

`npm run build` erzeugt in `dist/` eine installierbare Web-App: Manifest (`public/manifest.webmanifest`), App-Icons (`public/icons/`), iOS-Vollbild-Tags (`index.html`) und einen Service Worker (`sw.js`, erzeugt von `serviceWorkerPlugin.ts`), damit die App nach dem ersten Öffnen auch offline startet. Alle Pfade sind relativ, die App läuft also auch unter `https://<name>.github.io/<repo>/`.

**Veröffentlichen:** Den Projektordner (ohne `node_modules`, `dist`, `dist-single`) ins Repository hochladen. Unter *Settings → Pages → Source* „GitHub Actions“ wählen. Der Workflow `.github/workflows/deploy.yml` testet, baut und veröffentlicht nach jedem Push auf `main`.

**Installieren:** iPhone: in Safari öffnen → Teilen → „Zum Home-Bildschirm“. Android/Chrome: Menü → „App installieren“. Neue Versionen lädt die App im Hintergrund, beim nächsten Start sind sie dann da.

## Ordnerstruktur

| Ordner | Inhalt |
| --- | --- |
| `src/model` | Zentrales Datenmodell (Projekt → Stockwerke → Wände, Öffnungen, Räume …), Befehle (Undo/Redo), Raumerkennung |
| `src/editor2d` | 2D-Editor: Ansicht (Zoom/Pan), Einrasten, Wandkonturen, Zeichnen, Eingabe |
| `src/viewer3d` | 3D-Ansicht: Szene aus dem Modell erzeugen (Wände mit Öffnungen, Böden, Decken, Fenster, Türen), Kamera; Darstellungen und Qualitätsstufen (`renderSettings`), Licht und Tageszeit (`lighting`, `daylight`), Texturen und Oberflächen (`textureCache`, `surfaceMaterials`), Effekte (`postProcessing`); `walk/` Ich-Perspektive mit Kollision und Schwerkraft |
| `src/catalog` | Türdesigns und -oberflächen samt Türgeometrie (`doors`); Möbelkatalog: Kategorien und Möbel aus Grundformen (daraus entstehen 3D-Modell und Draufsicht-Symbol), Platzierung und Einrasten an Wänden; Oberflächenmaterialien (`materials`) und im Code erzeugte Texturen (`texturePixels`) |
| `src/ui` | React-Oberfläche: Kopfleiste, Werkzeugleiste, Werkzeug-Einstellungen, Eigenschaften-Panel (am Handy von unten), Hinweise, Icons, Styles |
| `src/io` | JSON speichern/laden mit Versionsnummer, automatische Sicherung im Browser |
| `src/pwa` | Web-App: Service Worker anmelden, Statusleisten-Farbe passend zum Hell-/Dunkelmodus |
| `public` | Dateien, die unverändert mitkommen: Manifest und App-Icons |
| `src/utils` | Vektor-Mathematik, Geometrie, Formatierung, Store |

Einheit intern: Zentimeter. Grundriss-Koordinaten: x nach rechts, y nach unten.
