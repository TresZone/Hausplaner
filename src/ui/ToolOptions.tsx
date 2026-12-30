import { LINE_ITEMS, lineItem } from '../catalog/items/exterior';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { OpeningSize } from '../model/factory';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon } from './icons';
import { SITE_KINDS } from '../editor2d/renderer';
import type { SiteAreaKind } from '../model/types';
import { openCatalog } from './workAreas';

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
  const services = useServices();
  const { editor } = services;
  const tool = useStore(editor, (s) => s.tool);
  const wall = useStore(editor, (s) => s.wallDefaults);
  const door = useStore(editor, (s) => s.doorDefaults);
  const window_ = useStore(editor, (s) => s.windowDefaults);
  const siteKind = useStore(editor, (s) => s.siteKind);
  const lineItemId = useStore(editor, (s) => s.lineItemId);
  // "Arbeitsbereiche": height points belong to the plot area, so the garden's bar leaves them out
  const areas = useStore(editor, (s) => s.layout === 'areas');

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
  } else if (tool === 'site' && !(areas && siteKind === 'height')) {
    const area = SITE_KINDS.find((kind) => kind.id === siteKind);
    toolSettings = (
      <div className="site-kinds" role="group" aria-label="Was zeichnen">
        <label className={`choice site-area${area ? ' on' : ''}`} title="Fläche zeichnen: Ecken nacheinander setzen">
          <span className="swatch" style={{ background: (area ?? SITE_KINDS[0]!).color }} aria-hidden="true" />
          <span className="site-area-label">Fläche</span>
          <select
            value={area ? area.id : ''}
            onChange={(e) => editor.set({ siteKind: e.target.value as SiteAreaKind })}
            onFocus={() => !area && editor.set({ siteKind: SITE_KINDS[0]!.id })}
            aria-label="Art der Fläche"
          >
            {!area && <option value="">wählen …</option>}
            {SITE_KINDS.map((kind) => (
              <option key={kind.id} value={kind.id}>
                {kind.name}
              </option>
            ))}
          </select>
        </label>
        <label className={`choice site-area${siteKind === 'hedge' ? ' on' : ''}`} title="Hecke, Zaun oder Mauer entlang einer Linie ziehen: Punkte nacheinander setzen">
          <span className="swatch" style={{ background: lineItem(lineItemId).color }} aria-hidden="true" />
          <span className="site-area-label">Hecke/Zaun</span>
          <select
            value={siteKind === 'hedge' ? lineItemId : ''}
            onChange={(e) => editor.set({ siteKind: 'hedge', lineItemId: e.target.value })}
            onFocus={() => siteKind !== 'hedge' && editor.set({ siteKind: 'hedge' })}
            aria-label="Hecke, Zaun oder Mauer"
          >
            {siteKind !== 'hedge' && <option value="">wählen …</option>}
            {LINE_ITEMS.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
        {!areas && (
          <button
            aria-pressed={siteKind === 'height'}
            className={`site-kind${siteKind === 'height' ? ' on' : ''}`}
            onClick={() => editor.set({ siteKind: 'height' })}
            title="Höhenpunkt setzen: Gelände mit Hang – die Höhe danach im Seitenpanel eintragen"
          >
            <span className="swatch" style={{ background: '#8d6b3c' }} aria-hidden="true" />
            <span className="label-long">Höhenpunkt</span>
            <span className="label-short">Höhe</span>
          </button>
        )}
        <button
          className="site-kind"
          onClick={() => openCatalog(services, 'garden')}
          title="Pflanzen, Gartenmöbel, Zäune, Gartenhäuser und Geräte aus dem Katalog einfügen"
        >
          <Icon name="garden" />
          <span className="label-long">Pflanzen & Möbel</span>
          <span className="label-short">Pflanzen</span>
        </button>
      </div>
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

  // Tools without settings get no bar: the plan keeps the room (the magnet sits at the zoom buttons)
  if (!toolSettings) return null;
  return (
    <div className="tool-options" data-tour="tool-options" role="toolbar" aria-label="Werkzeug-Einstellungen">
      {toolSettings}
    </div>
  );
}

/**
 * "Magnet" with its settings in a small menu: on/off, grid, angle steps and the dimensions in the plan. One
 * button instead of a row of fields, so the bar keeps room for the settings of the tool.
 */
export function SnapMenu() {
  const { editor } = useServices();
  const snap = useStore(editor, (s) => s.snap);
  const showDimensions = useStore(editor, (s) => s.showDimensions);
  const [anchor, setAnchor] = useState<{ bottom: number; right: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!anchor) return;
    const close = (event: Event) => {
      const target = event.target as Node | null;
      if (target && (menu.current?.contains(target) || button.current?.contains(target))) return;
      setAnchor(null);
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setAnchor(null);
    window.addEventListener('pointerdown', close);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [anchor]);

  const toggleMenu = () => {
    if (anchor) return setAnchor(null);
    // Opens to the left of the button, its lower edge level with the button's
    const rect = button.current?.getBoundingClientRect();
    if (rect) setAnchor({ bottom: Math.max(8, window.innerHeight - rect.bottom), right: Math.max(8, window.innerWidth - rect.left + 8) });
  };
  const summary = snap.enabled
    ? `${cm(snap.gridSize)} · ${snap.angleStep === 0 ? 'Winkel frei' : `${snap.angleStep}°`}`
    : 'aus';

  return (
    <>
      <button
        ref={button}
        className={`icon-button snap-button${snap.enabled ? ' on' : ''}`}
        data-tour="snap"
        aria-expanded={anchor !== null}
        aria-haspopup="dialog"
        aria-label={`Magnet und Maße (${summary})`}
        onClick={toggleMenu}
        title={`Magnet: Punkte springen auf Raster, Wandenden und Winkel (${summary}; Shift halten = kurz aus)`}
      >
        <Icon name="magnet" />
      </button>
      {anchor && (
        <div ref={menu} className="snap-menu" role="dialog" aria-label="Magnet und Maße" style={{ bottom: anchor.bottom, right: anchor.right }}>
          <button
            className={`snap-switch${snap.enabled ? ' on' : ''}`}
            role="switch"
            aria-checked={snap.enabled}
            onClick={() => editor.set({ snap: { ...snap, enabled: !snap.enabled } })}
          >
            <Icon name="magnet" />
            <span>Magnet</span>
            <span className="switch" aria-hidden="true" />
          </button>
          <Choice label="Raster" title="Punkte und Längen springen auf dieses Maß" value={snap.gridSize} options={GRID_SIZES.map((value) => ({ value, label: cm(value) }))} onChange={(gridSize) => editor.set({ snap: { ...snap, gridSize, enabled: true } })} />
          <Choice label="Winkel" title="Wände springen auf diese Winkelschritte" value={snap.angleStep} options={ANGLE_STEPS} onChange={(angleStep) => editor.set({ snap: { ...snap, angleStep, enabled: true } })} />
          <button
            className={`snap-switch${showDimensions ? ' on' : ''}`}
            role="switch"
            aria-checked={showDimensions}
            onClick={() => editor.set({ showDimensions: !showDimensions })}
            title="Wandlängen im Plan anzeigen"
          >
            <Icon name="ruler" />
            <span>Maße im Plan</span>
            <span className="switch" aria-hidden="true" />
          </button>
          <p className="note">Shift halten schaltet den Magnet kurz aus.</p>
        </div>
      )}
    </>
  );
}
