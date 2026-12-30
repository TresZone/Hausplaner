import { describe, expect, it } from 'vitest';
import { channels, channelsFor } from '../catalog/accents';
import { CATALOG } from '../catalog/catalog';
import { availableZones, collections, detailOptions, profiles, samples, zoneKeys, zones } from '../catalog/design';
import { DOOR_FINISHES, DOOR_STYLES, FRAME_COLORS } from '../catalog/doors';
import { SURFACE_MATERIALS } from '../catalog/materials';
import { STAIR_CONSTRUCTIONS } from '../catalog/stairs';
import { buildClaudePrompt, PLAN_FORMAT_URL, planFormatUrl } from '../io/claudeExchange';
import { withGeneratedSections } from '../io/catalogDocs';
import { parseProjectWithReport } from '../io/projectJson';
import { STAIR_RAILING_STYLES } from '../model/types';

import houseExample from '../../docs/beispiel-haus-komplett.hausplan.json?raw';
import smallExample from '../../docs/beispiel-plan.hausplan.json?raw';
import formatDescription from '../../docs/PLAN-FORMAT.md?raw';
import schemaText from '../../docs/plan-format.schema.json?raw';
import modelSource from '../model/types.ts?raw';

/**
 * Other AI assistants only know what docs/ tells them. These tests read the data model itself, so a new
 * field, value or design option that is missing in the description or the schema makes `npm test` fail.
 */

type Json = Record<string, unknown>;
const schema = JSON.parse(schemaText) as Json;
const at = (path: string): Json =>
  path.split('/').filter(Boolean).reduce<Json>((node, key) => (node?.[key] ?? {}) as Json, schema);

