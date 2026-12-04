import { loadSample, newProject, type EditorServices } from '../editor2d/actions';
import type { ToolId, ViewMode } from '../editor2d/editorState';
import { hasContent } from '../io/autosave';
import type { IconName } from './icons';

/**
 * The guided tour ("Tutorial"): a list of steps that each point at one part of the app (marked with
 * `data-tour="…"` in the components), explain it and, where useful, switch tool or view so the user sees it.
 * The tour never changes the plan itself: an empty plan is replaced by the sample house (nothing is lost),
 * an existing plan stays as it is.
 */

/** What the texts depend on: touch or mouse, phone layout or big screen. */
export interface TourContext {
  /** Fingers instead of a mouse (phones, tablets). */
  readonly touch: boolean;
  /** Phone layout: four tool buttons at the bottom, properties in a sheet. */
  readonly compact: boolean;
}

type Text = string | ((context: TourContext) => string);

export interface TourStep {
  readonly id: string;
  readonly icon: IconName;
  readonly title: string;
  readonly text: Text;
  /** Elements to point at (`data-tour` values); the first one that is visible on screen wins. None: centered card. */
  readonly targets?: readonly string[];
  /** Tool to switch to while the step is shown. */
  readonly tool?: ToolId;
  /** Make sure the plan ("plan") or the 3D view ("3d") is visible. */
  readonly view?: 'plan' | '3d';
  /** Select a room of the active floor, so the panel shows its properties and materials. */
  readonly selectRoom?: boolean;
}

