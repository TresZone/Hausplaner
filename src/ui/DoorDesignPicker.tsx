import { Heading, SwitchRow } from './Info';
import { DOOR_FINISHES, DOOR_STYLES, GARAGE_DOOR_SIZE, LIFT_SLIDE_DOOR_SIZE, TERRACE_DOOR_SIZE, doorSides, hasFrameColors, resolveDoorFinish, resolveDoorStyle } from '../catalog/doors';
import { FrameColorPicker } from './FrameColorPicker';
import { type EditorServices, activeFloor, setOpeningProperties } from '../editor2d/actions';
import { DEFAULT_DOOR } from '../model/factory';
import type { DoorFinish, DoorStyle, Opening } from '../model/types';

/** Small front view of each door design (drawn here, no image files). */
function DoorPreview({ style }: { style: DoorStyle }) {
  const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round' as const };
  return (
    <svg viewBox="0 0 28 44" width="22" height="34" aria-hidden="true">
      {style === 'garage' ? (
        <>
          <rect x="1" y="12" width="26" height="30" rx="1" {...stroke} />
          <path d="M1 19.5h26 M1 27h26 M1 34.5h26" {...stroke} strokeWidth={0.9} />
          <path d="M11 39h6" {...stroke} strokeWidth={2} strokeLinecap="round" />
        </>
      ) : style === 'lift-slide' ? (
        <>
          <rect x="1" y="6" width="26" height="36" rx="1" {...stroke} />
          <rect x="3.5" y="8.5" width="10.5" height="31" fill="currentColor" opacity="0.25" stroke="currentColor" strokeWidth={1} />
          <rect x="14" y="8.5" width="10.5" height="31" fill="currentColor" opacity="0.15" stroke="currentColor" strokeWidth={1} />
          <path d="M6 4h9 M12.5 2.5l2.5 1.5-2.5 1.5" {...stroke} strokeWidth={1} />
        </>
      ) : style === 'passage' ? (
        <>
          <path d="M1 42h5V6h16v36h5" {...stroke} />
          <path d="M1 2h26" {...stroke} strokeWidth={0.9} />
        </>
      ) : (
        <rect x="3" y="2" width="22" height="40" rx="1" {...stroke} />
      )}
      {style === 'panels' && (
        <>
          <rect x="6.5" y="6" width="6.5" height="13" {...stroke} />
          <rect x="15" y="6" width="6.5" height="13" {...stroke} />
          <rect x="6.5" y="23" width="6.5" height="15" {...stroke} />
          <rect x="15" y="23" width="6.5" height="15" {...stroke} />
        </>
      )}
      {style === 'country' && (
        <>
          <path d="M8.5 2v40 M14 2v40 M19.5 2v40" {...stroke} strokeWidth={0.9} />
          <path d="M4 8h20 M4 35h20" {...stroke} strokeWidth={2.4} />
        </>
      )}
      {style === 'glass' && <rect x="7.5" y="6" width="13" height="28" fill="currentColor" opacity="0.25" stroke="currentColor" strokeWidth={1.2} />}
      {style === 'entrance' && (
        <>
          <rect x="8" y="8" width="3.5" height="28" fill="currentColor" opacity="0.25" stroke="currentColor" strokeWidth={1} />
          <path d="M20.5 13v16" {...stroke} strokeWidth={2.2} strokeLinecap="round" />
        </>
      )}
      {style === 'terrace' && <rect x="6" y="5" width="16" height="34" fill="currentColor" opacity="0.25" stroke="currentColor" strokeWidth={1.2} />}
      {style === 'sliding' && <path d="M1 1.5h26 M7 6h12 M16.5 4.5l2.5 1.5-2.5 1.5" {...stroke} strokeWidth={1} />}
      {style !== 'entrance' && style !== 'garage' && style !== 'lift-slide' && style !== 'sliding' && style !== 'passage' && (
        <path d="M21.5 23h-4" {...stroke} strokeWidth={2} strokeLinecap="round" />
      )}
      {style === 'sliding' && <path d="M21.5 19v8" {...stroke} strokeWidth={1.6} strokeLinecap="round" />}
    </svg>
  );
}

