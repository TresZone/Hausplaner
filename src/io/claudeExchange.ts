import { CATALOG, CATEGORIES } from '../catalog/catalog';
import { channels } from '../catalog/accents';
import { collections, detailOptions, zoneKeys, zones } from '../catalog/design';
import { DOOR_FINISHES, DOOR_STYLES, FRAME_COLORS } from '../catalog/doors';
import { STAIR_CONSTRUCTIONS } from '../catalog/stairs';
import { SURFACE_MATERIALS } from '../catalog/materials';
import type { Command } from '../model/commands';
import { MODEL_VERSION, type Project, STAIR_RAILING_STYLES } from '../model/types';
import { type ParsedProject, ProjectFormatError, readProjectData, serializeProject } from './projectJson';

/**
 * Editing a plan with Claude (or another AI chat) without any server: the app copies a prompt with the
 * format rules and the current plan to the clipboard, the user pastes it into their own chat, and pastes
 * the answer back. Nothing is sent anywhere by the app itself.
 */

/**
 * Full format description in the public repository (for chats that can read web pages). The beta may know a
 * newer format than main, so its chats must read the description on the beta branch.
 */
export function planFormatUrl(beta = import.meta.env.MODE === 'beta'): string {
  const branch = beta ? 'codex/realistische-hausbesichtigung' : 'main';
  return `https://github.com/TresZone/Hausplaner/blob/${branch}/docs/PLAN-FORMAT.md`;
}
export const PLAN_FORMAT_URL = planFormatUrl();

