import type { ReactNode } from 'react';
import type { OpeningSize } from '../model/factory';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon } from './icons';
import { SITE_TOOL_KINDS } from '../editor2d/renderer';

const THICKNESS_PRESETS = [11.5, 17.5, 24, 30, 36.5];
const WALL_HEIGHTS = [220, 250, 265, 275, 300];
const DOOR_WIDTHS = [63.5, 76, 88.5, 101, 113.5, 126];
const DOOR_HEIGHTS = [201, 213.5];
const WINDOW_WIDTHS = [51, 76, 88.5, 101, 126, 151, 176, 201, 251];
const WINDOW_HEIGHTS = [51, 76, 101, 126, 138.5, 151, 201, 226];
const SILL_HEIGHTS = [0, 45, 60, 80, 90, 100, 120];
const GRID_SIZES = [1, 5, 10, 25, 50, 100];
const ANGLE_STEPS = [
  { value: 15, label: '15°' },
  { value: 45, label: '45°' },
  { value: 90, label: '90°' },
  { value: 0, label: 'frei' },
];

const cm = (value: number) => `${String(value).replace('.', ',')} cm`;
/** Presets plus the current value, if that is not one of them. */
const withCurrent = (presets: readonly number[], current: number) =>
  presets.includes(current) ? presets : [...presets, current].sort((a, b) => a - b);

function Choice({
  label,
  title,
  value,
  options,
  onChange,
}: {
  label: string;
  title: string;
  value: number;
  options: ReadonlyArray<{ value: number; label: string }>;
  onChange: (value: number) => void;
}) {
  return (
    <label className="choice" title={title}>
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

const sizes = (presets: readonly number[], current: number) =>
  withCurrent(presets, current).map((value) => ({ value, label: cm(value) }));

/** Settings of the active tool plus snapping, shown as a floating bar above the plan. */
export function ToolOptions() {
  const { editor } = useServices();
  const tool = useStore(editor, (s) => s.tool);
  const snap = useStore(editor, (s) => s.snap);
  const wall = useStore(editor, (s) => s.wallDefaults);
  const door = useStore(editor, (s) => s.doorDefaults);
  const window_ = useStore(editor, (s) => s.windowDefaults);
  const showDimensions = useStore(editor, (s) => s.showDimensions);
  const siteKind = useStore(editor, (s) => s.siteKind);

  const setDoor = (values: Partial<OpeningSize>) => editor.set({ doorDefaults: { ...door, ...values } });
  const setWindow = (values: Partial<OpeningSize>) => editor.set({ windowDefaults: { ...window_, ...values } });

  let toolSettings: ReactNode = null;
  if (tool === 'wall') {
    toolSettings = (
      <>
        <Choice label="Dicke" title="Dicke neuer Wände" value={wall.thickness} options={sizes(THICKNESS_PRESETS, wall.thickness)} onChange={(thickness) => editor.set({ wallDefaults: { ...wall, thickness } })} />
        <Choice label="Höhe" title="Höhe neuer Wände" value={wall.height} options={sizes(WALL_HEIGHTS, wall.height)} onChange={(height) => editor.set({ wallDefaults: { ...wall, height } })} />
      </>
    );
  } else if (tool === 'door') {
    toolSettings = (
      <>
        <Choice label="Breite" title="Breite der Türöffnung" value={door.width} options={sizes(DOOR_WIDTHS, door.width)} onChange={(width) => setDoor({ width })} />
        <Choice label="Höhe" title="Höhe der Türöffnung" value={door.height} options={sizes(DOOR_HEIGHTS, door.height)} onChange={(height) => setDoor({ height })} />
      </>
    );
  } else if (tool === 'site') {
    toolSettings = (
      <>
      <div className="site-kinds" role="radiogroup" aria-label="Was zeichnen">
        {SITE_TOOL_KINDS.map((kind) => (
          <button
            key={kind.id}
            role="radio"
            aria-checked={siteKind === kind.id}
            className={`site-kind${siteKind === kind.id ? ' on' : ''}`}
            onClick={() => editor.set({ siteKind: kind.id })}
            title={kind.id === 'hedge' ? 'Hecke entlang einer Linie ziehen: Punkte nacheinander setzen' : kind.id === 'height' ? 'Höhenpunkt setzen: Gelände mit Hang – die Höhe danach im Seitenpanel eintragen' : `${kind.name} zeichnen`}
          >
            <span className="swatch" style={{ background: kind.color }} aria-hidden="true" />
            {kind.name}
          </button>
        ))}
      </div>
      <button
        className="site-kind"
        onClick={() => editor.set({ tool: 'furniture', catalogCategory: 'outdoor', placingItemId: null })}
        title="Bäume, Sträucher, Gartenmöbel und Gartengeräte aus dem Katalog einfügen"
      >
        <Icon name="garden" />
        Pflanzen & Gartenmöbel
      </button>
      </>
    );
  } else if (tool === 'window') {
    toolSettings = (
      <>
        <Choice label="Breite" title="Breite des Fensters" value={window_.width} options={sizes(WINDOW_WIDTHS, window_.width)} onChange={(width) => setWindow({ width })} />
        <Choice label="Höhe" title="Höhe des Fensters" value={window_.height} options={sizes(WINDOW_HEIGHTS, window_.height)} onChange={(height) => setWindow({ height })} />
        <Choice label="Über Boden" title="Abstand der Fensterunterkante zum Boden (Brüstungshöhe)" value={window_.sillHeight} options={sizes(SILL_HEIGHTS, window_.sillHeight)} onChange={(sillHeight) => setWindow({ sillHeight })} />
      </>
    );
  }

  return (
    <div className="tool-options" data-tour="tool-options" role="toolbar" aria-label="Werkzeug-Einstellungen">
      {toolSettings}
      {toolSettings && <span className="divider" />}
      <button
        className={`toggle${snap.enabled ? ' on' : ''}`}
        aria-pressed={snap.enabled}
        onClick={() => editor.set({ snap: { ...snap, enabled: !snap.enabled } })}
        title="Magnet: Punkte springen auf Raster, Wandenden und Winkel (Shift halten = kurz aus)"
      >
        <Icon name="magnet" />
        <span>Magnet</span>
      </button>
      {snap.enabled && (
        <>
          <Choice label="Raster" title="Punkte und Längen springen auf dieses Maß" value={snap.gridSize} options={GRID_SIZES.map((value) => ({ value, label: cm(value) }))} onChange={(gridSize) => editor.set({ snap: { ...snap, gridSize } })} />
          <Choice label="Winkel" title="Wände springen auf diese Winkelschritte" value={snap.angleStep} options={ANGLE_STEPS} onChange={(angleStep) => editor.set({ snap: { ...snap, angleStep } })} />
        </>
      )}
      <button
        className={`toggle${showDimensions ? ' on' : ''}`}
        aria-pressed={showDimensions}
        onClick={() => editor.set({ showDimensions: !showDimensions })}
        title="Wandlängen im Plan anzeigen"
      >
        <Icon name="ruler" />
        <span>Maße</span>
      </button>
    </div>
  );
}
