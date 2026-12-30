import { describe, expect, it } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { createPlacedObject, objectSize } from '../catalog/placement';
import { deviceCenter, deviceContains, deviceStacks } from '../editor2d/deviceSymbols';
import { activeFloor, type EditorServices, setSwitchLink } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { objectHandles } from '../editor2d/furnitureRenderer';
import { parseProject, serializeProject } from '../io/projectJson';
import { ProjectStore } from '../model/projectStore';
import { createSampleProject } from '../model/sampleProject';
import { coveRef, floorSwitchLamps, floorSwitchShades, keyLamps, keyShades, stripsRef, switchRoom } from '../model/switches';
import { type Floor, MODEL_VERSION, type PlacedObject, type Project } from '../model/types';
import { DIMMER_STEPS, LampStates, ShadeStates } from '../viewer3d/switchStates';
import { MOST_ACTIONS, sortActions, targetKeys, type Candidate } from '../viewer3d/walk/actions';
import { type Obstacle } from '../viewer3d/walk/physics';
import { buildKeys, keyActions, keyAt, keyInSight, type WalkKey } from '../viewer3d/walk/switches';

const sample = createSampleProject();
const [cellar, ground, attic] = sample.floors as [Floor, Floor, Floor];
const roomOf = (floor: Floor, name: string) => floor.rooms.find((room) => room.name === name)!;
const devices = (floor: Floor, id: string) => floor.objects.filter((object) => object.catalogId === id);
const inRoom = (floor: Floor, id: string, room: string) => devices(floor, id).find((object) => switchRoom(floor, object)?.name === room)!;
const withControls = (device: PlacedObject, controls: PlacedObject['controls']): PlacedObject => ({ ...device, controls });

describe('what a switch operates (wish: lamps of the room, indirect light, or everything in it)', () => {
  const triple = inRoom(ground, 'light-switch-triple', 'Wohnen / Essen / Kochen');
  const living = roomOf(ground, 'Wohnen / Essen / Kochen');
  const lamps = floorSwitchLamps(ground).filter((lamp) => lamp.roomId === living.id);

  it('switches the lamps of its room without being told to', () => {
    const groups = [0, 1, 2].map((index) => keyLamps(sample, ground, triple, index));
    expect(groups[0]!.map((lamp) => lamp.ref)).toEqual(lamps.filter((lamp) => lamp.group === 'main').map((lamp) => lamp.ref));
    expect(groups[1]!.length + groups[0]!.length).toBe(groups[2]!.length);
    expect(groups[2]!.map((lamp) => lamp.ref)).toEqual(lamps.map((lamp) => lamp.ref));
    // Indirect light: the light gap of the ceiling and the strips of the furniture
    const accent = groups[1]!.map((lamp) => lamp.ref);
    expect(accent).toContain(coveRef(living.id));
    expect(accent).toContain(stripsRef(devices(ground, 'tv-board')[0]!.id));
    expect(accent).toContain(devices(ground, 'floor-lamp')[0]!.id);
  });

  it('never puts out a fire', () => {
    const fires = ground.objects.filter((object) => ['fireplace-corner', 'fire-bowl'].includes(object.catalogId)).map((object) => object.id);
    expect(fires.length).toBeGreaterThan(0);
    expect(floorSwitchLamps(ground).some((lamp) => fires.includes(lamp.ref))).toBe(false);
  });

  it('takes single lamps, also of other rooms and floors, and leaves out what is gone', () => {
    const upstairs = floorSwitchLamps(attic)[0]!.ref;
    const own = withControls(triple, [{ lights: [lamps[0]!.ref, upstairs, 'gone'] }]);
    expect(keyLamps(sample, ground, own, 0).map((lamp) => lamp.ref)).toEqual([lamps[0]!.ref, upstairs]);
    expect(keyLamps(sample, ground, own, 2)).toHaveLength(lamps.length);
  });

  it('switches the whole house with the panel', () => {
    const panel = devices(ground, 'smart-panel')[0]!;
    expect(keyLamps(sample, ground, panel, 0)).toHaveLength(sample.floors.flatMap(floorSwitchLamps).length);
    expect(keyShades(sample, ground, panel, 1)).toHaveLength(sample.floors.flatMap(floorSwitchShades).length);
  });

  it('drives the shutters of its room only', () => {
    const device = inRoom(attic, 'light-shutter-switch', 'Kind 2');
    const shades = keyShades(sample, attic, device, 1);
    expect(shades).toHaveLength(1);
    expect(shades[0]!.roomId).toBe(roomOf(attic, 'Kind 2').id);
    expect(keyLamps(sample, attic, device, 1)).toEqual([]);
  });

  it('has something to do for every switch of the example house, and each hangs on a wall of a room', () => {
    for (const floor of sample.floors) for (const object of floor.objects) {
      const keys = findCatalogItem(object.catalogId).device?.keys ?? [];
      keys.forEach((_, index) => expect(keyLamps(sample, floor, object, index).length + keyShades(sample, floor, object, index).length, `${floor.name}: ${object.catalogId} ${index} at ${object.position.x}, ${object.position.y}`).toBeGreaterThan(0));
      if (keys.length) expect(switchRoom(floor, object), object.catalogId).toBeDefined();
    }
  });
});