/** Short version of docs/PLAN-FORMAT.md, enough for a chat to write a valid file. */
export function formatSummary(): string {
  const catalog = CATEGORIES.map((category) => {
    const items = CATALOG.filter((item) => item.category === category.id)
      .map((item) => `${item.id} (${item.name}${item.keywords?.length ? ` – auch: ${item.keywords.join('/')}` : ''}, ${item.width}×${item.depth}×${item.height})`)
      .join('; ');
    return `- ${category.name}: ${items}`;
  }).join('\n');
  const materials = SURFACE_MATERIALS.map((material) => `${material.id} (${material.name})`).join('; ');
  return [
    `Hausplaner-Dateiformat (JSON, Version ${MODEL_VERSION}). Ausführlich: ${PLAN_FORMAT_URL}`,
    '',
    'Grundregeln:',
    '- Alle Maße in Zentimetern. Koordinaten im Grundriss: x nach rechts, y nach UNTEN (wie Bildschirm-Pixel).',
    `- Oberste Ebene: {"format":"hausplaner","version":${MODEL_VERSION},"id","name","floors":[…],"materials":[],"site":{"areas":[]}}`,
    '- Jede id muss im ganzen Projekt eindeutig sein (z. B. "wall_eg_1"). Plan so übernehmen, wie er gezeichnet ist (nicht drehen; das geht in der App).',
    '- Stockwerk (floors[]): {"id","name","elevation" (Fußbodenhöhe, EG = 0, OG = Höhe EG, Keller = −Höhe des Kellers),"height" (Geschosshöhe Fußboden bis Fußboden inkl. Decke, meist 275–290),"walls","openings","rooms","objects", optional "roof", "annexRoofs"}.',
    '- Wand: {"id","start":{"x","y"},"end":{"x","y"},"thickness" (außen 36.5, innen 11.5–17.5),"height" (lichte Raumhöhe, meist 250)}. start/end liegen auf der MITTELLINIE der Wand. Jede Wand nur EINMAL eintragen.',
    '  Wände, die sich treffen, müssen exakt denselben Endpunkt haben (oder an einer anderen Wand enden, T-Stoß). Nur geschlossene Wandzüge ergeben Räume.',
    '  Optional "panels":[{"side":"left"|"right","materialId","bottom","top"(cm über Boden),"from","to"(cm ab start, ohne: ganze Wand)}]: halbhohe Fliesen (an allen Wänden des Raums eintragen), Sockel, Holzfeld in der Fassade.',
    '  Keller: eigenes Geschoss zuerst in floors, "name":"Kellergeschoss","elevation":-275 (= −height), Außenwände wie im EG, Treppe im Keller. Kellerfenster klein und hoch (100×50, sillHeight 170); Lichtschächte baut die App selbst.',
    '- Tür/Fenster (openings[]): {"id","wallId","kind":"door"|"window","offset" (Abstand Wandanfang → MITTE der Öffnung entlang der Wand),"width","height","sillHeight" (Brüstung; Türen 0, Fenster meist 90)}.',
    `  Türen optional: "swingFlipped" (öffnet zur anderen Wandseite; ohne: zur linken Seite der Wandrichtung, bei einer Wand von links nach rechts nach UNTEN), "hingeFlipped" (Band am Wandende), "doorStyle" (${DOOR_STYLES.map((s) => s.id).join('|')}), "doorFinish" (${DOOR_FINISHES.map((f) => f.id).join('|')}).`,
    '  Garagentor ("doorStyle":"garage", 250×212.5 oder 500×212.5): KEIN "swingFlipped" – es fährt automatisch in die Garage hinein. Terrassentür "terrace" (101×215), Schiebetür innen "sliding", Hebeschiebetür zur Terrasse "lift-slide" (240×215). Offener Durchgang ohne Tür "passage" (Breite frei; raumhoch: "height" = Wandhöhe); dafür NIE eine Lücke in der Wand lassen.',
    `  Bei Fenstern bestimmt "windowMode" den beweglichen Teil von innen gesehen. "openable" öffnet alle Flügel (Standard), "fixed" ist eine durchgehende Festverglasung. Über 110 cm Breite erlaubt "left" oder "right" einen einzelnen beweglichen Flügel.`,
    `  Fenster, "terrace" und "lift-slide" optional: "frameInside" und "frameOutside" (Rahmenfarbe innen/außen: ${FRAME_COLORS.map((c) => c.id).join('|')}; ohne: weiß).`,
    '  Sonnenschutz außen an Fenstern, "terrace" und "lift-slide" optional: "shade":{"kind":"shutter"|"raffstore","closed":0–100,"color" (Rahmenfarbe, ohne: wie Rahmen)}. Fenster optional "fixedBelow" (cm, ab 30: festes Feld unten, z. B. 85 bei bodentiefen Fenstern im OG).',
    '  Eckfenster: je ein Fenster auf beiden Wänden einer Außenecke mit gleicher height und sillHeight, "corner":"end" (Ecke am Wandende, offset = Wandlänge − width/2) bzw. "corner":"start" (offset = width/2).',
    '  Typische Maße: Innentür 88.5×201, Haustür 101×213.5, Fenster 126×138.5 mit Brüstung 90.',
    '- Räume (rooms[]) erkennt das Programm selbst aus den Wänden. Für Raumnamen: {"id","name","polygon":[Punkte innerhalb des Raums]}; optional "floorMaterialId", "ceilingMaterialId", "decor":true (Möbel im Raum dekoriert: Gedecke auf dem Esstisch, Bücher, Vasen, Handtücher).',
    '- Möbel (objects[]): {"id","catalogId","position":{"x","y"} (Mitte),"elevation" (cm über Boden, meist 0),"rotation" (Grad, im Uhrzeigersinn; 0 = Vorderseite zeigt nach unten/+y),"scale":{"x":1,"y":1,"z":1}}.',
    '  An der Wand: Abstand der Möbelmitte zur Wand-Mittellinie = Wanddicke/2 + Möbeltiefe/2; rotation 0 an der oberen Wand, 90 an der rechten, 180 an der unteren, 270 an der linken Wand eines Raums. Bei 90 und 270 sind Breite und Tiefe im Plan vertauscht. Hängende Lampen: elevation = Raumhöhe − Lampenhöhe. Dinge auf Tisch oder Arbeitsplatte: elevation = deren Höhe (75 bzw. 90).',
    '  "mirrored":true spiegelt ein Möbel links/rechts (Ecksofa: lange Seite bei rotation 0 rechts, gespiegelt links).',
    '  Erst den GANZEN Katalog unten durchsuchen (alle Kategorien, Namen und "auch:"-Wörter), z. B. Wärmepumpe = heat-pump/heat-pump-indoor, Lüftung = ventilation-unit, Dachbodentreppe = attic-ladder. Nur was es wirklich nicht gibt (Einbauschrank, Sauna, Kachelofen …): "catalogId":"placeholder" mit "label" (Text), optional "color" ("#rrggbb"); Grundmaß 100×100×100, scale = Größe in Metern.',
    '  Offene Regale und Kleiderschränke optional "openSides":"left"|"right"|"both" (Seitenwand weglassen, von vorne gesehen), damit sie in einer Ecke ohne Doppelwand ans Eckregal (shelf-corner) oder den Eck-Kleiderschrank (wardrobe-open-corner) anschließen.',
    `  Möbel optional mit "design", etwa {"style":"country","top":"marble","handles":"button"}. "style" (${Object.keys(collections).join('|')}) setzt alle Flächen auf einmal; ohne design bleibt das Original. Einzelne Flächen (nur wo das Möbel sie hat, sonst wirkungslos), jeweils einer dieser Werte oder "#rrggbb":`,
    ...zoneKeys.map((zone) => `    - ${zone} (${zones[zone].name}): ${zones[zone].options.join(', ')}`),
    `  Weitere Designfelder: "profile" (Fronten: plain|frame|fluted), ${Object.entries(detailOptions)
      .map(([key, detail]) => `"${key}" (${detail.label}: ${Object.keys(detail.values).join('|')})`)
      .join(', ')}. Oberschränke färbt "upper", nicht "body". Vorlagen in "designs" unverändert übernehmen.`,
    `  Indirektes Licht am Möbel: "indirect":{"base":{"color":"#ffbc78","power":1}} (power 0–2). Kanäle: ${Object.entries(channels)
      .map(([key, name]) => `${key} (${name})`)
      .join(', ')}. base: Unterschränke, Sideboards, Schränke, Betten; task: Oberschränke; back: Fernseher, Spiegel; step: Treppen; strip: led-cove, led-task. Am Raum optional "cove":{"color":"#ffbc78","power":1,"drop":13,"gap":16} (abgehängte Decke mit Lichtband).`,
    '  Schalter und Steckdosen (Kategorie Schalter & Steckdosen): Rücken an die Wand neben die Tür (Klinkenseite, 10–20 cm vom Rahmen), ohne elevation und scale. Ein Lichtschalter schaltet von selbst alle Lampen seines Raums, ein Rollladenschalter alle Rollläden darin. Nur für Abweichungen "controls":[ein Eintrag je Taste, {} = wie üblich]: {"lights":"all"|"main" (Decke)|"accent" (indirektes Licht, Steh-, Tisch-, Wandlampen)|"house"|[ids; "<id>#led" = Lichtbänder eines Möbels, "room:<Raum-id>" = Lichtvoute]} bzw. {"shades":"room"|"house"|[ids der Fenster/Türen]}.',
    '  Klapptisch (wall-table) und Dachbodentreppe (attic-ladder) optional "folded":true (zugeklappt); fehlt es, sind sie aufgeklappt.',
    '  Deko kommt vom Raum ("decor":true am Raum). Am Möbel nur für Ausnahmen: "decor":false (hier keine) oder "decor":true (nur hier, oder draußen am Gartentisch).',
    '  Küchen: Unterschränke direkt aneinander stellen (Abstand höchstens 3 cm), dann bekommen sie eine durchgehende Arbeitsplatte, auch über eine direkt angestellte Insel. Ecken mit "kitchen-corner-carousel" (unten) und "wall-cabinet-corner" (oben); beide sitzen bei rotation 0 in der hinteren linken Ecke, "mirrored":true für die rechte Ecke.',
    '  Treppen sind Möbel (Kategorie Treppen) und gehen von vorne (unterste Stufe, +y) nach hinten (−y) nach oben; sie stehen im unteren Stockwerk.',
    '  Treppen aus echten Plänen als "catalogId":"stair-custom" mit "stair":{"shape":"straight"|"l"|"u","turn":"left"|"right","width" (Laufbreite),"risers" (Steigungen),"tread" (Auftritt),"landingAfter" (Steigungen vor dem Podest; gerade: 0 = ohne),"landingDepth" (gerade: Podestlänge, U: Podesttiefe),"gap" (U: Treppenauge)}; bei stair-custom kein "scale" (Grundfläche nur über die Maße, z. B. U: Breite = 2 × width + gap), Katalogtreppen nicht stauchen.',
    `  Treppen optional: "railing" (${STAIR_RAILING_STYLES.join('|')}; Geländer an freien Seiten und um das Treppenloch) und "construction" (${STAIR_CONSTRUCTIONS.join('|')}: massiv, schwebende Stufen, mit Abstellraum). Farben über "design": "top" = Stufen (auch der Holz-Handlauf), "body" = Setzstufen und Seiten (nicht bei offenen Treppen und Wendeltreppe), "trim" = Stahl (nur dort).`,
    '  Balkon ("balcony", "balcony-posts" mit Stützen), Dachterrasse ("roof-terrace", auf dem Flachdach eines Anbaus), Gitter vor bodentiefen Fenstern ("juliet-balcony") und Luftraum/Galerie ("open-void", Loch im Boden) gehören ins OBERE Geschoss. Balkone mit dem Rücken an die Außenwand (rotation 0 an der unteren Fassade, 90 linke, 180 obere, 270 rechte), Größe über scale, elevation weglassen. Geländer entsteht selbst an freien Seiten: "railing" (ohne: steel; none = keins). Terrassentür in der Wand nicht vergessen.',
    '  Haus außen (Vordach, Briefkasten, Hausnummer mit "label":"12a", Außenleuchte, Markise) mit dem Rücken an die Außenseite der Wand; Zaun und Mauer mit scale.x strecken.',
    '  Lampen optional "brightness" (0–3, 1 = normal). Hecken, offene Regale und Sichtschutz wachsen beim Strecken mit: eine 6 m lange Hecke ist "hedge" mit scale.x = 3.',
    '- Dach (nur oberstes Stockwerk): {"kind":"gable"|"hip" (Walmdach)|"shed"|"flat","pitch" (Grad),"overhang" (cm),"ridge":"x"|"y"}, optional "flipped" (Pultdach: hohe Seite gegenüber), "materialId" (Eindeckung), "gutter":"zinc"|"anthracite"|"white"|"copper" (Dachrinnen mit Fallrohren). Schornstein = Objekt "chimney" im obersten Stockwerk. Flachdach folgt dem Umriss; eingeschossige Teile ohne Geschoss darüber bekommen automatisch ein Flachdach.',
    '  Dachgeschoss mit Schrägen (nur gable/shed): "knee" (Kniestock in cm, 0–400: Höhe der Außenwand innen, bevor die Schräge beginnt; ohne: Dach sitzt oben auf den Wänden), "open":true (keine flache Decke, offen bis zum First). Wände trotzdem mit voller lichter Höhe eintragen, die App schneidet sie an der Schräge ab. Höhe unter der Schräge = knee + Abstand zur Außenwand × tan(pitch).',
    '  Dachfenster und Gauben sind objects im obersten Stockwerk: "roof-window" (Tiefe im Plan = Fensterlänge × cos(pitch)), "dormer-gable", "dormer-shed", "dormer-flat". position = Mitte der bedeckten Dachfläche von oben gesehen, Vorderseite zur Traufe (rotation 0 untere, 180 obere, 90 linke, 270 rechte Dachhälfte), ohne elevation und scale.z.',
    '  Dachbodentreppe "attic-ladder" im obersten Stockwerk unter die flache Decke setzen (nicht bei "open"); die Vorderseite ist der Fuß der Leiter, oben tritt man hinten aus.',
    '  Eigenes Dach für so einen Teil (Anbau, Einliegerwohnung, Garage): beim UNTEREN Stockwerk "annexRoofs":[{"at":{"x","y"} (Punkt innerhalb des Teils), dazu dieselben Felder wie beim Dach}]; Pultdach mit der hohen Seite zur Hauswand.',
    '  Solarmodule optional: "solar":{"faces":["a"] oder ["a","b"] (Dachflächen),"module":{"length":172,"width":113,"watts":430},"portrait":true,"margin":30}, beim Flachdach zusätzlich "mount":"flat"|"south"|"eastWest" (aufgeständert); die App belegt die Flächen selbst.',
    '- Garten und Umgebung (site.areas[]): {"id","kind":"lawn"|"terrace"|"paving"|"gravel"|"bed"|"water"|"road"|"sidewalk"|"neighbour","polygon":[Punkte]}; Nachbarhaus optional "height" in cm und "roof" (Dachflächen: je eine Liste von {"x","y","z"}, z = cm über dem Boden; ohne: Klotz). Bäume und Gartenmöbel sind Möbel im Erdgeschoss.',
    '- Hanggelände optional: "site":{"terrain":{"points":[{"id","position":{"x","y"},"height" (cm über dem Fußboden EG, negativ = tiefer)}]}}; ohne terrain ist das Gelände eben.',
    '- Grundstück, Lage und amtliche Höhen ("mode", site.parcels, site.geo, site.terrain.grid) erzeugt die App selbst: beim Schreiben weglassen bzw. aus dem aktuellen Plan unverändert übernehmen.',
    '- Wandfarben: "materialLeftId"/"materialRightId" an der Wand (links = Seite, auf die die Wandrichtung um +90° gedreht zeigt; bei einer Wand von links nach rechts ist das UNTEN).',
    '',
    'Möbel-Katalog (catalogId (Name, Breite×Tiefe×Höhe in cm)):',
    catalog,
    '',
    `Materialien: ${materials}; außerdem jede Farbe als "color:#rrggbb".`,
  ].join('\n');
}