const click = (c: TourContext) => (c.touch ? 'Tippe' : 'Klicke');
const buildTool = (c: TourContext, name: string) =>
  c.compact ? `Du findest das Werkzeug unten unter „Bauen“ › „${name}“.` : `Das Werkzeug „${name}“ ist links in der Leiste.`;

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'intro',
    icon: 'sample',
    title: 'Willkommen zur Tour',
    text: (c) =>
      `In etwa fünf Minuten zeigen wir dir Schritt für Schritt alles Wichtige: zeichnen, einrichten, Materialien, 3D und Speichern. ` +
      `Die Tour bleibt offen, während du etwas ausprobierst. Mit „Weiter“ geht es zum nächsten Schritt, mit dem ${c.touch ? '×' : '× oben rechts'} kannst du jederzeit aufhören.`,
  },
  {
    id: 'menu',
    icon: 'sample',
    title: 'Das Menü',
    targets: ['menu'],
    text: (c) =>
      `${click(c)} auf das Haus, um das Menü zu öffnen: neues Projekt, Datei öffnen, speichern, exportieren, das Beispielhaus und die Einstellungen. ` +
      `Das Disketten-Symbol daneben speichert mit einem ${c.touch ? 'Tipp' : 'Klick'}.`,
  },
  {
    id: 'views',
    icon: 'split',
    title: 'Plan, Beides oder 3D',
    targets: ['views'],
    text: 'Hier wechselst du die Ansicht: nur der Grundriss, Grundriss und 3D nebeneinander oder nur die 3D-Ansicht. Beide zeigen immer dasselbe Haus – was du im Plan änderst, steht sofort auch in 3D.',
  },
  {
    id: 'tools',
    icon: 'select',
    title: 'Die Werkzeuge',
    targets: ['toolrail'],
    view: 'plan',
    text: (c) =>
      c.compact
        ? 'Unten sind die Werkzeuge: Auswählen, Bauen, Möbel und Garten. Unter „Bauen“ stecken Wand, Tür, Fenster und Treppe – ein Tipp darauf zeigt die Auswahl.'
        : 'Links sind die Werkzeuge: Auswählen, Wand, Tür, Fenster, Möbel, Treppe und Garten. Jedes hat eine Taste, z. B. W für Wand und V für Auswählen.',
  },
  {
    id: 'wall',
    icon: 'wall',
    title: 'Wände zeichnen',
    targets: ['tool-wall', 'tool-group-build'],
    tool: 'wall',
    view: 'plan',
    text: (c) =>
      `${buildTool(c, 'Wand')} ${click(c)} im Plan Punkt für Punkt, jede Ecke ist ein ${c.touch ? 'Tipp' : 'Klick'}. ` +
      `Ein ${c.touch ? 'Tipp' : 'Klick'} auf den ersten Punkt schließt den Raum. Beenden kannst du mit „Fertig“` +
      `${c.touch ? ' oder langem Drücken' : ', Doppelklick oder Rechtsklick'}. Die genaue Länge kannst du auch eintippen. Probier es ruhig aus!`,
  },
  {
    id: 'tool-options',
    icon: 'magnet',
    title: 'Einstellungen des Werkzeugs',
    targets: ['tool-options'],
    tool: 'wall',
    view: 'plan',
    text: 'Oben stellst du ein, wie neue Wände werden: Dicke und Höhe. „Magnet“ lässt Punkte am Raster und an anderen Wänden einrasten, daneben wählst du Rastergröße und Winkelschritte. Jedes Werkzeug hat hier seine eigenen Einstellungen.',
  },
  {
    id: 'openings',
    icon: 'door',
    title: 'Türen und Fenster',
    targets: ['tool-door', 'tool-group-build'],
    tool: 'door',
    view: 'plan',
    text: (c) =>
      `${buildTool(c, 'Tür')} ${click(c)} dann einfach auf eine Wand. Die Tür öffnet zu der Seite, auf der du ${c.touch ? 'tippst' : 'klickst'}. ` +
      `Fenster gehen genauso mit „Fenster“. Breite und Höhe wählst du oben, Design und Anschlag später beim Auswählen.`,
  },
  {
    id: 'rooms',
    icon: 'view2d',
    title: 'Räume entstehen von selbst',
    targets: ['plan'],
    tool: 'select',
    view: 'plan',
    selectRoom: true,
    text: (c) =>
      `Sobald Wände eine Fläche ganz umschließen, erkennt der Hausplaner einen Raum und schreibt die Fläche in m² hinein. ` +
      `Mit „Auswählen“ ${c.touch ? 'tippst' : 'klickst'} du einen Raum an – hier ist schon einer ausgewählt. Ziehen verschiebt Wände, Türen und Möbel.`,
  },
  {
    id: 'properties',
    icon: 'palette',
    title: 'Eigenschaften und Materialien',
    targets: ['panel'],
    tool: 'select',
    selectRoom: true,
    text: (c) =>
      `${c.compact ? 'Im ausklappbaren Bereich (zum Öffnen antippen)' : 'Rechts im Panel'} stehen die Eigenschaften des Ausgewählten: Maße, Name und Materialien. ` +
      `Bei einem Raum wählst du Boden, Wände und Decke, bei einer Wand jede Seite einzeln. Ist nichts ausgewählt, geht es um das Geschoss, die Fassade und das Dach. ` +
      `${c.touch ? 'Löschen geht mit dem Papierkorb im Panel.' : 'Entf löscht das Ausgewählte.'}`,
  },
  {
    id: 'undo',
    icon: 'undo',
    title: 'Rückgängig und Wiederholen',
    targets: ['undo'],
    text: (c) =>
      `Etwas schiefgegangen? Die Pfeile machen jeden Schritt rückgängig oder wiederholen ihn${c.touch ? '' : ' (Strg+Z und Strg+Y)'}. Du kannst also gefahrlos ausprobieren.`,
  },
  {
    id: 'floors',
    icon: 'floors',
    title: 'Mehrere Stockwerke',
    targets: ['floors'],
    view: 'plan',
    text: 'Hier wechselst du zwischen den Geschossen (EG, OG …). Das Plus legt ein neues Geschoss oben drauf und übernimmt die Außenwände von unten. Das Dach stellst du im Panel ein, wenn nichts ausgewählt ist.',
  },
  {
    id: 'stairs',
    icon: 'stairs',
    title: 'Treppen',
    targets: ['tool-stairs', 'tool-group-build'],
    tool: 'stairs',
    view: 'plan',
    text: (c) =>
      `${buildTool(c, 'Treppe')} Wähle eine gerade Treppe, eine L-Form oder eine Wendeltreppe und setze sie in den Plan. ` +
      `Sie reicht genau bis zum Geschoss darüber, dort entsteht die Öffnung in der Decke von selbst. Das Geländer wählst du in den Eigenschaften.`,
  },
  {
    id: 'furniture',
    icon: 'sofa',
    title: 'Möbel einrichten',
    targets: ['panel', 'tool-furniture', 'tool-group-furniture'],
    tool: 'furniture',
    view: 'plan',
    text: (c) =>
      `Im Katalog findest du rund 100 Möbel in Kategorien wie Wohnen, Schlafen, Küche und Bad. ` +
      `${c.touch ? 'Tippe auf ein Möbelstück, es landet in der Mitte des Plans.' : 'Wähle ein Möbelstück und klicke in den Plan.'} ` +
      `Danach verschieben, am runden Griff drehen und an den Ecken die Größe ändern.${c.touch ? '' : ' R dreht in 90°-Schritten.'}`,
  },
  {
    id: 'site',
    icon: 'garden',
    title: 'Garten und Außenbereich',
    targets: ['tool-site', 'tool-group-site'],
    tool: 'site',
    view: 'plan',
    text: (c) =>
      `Mit „Garten“ zeichnest du Rasen, Terrasse, Wege, Kies, Beete oder einen Teich: Art oben wählen und die Ecken nacheinander ${c.touch ? 'antippen' : 'anklicken'}. Bäume und Gartenmöbel gibt es im Möbelkatalog unter „Außen“.`,
  },
  {
    id: 'view3d',
    icon: 'view3d',
    title: 'Dein Haus in 3D',
    targets: ['view3d'],
    tool: 'select',
    view: '3d',
    text: (c) =>
      `Die 3D-Ansicht entsteht von selbst aus deinem Grundriss. ${c.touch ? 'Mit einem Finger drehst du sie, mit zwei Fingern zoomst und verschiebst du.' : 'Ziehen dreht die Ansicht, mit der rechten Maustaste verschiebst du, das Mausrad zoomt.'} ` +
      `Das Dach-Symbol oben zeigt das ganze Haus mit Dach, sonst ist es am gewählten Geschoss aufgeschnitten.`,
  },
  {
    id: 'realistic',
    icon: 'sun',
    title: 'Planung oder Realistisch',
    targets: ['render-mode'],
    view: '3d',
    text: '„Planung“ ist schlicht und schnell. „Realistisch“ zeigt echte Materialien, Sonne, Himmel und weiche Schatten. Im Zahnrad daneben stellst du die Tageszeit ein – abends gehen die Lampen an – und die Qualität für dein Gerät.',
  },
  {
    id: 'walk',
    icon: 'walk',
    title: 'Durchs Haus laufen',
    targets: ['walk'],
    view: '3d',
    text: (c) =>
      c.touch
        ? '„Begehen“ stellt dich ins Haus. Mit dem Joystick links unten läufst du, durch Wischen schaust du dich um. Treppen gehst du einfach hinauf, Türen öffnest du mit dem Tür-Knopf. Das × oben beendet die Begehung.'
        : '„Begehen“ stellt dich ins Haus. Mit W A S D läufst du, mit der Maus schaust du dich um, Leertaste springt, F öffnet Türen, Shift rennt. Esc beendet die Begehung.',
  },
  {
    id: 'photo',
    icon: 'photo',
    title: 'Fotos vom Entwurf',
    targets: ['photo'],
    view: '3d',
    text: 'Die Kamera macht ein Foto der aktuellen Ansicht in bester Qualität – auch während du durchs Haus läufst. Am schönsten wird es in der Darstellung „Realistisch“.',
  },
  {
    id: 'save',
    icon: 'save',
    title: 'Speichern und Exportieren',
    targets: ['save', 'menu'],
    text: 'Der Hausplaner sichert deinen Plan automatisch im Browser. Mit „Speichern“ bekommst du zusätzlich eine Datei, die du später über „Öffnen“ wieder lädst oder auf ein anderes Gerät mitnimmst. Im Menü unter „Exportieren“ gibt es den Plan als Bild (PNG), druckfertig als PDF oder als 3D-Modell.',
  },
  {
    id: 'done',
    icon: 'check',
    title: 'Geschafft!',
    text: (c) =>
      `Jetzt kennst du das Wichtigste. Beim ersten Benutzen jedes Werkzeugs erscheint noch ein kurzer Tipp${c.compact ? '' : ', das Fragezeichen oben zeigt ihn wieder'}. ` +
      `Die Tour kannst du jederzeit unter Menü › Einstellungen › „Tutorial starten“ wiederholen.`,
  },
];

