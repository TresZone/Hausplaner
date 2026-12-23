import { DEFAULT_HOUSE_NAME, loadSample, newNamedProject, type EditorServices } from '../editor2d/actions';
import type { ToolId, UiLayout, ViewMode, WorkArea } from '../editor2d/editorState';
import { hasContent } from '../io/autosave';
import { showPlot } from '../editor2d/plotActions';
import { worldToScreen } from '../editor2d/viewport';
import { floorsBottomUp as floorsBottomUpOf } from '../model/stairs';
import type { IconName } from './icons';
import { enterArea } from './workAreas';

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
  /** Switch to the ground floor with nothing selected and zoom to the plot, so plan and panel show it ("Grundstück"). */
  readonly showPlot?: boolean;
  /** Switch to the top floor with nothing selected and open the roof settings in the panel. */
  readonly showRoof?: boolean;
  /** Layout "Arbeitsbereiche": the work area the step talks about. */
  readonly area?: WorkArea;
}

const click = (c: TourContext) => (c.touch ? 'Tippe' : 'Klicke');
const tap = (c: TourContext) => (c.touch ? 'tippst' : 'klickst');
/** Phones: where a building tool is hidden ("Bauen" › …); big screens show it highlighted in the rail. */
const inBuild = (c: TourContext, name: string) => (c.compact ? `Unter „Bauen“ › „${name}“. ` : '');

const ROOF_STEP: TourStep = {
  id: 'roof',
  icon: 'roof',
  title: 'Dach und Solar',
  targets: ['roof', 'panel'],
  tool: 'select',
  view: 'plan',
  showRoof: true,
  text: 'Das Dach gehört zum obersten Geschoss: Satteldach, Pultdach oder Flachdach, Neigung und Ziegel. Darunter belegst du die Dachflächen mit Solarmodulen und siehst den Ertrag.',
};