/**
 * The text that the user pastes into their chat. With a project, Claude is asked to change it;
 * without one, to create a new plan (e.g. from a floor plan image the user adds in the chat).
 */
export function buildClaudePrompt(project: Project | null, request: string): string {
  const wish = request.trim();
  const task = project
    ? 'Ändere den folgenden Grundriss aus meiner App „Hausplaner“.'
    : 'Erstelle einen Grundriss für meine App „Hausplaner“ (z. B. nach dem Grundriss-Bild oder der Beschreibung, die ich dir gebe).';
  return [
    task,
    wish ? `Mein Wunsch: ${wish}` : 'Meinen Wunsch schreibe ich dir gleich dazu.',
    '',
    'Antworte mit der VOLLSTÄNDIGEN, gültigen Datei in GENAU EINEM ```json-Codeblock (keine Kommentare im JSON, nichts weglassen).',
    'Kurze Erklärungen außerhalb des Codeblocks sind in Ordnung. Behalte vorhandene ids bei, damit nichts verloren geht.',
    '',
    formatSummary(),
    ...(project ? ['', 'Aktueller Plan:', '```json', serializeProject(project), '```'] : []),
  ].join('\n');
}

/**
 * Finds the project JSON in pasted text: a ```json code block (the largest one that looks like a plan),
 * otherwise everything from the first "{" to the last "}". Returns the parsed data.
 */
