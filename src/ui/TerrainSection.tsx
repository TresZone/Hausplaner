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
import { InfoNote } from './PanelGroup';
import { COMPACT_QUERY } from './preferences';
import { useMediaQuery } from './useMediaQuery';
import { applyAreaTool } from './workAreas';
import type { Terrain } from '../model/types';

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
  const above = houseAboveGround(services);
  const grid = terrain?.grid;
  const datum = terrain?.datum;
  const importable = canImportTerrain(services);
  const cutout = terrainCutoutUrl(services);
  const compact = useMediaQuery(COMPACT_QUERY);
  const areas = useStore(services.editor, (s) => s.layout === 'areas');
  const heightTool = useStore(services.editor, (s) => s.tool === 'site' && s.siteKind === 'height');

  const summary = terrainSummary(terrain);

  const importFiles = async () => {
    const files = await pickTerrainFiles();
    if (files.length > 0) await importTerrainFiles(services, files);
  };

  return (
    <div className="plot-section">
      <p className="note">
        {summary}.
        {!grid && terrain && terrain.points.length > 0 && ` ${terrain.points.length} ${terrain.points.length === 1 ? 'Höhenpunkt' : 'Höhenpunkte'}.`}
        {grid && ` Aus dem amtlichen Höhenmodell, ${formatMeters(grid.columns * grid.step - grid.step)} × ${formatMeters(grid.rows * grid.step - grid.step)} rund um das Grundstück.`}
      </p>
      {datum !== undefined && <p className="note">±0 (Fußboden Erdgeschoss) liegt auf {formatSeaLevel(datum)}.</p>}
      {above !== null && (
        <>
          <NumberField label="Fußboden über Gelände" value={above} unit="cm" min={-5000} onCommit={(value) => setHouseAboveGround(services, value)} />
          <InfoNote label="Was heißt „Fußboden über Gelände“?">
            Wie hoch das Erdgeschoss in der Mitte des Hauses über dem Gelände liegt. Ändern setzt das Haus höher oder tiefer.
          </InfoNote>
        </>
      )}
      <div className="plot-actions">
        {!grid && (
          <button
            className={heightTool ? 'active' : undefined}
            aria-pressed={heightTool}
            onClick={() => applyAreaTool(services, 'height', compact)}
            title="Höhenpunkte im Plan setzen, danach ihre Höhe eintragen"
          >
            <Icon name="terrain" />
            Höhenpunkt setzen
          </button>
        )}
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
        <InfoNote label="Wie komme ich an die echten Höhen?">
          Erst „1. Höhen herunterladen“: Das Land Hessen schickt eine kleine Datei mit den Höhen rund um dein Grundstück in deine
          Downloads (am iPhone zeigt Safari sie oft als Bild, dann über Teilen › „In Dateien sichern“). Dann „2. Datei öffnen“. Statt
          der kleinen Datei geht auch das ganze{' '}
          <a href={DGM_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer">
            Geländemodell DGM1 im Downloadcenter
          </a>
          . Die Datei bleibt auf deinem Gerät.
        </InfoNote>
      ) : (
        <p className="note">
          Echte Höhen gehen, sobald das Grundstück geladen ist. Kostenlos gibt es sie beim Land Hessen:{' '}
          <a href={DGM_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer">
            Geländemodell DGM1 im Downloadcenter
          </a>{' '}
          (ZIP mit GeoTIFF-Dateien, pro Gemeinde).
        </p>
      )}
      {!grid && (
        <InfoNote label="Höhen von Hand setzen">
          Mit „Höhenpunkt setzen“{areas ? ' (oder „Höhe“ oben)' : ''}: Punkte in den Plan setzen und ihre Höhe eintragen, zum Beispiel
          an den Ecken des Grundstücks und an der Straße (Höhen aus dem Lageplan oder vom Vermesser).
        </InfoNote>
      )}
    </div>
  );
}

/** One line about the ground ("eben", "Hang …"), also the summary of the closed group "Gelände". */
export function terrainSummary(terrain: Terrain | undefined): string {
  const surface = hasTerrain(terrain) ? terrainSurface(terrain) : null;
  if (surface && surface.sloped) {
    return `Hang von ${formatTerrainHeight(surface.minHeight)} bis ${formatTerrainHeight(surface.maxHeight)} (${formatMeters(surface.maxHeight - surface.minHeight)} Unterschied)`;
  }
  if (surface) return `Eben, bei ${formatTerrainHeight(surface.minHeight)}`;
  return 'Eben';
}