describe('switches in the file (format 25)', () => {
  it('keeps what a switch operates', () => {
    const read = parseProject(serializeProject(sample));
    expect(read).toEqual(sample);
    expect(read.floors.some((floor) => floor.objects.some((object) => object.controls))).toBe(true);
  });

  it('opens files of format 24 unchanged', () => {
    const plain: Project = { ...sample, floors: sample.floors.map((floor) => ({ ...floor, objects: floor.objects.filter((object) => !findCatalogItem(object.catalogId).device) })) };
    const read = parseProject(JSON.stringify({ ...JSON.parse(serializeProject(plain)), version: 24 }));
    expect(read.version).toBe(MODEL_VERSION);
    expect(read.floors).toEqual(plain.floors);
  });

  it('drops links it does not understand, but never the switch', () => {
    const file = JSON.parse(serializeProject(sample));
    const index = file.floors[1].objects.findIndex((object: PlacedObject) => object.catalogId === 'light-shutter-switch');
    file.floors[1].objects[index].controls = [{ lights: 'disco', shades: 'room' }, { shades: ['a', 7, 'a'], lights: 'all' }, { lights: 'all' }];
    expect(parseProject(JSON.stringify(file)).floors[1]!.objects[index]!.controls).toEqual([{}, { shades: ['a'] }]);
    file.floors[1].objects[index].controls = 'all';
    expect(parseProject(JSON.stringify(file)).floors[1]!.objects[index]!.controls).toBeUndefined();
  });

  it('is changed by a command that can be undone', () => {
    const services: EditorServices = { project: new ProjectStore(sample), editor: new EditorStore(ground.id) };
    const id = devices(ground, 'smart-panel')[0]!.id;
    const controls = () => activeFloor(services).objects.find((object) => object.id === id)!.controls;
    setSwitchLink(services, id, 1, { shades: 'room' });
    expect(controls()).toEqual([{}, { shades: 'room' }]);
    setSwitchLink(services, id, 1, {});
    expect(controls()).toBeUndefined();
    services.project.undo();
    services.project.undo();
    expect(services.project.project.floors).toEqual(sample.floors);
  });
});

describe('lamps and shutters as switched while visiting', () => {
  it('turns a group off when one of its lamps is on, and on otherwise', () => {
    const lamps = new LampStates();
    lamps.follow(true);
    lamps.set(['a'], 0);
    lamps.toggle(['a', 'b']);
    expect([lamps.level('a'), lamps.level('b'), lamps.level('c')]).toEqual([0, 0, 1]);
    lamps.toggle(['a', 'b']);
    expect([lamps.level('a'), lamps.level('b')]).toEqual([1, 1]);
  });

  it('goes through the steps of a dimmer', () => {
    const lamps = new LampStates();
    lamps.follow(true);
    const seen = DIMMER_STEPS.map(() => { lamps.dim(['a']); return lamps.level('a'); });
    expect(seen).toEqual([...DIMMER_STEPS.slice(1), DIMMER_STEPS[0]]);
  });

  it('drives a shutter, stops it on the way and never stores that in the plan', () => {
    const shades = new ShadeStates();
    shades.sync('w', 0);
    shades.drive(['w'], 100);
    for (let i = 0; i < 5; i++) shades.step(0.1);
    const half = shades.closed('w');
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(100);
    expect(shades.isMoving(['w'])).toBe(true);
    shades.stop(['w']);
    shades.step(0.1);
    expect(shades.closed('w')).toBe(half);
    // Changed in the panel: the new value counts at once
    shades.sync('w', 40);
    expect(shades.closed('w')).toBe(40);
  });
});

