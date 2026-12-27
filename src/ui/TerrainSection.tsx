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
import { Heading, More } from './Info';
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

  const importFiles = async () => {
    const files = await pickTerrainFiles();
    if (files.length > 0) await importTerrainFiles(services, files);
  };

  const download = (
    <a href={DGM_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer">
      Geländemodell DGM1 im Downloadcenter
    </a>
  );
  return (
    <div className="plot-section">
      {above !== null && (
        <NumberField
          label="Fußboden über Gelände"
          value={above}
          unit="cm"
          min={-5000}
          info={`So hoch liegt das Erdgeschoss in der Mitte des Hauses über dem Gelände.${datum !== undefined ? ` ±0 (Fußboden Erdgeschoss) liegt auf ${formatSeaLevel(datum)}.` : ''}`}
          onCommit={(value) => setHouseAboveGround(services, value)}
        />
      )}
      <Heading
        title="Echte Höhen"
        info={
          cutout ? (
            <>
              „1. Höhen herunterladen“ holt vom Land Hessen eine kleine Datei mit den Höhen rund um dein Grundstück (am iPhone: Teilen › „In Dateien
              sichern“). Dann „2. Datei öffnen“. Es geht auch das ganze {download}. Die Datei bleibt auf deinem Gerät.
            </>
          ) : (
            <>Kostenlos beim Land Hessen: {download} (ZIP mit GeoTIFF-Dateien, pro Gemeinde).</>
          )
        }
      />
      {grid ? (
        <p className="note">
          Amtliches Höhenmodell, {formatMeters(grid.columns * grid.step - grid.step)} × {formatMeters(grid.rows * grid.step - grid.step)}
        </p>
      ) : (
        !importable && <p className="note">Geht, sobald dein Grundstück geladen ist.</p>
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
      </div>
      {(!grid || hasTerrain(terrain)) && (
        <More hint={grid ? 'entfernen' : 'Höhen von Hand'}>
          {!grid && (
            <p className="note">
              Punkte in den Plan setzen{areas ? ' (auch mit „Höhe“ oben)' : ''} und ihre Höhe eintragen, z. B. aus dem Lageplan.
              {terrain && terrain.points.length > 0 && ` Bisher: ${terrain.points.length}.`}
            </p>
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
            {hasTerrain(terrain) && (
              <button className="danger" onClick={() => removeTheTerrain(services)} title="Höhenpunkte und Höhenmodell entfernen: der Boden wird wieder eben">
                <Icon name="trash" />
                Gelände entfernen
              </button>
            )}
          </div>
        </More>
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
