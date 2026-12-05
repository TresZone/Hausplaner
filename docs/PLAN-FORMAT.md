# Hausplaner-Dateiformat (für KI-Assistenten und eigene Werkzeuge)

Diese Seite beschreibt das Dateiformat des Hausplaners so, dass **Claude oder ein anderer KI-Assistent** daraus eine Datei erzeugen kann, die sich in der App öffnen lässt – zum Beispiel aus einem Grundriss-Bild (PNG/PDF) oder einer Beschreibung.

> **Kurzanleitung für Menschen:** Sag deinem Claude zum Beispiel:
> *„Lies https://github.com/TresZone/Hausplaner/blob/main/docs/PLAN-FORMAT.md und erstelle aus meinem Grundriss (Bild im Anhang) eine Hausplaner-Datei. Antworte mit der vollständigen JSON-Datei in einem Codeblock.“*
> Die Antwort speicherst du als Datei mit der Endung `.hausplan.json` und öffnest sie im Hausplaner über **Haus-Menü → Öffnen**. Oder einfacher: Antwort kopieren und **Haus-Menü → Aus Zwischenablage laden** wählen.
>
> Noch bequemer geht es aus der App heraus: **Haus-Menü → Mit Claude bearbeiten** kopiert einen fertigen Auftrag samt aktuellem Plan, den du in deinen Claude-Chat einfügst. Die App selbst schickt dabei nichts ins Internet.

Dazugehörige Dateien:

- [`beispiel-plan.hausplan.json`](beispiel-plan.hausplan.json) – kleines, vollständiges Beispiel (ein Geschoss, zwei Räume, Türen, Fenster, Möbel, Dach, Terrasse)
- [`plan-format.schema.json`](plan-format.schema.json) – JSON-Schema zum Prüfen

---

## 1. Grundregeln

| Regel | Bedeutung |
| --- | --- |
| **Einheit** | Alle Maße in **Zentimetern** (cm). |
| **Koordinaten** | Grundriss von oben: **x nach rechts, y nach unten** (wie Pixel in einem Bild). Der Ursprung ist frei wählbar; üblich ist die linke obere Hausecke bei (0, 0). |
| **ids** | Jedes Element hat eine `id` (Text), die **im ganzen Projekt eindeutig** ist, z. B. `"wall_eg_3"`. Türen und Fenster verweisen über `wallId` auf ihre Wand. |
| **Version** | `"version": 6` (aktuelles Format). Ältere Versionen werden beim Öffnen automatisch umgewandelt. |
| **Reines JSON** | Keine Kommentare, keine abschließenden Kommas. |

Grundgerüst:

```json
{
  "format": "hausplaner",
  "version": 6,
  "id": "project_1",
  "name": "Mein Haus",
  "mode": "offline",
  "floors": [ /* Stockwerke, unterstes zuerst */ ],
  "materials": [],
  "site": { "areas": [ /* Garten */ ] }
}
```

## 2. Stockwerke (`floors`)

```json
{ "id": "floor_eg", "name": "Erdgeschoss", "elevation": 0, "height": 275,
  "walls": [], "openings": [], "rooms": [], "objects": [] }
```

- `elevation`: Höhe des Fußbodens über dem Gelände. Erdgeschoss `0`, Obergeschoss = `elevation + height` des Geschosses darunter (z. B. `275`). Fehlt der Wert, stapelt die App die Geschosse selbst.
- `height`: Geschosshöhe inkl. Decke, üblich `275`.
- `roof` (optional, nur beim obersten Geschoss): siehe Abschnitt 7.

## 3. Wände (`walls`)

```json
{ "id": "wall_oben", "start": { "x": 0, "y": 0 }, "end": { "x": 1000, "y": 0 }, "thickness": 36.5, "height": 250 }
```

- `start` und `end` liegen auf der **Mittellinie** der Wand. Eine 36,5 cm dicke Außenwand von (0,0) nach (1000,0) reicht also von y = −18,25 bis y = 18,25.
- Übliche Dicken: Außenwand `36.5` (oder 30–42), tragende Innenwand `17.5` oder `24`, leichte Innenwand `11.5`. Wandhöhe meist `250`.
- **Wichtig für die Raumerkennung:** Wände, die sich treffen, müssen **exakt denselben Endpunkt** haben (Ecken), oder eine Wand endet genau auf der Mittellinie einer anderen (T-Stoß). Nur rundum geschlossene Wandzüge ergeben einen Raum mit Fläche.
- Beim Übertragen aus einem Bild: Maßstab aus einer bekannten Länge (Bemaßung) bestimmen, dann alle Wände auf glatte Werte runden (z. B. auf 0,5 cm oder 1 cm) und Ecken exakt gleich setzen.
- Optional: `materialLeftId`, `materialRightId` (Wandfarbe je Seite, Abschnitt 9). „Links“ ist die Seite, auf die die Wandrichtung (start → end) um +90° gedreht zeigt. Bei einer Wand von links nach rechts ist das **unten** (größeres y), bei einer Wand von oben nach unten ist es **links**.

