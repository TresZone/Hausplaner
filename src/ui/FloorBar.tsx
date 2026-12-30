import { addCellar, addFloor, switchFloor } from '../editor2d/actions';
import { isCellar } from '../model/cellar';
import { floorsBottomUp } from '../model/stairs';
import type { Floor } from '../model/types';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon } from './icons';

/** Short label of a floor for the floor bar ("EG", "OG", "2. OG", …). */
export function floorShortName(floor: Floor): string {
  const name = floor.name.trim();
  const known: Array<[RegExp, string]> = [
    [/^erdgeschoss$/i, 'EG'],
    [/^(\d+)\.\s*obergeschoss$/i, '$1. OG'],
    [/^obergeschoss$/i, 'OG'],
    [/^dachgeschoss$/i, 'DG'],
    [/^(keller|kellergeschoss|untergeschoss)$/i, 'KG'],
    [/^(\d+)\.\s*untergeschoss$/i, '$1. UG'],
  ];
  for (const [pattern, short] of known) if (pattern.test(name)) return name.replace(pattern, short);
  return name.length <= 4 ? name : name.slice(0, 3);
}

/**
 * Floor switcher in the plan: one button per floor (top floor at the top), "+" to add a floor on top and, as long
 * as there is none, "+ KG" for a cellar below.
 * Name, height, roof and deleting are in the panel when nothing is selected.
 */
export function FloorBar({ readOnly = false }: { readOnly?: boolean } = {}) {
  const services = useServices();
  const project = useStore(services.project, (s) => s.project);
  const activeId = useStore(services.editor, (s) => s.activeFloorId);
  const floors = floorsBottomUp(project).reverse();
  return (
    <div className="floor-bar" data-tour="floors" role="toolbar" aria-label="Geschosse">
      {!readOnly && <button className="icon-button" onClick={() => addFloor(services)} title="Neues Geschoss oben drauf (mit den Außenwänden von unten)" aria-label="Geschoss hinzufügen">
        <Icon name="plus" />
      </button>}
      {floors.map((floor) => (
        <button
          key={floor.id}
          className={`floor-button${floor.id === activeId ? ' active' : ''}`}
          aria-pressed={floor.id === activeId}
          onClick={() => { switchFloor(services, floor.id); if (readOnly) services.editor.set({ wholeHouse: false }); }}
          title={`${floor.name} ${readOnly ? 'ansehen' : 'bearbeiten'}`}
        >
          {floorShortName(floor)}
        </button>
      ))}
      {!readOnly && !floors.some(isCellar) && (
        <button className="floor-button add" onClick={() => addCellar(services)} title="Keller unter dem Haus anlegen (mit den Außenwänden von oben)" aria-label="Keller hinzufügen">
          + KG
        </button>
      )}
    </div>
  );
}
