# Hausplaner-Dateiformat (für KI-Assistenten und eigene Werkzeuge)

Diese Seite beschreibt das Dateiformat des Hausplaners so, dass **Claude oder ein anderer KI-Assistent** daraus eine Datei erzeugen kann, die sich in der App öffnen lässt – zum Beispiel aus einem Grundriss-Bild (PNG/PDF) oder einer Beschreibung.

> **Kurzanleitung für Menschen:** Sag deinem Claude zum Beispiel:
> *„Lies https://github.com/TresZone/Hausplaner/blob/main/docs/PLAN-FORMAT.md und erstelle aus meinem Grundriss (Bild im Anhang) eine Hausplaner-Datei. Antworte mit der vollständigen JSON-Datei in einem Codeblock.“*
> Die Antwort speicherst du als Datei mit der Endung `.hausplan.json` und öffnest sie im Hausplaner über **Haus-Menü → Öffnen**. Oder einfacher: Antwort kopieren und **Haus-Menü → Mit Claude bearbeiten → 2. Antwort** wählen.
>
> Noch bequemer geht es aus der App heraus: **Haus-Menü → Mit Claude bearbeiten** kopiert einen fertigen Auftrag samt aktuellem Plan, den du in deinen Claude-Chat einfügst. Die App selbst schickt dabei nichts ins Internet.

Dazugehörige Dateien:

- [`beispiel-plan.hausplan.json`](beispiel-plan.hausplan.json) – kleines, vollständiges Beispiel (ein Geschoss, zwei Räume, Türen, Fenster, Möbel, gespiegeltes Ecksofa, Platzhalter, Dach, Terrasse)
- [`beispiel-haus-komplett.hausplan.json`](beispiel-haus-komplett.hausplan.json) – großes Beispiel mit fast allen Funktionen: zwei Geschosse und Dachgeschoss mit Schrägen, Gaube, Dachfenstern und Dachbodentreppe, Treppen nach Maß, Garage mit eigenem Dach, Küche über Eck mit Design und Licht, Bad, Ankleide über Eck, Solarmodule, Garten und Gelände
- [`plan-format.schema.json`](plan-format.schema.json) – JSON-Schema zum Prüfen

**Welche Fassung lesen?** Diese Seite gibt es für die Hauptversion und für die Testversion (Beta). Die Beta kann ein neueres Format haben. Nimm die Fassung, die zu deiner App passt:

- Hauptversion: `https://github.com/TresZone/Hausplaner/blob/main/docs/PLAN-FORMAT.md`
- Beta: `https://github.com/TresZone/Hausplaner/blob/codex/realistische-hausbesichtigung/docs/PLAN-FORMAT.md`

Wer die Seite als reinen Text braucht (viele KI-Assistenten lesen ihn zuverlässiger), ersetzt `github.com/TresZone/Hausplaner/blob/` durch `raw.githubusercontent.com/TresZone/Hausplaner/`.

**Was der Plan alles enthalten kann**

| Was | Feld | Abschnitt |
| --- | --- | --- |
| Stockwerke, Wände, Wandfarben | `floors`, `walls`, `materialLeftId` / `materialRightId` | 2, 3, 9 |
| Türen (auch Garagentor, Schiebetür, Terrassentür, offener Durchgang) und Fenster mit Öffnungsart und Rahmenfarbe | `openings` | 4 |
| Eckfenster, festes Feld unten im Fenster, Rollläden und Raffstores | `corner`, `fixedBelow`, `shade` | 4 |
| Halbhohe Fliesen, Sockel, Holzfelder in der Fassade | `panels` | 3 |
| Keller mit Lichtschächten | `floors` mit negativer `elevation` | 2 |
| Balkon, Dachterrasse, französischer Balkon, Luftraum (Galerie) | `objects`, `railing` | 6 |
| Vordach, Eingangsstufen, Hausnummer, Briefkasten, Zaun, Mauer, Tor, Markise | `objects` | 6, 10 |
| Raumnamen, Böden, Decken, abgehängte Decke mit Lichtband | `rooms`, `cove` | 5 |
| Möbel, Lampen, Bad, Küche, Technik, Pflanzen, Autos, Gartenmöbel | `objects` | 6, 10 |
| Möbel gespiegelt, in anderer Größe, ohne Seitenwand, zugeklappt | `mirrored`, `scale`, `openSides`, `folded` | 6 |
| Möbeldesigns: Stil, Farben, Fronten, Griffe, Rückwand, Füße, Polster | `design`, `designs` | 6 |
| Deko pro Raum oder Möbelstück: Gedecke, Vasen, Bücher, Handtücher | `decor` | 5, 6 |
| Licht unter Schränken, am Sockel, hinter Spiegel und Fernseher, an Treppenstufen | `indirect` | 6 |
| Lichtschalter, Dimmer, Rollladenschalter, Steckdosen, Raumthermostat, Rauchmelder und was ein Schalter schaltet | `objects`, `controls` | 6, 10 |
| Treppen nach Maß mit Geländer, Holz und Farben der Treppe | `stair`, `railing`, `design` | 6 |
| Dach, Dächer von Anbauten, Dachrinne, Schornstein, Solarmodule | `roof`, `annexRoofs`, `gutter`, `solar` | 7 |
| Dachgeschoss mit Schrägen: Kniestock, offen bis zum First, Dachfenster, Gauben, Dachbodentreppe | `knee`, `open`, `objects` | 7 |
| Garten, Straße, Nachbarhäuser, Hang, Grundstück | `site` | 8 |

**Nicht in der Datei:** Uhrzeit, Datum und Sonnenstand, Lampen an oder aus, Detailgrad, Kamera, ob eine Tür gerade offen steht und was man beim Begehen an Schaltern und Rollläden verstellt hat. Das stellt man in der App ein. Raumflächen, Decken, Treppenlöcher, durchgehende Arbeitsplatten und die Zahl der Solarmodule berechnet die App selbst.

---

## 1. Grundregeln

| Regel | Bedeutung |
| --- | --- |
| **Einheit** | Alle Maße in **Zentimetern** (cm). |
| **Koordinaten** | Grundriss von oben: **x nach rechts, y nach unten** (wie Pixel in einem Bild). Der Ursprung ist frei wählbar; üblich ist die linke obere Hausecke bei (0, 0). |
| **ids** | Jedes Element hat eine `id` (Text), die **im ganzen Projekt eindeutig** ist, z. B. `"wall_eg_3"`. Türen und Fenster verweisen über `wallId` auf ihre Wand. |
| **Version** | `"version": 25` (aktuelles Format). Ältere Versionen werden beim Öffnen automatisch umgewandelt. |
| **Reines JSON** | Keine Kommentare, keine abschließenden Kommas. |
| **Ausrichtung** | Den Plan **so übernehmen, wie er gezeichnet ist** (oben im Bild = kleines y), auch wenn Norden nicht oben liegt. Drehen geht später in der App mit einem Klick (Haus-Panel → Ausrichtung → Grundriss drehen). |

Grundgerüst:

```json
{
  "format": "hausplaner",
  "version": 25,
  "id": "project_1",
  "name": "Mein Haus",
  "mode": "offline",
  "floors": [],
  "materials": [],
  "site": { "areas": [] }
}
```

`floors` enthält die Stockwerke, das unterste zuerst (Abschnitt 2), `site.areas` die Gartenflächen (Abschnitt 8). `materials` bleibt immer leer. Optional kommt `designs` dazu (eigene Designvorlagen, Abschnitt 6).

## 2. Stockwerke (`floors`)

```json
{ "id": "floor_eg", "name": "Erdgeschoss", "elevation": 0, "height": 275,
  "walls": [], "openings": [], "rooms": [], "objects": [] }
```

- `elevation`: Höhe des Fußbodens über dem Gelände. Erdgeschoss `0`, Obergeschoss = `elevation + height` des Geschosses darunter (z. B. `275`). Fehlt der Wert, stapelt die App die Geschosse selbst.
- **Keller (ab Format 23):** ein Geschoss **unter** dem Erdgeschoss, zuerst in der Liste, `elevation` = −`height` (z. B. `-275`), Name „Kellergeschoss“. Das Erdgeschoss bleibt bei `0`, Garten und Gelände gehören weiter zum Erdgeschoss. Die Außenwände liegen meist genau unter denen des Erdgeschosses. Die Treppe steht im Keller und führt ins Erdgeschoss, das Loch entsteht von selbst. Kellerfenster sitzen hoch und klein, z. B. `100 × 50` mit `sillHeight: 170`; liegt das Gelände davor höher, baut die App von selbst einen Lichtschacht mit Gitterrost. Am Hang (`site.terrain`) schauen Kellerfenster und Kellertüren ins Freie, wo das Gelände tief genug liegt.
- `height`: Geschosshöhe **von Fußboden zu Fußboden inklusive Decke**, üblich `275`–`290`. Die Wände sind niedriger: Wandhöhe = lichte Raumhöhe (Unterkante Decke), z. B. Geschosshöhe `280` mit Wandhöhe `255` (25 cm Decke).
- `roof` (optional, nur beim obersten Geschoss): siehe Abschnitt 7.
- `annexRoofs` (optional, ab Format 15, bei unteren Geschossen): eigene Dächer für eingeschossige Teile, siehe Abschnitt 7.

## 3. Wände (`walls`)

```json
{ "id": "wall_oben", "start": { "x": 0, "y": 0 }, "end": { "x": 1000, "y": 0 }, "thickness": 36.5, "height": 250 }
```

- `start` und `end` liegen auf der **Mittellinie** der Wand. Eine 36,5 cm dicke Außenwand von (0,0) nach (1000,0) reicht also von y = −18,25 bis y = 18,25.
- Übliche Dicken: Außenwand `36.5` (oder 30–42), tragende Innenwand `17.5` oder `24`, leichte Innenwand `11.5`. Wandhöhe meist `250` (= lichte Raumhöhe, siehe Geschosshöhe).
- **Jede Wand nur einmal eintragen.** Zwei Wände mit denselben Endpunkten (z. B. einmal von A nach B und einmal von B nach A) sind ein Fehler; die App meldet sie beim Öffnen.
- **Wichtig für die Raumerkennung:** Wände, die sich treffen, müssen **exakt denselben Endpunkt** haben (Ecken), oder eine Wand endet genau auf der Mittellinie einer anderen (T-Stoß). Nur rundum geschlossene Wandzüge ergeben einen Raum mit Fläche.
- Beim Übertragen aus einem Bild: Maßstab aus einer bekannten Länge (Bemaßung) bestimmen, dann alle Wände auf glatte Werte runden (z. B. auf 0,5 cm oder 1 cm) und Ecken exakt gleich setzen.
- Optional: `materialLeftId`, `materialRightId` (Wandfarbe je Seite, Abschnitt 9). „Links“ ist die Seite, auf die die Wandrichtung (start → end) um +90° gedreht zeigt. Bei einer Wand von links nach rechts ist das **unten** (größeres y), bei einer Wand von oben nach unten ist es **links**.
- Optional ab Format 23: `panels` – Felder in einem anderen Material auf einem Teil der Wand, zum Beispiel halbhohe Fliesen im Bad, ein Sockel am Haus oder ein Holzfeld in der Fassade:

```json
"panels": [
  { "side": "left", "materialId": "tiles-white", "bottom": 0, "top": 120 },
  { "side": "right", "materialId": "larch-cladding", "bottom": 0, "top": 250, "from": 300, "to": 520 }
]
```

  `side` ist die Wandseite (`left`/`right` wie bei `materialLeftId`), `bottom` und `top` die Höhe über dem Fußboden, `from` und `to` der Abstand vom Wandanfang (`start`) entlang der Wand; ohne beide geht das Feld über die ganze Wand. Spätere Felder liegen über früheren. Türen und Fenster spart die App selbst aus. Halbhohe Fliesen müssen an **allen** Wänden des Raums eingetragen werden, jeweils auf der Seite des Raums.

## 4. Türen und Fenster (`openings`)

```json
{ "id": "door_1", "wallId": "wall_unten", "kind": "door", "offset": 700, "width": 101, "height": 213.5, "sillHeight": 0 }
{ "id": "window_1", "wallId": "wall_oben", "kind": "window", "offset": 300, "width": 126, "height": 138.5, "sillHeight": 90 }
```

- `offset`: Abstand vom **Wandanfang (`start`) bis zur Mitte** der Öffnung, entlang der Wand. Die Öffnung muss ganz auf die Wand passen: `width/2 ≤ offset ≤ Wandlänge − width/2`.
- Typische Maße: Innentür `88.5 × 201`, Bad/WC `76 × 201`, Haustür `101 × 213.5`, Fenster `126 × 138.5` mit Brüstung `sillHeight: 90`, bodentiefes Fenster `sillHeight: 0`, Höhe `213.5`.
- Nur Türen, optional:
  - `swingFlipped: true` – Türblatt öffnet zur anderen Wandseite. Ohne: zur „linken“ Seite der Wand (siehe Wände: bei einer Wand von links nach rechts ist das **unten**, bei einer Wand von oben nach unten **links**). So rechnest du es aus: Liegt der Raum, in den die Tür aufgehen soll, auf der linken Seite der Wandrichtung, `swingFlipped` weglassen, sonst `true`.
  - `hingeFlipped: true` – Türband auf der Seite des Wandendes (`end`) statt des Wandanfangs (`start`).
  - `doorStyle`: `flat` (glatt), `panels` (Kassette), `country` (Landhaus), `glass` (Glaseinsatz), `entrance` (Haustür), `garage` (Garagentor, Sektionaltor, übliche Größe `250 × 212.5`, Doppelgarage `500 × 212.5`), ab Format 8 außerdem `terrace` (Terrassentür: Glastür mit Fensterrahmen, übliche Größe `101 × 215`), `sliding` (Schiebetür, läuft vor der Wand zur Seite: ohne Angabe auf der linken Wandseite in Richtung Wandanfang `start`; `swingFlipped` wählt die andere Wandseite, `hingeFlipped` die Richtung zum Wandende. Dort eine Türbreite Wand frei lassen) und `lift-slide` (Hebeschiebetür zur Terrasse, übliche Größe `240 × 215`; `hingeFlipped` wählt, welcher Flügel schiebt). Ab Format 23 `passage` (offener Durchgang ohne Tür und Rahmen, siehe unten). Ohne Angabe: Haustür in Außenwänden, sonst glatt.
  - `doorFinish`: `white`, `grey`, `oak`, `walnut`, `anthracite` (nicht bei `terrace` und `lift-slide`: die haben Rahmenfarben).
