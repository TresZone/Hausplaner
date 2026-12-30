import { objectItem } from '../catalog/objectItem';
import type { DeviceKey } from '../catalog/types';
import { activeFloor, type EditorServices, setSwitchLink } from '../editor2d/actions';
import { floorSwitchLamps, floorSwitchShades, keyLamps, keyShades, lightsOf, shadesOf, switchRoom } from '../model/switches';
import type { Floor, Id, PlacedObject, Project, SwitchLink } from '../model/types';
import { Heading, More, SelectRow } from './Info';

/** One lamp or shutter in the list to choose from. */
interface Target {
  readonly ref: string;
  readonly name: string;
  readonly floorId: Id;
  readonly roomId: Id | null;
}

const KEY_NAMES: readonly (readonly string[])[] = [[''], ['Linke Taste', 'Rechte Taste'], ['Linke Taste', 'Mittlere Taste', 'Rechte Taste']];

/** "Schaltet": what every key of a switch operates. New switches work at once, for the whole room they hang in. */
export function SwitchControls({ services, device }: { services: EditorServices; device: PlacedObject }) {
  const keys = objectItem(device).device?.keys ?? [];
  if (!keys.length) return null;
  const { project } = services.project;
  const floor = activeFloor(services);
  const room = switchRoom(floor, device);
  return (
    <section className="switch-controls">
      <Heading
        title="Was wird geschaltet?"
        info={
          <>
            Ohne Einstellung schaltet ein Schalter alles in dem Raum, in dem er hängt{room ? ` (hier: ${room.name})` : ''}. „Deckenlicht“ sind die Lampen an der
            Decke, „Stimmungslicht“ alle anderen: Lichtbänder, Steh-, Tisch- und Wandlampen. Mit „Eigene Auswahl“ hakst du einzelne Lampen an, auch
            aus anderen Räumen (z. B. für einen Wechselschalter im Flur). Ausprobieren kannst du es beim Begehen in 3D: Schalter ansehen und F drücken, am Handy den Knopf antippen.
          </>
        }
      />
      {keys.map((key, index) => (
        <KeyControl key={index} services={services} project={project} floor={floor} device={device} index={index} deviceKey={key} name={KEY_NAMES[keys.length - 1]?.[index] ?? ''} roomId={room?.id ?? null} />
      ))}
    </section>
  );
}

const LIGHT_OPTIONS = (outside: boolean) => [
  { value: 'all', label: outside ? 'Alle Lampen draußen' : 'Alles im Raum' },
  { value: 'main', label: 'Nur Deckenlicht' },
  { value: 'accent', label: 'Nur Stimmungslicht' },
  { value: 'house', label: 'Ganzes Haus' },
  { value: 'own', label: 'Eigene Auswahl' },
];
const SHADE_OPTIONS = [
  { value: 'room', label: 'Alle im Raum' },
  { value: 'house', label: 'Ganzes Haus' },
  { value: 'own', label: 'Eigene Auswahl' },
];

function KeyControl({
  services, project, floor, device, index, deviceKey, name, roomId,
}: {
  services: EditorServices;
  project: Project;
  floor: Floor;
  device: PlacedObject;
  index: number;
  deviceKey: DeviceKey;
  name: string;
  roomId: Id | null;
}) {
  const shutter = deviceKey.kind === 'shade';
  const choice = shutter ? shadesOf(device, index, deviceKey) : lightsOf(device, index, deviceKey);
  const operated: readonly string[] = shutter ? keyShades(project, floor, device, index).map((shade) => shade.id) : keyLamps(project, floor, device, index).map((lamp) => lamp.ref);
  const targets = (of: Floor): readonly Target[] => (shutter ? floorSwitchShades(of).map((shade) => ({ ...shade, ref: shade.id })) : floorSwitchLamps(of));
  const store = (value: string | readonly string[]) => setSwitchLink(services, device.id, index, (shutter ? { shades: value } : { lights: value }) as SwitchLink);
  const toggle = (ref: string, on: boolean) => store(on ? [...operated, ref] : operated.filter((entry) => entry !== ref));
  const usual = shutter ? (deviceKey.shades ?? 'room') : (deviceKey.lights ?? 'all');
  const kind = shutter ? 'Rollläden' : deviceKey.kind === 'dimmer' ? 'Licht (dimmbar)' : 'Licht';
  const title = name ? `${name}: ${kind}` : kind;

  const all = project.floors.flatMap((entry) => targets(entry));
  const here = targets(floor).filter((target) => target.roomId === roomId);
  const rooms = project.floors.flatMap((entry) =>
    [...entry.rooms.map((room) => ({ id: room.id as Id | null, name: room.name })), { id: null, name: 'Draußen' }]
      .filter((room) => !(entry.id === floor.id && room.id === roomId))
      .map((room) => ({ key: `${entry.id}|${room.id}`, name: project.floors.length > 1 ? `${entry.name}, ${room.name}` : room.name, targets: targets(entry).filter((target) => target.roomId === room.id) }))
      .filter((room) => room.targets.length > 0),
  );
  const elsewhere = operated.filter((ref) => !here.some((target) => target.ref === ref)).length;
  const check = (target: Target) => (
    <label key={target.ref} className="led-switch">
      <input type="checkbox" checked={operated.includes(target.ref)} onChange={(event) => toggle(target.ref, event.target.checked)} />
      {target.name}
    </label>
  );
  const noun = shutter ? 'Rollläden' : 'Lampen';
  return (
    <div className="switch-key">
      <SelectRow
        title={title}
        value={typeof choice === 'string' ? choice : 'own'}
        options={shutter ? SHADE_OPTIONS : LIGHT_OPTIONS(roomId === null)}
        // The own selection starts with what the key operated before
        onChange={(value) => (value === 'own' ? store(operated) : value === usual ? setSwitchLink(services, device.id, index, {}) : store(value))}
      />
      {typeof choice === 'string' ? (
        <p className={operated.length ? 'note' : 'note switch-empty'}>
          {operated.length ? `Schaltet ${operated.length} ${operated.length === 1 ? (shutter ? 'Rollladen' : 'Lampe') : noun}.` : emptyText(shutter, choice)}
        </p>
      ) : (
        <div className="switch-list">
          {here.map(check)}
          {!here.length && <p className="note">{all.length ? `Hier im Raum gibt es keine ${noun}.` : emptyText(shutter, 'house')}</p>}
          {rooms.length > 0 && (
            <More label="Andere Räume" hint={elsewhere ? `${elsewhere} gewählt` : undefined}>
              {rooms.map((room) => (
                <div key={room.key}>
                  <strong className="switch-room">{room.name}</strong>
                  {room.targets.map(check)}
                </div>
              ))}
            </More>
          )}
        </div>
      )}
    </div>
  );
}

const emptyText = (shutter: boolean, choice: string): string =>
  shutter
    ? `${choice === 'house' ? 'Im Haus' : 'In diesem Raum'} gibt es noch keinen Rollladen. Fenster anklicken und dort „Sonnenschutz“ wählen.`
    : `${choice === 'house' ? 'Im Haus' : 'Hier'} gibt es dafür noch keine Lampe.`;