export const stepText = (step: TourStep, context: TourContext): string =>
  typeof step.text === 'function' ? step.text(context) : step.text;

/** What the tour changed and has to put back at the end. */
export interface TourSession {
  /** The plan was empty and the sample house was opened for the tour. */
  readonly loadedSample: boolean;
  readonly previousTool: ToolId;
  readonly previousView: ViewMode;
}

/** Starts the tour: an empty plan is replaced by the sample house, so there is something to see. */
export function beginTour(services: EditorServices): TourSession {
  const { tool, viewMode } = services.editor.get();
  const loadedSample = !hasContent(services.project.project);
  if (loadedSample) loadSample(services);
  return { loadedSample, previousTool: tool, previousView: viewMode };
}

/** View that shows what a step needs, starting from the current one (keeps it when it already fits). */
export function viewForStep(need: TourStep['view'], current: ViewMode, compact: boolean): ViewMode {
  if (need === 'plan' && current === '3d') return compact ? '2d' : 'split';
  // Phones: the stacked split view leaves too little room for the 3D view, so show it alone
  if (need === '3d' && (current === '2d' || (compact && current === 'split'))) return compact ? '3d' : 'split';
  return current;
}

/** Switches tool, view and selection for a step. */
export function applyTourStep(services: EditorServices, step: TourStep, compact: boolean): void {
  const { editor, project } = services;
  const state = editor.get();
  const patch: Parameters<typeof editor.set>[0] = {};
  if (step.tool && state.tool !== step.tool) Object.assign(patch, { tool: step.tool, placingItemId: null });
  const view = viewForStep(step.view, state.viewMode, compact);
  if (view !== state.viewMode) Object.assign(patch, { viewMode: view });
  if (step.selectRoom) {
    const floor = project.project.floors.find((f) => f.id === state.activeFloorId) ?? project.project.floors[0];
    // Pick the biggest room: easy to see and to recognise
    const room = [...(floor?.rooms ?? [])].sort((a, b) => polygonArea(b.polygon) - polygonArea(a.polygon))[0];
    if (room && !(state.selectedIds.length === 1 && state.selectedIds[0] === room.id)) {
      Object.assign(patch, { selectedIds: [room.id] });
    }
  } else if (step.tool && state.selectedIds.length > 0) {
    Object.assign(patch, { selectedIds: [] });
  }
  if (Object.keys(patch).length > 0) editor.set(patch);
}