- Bei Fenstern bestimmt `windowMode`, welche Flügel sich öffnen lassen. Ohne Angabe oder bei `openable` sind alle Flügel beweglich. `fixed` ergibt eine durchgehende Festverglasung. Bei mehr als 110 cm Breite lassen sich mit `left` oder `right` auch ein beweglicher Flügel links oder rechts und ein festes Feld kombinieren. Die Angabe gilt von innen gesehen. Die Stellung beim Begehen wird nicht gespeichert.
- Fenster, Terrassentüren und Hebeschiebetüren, optional (ab Format 8): `frameInside` und `frameOutside` – Rahmenfarbe innen und außen: `white`, `grey` (Silbergrau), `anthracite`, `black`, `oak`. Ohne Angabe: weiß. Innen und außen richten sich nach den Räumen, nicht nach der Wandrichtung.
- **Sonnenschutz** (`shade`, ab Format 23), außen an Fenstern, Terrassen- und Hebeschiebetüren: `"shade": { "kind": "shutter", "closed": 40, "color": "anthracite" }`. `kind`: `shutter` (Rollladen) oder `raffstore` (Lamellen). `closed`: 0 (offen, nur der Kasten ist zu sehen) bis 100 (ganz zu). `color`: eine der Rahmenfarben, ohne Angabe wie der Rahmen außen. Weiter heruntergelassen wird der Raum dunkler.
- **Festes Feld unten** (`fixedBelow`, ab Format 23), nur Fenster: Höhe in cm (mindestens 30), z. B. bodentiefes Fenster `sillHeight: 0`, `height: 215` mit `fixedBelow: 85`: unten feste Scheibe als Absturzsicherung, darüber die Flügel.
- **Eckfenster** (`corner`, ab Format 23): zwei Fenster, die in einer **Außenecke** zusammenstoßen, eins je Wand, mit gleicher `height` und `sillHeight`. `corner: "end"`, wenn die Ecke am Wandende liegt, `"start"` am Wandanfang. Beispiel: Wand A endet in der Ecke, Wand B beginnt dort: Fenster auf A mit `corner: "end"` und `offset` = Wandlänge − `width`/2, Fenster auf B mit `corner: "start"` und `offset` = `width`/2.
- **Garagentore (`doorStyle: "garage"`): `swingFlipped` weglassen!** Ein Garagentor fährt beim Öffnen automatisch nach oben unter die Decke **in den Raum hinein** (in die Garage), egal wie die Wand läuft. Hier bedeutet `swingFlipped: true` „läuft aus dem Raum hinaus“, also fast immer falsch. Würde ein Garagentor nach außen fahren, dreht die App es beim Öffnen selbst um und meldet das.
- **Offene Durchgänge** (z. B. Diele → Wohnen, Küche → Essen) als Tür mit `doorStyle: "passage"` eintragen (ab Format 23), Breite frei wählbar. Raumhoch wird er mit `height` = Wandhöhe. **Keine Lücke in der Wand lassen:** Sonst sind die Wandzüge nicht geschlossen und die App erkennt die Räume nicht. `swingFlipped`, `hingeFlipped` und `doorFinish` haben hier keine Wirkung.
- **Schiebetüren und Hebeschiebetüren** als Tür mit `doorStyle: "sliding"` bzw. `"lift-slide"` eintragen (ab Format 8), nicht mehr als Fenster.

## 5. Räume (`rooms`)

Räume erkennt der Hausplaner **selbst** aus den geschlossenen Wandzügen und berechnet die Fläche. Einträge in `rooms` dienen nur dazu, Räumen **Namen und Bodenbeläge** zu geben:

```json
{ "id": "room_wohnen", "name": "Wohnen / Essen", "polygon": [ {"x": 20, "y": 20}, {"x": 590, "y": 20}, {"x": 590, "y": 780}, {"x": 20, "y": 780} ], "floorMaterialId": "oak-parquet" }
```

Das `polygon` muss nur ungefähr im Raum liegen (z. B. die Innenkanten der Wände); die App ersetzt es durch die exakt erkannte Form. Optional `floorMaterialId` und `ceilingMaterialId`.

**Deko** (`decor`, ab Format 22), am Raum: Mit `"decor": true` dekoriert die App die Möbel in diesem Raum von selbst, zum Beispiel Gedecke und Vase auf dem Esstisch, Bücher auf dem Sideboard, Kissen auf dem Bett, Seifenspender am Waschtisch. Was wo steht, ergibt sich aus dem Möbel. Selbst gestellte Dinge haben Vorrang: Wo schon etwas steht, kommt nichts dazu. Fehlt das Feld, ist der Raum nicht dekoriert.

**Abgehängte Decke mit Lichtband** (`cove`, ab Format 19), am Raum:

```json
"cove": { "color": "#ffbc78", "power": 1, "drop": 13, "gap": 16 }
```

- `color`: Lichtfarbe als `#rrggbb` (Warmweiß `#ffbc78`, Neutralweiß `#fff2dd`), `power`: Helligkeit 0–2. Beide sind Pflicht, sonst entfällt die Decke.
- `drop`: wie tief die Decke abgehängt ist, 8–35 cm (Standard 13). `gap`: Abstand zu den Wänden, 8–45 cm (Standard 16). In schmalen Räumen verkleinert die App den Abstand selbst.

## 6. Möbel, Treppen und Gegenstände (`objects`)

```json
{ "id": "object_bett", "catalogId": "double-bed", "position": { "x": 800, "y": 125 }, "elevation": 0, "rotation": 0, "scale": { "x": 1, "y": 1, "z": 1 } }
```

- `catalogId`: eine Id aus dem Katalog unten (Abschnitt 10). Unbekannte Ids erscheinen als graue Kästen.
- `position`: **Mitte** der Grundfläche.
- `rotation`: Grad im **Uhrzeigersinn**. Bei `0` zeigt die **Vorderseite nach unten** (+y), die Rückseite (Kopfteil vom Bett, Rücken vom Sofa, Rückwand vom Schrank) also nach oben. `90` = Vorderseite zeigt nach links, `180` = nach oben, `270` = nach rechts.
  Beispiel: Ein Bett mit dem Kopfteil an der rechten Wand bekommt `rotation: 90`.
- Grundfläche bei `rotation: 0`: Breite (B) entlang x, Tiefe (T) entlang y. Bei 90°/270° sind sie vertauscht.
- `elevation`: Unterkante über dem Fußboden (z. B. Oberschränke 145). Fehlt der Wert, nimmt die App den Standard aus dem Katalog.
- `scale`: Größe relativ zum Katalogmaß (1 = Standard). `{"x": 1.2}` macht ein Möbel 20 % breiter. Für Dinge, die es im Katalog nicht gibt, lieber einen Platzhalter nehmen (siehe unten) als ein anderes Möbel stark zu verzerren.
- `mirrored: true` (ab Format 7) – Möbel links/rechts gespiegelt. Beispiel Ecksofa (`corner-sofa`): bei `rotation: 0` liegt die lange Liegefläche (Récamiere) **rechts**, mit `mirrored: true` **links**. Gilt für alle Möbel.
- Lampen haben optional `brightness` (0 … 3, 1 = normal).
- `openSides` (ab Format 16) – nur bei offenen Regalen und Kleiderschränken (in Abschnitt 10 mit „Seitenwände weglassbar“ markiert): `"left"`, `"right"` oder `"both"` lässt die Seitenwand links, rechts oder beide weg (von vorne gesehen). So gehen die Böden in einer Ecke ohne Doppelwand ins Eckregal (`shelf-corner`) oder den Eck-Kleiderschrank (`wardrobe-open-corner`) über. Beim Eckteil ist „links“ das vordere Ende des linken Schenkels, „rechts“ das Ende des hinteren Schenkels.
- `folded` (ab Format 17) – nur bei klappbaren Objekten (in Abschnitt 10 mit „auf- und zuklappbar“ markiert): beim Klapptisch (`wall-table`) und ab Format 20 bei der Dachbodentreppe (`attic-ladder`, Abschnitt 7). `true` heißt zugeklappt, fehlt es, ist das Objekt aufgeklappt. Beim Begehen und in VR lässt es sich zusätzlich zum Ausprobieren auf- und zuklappen, das ändert die Datei nicht. Die frühere Id `wall-table-folded` wird beim Öffnen zu `wall-table` mit `"folded": true`.
- `decor` (ab Format 22) – Ausnahme von der Deko des Raums (Abschnitt 5): `false` lässt dieses Möbel leer, `true` dekoriert nur dieses. Fehlt es, gilt der Raum. Draußen gibt es keinen Raum: Ein Gartentisch (`garden-table`) bekommt Windlicht und Gläser mit `"decor": true`.

### Möbel richtig stellen

**An die Wand.** Wände liegen auf ihrer Mittellinie, Möbel auf ihrer Mitte. Damit ein Möbel bündig steht, gilt:

> Abstand der Möbelmitte von der Wand-Mittellinie = Wanddicke ÷ 2 + Möbeltiefe ÷ 2

| Wand des Raums | `rotation` | Mitte des Möbels |
|---|---|---|
| obere Wand | `0` | `y` = Wand-y + Wanddicke/2 + Tiefe/2 |
| rechte Wand | `90` | `x` = Wand-x − Wanddicke/2 − Tiefe/2 |
| untere Wand | `180` | `y` = Wand-y − Wanddicke/2 − Tiefe/2 |
| linke Wand | `270` | `x` = Wand-x + Wanddicke/2 + Tiefe/2 |

Beispiel: Kleiderschrank (`wardrobe`, 200 × 60) an der rechten Außenwand (Mittellinie x = 1000, Dicke 36.5): `rotation: 90`, `x` = 1000 − 18.25 − 30 = 951.75. Im Plan belegt er dann 60 cm in x und 200 cm in y.

**Höhe (`elevation`).** Standardhöhen stehen im Katalog und gelten für 250 cm Raumhöhe. Bei Deckenlampen (`ceiling-lamp`, `spot-rail`, `pendant-lamp`, `globe-brass`) und anderer Raumhöhe: `elevation` = Raumhöhe − Höhe der Lampe. Dinge auf Möbeln bekommen deren Höhe: Esstisch 75, Arbeitsplatte 90, Kücheninsel 92, Couchtisch 42.

**Eckteile** (`kitchen-corner`, `kitchen-corner-carousel`, `wall-cabinet-corner`, `shelf-corner`, `shelf-corner-oak`, `wardrobe-open-corner`, `bathtub-corner`, `shower`) sitzen bei `rotation: 0` in der **oberen linken Ecke** des Raums. Für die anderen Ecken drehen: oben rechts `90`, unten rechts `180`, unten links `270`. Bei der Dusche sind die beiden anderen Seiten aus Glas, die Tür ist vorne. Mit `mirrored: true` sitzt ein Eckteil bei `rotation: 0` oben rechts.

**Küchen.** Unterschränke, Spüle, Kochfeld und Geschirrspüler direkt aneinander stellen (Lücke höchstens 3 cm). Dann zeichnet die App **eine** durchgehende Arbeitsplatte und einen durchgehenden Sockel, auch um die Ecke und über eine direkt angestellte Insel. Voraussetzung ist dieselbe Farbe der Arbeitsplatte (`design.top`). Die Oberschränke gehören als eigene Objekte darüber (Standardhöhe 145). `kitchen-row` ist eine fertige Zeile in einem Stück.

**Platz lassen.** Vor Türen den Schwenkbereich (eine Türbreite) frei halten, vor Schränken und Küchenzeilen mindestens 90 cm, für Durchgänge mindestens 70 cm. Möbel dürfen nicht in Wänden stecken und keine Fenster verdecken (Ausnahme: Unterschränke unter einem Fenster mit `sillHeight` ab 95).

### Design und Farben (ab Format 18)

Mit `design` bekommt ein einzelnes Möbel andere Farben, Materialien und Details. Ohne dieses Feld sieht es aus wie im Katalog. Maße, Ausrichtung und Funktion ändern sich nicht. Soll eine ganze Küche gleich aussehen, bekommt **jeder** Schrank das Feld.

```json
{ "id": "object_unterschrank", "catalogId": "kitchen-base", "position": { "x": 300, "y": 48.25 }, "rotation": 0,
  "design": { "style": "country", "body": "pine", "top": "marble", "handles": "button" } }
```

`style` setzt alle Flächen auf einmal. Einzelne Felder ändern danach nur ihre Fläche; sie gehen auch ohne `style`.

| Feld | Wofür | Werte |
|---|---|---|
| `style` | Stil als Ausgangspunkt | siehe erste Tabelle unten |
| `body` | Korpus und Fronten; bei Küchen nur die unteren und hohen Schränke | Oberfläche oder `#rrggbb` |
| `upper` | Oberschränke (`wall-cabinet` usw.) und der obere Teil von `kitchen-row`. **Oberschränke haben kein `body`** | wie `body` |
| `top` | Arbeitsplatte, Tischplatte, Stufen einer Treppe | Oberfläche oder `#rrggbb` |
| `trim` | Griffe, Gestell, Armaturen, Lampengehäuse | Oberfläche oder `#rrggbb` |
| `appliance` | Gehäuse von Geräten (Kühlschrank, Herd, Waschmaschine) | Oberfläche oder `#rrggbb` |
| `textile` | Bezug von Sofa, Stuhl, Bett, Teppich, Vorhang | Oberfläche oder `#rrggbb` |
| `accent` | Kissen, Decke, Teppichrand | Oberfläche oder `#rrggbb` |
| `ceramic` | Waschbecken, WC, Töpfe, Vasen | Oberfläche oder `#rrggbb` |
| `profile` | Form der Schrankfronten | `plain` (glatt), `frame` (Rahmen), `fluted` (Rillen) |
| `handles` | Griffe | `push` (grifflos), `rail` (Griffleiste), `button` (Knopf), `bridge` (Bügel) |
| `splash` | Rückwand über der Arbeitsplatte | `glass`, `marble`, `tile` (Fliesen), `oak` |
| `legs` | Möbelfüße | `block` (eckig), `round` (rund), `taper` (konisch), `brass` (Messingkappe) |
| `padding` | Polsterform von Sofas und Sesseln | `box` (gerade), `cloud` (weich gerundet), `tuft` (gesteppt) |