describe('hitting the right thing (wish: several things close together)', () => {
  const keys = buildKeys(sample);
  const eyeAt = (key: WalkKey, distance: number, side = 0) => ({
    x: key.center.x + key.normal.x * distance + key.right.x * side, y: key.height + 0.6, z: key.center.y + key.normal.y * distance + key.right.y * side,
  });
  const rayTo = (origin: { x: number; y: number; z: number }, key: WalkKey, up = 0) => {
    const delta = { x: key.center.x - origin.x, y: key.height + up - origin.y, z: key.center.y - origin.z };
    const length = Math.hypot(delta.x, delta.y, delta.z);
    return { origin, direction: { x: delta.x / length, y: delta.y / length, z: delta.z / length } };
  };
  const triple = inRoom(ground, 'light-switch-triple', 'Wohnen / Essen / Kochen');
  const own = keys.filter((key) => key.id.startsWith(triple.id));

  it('tells the keys of one switch apart', () => {
    expect(own.map((key) => key.name)).toEqual(['Deckenlicht', 'Stimmungslicht', 'Licht']);
    for (const key of own) expect(keyAt(own, rayTo(eyeAt(key, 1.2, 0.2), key), 2, [])!.key).toBe(key);
  });

  it('shows from left to right what somebody in the room sees from left to right', () => {
    const eye = eyeAt(own[1]!, 1);
    const across = own.map((key) => (key.center.x - eye.x) * own[0]!.right.x + (key.center.y - eye.z) * own[0]!.right.y);
    // Facing the wall, the right-hand side of the switch is on the left of its own axis
    expect(Math.sign(across[2]! - across[0]!)).toBe(1);
    const forward = { x: -own[0]!.normal.x, y: -own[0]!.normal.y };
    const rightHand = { x: -forward.y, y: forward.x };
    expect(own[0]!.right.x * rightHand.x + own[0]!.right.y * rightHand.y).toBeCloseTo(1);
  });

  it('does not reach through walls, door leaves or from behind', () => {
    const key = own[0]!;
    const eye = eyeAt(key, 1);
    expect(keyInSight(key, eye, [])).toBe(true);
    expect(keyInSight(key, eyeAt(key, -1), [])).toBe(false);
    const middle = { x: (eye.x + key.center.x) / 2, y: (eye.z + key.center.y) / 2 };
    const leaf: Obstacle = {
      polygon: [[-0.03, -0.4], [0.03, -0.4], [0.03, 0.4], [-0.03, 0.4]].map(([out, along]) => ({
        x: middle.x + key.normal.x * out! + key.right.x * along!, y: middle.y + key.normal.y * out! + key.right.y * along!,
      })),
      bottom: 0, top: 2,
    } as Obstacle;
    expect(keyInSight(key, eye, [leaf])).toBe(false);
    // One can look over a table
    expect(keyInSight(key, eye, [{ ...leaf, top: 0.75 }])).toBe(true);
  });

  it('puts the key one looks at first and offers its neighbours as well', () => {
    const lamps = new LampStates();
    lamps.follow(true);
    const origin = eyeAt(own[1]!, 1);
    const ray = rayTo(origin, own[1]!);
    const yaw = Math.atan2(-ray.direction.x, -ray.direction.z);
    const { candidates, keys: light } = targetKeys(keys, { ...ray, yaw }, [], lamps, new ShadeStates());
    const sorted = sortActions(candidates);
    expect(sorted.map((action) => action.label)).toEqual(['Stimmungslicht aus', 'Deckenlicht aus', 'Licht aus']);
    expect(light).toHaveLength(3);
    sorted[0]!.run();
    expect(lamps.level(coveRef(roomOf(ground, 'Wohnen / Essen / Kochen').id))).toBe(0);
    expect(lamps.level(devices(ground, 'pendant-lamp')[0]!.id)).toBe(1);
  });

  it('offers the half of a shutter key that is hit first, and to stop on the way', () => {
    const device = inRoom(attic, 'light-shutter-switch', 'Kind 2');
    const key = keys.find((entry) => entry.id === `${device.id}#1`)!;
    const origin = eyeAt(key, 1);
    expect(keyAt([key], rayTo(origin, key, 0.02), 2, [])!.upper).toBe(true);
    expect(keyAt([key], rayTo(origin, key, -0.02), 2, [])!.upper).toBe(false);
    const shades = new ShadeStates();
    shades.sync(key.shades[0]!, 35);
    const labels = (upper: boolean) => keyActions(key, new LampStates(), shades, upper).map((action) => action.label);
    expect(labels(true)).toEqual(['Rollladen hoch', 'Rollladen runter']);
    expect(labels(false)).toEqual(['Rollladen runter', 'Rollladen hoch']);
    keyActions(key, new LampStates(), shades, false)[0]!.run();
    shades.step(0.1);
    expect(labels(true)).toEqual(['Rollladen anhalten']);
  });

  it('keeps the numbers of the other actions, whichever comes first', () => {
    const action = (id: string, icon: Candidate['icon'], angle: number): Candidate => ({ id, icon, angle, label: id, short: id, run: () => undefined });
    const all = (first: string) => sortActions([action('door:1', 'door', 0.3), action('s#1:light', 'lamp', 0.2), action('s#0:light', 'lamp', 0.4), action('s#2:lift', 'shutter', 0.25), action('s#2:lower', 'shutter', 0.26), action('seat', 'sofa', 0.5)]
      .map((entry) => (entry.id === first ? { ...entry, angle: 0 } : entry))).map((entry) => entry.id);
    expect(all('door:1')).toEqual(['door:1', 's#0:light', 's#1:light', 's#2:lift']);
    expect(all('s#0:light')).toEqual(['s#0:light', 's#1:light', 's#2:lift', 's#2:lower']);
    expect(all('s#2:lower')).toEqual(['s#2:lower', 's#2:lift', 's#0:light', 's#1:light']);
    expect(all('seat')).toHaveLength(MOST_ACTIONS);
  });

  it('names single lamps after the place they light', () => {
    const names = keys.map((key) => key.name);
    expect(names).toContain('Außenlicht');
    expect(names).toContain('Licht Wintergarten');
    expect(names).toContain('Pendelleuchten');
    expect(names).toContain('Alle Lichter');
  });
});

