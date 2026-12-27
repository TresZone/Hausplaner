import { findCatalogItem } from '../catalog/catalog';
import { duplicateObjects, type EditorServices, activeFloor, resetObjectSize, setRoofElementSize } from '../editor2d/actions';
import { fitRoofElement, overlappingRoofElements, roofElementSize, type RoofElementSize } from '../model/roofElements';
import type { PlacedObject } from '../model/types';
import { formatMeters } from '../utils/format';
import { Icon } from './icons';
import { Info } from './Info';
import { NumberField } from './NumberField';

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Panel of roof windows and dormers (format 20): sizes along the slope and heights above the floor. */
export function RoofElementProperties({ services, objects }: { services: EditorServices; objects: readonly PlacedObject[] }) {
  const floor = activeFloor(services);
  const ids = objects.map((object) => object.id);
  const sizes = objects.map((object) => roofElementSize(floor, object));
  const first = sizes[0];
  const title = objects.length === 1 ? findCatalogItem(objects[0]!.catalogId).name : `${objects.length} Dachelemente`;
  if (!first || sizes.some((size) => !size)) {
    return (
      <>
        <h2>{title}</h2>
        <div className="heading-row">
          <span>Braucht ein Sattel- oder Pultdach</span>
          <Info label={title}>
            Stell das Dach ohne Auswahl unter „Dach“ ein. Solange bleibt dieses Teil im Plan stehen, wird aber nicht gebaut.
          </Info>
        </div>
      </>
    );
  }
  const same = (pick: (size: RoofElementSize) => number | null): number | null => {
    const values = sizes.map((size) => pick(size!));
    const value = values[0] ?? null;
    return value !== null && values.every((other) => other !== null && Math.abs(other - value) < 0.05) ? round1(value) : null;
  };
  const windows = sizes.every((size) => size!.kind === 'window');
  const dormers = sizes.every((size) => size!.kind !== 'window');
  const overlapping = overlappingRoofElements(floor).some((id) => ids.includes(id));
  const misfit = objects.some((object) => fitRoofElement(floor, object) === null);
  return (
    <>
      <h2>{title}</h2>
      <div className="heading-row">
        <span>Im Plan ziehen zum Verschieben</span>
        <Info label={title}>
          {windows
            ? 'Im Plan ziehen verschiebt das Fenster auf der Schräge, auch auf die andere Dachseite.'
            : 'Im Plan ziehen verschiebt die Gaube auf dem Dach. Tiefer heißt: weiter in den Raum und vorn höher.'}
        </Info>
      </div>
      <NumberField label="Breite" value={same((size) => size.width)} unit="cm" min={1} onCommit={(width) => setRoofElementSize(services, ids, { width })} />
      {(windows || dormers) && (
        <NumberField
          label={windows ? 'Länge in der Schräge' : 'Tiefe im Grundriss'}
          value={same((size) => size.length)}
          unit="cm"
          min={1}
          onCommit={(length) => setRoofElementSize(services, ids, { length })}
        />
      )}
      {windows && (
        <NumberField
          label="Unterkante über Boden"
          value={same((size) => size.sill)}
          unit="cm"
          onCommit={(sill) => setRoofElementSize(services, ids, { sill })}
        />
      )}
      {objects.length === 1 && (
        <dl className="facts">
          {windows && first.head !== null && (
            <>
              <dt>Oberkante</dt>
              <dd>{formatMeters(first.head)}</dd>
            </>
          )}
          {dormers && first.inside !== null && (
            <>
              <dt>Raumhöhe vorn</dt>
              <dd>{formatMeters(first.inside)}</dd>
            </>
          )}
          {dormers && (
            <>
              <dt>Fenster</dt>
              <dd>{first.sill !== null && first.head !== null ? `${formatMeters(first.sill)} bis ${formatMeters(first.head)}` : 'zu niedrig dafür'}</dd>
            </>
          )}
          <dt>Gehört zu</dt>
          <dd>{first.loft ? 'Dachboden' : 'den Räumen'}</dd>
        </dl>
      )}
      {overlapping && <p className="error">Liegt auf einem anderen Dachfenster oder einer Gaube. Bitte ein Stück verschieben.</p>}
      {misfit && <p className="error">Passt so nicht auf das Dach. Mach es kleiner oder das Dach steiler.</p>}
      <div className="button-row">
        <button onClick={() => duplicateObjects(services, ids)} title="Daneben noch einmal einsetzen (Strg+D)">
          <Icon name="duplicate" />
          Duplizieren
        </button>
        <button onClick={() => resetObjectSize(services, ids)} title="Größe aus dem Katalog wiederherstellen">
          <Icon name="resetSize" />
          Originalgröße
        </button>
      </div>
    </>
  );
}