## 4. Türen und Fenster (`openings`)

```json
{ "id": "door_1", "wallId": "wall_unten", "kind": "door", "offset": 700, "width": 101, "height": 213.5, "sillHeight": 0 }
{ "id": "window_1", "wallId": "wall_oben", "kind": "window", "offset": 300, "width": 126, "height": 138.5, "sillHeight": 90 }
```

- `offset`: Abstand vom **Wandanfang (`start`) bis zur Mitte** der Öffnung, entlang der Wand. Die Öffnung muss ganz auf die Wand passen: `width/2 ≤ offset ≤ Wandlänge − width/2`.
- Typische Maße: Innentür `88.5 × 201`, Bad/WC `76 × 201`, Haustür `101 × 213.5`, Fenster `126 × 138.5` mit Brüstung `sillHeight: 90`, bodentiefes Fenster `sillHeight: 0`, Höhe `213.5`.
- Nur Türen, optional:
  - `swingFlipped: true` – Türblatt öffnet zur anderen Wandseite (ohne: zur „linken“ Seite, siehe Wände).
  - `hingeFlipped: true` – Türband auf der Seite des Wandendes (`end`) statt des Wandanfangs (`start`).
  - `doorStyle`: `flat` (glatt), `panels` (Kassette), `country` (Landhaus), `glass` (Glaseinsatz), `entrance` (Haustür), `garage` (Garagentor, Sektionaltor; übliche Größe `250 × 212.5`, fährt in den Raum hinein, `swingFlipped: true` schickt es zur anderen Seite). Ohne Angabe: Haustür in Außenwänden, sonst glatt.
  - `doorFinish`: `white`, `grey`, `oak`, `walnut`, `anthracite`.

## 5. Räume (`rooms`)

Räume erkennt der Hausplaner **selbst** aus den geschlossenen Wandzügen und berechnet die Fläche. Einträge in `rooms` dienen nur dazu, Räumen **Namen und Bodenbeläge** zu geben:

```json
{ "id": "room_wohnen", "name": "Wohnen / Essen", "polygon": [ {"x": 20, "y": 20}, {"x": 590, "y": 20}, {"x": 590, "y": 780}, {"x": 20, "y": 780} ], "floorMaterialId": "oak-parquet" }
```

Das `polygon` muss nur ungefähr im Raum liegen (z. B. die Innenkanten der Wände); die App ersetzt es durch die exakt erkannte Form. Optional `floorMaterialId` und `ceilingMaterialId`.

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
- `scale`: Größe relativ zum Katalogmaß (1 = Standard). `{"x": 1.2}` macht ein Möbel 20 % breiter.
- **Treppen** sind Objekte der Kategorie „Treppen“. Sie stehen im **unteren** Geschoss und führen von der Vorderseite (unterste Stufe, +y bei `rotation: 0`) nach hinten (−y) hinauf; im Geschoss darüber entsteht automatisch das Treppenloch. `scale.z` weglassen – dann passt die App die Treppe an die Geschosshöhe an.
  Treppen haben optional `railing`: `"bars"` (Holz-Handlauf mit Stäben), `"rods"` (Edelstahl-Reling) oder `"glass"` (Glas). Fehlt der Wert (oder `"none"`), hat die Treppe kein Geländer. An freien Seiten erscheint das Geländer, an Wänden ein Handlauf; oben um das Treppenloch das Geländer im selben Stil.
- Lampen haben optional `brightness` (0 … 3, 1 = normal).

## 7. Dach (`roof`, beim obersten Geschoss)

```json
"roof": { "kind": "gable", "pitch": 35, "overhang": 50, "ridge": "x" }
```

`kind`: `gable` (Satteldach), `shed` (Pultdach), `flat` (Flachdach). `pitch`: Neigung in Grad (0–60). `overhang`: Dachüberstand in cm. `ridge`: First entlang `x` (links–rechts) oder `y` (oben–unten). Optional `flipped` (Pultdach: hohe Seite gegenüber) und `materialId`.