/** Short texts on purpose: on small phones the card has to fit beside the part it explains. */
export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'intro',
    icon: 'sample',
    title: 'Willkommen zur Tour',
    text: 'In ein paar Minuten lernst du alles Wichtige kennen. Die Tour bleibt offen, während du etwas ausprobierst. Aufhören kannst du jederzeit mit dem ×.',
  },
  {
    id: 'menu',
    icon: 'sample',
    title: 'Das Menü',
    targets: ['menu'],
    text: (c) =>
      `${click(c)} aufs Haus für das Menü: neu, öffnen, speichern, exportieren, Beispielhaus und Einstellungen. Die Diskette daneben speichert sofort.`,
  },
  {
    id: 'views',
    icon: 'split',
    title: 'Plan, Beides oder 3D',
    targets: ['views'],
    text: 'Hier wechselst du zwischen Grundriss, beidem nebeneinander und nur 3D. Beide zeigen immer dasselbe Haus.',
  },
  {
    id: 'tools',
    icon: 'select',
    title: 'Die Werkzeuge',
    targets: ['toolrail'],
    view: 'plan',
    text: (c) =>
      c.compact
        ? 'Auswählen, Bauen, Möbel und Garten. Unter „Bauen“ stecken Wand, Tür, Fenster und Treppe – ein Tipp darauf zeigt sie.'
        : 'Auswählen, Wand, Tür, Fenster, Möbel, Treppe und Garten. Jedes Werkzeug hat eine Taste, z. B. W für Wand und V für Auswählen.',
  },
  {
    id: 'wall',
    icon: 'wall',
    title: 'Wände zeichnen',
    targets: ['tool-wall', 'tool-group-build'],
    tool: 'wall',
    view: 'plan',
    text: (c) =>
      `${inBuild(c, 'Wand')}${click(c)} die Ecken nacheinander, ein ${c.touch ? 'Tipp' : 'Klick'} auf den ersten Punkt schließt den Raum. ` +
      `Beenden mit „Fertig“${c.touch ? ' oder langem Drücken' : ', Doppelklick oder Rechtsklick'}.`,
  },
  {
    id: 'tool-options',
    icon: 'magnet',
    title: 'Einstellungen des Werkzeugs',
    targets: ['tool-options', 'snap'],
    tool: 'wall',
    view: 'plan',
    text: 'Hier stellst du Dicke und Höhe neuer Wände ein. Der Magnet bei den Zoom-Knöpfen lässt Punkte am Raster und an anderen Wänden einrasten; ein Tipp darauf öffnet Raster, Winkel und die Maße im Plan.',
  },
  {
    id: 'openings',
    icon: 'door',
    title: 'Türen und Fenster',
    targets: ['tool-door', 'tool-group-build'],
    tool: 'door',
    view: 'plan',
    text: (c) =>
      `${inBuild(c, 'Tür')}${click(c)} auf eine Wand. Die Tür öffnet zur Seite, auf der du ${tap(c)}. Bei Fenstern wählst du oben die Größe und nach dem Einsetzen unter „Fensterart“ die beweglichen Flügel.`,
  },
  {
    id: 'rooms',
    icon: 'view2d',
    title: 'Räume entstehen von selbst',
    // The selected room itself; the whole plan only if the room is not on screen
    targets: ['selected-room', 'plan'],
    tool: 'select',
    view: 'plan',
    selectRoom: true,
    text: (c) =>
      `Umschließen Wände eine Fläche, wird sie von selbst ein Raum mit m²-Angabe – wie dieser hier. ${click(c)} einen Raum an, um ihn zu bearbeiten.`,
  },
  {
    id: 'properties',
    icon: 'palette',
    title: 'Eigenschaften und Materialien',
    targets: ['panel'],
    tool: 'select',
    selectRoom: true,
    text: (c) =>
      `Hier steht alles zum Ausgewählten: Maße, Name und Materialien für Boden, Wände und Decke.${c.compact ? ' Antippen klappt den Bereich auf.' : ' Entf löscht.'}`,
  },
  {
    id: 'undo',
    icon: 'undo',
    title: 'Rückgängig und Wiederholen',
    targets: ['undo'],
    text: (c) => `Jeder Schritt lässt sich rückgängig machen und wiederholen${c.touch ? '' : ' (Strg+Z / Strg+Y)'}. Probier also ruhig aus.`,
  },
  {
    id: 'floors',
    icon: 'floors',
    title: 'Mehrere Stockwerke',
    targets: ['floors'],
    view: 'plan',
    text: 'Hier wechselst du das Geschoss. Das Plus baut ein neues Geschoss oben drauf, mit den Außenwänden von unten.',
  },
  {
    id: 'stairs',
    icon: 'stairs',
    title: 'Treppen',
    // Big screens: the button in the rail; phones: the stairs catalog that opens at the bottom
    targets: ['tool-stairs', 'panel', 'tool-group-build'],
    tool: 'stairs',
    view: 'plan',
    text: (c) =>
      `${inBuild(c, 'Treppe')}Gerade, L-Form oder Wendeltreppe wählen und in den Plan setzen. Die Deckenöffnung entsteht von selbst, das Geländer wählst du im Panel.`,
  },
  ROOF_STEP,
  {
    id: 'furniture',
    icon: 'sofa',
    title: 'Möbel einrichten',
    targets: ['panel', 'tool-furniture', 'tool-group-furniture'],
    tool: 'furniture',
    view: 'plan',
    text: (c) =>
      c.touch
        ? 'Rund 125 Möbel bis hin zum Auto. Antippen setzt ein Möbel in die Mitte des Plans, danach verschieben, drehen und Größe ändern.'
        : 'Rund 125 Möbel bis hin zum Auto. Wählen, in den Plan klicken, dann verschieben, am runden Griff drehen (R) und an den Ecken die Größe ändern.',
  },
  {
    id: 'site',
    icon: 'garden',
    title: 'Garten und Außenbereich',
    targets: ['tool-site', 'tool-group-site'],
    tool: 'site',
    view: 'plan',
    text: (c) =>
      `Rasen, Terrasse, Weg, Kies, Beet oder Teich: Art oben bei „Fläche“ wählen und die Ecken nacheinander ${c.touch ? 'antippen' : 'anklicken'}. Hecken ziehst du mit „Hecke“, Bäume und Gartenmöbel findest du über „Pflanzen & Möbel“, ein Hang entsteht aus Höhenpunkten.`,
  },
  {
    id: 'plot',
    icon: 'globe',
    title: 'Dein echtes Grundstück',
    targets: ['plot', 'online', 'panel'],
    tool: 'select',
    view: 'plan',
    showPlot: true,
    text:
      'Im Online-Modus lädst du dein Grundstück per Adresse oder Flurstück vom Land Hessen; die Grenze erscheint wie die orange Linie hier. ' +
      'Danach führt dich die App durch Geländehöhen und Luftbild. Dieses Beispiel ist erfunden und kommt nicht aus dem Internet. Den Modus wählst du bei „Neue Zeichnung“.',
  },
  {
    id: 'view3d',
    icon: 'view3d',
    title: 'Dein Haus in 3D',
    targets: ['view3d'],
    tool: 'select',
    view: '3d',
    text: (c) =>
      `Die 3D-Ansicht entsteht von selbst aus deinem Plan. ${c.touch ? 'Ein Finger dreht, zwei Finger zoomen und verschieben.' : 'Ziehen dreht, rechts ziehen verschiebt, das Mausrad zoomt.'}`,
  },
  {
    id: 'realistic',
    icon: 'sun',
    title: 'Planung oder Realistisch',
    targets: ['render-mode'],
    view: '3d',
    text: '„Realistisch“ zeigt echte Materialien, Sonne und Schatten. Im Zahnrad daneben stellst du Datum, Tageszeit, Lampen und Qualität ein.',
  },
  {
    id: 'walk',
    icon: 'walk',
    title: 'Durchs Haus laufen',
    targets: ['walk'],
    view: '3d',
    text: (c) =>
      c.touch
        ? 'Im Haus läufst du mit dem Joystick und schaust dich durch Wischen um. Die Taste rechts öffnet Türen, Garagentore und in „Realistisch“ auch Fenster. Mit × beendest du die Begehung.'
        : 'Im Haus läufst du mit W A S D und schaust dich mit der Maus um. F öffnet Türen, Garagentore und in „Realistisch“ auch Fenster. Esc beendet die Begehung.',
  },
  {
    id: 'photo',
    icon: 'photo',
    title: 'Fotos vom Entwurf',
    targets: ['photo'],
    view: '3d',
    text: 'Die Kamera speichert ein Foto der Ansicht in bester Qualität – am schönsten in der Darstellung „Realistisch“.',
  },
  {
    id: 'save',
    icon: 'save',
    title: 'Speichern und Exportieren',
    targets: ['save', 'menu'],
    text: 'Dein Plan wird automatisch im Browser gesichert. „Speichern“ erstellt zusätzlich eine Datei. Im Menü unter „Exportieren“ gibt es Bild, PDF oder 3D-Modell.',
  },
  {
    id: 'done',
    icon: 'check',
    title: 'Geschafft!',
    text: 'Jetzt kennst du das Wichtigste. Tour und Ansicht (Klassisch oder Arbeitsbereiche) findest du jederzeit unter Menü › Einstellungen. Viel Spaß beim Planen!',
  },
];

