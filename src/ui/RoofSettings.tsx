import { useMemo, useState } from 'react';
import { DEFAULT_MATERIALS } from '../catalog/materials';
import { ROOF_ITEMS } from '../catalog/items/roof';
import { type EditorServices, placeFromCatalog, setAnnexRoof, setRoof, switchFloor } from '../editor2d/actions';
import { annexParts, annexRoofDefaults, annexRoofOf, annexRoofSite, partSize, type BuildingPart, type RoofSite } from '../model/buildingParts';
import { isPitched } from '../model/attic';
import { northRotation } from '../model/parcels';
import { DEFAULT_ROOF, MAX_KNEE } from '../model/projectCommands';
import { floorAbove, floorsBottomUp } from '../model/stairs';
import { compassAzimuth, compassName } from '../model/solar';
import type { AnnexRoof, Floor, GutterColor, Project, Roof, RoofKind } from '../model/types';
import { boundsOf } from '../utils/geometry';
import { useStore } from '../utils/store';
import { Icon } from './icons';
import { Heading, Info, SelectRow } from './Info';
import { MaterialPicker } from './MaterialPicker';
import { NumberField } from './NumberField';
import { SolarSettings } from './SolarSettings';

/**
 * Roof settings (Phase 7) for the roof of the top floor and, since format 15, for the own roofs of parts
 * that have no floor above (a single-storey granny flat or garage next to a two-storey house).
 */

const ROOF_KINDS: ReadonlyArray<{ value: RoofKind | 'none'; label: string; title: string }> = [
  { value: 'none', label: 'Keins', title: 'Kein Dach' },
  { value: 'gable', label: 'Sattel', title: 'Satteldach: zwei Dachflächen, die sich am First treffen' },
  { value: 'hip', label: 'Walm', title: 'Walmdach: vier Dachflächen, die alle zum First ansteigen; über einem quadratischen Haus ein Zeltdach' },
  { value: 'shed', label: 'Pult', title: 'Pultdach: eine schräge Dachfläche' },
  { value: 'flat', label: 'Flach', title: 'Flachdach mit Kies' },
];

export const ROOF_NAMES: Readonly<Record<RoofKind, string>> = { gable: 'Satteldach', hip: 'Walmdach', shed: 'Pultdach', flat: 'Flachdach' };

const GUTTER_OPTIONS: ReadonlyArray<{ value: GutterColor | 'none'; label: string }> = [
  { value: 'none', label: 'Ohne' },
  { value: 'zinc', label: 'Zink' },
  { value: 'anthracite', label: 'Anthrazit' },
  { value: 'white', label: 'Weiß' },
  { value: 'copper', label: 'Kupfer' },
];

const ROOF_GROUPS = ['roof'] as const;

/** Shed roofs on a part lean against the house: a low slope keeps the windows above free. */
const ANNEX_SHED_PITCH = 10;

/** Hip roofs of modern houses are low. */
const HIP_PITCH = 25;

/** One roof to edit: the roof of the top floor or the own roof of a part. */
interface RoofTarget {
  readonly roof: Roof | undefined;
  /** What the roof covers: undefined = the whole floor. */
  readonly site?: RoofSite | null;
  /** A part of a floor: "Keins" means the plain flat roof, and new roofs lean against the house. */
  readonly annex: boolean;
  /** Starting point for a new roof (default: Satteldach 35°). */
  readonly template?: Roof;
  readonly set: (roof: Roof | null, mergeKey?: string) => void;
}

/** Roof of the top floor: kind, pitch, overhang, ridge direction and covering. */
export function RoofSettings({ services, floor }: { services: EditorServices; floor: Floor }) {
  return <RoofEditor services={services} floor={floor} target={{ roof: floor.roof, annex: false, set: (roof, key) => setRoof(services, roof, key) }} />;
}

