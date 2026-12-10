import type { EditorServices } from '../editor2d/actions';
import {
  canImportTerrain,
  houseAboveGround,
  importTerrainFiles,
  removeTheTerrain,
  setHouseAboveGround,
  terrainCutoutUrl,
} from '../editor2d/plotActions';
import { pickTerrainFiles } from '../io/terrainImport';
import { formatSeaLevel, formatTerrainHeight, hasTerrain, terrainSurface } from '../model/terrain';
import { formatMeters } from '../utils/format';
import { useStore } from '../utils/store';
import { Icon } from './icons';
import { NumberField } from './NumberField';

/** Download center of the land survey office of Hessen, folder of the terrain model DGM1 (opens in a new tab). */
export const DGM_DOWNLOAD_URL =
  'https://gds.hessen.de/INTERSHOP/web/WFS/HLBG-Geodaten-Site/de_DE/-/EUR/ViewDownloadcenter-Start?path=3D-Daten/Digitales%20Gel%C3%A4ndemodell%20(DGM1)';

/**
 * "Gelände" in the panel of the ground floor (nothing selected, format 12): flat ground, a slope from height
 * points or the heights of an official terrain model (format 13), and how high the house stands above it.
 */
export function TerrainSection({ services }: { services: EditorServices }) {
  const terrain = useStore(services.project, (s) => s.project.site.terrain);
  useStore(services.project, (s) => s.project.floors);
  useStore(services.project, (s) => s.project.site.geo);
  const busy = useStore(services.editor.busy, (s) => s.jobs > 0);
  const surface = hasTerrain(terrain) ? terrainSurface(terrain) : null;
  const above = houseAboveGround(services);
  const grid = terrain?.grid;
  const datum = terrain?.datum;
  const importable = canImportTerrain(services);
  const cutout = terrainCutoutUrl(services);

  let summary = 'Das Gelände ist eben.';
  if (surface && surface.sloped) {
    summary = `Gelände mit Hang: von ${formatTerrainHeight(surface.minHeight)} bis ${formatTerrainHeight(surface.maxHeight)} (Höhenunterschied ${formatMeters(surface.maxHeight - surface.minHeight)}).`;
  } else if (surface) summary = `Das Gelände ist eben und liegt bei ${formatTerrainHeight(surface.minHeight)}.`;

  const importFiles = async () => {
    const files = await pickTerrainFiles();
    if (files.length > 0) await importTerrainFiles(services, files);
  };

  return (
    <section className="plot-section">
      <h3>
        <Icon name="garden" size={18} /> Gelände
      </h3>
      <p className="note">
        {summary}
        {!grid && terrain && terrain.points.length > 0 && ` ${terrain.points.length} ${terrain.points.length === 1 ? 'Höhenpunkt' : 'Höhenpunkte'}.`}
        {grid && ` Aus dem amtlichen Höhenmodell, ${formatMeters(grid.columns * grid.step - grid.step)} × ${formatMeters(grid.rows * grid.step - grid.step)} rund um das Grundstück.`}
      </p>
      {datum !== undefined && <p className="note">±0 (Fußboden Erdgeschoss) liegt auf {formatSeaLevel(datum)}.</p>}
      {above !== null && (
        <>
          <NumberField label="Fußboden über Gelände" value={above} unit="cm" min={-5000} onCommit={(value) => setHouseAboveGround(services, value)} />
          <p className="note">Wie hoch das Erdgeschoss in der Mitte des Hauses über dem Gelände liegt. Ändern setzt das Haus höher oder tiefer.</p>
        </>
      )}
      {cutout && (
        <p className="note">
          Echte Höhen in zwei Schritten: Erst die Höhen rund um dein Grundstück beim Land Hessen herunterladen (eine kleine Datei),
          dann hier öffnen.
        </p>
      )}
      <div className="plot-actions">
        {cutout && (
          <a
            className="button-link"
            href={cutout}
            target="_blank"
            rel="noopener noreferrer"
            title="Lädt beim Land Hessen die Geländehöhen (DGM1) für 180 × 180 m rund um dein Grundstück als kleine Datei herunter"
          >
            <Icon name="download" />
            1. Höhen herunterladen
          </a>
        )}
        <button onClick={() => void importFiles()} disabled={!importable || busy} title="Echte Geländehöhen aus einer GeoTIFF-Datei (z. B. DGM1 Hessen) übernehmen">
          <Icon name="file" />
          {cutout ? '2. Datei öffnen' : 'Höhen aus Datei'}
        </button>
        {hasTerrain(terrain) && (
          <button className="danger" onClick={() => removeTheTerrain(services)} title="Höhenpunkte und Höhenmodell entfernen: der Boden wird wieder eben">
            <Icon name="trash" />
            Gelände entfernen
          </button>
        )}
      </div>
      {cutout ? (
        <p className="note">
          Die Datei landet in deinen Downloads (am iPhone: Dateien › Downloads; zeigt Safari nur ein Bild, über „Teilen › In Dateien
          sichern“). Statt der kleinen Datei geht auch das ganze{' '}
          <a href={DGM_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer">
            Geländemodell DGM1 im Downloadcenter
          </a>
          . Die Datei bleibt auf deinem Gerät.
        </p>
      ) : (
        <p className="note">
          Echte Höhen aus einer Datei gehen, sobald das Grundstück geladen ist. Kostenlos gibt es sie beim Land Hessen:{' '}
          <a href={DGM_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer">
            Geländemodell DGM1 im Downloadcenter
          </a>{' '}
          (ZIP mit GeoTIFF-Dateien, pro Gemeinde).
        </p>
      )}
      {!grid && (
        <p className="note">
          Von Hand geht es im Garten-Werkzeug mit „Höhenpunkt“: Punkte setzen und ihre Höhe eintragen, zum Beispiel an den Ecken des
          Grundstücks und an der Straße (Höhen aus dem Lageplan oder vom Vermesser).
        </p>
      )}
    </section>
  );
}