**Treppen (ab Format 24)** kennen drei Flächen: `top` = Stufen (Holz, Stein oder Farbe; ein Holzgeländer übernimmt das gewählte Holz), `body` = Setzstufen, Seiten und die Tür zum Abstellraum, `trim` = Stahl. Geschlossene Treppen haben `top` und `body`, offene Treppen und die Wendeltreppe `top` und `trim`. Ohne `design`: Eiche mit Weiß oder dunklem Stahl.

```json
{ "id": "object_treppe", "catalogId": "stair-straight", "position": { "x": 500, "y": 300 }, "rotation": 0, "railing": "bars",
  "design": { "top": "walnut", "body": "pearl" } }
```

**Welche Felder ein Möbel kennt, steht in Abschnitt 10 in der Spalte `design`.** Unbekannte oder nicht passende Werte ignoriert die App ohne Meldung.

<!-- design tables: generated from src/catalog/design.ts, do not edit by hand -->

Was jeder Stil (`style`) vorgibt:

| `style` | Name | `profile` | `body` | `upper` | `top` | `textile` | `accent` | `trim` | `appliance` | `ceramic` |
|---|---|---|---|---|---|---|---|---|---|---|
| `nordic` | Nordisch | `plain` (Glatt) | `ash` | `ash` | `marble` | `boucle` | `moss` | `steel` | `pearl` | `ivory` |
| `country` | Landhaus | `frame` (Rahmen) | `sage` | `sage` | `oak` | `linen` | `rust` | `brass` | `sand` | `jade` |
| `loft` | Loft | `plain` (Glatt) | `graphite` | `graphite` | `smoked` | `leather` | `tweed` | `black` | `black` | `slate` |
| `atelier` | Atelier | `fluted` (Rillen) | `walnut` | `walnut` | `marble` | `petrol` | `boucle` | `bronze` | `graphite` | `terra` |
| `coast` | Küste | `frame` (Rahmen) | `ocean` | `ocean` | `stone` | `velvet` | `linen` | `chrome` | `steel` | `blue` |

Bei Treppen (ab Format 24) gibt der Stil andere Flächen vor:

| `style` | `top` (Stufen) | `body` (Setzstufen und Seiten) | `trim` (Stahl) |
|---|---|---|---|
| `nordic` | `ash` | `pearl` | `pearl` |
| `country` | `oak` | `sage` | `black` |
| `loft` | `smoked` | `graphite` | `black` |
| `atelier` | `walnut` | `sand` | `bronze` |
| `coast` | `ash` | `ocean` | `pearl` |

Alle Oberflächen (gelten nur für die genannten Felder; Bezüge aus Leder, `leather` und `hide`, nur auf Sitzmöbeln):

| Wert | Name | Farbe | Erlaubt bei |
|---|---|---|---|
| `pearl` | Porzellan | `#f4f1e9` | `body` `upper` `top` `trim` `appliance` |
| `sand` | Sand | `#c4b29b` | `body` `upper` `top` `appliance` |
| `fog` | Kiesel | `#92958f` | `body` `upper` |
| `graphite` | Graphit | `#35393d` | `body` `upper` `top` `appliance` |
| `sage` | Salbei | `#879880` | `body` `upper` `appliance` |
| `pine` | Tanne | `#34534e` | `body` `upper` `appliance` |
| `ocean` | Tintenblau | `#304862` | `body` `upper` `appliance` |
| `clay` | Ton | `#aa6249` | `body` `upper` `appliance` |
| `ash` | Ahorn | `#d8bc94` | `body` `upper` `top` |
| `oak` | Eiche | `#c49a6c` | `body` `upper` `top` |
| `walnut` | Nussbaum | `#7a5236` | `body` `upper` `top` |
| `smoked` | Räuchereiche | `#6e5340` | `body` `upper` `top` |
| `marble` | Marmor | `#e8e5df` | `top` |
| `stone` | Kalkstein | `#d2cabc` | `top` |
| `basalt` | Basalt | `#45494a` | `top` |
| `brass` | Messing | `#c2a167` | `trim` |
| `chrome` | Chrom | `#d9dde1` | `trim` |
| `bronze` | Bronze | `#976845` | `trim` |
| `steel` | Edelstahl | `#b8bcc0` | `trim` `appliance` |
| `black` | Schwarz | `#34373c` | `trim` `appliance` |
| `linen` | Leinen | `#ece7dd` | `textile` `accent` |
| `tweed` | Tweed | `#a3a39d` | `textile` `accent` |
| `boucle` | Bouclé | `#dfcba6` | `textile` `accent` |
| `moss` | Moos | `#7f9479` | `textile` `accent` |
| `rust` | Rostrot | `#b06f4f` | `textile` `accent` |
| `velvet` | Samtblau | `#5d6f86` | `textile` `accent` |
| `petrol` | Petrol | `#275358` | `textile` `accent` |
| `leather` | Cognac | `#a7653f` | `textile` |
| `hide` | Espresso | `#523b34` | `textile` |
| `ivory` | Elfenbein | `#f4efdf` | `ceramic` |
| `slate` | Schiefer | `#525353` | `ceramic` |
| `jade` | Jade | `#7e9e92` | `ceramic` |
| `terra` | Terrakotta | `#b26a4c` | `ceramic` |
| `blush` | Rosé | `#d1aa98` | `ceramic` |
| `blue` | Kobalt | `#425d83` | `ceramic` |

<!-- end of design tables -->

**Eigene Vorlagen (`designs`, ab Format 19).** Das Projekt kann benannte Vorlagen enthalten, die in der App unter „Meine Designs“ erscheinen. Sie ändern von selbst nichts an den Möbeln im Plan; dafür braucht jedes Möbel sein eigenes `design`.

```json
"designs": [{ "name": "Kücheninsel", "entries": [{ "catalogId": "kitchen-island", "design": { "style": "atelier", "handles": "rail" } }] }]
```

`name` hat höchstens 55 Zeichen und kommt nur einmal vor. In `entries` steht je Möbel ein Eintrag. Gibt es dieselbe `catalogId` mehrmals, gelten die Einträge der Reihe nach. Ein Eintrag ohne `design` steht für das Original.

### Indirektes Licht (ab Format 19)

Lichtbänder an Möbeln und Treppen stehen in `indirect`, je Kanal ein Objekt mit `color` (`#rrggbb`) und `power` (0–2, 1 = normal). **Beide sind Pflicht**, sonst entfällt das Licht.

```json
"indirect": { "base": { "color": "#ffbc78", "power": 0.8 }, "back": { "color": "#fff2dd", "power": 1 } }
```

| Kanal | Wo | Geht bei |
|---|---|---|
| `task` | unter dem Schrank, auf die Arbeitsfläche | Oberschränke, `wall-shelf-kitchen`, `kitchen-row` |
| `base` | am Sockel; Betten schweben dann über einem zurückgesetzten Sockel | Unterschränke, Hochschränke, Inseln, Sideboards, Kommoden, Schränke, Waschtische, Betten |
| `back` | hinter dem Möbel, an die Wand | Fernseher, TV-Board, Spiegel, Spiegelschrank, Schminktisch |
| `step` | unter den Stufen | alle Treppen, auch `stair-custom` |
| `strip` | die Leiste selbst | `led-cove`, `led-task` |

Genau steht es in Abschnitt 10 in der Spalte `indirect`. Die Lichtbänder gehen mit den Lampen in der App an und aus. Licht in der Decke gehört zum Raum: `cove`, Abschnitt 5.

### Schalter, Steckdosen und Raumthermostat (ab Format 25)

Sie stehen in der Kategorie „Schalter & Steckdosen“ (Abschnitt 10) und hängen mit dem Rücken an der Wand wie jedes andere Wandmöbel: `rotation` 0 an der oberen Wand eines Raums, 90 an der rechten, 180 an der unteren, 270 an der linken. `elevation` und `scale` weglassen, die üblichen Höhen (Schalter 105 cm, Steckdosen 30 cm, jeweils Mitte) sind eingestellt; nur Steckdosen über der Arbeitsplatte brauchen `elevation`, etwa `105`. Ein Schalter gehört neben die Tür, auf die Seite der Klinke, 10 bis 20 cm vom Rahmen entfernt. Zwischen Schalter und Raum darf kein Schrank stehen.

**Ein Schalter funktioniert sofort**: Er schaltet beim Begehen das Licht des Raums, in dem er hängt, ein Rollladenschalter fährt alle Rollläden und Raffstores (`shade`, Abschnitt 4) dieses Raums. Nur wenn etwas anderes gewünscht ist, bekommt er `controls`: eine Liste mit einem Eintrag je Taste, von links nach rechts. `{}` heißt „wie üblich“.

```json
{ "id": "object_schalter", "catalogId": "light-switch-double", "position": { "x": 545, "y": 780.3 }, "rotation": 180,
  "controls": [{ "lights": "main" }, { "lights": ["object_stehlampe", "object_tv#led", "room:room_wohnen"] }] }
```

- `lights` (Lichttaste und Dimmer): `"all"` = alle Lampen im Raum, `"main"` = nur die Lampen an der Decke, `"accent"` = alle anderen (Lichtbänder, Lichtvoute, Steh-, Tisch- und Wandlampen), `"house"` = das ganze Haus. Oder eine Liste einzelner Lampen: die `id` der Lampe, `"<id>#led"` für die Lichtbänder eines Möbels (`indirect`), `"room:<id des Raums>"` für die Lichtvoute (`cove`). Die Lampen dürfen in anderen Räumen und Geschossen sein.
- `shades` (Rollladentaste): `"room"` = alle im Raum, `"house"` = das ganze Haus, oder eine Liste mit den `id` der Fenster und Türen.

| Schalter | Tasten, von links nach rechts | Ohne `controls` |
|---|---|---|
| Einfach: `light-switch`, `light-dimmer`, `switch-socket` | Licht | `all` |
| Doppelt: `light-switch-double` | Licht, Licht | `main`, `accent` |
| Dreifach: `light-switch-triple` | Licht, Licht, Licht | `main`, `accent`, `all` |
| Rollladen: `shutter-switch` | Rollladen | `room` |
| Kombiniert: `light-shutter-switch` | Licht, Rollladen | `all`, `room` |
| Bedienfeld: `smart-panel` | Licht, Rollladen | `house`, `house` |

Steckdosen, Thermostat, Sprechanlage, Klingel und Rauchmelder zeigen nur, wo etwas sitzt, und haben keine `controls`. Kamine und Öfen schaltet kein Schalter.

### Platzhalter (ab Format 7)

**Zuerst im Katalog (Abschnitt 10) suchen**, auch in anderen Kategorien und in der Spalte „Auch gesucht als“. Vieles, was man dort nicht vermutet, gibt es: Wärmepumpe (`heat-pump`, `heat-pump-indoor`), Lüftungsanlage (`ventilation-unit`), Batteriespeicher (`home-battery`), Zählerschrank (`meter-cabinet`), Dachbodentreppe (`attic-ladder`), Fahrrad (`bicycle`).

Nur für das, was es wirklich nicht gibt – Einbauschrank, Sauna, Kachelofen, Aufzug, Pfeiler –, **nicht** ein ähnliches Möbel verbiegen, sondern einen Platzhalter nehmen:

```json
{ "id": "object_sauna", "catalogId": "placeholder", "label": "Sauna", "color": "#c9a77c", "position": { "x": 360, "y": 2480 }, "rotation": 0, "scale": { "x": 2, "y": 1.8, "z": 2.1 } }
```

- `catalogId`: `placeholder` (eckiger Block) oder `placeholder-round` (rund).
- Grundmaß ist 100 × 100 × 100 cm, also ist `scale` direkt die Größe in Metern: `{"x": 0.7, "y": 0.65, "z": 1.9}` = 70 × 65 × 190 cm.
- `label` (optional, höchstens 60 Zeichen): Beschriftung im Plan. Ab Format 23 trägt auch die **Hausnummer** (`house-number`) ihren Text in `label`, z. B. `"12a"`. `color` (optional): Farbe `"#rrggbb"`.

### Treppen

**Treppen** sind Objekte der Kategorie „Treppen“. Sie stehen im **unteren** Geschoss und führen von der Vorderseite (unterste Stufe, +y bei `rotation: 0`) nach hinten (−y) hinauf; im Geschoss darüber entsteht automatisch das Treppenloch. `scale.z` weglassen – dann passt die App die Treppe an die Geschosshöhe an.
Treppen haben optional `railing`: `"bars"` (Holz-Handlauf mit Stäben), ab Format 23 `"steel"` (senkrechte Stäbe, Stahl anthrazit), `"rods"` (Edelstahl-Reling) oder `"glass"` (Glas). Fehlt der Wert (oder `"none"`), hat die Treppe kein Geländer. An freien Seiten erscheint das Geländer, an Wänden ein Handlauf; oben um das Treppenloch das Geländer im selben Stil.

**Treppe nach Maß (ab Format 7, empfohlen für echte Grundrisse):** `catalogId: "stair-custom"` mit allen Maßen in `stair`. Die Katalog-Treppen (`stair-straight`, `stair-l-…`) haben feste Maße und sollten **nicht** über `scale` gestaucht werden – dann stimmen Stufen und Podest nicht mehr.

