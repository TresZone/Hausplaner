import { findCatalogItem } from '../catalog/catalog';
import { createId } from './ids';
import { objectStripsRef } from './switches';
import type { Floor, PlacedObject, Project, SwitchLink } from './types';

/**
 * Switches, sockets and other wall devices of the example house. They are added last, because some of them operate
 * single lamps and need their ids. Most switches need no link at all: they switch the room they hang in.
 */

/** Way the device looks: into its room. The plan has the north at the top, y points down. */
const TURN = { south: 0, west: 90, north: 180, east: 270 } as const;
type Facing = keyof typeof TURN;

interface Device {
  readonly id: string;
  /** Point on the surface of the wall (cm). */
  readonly x: number;
  readonly y: number;
  readonly facing: Facing;
  readonly elevation?: number;
  /** What the keys operate, where that is not the usual. */
  readonly controls?: (floor: Floor) => readonly SwitchLink[];
}

const on = (id: string, x: number, y: number, facing: Facing, extra: Pick<Device, 'elevation' | 'controls'> = {}): Device => ({ id, x, y, facing, ...extra });
/** All lamps of the given kinds on this floor, or only the nth of them. */
const lamps = (floor: Floor, catalogIds: readonly string[], nth?: number): string[] => {
  const ids = floor.objects.filter((object) => catalogIds.includes(object.catalogId)).map((object) => object.id);
  return nth === undefined ? ids : ids.slice(nth, nth + 1);
};

/** Worktop sockets and switches at the bed hang at their own height (lower edge above the floor). */
const WORKTOP = 104;
const BEDSIDE = 66;

const CELLAR: readonly Device[] = [
  on('light-dimmer', 545, 411.25, 'north'),
  on('light-switch', 920, 411.25, 'north'),
  on('socket-usb', 740, 18.25, 'south'),
  on('switch-socket', 1245, 411.25, 'north'),
  on('light-switch-double', 545, 428.75, 'south'),
  // Hobby room: ceiling lamp and spots at the table one by one
  on('light-switch-double', 708.75, 546, 'east', { controls: (floor) => [{ lights: floorLamp(floor, 870, 740) }, { lights: lamps(floor, ['spot-rail']) }] }),
  on('room-thermostat', 708.75, 546, 'east'),
  on('data-socket', 708.75, 640, 'east'),
  on('socket-triple', 708.75, 850, 'east'),
];

const GROUND: readonly Device[] = [
  // Hallway: at the front door lamps, stair lights and everything outside; the panel switches the whole house
  on('light-switch-triple', 392, 940, 'east', {
    controls: (floor) => [{}, {}, { lights: lamps(floor, ['canopy-flat', 'outdoor-light', 'path-light']) }],
  }),
  on('smart-panel', 392, 620, 'east'),
  on('intercom', 392, 795, 'east'),
  on('room-thermostat', 691.25, 935, 'west'),
  on('doorbell', 536, 1018.25, 'south'),
  // Living, dining and kitchen
  on('light-switch-triple', 708.75, 376, 'east'),
  on('room-thermostat', 708.75, 376, 'east'),
  on('light-dimmer', 1481.75, 345, 'west', { controls: (floor) => [{ lights: lamps(floor, ['pendant-lamp']) }] }),
  on('light-shutter-switch', 1481.75, 498, 'west', { controls: () => [{ lights: 'accent' }] }),
  on('light-switch', 1481.75, 76, 'west', { controls: (floor) => [{ lights: lamps(floor, ['globe-brass']) }] }),
  on('socket-double', 1481.75, 76, 'west'),
  // On the marble behind the worktop, which is 1.4 cm thick
  on('socket-triple', 1119, 19.7, 'south', { elevation: WORKTOP }),
  on('data-socket', 708.75, 635, 'east'),
  on('socket-double', 708.75, 846, 'east'),
  on('socket-usb', 900, 981.75, 'north'),
  // Garden room
  on('light-switch', 1518.25, 345, 'east'),
  // Guest toilet, utility room, garage and annex
  on('light-switch', 558, 394.25, 'north'),
  on('socket', 492, 235.75, 'south', { elevation: WORKTOP }),
  on('light-shutter-switch', 235, 291.25, 'north'),
  on('socket-double', 124, 18.25, 'south', { elevation: 112 }),
  on('switch-socket', 368, 636, 'west'),
  on('light-switch', -28, 281.75, 'north'),
  on('socket-outdoor', 1518.25, 930, 'east'),
];