## 8. Garten (`site.areas`)

```json
{ "id": "site_terrasse", "kind": "terrace", "polygon": [ {"x": 620, "y": 818}, {"x": 980, "y": 818}, {"x": 980, "y": 1100}, {"x": 620, "y": 1100} ] }
```

`kind`: `lawn` (Rasen), `terrace` (Terrasse), `paving` (Weg/Pflaster), `gravel` (Kies), `bed` (Beet), `water` (Teich). Bäume und Gartenmöbel sind Objekte (Kategorie „Außen“) im Erdgeschoss.

**Grundstück (ab Format 6, optional):** `mode` ist `"offline"` (Standard) oder `"online"`. Ein geladenes Grundstück steht in
`site.parcels` (Flurstücke mit `polygon` in cm, `main: true` für das eigene Grundstück, dazu `label`, `district` = Gemarkung,
`flur`, `number`, `officialArea` in m²) und `site.geo` (UTM-Koordinaten EPSG:25832 des Planpunkts (0, 0) und `rotation` gegen Norden).
Beides erzeugt der Hausplaner selbst beim Laden des Grundstücks – beim Schreiben von Hand einfach weglassen.

## 9. Materialien

Für `materialLeftId`/`materialRightId` (Wände), `floorMaterialId`/`ceilingMaterialId` (Räume) und `roof.materialId`. Statt einer Id geht auch jede Farbe als `"color:#rrggbb"`.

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
| `oak-parquet` | Eiche Parkett | wood |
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

## 10. Möbelkatalog

Maße bei Standardgröße (`scale` 1). Die Ids ändern sich nie; neue kommen dazu.

### Wohnen (`living`)

| catalogId | Name | B × T × H (cm) |
|---|---|---|
| `sofa-3` | Sofa, 3-Sitzer | 220 × 92 × 85 |
| `sofa-2` | Sofa, 2-Sitzer | 165 × 90 × 85 |
| `corner-sofa` | Ecksofa | 260 × 180 × 85 |
| `armchair` | Ledersessel | 85 × 85 × 90 |
| `armchair-fabric` | Sessel | 80 × 82 × 95 |
| `pouf` | Pouf | 50 × 50 × 42 |
| `coffee-table` | Couchtisch | 110 × 60 × 42 |
| `coffee-table-round` | Couchtisch, rund | 80 × 80 × 40 |
| `tv-board` | TV-Board mit Fernseher | 180 × 45 × 125 |
| `tv-wall` | Fernseher an der Wand | 145 × 5 × 84 (Höhe über Boden 100) |
| `bookshelf` | Bücherregal | 100 × 35 × 200 |
| `sideboard` | Sideboard | 180 × 45 × 80 |
| `dining-table` | Esstisch | 160 × 90 × 75 |
| `round-table` | Esstisch, rund | 110 × 110 × 75 |
| `chair` | Stuhl | 45 × 50 × 90 |
| `bench` | Sitzbank | 140 × 40 × 46 |
| `rug` | Teppich | 200 × 140 × 1 |
| `rug-round` | Teppich, rund | 160 × 160 × 1 |
| `fireplace-stove` | Kaminofen | 55 × 45 × 110 |
| `piano` | Klavier | 150 × 60 × 125 |

### Schlafen (`sleeping`)

| catalogId | Name | B × T × H (cm) |
|---|---|---|
| `double-bed` | Doppelbett | 180 × 205 × 95 |
| `single-bed` | Einzelbett | 90 × 205 × 95 |
| `boxspring-bed` | Boxspringbett | 180 × 210 × 120 |
| `bunk-bed` | Etagenbett | 100 × 208 × 165 |
| `nightstand` | Nachttisch | 45 × 40 × 50 |
| `wardrobe` | Kleiderschrank | 200 × 60 × 220 |
| `wardrobe-sliding` | Schwebetürenschrank | 220 × 65 × 230 |
| `dresser` | Kommode | 120 × 50 × 85 |
| `crib` | Kinderbett | 75 × 145 × 90 |

### Küche (`kitchen`)