```json
{ "id": "object_treppe", "catalogId": "stair-custom", "position": { "x": 1073, "y": 2545 }, "rotation": 180, "railing": "glass",
  "stair": { "shape": "u", "turn": "left", "width": 100, "risers": 16, "tread": 26, "landingAfter": 7, "landingDepth": 100, "gap": 10 } }
```

| Feld | Bedeutung |
|---|---|
| `shape` | `straight` (gerade, optional mit Zwischenpodest), `l` (L-Form / viertelgewendelt mit Eckpodest), `u` (U-Form / halbgewendelt, zwei Läufe nebeneinander mit Podest) |
| `turn` | `left` oder `right`: wohin man beim Hinaufgehen abbiegt (nur L und U) |
| `width` | Laufbreite in cm (50–250, üblich 90–110) |
| `risers` | Anzahl Steigungen (3–30). Die oberste Stufe liegt auf Höhe des oberen Fußbodens. Stufenhöhe = Geschosshöhe ÷ `risers` |
| `tread` | Auftritt in cm (15–45, üblich 25–28) |
| `landingAfter` | Steigungen vor dem Podest. Gerade Treppe: `0` = ohne Podest. L/U: mindestens 1. Das Podest zählt selbst als eine Steigung |
| `landingDepth` | Gerade Treppe: Länge des Podests in Laufrichtung. U-Treppe: Tiefe des Podests. L-Treppe: nicht benutzt (Podest = Laufbreite × Laufbreite) |
| `gap` | Nur U: Abstand zwischen den beiden Läufen (Treppenauge) in cm |
| `construction` | Optional, ab Format 8: `solid` (massiv, Standard), `open` (schwebende Stufen auf Stahlwange, darunter frei), `storage` (massiv mit Tür zum Abstellraum seitlich am ersten Lauf) |

Die Grundfläche ergibt sich **nur** aus den Maßen. **Bei `stair-custom` kein `scale` angeben** (auch nicht `z`: die Höhe folgt der Geschosshöhe von selbst). Passt die Grundfläche nicht zum Treppenhaus im Plan, die Maße ändern, nicht strecken: Beispiel U-Treppe in einem 220 × 260 cm großen Treppenhaus mit 10 cm Auge → `width` = (220 − 10) ÷ 2 = 105, und `landingDepth` + Stufen × `tread` = 260. Ein trotzdem angegebenes `scale.x`/`scale.y` rechnet die App beim Öffnen in die Maße um und meldet das.

- gerade ohne Podest: Breite `width`, Tiefe `risers × tread`; mit Podest: Tiefe `(risers − 1) × tread + landingDepth`,
- L: Breite `width + (risers − landingAfter − 1) × tread`, Tiefe `width + landingAfter × tread`; der erste Lauf liegt bei `turn: "left"` an der rechten Seite,
- U: Breite `2 × width + gap`, Tiefe `landingDepth + max(landingAfter, risers − landingAfter − 1) × tread`; der erste Lauf liegt bei `turn: "left"` rechts, das Podest hinten (−y), der zweite Lauf kommt links nach vorne zurück.

Faustregel für bequeme Treppen: Stufenhöhe 15–20 cm und `2 × Stufenhöhe + tread` = 59–65 cm.

### Balkon, Dachterrasse und Luftraum (ab Format 23)

Alle drei sind Objekte **im Obergeschoss** (nicht im Erdgeschoss darunter). Das Geländer gehört dazu und entsteht von selbst an allen freien Seiten; an Hauswänden und zwischen zwei aneinanderstoßenden Flächen bleibt es weg. `railing` wählt die Art (`steel`, `bars`, `rods`, `glass`; fehlt = `steel`, `none` = ohne).

| Was | `catalogId` | So setzen |
|---|---|---|
| Balkon ohne Stützen | `balcony` | Rücken an die Hauswand: Mitte = Wandachse + Wanddicke/2 + Tiefe/2, `rotation` 0 an der unteren Fassade, 90 an der linken, 180 an der oberen, 270 an der rechten |
| Balkon mit Stützen bis zum Boden | `balcony-posts` | wie oben |
| Dachterrasse auf dem Flachdach eines Anbaus | `roof-terrace` | Rechteck innerhalb des Anbaus, mit dem Rücken an der Hauswand |
| Französischer Balkon: Gitter vor einem bodentiefen Fenster | `juliet-balcony` | Breite = Fensterbreite + 10 (`scale.x`), außen vor die Wand |
| Luftraum: Der Boden fehlt hier, man sieht von der Galerie ins Geschoss darunter | `open-void` | Rechteck im Raum des Obergeschosses, Größe über `scale` (Grundmaß 300 × 250) |

```json
{ "id": "object_balkon", "catalogId": "balcony", "position": { "x": 500, "y": 893 }, "rotation": 0, "railing": "glass", "scale": { "x": 1.2, "y": 1, "z": 1 } },
{ "id": "object_luftraum", "catalogId": "open-void", "position": { "x": 300, "y": 250 }, "railing": "glass", "scale": { "x": 1.4, "y": 1.2, "z": 1 } }
```

- Zugang nicht vergessen: eine Terrassentür (`doorStyle: "terrace"`) oder Hebeschiebetür in der Hauswand.
- `elevation` weglassen, dann passt die Höhe.
- Der Luftraum schneidet den Boden hier und die Decke darunter aus. Auch über dem Luftraum braucht das Obergeschoss einen Raum (geschlossene Wände). Zur Wohnfläche zählt er nicht.

## 7. Dach (`roof`, beim obersten Geschoss)

```json
"roof": { "kind": "gable", "pitch": 35, "overhang": 50, "ridge": "x" }
```

`kind`: `gable` (Satteldach), `hip` (Walmdach, ab Format 23: alle vier Seiten geneigt, der First läuft von selbst über die lange Seite; ohne Kniestock, Dachfenster und Gauben, nicht für `annexRoofs`), `shed` (Pultdach), `flat` (Flachdach). `pitch`: Neigung in Grad (0–60). `overhang`: Dachüberstand in cm. `ridge`: First entlang `x` (links–rechts) oder `y` (oben–unten). Optional `flipped` (Pultdach: hohe Seite gegenüber), `materialId` und `angle` (ab Format 7: Drehung des Dachs in Grad im Uhrzeigersinn; setzt die App selbst, wenn der Grundriss schräg gedreht wird – beim Schreiben von Hand weglassen). Ab Format 10 optional `solar` für Solarmodule: `faces` (`a` = erste bzw. einzige Dachfläche, `b` = zweite Fläche des Satteldachs; bei First entlang `x` ist `a` die im Plan obere Fläche, bei First entlang `y` die linke; beim Pultdach liegt die hohe Seite oben bzw. links, mit `flipped` gegenüber), `module` (`length`, `width` in cm, `watts`; Standard 172 × 113 cm, 430 Wp), `portrait` (hochkant, Standard `true`) und `margin` (Randabstand in cm, Standard 30). Ab Format 14 beim Flachdach optional `mount`: `flat` (liegend, Standard), `south` (nach Süden aufgeständert, 15°, Reihen mit Abstand) oder `eastWest` (paarweise nach Osten und Westen, 10°). Die App belegt die Flächen selbst mit so vielen Modulen, wie passen; ein eigenes Modul ist einfach eine eigene Größe und Leistung in `module`.

**Dachrinne** (`gutter`, ab Format 23): `zinc`, `anthracite`, `white` oder `copper`. Die App setzt Rinnen an alle Traufen und Fallrohre an die Hausecken, auch bei `annexRoofs`. Fehlt der Wert, gibt es keine; beim Flachdach wirkungslos. **Schornstein:** Objekt `chimney` im obersten Geschoss, z. B. über dem Kaminofen; seine Höhe setzt die App.

So baut die App das Dach:
- Das Hauptdach (`roof`) gehört **nur ins oberste Geschoss**.
- **Flachdach** (`flat`): folgt dem echten Umriss der Außenwände (auch L-Form, vorspringende Garage), mit Attika am Rand.
- **Sattel-, Walm- und Pultdach** liegen über dem Rechteck um alle Außenwände des obersten Geschosses.
- **Teile eines unteren Geschosses ohne Geschoss darüber** (z. B. Garage oder Einliegerwohnung neben einem zweigeschossigen Haupthaus) bekommen **automatisch ein Flachdach**. Dafür nichts eintragen. Wer dort eine bestimmte Eindeckung möchte, gibt dem unteren Geschoss `"roof": {"kind": "flat", "materialId": "roof-green"}` (wird nur für diese Flächen benutzt).
- **Eigenes Dach für so einen Teil** (ab Format 15): beim unteren Geschoss `annexRoofs`, eine Liste von Dächern wie oben, jedes zusätzlich mit `at` = ein Punkt **innerhalb** des Teils (z. B. Mitte eines Raums der Einliegerwohnung). Ein Teil sind alle Räume außerhalb des Geschosses darüber, die nur durch Wände getrennt sind. Das Dach liegt über dem Rechteck um diese Räume und ihre Außenwände; zur Hauswand hin hat es keinen Überstand und keine Attika. Solarmodule gehen hier genauso, beim Flachdach auch aufgeständert.

```json
"annexRoofs": [{ "at": { "x": 1350, "y": 400 }, "kind": "shed", "pitch": 10, "overhang": 30, "ridge": "y", "flipped": false }]
```

Beim Pultdach an der Hauswand gehört die hohe Seite ans Haus: First parallel zur Hauswand; `flipped`, wenn das Haus rechts bzw. unten vom Anbau steht.

### Dachgeschoss mit Schrägen (ab Format 20)

Ohne weitere Angaben sitzt das Dach oben auf den Wänden: Die Räume haben überall die volle Höhe und eine flache Decke. Für ein echtes Dachgeschoss bekommt das Dach des **obersten** Geschosses (Satteldach oder Pultdach ab 10° Neigung) diese Felder:

```json
"roof": { "kind": "gable", "pitch": 42, "overhang": 50, "ridge": "x", "knee": 100 }
```

- `knee`: Höhe des **Kniestocks** in cm (0–400): so hoch ist die Außenwand innen, bevor die Schräge beginnt. Bei `0` beginnt sie so tief wie möglich, nämlich außen an der Wand auf Höhe des Fußbodens (innen bleiben je nach Wanddicke und Neigung etwa 20–35 cm). Üblich sind 50–120. Fehlt der Wert, beginnt das Dach erst über den Wänden (volle Raumhöhe).
- `open`: `true` = keine flache Decke, die Räume sind **offen bis zum First**. Fehlt der Wert, gibt es in Höhe der Wände (`height` der Wände, z. B. 250) eine flache Decke; ist der First hoch genug, liegt darüber ein Dachboden.

So wird es richtig:
- Die **Wände bleiben ganz normal** mit der vollen lichten Höhe (`height`, z. B. 250) in der Datei, auch an der Traufe. Die App schneidet sie, Innenwände und Decken selbst an der Schräge ab. Keine niedrigen Wände für den Kniestock zeichnen.
- Die niedrigen Seiten liegen quer zum First: Bei `ridge: "x"` beginnen die Schrägen an der oberen und unteren Außenwand, die Giebel sind links und rechts. Bei `ridge: "y"` umgekehrt.
- Höhe unter der Schräge = `knee` + Abstand zur Innenseite der Außenwand × tan(`pitch`). Beispiel: Kniestock 100, 42°: nach 111 cm sind 2 m erreicht. Hohe Möbel und Türen dorthin stellen, wo die Höhe reicht; Betten, Schreibtische und Sideboards passen unter die Schräge.
- Fenster in der Traufwand passen nur unter den Kniestock und werden sonst niedriger gebaut oder weggelassen. Dafür gibt es Dachfenster und Gauben; in den Giebelwänden sind normale Fenster möglich.
- **Wohnfläche:** Unter 1 m Höhe zählt nichts, zwischen 1 m und 2 m die Hälfte. Das rechnet die App selbst.

**Dachfenster und Gauben** sind Objekte (`objects`) des obersten Geschosses, Kategorie „Dach“:

| `catalogId` | Was | Grundmaß B × T im Plan | Größe über `scale` |
|---|---|---|---|
| `roof-window` | Dachfenster | 78 × 118 | Breite 45–200. Tiefe im Plan = Fensterlänge × cos(`pitch`), Länge 55–300 |
| `dormer-gable` | Giebelgaube (kleines Satteldach) | 200 × 200 | Breite ab 110, Tiefe bis 800 |
| `dormer-shed` | Schleppgaube (flach geneigtes Dach) | 260 × 200 | wie oben |
| `dormer-flat` | Flachdachgaube | 260 × 200 | wie oben |

```json
{ "id": "object_dachfenster", "catalogId": "roof-window", "position": { "x": 250, "y": 190 }, "rotation": 180, "scale": { "x": 1, "y": 0.74, "z": 1 } },
{ "id": "object_gaube", "catalogId": "dormer-gable", "position": { "x": 480, "y": 590 }, "rotation": 0, "scale": { "x": 1, "y": 1, "z": 1 } }
```

- `position` ist die Mitte der Fläche, die Fenster oder Gaube **von oben gesehen** auf der Dachschräge bedeckt. Die Vorderseite zeigt zur Traufe hinunter: `rotation` 0 auf der unteren Dachhälfte, 180 auf der oberen, 90 auf der linken, 270 auf der rechten.
- `elevation` und `scale.z` weglassen, die Höhe ergibt sich aus der Schräge. Unterkante eines Dachfensters = Höhe der Schräge an der vorderen Kante, Oberkante an der hinteren Kante. Üblich: Oberkante um 200–215 cm.
- Bei einer Gaube ist die vordere Kante die Fensterfront; sie reicht höchstens bis zur Außenwand. Das Gaubendach beginnt dort, wo die Schräge an der hinteren Kante steht. Das Fenster in der Front entsteht von selbst.
- Dreht oder ragt etwas falsch (über den First, über die Außenwand, quer zur flachen Decke), rückt die App es beim Öffnen auf der Dachfläche zurecht. Wo ein Dachfenster oder eine Gaube liegt, setzt sie keine Solarmodule.