/** Field names of an interface in src/model/types.ts. */
function fieldsOf(name: string): string[] {
  const body = new RegExp(`export interface ${name}\\b[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(modelSource)?.[1];
  if (!body) throw new Error(`Interface ${name} not found in model/types.ts`);
  return [...body.matchAll(/^ {2}readonly (\w+)\??:/gm)].map((match) => match[1]!);
}

/** Interfaces of the file format and where the schema describes them. */
const INTERFACES: Record<string, string> = {
  Project: 'properties',
  SavedDesign: 'properties/designs/items/properties',
  DesignEntry: 'properties/designs/items/properties/entries/items/properties',
  Site: 'properties/site/properties',
  GeoReference: 'properties/site/properties/geo/properties',
  Parcel: 'properties/site/properties/parcels/items/properties',
  Terrain: 'properties/site/properties/terrain/properties',
  TerrainGrid: 'properties/site/properties/terrain/properties/grid/properties',
  TerrainPoint: 'properties/site/properties/terrain/properties/points/items/properties',
  Floor: '$defs/floor/properties',
  AnnexRoof: '$defs/floor/properties/annexRoofs/items/properties',
  Wall: '$defs/wall/properties',
  WallPanel: '$defs/wall/properties/panels/items/properties',
  Opening: '$defs/opening/properties',
  WindowShade: '$defs/opening/properties/shade/properties',
  Room: '$defs/room/properties',
  CeilingCove: '$defs/room/properties/cove/properties',
  LedSetting: '$defs/led/properties',
  PlacedObject: '$defs/object/properties',
  FurnitureDesign: '$defs/object/properties/design/properties',
  StairConfig: '$defs/stairConfig/properties',
  SwitchLink: '$defs/switchLink/properties',
  Roof: '$defs/roof/properties',
  RoofSolar: '$defs/roof/properties/solar/properties',
  SolarModule: '$defs/roof/properties/solar/properties/module/properties',
  SiteArea: '$defs/siteArea/properties',
};
/** Written by the app only; the description says to leave the whole raster out. */
const APP_ONLY = ['TerrainGrid.origin', 'TerrainGrid.angle', 'TerrainGrid.step', 'TerrainGrid.columns', 'TerrainGrid.rows', 'TerrainGrid.heights', 'GeoReference.crs'];

/** Written as code in the description: `railing`, "railing", `mirrored: true`, `site.terrain.points`. */
const mentioned = (name: string) => new RegExp(`[\`".]${name.replace(/-/g, '\\-')}[\`":]`);

describe('docs/PLAN-FORMAT.md and the schema cover the whole data model', () => {
  it('knows every interface of the file (a new one must be added here and to the docs)', () => {
    const inModel = [...modelSource.matchAll(/^export interface (\w+)/gm)].map((match) => match[1]!);
    // Material: reserved for later, the description says to leave the list empty
    expect(inModel.filter((name) => name !== 'Material').sort()).toEqual(Object.keys(INTERFACES).sort());
  });

  it('has every field in the schema', () => {
    const missing = Object.entries(INTERFACES).flatMap(([name, path]) =>
      fieldsOf(name).filter((field) => !(field in at(path))).map((field) => `${name}.${field}`),
    );
    expect(missing).toEqual([]);
    for (const zone of zoneKeys) expect(at(INTERFACES.FurnitureDesign!), zone).toHaveProperty(zone);
  });

  it('describes every field in the text', () => {
    const missing = Object.keys(INTERFACES).flatMap((name) =>
      fieldsOf(name).filter((field) => !mentioned(field).test(formatDescription)).map((field) => `${name}.${field}`),
    );
    expect(missing.filter((field) => !APP_ONLY.includes(field))).toEqual([]);
  });

  it('allows exactly the values of the app in the schema', () => {
    const values = (path: string) => [...((at(path).enum ?? []) as string[])].sort();
    const ids = (list: readonly { readonly id: string }[]) => list.map((entry) => entry.id).sort();
    expect(values('$defs/opening/properties/doorStyle')).toEqual(ids(DOOR_STYLES));
    expect(values('$defs/opening/properties/doorFinish')).toEqual(ids(DOOR_FINISHES));
    expect(values('$defs/opening/properties/frameInside')).toEqual(ids(FRAME_COLORS));
    expect(values('$defs/object/properties/railing')).toEqual([...STAIR_RAILING_STYLES].sort());
    expect(values('$defs/stairConfig/properties/construction')).toEqual([...STAIR_CONSTRUCTIONS].sort());
    const design = INTERFACES.FurnitureDesign!;
    expect(values(`${design}/style`)).toEqual(Object.keys(collections).sort());
    expect(values(`${design}/profile`)).toEqual(Object.keys(profiles).sort());
    for (const [key, detail] of Object.entries(detailOptions)) expect(values(`${design}/${key}`), key).toEqual(Object.keys(detail.values).sort());
    for (const zone of zoneKeys) {
      const allowed = /^\^\((.*)\|#/.exec(String(at(`${design}/${zone}`).pattern))?.[1]?.split('|') ?? [];
      expect(allowed.sort(), zone).toEqual([...zones[zone].options].sort());
    }
    expect(Object.keys(at('$defs/object/properties/indirect/properties')).sort()).toEqual(Object.keys(channels).sort());
  });

  it('keeps the generated tables (catalog, furniture designs) as the catalog', () => {
    expect(formatDescription, 'docs/PLAN-FORMAT.md is out of date: run UPDATE_DOCS=1 npm test').toBe(withGeneratedSections(formatDescription));
  });

  it('says for every furniture surface what it looks like and where it can be used', () => {
    for (const [id, sample] of Object.entries(samples)) {
      const row = formatDescription.split('\n').find((line) => line.startsWith(`| \`${id}\` | ${sample.name} | \`${sample.color}\` |`));
      expect(row, id).toBeDefined();
      for (const zone of zoneKeys) expect(row!.includes(`\`${zone}\``), `${id} ${zone}`).toBe((zones[zone].options as string[]).includes(id));
    }
  });

  it('says for every catalog item which design fields and lights it takes', () => {
    for (const item of CATALOG) {
      const cells = formatDescription.split('\n').find((line) => line.startsWith(`| \`${item.id}\` | `))!.split(' | ');
      for (const zone of availableZones(item)) expect(cells[4], `${item.id} ${zone}`).toContain(`\`${zone}\``);
      for (const channel of channelsFor(item.id)) expect(cells[5], `${item.id} ${channel}`).toContain(`\`${channel}\``);
    }
  });

  it('does not contradict itself about sliding doors', () => {
    expect(formatDescription).not.toMatch(/Schiebetüren als bodentiefes Fenster/);
  });
});

describe('example files for other AI assistants', () => {
  interface PlanFile {
    designs?: unknown;
    site: Json;
    floors: (Json & { walls: Json[]; openings: Json[]; objects: (Json & { catalogId: string })[]; rooms: (Json & { name: string })[] })[];
  }

  it.each([['small', smallExample], ['house', houseExample]])('reads the %s example without repairing or dropping anything', (_name, text) => {
    const data = JSON.parse(text) as PlanFile;
    const { project, warnings } = parseProjectWithReport(text);
    expect(warnings).toEqual([]);
    if (data.designs) expect(project.designs).toEqual(data.designs);
    expect(project.site).toMatchObject(data.site);
    data.floors.forEach((written, i) => {
      const floor = project.floors[i]!;
      const { rooms, ...rest } = written;
      expect(floor).toMatchObject(rest);
      // Room shapes come from the walls; every named room must be found again with all its settings
      expect(floor.rooms.map((room) => room.name).sort()).toEqual(rooms.map((room) => room.name).sort());
      for (const { polygon: _polygon, ...room } of rooms) expect(floor.rooms).toContainEqual(expect.objectContaining(room));
      for (const object of written.objects) expect(CATALOG.map((item) => item.id)).toContain(object.catalogId);
    });
  });

  it('shows the features in the house example', () => {
    for (const field of [
      'designs', 'design', 'upper', 'top', 'handles', 'splash', 'profile', 'legs', 'padding', 'indirect', 'task', 'base', 'back', 'step', 'cove',
      'windowMode', 'frameOutside', 'materialLeftId', 'floorMaterialId', 'mirrored', 'openSides', 'folded', 'stair', 'railing', 'brightness',
      'annexRoofs', 'solar', 'terrain', 'controls', 'lights', 'shades',
    ]) {
      expect(houseExample, field).toContain(`"${field}"`);
    }
    for (const value of ['roof-window', 'dormer-gable', 'attic-ladder', 'garage', 'lift-slide', 'sliding', 'entrance', 'placeholder', 'kitchen-corner-carousel', 'panels', 'shade', 'corner', 'fixedBelow', 'gutter', 'passage', 'balcony', 'juliet-balcony', 'chimney', 'house-number', 'floor_kg', 'light-switch', 'socket-double', 'room-thermostat', 'smoke-detector']) expect(houseExample, value).toContain(`"${value}"`);
  });
});

describe('prompt for the chat', () => {
  it('names every furniture surface and detail', () => {
    const prompt = buildClaudePrompt(null, '');
    for (const zone of zoneKeys) expect(prompt, zone).toContain(`${zone} (${zones[zone].name}): ${zones[zone].options.join(', ')}`);
  });

  it('links the description of the version the user is working with', () => {
    expect(planFormatUrl(false)).toContain('/main/docs/PLAN-FORMAT.md');
    // The beta knows newer formats than main: its chat must read the description of the beta
    expect(planFormatUrl(true)).toContain('/codex/realistische-hausbesichtigung/docs/PLAN-FORMAT.md');
    expect(PLAN_FORMAT_URL).toBe(planFormatUrl(false));
  });

  it('knows every surface material', () => {
    const prompt = buildClaudePrompt(null, '');
    for (const material of SURFACE_MATERIALS) expect(prompt, material.id).toContain(material.id);
  });
});
