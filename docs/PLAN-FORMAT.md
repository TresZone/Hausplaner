# Hausplaner-Dateiformat (für KI-Assistenten und eigene Werkzeuge)

Diese Seite beschreibt das Dateiformat des Hausplaners so, dass **Claude oder ein anderer KI-Assistent** daraus eine Datei erzeugen kann, die sich in der App öffnen lässt – zum Beispiel aus einem Grundriss-Bild (PNG/PDF) oder einer Beschreibung.

> **Kurzanleitung für Menschen:** Sag deinem Claude zum Beispiel:
> *„Lies https://github.com/TresZone/Hausplaner/blob/main/docs/PLAN-FORMAT.md und erstelle aus meinem Grundriss (Bild im Anhang) eine Hausplaner-Datei. Antworte mit der vollständigen JSON-Datei in einem Codeblock.“*
> Die Antwort speicherst du als Datei mit der Endung `.hausplan.json` und öffnest sie im Hausplaner über **Haus-Menü → Öffnen**. Oder einfacher: Antwort kopieren und **Haus-Menü → Aus Zwischenablage laden** wählen.
>
> Noch bequemer geht es aus der App heraus: **Haus-Menü → Mit Claude bearbeiten** kopiert einen fertigen Auftrag samt aktuellem Plan, den du in deinen Claude-Chat einfügst. Die App selbst schickt dabei nichts ins Internet.

Dazugehörige Dateien:

- [`beispiel-plan.hausplan.json`](beispiel-plan.hausplan.json) – kleines, vollständiges Beispiel (ein Geschoss, zwei Räume, Türen, Fenster, Möbel, gespiegeltes Ecksofa, Platzhalter, Dach, Terrasse)
- [`plan-format.schema.json`](plan-format.schema.json) – JSON-Schema zum Prüfen

---

## 1. Grundregeln

| Regel | Bedeutung |
| --- | --- |
| **Einheit** | Alle Maße in **Zentimetern** (cm). |
| **Koordinaten** | Grundriss von oben: **x nach rechts, y nach unten** (wie Pixel in einem Bild). Der Ursprung ist frei wählbar; üblich ist die linke obere Hausecke bei (0, 0). |
| **ids** | Jedes Element hat eine `id` (Text), die **im ganzen Projekt eindeutig** ist, z. B. `"wall_eg_3"`. Türen und Fenster verweisen über `wallId` auf ihre Wand. |
| **Version** | `"version": 19` (aktuelles Format). Ältere Versionen werden beim Öffnen automatisch umgewandelt. |
| **Reines JSON** | Keine Kommentare, keine abschließenden Kommas. |
| **Ausrichtung** | Den Plan **so übernehmen, wie er gezeichnet ist** (oben im Bild = kleines y), auch wenn Norden nicht oben liegt. Drehen geht später in der App mit einem Klick (Haus-Panel → Ausrichtung → Grundriss drehen). |

Grundgerüst:

```json
{
  "format": "hausplaner",
  "version": 19,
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
  - `doorStyle`: `flat` (glatt), `panels` (Kassette), `country` (Landhaus), `glass` (Glaseinsatz), `entrance` (Haustür), `garage` (Garagentor, Sektionaltor, übliche Größe `250 × 212.5`, Doppelgarage `500 × 212.5`), ab Format 8 außerdem `terrace` (Terrassentür: Glastür mit Fensterrahmen, übliche Größe `101 × 215`), `sliding` (Schiebetür, läuft vor der Wand zur Seite; `swingFlipped` wählt die Wandseite, `hingeFlipped` die Richtung) und `lift-slide` (Hebeschiebetür zur Terrasse, übliche Größe `240 × 215`; `hingeFlipped` wählt, welcher Flügel schiebt). Ohne Angabe: Haustür in Außenwänden, sonst glatt.
  - `doorFinish`: `white`, `grey`, `oak`, `walnut`, `anthracite` (nicht bei `terrace` und `lift-slide`: die haben Rahmenfarben).
- Bei Fenstern bestimmt `windowMode`, welche Flügel sich öffnen lassen. Ohne Angabe oder bei `openable` sind alle Flügel beweglich. `fixed` ergibt eine durchgehende Festverglasung. Bei mehr als 110 cm Breite lassen sich mit `left` oder `right` auch ein beweglicher Flügel links oder rechts und ein festes Feld kombinieren. Die Angabe gilt von innen gesehen. Die Stellung beim Begehen wird nicht gespeichert.
- Fenster, Terrassentüren und Hebeschiebetüren, optional (ab Format 8): `frameInside` und `frameOutside` – Rahmenfarbe innen und außen: `white`, `grey` (Silbergrau), `anthracite`, `black`, `oak`. Ohne Angabe: weiß. Innen und außen richten sich nach den Räumen, nicht nach der Wandrichtung.
- **Garagentore (`doorStyle: "garage"`): `swingFlipped` weglassen!** Ein Garagentor fährt beim Öffnen automatisch nach oben unter die Decke **in den Raum hinein** (in die Garage), egal wie die Wand läuft. Hier bedeutet `swingFlipped: true` „läuft aus dem Raum hinaus“, also fast immer falsch. Würde ein Garagentor nach außen fahren, dreht die App es beim Öffnen selbst um und meldet das.
- **Schiebetüren und Hebeschiebetüren** als Tür mit `doorStyle: "sliding"` bzw. `"lift-slide"` eintragen (ab Format 8), nicht mehr als Fenster.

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
- `scale`: Größe relativ zum Katalogmaß (1 = Standard). `{"x": 1.2}` macht ein Möbel 20 % breiter. Für Dinge, die es im Katalog nicht gibt, lieber einen Platzhalter nehmen (siehe unten) als ein anderes Möbel stark zu verzerren.
- `mirrored: true` (ab Format 7) – Möbel links/rechts gespiegelt. Beispiel Ecksofa (`corner-sofa`): bei `rotation: 0` liegt die lange Liegefläche (Récamiere) **rechts**, mit `mirrored: true` **links**. Gilt für alle Möbel.
- Lampen haben optional `brightness` (0 … 3, 1 = normal).
- `openSides` (ab Format 16) – nur bei offenen Regalen und Kleiderschränken (in Abschnitt 10 mit „Seitenwände weglassbar“ markiert): `"left"`, `"right"` oder `"both"` lässt die Seitenwand links, rechts oder beide weg (von vorne gesehen). So gehen die Böden in einer Ecke ohne Doppelwand ins Eckregal (`shelf-corner`) oder den Eck-Kleiderschrank (`wardrobe-open-corner`) über. Beim Eckteil ist „links“ das vordere Ende des linken Schenkels, „rechts“ das Ende des hinteren Schenkels.
- `folded` (ab Format 17) – nur beim Klapptisch (`wall-table`, in Abschnitt 10 mit „auf- und zuklappbar“ markiert): `true` heißt zugeklappt, fehlt es, ist er aufgeklappt. Beim Begehen und in VR lässt er sich zusätzlich zum Ausprobieren auf- und zuklappen, das ändert die Datei nicht. Die frühere Id `wall-table-folded` wird beim Öffnen zu `wall-table` mit `"folded": true`.

### Design und Farben (ab Format 18)

Am platzierten Objekt kann `design` die Materialien und die Form einzelner Details ändern. Ohne dieses Feld bleibt das ursprüngliche Modell erhalten. Maße, Ausrichtung, Klappfunktion und Sitzplätze bleiben gleich. Die Vorlage gilt für das einzelne Möbelstück. Eine Bearbeitung mehrerer Möbel setzt die Werte für jedes davon separat.

Ein Unterschrank im Landhausstil mit gesonderter Arbeitsplatte und eigenen Griffen kann dieses Feld enthalten.

```json
"design": { "style": "country", "top": "marble", "trim": "#615449" }
```

- `style` wählt `nordic`, `country`, `loft`, `atelier` oder `coast`.
- `profile` überschreibt die geschlossenen Fronten mit `plain`, `frame` oder `fluted`.
- `body` (Fronten und Korpus), `top` (Arbeits- oder Tischplatte), `trim` (Griffe, Gestell und Armaturen), `appliance` (Geräte), `textile` (Bezug), `accent` (Textilakzente) und `ceramic` (Keramik) sind einzeln optional. Erlaubt sind je nach Oberfläche die Materialnamen im [Schema](plan-format.schema.json) oder eine eigene Farbe in der Form `#rrggbb`. Unbekannte oder nicht passende Werte werden ignoriert.
### Eigene Designs und Licht (ab Format 19)

- `upper` enthält die Oberfläche der Oberschränke. Die Materialauswahl entspricht `body`. Die kompakte Küchenzeile erlaubt beide Felder.
- `handles` wählt `push` (grifflos), `rail`, `button` oder `bridge`. `splash` wählt `glass`, `marble`, `tile` oder `oak`.
- `legs` wählt `block`, `round`, `taper` oder `brass`. `padding` wählt `box`, `cloud` oder `tuft`.
- Das Projekt enthält optional `designs`, eine Liste benannter Vorlagen. Beispiel für einen Eintrag ist `{"name":"Kücheninsel","entries":[{"catalogId":"kitchen-island","design":{"style":"atelier","handles":"rail"}}]}`. Die Reihenfolge zählt bei mehreren Objekten derselben Art. Ohne Design wird das Original gespeichert.
- `indirect` am Objekt enthält je nach Modell `task` (Unterbau), `base` (Sockel, bei Betten zusätzlich zurückgesetztes Gestell), `step` (Treppe), `back` (TV, Spiegel) oder `strip` (Farbe einer einzelnen LED-Leiste). Der Wert ist jeweils ein Objekt wie `{"color":"#ffbc78","power":0.8}`. Die Lichtstärke geht von 0 bis 2. Die bestehende Lampeneinstellung schaltet die Lichtbänder mit.
- Am Raum erzeugt `"cove":{"color":"#ffbc78","power":1,"drop":13,"gap":16}` eine abgehängte Decke mit Lichtvoute. Abhängung 8–35 cm, Wandabstand 8–45 cm. Bei schmalen Räumen verkleinert die Darstellung den Abstand bei Bedarf.
- Eine separate Kopie für die Hauptversion lässt sich unter **Exportieren** im Format 17 ohne Vorlagen, Designanpassungen und indirekte Beleuchtung speichern. Beim Öffnen in der Hauptversion können Katalogeinträge fehlen, die nur die Beta kennt.

### Platzhalter (ab Format 7)

**Zuerst im Katalog (Abschnitt 10) suchen**, auch in anderen Kategorien und in der Spalte „Auch gesucht als“. Vieles, was man dort nicht vermutet, gibt es: Wärmepumpe (`heat-pump`, `heat-pump-indoor`), Lüftungsanlage (`ventilation-unit`), Batteriespeicher (`home-battery`), Zählerschrank (`meter-cabinet`), Dachbodentreppe (`attic-ladder`), Fahrrad (`bicycle`).

Nur für das, was es wirklich nicht gibt – Einbauschrank, Sauna, Kachelofen, Aufzug, Pfeiler –, **nicht** ein ähnliches Möbel verbiegen, sondern einen Platzhalter nehmen:

```json
{ "id": "object_sauna", "catalogId": "placeholder", "label": "Sauna", "color": "#c9a77c", "position": { "x": 360, "y": 2480 }, "rotation": 0, "scale": { "x": 2, "y": 1.8, "z": 2.1 } }
```

- `catalogId`: `placeholder` (eckiger Block) oder `placeholder-round` (rund).
- Grundmaß ist 100 × 100 × 100 cm, also ist `scale` direkt die Größe in Metern: `{"x": 0.7, "y": 0.65, "z": 1.9}` = 70 × 65 × 190 cm.
- `label` (optional, höchstens 60 Zeichen): Beschriftung im Plan. `color` (optional): Farbe `"#rrggbb"`.

### Treppen

**Treppen** sind Objekte der Kategorie „Treppen“. Sie stehen im **unteren** Geschoss und führen von der Vorderseite (unterste Stufe, +y bei `rotation: 0`) nach hinten (−y) hinauf; im Geschoss darüber entsteht automatisch das Treppenloch. `scale.z` weglassen – dann passt die App die Treppe an die Geschosshöhe an.
Treppen haben optional `railing`: `"bars"` (Holz-Handlauf mit Stäben), `"rods"` (Edelstahl-Reling) oder `"glass"` (Glas). Fehlt der Wert (oder `"none"`), hat die Treppe kein Geländer. An freien Seiten erscheint das Geländer, an Wänden ein Handlauf; oben um das Treppenloch das Geländer im selben Stil.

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

## 7. Dach (`roof`, beim obersten Geschoss)

```json
"roof": { "kind": "gable", "pitch": 35, "overhang": 50, "ridge": "x" }
```

`kind`: `gable` (Satteldach), `shed` (Pultdach), `flat` (Flachdach). `pitch`: Neigung in Grad (0–60). `overhang`: Dachüberstand in cm. `ridge`: First entlang `x` (links–rechts) oder `y` (oben–unten). Optional `flipped` (Pultdach: hohe Seite gegenüber), `materialId` und `angle` (ab Format 7: Drehung des Dachs in Grad im Uhrzeigersinn; setzt die App selbst, wenn der Grundriss schräg gedreht wird – beim Schreiben von Hand weglassen). Ab Format 10 optional `solar` für Solarmodule: `faces` (`a` = erste bzw. einzige Dachfläche, `b` = zweite Fläche des Satteldachs; bei First entlang `x` ist `a` die im Plan obere Fläche, bei First entlang `y` die linke; beim Pultdach liegt die hohe Seite oben bzw. links, mit `flipped` gegenüber), `module` (`length`, `width` in cm, `watts`; Standard 172 × 113 cm, 430 Wp), `portrait` (hochkant, Standard `true`) und `margin` (Randabstand in cm, Standard 30). Ab Format 14 beim Flachdach optional `mount`: `flat` (liegend, Standard), `south` (nach Süden aufgeständert, 15°, Reihen mit Abstand) oder `eastWest` (paarweise nach Osten und Westen, 10°). Die App belegt die Flächen selbst mit so vielen Modulen, wie passen; ein eigenes Modul ist einfach eine eigene Größe und Leistung in `module`.

So baut die App das Dach:
- Das Hauptdach (`roof`) gehört **nur ins oberste Geschoss**.
- **Flachdach** (`flat`): folgt dem echten Umriss der Außenwände (auch L-Form, vorspringende Garage), mit Attika am Rand.
- **Sattel- und Pultdach** liegen über dem Rechteck um alle Außenwände des obersten Geschosses.
- **Teile eines unteren Geschosses ohne Geschoss darüber** (z. B. Garage oder Einliegerwohnung neben einem zweigeschossigen Haupthaus) bekommen **automatisch ein Flachdach**. Dafür nichts eintragen. Wer dort eine bestimmte Eindeckung möchte, gibt dem unteren Geschoss `"roof": {"kind": "flat", "materialId": "roof-green"}` (wird nur für diese Flächen benutzt).
- **Eigenes Dach für so einen Teil** (ab Format 15): beim unteren Geschoss `annexRoofs`, eine Liste von Dächern wie oben, jedes zusätzlich mit `at` = ein Punkt **innerhalb** des Teils (z. B. Mitte eines Raums der Einliegerwohnung). Ein Teil sind alle Räume außerhalb des Geschosses darüber, die nur durch Wände getrennt sind. Das Dach liegt über dem Rechteck um diese Räume und ihre Außenwände; zur Hauswand hin hat es keinen Überstand und keine Attika. Solarmodule gehen hier genauso, beim Flachdach auch aufgeständert.

```json
"annexRoofs": [{ "at": { "x": 1350, "y": 400 }, "kind": "shed", "pitch": 10, "overhang": 30, "ridge": "y", "flipped": false }]
```

Beim Pultdach an der Hauswand gehört die hohe Seite ans Haus: First parallel zur Hauswand; `flipped`, wenn das Haus rechts bzw. unten vom Anbau steht.

## 8. Garten (`site.areas`)

```json
{ "id": "site_terrasse", "kind": "terrace", "polygon": [ {"x": 620, "y": 818}, {"x": 980, "y": 818}, {"x": 980, "y": 1100}, {"x": 620, "y": 1100} ] }
```

