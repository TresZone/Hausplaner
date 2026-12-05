<div align="center">

<img src="public/icons/icon-192.png" alt="" width="96" height="96" />

# Hausplaner

**Grundriss zeichnen, einrichten und das eigene Haus in 3D begehen – direkt im Browser, am PC, Tablet und Handy.**

### [▶ Hausplaner jetzt öffnen](https://treszone.github.io/Hausplaner/)

Kostenlos · keine Anmeldung · keine Installation nötig · funktioniert auch offline

[![Veröffentlichung](https://github.com/TresZone/Hausplaner/actions/workflows/deploy.yml/badge.svg)](https://github.com/TresZone/Hausplaner/actions/workflows/deploy.yml)

</div>

![Grundriss und realistische 3D-Ansicht nebeneinander](docs/screenshots/beides.jpg)

## Was kann der Hausplaner?

**Leicht einsteigen**
- Ein Startbildschirm begrüßt dich bei jedem Start: beim ersten Mal mit **Tutorial starten**, später mit **Weitermachen mit „Name deines Hauses“** (mit kleinem Grundriss), dazu **Neue Zeichnung** (fragt nach dem Namen des Hauses) und **Datei laden**. Wer direkt weitermachen will, stellt das unter **Einstellungen › Beim Start** um
- Den Namen des Hauses änderst du im Panel, wenn nichts ausgewählt ist
- Sanfte, kurze Animationen: Die App baut sich beim Start auf, der Startbildschirm blendet sich ein und wird nach deiner Wahl wie ein Blatt vom Block abgerissen und fliegt zur Seite weg, unter dem großen Logo entsteht der Schriftzug „Hausplaner“ wie eine Skizze aus gestrichelten Hilfslinien und wird dann nachgezeichnet, im Hintergrund der Startseite zeichnen sich feine Konstruktionslinien, eine Hausansicht und ein kleiner Grundriss, der kleine Grundriss bei „Weitermachen“ zeichnet sich selbst, Werkzeuge, Dialoge und Ansichten gleiten herein. Ist am Gerät „Bewegung reduzieren“ eingeschaltet, bleibt alles ruhig
- Das Tutorial führt in 20 kurzen Schritten durch die ganze App – Zeichnen, Türen und Fenster, Räume, Materialien, Stockwerke, Treppen, Möbel, Garten, 3D, Begehen, Fotos und Speichern. Es zeigt jeweils auf die richtige Stelle, ohne sie zu verdecken (der blaue Rahmen bleibt auch an Notch, Home-Leiste und Bildschirmrand ganz sichtbar), und du kannst alles gleich ausprobieren. Wiederholen: **Menü › Einstellungen › Tutorial starten**

**Grundriss zeichnen**
- Wände ziehen, Türen und Fenster einsetzen – mit Einrasten an Raster und Winkeln und Maßangaben
- Türen in fünf Designs (Glatt, Kassette, Landhaus, Glas, Haustür) und fünf Oberflächen, mit Zarge und Türgriff
- Räume werden automatisch erkannt, die Wohnfläche in m² steht gleich daneben
- Mehrere Stockwerke, Treppen und ein Dach
- Treppen mit Geländer nach Wahl (Ohne, Holz, Edelstahl, Glas): an freien Seiten das Geländer, an Wänden ein passender Handlauf (Holz oder Edelstahl), oben um die Öffnung im selben Stil. Die Deckenöffnung ist nur so groß, wie es die Kopfhöhe (2 m) verlangt
- Garten und Außenbereich: Rasen, Terrasse, Wege, Kies, Beete, Teich und Bäume
- **Garage:** Wände wie bei einem Raum ziehen, eine Tür einsetzen und als Design **Garagentor** wählen (Sektionaltor, wird automatisch 2,50 × 2,125 m groß). Beim Begehen fährt das Tor langsam nach oben unter die Decke, in den Raum hinein; **Läuft zur anderen Seite** dreht die Richtung um. Im Grundriss zeigt eine gestrichelte Fläche, wo das offene Tor unter der Decke liegt

**Einrichten**
- Rund 100 Möbel und Gegenstände in Kategorien wie Wohnen, Schlafen, Küche, Bad, Büro, Beleuchtung, Deko, Außen und **Garage & Auto** (Carport, Doppelcarport, Kleinwagen, Kombi, SUV, Wallbox, Schwerlastregal). Unter dem Carport läuft man beim Begehen hindurch, nur die Pfosten halten auf
- Möbel platzieren, verschieben, drehen und in der Größe ändern – im Grundriss und in 3D
- Farben und Materialien für jede Fläche: Wände innen und außen, Böden, Decken

**In 3D erleben**
- Zwei Darstellungen: **Planung** (schlicht und schnell) und **Realistisch** (echte Materialien, Licht und Schatten)
- Tageszeit einstellen: Sonne und Himmel wandern mit, abends gehen die Lampen an
- **Begehen:** In Ich-Perspektive durchs Haus laufen, Treppen hinauf und hinunter, Türen öffnen und schließen (eine geschlossene Tür hält das Lampenlicht im Raum)
- **VR mit Meta Quest:** Mit der VR-Brille durch das Haus gehen (Knopf **VR** in der 3D-Ansicht, erscheint nur, wenn der Browser eine Brille findet). Linker Stick gehen, rechter Stick drehen (30°-Schritte) oder nach vorn halten zum Teleportieren, Trigger öffnet Türen und Garagentore. Im Raum herumgehen geht auch, Wände halten dich auf. Siehe [VR mit Meta Quest](#vr-mit-meta-quest)
- Fotomodus für schöne Bilder des Entwurfs (am PC bis 2560 px, am Handy und Tablet bis 1600 px – dort mit etwas sparsameren Schatten, damit der Speicher des Geräts reicht)
- Eine dünne blaue Linie oben im Zeichen- bzw. 3D-Bereich zeigt, wenn die App kurz arbeitet (3D-Ansicht aufbauen, Lampen, Tageszeit, Begehen, Export)

**Speichern und weitergeben**
- Wird automatisch im Browser gesichert, nichts geht verloren
- Als Datei speichern und später wieder öffnen
- Export als Bild (PNG), als druckfertiger Plan (PDF) oder als 3D-Modell (glTF)
- **Mit Claude bearbeiten:** Die App kopiert einen fertigen Auftrag samt Plan, du fügst ihn in deinen eigenen Claude-Chat ein und holst die Antwort über **Aus Zwischenablage laden** zurück – mit Rückgängig
- Offenes Dateiformat: [docs/PLAN-FORMAT.md](docs/PLAN-FORMAT.md) beschreibt es so, dass Claude oder andere KI-Assistenten Grundrisse (z. B. aus einem Bild) als Hausplaner-Datei erstellen können

## Bilder

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/tag.jpg" alt="Realistische 3D-Ansicht am Tag" /></td>
    <td width="50%"><img src="docs/screenshots/nacht.jpg" alt="Realistische 3D-Ansicht am Abend mit eingeschalteten Lampen" /></td>
  </tr>
  <tr>
    <td align="center">Realistische Ansicht am Tag</td>
    <td align="center">Am Abend mit Lampenlicht</td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/handy-plan.jpg" alt="Grundriss auf dem Handy" width="300" /></td>
    <td width="50%" align="center"><img src="docs/screenshots/handy-3d.jpg" alt="3D-Ansicht auf dem Handy" width="300" /></td>
  </tr>
  <tr>
    <td align="center">Grundriss auf dem Handy</td>
    <td align="center">3D-Ansicht auf dem Handy</td>
  </tr>
</table>

## Als App installieren

Der Hausplaner lässt sich wie eine normale App auf den Startbildschirm legen. Danach startet er im Vollbild und funktioniert auch ohne Internet.

| Gerät | So geht's |
| --- | --- |
| **iPhone / iPad** | Den [Link](https://treszone.github.io/Hausplaner/) in **Safari** öffnen → Teilen-Symbol → **„Zum Home-Bildschirm"** |
| **Android** | Den Link in **Chrome** öffnen → Menü (⋮) → **„App installieren"** |
| **PC / Mac** | Den Link in **Chrome** oder **Edge** öffnen → Installieren-Symbol rechts in der Adressleiste |

Neue Versionen lädt die App von selbst im Hintergrund. Beim nächsten Start sind sie da.

## VR mit Meta Quest

**Am PC (empfohlen, volle Qualität):**
1. Die Link-App von Meta auf dem PC installieren und starten (heißt je nach Version „Meta Quest Link“ oder „Meta Horizon Link“). In der App unter *Einstellungen › Allgemein* Meta Quest Link als **aktive OpenXR-Laufzeit** festlegen.
2. Brille per Kabel (Link) oder WLAN (Air Link) verbinden, in der Brille **Quest Link** starten.
3. Am PC in **Chrome oder Edge** den Hausplaner öffnen, 3D-Ansicht wählen, auf **VR** klicken und die Brille aufsetzen.

**Direkt in der Brille:** Den Link im **Meta Quest Browser** öffnen und auf **VR** tippen. Die App wählt dort automatisch eine niedrigere Qualitätsstufe, damit es flüssig bleibt.

| Bedienung | Wirkung |
| --- | --- |
| Linker Stick | gehen (in Blickrichtung), drücken: schneller |
| Rechter Stick links / rechts | um 30° drehen |
| Rechter Stick nach vorn halten, loslassen | Teleport-Bogen zielen und hinspringen (blau = geht, rot = geht nicht) |
| Trigger oder A / X | Tür oder Garagentor öffnen / schließen (draufzeigen oder davorstehen) |
| B / Y | Hilfe an der linken Hand ein- und ausblenden |
| Echtes Gehen im Raum | geht mit, Wände und Möbel halten dich auf |

Ambient Occlusion und Bloom wirken nur auf ein flaches Bild und fallen in VR deshalb weg. Damit die Räume trotzdem nicht flach wirken, zeichnet die Darstellung „Realistisch“ nur in VR einen Ersatz: einen weichen, vorberechneten Schatten in Raumecken, entlang der Wände (am Boden und unter der Decke) und unter Möbeln, dazu einen sanften Leuchtschein um eingeschaltete Lampen. Die normale Planung und „Realistisch“ am Bildschirm bleiben dabei unverändert. Licht, Schatten, Materialien, Himmel und Lampen gibt es in VR wie gewohnt.

Grenzen: VR braucht eine sichere Adresse (https, wie bei GitHub Pages) und klappt nicht in Firefox und Safari am PC. Erscheint der Knopf **VR** nicht, ist meist die OpenXR-Laufzeit nicht auf Link gestellt oder Link noch nicht verbunden; nach dem Verbinden die Seite neu laden.

## Bedienung in Kürze

Am **PC** mit Maus oder Trackpad, am **Handy und Tablet** mit den Fingern: Zwei Finger zoomen und verschieben, langes Drücken ersetzt den Rechtsklick. Beim Begehen steuert man am Handy mit einem Joystick und wischt zum Umschauen.

Am **Handy** hat die Werkzeugleiste vier große Knöpfe: **Auswählen**, **Bauen**, **Möbel** und **Garten**. Unter **Bauen** stecken Wand, Tür, Fenster und Treppe – ein Tipp darauf öffnet die Auswahl, der Knopf zeigt danach das gewählte Werkzeug an.

| Taste | Wirkung |
| --- | --- |
| Mausrad | Zoomen |
| Strg + Z / Strg + Y | Rückgängig / Wiederholen |
| Entf | Auswahl löschen |
| R | Möbel drehen |
| F | Ganzen Grundriss zeigen |
| V · W · T · N · M · G | Werkzeug: Auswählen · Wand · Tür · Fenster · Möbel · Garten |
| W A S D + Maus | Laufen beim Begehen |
| Strg + S / Strg + O | Speichern / Öffnen |

Ein Tipp auf das **Haus-Symbol** oben links öffnet das Menü (Neu, Öffnen, Exportieren, Beispielhaus, Mit Claude bearbeiten, Einstellungen). Daneben speichert das **Speichern-Symbol** direkt. Unter **Haus-Menü → Beispielhaus laden** gibt es ein fertig eingerichtetes Haus zum Ausprobieren.

## Deine Daten bleiben bei dir

- Der Hausplaner läuft komplett in deinem Browser. Es gibt keinen Server, keine Anmeldung, kein Tracking und keine Werbung.
- Deine Pläne werden nur auf deinem Gerät gespeichert (im Browser oder als Datei, wenn du sie speicherst).
- Alle Texturen, Möbel und Symbole werden im Programm selbst erzeugt. Es werden keine Inhalte von fremden Servern nachgeladen.
- „Mit Claude bearbeiten“ nutzt nur die Zwischenablage: Die App schickt nichts ins Internet. Was du in deinen Claude-Chat einfügst, entscheidest du selbst.

## Rückmeldung

Der Hausplaner ist ein privates Hobbyprojekt und wird laufend weiterentwickelt. Fehler gefunden oder eine Idee? Gerne als [Issue](https://github.com/TresZone/Hausplaner/issues) melden.

---

<details>
<summary><b>English summary</b></summary>

**Hausplaner** is a free house planner that runs entirely in the browser (German interface). Draw floor plans with walls, doors, windows, several floors, stairs and a roof, furnish them from a catalogue of about 100 items, pick materials and colours for every surface, and explore the result in 3D – either as a simple planning view or a realistic view with daylight, lamps and soft shadows, including a first-person walk-through and a VR mode for Meta Quest (WebXR, in the headset's browser or via Quest Link on a PC). Works with mouse and touch, can be installed as an app on phones, tablets and desktops, and keeps working offline. No account, no server, no tracking: your plans stay on your device.

**[Open the app](https://treszone.github.io/Hausplaner/)**

</details>

## Für Entwickler

Gebaut mit TypeScript, React, [Three.js](https://threejs.org) und Vite, getestet mit Vitest. Voraussetzung zum Mitbauen: [Node.js](https://nodejs.org) ab Version 20.

```bash
npm install            # einmalig
npm run dev            # Entwicklungsserver (meist http://localhost:5173)
npm test               # automatische Tests
npm run build          # installierbare Web-App in dist/
npm run build:single   # alles in einer einzelnen HTML-Datei in dist-single/
```

**Veröffentlichung:** Nach jedem Push auf `main` testet, baut und veröffentlicht der Workflow `.github/workflows/deploy.yml` die App auf GitHub Pages (Einstellung: *Settings → Pages → Source: GitHub Actions*). Alle Pfade sind relativ, die App läuft also unter jeder Unteradresse. Der Service Worker (`sw.js`, erzeugt von `serviceWorkerPlugin.ts`) bekommt bei jedem Build einen neuen Cache-Namen, damit Updates auch auf installierten Apps ankommen.

**Grundsätze:** Ein zentrales Datenmodell ist die einzige Wahrheit – Grundriss und 3D-Szene werden daraus erzeugt. Jede Änderung läuft über einen Befehl (Rückgängig/Wiederholen). Gespeicherte Dateien tragen eine Versionsnummer und ältere Dateien werden beim Öffnen automatisch umgewandelt. Einheit intern: Zentimeter, Grundriss-Koordinaten: x nach rechts, y nach unten.

**Stand:** Grundriss-Editor, Stockwerke, Treppen, Dach, Außengelände, Garage mit Garagentor, Carport und Autos, Möbelkatalog, Materialien, beide 3D-Darstellungen, Begehung, VR-Modus (WebXR), Export und installierbare Web-App sind fertig. Dateiformat: Version 5. Aktuell geht es um Verbesserungen, Fehlerbehebungen und neue Funktionen.

<details>
<summary><b>Ordnerstruktur</b></summary>

| Ordner | Inhalt |
| --- | --- |
| `src/model` | Zentrales Datenmodell (Projekt → Stockwerke → Wände, Öffnungen, Räume …), Befehle (Rückgängig/Wiederholen), Raumerkennung |
| `src/editor2d` | 2D-Editor: Ansicht (Zoom/Verschieben), Einrasten, Wandkonturen, Zeichnen, Eingabe |
| `src/viewer3d` | 3D-Ansicht: Szene aus dem Modell erzeugen, Kamera, Darstellungen und Qualitätsstufen (`renderSettings`), Licht und Tageszeit (`lighting`, `daylight`), Türen und Garagentore (`doors`), Treppengeländer (`railings`), Texturen und Oberflächen (`textureCache`, `surfaceMaterials`), Effekte (`postProcessing`); `walk/` Ich-Perspektive mit Kollision und Schwerkraft; `xr/` VR-Modus (WebXR): Steuerung mit Controllern (`vrInput`), Gehen, Drehen und Teleport (`locomotion`), Controller-Modelle, Teleport-Bogen und Hilfe (`vrScenery`), Qualität in der Brille (`vrSupport`), Ersatz für Ambient Occlusion und Bloom nur in VR (`vrShading`) |
| `src/catalog` | Türdesigns und Türgeometrie samt Garagentor-Schiene (`doors`); Möbelkatalog: Kategorien und Möbel aus Grundformen (daraus entstehen 3D-Modell und Draufsicht-Symbol), Platzierung, Oberflächenmaterialien (`materials`) und im Code erzeugte Texturen (`texturePixels`) |
| `src/ui` | React-Oberfläche: Kopfleiste, Werkzeugleiste (am Handy gruppiert), Eigenschaften-Panel (am Handy von unten), Startbildschirm (`WelcomeDialog`) mit skizziertem Schriftzug (`SketchWordmark`, Buchstaben als eigene Linien in `sketchLettering`, keine Schriftdatei) und Skizzen-Hintergrund (`SketchBackdrop` mit `sketchBackdrop`), Tutorial (`Tour` mit den Schritten in `tourSteps`), Animations-Helfer (`motion`), Hinweise, Icons, Styles |
| `src/io` | Speichern/Laden als JSON mit Versionsnummer (prüft und repariert auch fremde Dateien), automatische Sicherung, Export (PNG, PDF, glTF), Austausch mit Claude über die Zwischenablage (`claudeExchange`) |
| `src/pwa` | Web-App: Service Worker anmelden, Updates, dunkle Statusleiste (Uhrzeit, Akku) in der iPhone-App und im Browser, `viewportGuard` (hält die App nach dem Drehen des Handys an ihrem Platz) |
| `src/utils` | Vektor-Mathematik, Geometrie, Formatierung, Store, `busy` (Ladeanzeige für alles, was dauert) |
| `public` | Dateien, die unverändert mitkommen: Manifest und App-Icons |
| `docs` | [Dateiformat für KI-Assistenten und eigene Werkzeuge](docs/PLAN-FORMAT.md) mit Beispieldatei und JSON-Schema; `screenshots/` Bilder für diese Seite (gehören nicht zur App) |

</details>

**Fremde Inhalte:** Keine. Texturen, Möbel, Icons und App-Symbole sind selbst erstellt bzw. werden im Code erzeugt. Die Schrift ist die Systemschrift des Geräts. Eingebundene Bibliotheken (React, Three.js) stehen unter der MIT-Lizenz.
