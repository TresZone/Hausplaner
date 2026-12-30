import { useState } from 'react';
import { activeFloor, decorateHouse, decorateObjects, decoratePlace, type EditorServices } from '../editor2d/actions';
import { objectItem } from '../catalog/objectItem';
import { type DecorHost, type DecorPlace, decorHosts, decorPlaces } from '../model/decor';
import type { Floor, Id, PlacedObject, Project, Room } from '../model/types';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon } from './icons';
import { Info, Switch, SwitchRow } from './Info';

/**
 * Decoration room by room. Every place says what stands there before it is switched on: the room names its
 * furniture, the furniture names its things. The same list serves the panel and the card in the 3D view.
 */

const TAKEN = 'Hier steht schon etwas';
const INFO =
  'Die App stellt passende Dinge auf deine Möbel, etwa Geschirr, Bücher oder Kissen. Wo schon etwas steht, kommt nichts dazu. Du siehst sie im Plan und in 3D.';

const hostName = ({ object }: DecorHost): string => object.label ?? objectItem(object).name;

/** Hosts that can really be switched (somewhere is room left). */
const open = (hosts: readonly DecorHost[]) => hosts.filter((host) => host.pieces !== '');

/** Furniture of a room as one line: "Esstisch, Sideboard, 2 × Nachttisch". */
export function hostSummary(hosts: readonly DecorHost[]): string {
  const counts = new Map<string, number>();
  for (const host of hosts) counts.set(hostName(host), (counts.get(hostName(host)) ?? 0) + 1);
  return [...counts].map(([name, count]) => (count > 1 ? `${count} × ${name}` : name)).join(', ');
}

/** What the line of a room says: its furniture, or how much of it is decorated when only some is. */
export function placeSummary(place: DecorPlace): string {
  const hosts = open(place.hosts);
  if (hosts.length === 0) return TAKEN;
  const on = hosts.filter((host) => host.on).length;
  return on > 0 && on < hosts.length ? `${on} von ${hosts.length} Möbeln dekoriert` : hostSummary(hosts);
}

/** One line for the closed group "Deko". */
export function decorSummary(floor: Floor): string {
  const places = decorPlaces(floor).filter((place) => open(place.hosts).length > 0);
  if (places.length === 0) return 'Noch nichts zu dekorieren';
  const on = places.filter((place) => place.hosts.some((host) => host.model)).length;
  if (on === 0) return 'Keine';
  return on === places.length ? 'Überall' : `${on} von ${places.length} Räumen`;
}

/** The furniture of a room with what stands on it, each with its own switch. */
export function DecorHostList({ services, hosts }: { services: EditorServices; hosts: readonly DecorHost[] }) {
  return (
    <ul className="decor-list">
      {hosts.map((host) => (
        <li key={host.object.id}>
          <span className="decor-text">
            <span>{hostName(host)}</span>
            <small>{host.pieces || TAKEN}</small>
          </span>
          <Switch
            label={`Deko: ${hostName(host)}`}
            on={host.model !== null}
            disabled={host.pieces === ''}
            onChange={(on) => decorateObjects(services, [host.object.id], on)}
          />
        </li>
      ))}
    </ul>
  );
}

/** A room as a line that opens: name and furniture on the left, the switch for the whole room on the right. */
function PlaceRow({ services, place, expanded, onExpand }: { services: EditorServices; place: DecorPlace; expanded: boolean; onExpand: () => void }) {
  const free = open(place.hosts);
  return (
    <li className={`decor-place${expanded ? ' open' : ''}`}>
      <div className="decor-row">
        <button type="button" className="decor-open" aria-expanded={expanded} onClick={onExpand}>
          <Icon name="chevronDown" size={18} />
          <span className="decor-text">
            <span>{place.name}</span>
            <small>{placeSummary(place)}</small>
          </span>
        </button>
        <Switch
          label={`Deko: ${place.name}`}
          on={free.some((host) => host.on)}
          disabled={free.length === 0}
          onChange={(on) => decoratePlace(services, place.id, on)}
        />
      </div>
      {expanded && <DecorHostList services={services} hosts={place.hosts} />}
    </li>
  );
}