const shared = (id: string): TourStep => {
  const found = TOUR_STEPS.find((entry) => entry.id === id);
  if (!found) throw new Error(`Tour step ${id} missing`);
  return found;
};

/**
 * The tour for the layout "Arbeitsbereiche": the same app, explained area by area (Bauen, Einrichten, Garten,
 * Grundstück). Steps that look the same in both layouts (menu, views, 3D …) are shared.
 */
export const AREA_TOUR_STEPS: readonly TourStep[] = [
  shared('intro'),
  shared('menu'),
  shared('views'),
  {
    id: 'areas',
    icon: 'select',
    title: 'Vier Arbeitsbereiche',
    targets: ['areas'],
    view: 'plan',
    area: 'build',
    text: (c) =>
      `Bauen, Einrichten, Garten und Grundstück. Jeder Bereich zeigt nur seine Werkzeuge${c.compact ? ' oben im Plan' : ' links'} und im Panel nur, was dazugehört. Gewechselt wird mit einem ${c.touch ? 'Tipp' : 'Klick'}.`,
  },
  {
    id: 'wall',
    icon: 'wall',
    title: 'Bauen: Wände',
    targets: ['tool-wall'],
    tool: 'wall',
    view: 'plan',
    area: 'build',
    text: (c) =>
      `${click(c)} die Ecken nacheinander, ein ${c.touch ? 'Tipp' : 'Klick'} auf den ersten Punkt schließt den Raum. ` +
      `Beenden mit „Fertig“${c.touch ? ' oder langem Drücken' : ', Doppelklick oder Rechtsklick'}.`,
  },
  { ...shared('tool-options'), area: 'build' },
  {
    id: 'openings',
    icon: 'door',
    title: 'Bauen: Türen und Fenster',
    targets: ['tool-door'],
    tool: 'door',
    view: 'plan',
    area: 'build',
    text: (c) => `${click(c)} auf eine Wand. Die Tür öffnet zur Seite, auf der du ${tap(c)}. Bei Fenstern wählst du oben die Größe und nach dem Einsetzen unter „Fensterart“ die beweglichen Flügel.`,
  },
  {
    id: 'stairs',
    icon: 'stairs',
    title: 'Bauen: Treppen',
    targets: ['tool-stairs', 'panel'],
    tool: 'stairs',
    view: 'plan',
    area: 'build',
    text: 'Gerade, L-Form oder Wendeltreppe wählen und in den Plan setzen. Die Deckenöffnung entsteht von selbst, das Geländer wählst du im Panel.',
  },
  { ...ROOF_STEP, targets: ['roof', 'tool-roof', 'panel'], area: 'build', text: '„Dach“ zeigt das oberste Geschoss mit den Einstellungen fürs Dach: Form, Neigung und Ziegel. Darunter belegst du die Dachflächen mit Solarmodulen und siehst den Ertrag.' },
  { ...shared('floors'), area: 'build' },
  {
    id: 'furniture',
    icon: 'sofa',
    title: 'Einrichten: Möbel',
    targets: ['catalog', 'panel', 'tool-furniture'],
    tool: 'furniture',
    view: 'plan',
    area: 'furnish',
    text: (c) =>
      c.touch
        ? 'Rund 125 Möbel bis hin zum Auto. Antippen setzt ein Möbel in die Mitte des Plans, danach verschieben, drehen und Größe ändern.'
        : 'Rund 125 Möbel bis hin zum Auto, links immer griffbereit. Wählen, in den Plan klicken, dann verschieben, am runden Griff drehen (R) und an den Ecken die Größe ändern.',
  },
  {
    id: 'rooms',
    icon: 'palette',
    title: 'Einrichten: Böden und Farben',
    targets: ['panel'],
    tool: 'select',
    view: 'plan',
    area: 'furnish',
    selectRoom: true,
    text: (c) =>
      `Räume entstehen von selbst, sobald Wände eine Fläche umschließen. ${click(c)} einen Raum an: Hier wählst du Name, Boden, Wände und Decke.${c.compact ? ' Antippen klappt das Panel auf.' : ''}`,
  },
  shared('undo'),
  {
    id: 'site',
    icon: 'garden',
    title: 'Garten',
    targets: ['area-tools', 'toolrail'],
    tool: 'site',
    view: 'plan',
    area: 'garden',
    text: (c) =>
      `„Fläche“ zeichnet Rasen, Terrasse, Weg, Kies, Beet oder Teich: Art oben wählen und die Ecken ${c.touch ? 'antippen' : 'anklicken'}. Dazu gibt es Hecken, Pflanzen und Gartenmöbel. Höhenpunkte für einen Hang setzt du unter „Grundstück“.`,
  },
  {
    ...shared('plot'),
    area: 'plot',
    text:
      'Unter „Grundstück“ lädst du im Online-Modus dein Grundstück per Adresse oder Flurstück vom Land Hessen, platzierst das Haus darauf und holst Umgebung und Luftbild. Mit „Höhe“ setzt du Höhenpunkte für ein Gelände mit Hang. ' +
      'Dieses Beispiel ist erfunden und kommt nicht aus dem Internet.',
  },
  shared('view3d'),
  shared('realistic'),
  shared('walk'),
  shared('photo'),
  shared('save'),
  shared('done'),
];