**Dachbodentreppe** (`attic-ladder`, Kategorie Treppen): eine Klappe in der Decke mit einer dreiteiligen Klappleiter. Sie steht als Objekt in dem Geschoss, **aus dem** man hinaufsteigt, unter der flachen Decke (nicht bei `open: true`). Mit ihr ist der Dachboden über dem obersten Geschoss begehbar, wenn unter dem First mindestens 110 cm frei sind. Grundfläche 70 × 150 ist die Luke; die Leiter steigt von der Vorderseite (+y) nach hinten (−y), oben tritt man an der hinteren Kante aus, am besten zur Hausmitte hin, wo der Dachboden am höchsten ist. Die Höhe folgt der Decke (`scale.z` weglassen). `"folded": true` = zugeklappt (üblich), fehlt es, ist sie ausgeklappt. Beim Begehen klappt man sie per Klick oder Tippen auf und zu.

## 8. Garten (`site.areas`)

```json
{ "id": "site_terrasse", "kind": "terrace", "polygon": [ {"x": 620, "y": 818}, {"x": 980, "y": 818}, {"x": 980, "y": 1100}, {"x": 620, "y": 1100} ] }
```

`kind`: `lawn` (Rasen), `terrace` (Terrasse), `paving` (Weg/Pflaster), `gravel` (Kies), `bed` (Beet), `water` (Teich), ab Format 9 außerdem die Umgebung: `road` (Straße, Asphalt), `sidewalk` (Gehweg, 12 cm hoch mit Bordstein) und `neighbour` (Nachbarhaus als schlichter Klotz, Höhe in `height` in cm, ohne Angabe 650). Optional `label` (kurze Beschreibung) und `cadastre: true` für Flächen, die die App aus dem Kataster geladen hat (sie werden beim erneuten Laden der Umgebung ersetzt). Ab Format 11 haben Nachbarhäuser aus dem Kataster optional `storeys` (Geschosse laut Kataster) und `heightFrom` (`storeys`: Höhe aus den Geschossen geschätzt, `guess`: das Kataster nennt keine Geschosse, die Höhe ist nur angenommen); beim Schreiben von Hand beides weglassen. Ab Format 21 kann ein Nachbarhaus sein echtes Dach haben, siehe unten. Bäume, Hecken und Gartenmöbel sind Objekte (Kategorie „Garten“) im Erdgeschoss, ebenso Zäune, Gartenmauern und Tore (Kategorie „Haus außen“). Hecken (`hedge`, `hedge-low`), offene Regale (`shelf-open`), Sichtschutz (`privacy-screen`) und die Kücheninsel ohne Überstand (`kitchen-island-flush`) wachsen beim Strecken mit (mehr Büsche, Böden, Schubladen) statt sich zu verziehen: eine 6 m lange Hecke ist einfach `hedge` mit `scale.x` = 3.

**Dach eines Nachbarhauses (ab Format 21, optional):** `roof` ist eine Liste von Dachflächen, jede eine Liste von mindestens drei
Eckpunkten `{ "x", "y", "z" }`: `x` und `y` in Plan-Koordinaten, `z` die Höhe in cm über dem Boden, auf dem das Nachbarhaus steht.
Jede Fläche ist eben. Die Wände ergänzt die App unter den äußeren Dachkanten, `height` ist dann die Höhe des höchsten Punkts.
Im Online-Modus schreibt die App die Dächer selbst aus dem 3D-Gebäudemodell des Landes Hessen und setzt `heightFrom: "measured"`.
Ohne `roof` ist das Haus ein schlichter Klotz. Ein Satteldach mit 6 m Traufhöhe und 9 m Firsthöhe über 10 × 8 m:

```json
{ "id": "site_nachbar_2", "kind": "neighbour", "height": 900,
  "polygon": [ {"x": 3000, "y": 0}, {"x": 4000, "y": 0}, {"x": 4000, "y": 800}, {"x": 3000, "y": 800} ],
  "roof": [
    [ {"x": 3000, "y": 0, "z": 600}, {"x": 4000, "y": 0, "z": 600}, {"x": 4000, "y": 400, "z": 900}, {"x": 3000, "y": 400, "z": 900} ],
    [ {"x": 4000, "y": 800, "z": 600}, {"x": 3000, "y": 800, "z": 600}, {"x": 3000, "y": 400, "z": 900}, {"x": 4000, "y": 400, "z": 900} ]
  ] }
```

**Grundstück (ab Format 6, optional):** `mode` ist `"offline"` (Standard) oder `"online"`. Ein geladenes Grundstück steht in
`site.parcels` (Flurstücke mit `polygon` in cm, `main: true` für das eigene Grundstück, dazu `label`, `district` = Gemarkung,
`flur`, `number`, `officialArea` in m²) und `site.geo` (UTM-Koordinaten EPSG:25832 in Metern des Planpunkts (0, 0) als `easting` und `northing`, dazu `rotation` gegen Norden).
Danach richten sich Sonnenstand und Solarmodule; ohne `site.geo` gilt: oben im Plan ist Norden.
Beides erzeugt der Hausplaner selbst beim Laden des Grundstücks – beim Schreiben von Hand einfach weglassen.

**Gelände mit Hang (ab Format 12, optional):** `site.terrain.points` ist eine Liste von Höhenpunkten
`{ "id": "h1", "position": {"x": 0, "y": -800}, "height": -60 }`: `height` ist die Höhe des Geländes in cm über ±0
(= Fußboden Erdgeschoss), negativ heißt tiefer. Zwischen den Punkten verläuft das Gelände gerade (Dreiecksnetz), außerhalb
bleibt es auf der Höhe des nächsten Randes. Ein einzelner Punkt hebt oder senkt das ganze Gelände. Ohne `terrain` ist das
Gelände eben. Ab Format 13 kann `site.terrain` außerdem `grid` (ein eingelesenes amtliches Höhenmodell als Raster) und
`datum` (Höhe von ±0 über NHN in cm) enthalten; beides schreibt die App beim Import einer GeoTIFF-Datei, beim Schreiben von
Hand weglassen. Ist `grid` vorhanden, gilt es statt der Höhenpunkte.

## 9. Materialien

Für `materialLeftId`/`materialRightId` (Wände), `floorMaterialId`/`ceilingMaterialId` (Räume) und `roof.materialId`. Statt einer Id geht auch jede Farbe als `"color:#rrggbb"`. Diese Ids gelten **nicht** für `design` an Möbeln: dort gibt es eigene Werte (Abschnitt 6). `oak-herringbone` ist nur für Böden gedacht.

| Id | Name | Gruppe |
|---|---|---|
| `paint-white` | Weiß | paint |
| `paint-warm-grey` | Warmgrau | paint |
| `paint-sand` | Sand | paint |
| `paint-sage` | Salbeigrün | paint |
| `paint-blue` | Taubenblau | paint |
| `paint-terracotta` | Terrakotta | paint |
| `paint-anthracite` | Anthrazit | paint |
| `ceiling-white` | Decke weiß | paint |
| `plaster-white` | Putz weiß | plaster |
| `plaster-grey` | Putz grau | plaster |
| `brick-red` | Klinker rot | plaster |
| `brick-light` | Klinker hell | plaster |
| `concrete` | Sichtbeton | plaster |
| `marble` | Marmor | plaster |
| `stone-wall` | Natursteinmauer | plaster |
| `oak-parquet` | Eiche Parkett | wood |
| `oak-herringbone` | Eiche Fischgrät | wood |
| `oak-light` | Eiche hell | wood |
| `walnut` | Nussbaum | wood |
| `larch-cladding` | Holzfassade Lärche | wood |
| `tiles-white` | Fliesen weiß | tiles |
| `tiles-grey` | Fliesen grau 60 × 60 | tiles |
| `tiles-sand` | Fliesen Sand | tiles |
| `tiles-anthracite` | Fliesen anthrazit | tiles |
| `carpet-grey` | Teppich grau | textile |
| `carpet-beige` | Teppich beige | textile |
| `roof-tiles` | Dachziegel rot | roof |
| `roof-tiles-anthracite` | Dachziegel anthrazit | roof |
| `roof-tiles-brown` | Dachziegel braun | roof |
| `roof-metal` | Blechdach | roof |
| `roof-gravel` | Kies (Flachdach) | roof |
| `roof-green` | Gründach | roof |
| `garden-decking` | Holzterrasse | garden |
| `garden-paving` | Pflaster | garden |
| `garden-gravel` | Kies | garden |
| `garden-soil` | Beet | garden |
| `garden-asphalt` | Asphalt (Straße) | garden |
| `garden-sidewalk` | Gehwegplatten | garden |
| `neighbour-wall` | Nachbarhaus | garden |
| `neighbour-roof` | Nachbarhaus Dach | garden |

## 10. Möbelkatalog

Maße bei Standardgröße (`scale` 1). Die Ids ändern sich nie; neue kommen dazu. **Vor einem Platzhalter hier suchen**, auch in anderen Kategorien und in der Spalte „Auch gesucht als“: Wärmepumpe, Lüftungsanlage, Batteriespeicher, Zählerschrank und Dachbodentreppe gibt es zum Beispiel.

Die Spalten `design` und `indirect` nennen die Felder, die bei diesem Möbel etwas bewirken (siehe „Design und Farben“ und „Indirektes Licht“ in Abschnitt 6). Andere Felder ignoriert die App. Leer heißt: nicht einstellbar.

<!-- Generated from the catalog (src/io/catalogDocs.ts). Do not edit by hand: run `UPDATE_DOCS=1 npm test`. -->

### Wohnen (`living`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |
|---|---|---|---|---|---|
| `sofa-3` | Sofa, 3-Sitzer | 220 × 92 × 85 |  | `body` `textile` `accent` `legs` `padding` |  |
| `sofa-2` | Sofa, 2-Sitzer | 165 × 90 × 85 |  | `body` `textile` `accent` `legs` `padding` |  |
| `corner-sofa` | Ecksofa | 260 × 180 × 85 |  | `textile` `accent` `trim` `legs` `padding` |  |
| `armchair` | Ledersessel | 85 × 85 × 90 |  | `textile` `trim` `legs` `padding` |  |
| `armchair-fabric` | Sessel | 80 × 82 × 95 |  | `body` `textile` `legs` `padding` |  |
| `pouf` | Pouf | 50 × 50 × 42 |  | `textile` |  |
| `coffee-table` | Couchtisch | 110 × 60 × 42 |  | `body` `top` `legs` |  |
| `coffee-table-round` | Couchtisch, rund | 80 × 80 × 40 |  | `top` `trim` |  |
| `tv-board` | TV-Board mit Fernseher | 180 × 45 × 125 |  | `body` `trim` `profile` `handles` `legs` | `base` `back` |
| `tv-wall` | Fernseher an der Wand | 145 × 5 × 84 (Höhe über Boden 100) |  | `trim` | `back` |
| `bookshelf` | Bücherregal | 100 × 35 × 200 |  | `body` | `base` |
| `sideboard` | Sideboard | 180 × 45 × 80 |  | `body` `trim` `profile` `handles` `legs` | `base` |
| `dining-table` | Esstisch | 160 × 90 × 75 |  | `body` `top` `legs` |  |
| `round-table` | Esstisch, rund | 110 × 110 × 75 |  | `body` `top` |  |
| `table-slab-x` | Massivholztisch mit X-Beinen | 200 × 100 × 75 | Esstisch, Massivholz, Baumkante, Baumkantentisch, Holztisch, Industrial, Mango, Wildeiche, Kreuzgestell | `top` `trim` |  |
| `table-slab-star` | Massivholztisch mit Sternfuß | 220 × 100 × 75 | Esstisch, Massivholz, Baumkante, Baumkantentisch, Holztisch, Industrial, Mittelfuß, Spider, Mikado, Nussbaum | `top` `trim` |  |
| `table-slab-skid` | Massivholztisch mit Kufen | 180 × 90 × 75 | Esstisch, Massivholz, Baumkante, Baumkantentisch, Holztisch, Industrial, U-Gestell, Kufengestell, Esche | `top` `trim` |  |
| `table-slab-large` | Massivholztisch, groß | 300 × 110 × 75 | Esstisch, Massivholz, Baumkante, Baumkantentisch, Holztisch, Industrial, XXL, Tafel, 3 m, Bohle | `top` `trim` |  |
| `chair` | Holzstuhl, klassisch | 45 × 50 × 90 |  | `body` `textile` `legs` |  |
| `chair-cantilever` | Schwingstuhl, gepolstert | 47 × 56 × 88 | Esszimmerstuhl, Esstischstuhl, modern, Freischwinger, Schwinger, Chrom | `textile` `trim` |  |
| `chair-cantilever-arms` | Schwingstuhl mit Armlehnen | 57 × 60 × 89 | Esszimmerstuhl, Esstischstuhl, modern, Freischwinger, Schwinger, Leder, Armlehnstuhl | `body` `textile` `trim` |  |
| `chair-cane` | Schwingstuhl mit Geflecht | 47 × 54 × 82 | Esszimmerstuhl, Esstischstuhl, modern, Freischwinger, Schwinger, Wiener Geflecht, Rattan, Bauhaus | `body` `trim` |  |
| `chair-shell` | Schalenstuhl mit Holzbeinen | 47 × 54 × 82 | Esszimmerstuhl, Esstischstuhl, modern, Schale, skandinavisch, Kunststoff | `body` `textile` `legs` |  |
| `chair-armchair` | Polsterstuhl mit Armlehnen | 60 × 60 × 82 | Esszimmerstuhl, Esstischstuhl, modern, Armlehnstuhl, Schalensessel, Bouclé | `textile` `trim` `legs` |  |
| `chair-velvet` | Samtstuhl mit runder Lehne | 54 × 55 × 78 | Esszimmerstuhl, Esstischstuhl, modern, Samt, Velvet, Messing, Glamour | `textile` `trim` `legs` |  |
| `bench` | Sitzbank | 140 × 40 × 46 |  | `body` `top` |  |
| `bench-slab` | Sitzbank mit Baumkante | 160 × 38 × 46 | Holzbank, Massivholz, Esszimmerbank, Baumkante | `top` `trim` |  |
| `bench-padded` | Polsterbank mit Lehne | 170 × 62 × 87 | Esszimmerbank, Küchenbank, Sitzbank, gepolstert, modern | `textile` `trim` |  |
| `rug` | Teppich | 200 × 140 × 1 |  | `textile` `accent` |  |
| `rug-round` | Teppich, rund | 160 × 160 × 1 |  | `textile` `accent` |  |
| `fireplace-stove` | Kaminofen | 55 × 45 × 110 |  | `trim` |  |
| `fireplace-wall` | Kamin, eingebaut | 180 × 50 × 250 | Kamin, Heizkamin, Ofen, Kaminwand, Feuer | `body` `top` `trim` |  |
| `fireplace-corner` | Eckkamin, eingebaut | 120 × 60 × 250 | Kamin, Heizkamin, Ofen, Panoramakamin, Feuer | `body` `top` `trim` |  |
| `piano` | Klavier | 150 × 60 × 125 |  | `body` `trim` |  |
| `shelf-open` | Regal ohne Bücher | 80 × 35 × 180 | leer, offenes Regal, Schrank; Seitenwände weglassbar (`openSides`) | `body` |  |
| `shelf-open-oak` | Regal ohne Bücher, Eiche | 120 × 35 × 180 | leer, offenes Regal, Schrank, Holz; Seitenwände weglassbar (`openSides`) | `body` |  |
| `shelf-corner` | Eckregal | 100 × 100 × 180 | Ecke, Regal, L-Form, Eckschrank, leer; Seitenwände weglassbar (`openSides`) | `body` |  |
| `shelf-corner-oak` | Eckregal, Eiche | 100 × 100 × 180 | Ecke, Regal, L-Form, Eckschrank, leer, Holz; Seitenwände weglassbar (`openSides`) | `body` |  |
| `sofa-lounge` | Loungesofa, Bouclé | 300 × 110 × 88 |  | `body` `textile` `accent` `legs` `padding` |  |
| `bench-hall` | Garderobenbank mit Ablage | 116 × 42 × 46 |  | `body` `textile` `legs` |  |
| `table-pair` | Satztische, Marmor und Nussbaum | 119 × 75 × 43 |  | `body` `top` |  |
| `console-slats` | Lamellen-Sideboard | 160 × 44 × 74 |  | `body` `trim` `legs` | `base` |
| `chair-wrap` | Loungesessel mit Rundrücken | 82 × 82 × 80 | Clubsessel, Lesesessel, Bouclé | `body` `textile` `legs` |  |
| `table-oval` | Esstisch oval mit Rillenfüßen | 200 × 100 × 76 | Säulentisch, Nussbaum, Lamellen | `body` `top` |  |

