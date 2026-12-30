import { useState, useEffect } from 'react';
import { channels, channelsFor, defaultCove, floatingBeds, lightKeys, lightWhite } from '../catalog/accents';
import { activeFloor, type EditorServices, toggleRoomSpots } from '../editor2d/actions';
import { spotsInRoom } from '../model/roomSpots';
import { SwitchRow } from './Info';
import { changeCove, changeLeds } from '../editor2d/finishes';
import type { LedSetting, PlacedObject, Room } from '../model/types';
import { PanelGroup } from './PanelGroup';
import { CustomColor } from './FurnitureDesignPicker';

function Slider({
  label,
  value,
  min,
  max,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  onChange: (n: number) => void;
}) {
  const [v, set] = useState(value);
  useEffect(() => set(value), [value]);
  const commit = (next: number) => {
    if (next !== value) onChange(next);
  };
  return (
    <label className="led-slider">
      <span>
        {label}
        <output>
          {v} {unit}
        </output>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        value={v}
        aria-label={label}
        onChange={(e) => set(+e.currentTarget.value)}
        onPointerUp={(e) => commit(+e.currentTarget.value)}
        onKeyUp={(e) => commit(+e.currentTarget.value)}
        onBlur={(e) => commit(+e.currentTarget.value)}
      />
    </label>
  );
}
function LedControls({ value, change }: { value: LedSetting; change: (patch: Partial<LedSetting>) => void }) {
  const { color, power } = value;
  return (
    <div className="led-palette">
      <div className="design-tools">
        <button aria-pressed={color === lightWhite.warm} onClick={() => change({ color: lightWhite.warm })}>
          <i style={{ background: lightWhite.warm }} />
          Warmweiß
        </button>
        <button aria-pressed={color === lightWhite.neutral} onClick={() => change({ color: lightWhite.neutral })}>
          <i style={{ background: lightWhite.neutral }} />
          Neutralweiß
        </button>
      </div>
      <CustomColor key={color} value={color} onCommit={(hex) => change({ color: hex })} />
      <Slider
        label="Lichtstärke"
        unit="%"
        min={0}
        max={200}
        value={Math.round(power * 100)}
        onChange={(n) => change({ power: n / 100 })}
      />
    </div>
  );
}
function Hint() {
  return (
    <small className="led-hint">
      Sichtbar in 3D „Realistisch“ mit eingeschalteten Lampen.
    </small>
  );
}
export function ObjectLights({ services, objects }: { services: EditorServices; objects: readonly PlacedObject[] }) {
  const list = objects.map((o) => ({ o, keys: channelsFor(o.catalogId) }));
  const keys = lightKeys.filter((k) => list.some((r) => r.keys.includes(k)));
  if (!keys.length) return null;
  const count = objects.filter((o) => o.indirect).length;
  return (
    <PanelGroup
      id="indirect"
      title="Indirektes Licht"
      icon="lamp"
      summary={count ? count + ' aktiv' : keys.includes('strip') ? 'Standard' : 'Aus'}
    >
      <div className="design-picker">
        {keys.map((k) => {
          const targets = list.filter((r) => r.keys.includes(k)).map((r) => r.o);
          const active = targets.filter((o) => o.indirect?.[k]);
          const first = active[0]?.indirect?.[k];
          const mixed =
            active.length > 0 &&
            (active.length !== targets.length ||
              active.some((o) => o.indirect![k]!.color !== first?.color || o.indirect![k]!.power !== first?.power));
          const title =
            k === 'base' && targets.every((o) => floatingBeds.has(o.catalogId))
              ? 'Schwebendes Bett'
              : k === 'strip'
                ? 'Lichtband anpassen'
                : channels[k];
          const edit = (patch: Partial<LedSetting> | null) => changeLeds(services, targets, k, patch);
          return (
            <div key={k}>
              <label className="led-switch">
                <input
                  type="checkbox"
                  checked={active.length === targets.length}
                  ref={(e) => {
                    if (e) e.indeterminate = active.length > 0 && active.length < targets.length;
                  }}
                  onChange={(e) => edit(e.target.checked ? {} : null)}
                />
                {title}
                {targets.length > 1 && <small> ({targets.length})</small>}
              </label>
              {mixed && <span className="design-status">Gemischt · Änderungen für alle {targets.length}</span>}
              {first && <LedControls value={first} change={edit} />}
            </div>
          );
        })}
        <Hint />
      </div>
    </PanelGroup>
  );
}
export function RoomLights({ services, room }: { services: EditorServices; room: Room }) {
  const v = room.cove;
  const edit = (patch: Partial<typeof defaultCove>) => changeCove(services, room.id, { ...(v ?? defaultCove), ...patch });
  return (
    <PanelGroup id="ceiling-light" title="Lichtvoute" icon="lamp" summary={v ? v.drop + ' cm abgehängt' : 'Aus'}>
      <div className="design-picker">
        <label className="led-switch">
          <input
            type="checkbox"
            checked={!!v}
            onChange={(e) => changeCove(services, room.id, e.target.checked ? defaultCove : undefined)}
          />
          Abgehängte Decke
        </label>
        {v && (
          <>
            <Slider label="Abhängung" min={8} max={35} value={v.drop} unit="cm" onChange={(drop) => edit({ drop })} />
            <Slider label="Wandabstand" min={8} max={45} value={v.gap} unit="cm" onChange={(gap) => edit({ gap })} />
            <LedControls value={v} change={edit} />
            <Hint />
          </>
        )}
      </div>
    </PanelGroup>
  );
}

/** Recessed spots spread over the whole ceiling with one tap; each row can be moved like any lamp afterwards. */
export function RoomSpots({ services, room }: { services: EditorServices; room: Room }) {
  const spots = spotsInRoom(activeFloor(services), room).length > 0;
  return (
    <SwitchRow
      title="Einbaustrahler"
      on={spots}
      onChange={() => toggleRoomSpots(services, room.id)}
      info="Verteilt Strahler in gleichmäßigen Reihen an der Decke. Danach kannst du jede Reihe verschieben, verlängern oder heller stellen wie andere Lampen. Einzelne Strahler findest du unter „Beleuchtung“."
    />
  );
}