function polygonArea(points: ReadonlyArray<{ x: number; y: number }>): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/**
 * Ends the tour: back to the tool and view from before. With `emptyPlan` the sample house the tour opened
 * is replaced by an empty plan (the user chose "Mit leerem Plan loslegen").
 */
export function endTour(services: EditorServices, session: TourSession, emptyPlan: boolean): void {
  if (emptyPlan && session.loadedSample) newProject(services);
  services.editor.set({ tool: session.previousTool, viewMode: session.previousView, selectedIds: [], placingItemId: null });
}

// ------------------------------------------------------------------ where the card goes

export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

const MARGIN = 12;
const GAP = 14;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Part of a rectangle that is on screen (the phone sheet, for example, reaches below the bottom edge). */
export function visiblePart(rect: Rect, viewport: Size): Rect | null {
  const left = Math.max(0, rect.left);
  const top = Math.max(0, rect.top);
  const right = Math.min(viewport.width, rect.left + rect.width);
  const bottom = Math.min(viewport.height, rect.top + rect.height);
  if (right - left < 4 || bottom - top < 4) return null;
  return { left, top, width: right - left, height: bottom - top };
}

/**
 * Position of the tour card: below or above the highlighted element if it fits there, otherwise beside it,
 * otherwise at the screen edge farther away from it. Without an element the card is centered.
 */
export function placeTourCard(target: Rect | null, card: Size, viewport: Size): { left: number; top: number } {
  const maxLeft = Math.max(MARGIN, viewport.width - card.width - MARGIN);
  const maxTop = Math.max(MARGIN, viewport.height - card.height - MARGIN);
  if (!target) return { left: clamp((viewport.width - card.width) / 2, MARGIN, maxLeft), top: clamp((viewport.height - card.height) / 2, MARGIN, maxTop) };

  const centerX = target.left + target.width / 2;
  const centerY = target.top + target.height / 2;
  const alignedLeft = clamp(centerX - card.width / 2, MARGIN, maxLeft);
  const alignedTop = clamp(centerY - card.height / 2, MARGIN, maxTop);
  const bottom = target.top + target.height;
  const right = target.left + target.width;

  if (bottom + GAP + card.height <= viewport.height - MARGIN) return { left: alignedLeft, top: bottom + GAP };
  if (target.top - GAP - card.height >= MARGIN) return { left: alignedLeft, top: target.top - GAP - card.height };
  if (right + GAP + card.width <= viewport.width - MARGIN) return { left: right + GAP, top: alignedTop };
  if (target.left - GAP - card.width >= MARGIN) return { left: target.left - GAP - card.width, top: alignedTop };
  // Big element (e.g. the whole plan): cover it at the edge that is farther from its center
  return { left: alignedLeft, top: centerY > viewport.height / 2 ? MARGIN : maxTop };
}