function RoofEditor({ services, floor, target }: { services: EditorServices; floor: Floor; target: RoofTarget }) {
  const { roof, annex, set, site, template } = target;
  const update = (values: Partial<Roof>, mergeKey?: string) => roof && set({ ...roof, ...values }, mergeKey);
  const choose = (kind: RoofKind | 'none') => {
    if (kind === 'none') {
      set(null);
      return;
    }
    const base = roof ?? template ?? DEFAULT_ROOF;
    const changed = base.kind !== kind || !roof;
    const pitch =
      kind === 'shed' && changed ? (annex ? ANNEX_SHED_PITCH : 15) : kind === 'hip' && changed ? HIP_PITCH : kind === 'gable' && changed ? DEFAULT_ROOF.pitch : base.pitch;
    // A new or changed roof on a part leans against the house (high side of a shed roof, gable towards the wall)
    const placement = annex && changed ? annexRoofDefaults(site ?? null, kind) : {};
    const { flipped: _flipped, ...plain } = base;
    const next: Roof = {
      ...(annex && changed ? plain : base),
      kind,
      pitch,
      ...placement,
      ...(kind === 'flat' ? { overhang: Math.min(base.overhang, 20) } : {}),
    };
    set(next);
  };
  return (
    <>
      <div className="roof-kinds segmented-grid" role="radiogroup" aria-label="Dachform">
        {ROOF_KINDS.filter((option) => !annex || option.value !== 'hip').map((option) => {
          const active = (roof?.kind ?? 'none') === option.value;
          const label = annex && option.value === 'none' ? 'Schlicht' : option.label;
          const title = annex && option.value === 'none' ? 'Schlichtes Flachdach mit Attika, ohne eigene Einstellungen' : option.title;
          return (
            <button
              key={option.value}
              role="radio"
              aria-checked={active}
              className={active ? 'active' : undefined}
              onClick={() => choose(option.value)}
              title={title}
            >
              {label}
            </button>
          );
        })}
      </div>
      {roof && (
        <>
          {roof.kind !== 'flat' && (
            <NumberField label="Neigung" value={roof.pitch} unit="°" onCommit={(pitch) => update({ pitch: Math.min(pitch, 60) })} />
          )}
          <NumberField label="Überstand" value={roof.overhang} unit="cm" onCommit={(overhang) => update({ overhang: Math.min(overhang, 150) })} />
          {roof.kind !== 'flat' && roof.kind !== 'hip' && (
            <div className="button-pair">
              <button
                className={roof.ridge === 'x' ? 'active' : undefined}
                aria-pressed={roof.ridge === 'x'}
                onClick={() => update({ ridge: 'x' })}
                title="First verläuft im Plan von links nach rechts"
              >
                First ↔
              </button>
              <button
                className={roof.ridge === 'y' ? 'active' : undefined}
                aria-pressed={roof.ridge === 'y'}
                onClick={() => update({ ridge: 'y' })}
                title="First verläuft im Plan von oben nach unten"
              >
                First ↕
              </button>
            </div>
          )}
          {!annex && isPitched(roof) && <AtticSettings services={services} roof={roof} update={update} />}
          {roof.kind === 'shed' && (
            <button onClick={() => update({ flipped: !roof.flipped })} title="Hohe und niedrige Seite des Pultdachs tauschen">
              <Icon name="swapSide" />
              Hohe Seite tauschen
            </button>
          )}
          <MaterialPicker
            label="Eindeckung"
            value={roof.materialId}
            fallbackId={roof.kind === 'flat' ? DEFAULT_MATERIALS.flatRoof : DEFAULT_MATERIALS.roof}
            groups={ROOF_GROUPS}
            onChange={(material, mergeKey) => {
              const { materialId: _old, ...rest } = roof;
              set(material ? { ...rest, materialId: material } : rest, mergeKey);
            }}
          />
          {roof.kind !== 'flat' && (
            <SelectRow
              title="Dachrinne"
              info="Rinne an der Traufe und Fallrohre an den Hausecken bis zum Boden."
              value={roof.gutter ?? 'none'}
              options={GUTTER_OPTIONS}
              onChange={(gutter) => update({ gutter: gutter === 'none' ? undefined : gutter })}
            />
          )}
          {!annex && (
            <button className="wide-action" onClick={() => placeFromCatalog(services, 'chimney')} title="Schornstein einsetzen; danach im Plan an die richtige Stelle ziehen. Er wächst von selbst bis über das Dach.">
              <Icon name="plus" />
              Schornstein einsetzen
            </button>
          )}
          <SolarSettings services={services} floor={floor} roof={roof} roofSite={site} onSet={(next) => set(next)} />
        </>
      )}
    </>
  );
}