/** The tour that fits the layout the user works with. */
export const tourStepsFor = (layout: UiLayout): readonly TourStep[] => (layout === 'areas' ? AREA_TOUR_STEPS : TOUR_STEPS);

export const stepText = (step: TourStep, context: TourContext): string =>
  typeof step.text === 'function' ? step.text(context) : step.text;

/** What the tour changed and has to put back at the end. */
export interface TourSession {
  /** The steps of this tour (they depend on the layout). */
  readonly steps: readonly TourStep[];
  /** The plan was empty and the sample house was opened for the tour. */
  readonly loadedSample: boolean;
  readonly previousTool: ToolId;
  readonly previousView: ViewMode;
}

/** Starts the tour: an empty plan is replaced by the sample house, so there is something to see. */
export function beginTour(services: EditorServices): TourSession {
  const { tool, viewMode, layout } = services.editor.get();
  const loadedSample = !hasContent(services.project.project);
  if (loadedSample) loadSample(services);
  return { steps: tourStepsFor(layout), loadedSample, previousTool: tool, previousView: viewMode };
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
  // "Arbeitsbereiche": first the area, so its tools are on screen
  if (step.area && editor.get().layout === 'areas') enterArea(services, step.area);
  const state = editor.get();
  const patch: Parameters<typeof editor.set>[0] = {};
  if (step.tool && state.tool !== step.tool) Object.assign(patch, { tool: step.tool, placingItemId: null });
  // The garden step draws areas: height points left over from before would take the tool to the plot
  if (step.tool === 'site' && state.siteKind === 'height') Object.assign(patch, { siteKind: 'lawn' });
  const view = viewForStep(step.view, state.viewMode, compact);
  if (view !== state.viewMode) Object.assign(patch, { viewMode: view });
  if (step.showRoof) {
    const top = floorsBottomUpOf(project.project).at(-1);
    if (top && state.activeFloorId !== top.id) Object.assign(patch, { activeFloorId: top.id });
    if (state.selectedIds.length > 0) Object.assign(patch, { selectedIds: [] });
    Object.assign(patch, { panelFocus: 'roof' });
  } else if (step.showPlot) {
    const ground = floorsBottomUpOf(project.project)[0];
    if (ground && state.activeFloorId !== ground.id) Object.assign(patch, { activeFloorId: ground.id });
    if (state.selectedIds.length > 0) Object.assign(patch, { selectedIds: [] });
  } else if (step.selectRoom) {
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
  // Zoom out so the whole plot with its orange boundary is in view (on phones it is larger than the screen)
  if (step.showPlot) showPlot(services);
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
  if (emptyPlan && session.loadedSample) newNamedProject(services, DEFAULT_HOUSE_NAME);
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

/** Name of the tour target that is not an element but the selected room in the plan. */
export const SELECTED_ROOM_TARGET = 'selected-room';

/** Screen rectangle of the selected room in the plan; `canvas` is the plan canvas on screen. */
export function selectedRoomRect(services: EditorServices, canvas: Rect): Rect | null {
  const { selectedIds, activeFloorId, view } = services.editor.get();
  const floor = services.project.project.floors.find((f) => f.id === activeFloorId);
  const room = floor?.rooms.find((r) => selectedIds.includes(r.id));
  if (!room || room.polygon.length === 0 || canvas.width === 0) return null;
  const points = room.polygon.map((point) => worldToScreen(view, point));
  const left = Math.max(0, Math.min(...points.map((p) => p.x)));
  const top = Math.max(0, Math.min(...points.map((p) => p.y)));
  const right = Math.min(canvas.width, Math.max(...points.map((p) => p.x)));
  const bottom = Math.min(canvas.height, Math.max(...points.map((p) => p.y)));
  if (right - left < 8 || bottom - top < 8) return null;
  return { left: canvas.left + left, top: canvas.top + top, width: right - left, height: bottom - top };
}

/** Part of a rectangle that is on screen (the phone sheet, for example, reaches below the bottom edge). */
export function visiblePart(rect: Rect, viewport: Size): Rect | null {
  const left = Math.max(0, rect.left);
  const top = Math.max(0, rect.top);
  const right = Math.min(viewport.width, rect.left + rect.width);
  const bottom = Math.min(viewport.height, rect.top + rect.height);
  if (right - left < 4 || bottom - top < 4) return null;
  return { left, top, width: right - left, height: bottom - top };
}

/** Where the card goes, how tall it may be (its text scrolls beyond that) and what stays highlighted. */
export interface CardPlacement {
  readonly left: number;
  readonly top: number;
  readonly maxHeight: number;
  /** The highlighted area: the target, or for a very big target the part the card leaves free. */
  readonly spot: Rect | null;
}

/** Below this much free room the card would be too cramped next to the target. */
export const MIN_CARD_HEIGHT = 170;
/** A target that leaves no room: the card docks at an edge and takes at most this share of the height. */
const DOCK_SHARE = 0.42;
/** Docking at the side needs at least this much width left for the highlighted part. */
const MIN_SPOT_WIDTH = 240;

/**
 * Position of the tour card. The card never covers the highlighted element: it goes below or above it,
 * beside it on wide screens, or – if it is too tall for the free room – into the larger free room with a
 * scrolling text. Only an element that fills nearly the whole screen (the plan, the 3D view) leaves no room;
 * then the card docks at the edge away from the element's middle and the highlight shrinks to the part
 * that stays visible. `card` is the card's natural size (before any height limit).
 */
export function placeTourCard(target: Rect | null, card: Size, viewport: Size): CardPlacement {
  const available = Math.max(0, viewport.height - 2 * MARGIN);
  const maxLeft = Math.max(MARGIN, viewport.width - card.width - MARGIN);
  const height = Math.min(card.height, available);
  if (!target) {
    return {
      left: clamp((viewport.width - card.width) / 2, MARGIN, maxLeft),
      top: clamp((viewport.height - height) / 2, MARGIN, viewport.height - height - MARGIN),
      maxHeight: available,
      spot: null,
    };
  }

  const bottom = target.top + target.height;
  const right = target.left + target.width;
  const alignedLeft = clamp(target.left + target.width / 2 - card.width / 2, MARGIN, maxLeft);
  const alignedTop = clamp(target.top + target.height / 2 - height / 2, MARGIN, Math.max(MARGIN, viewport.height - height - MARGIN));
  const below = viewport.height - MARGIN - (bottom + GAP);
  const above = target.top - GAP - MARGIN;
  const rightRoom = viewport.width - MARGIN - (right + GAP);
  const leftRoom = target.left - GAP - MARGIN;

  if (card.height <= below) return { left: alignedLeft, top: bottom + GAP, maxHeight: below, spot: target };
  if (card.height <= above) return { left: alignedLeft, top: target.top - GAP - card.height, maxHeight: above, spot: target };
  if (card.width <= rightRoom) return { left: right + GAP, top: alignedTop, maxHeight: available, spot: target };
  if (card.width <= leftRoom) return { left: target.left - GAP - card.width, top: alignedTop, maxHeight: available, spot: target };

  // Too tall for either side: use the larger one and let the text scroll
  const room = Math.max(above, below);
  if (room >= MIN_CARD_HEIGHT) {
    return below >= above
      ? { left: alignedLeft, top: bottom + GAP, maxHeight: below, spot: target }
      : { left: alignedLeft, top: target.top - GAP - room, maxHeight: room, spot: target };
  }

  // The target fills the screen: dock the card at an edge away from its middle and highlight the rest.
  // Wide screens (phones held sideways, PCs) dock at the side, so the card keeps its full height.
  if (viewport.width - card.width - 2 * MARGIN >= MIN_SPOT_WIDTH) {
    const atRight = target.left + target.width / 2 <= viewport.width / 2;
    const cardLeft = atRight ? viewport.width - MARGIN - card.width : MARGIN;
    const spotLeft = atRight ? target.left : Math.max(target.left, cardLeft + card.width + GAP / 2);
    const spotRight = atRight ? Math.min(right, cardLeft - GAP / 2) : right;
    const spot = spotRight - spotLeft >= 40 ? { left: spotLeft, top: target.top, width: spotRight - spotLeft, height: target.height } : null;
    return { left: cardLeft, top: alignedTop, maxHeight: available, spot };
  }
  const docked = Math.min(card.height, Math.round(viewport.height * DOCK_SHARE));
  const atTop = target.top + target.height / 2 >= viewport.height / 2;
  const cardTop = atTop ? MARGIN : viewport.height - MARGIN - docked;
  const spotTop = atTop ? Math.max(target.top, cardTop + docked + GAP / 2) : target.top;
  const spotBottom = atTop ? bottom : Math.min(bottom, cardTop - GAP / 2);
  const spot = spotBottom - spotTop >= 40 ? { left: target.left, top: spotTop, width: target.width, height: spotBottom - spotTop } : null;
  return { left: alignedLeft, top: cardTop, maxHeight: docked, spot };
}

// ------------------------------------------------------------------ highlight frame and safe areas

/** Space taken by the notch, the status bar or the home bar at each edge (CSS env(safe-area-inset-*)). */
export interface Insets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** Room around the target inside the frame. */
export const SPOT_PADDING = 6;
/** Distance of the frame from the screen edge (and from notch / home bar), so it is never cut off. */
export const SPOT_EDGE = 4;

/**
 * The highlight frame around a target: a little larger than the target, but always completely inside the
 * visible screen – a button at the very edge (the house top left, the tool bar at the bottom) gets a frame
 * that stops a few pixels before the edge instead of running off it.
 */
export function highlightFrame(target: Rect, viewport: Size, insets: Insets = NO_INSETS): Rect | null {
  const minLeft = insets.left + SPOT_EDGE;
  const minTop = insets.top + SPOT_EDGE;
  const maxRight = viewport.width - insets.right - SPOT_EDGE;
  const maxBottom = viewport.height - insets.bottom - SPOT_EDGE;
  const left = Math.max(minLeft, target.left - SPOT_PADDING);
  const top = Math.max(minTop, target.top - SPOT_PADDING);
  const right = Math.min(maxRight, target.left + target.width + SPOT_PADDING);
  const bottom = Math.min(maxBottom, target.top + target.height + SPOT_PADDING);
  if (right - left < 8 || bottom - top < 8) return null;
  return { left, top, width: right - left, height: bottom - top };
}

/** placeTourCard within the safe area: the card never goes under the notch, the status bar or the home bar. */
export function placeTourCardSafe(target: Rect | null, card: Size, viewport: Size, insets: Insets = NO_INSETS): CardPlacement {
  const inner = { width: viewport.width - insets.left - insets.right, height: viewport.height - insets.top - insets.bottom };
  const shift = (rect: Rect, dx: number, dy: number): Rect => ({ ...rect, left: rect.left + dx, top: rect.top + dy });
  const placement = placeTourCard(target && shift(target, -insets.left, -insets.top), card, inner);
  return {
    left: placement.left + insets.left,
    top: placement.top + insets.top,
    maxHeight: placement.maxHeight,
    spot: placement.spot && shift(placement.spot, insets.left, insets.top),
  };
}
