import { useEffect, useRef, useState } from 'react';
import { floating } from '../catalog/accents';
import { findCatalogItem } from '../catalog/catalog';
import {
  availableZones,
  detailOptions,
  detailKeys,
  supportsDetail,
  designItem,
  choices,
  collections,
  frontProfile,
  hasProfiles,
  isKitchenUnit,
  isStairItem,
  profiles,
  resolveSample,
  sampleFor,
  samples,
  type StairZone,
  stairZones,
  zoneKeys,
  zones,
  zoneOf,
} from '../catalog/design';
import { CUSTOM_STAIR_ID, customStairItem } from '../catalog/stairs';
import type { CatalogItem } from '../catalog/types';
import { activeFloor, type EditorServices, kitchenSelection, setFurnitureDesign } from '../editor2d/actions';
import type { FurnitureDesign, FurnitureStyle, FurnitureZone, FrontProfile, PlacedObject } from '../model/types';
import { DesignTools } from './DesignTools';
import { Icon } from './icons';
import { PanelGroup } from './PanelGroup';
import './furnitureDesign.css';

const styles = Object.keys(collections) as FurnitureStyle[];
const profileNames = Object.keys(profiles) as FrontProfile[];

function nameOf(design?: FurnitureDesign) {
  if (!design) return 'Original';
  if (!design.style) return 'Individuell';
  return collections[design.style].name + (Object.keys(design).length > 1 ? ' · angepasst' : '');
}

/** The model whose surfaces are offered; a stair made to measure has steel or closed sides, depending on how it is built. */
const modelOf = (object: PlacedObject) =>
  object.catalogId === CUSTOM_STAIR_ID ? customStairItem(object.stair) : findCatalogItem(object.catalogId);

function zoneName(zone: FurnitureZone, item: CatalogItem, kitchen: boolean) {
  if (kitchen) {
    if (zone === 'body') return 'Fronten & Korpus';
    if (zone === 'top') return 'Arbeitsplatte';
    if (zone === 'trim') return 'Griffe & Armaturen';
  }
  if (isStairItem(item) && zone in stairZones) return stairZones[zone as StairZone];
  if (zone === 'accent' && item.id.includes('sofa')) return 'Kissen & Decke';
  if (zone === 'textile' && !item.seats) return 'Stoff';
  return zones[zone].name;
}

/** Side view of three steps: treads on closed sides, or on a steel stringer. */
function StairPalette({ tread, side, steel }: { tread: string; side?: string; steel: string }) {
  return (
    <svg viewBox="0 0 84 44" className="design-image" aria-hidden="true">
      {side ? (
        <path d="M12 40V31h20V21h20V11h20v29z" fill={side} stroke="#17130d" strokeOpacity=".25" />
      ) : (
        <path d="M12 40v-7L58 11h14v6L24 40z" fill={steel} />
      )}
      {[0, 1, 2].map((i) => (
        <rect key={i} x={9 + i * 20} y={28 - i * 10} width="24" height="4" rx="1" fill={tread} stroke="#17130d" strokeOpacity=".3" />
      ))}
    </svg>
  );
}