/** Knee wall of a roof that newly comes down into the rooms (cm). */
const DEFAULT_KNEE = 100;
const ROOF_ELEMENTS = ROOF_ITEMS.filter((item) => item.roofElement).map((item) => ({ id: item.id, name: item.name }));

/** Rooms right under the roof (format 20): knee wall, open up to the ridge, roof windows and dormers. */
function AtticSettings({ services, roof, update }: { services: EditorServices; roof: Roof; update: (values: Partial<Roof>) => void }) {
  const sloped = roof.knee !== undefined;
  return (
    <>
      <Heading
        title="Räume unter dem Dach"
        info="„Volle Wände“: Das Dach sitzt oben auf, die Räume haben überall die volle Höhe. „Dachschräge“: Die Schrägen reichen in die Räume hinein."
      />
      <div className="button-pair">
        <button className={sloped ? undefined : 'active'} aria-pressed={!sloped} onClick={() => update({ knee: undefined })} title="Das Dach sitzt oben auf den Wänden, die Räume haben überall die volle Höhe">
          Volle Wände
        </button>
        <button className={sloped ? 'active' : undefined} aria-pressed={sloped} onClick={() => !sloped && update({ knee: DEFAULT_KNEE })} title="Dachgeschoss: Die Schrägen reichen in die Räume hinein">
          Dachschräge
        </button>
      </div>
      {sloped && (
        <>
          <NumberField
            label="Kniestock"
            value={roof.knee ?? null}
            unit="cm"
            onCommit={(knee) => update({ knee: Math.min(knee, MAX_KNEE) })}
            info="So hoch ist die Außenwand innen, bevor die Schräge beginnt. Mit 0 cm beginnt sie so tief wie möglich: außen an der Wand auf Höhe des Bodens, innen je nach Wanddicke 20 bis 35 cm darüber. Im Plan zeigen gestrichelte Linien, wo der Raum 1 m und 2 m hoch ist. Als Wohnfläche zählt der Teil darunter gar nicht (unter 1 m) oder halb (1 bis 2 m)."
          />
        </>
      )}
      <div className="button-pair">
        <button className={roof.open ? undefined : 'active'} aria-pressed={!roof.open} onClick={() => update({ open: undefined })} title="Waagerechte Decke in Höhe der Wände, darüber der Dachboden">
          Flache Decke
        </button>
        <button className={roof.open ? 'active' : undefined} aria-pressed={!!roof.open} onClick={() => update({ open: true })} title="Ohne waagerechte Decke: Die Räume reichen bis unter den First">
          Offen bis zum First
        </button>
      </div>
      <Heading title="Einsetzen" info="Das Fenster oder die Gaube landet im Dach. Danach ziehst du es im Plan an die richtige Stelle." />
      <div className="button-pair" role="group" aria-label="Dachfenster und Gauben einsetzen">
        {ROOF_ELEMENTS.map((item) => (
          <button key={item.id} onClick={() => placeFromCatalog(services, item.id)} title={`${item.name} in das Dach einsetzen; danach im Plan an die richtige Stelle ziehen`}>
            {item.name}
          </button>
        ))}
      </div>
    </>
  );
}

/** A part of a floor without a floor above, with a name for the panel. */
export interface NamedPart {
  readonly floor: Floor;
  readonly above: Floor;
  readonly part: BuildingPart;
  /** "Anbau Ost", or with a number when two parts lie on the same side. */
  readonly name: string;
  readonly roof: AnnexRoof | undefined;
}

/** All parts of the house without a floor above, bottom up, named after the side of the house they are on. */
export function namedParts(project: Project): NamedPart[] {
  const north = northRotation(project.site) ?? 0;
  const result: NamedPart[] = [];
  for (const floor of floorsBottomUp(project)) {
    const above = floorAbove(project, floor);
    if (!above) continue;
    const house = boundsOf(above.walls.flatMap((wall) => [wall.start, wall.end]));
    for (const part of annexParts(floor, above)) {
      let side = 'Anbau';
      if (house) {
        const direction = { x: part.anchor.x - (house.minX + house.maxX) / 2, y: part.anchor.y - (house.minY + house.maxY) / 2 };
        if (Math.hypot(direction.x, direction.y) > 1) side = `Anbau ${compassName(compassAzimuth(direction, north))}`;
      }
      result.push({ floor, above, part, name: side, roof: annexRoofOf(floor, part) });
    }
  }
  // Two parts on the same side get numbers
  return result.map((entry) => {
    const same = result.filter((other) => other.name === entry.name);
    return same.length > 1 ? { ...entry, name: `${entry.name} ${same.indexOf(entry) + 1}` } : entry;
  });
}