/** Design and surface of the selected doors (the 3D view shows them; the plan symbol stays the same). */
export function DoorDesignPicker({ services, doors }: { services: EditorServices; doors: readonly Opening[] }) {
  const floor = activeFloor(services);
  const ids = doors.map((door) => door.id);
  // Doors without a chosen design are shown automatically (front door outside, plain inside)
  const looks = doors.map((door) => {
    const wall = floor.walls.find((candidate) => candidate.id === door.wallId);
    if (!wall) return null;
    const style = resolveDoorStyle(door, doorSides(wall, door, floor.rooms));
    return { style, finish: resolveDoorFinish(door, style), full: door.height >= wall.height - 0.5, room: wall.height };
  });
  const styles = new Set(looks.map((look) => look?.style));
  const finishes = new Set(looks.map((look) => look?.finish));
  const style = styles.size === 1 ? [...styles][0] : undefined;
  const finish = finishes.size === 1 ? [...finishes][0] : undefined;

  const chooseStyle = (value: DoorStyle) => {
    // A garage door in a doorway of normal size: make it as big as a usual garage door (if it fits)
    if (value === 'garage' && doors.every((door) => door.width < GARAGE_DOOR_SIZE.width - 50)) {
      const height = Math.max(GARAGE_DOOR_SIZE.height, ...doors.map((door) => door.height));
      if (setOpeningProperties(services, ids, { doorStyle: value, width: GARAGE_DOOR_SIZE.width, height })) return;
    }
    // A lift-and-slide door is much wider than a room door; a terrace door a little higher
    if (value === 'lift-slide' && doors.every((door) => door.width < LIFT_SLIDE_DOOR_SIZE.width - 60)) {
      const height = Math.max(LIFT_SLIDE_DOOR_SIZE.height, ...doors.map((door) => door.height));
      if (setOpeningProperties(services, ids, { doorStyle: value, width: LIFT_SLIDE_DOOR_SIZE.width, height })) return;
    }
    if (value === 'terrace' && doors.every((door) => door.height < TERRACE_DOOR_SIZE.height)) {
      if (setOpeningProperties(services, ids, { doorStyle: value, height: TERRACE_DOOR_SIZE.height })) return;
    }
    // A new design brings its usual surface, unless one was chosen on purpose
    setOpeningProperties(services, ids, { doorStyle: value });
  };
  /** Open passages: up to the ceiling, or as high as a usual door. */
  const setFullHeight = (full: boolean) =>
    setOpeningProperties(services, ids, { height: full ? Math.min(...looks.map((look) => look?.room ?? Infinity)) : DEFAULT_DOOR.height });
  const chooseFinish = (value: DoorFinish) => setOpeningProperties(services, ids, { doorFinish: value });

  return (
    <>
      <Heading
        title="Design"
        info={
          <>
            Zu sehen in der 3D-Ansicht. Beim Begehen öffnest und schließt du Türen mit F, einem Klick oder der Tür-Taste; in der 3D-Ansicht mit einem
            Doppelklick.
            {style === 'garage' && ' Das Garagentor fährt dabei nach oben unter die Decke, in den Raum hinein.'}
            {style === 'sliding' && ' Die Schiebetür läuft vor der Wand zur Seite; daneben braucht sie so viel freie Wand, wie sie breit ist.'}
            {style === 'passage' && ' Ein Durchgang bleibt immer offen. Die beiden Räume behalten ihre eigenen Namen und Flächen.'}
            {style === 'lift-slide' && ' Der innere Flügel schiebt sich vor den festen Flügel.'}
          </>
        }
      />
      <div className="door-styles" role="radiogroup" aria-label="Design der Tür">
        {DOOR_STYLES.map((option) => {
          const active = style === option.id;
          return (
            <button
              key={option.id}
              role="radio"
              aria-checked={active}
              className={`door-style${active ? ' active' : ''}`}
              onClick={() => chooseStyle(option.id)}
              title={option.description}
            >
              <DoorPreview style={option.id} />
              <span>{option.name}</span>
            </button>
          );
        })}
      </div>
      {style === 'passage' ? (
        <SwitchRow title="Raumhoch" on={looks.every((look) => look?.full)} onChange={setFullHeight} info="Ohne Sturz: Der Durchgang reicht bis zur Decke." />
      ) : style && hasFrameColors(style) ? (
        <FrameColorPicker services={services} openings={doors} />
      ) : (
        <DoorFinishes finish={finish} onChoose={chooseFinish} />
      )}
    </>
  );
}

function DoorFinishes({ finish, onChoose }: { finish: DoorFinish | undefined; onChoose: (finish: DoorFinish) => void }) {
  return (
    <>
      <h3>Oberfläche</h3>
      <div className="site-kinds door-finishes" role="radiogroup" aria-label="Oberfläche der Tür">
        {DOOR_FINISHES.map((option) => (
          <button
            key={option.id}
            role="radio"
            aria-checked={finish === option.id}
            className={`site-kind${finish === option.id ? ' on' : ''}`}
            onClick={() => onChoose(option.id)}
          >
            <span className="swatch" style={{ background: option.color }} aria-hidden="true" />
            {option.name}
          </button>
        ))}
      </div>
    </>
  );
}
