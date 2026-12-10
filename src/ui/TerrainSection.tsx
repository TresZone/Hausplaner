import type { EditorServices } from '../editor2d/actions';
import { houseAboveGround, removeTheTerrain, setHouseAboveGround } from '../editor2d/plotActions';
import { formatTerrainHeight, hasTerrain, terrainSurface } from '../model/terrain';
import { formatMeters } from '../utils/format';
import { useStore } from '../utils/store';
import { Icon } from './icons';
import { NumberField } from './NumberField';

/**
 * "Gelände" in the panel of the ground floor (nothing selected, format 12): flat ground or a slope from height
 * points, and how high the house stands above it.
 */
export function TerrainSection({ services }: { services: EditorServices }) {
  const terrain = useStore(services.project, (s) => s.project.site.terrain);
  useStore(services.project, (s) => s.project.floors);
  const sloped = hasTerrain(terrain) ? terrainSurface(terrain) : null;
  const above = houseAboveGround(services);

  let summary = 'Das Gelände ist eben.';
  if (sloped && sloped.sloped) {
    summary = `Gelände mit Hang: von ${formatTerrainHeight(sloped.minHeight)} bis ${formatTerrainHeight(sloped.maxHeight)} (Höhenunterschied ${formatMeters(sloped.maxHeight - sloped.minHeight)}).`;
  } else if (sloped) summary = `Das Gelände ist eben und liegt bei ${formatTerrainHeight(sloped.minHeight)}.`;

  return (
    <section className="plot-section">
      <h3>
        <Icon name="garden" size={18} /> Gelände
      </h3>
      <p className="note">
        {summary}
        {terrain && terrain.points.length > 0 && ` ${terrain.points.length} ${terrain.points.length === 1 ? 'Höhenpunkt' : 'Höhenpunkte'}.`}
      </p>
      {above !== null && (
        <>
          <NumberField label="Fußboden über Gelände" value={above} unit="cm" min={-5000} onCommit={(value) => setHouseAboveGround(services, value)} />
          <p className="note">Wie hoch das Erdgeschoss in der Mitte des Hauses über dem Gelände liegt. Ändern setzt das Haus höher oder tiefer.</p>
        </>
      )}
      <p className="note">
        Einen Hang zeichnest du im Garten-Werkzeug mit „Höhenpunkt“: Punkte setzen und ihre Höhe eintragen, zum Beispiel
        an den Ecken des Grundstücks und an der Straße (Höhen aus dem Lageplan oder vom Vermesser).
      </p>
      {hasTerrain(terrain) && (
        <div className="plot-actions">
          <button className="danger" onClick={() => removeTheTerrain(services)} title="Alle Höhenpunkte entfernen: der Boden wird wieder eben">
            <Icon name="trash" />
            Gelände entfernen
          </button>
        </div>
      )}
    </section>
  );
}
