import { DEFAULT_MATERIALS } from '../catalog/materials';
import { activeFloor, changeWallPanels, type EditorServices, groundFloor, setPlinth, setRoomStrip } from '../editor2d/actions';
import { type WallSide, wallSideRooms } from '../model/surfaces';
import type { Room, Wall, WallPanel } from '../model/types';
import { commonStrip, facadeSpans, hasStrip, panelRange, roomWallSpans, type WallSpan, type WallStrip, windowField } from '../model/wallPanels';
import { Icon } from './icons';
import { SelectRow, SwitchRow } from './Info';
import { MaterialPicker } from './MaterialPicker';
import { NumberField } from './NumberField';
import { PanelGroup } from './PanelGroup';

/** Fields on walls with a surface of their own (format 23): half-height tiles, the plinth, wood in the facade. */

const INSIDE_GROUPS = ['tiles', 'wood', 'paint', 'plaster'] as const;
const OUTSIDE_GROUPS = ['plaster', 'wood', 'tiles', 'paint'] as const;
const TILES: WallStrip = { materialId: 'tiles-white', height: 120 };
const PLINTH: WallStrip = { materialId: 'plaster-grey', height: 30 };

function StripFields({ title, info, spans, start, groups, onChange }: {
  title: string;
  info: string;
  spans: readonly WallSpan[];
  start: WallStrip;
  groups: typeof INSIDE_GROUPS | typeof OUTSIDE_GROUPS;
  onChange: (strip: WallStrip | null, mergeKey?: string) => void;
}) {
  const strip = commonStrip(spans);
  const on = hasStrip(spans);
  const current = strip ?? start;
  return (
    <>
      <SwitchRow title={title} info={info} on={on} onChange={(next) => onChange(next ? start : null)} />
      {on && (
        <>
          <NumberField label="Höhe" value={strip ? strip.height : null} unit="cm" min={1} onCommit={(height) => onChange({ ...current, height })} />
          <MaterialPicker
            label="Belag"
            value={strip ? strip.materialId : 'mixed'}
            fallbackId={start.materialId}
            groups={groups}
            onChange={(material, mergeKey) => onChange({ ...current, materialId: material ?? start.materialId }, mergeKey)}
          />
        </>
      )}
    </>
  );
}

/** Tiles or panelling around the whole room up to a chosen height. */
export function RoomStrip({ services, room }: { services: EditorServices; room: Room }) {
  const spans = roomWallSpans(activeFloor(services), room);
  if (spans.length === 0) return null;
  return (
    <StripFields
      title="Halbhoch verkleiden"
      info="Fliesen, Holz oder Farbe ringsum bis zu einer Höhe, zum Beispiel im Bad. Für nur eine Wand oder ein Stück davon: Wand auswählen und dort „Wandfelder“ öffnen."
      spans={spans}
      start={TILES}
      groups={INSIDE_GROUPS}
      onChange={(strip, mergeKey) => setRoomStrip(services, room.id, strip, mergeKey)}
    />
  );
}

/** Plinth of the house, only where the house stands on the ground. */
export function HousePlinth({ services }: { services: EditorServices }) {
  const floor = activeFloor(services);
  const spans = facadeSpans(floor);
  if (spans.length === 0 || groundFloor(services.project.project)?.id !== floor.id) return null;
  return (
    <StripFields
      title="Sockel"
      info="Der unterste Streifen der Fassade in einer eigenen Farbe, rings um das Haus."
      spans={spans}
      start={PLINTH}
      groups={OUTSIDE_GROUPS}
      onChange={(strip, mergeKey) => setPlinth(services, strip, mergeKey)}
    />
  );
}

/** All fields of one wall, each with place, size and surface. */
export function WallPanelsGroup({ services, wall }: { services: EditorServices; wall: Wall }) {
  const floor = activeFloor(services);
  const rooms = wallSideRooms(wall, floor.rooms);
  const panels = wall.panels ?? [];
  const sideName = (side: WallSide) => `${side === 'left' ? 'A' : 'B'} · ${rooms[side]?.name ?? 'Außen'}`;
  const outside: WallSide | null = !rooms.left ? 'left' : !rooms.right ? 'right' : null;
  const inside: WallSide = rooms.left ? 'left' : 'right';
  const change = (index: number, values: Partial<WallPanel>, mergeKey?: string) =>
    changeWallPanels(services, wall.id, panels.map((panel, i) => (i === index ? { ...panel, ...values } : panel)), mergeKey);
  const add = (panel: WallPanel) => changeWallPanels(services, wall.id, [...panels, panel]);
  const windows = floor.openings.some((opening) => opening.wallId === wall.id && opening.kind === 'window');
  return (
    <PanelGroup id="wall-panels" icon="grid" title="Wandfelder" summary={panels.length === 0 ? 'Fliesen, Holz, Sockel' : panels.length === 1 ? '1 Feld' : `${panels.length} Felder`}>
      {panels.map((panel, index) => {
        const [from, to] = panelRange(wall, panel);
        const facade = !rooms[panel.side];
        return (
          <fieldset className="wall-panel" key={index}>
            <legend>Feld {index + 1}</legend>
            <MaterialPicker
              label="Belag"
              value={panel.materialId}
              fallbackId={facade ? 'larch-cladding' : TILES.materialId}
              groups={facade ? OUTSIDE_GROUPS : INSIDE_GROUPS}
              onChange={(material, mergeKey) => change(index, { materialId: material ?? (facade ? 'larch-cladding' : TILES.materialId) }, mergeKey)}
            />
            <SelectRow
              title="Seite"
              value={panel.side}
              options={(['left', 'right'] as const).map((side) => ({ value: side, label: sideName(side) }))}
              onChange={(side) => change(index, { side })}
            />
            <div className="field-pair">
              <NumberField label="Unten" value={Math.round(panel.bottom)} unit="cm" min={0} onCommit={(bottom) => change(index, { bottom, top: Math.max(panel.top, bottom + 1) })} />
              <NumberField label="Oben" value={Math.round(panel.top)} unit="cm" min={1} onCommit={(top) => change(index, { top, bottom: Math.min(panel.bottom, top - 1) })} />
              <NumberField label="Von" value={Math.round(from)} unit="cm" min={0} onCommit={(value) => change(index, { from: Math.min(value, to - 1) })} />
              <NumberField label="Bis" value={Math.round(to)} unit="cm" min={1} onCommit={(value) => change(index, { to: Math.max(value, from + 1) })} />
            </div>
            <button className="danger" onClick={() => changeWallPanels(services, wall.id, panels.filter((_, i) => i !== index))}>
              <Icon name="trash" />
              Feld entfernen
            </button>
          </fieldset>
        );
      })}
      <button className="wide-action" onClick={() => add({ side: inside, materialId: rooms[inside] ? TILES.materialId : DEFAULT_MATERIALS.facade, bottom: 0, top: TILES.height })}>
        <Icon name="plus" />
        Halbhohe Fliesen
      </button>
      {outside && (
        <button className="wide-action" onClick={() => add({ side: outside, materialId: 'larch-cladding', ...windowField(wall, floor.openings) })}>
          <Icon name="plus" />
          {windows ? 'Holzfeld an den Fenstern' : 'Holzfeld in der Fassade'}
        </button>
      )}
    </PanelGroup>
  );
}