| catalogId | Name | B × T × H (cm) |
|---|---|---|
| `kitchen-base` | Unterschrank | 60 × 60 × 90 |
| `kitchen-drawers` | Schubladenschrank | 60 × 60 × 90 |
| `kitchen-sink` | Spüle | 80 × 60 × 112 |
| `stove` | Herd mit Kochfeld | 60 × 60 × 91 |
| `dishwasher` | Geschirrspüler | 60 × 60 × 90 |
| `fridge` | Kühlschrank | 60 × 68 × 200 |
| `tall-cabinet` | Hochschrank | 60 × 60 × 220 |
| `tall-oven` | Hochschrank mit Backofen | 60 × 60 × 220 |
| `wall-cabinet` | Oberschrank | 80 × 35 × 70 (Höhe über Boden 145) |
| `range-hood` | Dunstabzugshaube | 60 × 50 × 90 (Höhe über Boden 150) |
| `kitchen-island` | Kücheninsel | 180 × 90 × 92 |
| `kitchen-corner` | Eckunterschrank | 110 × 110 × 90 |
| `kitchen-row` | Küchenzeile, komplett | 300 × 65 × 220 |
| `bar-stool` | Barhocker | 40 × 40 × 75 |

### Bad (`bath`)

| catalogId | Name | B × T × H (cm) |
|---|---|---|
| `toilet` | WC | 40 × 62 × 80 |
| `toilet-wall` | WC, wandhängend | 38 × 58 × 116 |
| `washbasin` | Waschtisch | 70 × 48 × 103 |
| `washbasin-double` | Doppelwaschtisch | 140 × 50 × 103 |
| `handbasin` | Handwaschbecken | 45 × 32 × 100 |
| `bathtub` | Badewanne | 170 × 75 × 70 |
| `bathtub-corner` | Eckbadewanne | 140 × 140 × 70 |
| `bathtub-freestanding` | Freistehende Badewanne | 175 × 80 × 60 |
| `bath-tap-floor` | Standarmatur | 25 × 25 × 110 |
| `shower` | Dusche | 90 × 90 × 200 |
| `shower-walkin` | Walk-in-Dusche | 140 × 90 × 200 |
| `washing-machine` | Waschmaschine | 60 × 60 × 85 |
| `towel-radiator` | Handtuchheizkörper | 50 × 12 × 120 (Höhe über Boden 20) |
| `mirror-cabinet` | Spiegelschrank | 80 × 15 × 70 (Höhe über Boden 130) |
| `bath-tall-cabinet` | Hochschrank Bad | 40 × 33 × 170 |
| `bath-mat` | Badvorleger | 80 × 50 × 1.5 |

### Büro (`office`)

| catalogId | Name | B × T × H (cm) |
|---|---|---|
| `desk` | Schreibtisch | 140 × 70 × 75 |
| `standing-desk` | Sitz-Steh-Schreibtisch | 160 × 80 × 75 |
| `office-chair` | Bürostuhl | 62 × 62 × 110 |
| `office-shelf` | Regal | 80 × 40 × 180 |
| `file-cabinet` | Rollcontainer | 42 × 58 × 60 |
| `monitor` | Bildschirm | 62 × 22 × 46 (Höhe über Boden 75) |
| `laptop` | Laptop | 34 × 24 × 24 (Höhe über Boden 75) |

### Beleuchtung (`lighting`)

| catalogId | Name | B × T × H (cm) |
|---|---|---|
| `floor-lamp` | Stehlampe | 40 × 40 × 165 |
| `table-lamp` | Tischlampe | 28 × 28 × 48 |
| `ceiling-lamp` | Deckenleuchte | 45 × 45 × 12 (Höhe über Boden 238) |
| `pendant-lamp` | Pendelleuchte | 40 × 40 × 90 (Höhe über Boden 160) |
| `wall-lamp` | Wandleuchte | 20 × 16 × 22 (Höhe über Boden 180) |
| `arc-lamp` | Bogenleuchte | 40 × 180 × 210 |
| `spot-rail` | Strahlerschiene | 120 × 12 × 22 (Höhe über Boden 228) |

### Pflanzen & Deko (`decor`)

| catalogId | Name | B × T × H (cm) |
|---|---|---|
| `plant-large` | Zimmerpflanze, groß | 60 × 60 × 160 |
| `plant-small` | Zimmerpflanze, klein | 32 × 32 × 60 |
| `plant-monstera` | Monstera | 90 × 90 × 140 |
| `cactus` | Kaktus | 30 × 30 × 90 |
| `vase-branches` | Vase mit Zweigen | 40 × 40 × 120 |
| `fruit-bowl` | Obstschale | 30 × 30 × 13 (Höhe über Boden 75) |
| `mirror` | Spiegel | 60 × 4 × 160 (Höhe über Boden 20) |
| `mirror-round` | Spiegel, rund | 70 × 4 × 70 (Höhe über Boden 120) |
| `picture` | Bild | 80 × 3 × 60 (Höhe über Boden 130) |
| `wall-clock` | Wanduhr | 35 × 4 × 35 (Höhe über Boden 180) |
| `curtain` | Vorhang | 150 × 12 × 250 |