/** Short state of a part's roof, e.g. "Pultdach, 10°" or "schlichtes Flachdach". */
export function annexRoofSummary(roof: Roof | undefined): string {
  if (!roof) return 'schlichtes Flachdach';
  const kind = roof.kind === 'flat' ? 'Flachdach' : `${ROOF_NAMES[roof.kind]}, ${String(roof.pitch).replace('.', ',')}°`;
  return roof.solar ? `${kind}, mit Solar` : kind;
}

/**
 * Roofs of the parts of this floor that the floor above leaves free (format 15): pick a part (if there are
 * several), then its roof like the main roof. Without an own roof a part has a plain flat roof.
 */
export function AnnexRoofSettings({ services, floor }: { services: EditorServices; floor: Floor }) {
  const project = useStore(services.project, (s) => s.project);
  const parts = useMemo(() => namedParts(project).filter((entry) => entry.floor.id === floor.id), [project, floor.id]);
  const [chosen, setChosen] = useState(0);
  const entry = parts[Math.min(chosen, parts.length - 1)];
  if (!entry) return null;
  // A new roof turns with the plan like the main roof (Roof.angle, when the plan was turned at a slant)
  const angle = floorsBottomUp(project).at(-1)?.roof?.angle;
  const template: Roof = entry.roof ?? { ...DEFAULT_ROOF, ...(angle ? { angle } : {}) };
  const site = annexRoofSite(entry.floor, entry.above, entry.part, template);
  const at = entry.roof?.at ?? entry.part.anchor;
  const target: RoofTarget = {
    roof: entry.roof,
    template,
    site,
    annex: true,
    set: (roof, mergeKey) => setAnnexRoof(services, floor.id, at, roof, mergeKey),
  };
  return (
    <>
      {parts.length > 1 && (
        <div className="segmented settings-choice annex-parts" role="radiogroup" aria-label="Gebäudeteil">
          {parts.map((part, index) => (
            <button
              key={`${part.part.anchor.x},${part.part.anchor.y}`}
              role="radio"
              aria-checked={part === entry}
              className={part === entry ? 'active' : undefined}
              onClick={() => setChosen(index)}
              title={`${part.name}, ${partSize(part.part)}`}
            >
              {part.name}
            </button>
          ))}
        </div>
      )}
      <div className="heading-row">
        <span>
          {entry.name} · {partSize(entry.part)}
        </span>
        <Info label="Dach des Anbaus">
          Über diesem Teil liegt kein Geschoss, deshalb bekommt er ein eigenes Dach. Zur Hauswand hin hat es keinen Überstand. „Schlicht“ ist ein
          Flachdach ohne eigene Einstellungen.
        </Info>
      </div>
      <RoofEditor services={services} floor={floor} target={target} />
    </>
  );
}

/** On the top floor: where the roofs of the lower parts are set, with a button to go there. */
export function AnnexRoofLinks({ services }: { services: EditorServices }) {
  const project = useStore(services.project, (s) => s.project);
  const parts = useMemo(() => namedParts(project), [project]);
  if (parts.length === 0) return null;
  return (
    <>
      <Heading
        title="Anbauten"
        info="Ein Anbau ist ein Teil eines unteren Geschosses, über dem kein Geschoss liegt, z. B. eine Einliegerwohnung oder Garage neben dem Haus. Er bekommt ein eigenes Dach, das du in seinem Geschoss einstellst."
      />
      <ul className="annex-links">
        {parts.map((entry) => (
          <li key={`${entry.floor.id}:${entry.part.anchor.x},${entry.part.anchor.y}`}>
            <span>
              {entry.name} ({entry.floor.name}): {annexRoofSummary(entry.roof)}
            </span>
            <button
              className="link"
              onClick={() => {
                switchFloor(services, entry.floor.id);
                services.editor.set({ panelFocus: 'roof' });
              }}
            >
              Dach einstellen
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