// Deliberately small, local illustrations. Opening the panel doesn't start
// a second WebGL renderer or request any visit textures on mobile.
function Palette({ item, style }: { item: CatalogItem; style?: FurnitureStyle }) {
  const list = availableZones(item);
  const old = (zone: FurnitureZone) => item.parts.find((p) => zoneOf(item, p) === zone)?.color;
  const get = (zone: FurnitureZone, fallback: string) =>
    style ? resolveSample(sampleFor({ style }, zone, item)!, zone).color : (old(zone) ?? fallback);
  // Stairs have no fabric or appliances, so a style names no colors for them
  if (isStairItem(item)) return <StairPalette tread={get('top', '#c49a6c')} side={list.includes('body') ? get('body', '#ece9e3') : undefined} steel={get('trim', '#2f3236')} />;
  const wood = get(list.includes('upper') && !list.includes('body') ? 'upper' : 'body', '#976442'),
    edge = get('trim', '#6b6053'),
    fabric = get('textile', '#cbb9a5');
  const profile = frontProfile({ style }) ?? (item.id === 'kitchen-island' ? 'fluted' : undefined);
  const appliance = list.includes('appliance') && !list.includes('body');
  const main = appliance ? get('appliance', '#bbc2c4') : !style && item.id === 'kitchen-island' ? '#8d6246' : wood;
  const showCabinet = hasProfiles(item) || appliance;
  return (
    <svg viewBox="0 0 84 44" className="design-image" aria-hidden="true">
      {showCabinet ? (
        <>
          <rect x="11" y="36" width="62" height="4" rx="1" fill="#534c43" />
          <rect x="8" y="8" width="68" height="29" rx="1.5" fill={main} />
          {profile === 'fluted' &&
            !appliance &&
            Array.from({ length: 21 }, (_, i) => (
              <path key={i} d={'M' + (12 + i * 3) + ' 9v27'} stroke="#241c16" opacity=".32" />
            ))}
          <path d="M42 8v29M8 9h68" stroke="#181411" opacity=".4" />
          {profile === 'frame' &&
            !appliance &&
            [12, 46].map((x) => (
              <rect
                key={x}
                x={x}
                y="12"
                width="26"
                height="21"
                rx=".8"
                fill="#000"
                fillOpacity=".06"
                stroke="#000"
                strokeOpacity=".24"
              />
            ))}
          {[33, 47].map((x) => (
            <rect key={x} x={x} y="13" width="3" height="11" rx="1" fill={edge} stroke="#000" strokeOpacity=".2" />
          ))}
          {list.includes('top') && (
            <rect x="5" y="4" width="74" height="5" rx="1" fill={get('top', '#ddd6cc')} stroke="#000" strokeOpacity=".13" />
          )}
          {appliance && <rect x="54" y="12" width="14" height="5" rx="1" fill="#202327" />}
        </>
      ) : (item.id.startsWith('chair') && item.id !== 'chair-wrap') || item.id === 'bar-stool' ? (
        <g stroke={list.includes('body') ? wood : edge} strokeWidth="3" strokeLinejoin="round">
          <path d="M29 24l-3 17m29-17 3 17M33 25v10m18-10v10" />
          <path fill={fabric} d="M27 21h30l3 5H24z" />
          <rect x="26" y="4" width="32" height="13" rx="4" fill={style === 'loft' || style === 'atelier' ? fabric : wood} />
          <path d="M29 15v7m26-7v7" />
        </g>
      ) : list.includes('textile') && item.seats ? (
        <>
          <path stroke={list.includes('body') ? wood : edge} strokeWidth="3" d="M16 33v7m52-7v7" />
          <g fill={fabric} stroke="#21180e" strokeOpacity=".2">
            <rect x="11" y="6" width="62" height="30" rx="7" />
            <rect x="15" y="7" width="26.5" height="17" rx="5" />
            <rect x="42" y="7" width="26.5" height="17" rx="5" />
            <rect x="13" y="24" width="58" height="9" rx="3" />
            <rect x="6" y="16" width="10" height="19" rx="4" />
            <rect x="68" y="16" width="10" height="19" rx="4" />
            {list.includes('accent') && (
              <rect
                x="19"
                y="11"
                width="14"
                height="14"
                rx="3"
                transform="rotate(-12 26 18)"
                fill={get('accent', '#98735a')}
              />
            )}
          </g>
        </>
      ) : list.includes('top') ? (
        <>
          <path d="M14 16l-3 22M69 16l3 22M24 16v17m36-17v17" stroke={list.includes('body') ? wood : edge} strokeWidth="4" />
          <path d="M8 17l9-10h50l9 10v4H8z" fill={get('top', '#c29d70')} stroke="#17130d" strokeOpacity=".2" />
          <path d="M8 19h68" stroke="#000" opacity=".16" strokeWidth="4" />
        </>
      ) : (
        list
          .slice(0, 3)
          .map((z, i, a) => (
            <rect
              key={z}
              x={8 + (i * 68) / a.length}
              y={7}
              width={68 / a.length}
              height="30"
              rx="3"
              fill={get(z, edge)}
              stroke="#000"
              strokeOpacity=".13"
            />
          ))
      )}
    </svg>
  );
}