### Außen (`outdoor`)

| catalogId | Name | B × T × H (cm) |
|---|---|---|
| `garden-table` | Gartentisch | 150 × 90 × 74 |
| `garden-chair` | Gartenstuhl | 55 × 58 × 88 |
| `garden-bench` | Gartenbank | 150 × 62 × 85 |
| `lounger` | Sonnenliege | 70 × 195 × 75 |
| `parasol` | Sonnenschirm | 250 × 250 × 245 |
| `tree` | Baum | 320 × 320 × 520 |
| `shrub` | Strauch | 120 × 120 × 100 |
| `hedge` | Hecke | 200 × 60 × 150 |
| `grill` | Grill | 60 × 55 × 100 |
| `raised-bed` | Hochbeet | 120 × 80 × 95 |
| `planter` | Pflanzkübel | 60 × 60 × 110 |
| `fire-bowl` | Feuerschale | 80 × 80 × 50 |
| `pool-round` | Aufstellpool, rund | 366 × 366 × 107 |
| `bins` | Mülltonnen | 130 × 75 × 107 |
| `garden-shed` | Gartenhaus | 250 × 210 × 232 |

### Garage & Auto (`garage`)

Die Garage selbst besteht aus Wänden (ein Raum wie jeder andere) mit einer Tür im Design `garage`. Autos zeigen mit der Front nach +y (bei `rotation: 0` nach unten im Plan).

| catalogId | Name | B × T × H (cm) |
|---|---|---|
| `car-small` | Kleinwagen | 170 × 385 × 150 |
| `car-estate` | Kombi | 185 × 480 × 150 |
| `car-suv` | SUV | 192 × 470 × 170 |
| `carport-single` | Carport | 320 × 520 × 240 |
| `carport-double` | Doppelcarport | 600 × 520 × 240 |
| `wallbox` | Wallbox | 26 × 14 × 40 (Höhe über Boden 100) |
| `garage-shelf` | Schwerlastregal | 180 × 50 × 200 |

### Treppen (`stairs`)

| catalogId | Name | B × T × H (cm) |
|---|---|---|
| `stair-straight` | Gerade Treppe | 100 × 375 × 275 |
| `stair-l-left` | L-Treppe, nach links | 275 × 275 × 275 |
| `stair-l-right` | L-Treppe, nach rechts | 275 × 275 × 275 |
| `stair-spiral` | Wendeltreppe | 170 × 170 × 275 |


## 11. Prüfen und Fehler

Beim Öffnen prüft die App die Datei und repariert, was geht:

- fehlende oder doppelte ids werden neu vergeben,
- Wände ohne Länge, Türen/Fenster ohne passende Wand und Gartenflächen mit weniger als drei Punkten werden übersprungen,
- Öffnungen neben der Wand werden auf die Wand gesetzt,
- fehlende Werte bekommen Standardwerte (Wanddicke 24, Wandhöhe 250, Geschosshöhe 275 …).

Was repariert wurde, steht danach als Hinweis unten im Bild. Unbrauchbare Dateien (kein JSON, keine Stockwerke, neuere Formatversion) werden mit einer verständlichen Meldung abgelehnt – der aktuelle Plan bleibt dann unverändert.

## 12. Checkliste für KI-Assistenten

1. Maßstab bestimmen (bekannte Bemaßung im Bild), alle Werte in **cm**, **y zeigt nach unten**.
2. Außenwände als geschlossenen Zug mit exakt gleichen Eckpunkten anlegen, dann Innenwände mit Endpunkten genau auf den Mittellinien.
3. Türen/Fenster: `offset` = Abstand vom `start` der Wand bis zur **Mitte** der Öffnung.
4. Räume benennen (`rooms` mit grobem Polygon im Raum).
5. Möbel nur mit Ids aus dem Katalog; Vorderseite zeigt bei `rotation: 0` nach unten.
6. Mehrere Geschosse: `elevation` stapeln, Treppe im unteren Geschoss, Dach beim obersten.
7. Komplette Datei in **einem** JSON-Codeblock ausgeben.