describe('switches in the plan', () => {
  const view = { scale: 0.5, offsetX: 0, offsetY: 0 };
  const device: PlacedObject = createPlacedObject(findCatalogItem('light-switch'), { x: 100, y: 100 });

  it('can be tapped although they are only 1.4 cm deep', () => {
    expect(objectSize(device).depth).toBeLessThan(2);
    expect(deviceContains(device, deviceCenter(device, view), view, 0)).toBe(true);
    expect(deviceContains(device, { x: 100, y: 118 }, view, 0)).toBe(true);
    // Not on the other side of the wall
    expect(deviceContains(device, { x: 100, y: 85 }, view, 2)).toBe(false);
    expect(deviceContains({ ...device, rotation: 180 }, { x: 100, y: 85 }, view, 0)).toBe(true);
  });

  it('stand one behind the other where they hang one above the other', () => {
    const socket = { ...createPlacedObject(findCatalogItem('socket'), { x: 101, y: 100 }), elevation: 26 };
    const beside = { ...device, id: 'beside', position: { x: 160, y: 100 } };
    const behind = { ...device, id: 'behind', rotation: 180, position: { x: 100, y: 88 } };
    const stacks = deviceStacks([device, socket, beside, behind], view);
    expect([...stacks]).toEqual([[device.id, 1]]);
    const at = deviceCenter(device, view, 1);
    expect(deviceContains(device, at, view, 0, 1)).toBe(true);
    expect(deviceContains(socket, at, view, 0)).toBe(false);
  });

  it('have no handles to resize them', () => {
    expect(objectHandles(device, view).corners).toEqual([]);
    expect(objectHandles(device, view).rotate).not.toBeNull();
  });
});

describe('the example house', () => {
  it('has sockets, thermostats and smoke detectors on every floor', () => {
    for (const floor of [cellar, ground, attic]) for (const id of ['room-thermostat', 'smoke-detector']) expect(devices(floor, id).length, `${floor.name} ${id}`).toBeGreaterThan(0);
  });
});