`kind`: `lawn` (Rasen), `terrace` (Terrasse), `paving` (Weg/Pflaster), `gravel` (Kies), `bed` (Beet), `water` (Teich), ab Format 9 außerdem die Umgebung: `road` (Straße, Asphalt), `sidewalk` (Gehweg, 12 cm hoch mit Bordstein) und `neighbour` (Nachbarhaus als schlichter Klotz, Höhe in `height` in cm, ohne Angabe 650). Optional `label` (kurze Beschreibung) und `cadastre: true` für Flächen, die die App aus dem Kataster geladen hat (sie werden beim erneuten Laden der Umgebung ersetzt). Ab Format 11 haben Nachbarhäuser aus dem Kataster optional `storeys` (Geschosse laut Kataster) und `heightFrom` (`storeys`: Höhe aus den Geschossen geschätzt, `guess`: das Kataster nennt keine Geschosse, die Höhe ist nur angenommen); beim Schreiben von Hand beides weglassen. Bäume, Hecken und Gartenmöbel sind Objekte (Kategorie „Garten & Außen“) im Erdgeschoss. Hecken (`hedge`, `hedge-low`), offene Regale (`shelf-open`), Sichtschutz (`privacy-screen`) und die Kücheninsel ohne Überstand (`kitchen-island-flush`) wachsen beim Strecken mit (mehr Büsche, Böden, Schubladen) statt sich zu verziehen: eine 6 m lange Hecke ist einfach `hedge` mit `scale.x` = 3.

**Grundstück (ab Format 6, optional):** `mode` ist `"offline"` (Standard) oder `"online"`. Ein geladenes Grundstück steht in
`site.parcels` (Flurstücke mit `polygon` in cm, `main: true` für das eigene Grundstück, dazu `label`, `district` = Gemarkung,
`flur`, `number`, `officialArea` in m²) und `site.geo` (UTM-Koordinaten EPSG:25832 des Planpunkts (0, 0) und `rotation` gegen Norden).
Beides erzeugt der Hausplaner selbst beim Laden des Grundstücks – beim Schreiben von Hand einfach weglassen.

**Gelände mit Hang (ab Format 12, optional):** `site.terrain.points` ist eine Liste von Höhenpunkten
`{ "id": "h1", "position": {"x": 0, "y": -800}, "height": -60 }`: `height` ist die Höhe des Geländes in cm über ±0
(= Fußboden Erdgeschoss), negativ heißt tiefer. Zwischen den Punkten verläuft das Gelände gerade (Dreiecksnetz), außerhalb
bleibt es auf der Höhe des nächsten Randes. Ein einzelner Punkt hebt oder senkt das ganze Gelände. Ohne `terrain` ist das
Gelände eben. Ab Format 13 kann `site.terrain` außerdem `grid` (ein eingelesenes amtliches Höhenmodell als Raster) und
`datum` (Höhe von ±0 über NHN in cm) enthalten; beides schreibt die App beim Import einer GeoTIFF-Datei, beim Schreiben von
Hand weglassen. Ist `grid` vorhanden, gilt es statt der Höhenpunkte.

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

<!-- Generated from the catalog (src/io/catalogDocs.ts). Do not edit by hand: run `UPDATE_DOCS=1 npm test`. -->

### Wohnen (`living`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise |
|---|---|---|---|
| `sofa-3` | Sofa, 3-Sitzer | 220 × 92 × 85 |  |
| `sofa-2` | Sofa, 2-Sitzer | 165 × 90 × 85 |  |
| `corner-sofa` | Ecksofa | 260 × 180 × 85 |  |
| `armchair` | Ledersessel | 85 × 85 × 90 |  |
| `armchair-fabric` | Sessel | 80 × 82 × 95 |  |
| `pouf` | Pouf | 50 × 50 × 42 |  |
| `coffee-table` | Couchtisch | 110 × 60 × 42 |  |
| `coffee-table-round` | Couchtisch, rund | 80 × 80 × 40 |  |
| `tv-board` | TV-Board mit Fernseher | 180 × 45 × 125 |  |
| `tv-wall` | Fernseher an der Wand | 145 × 5 × 84 (Höhe über Boden 100) |  |
| `bookshelf` | Bücherregal | 100 × 35 × 200 |  |
| `sideboard` | Sideboard | 180 × 45 × 80 |  |
| `dining-table` | Esstisch | 160 × 90 × 75 |  |
| `round-table` | Esstisch, rund | 110 × 110 × 75 |  |
| `chair` | Stuhl | 45 × 50 × 90 |  |
| `bench` | Sitzbank | 140 × 40 × 46 |  |
| `rug` | Teppich | 200 × 140 × 1 |  |
| `rug-round` | Teppich, rund | 160 × 160 × 1 |  |
| `fireplace-stove` | Kaminofen | 55 × 45 × 110 |  |
| `piano` | Klavier | 150 × 60 × 125 |  |
| `shelf-open` | Regal ohne Bücher | 80 × 35 × 180 | leer, offenes Regal, Schrank; Seitenwände weglassbar (`openSides`) |
| `shelf-open-oak` | Regal ohne Bücher, Eiche | 120 × 35 × 180 | leer, offenes Regal, Schrank, Holz; Seitenwände weglassbar (`openSides`) |
| `shelf-corner` | Eckregal | 100 × 100 × 180 | Ecke, Regal, L-Form, Eckschrank, leer; Seitenwände weglassbar (`openSides`) |
| `shelf-corner-oak` | Eckregal, Eiche | 100 × 100 × 180 | Ecke, Regal, L-Form, Eckschrank, leer, Holz; Seitenwände weglassbar (`openSides`) |
| `sofa-lounge` | Loungesofa, Bouclé | 300 × 110 × 88 |  |
| `bench-hall` | Garderobenbank mit Ablage | 116 × 42 × 46 |  |
| `table-pair` | Satztische, Marmor und Nussbaum | 119 × 75 × 43 |  |
| `console-slats` | Lamellen-Sideboard | 160 × 44 × 74 |  |
| `chair-wrap` | Loungesessel mit Rundrücken | 82 × 82 × 80 | Clubsessel, Lesesessel, Bouclé |
| `table-oval` | Esstisch oval mit Rillenfüßen | 200 × 100 × 76 | Säulentisch, Nussbaum, Lamellen |