### Schlafen (`sleeping`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |
|---|---|---|---|---|---|
| `double-bed` | Doppelbett | 180 × 205 × 95 |  | `body` `textile` `accent` `legs` | `base` |
| `single-bed` | Einzelbett | 90 × 205 × 95 |  | `body` `textile` `accent` `legs` | `base` |
| `boxspring-bed` | Boxspringbett | 180 × 210 × 120 |  | `textile` `accent` `trim` `legs` | `base` |
| `bunk-bed` | Etagenbett | 100 × 208 × 165 |  | `body` `textile` |  |
| `nightstand` | Nachttisch | 45 × 40 × 50 |  | `body` `trim` `profile` `handles` `legs` | `base` |
| `wardrobe` | Kleiderschrank | 200 × 60 × 220 |  | `body` `trim` `profile` `handles` | `base` |
| `wardrobe-sliding` | Schwebetürenschrank | 220 × 65 × 230 |  | `body` `trim` `handles` | `base` |
| `wardrobe-open` | Kleiderschrank, offen | 160 × 55 × 210 | Kleiderstange, offen, Ankleide, Garderobe, begehbar, Regal; Seitenwände weglassbar (`openSides`) | `body` `trim` |  |
| `wardrobe-open-white` | Kleiderschrank, offen, weiß | 160 × 55 × 210 | Kleiderstange, offen, Ankleide, Garderobe, begehbar, Regal; Seitenwände weglassbar (`openSides`) | `body` `trim` |  |
| `wardrobe-open-corner` | Kleiderschrank, offen, Ecke | 170 × 170 × 210 | Kleiderstange, offen, Ankleide, Ecke, Eckschrank, L-Form, begehbar; Seitenwände weglassbar (`openSides`) | `body` `trim` |  |
| `dresser` | Kommode | 120 × 50 × 85 |  | `body` `trim` `profile` `handles` `legs` | `base` |
| `crib` | Kinderbett | 75 × 145 × 90 |  | `body` `accent` |  |
| `wall-desk` | Schminktisch mit Rundspiegel | 110 × 48 × 150 |  | `body` `top` `trim` `legs` | `back` |
| `bench-bed` | Bettbank mit Lederrollen | 140 × 46 × 60 | Polsterbank, Sitzbank | `body` `textile` `legs` |  |

### Küche (`kitchen`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |
|---|---|---|---|---|---|
| `kitchen-base` | Unterschrank | 60 × 60 × 90 |  | `body` `top` `trim` `profile` `handles` `splash` | `base` |
| `kitchen-drawers` | Schubladenschrank | 60 × 60 × 90 |  | `body` `top` `trim` `profile` `handles` `splash` | `base` |
| `kitchen-sink` | Spüle | 80 × 60 × 112 |  | `body` `top` `trim` `profile` `handles` `splash` | `base` |
| `stove` | Herd mit Kochfeld | 60 × 60 × 91 |  | `top` `trim` `appliance` `splash` | `base` |
| `dishwasher` | Geschirrspüler | 60 × 60 × 90 |  | `body` `top` `trim` `profile` `handles` `splash` | `base` |
| `fridge` | Kühlschrank | 60 × 68 × 200 |  | `trim` `appliance` |  |
| `tall-cabinet` | Hochschrank | 60 × 60 × 220 |  | `body` `trim` `profile` `handles` | `base` |
| `tall-oven` | Hochschrank mit Backofen | 60 × 60 × 220 |  | `body` `trim` `appliance` `profile` `handles` | `base` |
| `wall-cabinet` | Oberschrank | 80 × 35 × 70 (Höhe über Boden 145) |  | `upper` `trim` `profile` `handles` | `task` |
| `range-hood` | Dunstabzugshaube | 60 × 50 × 90 (Höhe über Boden 150) |  | `appliance` |  |
| `kitchen-island` | Kücheninsel | 180 × 90 × 92 |  | `body` `top` `trim` `profile` `handles` | `base` |
| `kitchen-corner` | Eckunterschrank, groß | 110 × 110 × 90 | Eckschrank, Ecke, L-Form, Falttür, Karussell | `body` `top` `trim` `profile` `handles` `splash` | `base` |
| `kitchen-row` | Küchenzeile, komplett | 300 × 65 × 220 |  | `body` `upper` `top` `trim` `appliance` `profile` `handles` `splash` | `task` `base` |
| `bar-stool` | Barhocker | 40 × 40 × 75 |  | `textile` `trim` |  |
| `fridge-side-by-side` | Side-by-Side-Kühlschrank | 91 × 72 × 178 | Kühlschrank, Side by Side, amerikanisch, zwei Türen, Eiswürfel, Kühl-Gefrier-Kombination | `trim` `appliance` |  |
| `cooktop-induction` | Induktionskochfeld mit Schubladen | 80 × 60 × 91 |  | `body` `top` `trim` `profile` `handles` `splash` | `base` |
| `cooktop-downdraft` | Kochfeld mit Muldenlüfter | 80 × 60 × 91 |  | `body` `top` `trim` `profile` `handles` `splash` | `base` |
| `tall-fridge-cabinet` | Hochschrank mit Einbaukühlschrank | 60 × 60 × 220 |  | `body` `trim` `profile` `handles` | `base` |
| `tall-cabinet-double` | Hochschrank, doppelt | 120 × 60 × 220 |  | `body` `trim` `profile` `handles` | `base` |
| `wall-cabinet-glass` | Oberschrank mit Glastür | 60 × 35 × 70 (Höhe über Boden 145) |  | `upper` `trim` `handles` | `task` |
| `wall-shelf-kitchen` | Wandboard mit Gläsern | 80 × 25 × 28 (Höhe über Boden 144) |  | `upper` `trim` | `task` |
| `kitchen-island-flush` | Kücheninsel ohne Überstand | 180 × 90 × 92 |  | `body` `top` `profile` `handles` | `base` |
| `wall-table` | Klapptisch | 80 × 60 × 75 | Wandklapptisch, Tisch, klappbar, Esstisch, Wandtisch, zuklappen, aufklappen; auf- und zuklappbar (`folded`) | `top` `trim` |  |
| `fridge-french-door` | Kühlschrank mit Doppeltür (French Door) | 91 × 74 × 178 | Kühlschrank, Side by Side, amerikanisch, Doppeltür, Kühl-Gefrier-Kombination | `trim` `appliance` |  |
| `kitchen-corner-carousel` | Eckunterschrank mit Karussell | 90 × 90 × 90 | Eckschrank, Ecke, L-Form, Falttür, Drehboden, Unterschrank | `body` `top` `trim` `profile` `handles` `splash` | `base` |
| `wall-cabinet-corner` | Eck-Oberschrank | 65 × 65 × 70 (Höhe über Boden 145) | Eckschrank, Ecke, Hängeschrank, Hängeschrank Ecke, L-Form, Falttür, Oberschrank | `upper` `trim` `profile` `handles` | `task` |
| `kitchen-wine` | Weinkühlschrank, Unterbau | 60 × 60 × 86 |  | `trim` `appliance` | `base` |
| `coffee-machine` | Siebträgermaschine | 32 × 38 × 38 (Höhe über Boden 90) |  | `trim` `appliance` |  |

### Bad (`bath`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |
|---|---|---|---|---|---|
| `toilet` | WC | 40 × 62 × 80 |  | `body` `trim` `ceramic` |  |
| `toilet-wall` | WC, wandhängend | 38 × 58 × 116 |  | `body` `trim` `ceramic` |  |
| `washbasin` | Waschtisch mit Unterschrank, hängend | 70 × 48 × 103 | Waschbecken, Unterschrank, Waschtisch | `body` `trim` `ceramic` `profile` `handles` | `base` |
| `washbasin-double` | Doppelwaschtisch | 140 × 50 × 103 |  | `body` `trim` `ceramic` `profile` `handles` | `base` |
| `washbasin-vanity` | Waschtisch mit Unterschrank, stehend | 80 × 48 × 112 | Waschbecken, Unterschrank, Aufsatzbecken, Waschtisch | `body` `trim` `ceramic` `profile` `handles` | `base` |
| `handbasin` | Handwaschbecken | 45 × 32 × 100 |  | `trim` `ceramic` |  |
| `bathtub` | Badewanne | 170 × 75 × 70 |  | `trim` `ceramic` |  |
| `bathtub-corner` | Eckbadewanne | 140 × 140 × 70 |  | `trim` `ceramic` |  |
| `bathtub-freestanding` | Freistehende Badewanne | 175 × 80 × 60 |  | `trim` `ceramic` |  |
| `bath-tap-floor` | Standarmatur | 25 × 25 × 110 |  | `trim` |  |
| `shower` | Dusche | 90 × 90 × 200 |  | `trim` `ceramic` |  |
| `shower-walkin` | Walk-in-Dusche | 140 × 90 × 200 |  | `trim` |  |
| `washing-machine` | Waschmaschine | 60 × 60 × 85 |  | `trim` `appliance` |  |
| `towel-radiator` | Handtuchheizkörper | 50 × 12 × 120 (Höhe über Boden 20) |  | `body` `textile` |  |
| `mirror-cabinet` | Spiegelschrank | 80 × 15 × 70 (Höhe über Boden 130) |  | `body` | `back` |
| `bath-tall-cabinet` | Hochschrank Bad | 40 × 33 × 170 |  | `body` `trim` `profile` `handles` | `base` |
| `bath-mat` | Badvorleger | 80 × 50 × 1.5 |  | `textile` |  |
| `bath-ladder` | Handtuchleiter | 50 × 14 × 166 |  | `body` `textile` |  |

### Büro (`office`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |
|---|---|---|---|---|---|
| `desk` | Schreibtisch | 140 × 70 × 75 |  | `top` `trim` `legs` |  |
| `standing-desk` | Sitz-Steh-Schreibtisch | 160 × 80 × 75 |  | `top` `trim` |  |
| `office-chair` | Bürostuhl | 62 × 62 × 110 |  | `textile` `trim` `legs` |  |
| `office-shelf` | Regal | 80 × 40 × 180 |  | `body` |  |
| `file-cabinet` | Rollcontainer | 42 × 58 × 60 |  | `body` `trim` `profile` `handles` `legs` | `base` |
| `monitor` | Bildschirm | 62 × 22 × 46 (Höhe über Boden 75) |  | `trim` |  |
| `laptop` | Laptop | 34 × 24 × 24 (Höhe über Boden 75) |  | `trim` |  |

### Beleuchtung (`lighting`)