export function CustomColor({ value, onCommit }: { value: string; onCommit: (color: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [hex, setHex] = useState(value);
  // Native change fires on commit. Avoid creating a new geometry template
  // for every intermediate value while dragging the system color wheel.
  useEffect(() => {
    const input = ref.current!;
    const commit = () => onCommit(input.value);
    input.addEventListener('change', commit);
    return () => input.removeEventListener('change', commit);
  }, [onCommit]);
  return (
    <label className="design-custom">
      <input
        type="color"
        ref={ref}
        defaultValue={value}
        onInput={(e) => setHex(e.currentTarget.value)}
        aria-label="Eigene Farbe"
      />
      <span>Eigene Farbe</span>
      <code>{hex.toUpperCase()}</code>
    </label>
  );
}

export function FurnitureDesignPicker({
  services,
  objects,
}: {
  services: EditorServices;
  objects: readonly PlacedObject[];
}) {
  const [selected, setSelected] = useState<FurnitureZone>();
  const bases = objects.map(modelOf);
  const items = objects.map((o, i) => designItem(bases[i]!, o.design));
  if (!items.length || items.some((item) => !availableZones(item).length)) return null;
  const refs = objects.map((o, i) => ({ item: items[i]!, design: o.design }));
  const ids = objects.map((o) => o.id);
  const item = items.find((i) => hasProfiles(i) && availableZones(i).includes('top')) ?? items[0]!;
  const kitchen = items.every(isKitchenUnit);
  const scope = kitchen ? kitchenSelection(activeFloor(services), objects) : undefined;
  const summary = objects.every((o) => JSON.stringify(o.design) === JSON.stringify(objects[0]!.design))
    ? nameOf(objects[0]!.design)
    : 'Gemischt';
  const options = zoneKeys.filter((z) => items.some((i) => availableZones(i).includes(z)));
  // One steps on the treads of a stair first, in the picker too
  const zone = selected && options.includes(selected) ? selected : isStairItem(item) && options.includes('top') ? 'top' : options[0]!;
  const targets = refs.filter((r) => availableZones(r.item).includes(zone));
  const values = targets.map((r) => sampleFor(r.design, zone, r.item));
  const mixed = values.some((v) => v !== values[0]);
  const value = mixed ? undefined : values[0];
  const current = value ? resolveSample(value, zone) : undefined;
  const baseColor = targets[0]!.item.parts.find((p) => zoneOf(targets[0]!.item, p) === zone)?.color ?? '#dddddd';
  const fronts = refs.filter((r) => hasProfiles(r.item));
  const set = (change: FurnitureDesign, replace = false) => setFurnitureDesign(services, ids, change, replace);
  const original = objects.every((o) => !o.design);
  return (
    <PanelGroup id="furniture-design" icon="palette" title="Design & Farben" summary={summary}>
      <div className="design-picker">
        {scope && scope.ids.length > objects.length && (
          <button className="design-scope" onClick={() => services.editor.set({ selectedIds: scope.ids })}>
            <Icon name="select" size={16} />
            Küche im {scope.inRoom ? 'Raum' : 'Geschoss'} auswählen ({scope.ids.length})
          </button>
        )}
        <DesignTools services={services} objects={objects} />
        <div className="design-styles" role="group" aria-label="Möbeldesign">
          {[undefined, ...styles].map((style) => {
            const name = style ? collections[style].name : 'Original';
            const active = style ? objects.every((o) => o.design?.style === style) : original;
            return (
              <button
                key={name}
                aria-pressed={active}
                onClick={() => set(style ? { style } : {}, true)}
                title={style ? name + ' mit passenden Oberflächen anwenden' : 'Design und eigene Farben zurücksetzen'}
              >
                <Palette item={bases[items.indexOf(item)]!} style={style} />
                <span>{name}</span>
                {active && (
                  <i>
                    <Icon name="check" size={12} />
                  </i>
                )}
              </button>
            );
          })}
        </div>
        {fronts.length > 0 && (
          <div role="group" aria-label="Frontprofil" className="design-profiles">
            {profileNames.map((key) => (
              <button
                key={key}
                aria-pressed={fronts.every((r) => frontProfile(r.design) === key)}
                onClick={() => set({ profile: key })}
              >
                {profiles[key]}
              </button>
            ))}
          </div>
        )}
        {detailKeys.map((k) => {
          const applicable = refs.filter((r, i) => supportsDetail(r.item, k) && !(k === 'legs' && floating(objects[i]!)));
          if (!applicable.length) return null;
          const { values, label } = detailOptions[k];
          const first = applicable[0]!.design?.[k];
          const varied = applicable.some((r) => r.design?.[k] !== first);
          return (
            <label className="design-choice" key={k}>
              <span>
                {label}
                {applicable.length !== refs.length && <small> · {applicable.length}</small>}
              </span>
              <select
                aria-label={label}
                value={varied ? 'mixed' : (first ?? '')}
                onChange={(e) => set({ [k]: e.target.value || undefined })}
              >
                {varied && (
                  <option value="mixed" disabled>
                    Gemischt
                  </option>
                )}
                <option value="">{k === 'splash' ? 'Keine' : 'Standard'}</option>
                {Object.entries(values).map(([v, n]) => (
                  <option key={v} value={v}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
        {options.includes('body') && options.includes('upper') && (
          <div className="design-tools">
            <button aria-pressed={zone === 'body'} onClick={() => setSelected('body')}>
              Unten
            </button>
            <button aria-pressed={zone === 'upper'} onClick={() => setSelected('upper')}>
              Oben
            </button>
          </div>
        )}
        <div className="design-row">
          <select aria-label="Oberfläche" value={zone} onChange={(e) => setSelected(e.target.value as FurnitureZone)}>
            {options.map((z) => (
              <option key={z} value={z}>
                {z === 'body' && options.includes('upper') ? 'Unter- & Hochschränke' : zoneName(z, item, kitchen)}
              </option>
            ))}
          </select>
          <button
            onClick={() => set({ [zone]: undefined })}
            disabled={!targets.some((r) => r.design?.[zone])}
            title="Diese Oberfläche zurücksetzen"
            aria-label="Diese Oberfläche zurücksetzen"
          >
            <Icon name="undo" size={17} />
          </button>
        </div>
        <div className="design-status" aria-live="polite">
          {mixed ? 'Gemischt' : (current?.name ?? 'Original')}
          {targets.length < objects.length && ' · für ' + targets.length + ' von ' + objects.length}
        </div>
        <div className="design-samples" role="group" aria-label="Material und Farbe">
          {zones[zone].options
            .filter((id) => targets.every((t) => choices(t.item, zone).includes(id)))
            .map((id) => {
              const sample = samples[id];
              return (
                <button key={id} aria-pressed={id === value} title={sample.name} onClick={() => set({ [zone]: id })}>
                  <span className={'design-chip ' + sample.finish} style={{ backgroundColor: sample.color }} />
                  {sample.name}
                </button>
              );
            })}
        </div>
        <CustomColor
          key={zone + (value ?? '') + mixed}
          value={current?.color ?? baseColor}
          onCommit={(hex) => set({ [zone]: hex })}
        />
      </div>
    </PanelGroup>
  );
}