### Schlafen (`sleeping`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise |
|---|---|---|---|
| `double-bed` | Doppelbett | 180 × 205 × 95 |  |
| `single-bed` | Einzelbett | 90 × 205 × 95 |  |
| `boxspring-bed` | Boxspringbett | 180 × 210 × 120 |  |
| `bunk-bed` | Etagenbett | 100 × 208 × 165 |  |
| `nightstand` | Nachttisch | 45 × 40 × 50 |  |
| `wardrobe` | Kleiderschrank | 200 × 60 × 220 |  |
| `wardrobe-sliding` | Schwebetürenschrank | 220 × 65 × 230 |  |
| `wardrobe-open` | Kleiderschrank, offen | 160 × 55 × 210 | Kleiderstange, offen, Ankleide, Garderobe, begehbar, Regal; Seitenwände weglassbar (`openSides`) |
| `wardrobe-open-white` | Kleiderschrank, offen, weiß | 160 × 55 × 210 | Kleiderstange, offen, Ankleide, Garderobe, begehbar, Regal; Seitenwände weglassbar (`openSides`) |
| `wardrobe-open-corner` | Kleiderschrank, offen, Ecke | 170 × 170 × 210 | Kleiderstange, offen, Ankleide, Ecke, Eckschrank, L-Form, begehbar; Seitenwände weglassbar (`openSides`) |
| `dresser` | Kommode | 120 × 50 × 85 |  |
| `crib` | Kinderbett | 75 × 145 × 90 |  |
| `wall-desk` | Schminktisch mit Rundspiegel | 110 × 48 × 150 |  |
| `bench-bed` | Bettbank mit Lederrollen | 140 × 46 × 60 | Polsterbank, Sitzbank |

### Küche (`kitchen`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise |
|---|---|---|---|
| `kitchen-base` | Unterschrank | 60 × 60 × 90 |  |
| `kitchen-drawers` | Schubladenschrank | 60 × 60 × 90 |  |
| `kitchen-sink` | Spüle | 80 × 60 × 112 |  |
| `stove` | Herd mit Kochfeld | 60 × 60 × 91 |  |
| `dishwasher` | Geschirrspüler | 60 × 60 × 90 |  |
| `fridge` | Kühlschrank | 60 × 68 × 200 |  |
| `tall-cabinet` | Hochschrank | 60 × 60 × 220 |  |
| `tall-oven` | Hochschrank mit Backofen | 60 × 60 × 220 |  |
| `wall-cabinet` | Oberschrank | 80 × 35 × 70 (Höhe über Boden 145) |  |
| `range-hood` | Dunstabzugshaube | 60 × 50 × 90 (Höhe über Boden 150) |  |
| `kitchen-island` | Kücheninsel | 180 × 90 × 92 |  |
| `kitchen-corner` | Eckunterschrank, groß | 110 × 110 × 90 | Eckschrank, Ecke, L-Form, Falttür, Karussell |
| `kitchen-row` | Küchenzeile, komplett | 300 × 65 × 220 |  |
| `bar-stool` | Barhocker | 40 × 40 × 75 |  |
| `fridge-side-by-side` | Side-by-Side-Kühlschrank | 91 × 72 × 178 | Kühlschrank, Side by Side, amerikanisch, zwei Türen, Eiswürfel, Kühl-Gefrier-Kombination |
| `cooktop-induction` | Induktionskochfeld mit Schubladen | 80 × 60 × 91 |  |
| `cooktop-downdraft` | Kochfeld mit Muldenlüfter | 80 × 60 × 91 |  |
| `tall-fridge-cabinet` | Hochschrank mit Einbaukühlschrank | 60 × 60 × 220 |  |
| `tall-cabinet-double` | Hochschrank, doppelt | 120 × 60 × 220 |  |
| `wall-cabinet-glass` | Oberschrank mit Glastür | 60 × 35 × 70 (Höhe über Boden 145) |  |
| `wall-shelf-kitchen` | Wandboard mit Gläsern | 80 × 25 × 28 (Höhe über Boden 144) |  |
| `kitchen-island-flush` | Kücheninsel ohne Überstand | 180 × 90 × 92 |  |
| `wall-table` | Klapptisch | 80 × 60 × 75 | Wandklapptisch, Tisch, klappbar, Esstisch, Wandtisch, zuklappen, aufklappen; auf- und zuklappbar (`folded`) |
| `fridge-french-door` | Kühlschrank mit Doppeltür (French Door) | 91 × 74 × 178 | Kühlschrank, Side by Side, amerikanisch, Doppeltür, Kühl-Gefrier-Kombination |
| `kitchen-corner-carousel` | Eckunterschrank mit Karussell | 90 × 90 × 90 | Eckschrank, Ecke, L-Form, Falttür, Drehboden, Unterschrank |
| `wall-cabinet-corner` | Eck-Oberschrank | 65 × 65 × 70 (Höhe über Boden 145) | Eckschrank, Ecke, Hängeschrank, Hängeschrank Ecke, L-Form, Falttür, Oberschrank |
| `kitchen-wine` | Weinkühlschrank, Unterbau | 60 × 60 × 86 |  |
| `coffee-machine` | Siebträgermaschine | 32 × 38 × 38 (Höhe über Boden 90) |  |