Einbaustrahler sitzen bündig in der Decke: `elevation` = Raumhöhe − Höhe des Strahlers. `downlight-row` ist eine ganze Reihe; beim Strecken kommen Strahler dazu (etwa alle 90 cm).

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |
|---|---|---|---|---|---|
| `floor-lamp` | Stehlampe | 40 × 40 × 165 |  | `trim` |  |
| `table-lamp` | Tischlampe | 28 × 28 × 48 |  | `ceramic` |  |
| `ceiling-lamp` | Deckenleuchte | 45 × 45 × 12 (Höhe über Boden 238) |  | `trim` |  |
| `pendant-lamp` | Pendelleuchte | 40 × 40 × 90 (Höhe über Boden 160) |  | `trim` |  |
| `wall-lamp` | Wandleuchte | 20 × 16 × 22 (Höhe über Boden 180) |  | `trim` |  |
| `arc-lamp` | Bogenleuchte | 40 × 180 × 210 |  | `trim` |  |
| `led-cove` | LED-Lichtvoute | 120 × 10 × 6 (Höhe über Boden 218) | indirekt, Wandleiste, Deckenlicht, Lichtband | `trim` | `strip` |
| `led-task` | LED-Unterbauleuchte | 60 × 4 × 2 (Höhe über Boden 143) | Arbeitslicht, Lichtleiste, Küche, Lichtband | `trim` | `strip` |
| `spot-rail` | Strahlerschiene | 120 × 12 × 22 (Höhe über Boden 228) |  | `trim` |  |
| `downlight` | Einbaustrahler | 9 × 9 × 1 (Höhe über Boden 249) | Spot, Deckenspot, Einbauspot, Downlight, Deckenstrahler | `trim` |  |
| `downlight-row` | Einbaustrahler, Reihe | 270 × 9 × 1 (Höhe über Boden 249) | Spots, Deckenspots, Einbauspots, Downlights, Deckenstrahler | `trim` |  |
| `globe-brass` | Pendelkugel, Opalglas | 32 × 32 × 76 (Höhe über Boden 174) |  | `trim` |  |

### Schalter & Steckdosen (`switches`)

Ab Format 25. Rücken an die Wand wie bei jedem Wandmöbel, `elevation` und `scale` weglassen. Schalter schalten von selbst alles in ihrem Raum; wie man ihnen einzelne Lampen oder Rollläden zuweist (`controls`), steht in Abschnitt 6. Der Rauchmelder hängt in der Mitte der Decke.

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |
|---|---|---|---|---|---|
| `light-switch` | Lichtschalter | 8.1 × 1.4 × 8.1 (Höhe über Boden 100.95) | Schalter, Wippschalter, Ausschalter, Wechselschalter, Taster, Licht | `body` |  |
| `light-switch-double` | Doppelschalter | 8.1 × 1.4 × 8.1 (Höhe über Boden 100.95) | Serienschalter, Lichtschalter zweifach, Licht | `body` |  |
| `light-switch-triple` | Lichtschalter, dreifach | 22.3 × 1.4 × 8.1 (Höhe über Boden 100.95) | Dreifachschalter, Schalterkombination, Licht | `body` |  |
| `light-dimmer` | Dimmer | 8.1 × 2.2 × 8.1 (Höhe über Boden 100.95) | Drehdimmer, Lichtschalter, Helligkeit | `body` |  |
| `shutter-switch` | Rollladenschalter | 8.1 × 1.4 × 8.1 (Höhe über Boden 100.95) | Jalousieschalter, Rolladenschalter, Rollo, Raffstore, Taster | `body` |  |
| `light-shutter-switch` | Licht- und Rollladenschalter | 15.2 × 1.4 × 8.1 (Höhe über Boden 100.95) | Kombination, Jalousieschalter, Rolladenschalter, Lichtschalter | `body` |  |
| `switch-socket` | Lichtschalter mit Steckdose | 8.1 × 1.4 × 15.2 (Höhe über Boden 93.85) | Kombination, Schalter-Steckdosen-Kombination, Schuko | `body` |  |
| `smart-panel` | Smart-Home-Bedienfeld | 18 × 1.6 × 11.5 (Höhe über Boden 118) | Touchpanel, Zentralschalter, Alles aus, Zentral aus, KNX, Tablet, Haussteuerung, Szenen | `body` |  |
| `socket` | Steckdose | 8.1 × 1.4 × 8.1 (Höhe über Boden 25.95) | Schuko, Steckdose einfach, Strom | `body` |  |
| `socket-double` | Steckdose, zweifach | 15.2 × 1.4 × 8.1 (Höhe über Boden 25.95) | Doppelsteckdose, Schuko, Strom | `body` |  |
| `socket-triple` | Steckdose, dreifach | 22.3 × 1.4 × 8.1 (Höhe über Boden 25.95) | Dreifachsteckdose, Schuko, Strom | `body` |  |
| `socket-usb` | Steckdose mit USB-Lader | 15.2 × 1.4 × 8.1 (Höhe über Boden 25.95) | USB, USB-C, Ladegerät, Handy laden, Schuko | `body` |  |
| `socket-outdoor` | Außensteckdose | 8.4 × 5.2 × 9.4 (Höhe über Boden 40) | Feuchtraumsteckdose, Klappdeckel, Garten, Terrasse, Schuko, Strom | `body` |  |
| `data-socket` | Netzwerk- und TV-Dose | 15.2 × 1.4 × 8.1 (Höhe über Boden 25.95) | LAN, Internet, Antennendose, SAT, Fernsehen, RJ45 | `body` |  |
| `room-thermostat` | Raumthermostat | 8.1 × 1.8 × 8.1 (Höhe über Boden 125.95) | Thermostat, Temperaturregler, Heizung, Fußbodenheizung, Klima | `body` |  |
| `intercom` | Video-Sprechanlage | 14 × 2.2 × 21 (Höhe über Boden 140) | Gegensprechanlage, Türsprechanlage, Türöffner, Haustelefon, Klingel innen, Monitor | `body` |  |
| `doorbell` | Klingel mit Kamera | 9 × 2 × 17 (Höhe über Boden 112) | Türklingel, Haustürklingel, Videoklingel, Gegensprechanlage, Eingang | `trim` |  |
| `smoke-detector` | Rauchmelder | 11 × 11 × 4.2 (Höhe über Boden 245.8) | Rauchwarnmelder, Feuermelder, Brandmelder, Decke | `body` |  |

### Pflanzen & Deko (`decor`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |
|---|---|---|---|---|---|
| `plant-large` | Zimmerpflanze, groß | 60 × 60 × 160 |  | `ceramic` |  |
| `plant-small` | Zimmerpflanze, klein | 32 × 32 × 60 |  | `ceramic` |  |
| `plant-monstera` | Monstera | 90 × 90 × 140 |  | `ceramic` |  |
| `cactus` | Kaktus | 30 × 30 × 90 |  | `ceramic` |  |
| `vanity-set` | Seifenspender und Tiegel auf Steintablett | 14 × 26 × 21 (Höhe über Boden 84) |  | `body` `trim` `ceramic` |  |
| `eucalyptus-vase` | Eukalyptus in Keramikvase | 44 × 44 × 56 (Höhe über Boden 75) |  | `ceramic` |  |
| `coffee-tray` | Holztablett mit Kerze und Tasse | 41 × 24 × 16 (Höhe über Boden 42) |  | `body` `textile` `ceramic` |  |
| `vase-branches` | Vase mit Zweigen | 40 × 40 × 120 |  | `ceramic` |  |
| `fruit-bowl` | Obstschale | 30 × 30 × 13 (Höhe über Boden 75) |  | `ceramic` |  |
| `mirror` | Spiegel | 60 × 4 × 160 (Höhe über Boden 20) |  | `body` | `back` |
| `mirror-round` | Spiegel, rund | 70 × 4 × 70 (Höhe über Boden 120) |  | `trim` | `back` |
| `picture` | Bild | 80 × 3 × 60 (Höhe über Boden 130) |  | `body` |  |
| `wall-clock` | Wanduhr | 35 × 4 × 35 (Höhe über Boden 180) |  | `trim` |  |
| `curtain` | Vorhang | 150 × 12 × 250 |  | `textile` `trim` |  |
| `acoustic-oak` | Akustikpaneel, Eiche auf Filz | 60 × 2.4 × 240 |  | `body` |  |

### Technik & Haushalt (`utility`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |
|---|---|---|---|---|---|
| `inverter` | Wechselrichter (PV) | 52 × 20 × 68 (Höhe über Boden 114) | Photovoltaik, Solar, PV | `appliance` |  |
| `home-battery` | Batteriespeicher | 62 × 26 × 125 | Stromspeicher, PV-Speicher, Akku, Solar | `appliance` |  |
| `meter-cabinet` | Zählerschrank / Verteilerkasten | 80 × 22 × 110 (Höhe über Boden 50) | Sicherungskasten, Stromkasten, Hausanschluss | `body` `trim` `appliance` |  |
| `distribution-box` | Unterverteilung (klein) | 40 × 12 × 50 (Höhe über Boden 140) | Sicherungskasten, Sicherungen | `body` `trim` `appliance` |  |
| `heat-pump` | Wärmepumpe, Außengerät | 110 × 45 × 95 | Heizung, Luftwärmepumpe, Außeneinheit, WP | `trim` |  |
| `heat-pump-indoor` | Wärmepumpe, Innengerät mit Speicher | 60 × 70 × 200 | Heizung, Hydraulikmodul, Innenteil, Inneneinheit, WP, Hydraulikturm | `trim` `appliance` |  |
| `heat-pump-indoor-wall` | Wärmepumpe, Innengerät (Wand) | 45 × 35 × 80 (Höhe über Boden 110) | Heizung, Hydraulikmodul, Inneneinheit, WP | `trim` `appliance` |  |
| `hot-water-tank` | Warmwasserspeicher | 65 × 68 × 185 | Boiler, Pufferspeicher, Speicher, Warmwasser, Heizung | `trim` `appliance` |  |
| `ventilation-unit` | Lüftungsanlage, Zentralgerät | 60 × 55 × 160 (Höhe über Boden 90) | Lüftung, KWL, Wohnraumlüftung, Wärmerückgewinnung, Lüftungsgerät | `body` `appliance` |  |
| `ventilation-valve` | Lüftungsventil (Decke) | 20 × 20 × 5 (Höhe über Boden 245) | Lüftung, KWL, Tellerventil, Zuluft, Abluft | `body` |  |
| `ventilation-wall` | Lüfter, dezentral (Wand) | 30 × 8 × 30 (Höhe über Boden 200) | Lüftung, Wohnraumlüftung, Pendellüfter, Lüftungsgerät | `body` |  |
| `robot-vacuum` | Saugroboter mit Station | 38 × 50 × 42 |  | `appliance` |  |
| `drying-rack` | Wäscheständer | 180 × 58 × 100 |  | `body` `textile` `trim` |  |
| `dryer` | Wäschetrockner | 60 × 62 × 85 |  | `trim` `appliance` |  |
| `rack-19` | 19-Zoll-Netzwerkschrank, 12 HE | 60 × 60 × 64 (Höhe über Boden 120) |  | `trim` |  |

### Haus außen (`exterior`)

Alles, was an der Hauswand sitzt, hat den Rücken bei `rotation: 0` oben (−y): Für die Fassade unten im Plan passt also `rotation: 0`. Die Mitte liegt um T/2 vor der Außenseite der Wand (Wandachse + halbe Wanddicke). **Eingangsstufen**: Die oberste Fläche liegt auf Fußbodenhöhe, `elevation` = −Höhe der Stufen (34 cm: `-34`); dafür muss das Gelände vor dem Haus tiefer liegen, siehe `site.terrain`. **Hausnummer**: Text in `label`, höchstens 6 Zeichen aus Ziffern und kleinen Buchstaben, z. B. `"12a"`. **Zäune, Gartenmauer und Tor** wachsen beim Strecken mit (mehr Pfosten und Latten): ein 8 m langer Zaun ist ein Objekt mit `scale.x` = 4. **Balkone, Dachterrasse und französischer Balkon** gehören ins Obergeschoss, siehe Abschnitt 6.

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |
|---|---|---|---|---|---|
| `canopy-glass` | Vordach, Glas | 160 × 95 × 40 (Höhe über Boden 222) | Haustürdach, Glasvordach, Eingang, Überdachung | `trim` |  |
| `canopy-flat` | Vordach, flach mit Licht | 200 × 110 × 16 (Höhe über Boden 224) | Haustürdach, Eingang, Überdachung | `body` |  |
| `entrance-steps` | Eingangsstufen | 160 × 120 × 34 (Höhe über Boden -34) | Treppe außen, Podest, Hauseingang, Stufe, Eingangspodest | `top` |  |
| `mailbox-wall` | Briefkasten (Wand) | 37 × 13 × 36 (Höhe über Boden 105) | Postkasten, Post, Zeitung | `body` `trim` |  |
| `mailbox-stand` | Standbriefkasten mit Zeitungsfach | 45 × 24 × 125 | Postkasten, Post, Zeitung, Briefkastenanlage | `body` `trim` |  |
| `house-number` | Hausnummer | 13 × 2.4 × 20 (Höhe über Boden 165) | Nummer, Ziffer, Zahl, Adresse | `body` |  |
| `outdoor-light` | Außenleuchte, auf und ab | 11 × 13 × 22 (Höhe über Boden 185) | Wandlampe außen, Up-Down-Leuchte, Fassadenleuchte, Haustürlampe, Lampe | `body` |  |
| `path-light` | Wegeleuchte | 16 × 16 × 65 | Pollerleuchte, Gartenlampe, Wegbeleuchtung, Außenleuchte, Lampe | `body` |  |
| `awning` | Markise | 400 × 250 × 60 (Höhe über Boden 200) | Sonnenschutz, Terrassendach, Sonnensegel, Gelenkarmmarkise | `textile` `accent` `trim` |  |
| `balcony` | Balkon | 360 × 150 × 22 (Höhe über Boden -24) | Austritt, Geländer, Loggia | `body` `top` |  |
| `balcony-posts` | Balkon auf Stützen | 400 × 200 × 22 (Höhe über Boden -24) | Austritt, Geländer, Vorstellbalkon, Pfosten | `body` `top` |  |
| `roof-terrace` | Dachterrasse | 400 × 300 × 8 | Terrasse, Flachdach, Geländer, Holzdeck | `body` `top` |  |
| `juliet-balcony` | Französischer Balkon | 136 × 10 × 92 (Höhe über Boden 5) | Fenstergitter, Absturzsicherung, Geländer, bodentiefes Fenster | `body` |  |
| `fence-mesh` | Zaun, Metallstäbe | 250 × 6 × 100 | Doppelstabmatte, Gartenzaun, Einfriedung, Gitter | `body` |  |
| `fence-boards` | Zaun, Holz quer | 180 × 8 × 120 | Lattenzaun, Gartenzaun, Rhombus, Einfriedung | `body` `trim` |  |
| `fence-picket` | Zaun, Latten | 200 × 10 × 90 | Lattenzaun, Staketenzaun, Gartenzaun, Landhaus, Einfriedung | `body` |  |
| `garden-wall` | Gartenmauer | 300 × 24 × 100 | Mauer, Grundstücksmauer, Einfriedung, Sichtschutz | `body` `top` |  |
| `garden-gate` | Gartentor | 110 × 10 × 100 | Hoftor, Pforte, Einfahrtstor, Tor, Gartentür | `body` `trim` |  |