const ATTIC: readonly Device[] = [
  on('light-switch-double', 560, 411.25, 'north'),
  on('room-thermostat', 560, 411.25, 'north'),
  on('socket', 794.25, 336, 'west', { elevation: WORKTOP }),
  // Parents: at the door everything and the shutters, at the bed the own reading lamp and the light below the bed
  on('light-shutter-switch', 1066, 411.25, 'north'),
  on('room-thermostat', 1066, 411.25, 'north'),
  on('light-switch-double', 1003, 18.25, 'south', { elevation: BEDSIDE, controls: (floor) => [{ lights: lamps(floor, ['table-lamp'], 0) }, { lights: bedLight(floor) }] }),
  on('light-switch-double', 1297, 18.25, 'south', { elevation: BEDSIDE, controls: (floor) => [{ lights: lamps(floor, ['table-lamp'], 1) }, { lights: bedLight(floor) }] }),
  on('socket-double', 1003, 18.25, 'south'),
  // Children and study
  on('light-shutter-switch', 371.25, 415, 'west'),
  on('socket-double', 18.25, 490, 'east'),
  on('light-shutter-switch', 1105.75, 602, 'east'),
  on('socket-usb', 1366, 981.75, 'north'),
  on('light-switch', 371.25, 764, 'west'),
  on('data-socket', 245, 565.75, 'south'),
  on('socket-triple', 50, 565.75, 'south'),
  // Landing: the same lamps from both ends; gallery
  on('light-switch', 388.75, 590, 'east'),
  on('light-switch', 938, 428.75, 'south'),
  on('light-switch', 708.75, 692, 'east'),
];

/** Smoke detectors: bedrooms and escape routes, as the building codes ask for. */
const DETECTORS: Readonly<Record<string, readonly (readonly [x: number, y: number])[]>> = {
  Kellergeschoss: [[900, 330], [490, 590]],
  Erdgeschoss: [[545, 685]],
  Dachgeschoss: [[1240, 290], [195, 400], [1290, 560], [490, 560], [195, 640]],
};
const DEVICES: Readonly<Record<string, readonly Device[]>> = { Kellergeschoss: CELLAR, Erdgeschoss: GROUND, Dachgeschoss: ATTIC };

/** The ceiling lamp hanging at a point. */
const floorLamp = (floor: Floor, x: number, y: number): string[] =>
  floor.objects.filter((object) => object.catalogId === 'ceiling-lamp' && Math.hypot(object.position.x - x, object.position.y - y) < 60).map((object) => object.id);
const bedLight = (floor: Floor): string[] => floor.objects.filter((object) => object.catalogId === 'boxspring-bed').map(objectStripsRef);

function build(floor: Floor, device: Device): PlacedObject {
  const item = findCatalogItem(device.id);
  const rotation = TURN[device.facing];
  const angle = (rotation * Math.PI) / 180;
  const out = item.depth / 2;
  const controls = device.controls?.(floor);
  return {
    id: createId('object'),
    catalogId: device.id,
    position: { x: device.x - Math.round(Math.sin(angle)) * out, y: device.y + Math.round(Math.cos(angle)) * out },
    elevation: device.elevation ?? item.elevation ?? 0,
    rotation,
    scale: { x: 1, y: 1, z: 1 },
    ...(controls ? { controls } : {}),
  };
}

export function withSwitches(project: Project): Project {
  const floors = project.floors.map((floor) => {
    const detectors = (DETECTORS[floor.name] ?? []).map(([x, y]): PlacedObject => {
      const item = findCatalogItem('smoke-detector');
      return { id: createId('object'), catalogId: item.id, position: { x, y }, elevation: item.elevation ?? 0, rotation: 0, scale: { x: 1, y: 1, z: 1 } };
    });
    return { ...floor, objects: [...floor.objects, ...(DEVICES[floor.name] ?? []).map((device) => build(floor, device)), ...detectors] };
  });
  return { ...project, floors };
}