### Bad (`bath`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise |
|---|---|---|---|
| `toilet` | WC | 40 × 62 × 80 |  |
| `toilet-wall` | WC, wandhängend | 38 × 58 × 116 |  |
| `washbasin` | Waschtisch mit Unterschrank, hängend | 70 × 48 × 103 | Waschbecken, Unterschrank, Waschtisch |
| `washbasin-double` | Doppelwaschtisch | 140 × 50 × 103 |  |
| `washbasin-vanity` | Waschtisch mit Unterschrank, stehend | 80 × 48 × 112 | Waschbecken, Unterschrank, Aufsatzbecken, Waschtisch |
| `handbasin` | Handwaschbecken | 45 × 32 × 100 |  |
| `bathtub` | Badewanne | 170 × 75 × 70 |  |
| `bathtub-corner` | Eckbadewanne | 140 × 140 × 70 |  |
| `bathtub-freestanding` | Freistehende Badewanne | 175 × 80 × 60 |  |
| `bath-tap-floor` | Standarmatur | 25 × 25 × 110 |  |
| `shower` | Dusche | 90 × 90 × 200 |  |
| `shower-walkin` | Walk-in-Dusche | 140 × 90 × 200 |  |
| `washing-machine` | Waschmaschine | 60 × 60 × 85 |  |
| `towel-radiator` | Handtuchheizkörper | 50 × 12 × 120 (Höhe über Boden 20) |  |
| `mirror-cabinet` | Spiegelschrank | 80 × 15 × 70 (Höhe über Boden 130) |  |
| `bath-tall-cabinet` | Hochschrank Bad | 40 × 33 × 170 |  |
| `bath-mat` | Badvorleger | 80 × 50 × 1.5 |  |
| `bath-ladder` | Handtuchleiter | 50 × 14 × 166 |  |

### Büro (`office`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise |
|---|---|---|---|
| `desk` | Schreibtisch | 140 × 70 × 75 |  |
| `standing-desk` | Sitz-Steh-Schreibtisch | 160 × 80 × 75 |  |
| `office-chair` | Bürostuhl | 62 × 62 × 110 |  |
| `office-shelf` | Regal | 80 × 40 × 180 |  |
| `file-cabinet` | Rollcontainer | 42 × 58 × 60 |  |
| `monitor` | Bildschirm | 62 × 22 × 46 (Höhe über Boden 75) |  |
| `laptop` | Laptop | 34 × 24 × 24 (Höhe über Boden 75) |  |

### Beleuchtung (`lighting`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise |
|---|---|---|---|
| `floor-lamp` | Stehlampe | 40 × 40 × 165 |  |
| `table-lamp` | Tischlampe | 28 × 28 × 48 |  |
| `ceiling-lamp` | Deckenleuchte | 45 × 45 × 12 (Höhe über Boden 238) |  |
| `pendant-lamp` | Pendelleuchte | 40 × 40 × 90 (Höhe über Boden 160) |  |
| `wall-lamp` | Wandleuchte | 20 × 16 × 22 (Höhe über Boden 180) |  |
| `arc-lamp` | Bogenleuchte | 40 × 180 × 210 |  |
| `led-cove` | LED-Lichtvoute | 120 × 10 × 6 (Höhe über Boden 218) | indirekt, Wandleiste, Deckenlicht, Lichtband |
| `led-task` | LED-Unterbauleuchte | 60 × 4 × 2 (Höhe über Boden 143) | Arbeitslicht, Lichtleiste, Küche, Lichtband |
| `spot-rail` | Strahlerschiene | 120 × 12 × 22 (Höhe über Boden 228) |  |
| `globe-brass` | Pendelkugel, Opalglas | 32 × 32 × 76 (Höhe über Boden 174) |  |

### Pflanzen & Deko (`decor`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise |
|---|---|---|---|
| `plant-large` | Zimmerpflanze, groß | 60 × 60 × 160 |  |
| `plant-small` | Zimmerpflanze, klein | 32 × 32 × 60 |  |
| `plant-monstera` | Monstera | 90 × 90 × 140 |  |
| `cactus` | Kaktus | 30 × 30 × 90 |  |
| `vanity-set` | Seifenspender und Tiegel auf Steintablett | 14 × 26 × 21 (Höhe über Boden 84) |  |
| `eucalyptus-vase` | Eukalyptus in Keramikvase | 44 × 44 × 56 (Höhe über Boden 75) |  |
| `coffee-tray` | Holztablett mit Kerze und Tasse | 41 × 24 × 16 (Höhe über Boden 42) |  |
| `vase-branches` | Vase mit Zweigen | 40 × 40 × 120 |  |
| `fruit-bowl` | Obstschale | 30 × 30 × 13 (Höhe über Boden 75) |  |
| `mirror` | Spiegel | 60 × 4 × 160 (Höhe über Boden 20) |  |
| `mirror-round` | Spiegel, rund | 70 × 4 × 70 (Höhe über Boden 120) |  |
| `picture` | Bild | 80 × 3 × 60 (Höhe über Boden 130) |  |
| `wall-clock` | Wanduhr | 35 × 4 × 35 (Höhe über Boden 180) |  |
| `curtain` | Vorhang | 150 × 12 × 250 |  |
| `acoustic-oak` | Akustikpaneel, Eiche auf Filz | 60 × 2.4 × 240 |  |