### Garten (`outdoor`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |
|---|---|---|---|---|---|
| `garden-table` | Gartentisch | 150 × 90 × 74 |  | `body` `trim` |  |
| `garden-chair` | Gartenstuhl | 55 × 58 × 88 |  | `body` |  |
| `garden-bench` | Gartenbank | 150 × 62 × 85 |  | `body` `trim` |  |
| `lounger` | Sonnenliege | 70 × 195 × 75 |  | `textile` `trim` |  |
| `parasol` | Sonnenschirm | 250 × 250 × 245 |  | `body` `textile` |  |
| `tree` | Baum | 320 × 320 × 520 |  |  |  |
| `shrub` | Strauch | 120 × 120 × 100 |  |  |  |
| `hedge` | Hecke | 200 × 60 × 150 |  |  |  |
| `hedge-low` | Hecke, niedrig (Buchs) | 150 × 40 × 60 |  |  |  |
| `grill` | Grill | 60 × 55 × 100 |  | `body` `trim` |  |
| `raised-bed` | Hochbeet | 120 × 80 × 95 |  | `body` |  |
| `planter` | Pflanzkübel | 60 × 60 × 110 |  | `ceramic` |  |
| `fire-bowl` | Feuerschale | 80 × 80 × 54 |  | `trim` |  |
| `pool-round` | Aufstellpool, rund | 366 × 366 × 107 |  | `appliance` |  |
| `bins` | Mülltonnen | 130 × 75 × 107 |  | `appliance` |  |
| `garden-shed` | Gartenhaus | 250 × 210 × 232 |  | `body` `trim` |  |
| `privacy-screen` | Sichtschutz, Holz | 180 × 9 × 180 |  | `body` |  |
| `lawn-mower` | Rasenmäher | 55 × 150 × 100 |  | `textile` `trim` |  |
| `robot-mower` | Mähroboter mit Ladestation | 62 × 100 × 32 |  | `appliance` |  |
| `wheelbarrow` | Schubkarre | 65 × 145 × 70 |  | `body` `trim` |  |
| `garden-tools` | Gartengeräte am Wandhalter | 110 × 22 × 175 |  | `body` `textile` `trim` |  |
| `tool-shed` | Geräteschuppen, Metall | 210 × 130 × 200 |  | `trim` |  |
| `garden-house-modern` | Gartenhaus, modern (Flachdach) | 400 × 300 × 250 |  | `body` `trim` |  |
| `pergola-slat` | Lamellenpergola | 400 × 320 × 260 |  | `trim` |  |
| `garden-lounge` | Gartenlounge, Teak | 224 × 86 × 80 |  | `body` `textile` |  |

### Garage & Auto (`garage`)

Die Garage selbst besteht aus Wänden (ein Raum wie jeder andere) mit einer Tür im Design `garage`. Autos und Fahrräder zeigen mit der Front nach +y (bei `rotation: 0` nach unten im Plan).

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |
|---|---|---|---|---|---|
| `car-small` | Kleinwagen | 170 × 385 × 150 |  | `body` `trim` |  |
| `car-estate` | Kombi | 185 × 480 × 150 |  | `body` `trim` |  |
| `car-suv` | SUV | 192 × 470 × 170 |  | `body` `trim` |  |
| `carport-single` | Carport | 320 × 520 × 240 |  | `body` |  |
| `carport-double` | Doppelcarport | 600 × 520 × 240 |  | `trim` |  |
| `wallbox` | Wallbox | 26 × 14 × 40 (Höhe über Boden 100) |  | `body` |  |
| `garage-shelf` | Schwerlastregal | 180 × 50 × 200 |  | `body` `trim` |  |
| `bicycle` | Fahrrad | 60 × 180 × 100 | Rad, Bike, Fahrräder | `body` `textile` `trim` |  |
| `e-bike` | E-Bike | 60 × 180 × 100 | Fahrrad, Pedelec, Rad, Elektrofahrrad | `body` `textile` `trim` |  |

### Treppen (`stairs`)

Die **Dachbodentreppe** (`attic-ladder`) führt nicht ins nächste Geschoss, sondern auf den Dachboden unter dem Dach. Sie gehört unter die flache Decke des obersten Geschosses, siehe Abschnitt 7. Der **Luftraum** (`open-void`, ab Format 23) ist ein Loch im Boden des Obergeschosses mit Geländer, siehe Abschnitt 6.

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |
|---|---|---|---|---|---|
| `stair-straight` | Gerade Treppe | 100 × 375 × 275 |  | `body` `top` | `step` |
| `stair-l-left` | L-Treppe, nach links | 275 × 275 × 275 |  | `body` `top` | `step` |
| `stair-l-right` | L-Treppe, nach rechts | 275 × 275 × 275 |  | `body` `top` | `step` |
| `stair-spiral` | Wendeltreppe | 170 × 170 × 275 |  | `top` `trim` | `step` |
| `stair-custom` | Treppe nach Maß (mit Podest) (ab Format 7) | aus `stair` berechnet, siehe Abschnitt 6 |  | `body` `top` `trim` | `step` |
| `attic-ladder` | Dachbodentreppe | 70 × 150 × 250 | Bodentreppe, Speichertreppe, Klapptreppe, Treppe, Dachboden, Leiter, Bodenluke; auf- und zuklappbar (`folded`) |  |  |
| `open-void` | Luftraum (Galerie) | 300 × 250 × 2 (Höhe über Boden -2) | Galerie, offene Decke, Deckenöffnung, Loch in der Decke, Empore, zweigeschossig |  |  |

### Dachfenster & Gauben (`roof`)

Dachfenster und Gauben liegen in der Dachschräge des obersten Geschosses (ab Format 20). B × T ist die Fläche im Plan, die Höhe ergibt sich aus der Schräge. Wie man sie setzt, steht in Abschnitt 7. Der **Schornstein** (`chimney`, ab Format 23) gehört ins oberste Geschoss; seine Höhe setzt die App selbst (über das Dach hinaus), `scale.z` weglassen.

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |
|---|---|---|---|---|---|
| `roof-window` | Dachfenster | 78 × 118 × 10 | Dachflächenfenster, Velux, Fenster, Dachschräge, Dach, Oberlicht |  |  |
| `dormer-gable` | Giebelgaube | 200 × 200 × 100 | Gaube, Dachgaube, Satteldachgaube, Spitzgaube, Dach |  |  |
| `dormer-shed` | Schleppgaube | 260 × 200 × 100 | Gaube, Dachgaube, Schleppdachgaube, Dach |  |  |
| `dormer-flat` | Flachdachgaube | 260 × 200 × 100 | Gaube, Dachgaube, Kastengaube, Dach |  |  |
| `chimney` | Schornstein | 60 × 60 × 400 | Kamin, Schlot, Abzug, Ofen, Rauchabzug, Esse, Dach | `body` `top` `trim` |  |

### Platzhalter (`placeholder`, ab Format 7)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |
|---|---|---|---|---|---|
| `placeholder` | Platzhalter, eckig | 100 × 100 × 100 (Größe über `scale`, dazu `label` und `color`) |  |  |  |
| `placeholder-round` | Platzhalter, rund | 100 × 100 × 100 (Größe über `scale`, dazu `label` und `color`) |  |  |  |

## 11. Prüfen und Fehler

Beim Öffnen prüft die App die Datei und repariert, was geht:

- fehlende oder doppelte ids werden neu vergeben,
- Wände ohne Länge, Türen/Fenster ohne passende Wand und Gartenflächen mit weniger als drei Punkten werden übersprungen,
- Öffnungen neben der Wand werden auf die Wand gesetzt,
- fehlende Werte bekommen Standardwerte (Wanddicke 24, Wandhöhe 250, Geschosshöhe 275 …),
- Treppenmaße außerhalb der erlaubten Bereiche werden auf den nächsten gültigen Wert gesetzt,
- eine über `scale` gestreckte Treppe nach Maß (`stair-custom`) bekommt dieselbe Grundfläche über ihre Maße (`width`, `gap`, `tread`, `landingDepth`), `scale.x` und `scale.y` werden 1.

Ein Garagentor, das nach außen statt in die Garage fahren würde (`swingFlipped` an einer Wand mit nur einer Raumseite), wird umgedreht. Doppelt eingetragene Wände (gleiche Endpunkte, auch in umgekehrter Richtung, bis 1 cm Abweichung) werden zu einer zusammengefasst; Türen und Fenster der doppelten Wand wandern mit, an dieselbe Stelle und mit derselben Öffnungsrichtung. Decken gibt es in der Datei nicht: sie entstehen aus den erkannten Räumen und können daher nicht doppelt sein.

**Ohne Meldung ignoriert** werden unbekannte Feldnamen und Werte, die es nicht gibt (z. B. ein erfundener `doorStyle`, eine `design`-Oberfläche an der falschen Stelle oder `indirect` ohne `power`). Deshalb Werte immer genau aus dieser Seite übernehmen und die Datei am besten mit dem [Schema](plan-format.schema.json) prüfen.

**Ältere App.** Meldet die App „Die Datei stammt aus einer neueren Programmversion“, kennt sie dieses Format noch nicht. Dann in der App, aus der die Datei stammt, **Exportieren → Projektdatei → Kopie für die Hauptversion** wählen. Diese Kopie hat Format 17, ohne `design`, `designs`, `indirect`, `cove` und `decor`, ohne Dachschrägen (`knee`, `open`), Dachfenster und Gauben, ohne `panels`, `shade`, `corner`, `fixedBelow`, `gutter` und Luftraum; ein Walmdach wird zum Satteldach, ein offener Durchgang zu einer Tür; Nachbarhäuser werden wieder zu Klötzen (ohne `roof`). Neuere Möbel erscheinen in der älteren App als graue Kästen.

Was repariert wurde, steht danach als Hinweis unten im Bild. Unbrauchbare Dateien (kein JSON, keine Stockwerke, neuere Formatversion) werden mit einer verständlichen Meldung abgelehnt – der aktuelle Plan bleibt dann unverändert.

## 12. Checkliste für KI-Assistenten

1. Maßstab bestimmen (bekannte Bemaßung im Bild), alle Werte in **cm**, **y zeigt nach unten**. Plan so übernehmen, wie er gezeichnet ist (nicht selbst drehen).
2. Außenwände als geschlossenen Zug mit exakt gleichen Eckpunkten anlegen, dann Innenwände mit Endpunkten genau auf den Mittellinien. **Keine Wand doppelt.**
3. Geschosshöhe = Fußboden bis Fußboden (z. B. 280), Wandhöhe = lichte Raumhöhe (z. B. 255).
4. Türen/Fenster: `offset` = Abstand vom `start` der Wand bis zur **Mitte** der Öffnung. Öffnungsrichtung mit `swingFlipped` nach der Regel in Abschnitt 4 bestimmen. **Garagentor: `swingFlipped` weglassen.** Schiebetüren sind Türen mit `doorStyle: "sliding"` (innen) oder `"lift-slide"` (zur Terrasse), keine Fenster.
5. Räume benennen (`rooms` mit grobem Polygon im Raum).
6. Möbel nur mit Ids aus dem Katalog; Vorderseite zeigt bei `rotation: 0` nach unten. Seitenverkehrte Möbel (z. B. Ecksofa) mit `mirrored: true`. **Vor jedem Platzhalter den ganzen Katalog durchsuchen** (Namen und „Auch gesucht als“, alle Kategorien; z. B. Dachbodentreppe = `attic-ladder` unter Treppen). Nur was es wirklich nicht gibt als **Platzhalter** (`placeholder` mit `label`), nicht als verzerrtes Möbel.
   Jedes Möbel an der Wand mit der Formel aus Abschnitt 6 rechnen (`Wanddicke/2 + Tiefe/2`) und die `rotation` nach der Tabelle dort wählen. Türen, Laufwege und Fenster frei halten.
7. Treppen aus echten Plänen als **`stair-custom`** mit den Maßen aus dem Plan (Laufbreite, Steigungen, Auftritt, Podest), **ohne `scale`**. Grundfläche mit den Formeln aus Abschnitt 6 nachrechnen und mit dem Treppenhaus im Plan vergleichen. Treppe im unteren Geschoss, unterste Stufe vorne (+y bei `rotation: 0`). Das Loch im oberen Geschoss und sein Geländer entstehen von selbst, keine eigenen Geländer-Möbel dafür setzen.
8. Mehrere Geschosse: `elevation` stapeln (Erdgeschoss 0, Keller negativ), Dach nur beim obersten. **Balkon, Dachterrasse und Luftraum** sind Objekte im Obergeschoss, ihr Geländer entsteht von selbst (Abschnitt 6). Eingeschossige Anbauten bekommen ihr Flachdach automatisch. **Dachgeschoss mit Schrägen:** `knee` am Dach setzen, Wände trotzdem mit voller Höhe eintragen, Dachfenster und Gauben als Objekte (Abschnitt 7).
9. Farben und Stil gewünscht? Wände und Böden über Abschnitt 9, Möbel über `design` und `indirect` (Abschnitt 6). Nur Felder verwenden, die in Abschnitt 10 beim Möbel stehen.
10. Komplette Datei in **einem** JSON-Codeblock ausgeben.
11. **Eine vorhandene Datei überarbeiten?** Nicht nur die neuen Teile ergänzen, sondern die ganze Datei noch einmal gegen diese Checkliste prüfen. Alte Fehler (z. B. `swingFlipped` am Garagentor, doppelte Wände, gestreckte Möbel) bleiben sonst einfach stehen.