export function extractProjectData(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) throw new ProjectFormatError('Die Zwischenablage ist leer. Kopiere zuerst Claudes Antwort.');
  const candidates: string[] = [];
  const fence = /```[a-zA-Z]*\s*\n([\s\S]*?)```/g;
  for (let match = fence.exec(trimmed); match; match = fence.exec(trimmed)) candidates.push(match[1]!.trim());
  candidates.sort((a, b) => b.length - a.length);
  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first >= 0 && last > first) candidates.push(trimmed.slice(first, last + 1));
  let lastError = '';
  for (const candidate of candidates) {
    try {
      const data: unknown = JSON.parse(candidate);
      if (typeof data === 'object' && data !== null && 'floors' in data) return data;
    } catch (error) {
      lastError = error instanceof Error ? error.message : '';
    }
  }
  if (candidates.length === 0) {
    throw new ProjectFormatError('Im eingefügten Text wurde kein Plan gefunden (kein JSON mit „floors“).');
  }
  throw new ProjectFormatError(
    `Der eingefügte Plan ist kein gültiges JSON${lastError ? ` (${lastError})` : ''}. Bitte Claude, die Datei vollständig in einem Codeblock zu schicken.`,
  );
}

/** Reads a plan from pasted text (Claude's answer or a raw file). */
export function parsePastedProject(text: string): ParsedProject {
  return readProjectData(extractProjectData(text));
}

/** Replaces the whole project in one step that can be undone (unlike "Öffnen", which starts a new history). */
export function replaceProjectCommand(previous: Project, next: Project, label = 'Plan aus Zwischenablage'): Command {
  return { label, apply: () => next, revert: () => previous };
}