### Technik & Haushalt (`utility`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise |
|---|---|---|---|
| `inverter` | Wechselrichter (PV) | 52 × 20 × 68 (Höhe über Boden 114) | Photovoltaik, Solar, PV |
| `home-battery` | Batteriespeicher | 62 × 26 × 125 | Stromspeicher, PV-Speicher, Akku, Solar |
| `meter-cabinet` | Zählerschrank / Verteilerkasten | 80 × 22 × 110 (Höhe über Boden 50) | Sicherungskasten, Stromkasten, Hausanschluss |
| `distribution-box` | Unterverteilung (klein) | 40 × 12 × 50 (Höhe über Boden 140) | Sicherungskasten, Sicherungen |
| `heat-pump` | Wärmepumpe, Außengerät | 110 × 45 × 95 | Heizung, Luftwärmepumpe, Außeneinheit, WP |
| `heat-pump-indoor` | Wärmepumpe, Innengerät mit Speicher | 60 × 70 × 200 | Heizung, Hydraulikmodul, Innenteil, Inneneinheit, WP, Hydraulikturm |
| `heat-pump-indoor-wall` | Wärmepumpe, Innengerät (Wand) | 45 × 35 × 80 (Höhe über Boden 110) | Heizung, Hydraulikmodul, Inneneinheit, WP |
| `hot-water-tank` | Warmwasserspeicher | 65 × 68 × 185 | Boiler, Pufferspeicher, Speicher, Warmwasser, Heizung |
| `ventilation-unit` | Lüftungsanlage, Zentralgerät | 60 × 55 × 160 (Höhe über Boden 90) | Lüftung, KWL, Wohnraumlüftung, Wärmerückgewinnung, Lüftungsgerät |
| `ventilation-valve` | Lüftungsventil (Decke) | 20 × 20 × 5 (Höhe über Boden 245) | Lüftung, KWL, Tellerventil, Zuluft, Abluft |
| `ventilation-wall` | Lüfter, dezentral (Wand) | 30 × 8 × 30 (Höhe über Boden 200) | Lüftung, Wohnraumlüftung, Pendellüfter, Lüftungsgerät |
| `robot-vacuum` | Saugroboter mit Station | 38 × 50 × 42 |  |
| `drying-rack` | Wäscheständer | 180 × 58 × 100 |  |
| `dryer` | Wäschetrockner | 60 × 62 × 85 |  |
| `attic-ladder` | Dachbodentreppe (ausgeklappt) | 70 × 150 × 250 | Bodentreppe, Speichertreppe, Klapptreppe, Treppe, Dachboden, Leiter, Bodenluke |
| `rack-19` | 19-Zoll-Netzwerkschrank, 12 HE | 60 × 60 × 64 (Höhe über Boden 120) |  |

### Garten & Außen (`outdoor`)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise |
|---|---|---|---|
| `garden-table` | Gartentisch | 150 × 90 × 74 |  |
| `garden-chair` | Gartenstuhl | 55 × 58 × 88 |  |
| `garden-bench` | Gartenbank | 150 × 62 × 85 |  |
| `lounger` | Sonnenliege | 70 × 195 × 75 |  |
| `parasol` | Sonnenschirm | 250 × 250 × 245 |  |
| `tree` | Baum | 320 × 320 × 520 |  |
| `shrub` | Strauch | 120 × 120 × 100 |  |
| `hedge` | Hecke | 200 × 60 × 150 |  |
| `hedge-low` | Hecke, niedrig (Buchs) | 150 × 40 × 60 |  |
| `grill` | Grill | 60 × 55 × 100 |  |
| `raised-bed` | Hochbeet | 120 × 80 × 95 |  |
| `planter` | Pflanzkübel | 60 × 60 × 110 |  |
| `fire-bowl` | Feuerschale | 80 × 80 × 50 |  |
| `pool-round` | Aufstellpool, rund | 366 × 366 × 107 |  |
| `bins` | Mülltonnen | 130 × 75 × 107 |  |
| `garden-shed` | Gartenhaus | 250 × 210 × 232 |  |
| `privacy-screen` | Sichtschutz, Holz | 180 × 9 × 180 |  |
| `lawn-mower` | Rasenmäher | 55 × 150 × 100 |  |
| `robot-mower` | Mähroboter mit Ladestation | 62 × 100 × 32 |  |
| `wheelbarrow` | Schubkarre | 65 × 145 × 70 |  |
| `garden-tools` | Gartengeräte am Wandhalter | 110 × 22 × 175 |  |
| `tool-shed` | Geräteschuppen, Metall | 210 × 130 × 200 |  |
| `garden-house-modern` | Gartenhaus, modern (Flachdach) | 400 × 300 × 250 |  |
| `pergola-slat` | Lamellenpergola | 400 × 320 × 260 |  |
| `garden-lounge` | Gartenlounge, Teak | 224 × 86 × 80 |  |

### Garage & Auto (`garage`)

Die Garage selbst besteht aus Wänden (ein Raum wie jeder andere) mit einer Tür im Design `garage`. Autos und Fahrräder zeigen mit der Front nach +y (bei `rotation: 0` nach unten im Plan).

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise |
|---|---|---|---|
| `car-small` | Kleinwagen | 170 × 385 × 150 |  |
| `car-estate` | Kombi | 185 × 480 × 150 |  |
| `car-suv` | SUV | 192 × 470 × 170 |  |
| `carport-single` | Carport | 320 × 520 × 240 |  |
| `carport-double` | Doppelcarport | 600 × 520 × 240 |  |
| `wallbox` | Wallbox | 26 × 14 × 40 (Höhe über Boden 100) |  |
| `garage-shelf` | Schwerlastregal | 180 × 50 × 200 |  |
| `bicycle` | Fahrrad | 60 × 180 × 100 | Rad, Bike, Fahrräder |
| `e-bike` | E-Bike | 60 × 180 × 100 | Fahrrad, Pedelec, Rad, Elektrofahrrad |