/** Everything in the house that can be decorated. */
export const houseHosts = (project: Project) => open(project.floors.flatMap(decorHosts));

/** All rooms of the active floor, and one switch for the whole house. */
export function DecorSection({ services, onShow }: { services: EditorServices; /** A room was opened: the 3D view turns to it. */ onShow?: (place: DecorPlace) => void }) {
  const project = useStore(services.project, (s) => s.project);
  useStore(services.editor, (s) => s.activeFloorId);
  const [opened, setOpened] = useState<Id | null | undefined>(undefined);
  const floor = activeFloor(services);
  const places = decorPlaces(floor);
  const all = houseHosts(project);
  if (all.length === 0) {
    return (
      <div className="heading-row">
        <span>Noch keine passenden Möbel</span>
        <Info label="Deko">Stell zum Beispiel einen Esstisch, ein Bett, ein Sideboard oder einen Waschtisch auf.</Info>
      </div>
    );
  }
  return (
    <>
      <SwitchRow title="Ganzes Haus" info={INFO} on={all.every((host) => host.on)} onChange={(on) => decorateHouse(services, on)} />
      {places.length > 0 ? (
        <ul className="decor-places">
          {places.map((place) => (
            <PlaceRow
              key={place.id ?? 'outside'}
              services={services}
              place={place}
              expanded={opened === place.id}
              onExpand={() => {
                setOpened(opened === place.id ? undefined : place.id);
                if (opened !== place.id) onShow?.(place);
              }}
            />
          ))}
        </ul>
      ) : (
        <p className="note">In diesem Geschoss gibt es nichts zu dekorieren.</p>
      )}
    </>
  );
}

/** Decoration in the properties of a room. */
export function RoomDecor({ services, room }: { services: EditorServices; room: Room }) {
  const place = decorPlaces(activeFloor(services)).find((entry) => entry.id === room.id);
  if (!place) return null;
  return (
    <>
      <SwitchRow
        title="Deko"
        info={INFO}
        on={open(place.hosts).some((host) => host.on)}
        onChange={(on) => decoratePlace(services, room.id, on)}
      />
      <DecorHostList services={services} hosts={place.hosts} />
    </>
  );
}

/** Decoration in the properties of selected furniture; nothing for furniture that has none. */
export function ObjectDecor({ services, objects }: { services: EditorServices; objects: readonly PlacedObject[] }) {
  const ids = new Set(objects.map((object) => object.id));
  const hosts = decorHosts(activeFloor(services)).filter((host) => ids.has(host.object.id));
  if (hosts.length !== objects.length) return null;
  const free = open(hosts);
  if (free.length === 0) return null;
  const pieces = [...new Set(free.map((host) => host.pieces))].join(', ');
  return (
    <div className="decor-row">
      <span className="decor-text">
        <span>Deko</span>
        <small>{pieces}</small>
      </span>
      <Switch
        label="Deko"
        on={free.some((host) => host.on)}
        onChange={(on) => decorateObjects(services, free.map((host) => host.object.id), on)}
      />
    </div>
  );
}

/** Second page of the settings in the 3D view, where no panel is on screen. */
export function DecorCard({ onBack, onClose, onShow }: { onBack: () => void; onClose: () => void; onShow: (place: DecorPlace) => void }) {
  const services = useServices();
  return (
    <div className="light-card decor-card" role="dialog" aria-label="Deko">
      <div className="light-card-header">
        <button type="button" className="decor-back" onClick={onBack} title="Zurück zu den Einstellungen">
          <Icon name="chevronLeft" size={20} />
          <strong>Deko</strong>
        </button>
        <button className="icon-button" onClick={onClose} aria-label="Schließen" title="Schließen">
          <Icon name="close" />
        </button>
      </div>
      <DecorSection services={services} onShow={onShow} />
    </div>
  );
}