### Treppen (`stairs`)

Eine ausklappbare **Dachbodentreppe** ist keine Treppe ins nächste Geschoss, sondern ein Gegenstand: `attic-ladder` (Kategorie Technik & Haushalt).

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise |
|---|---|---|---|
| `stair-straight` | Gerade Treppe | 100 × 375 × 275 |  |
| `stair-l-left` | L-Treppe, nach links | 275 × 275 × 275 |  |
| `stair-l-right` | L-Treppe, nach rechts | 275 × 275 × 275 |  |
| `stair-spiral` | Wendeltreppe | 170 × 170 × 275 |  |
| `stair-custom` | Treppe nach Maß (mit Podest) (ab Format 7) | aus `stair` berechnet, siehe Abschnitt 6 |  |

### Platzhalter (`placeholder`, ab Format 7)

| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise |
|---|---|---|---|
| `placeholder` | Platzhalter, eckig | 100 × 100 × 100 (Größe über `scale`, dazu `label` und `color`) |  |
| `placeholder-round` | Platzhalter, rund | 100 × 100 × 100 (Größe über `scale`, dazu `label` und `color`) |  |

## 11. Prüfen und Fehler

Beim Öffnen prüft die App die Datei und repariert, was geht:

- fehlende oder doppelte ids werden neu vergeben,
- Wände ohne Länge, Türen/Fenster ohne passende Wand und Gartenflächen mit weniger als drei Punkten werden übersprungen,
- Öffnungen neben der Wand werden auf die Wand gesetzt,
- fehlende Werte bekommen Standardwerte (Wanddicke 24, Wandhöhe 250, Geschosshöhe 275 …),
- Treppenmaße außerhalb der erlaubten Bereiche werden auf den nächsten gültigen Wert gesetzt,
- eine über `scale` gestreckte Treppe nach Maß (`stair-custom`) bekommt dieselbe Grundfläche über ihre Maße (`width`, `gap`, `tread`, `landingDepth`), `scale.x` und `scale.y` werden 1.

Ein Garagentor, das nach außen statt in die Garage fahren würde (`swingFlipped` an einer Wand mit nur einer Raumseite), wird umgedreht. Doppelt eingetragene Wände (gleiche Endpunkte, auch in umgekehrter Richtung, bis 1 cm Abweichung) werden zu einer zusammengefasst; Türen und Fenster der doppelten Wand wandern mit, an dieselbe Stelle und mit derselben Öffnungsrichtung. Decken gibt es in der Datei nicht: sie entstehen aus den erkannten Räumen und können daher nicht doppelt sein.

Was repariert wurde, steht danach als Hinweis unten im Bild. Unbrauchbare Dateien (kein JSON, keine Stockwerke, neuere Formatversion) werden mit einer verständlichen Meldung abgelehnt – der aktuelle Plan bleibt dann unverändert.

## 12. Checkliste für KI-Assistenten

1. Maßstab bestimmen (bekannte Bemaßung im Bild), alle Werte in **cm**, **y zeigt nach unten**. Plan so übernehmen, wie er gezeichnet ist (nicht selbst drehen).
2. Außenwände als geschlossenen Zug mit exakt gleichen Eckpunkten anlegen, dann Innenwände mit Endpunkten genau auf den Mittellinien. **Keine Wand doppelt.**
3. Geschosshöhe = Fußboden bis Fußboden (z. B. 280), Wandhöhe = lichte Raumhöhe (z. B. 255).
4. Türen/Fenster: `offset` = Abstand vom `start` der Wand bis zur **Mitte** der Öffnung. Öffnungsrichtung mit `swingFlipped` nach der Regel in Abschnitt 4 bestimmen. **Garagentor: `swingFlipped` weglassen.** Schiebetüren als bodentiefes Fenster.
5. Räume benennen (`rooms` mit grobem Polygon im Raum).
6. Möbel nur mit Ids aus dem Katalog; Vorderseite zeigt bei `rotation: 0` nach unten. Seitenverkehrte Möbel (z. B. Ecksofa) mit `mirrored: true`. **Vor jedem Platzhalter den ganzen Katalog durchsuchen** (Namen und „Auch gesucht als“, alle Kategorien; z. B. Dachbodentreppe = `attic-ladder` unter Technik & Haushalt). Nur was es wirklich nicht gibt als **Platzhalter** (`placeholder` mit `label`), nicht als verzerrtes Möbel.
7. Treppen aus echten Plänen als **`stair-custom`** mit den Maßen aus dem Plan (Laufbreite, Steigungen, Auftritt, Podest), **ohne `scale`**. Grundfläche mit den Formeln aus Abschnitt 6 nachrechnen und mit dem Treppenhaus im Plan vergleichen. Treppe im unteren Geschoss, unterste Stufe vorne (+y bei `rotation: 0`). Das Loch im oberen Geschoss und sein Geländer entstehen von selbst, keine eigenen Geländer-Möbel dafür setzen.
8. Mehrere Geschosse: `elevation` stapeln, Dach nur beim obersten. Eingeschossige Anbauten bekommen ihr Flachdach automatisch.
9. Komplette Datei in **einem** JSON-Codeblock ausgeben.
10. **Eine vorhandene Datei überarbeiten?** Nicht nur die neuen Teile ergänzen, sondern die ganze Datei noch einmal gegen diese Checkliste prüfen. Alte Fehler (z. B. `swingFlipped` am Garagentor, doppelte Wände, gestreckte Möbel) bleiben sonst einfach stehen.
