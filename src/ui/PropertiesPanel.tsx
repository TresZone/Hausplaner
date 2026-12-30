import { atticShape, hasAtticRooms, isRoofElement } from '../model/attic';
import { atticPlan, floorLivingArea, tooHighForSlope } from '../model/atticPlan';
import { isAtticLadder, ladderTarget, landingHeadroom, loftHeight, openingRoom } from '../model/building';
import { RoofElementProperties } from './RoofElementProperties';
import { useEffect, useMemo, useState } from 'react';
import { ObjectLights, RoomLights, RoomSpots } from './IndirectLighting';
import { DecorSection, decorSummary, houseHosts, ObjectDecor, RoomDecor } from './DecorSection';
import { FurnitureDesignPicker } from './FurnitureDesignPicker';
import { findCatalogItem } from '../catalog/catalog';
import { objectItem } from '../catalog/objectItem';
import { PLACEHOLDER_COLOR, isPlaceholderId } from '../catalog/items/placeholder';
import { CUSTOM_STAIR_ID } from '../catalog/stairs';
import { DEFAULT_MATERIALS } from '../catalog/materials';
import { objectSize } from '../catalog/placement';
import {
  activeFloor,
  deleteSelection,
  groundFloor,
  duplicateObjects,
  mirrorObjects,
  setFolded,
  setObjectColor,
  setObjectLabel,
  floorArea,
  openingStartDistance,
  renameRoom,
  resetObjectSize,
  removeFloor,
  shiftFloor,
  renameFloor,
  renameProject,
  resolveSelection,
  rotateObjects,
  selectionCount,
  setFloorHeight,
  setNeighbourHeight,
  setSiteAreaKind,
  setTerrainHeight,
  setLampBrightness,
  setObjectProperties,
  setOpeningProperties,
  setOpeningStartDistance,
  setWallLength,
  setWallProperties,
  setFacadeMaterial,
  setRoomSurfaceMaterial,
  setRoomWallsMaterial,
  setWallSideMaterial,
  type EditorServices,
} from '../editor2d/actions';
import { wallLength } from '../model/queries';
import { isBuried } from '../model/cellar';
import { isPlatform, isVoid } from '../model/platforms';
import { roomAreaSquareMeters } from '../model/rooms';
import { wallSideRooms } from '../model/surfaces';
import { isPassage } from '../catalog/doors';
import { SwitchControls } from './SwitchControls';
import { ExteriorFields } from './ExteriorFields';
import { DoorDesignPicker } from './DoorDesignPicker';
import { WindowPicker } from './WindowPicker';
import { FrameColorPicker } from './FrameColorPicker';
import { StairRailingPicker } from './StairRailingPicker';
import { ShelfSidesPicker } from './ShelfSidesPicker';
import { StairConfigEditor } from './StairConfigEditor';
import { PlanOrientation } from './PlanOrientation';
import { Heading, Info, More } from './Info';
import { PanelGroup } from './PanelGroup';
import { NEIGHBOUR_HEIGHT, type Floor, type Opening, type PlacedObject, type Roof, type Room, type SiteArea, type TerrainPoint, TERRAIN_HEIGHT_RANGE, type Wall } from '../model/types';
import { MAX_FLOOR_HEIGHT, MIN_FLOOR_HEIGHT } from '../model/projectCommands';
import { floorAbove, floorsBottomUp } from '../model/stairs';
import { SITE_KINDS, siteKindInfo } from '../editor2d/renderer';
import { polygonArea } from '../utils/geometry';
import { polygonPerimeter } from '../utils/geometry';
import { formatMeters, formatSquareMeters } from '../utils/format';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon } from './icons';
import { MaterialPicker } from './MaterialPicker';
import { NumberField } from './NumberField';
import { plotSummary, PlotSection, SurroundingsSection, surroundingsSummary } from './PlotSection';
import { TerrainSection, terrainSummary } from './TerrainSection';
import { mainParcel } from '../model/parcels';
import { ShadePicker } from './ShadePicker';
import { HousePlinth, RoomStrip, WallPanelsGroup } from './WallPanels';
import { AnnexRoofLinks, AnnexRoofSettings, annexRoofSummary, namedParts, ROOF_NAMES, RoofSettings } from './RoofSettings';

/** Same value for all items -> that value, otherwise null ("mixed"). */
/** The shared material id of several surfaces, or "mixed" when they differ. */
function commonMaterial(values: readonly (string | undefined)[]): string | undefined | 'mixed' {
  const first = values[0];
  return values.every((value) => value === first) ? first : 'mixed';
}

const WALL_GROUPS = ['paint', 'plaster', 'tiles', 'wood'] as const;
const FLOOR_GROUPS = ['wood', 'tiles', 'textile', 'plaster'] as const;
const CEILING_GROUPS = ['paint', 'wood', 'plaster'] as const;
const FACADE_GROUPS = ['plaster', 'paint', 'wood'] as const;

/** Material rows for the two sides of the selected walls. */
function WallMaterials({ services, walls }: { services: EditorServices; walls: readonly Wall[] }) {
  const floor = activeFloor(services);
  const ids = walls.map((wall) => wall.id);
  const sides = walls.map((wall) => wallSideRooms(wall, floor.rooms));
  const sideLabel = (side: 'left' | 'right', letter: string) => {
    if (walls.length !== 1) return `Seite ${letter}`;
    const room = sides[0]![side];
    return `Seite ${letter} · ${room ? room.name : 'Außen'}`;
  };
  const fallback = (side: 'left' | 'right') =>
    sides.every((rooms) => !rooms[side]) ? DEFAULT_MATERIALS.facade : DEFAULT_MATERIALS.wall;
  return (
    <>
      <Heading title="Oberflächen" info="Seite A und B sind die beiden Wandflächen. Die Farben siehst du in der 3D-Ansicht." />
      <MaterialPicker
        label={sideLabel('left', 'A')}
        value={commonMaterial(walls.map((wall) => wall.materialLeftId))}
        fallbackId={fallback('left')}
        groups={WALL_GROUPS}
        onChange={(material, mergeKey) => setWallSideMaterial(services, ids, 'left', material, mergeKey)}
      />
      <MaterialPicker
        label={sideLabel('right', 'B')}
        value={commonMaterial(walls.map((wall) => wall.materialRightId))}
        fallbackId={fallback('right')}
        groups={WALL_GROUPS}
        onChange={(material, mergeKey) => setWallSideMaterial(services, ids, 'right', material, mergeKey)}
      />
    </>
  );
}

function common<T>(items: readonly T[], pick: (item: T) => number): number | null {
  const first = items[0];
  if (first === undefined) return null;
  const value = pick(first);
  return items.every((item) => pick(item) === value) ? value : null;
}

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Title for the panel header / collapsed bottom sheet. */
export function useSelectionTitle(): string {
  const services = useServices();
  useStore(services.project, (s) => s.project);
  const selectedIds = useStore(services.editor, (s) => s.selectedIds);
  const floor = activeFloor(services);
  const selection = resolveSelection(floor, selectedIds, services.project.project.site);
  const { walls, openings, rooms, objects, siteAreas } = selection;
  const count = selectionCount(selection);
  const area = useStore(services.editor, (s) => (s.layout === 'areas' ? s.workArea : null));
  if (count === 0 && area === 'garden') return 'Garten';
  if (count === 0 && area === 'plot') return 'Grundstück';
  if (count === 0) return `${floor.name} · ${formatSquareMeters(floorArea(floor))}`;
  if (count === 1 && siteAreas[0]) return siteKindInfo(siteAreas[0].kind).name;
  if (count === selection.terrainPoints.length) return count === 1 ? 'Höhenpunkt' : `${count} Höhenpunkte`;
  if (count === 1 && objects[0]) return objectItem(objects[0]).name;
  if (count === 1 && rooms[0]) return rooms[0].name;
  if (count === 1 && walls[0]) return 'Wand';
  if (count === 1 && openings[0]) return openings[0].kind === 'door' ? 'Tür' : 'Fenster';
  return `${count} Elemente ausgewählt`;
}

export function PropertiesPanel() {
  const services = useServices();
  useStore(services.project, (s) => s.project); // re-render on model changes
  const selectedIds = useStore(services.editor, (s) => s.selectedIds);
  useStore(services.editor, (s) => s.activeFloorId);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [selectedIds]);

  const floor = activeFloor(services);
  const selection = resolveSelection(floor, selectedIds, services.project.project.site);
  const count = selectionCount(selection);

  /** Runs a change of doors/windows and shows a message if it does not fit. */
  const tryOpening = (ok: boolean) =>
    setError(ok ? null : 'Passt so nicht: Die Öffnung muss ganz in der Wand liegen und darf nichts anderes überlappen.');

  let content;
  if (count === 0) content = <FloorSummary services={services} />;
  else if (selection.walls.length === count) content = <WallProperties services={services} walls={selection.walls} />;
  else if (selection.openings.length === count)
    content = <OpeningProperties services={services} openings={selection.openings} onResult={tryOpening} />;
  else if (selection.objects.length === count)
    content = selection.objects.every(isRoofElement)
      ? <RoofElementProperties services={services} objects={selection.objects} />
      : <ObjectProperties services={services} objects={selection.objects} />;
  else if (selection.siteAreas.length === count)
    content = <SiteAreaProperties services={services} areas={selection.siteAreas} />;
  else if (selection.terrainPoints.length === count)
    content = <TerrainPointProperties services={services} points={selection.terrainPoints} />;
  else if (selection.rooms.length === 1 && count === 1 && selection.rooms[0])
    content = <RoomProperties services={services} room={selection.rooms[0]} />;
  else content = <h2>{count} Elemente</h2>;

  return (
    <div className="panel-content" key={selectedIds.join(',')}>
      {content}
      {error && <p className="error">{error}</p>}
      {count > 0 && selection.rooms.length < count && (
        <button className="danger" onClick={() => deleteSelection(services)} title="Löschen (Entf)">
          <Icon name="trash" />
          Löschen
        </button>
      )}
    </div>
  );
}

/** One line for the closed group "Geschoss": height, rooms and area. */
export function floorSummaryLine(floor: Floor): string {
  const parts = [`${formatMeters(floor.height)} hoch`];
  if (floor.rooms.length > 0) parts.push(`${floor.rooms.length} ${floor.rooms.length === 1 ? 'Raum' : 'Räume'}`, formatSquareMeters(floorArea(floor)));
  else if (floor.walls.length > 0) parts.push(`${floor.walls.length} ${floor.walls.length === 1 ? 'Wand' : 'Wände'}`);
  else parts.push('noch leer');
  return parts.join(' · ');
}

/** One line for the closed group "Dach". */
export function roofSummary(roof: Roof | null | undefined): string {
  if (!roof) return 'Kein Dach';
  if (roof.kind === 'flat') return 'Flachdach';
  const knee = roof.knee !== undefined ? `, Kniestock ${String(Math.round(roof.knee * 10) / 10).replace('.', ',')} cm` : '';
  return `${ROOF_NAMES[roof.kind]}, ${String(roof.pitch).replace('.', ',')}°${knee}`;
}

function FloorSummary({ services }: { services: EditorServices }) {
  const floor = activeFloor(services);
  const totalLength = floor.walls.reduce((sum, wall) => sum + wallLength(wall), 0);
  const project = services.project.project;
  const site = project.site;
  const online = project.mode === 'online';
  const showAerial = useStore(services.editor, (s) => s.showAerial);
  // "Arbeitsbereiche": each area shows only its own part of the panel; "Klassisch" shows everything
  const area = useStore(services.editor, (s) => (s.layout === 'areas' ? s.workArea : null));
  const isTop = floorAbove(project, floor) === undefined;
  const isGround = groundFloor(project)?.id === floor.id;
  const hasWalls = project.floors.some((candidate) => candidate.walls.length > 0);
  const plotLoaded = mainParcel(site) !== undefined;
  const show = (part: 'build' | 'furnish' | 'garden' | 'plot') => area === null || area === part;
  // Parts of this floor without a floor above (format 15): they get their own roof here
  const annexes = useMemo(() => (isTop ? [] : isBuried(project, floor) ? [] : namedParts(project).filter((entry) => entry.floor.id === floor.id)), [project, floor.id, isTop]);

  const rooms =
    floor.rooms.length > 0 ? (
      <>
        <Heading title="Räume" info="Räume entstehen von selbst, sobald Wände einen Bereich ganz umschließen. Zum Ändern von Boden, Wänden und Decke den Raum antippen." />
        <ul className="rooms">
          {floor.rooms.map((room) => (
            <li key={room.id}>
              <button className="link" onClick={() => services.editor.set({ tool: 'select', selectedIds: [room.id] })}>
                {room.name}
              </button>
              <span>{formatSquareMeters(roomAreaSquareMeters(room))}</span>
            </li>
          ))}
          <li className="total">
            <span>Summe Nettofläche</span>
            <span>{formatSquareMeters(floorArea(floor))}</span>
          </li>
          {atticPlan(floor) && (
            <li className="total">
              <span>{floor.roof?.knee !== undefined ? 'Wohnfläche (mit Schrägen)' : 'Wohnfläche (ohne Luftraum)'}</span>
              <span>{formatSquareMeters(floorLivingArea(floor))}</span>
            </li>
          )}
        </ul>
      </>
    ) : (
      <p className="note">Noch keine Räume: Sie entstehen aus geschlossenen Wänden.</p>
    );

  const decorGroup = houseHosts(project).length > 0 && (
    <PanelGroup id="decor" icon="decor" title="Deko" summary={decorSummary(floor)}>
      <DecorSection services={services} />
    </PanelGroup>
  );
  const plotGroups = (
    <PanelGroup id="plot" icon="plot" title="Grundstück" summary={plotSummary(site)} defaultOpen={!plotLoaded} tour="plot">
      <PlotSection services={services} />
    </PanelGroup>
  );
  const terrainGroup = (
    <PanelGroup id="terrain" icon="terrain" title="Gelände" summary={terrainSummary(site.terrain)}>
      <TerrainSection services={services} />
    </PanelGroup>
  );
  const surroundingsGroup = plotLoaded && (
    <PanelGroup id="surroundings" icon="image" title="Umgebung und Luftbild" summary={surroundingsSummary(site, online, showAerial)}>
      <SurroundingsSection services={services} />
    </PanelGroup>
  );
  const notOnGround = !isGround && (
    <p className="note">Wechsle dafür ins Erdgeschoss.</p>
  );

  return (
    <>
      <h2>{area === 'garden' ? 'Garten' : area === 'plot' ? 'Grundstück' : floor.name}</h2>
      {show('build') && <HouseName services={services} />}
      {show('build') && (
        <PanelGroup id="floor" icon="floors" title="Geschoss" summary={floorSummaryLine(floor)} defaultOpen>
          <FloorSettings services={services} floor={floor} />
          {area === null && rooms}
          {floor.walls.length > 0 && (
            <>
              <Heading
                title="Außen"
                info={
                  area === null
                    ? 'Böden, Wände und Decken einzelner Räume änderst du, wenn du den Raum auswählst.'
                    : 'Böden, Wände und Decken der Räume stellst du unter „Einrichten“ ein: dort den Raum antippen.'
                }
              />
              <FacadeMaterial services={services} />
            </>
          )}
          {!isTop && (
            <div className="heading-row">
              <span>{annexes.length > 0 ? 'Hauptdach: im obersten Geschoss' : 'Dach: im obersten Geschoss'}</span>
              <Info label="Wo ist das Dach?">
                {annexes.length > 0
                  ? 'Das Hauptdach stellst du im obersten Geschoss ein. Die Teile dieses Geschosses ohne Geschoss darüber haben ihr eigenes Dach: siehe „Dach“ unten.'
                  : 'Das Dach stellst du im obersten Geschoss ein. Teile dieses Geschosses ohne Geschoss darüber (z. B. eine Garage) bekommen in 3D von selbst ein Flachdach.'}
              </Info>
            </div>
          )}
          <More hint={project.floors.length > 1 ? 'Verschieben, löschen, Zahlen' : 'Ausrichtung, Zahlen'}>
            <FloorActions services={services} floor={floor} />
            {hasWalls && !(isGround && plotLoaded) && <PlanOrientation services={services} />}
            <dl className="facts">
              <dt>Wände</dt>
              <dd>
                {floor.walls.length} · {formatMeters(totalLength)}
              </dd>
              <dt>Türen / Fenster</dt>
              <dd>
                {floor.openings.filter((o) => o.kind === 'door').length} /{' '}
                {floor.openings.filter((o) => o.kind === 'window').length}
              </dd>
              <dt>Möbel</dt>
              <dd>{floor.objects.length}</dd>
            </dl>
          </More>
        </PanelGroup>
      )}
      {area === null && decorGroup}
      {show('build') && isTop && (
        <PanelGroup id="roof" icon="roof" title="Dach" summary={roofSummary(floor.roof)} tour="roof">
          <RoofSettings services={services} floor={floor} />
          <AnnexRoofLinks services={services} />
        </PanelGroup>
      )}
      {show('build') && annexes.length > 0 && (
        <PanelGroup
          id="roof"
          icon="roof"
          title={annexes.length > 1 ? 'Dächer der Anbauten' : 'Dach des Anbaus'}
          summary={annexes.length > 1 ? `${annexes.length} Anbauten` : annexRoofSummary(annexes[0]!.roof).replace(/^./, (c) => c.toUpperCase())}
          tour="roof"
        >
          <AnnexRoofSettings services={services} floor={floor} />
        </PanelGroup>
      )}
      {area === 'furnish' && (
        <>
          {rooms}
          <p className="note">Raum antippen, um Boden, Wände und Decke zu ändern.</p>
          {decorGroup}
        </>
      )}
      {area === 'garden' &&
        (isGround ? (
          <div className="heading-row">
            <span>Oben wählen, was du zeichnen willst</span>
            <Info label="Garten">
              Zeichne Flächen wie Rasen oder Terrasse und Hecken oder stell Pflanzen und Gartenmöbel auf. Ein Gelände mit Hang stellst du unter
              „Grundstück“ ein.
            </Info>
          </div>
        ) : (
          notOnGround
        ))}
      {area === 'plot' &&
        (isGround ? (
          <>
            {plotGroups}
            {terrainGroup}
            {surroundingsGroup}
          </>
        ) : (
          notOnGround
        ))}
      {area === null && isGround && (
        <>
          {plotGroups}
          {terrainGroup}
          {surroundingsGroup}
        </>
      )}
    </>
  );
}

function WallProperties({ services, walls }: { services: EditorServices; walls: readonly Wall[] }) {
  const ids = walls.map((wall) => wall.id);
  const single = walls.length === 1 ? walls[0] : undefined;
  return (
    <>
      <h2>{single ? 'Wand' : `${walls.length} Wände`}</h2>
      {single && (
        <NumberField
          label="Länge"
          value={round1(wallLength(single))}
          unit="cm"
          min={1}
          onCommit={(value) => setWallLength(services, single.id, value)}
        />
      )}
      <NumberField
        label="Dicke"
        value={common(walls, (wall) => wall.thickness)}
        unit="cm"
        min={1}
        onCommit={(thickness) => setWallProperties(services, ids, { thickness })}
      />
      <NumberField
        label="Höhe"
        value={common(walls, (wall) => wall.height)}
        unit="cm"
        min={1}
        onCommit={(height) => setWallProperties(services, ids, { height })}
      />
      <WallMaterials services={services} walls={walls} />
      {single && <WallPanelsGroup services={services} wall={single} />}
      {single && (
        <More hint="Koordinaten">
          <dl className="facts">
            <dt>Start</dt>
            <dd>
              {Math.round(single.start.x)} / {Math.round(single.start.y)} cm
            </dd>
            <dt>Ende</dt>
            <dd>
              {Math.round(single.end.x)} / {Math.round(single.end.y)} cm
            </dd>
          </dl>
        </More>
      )}
    </>
  );
}

/** Panel title of a single door by its design (missing: „Tür“). */
const DOOR_TITLES: Readonly<Record<string, string>> = {
  garage: 'Garagentor',
  terrace: 'Terrassentür',
  sliding: 'Schiebetür',
  'lift-slide': 'Hebeschiebetür',
  passage: 'Durchgang',
};

function OpeningProperties({
  services,
  openings,
  onResult,
}: {
  services: EditorServices;
  openings: readonly Opening[];
  onResult: (ok: boolean) => void;
}) {
  const ids = openings.map((opening) => opening.id);
  const single = openings.length === 1 ? openings[0] : undefined;
  const allDoors = openings.every((opening) => opening.kind === 'door');
  const allWindows = openings.every((opening) => opening.kind === 'window');
  const title = single
    ? single.kind === 'door'
      ? DOOR_TITLES[single.doorStyle ?? ''] ?? 'Tür'
      : 'Fenster'
    : allDoors
      ? `${openings.length} Türen`
      : allWindows
        ? `${openings.length} Fenster`
        : `${openings.length} Öffnungen`;

  return (
    <>
      <h2>{title}</h2>
      <NumberField
        label="Breite"
        value={common(openings, (o) => o.width)}
        unit="cm"
        min={10}
        onCommit={(width) => onResult(setOpeningProperties(services, ids, { width }))}
      />
      <NumberField
        label="Höhe"
        value={common(openings, (o) => o.height)}
        unit="cm"
        min={10}
        onCommit={(height) => onResult(setOpeningProperties(services, ids, { height }))}
      />
      {allWindows && (
        <NumberField
          label="Höhe über Boden"
          value={common(openings, (o) => o.sillHeight)}
          unit="cm"
          onCommit={(sillHeight) => onResult(setOpeningProperties(services, ids, { sillHeight }))}
        />
      )}
      {single && (
        <NumberField
          label="Abstand zum Wandanfang"
          value={round1(openingStartDistance(single))}
          unit="cm"
          onCommit={(value) => onResult(setOpeningStartDistance(services, single, value))}
        />
      )}
      {single && <SlopeOpeningNote floor={activeFloor(services)} opening={single} />}
      {single?.kind === 'door' && !isPassage(single) && (
        <div className="button-row">
          {single.doorStyle !== 'lift-slide' && (
            <button onClick={() => setOpeningProperties(services, ids, { swingFlipped: !single.swingFlipped })}>
              <Icon name="swapSide" />
              {single.doorStyle === 'garage'
                ? 'Läuft zur anderen Seite'
                : single.doorStyle === 'sliding'
                  ? 'Andere Wandseite'
                  : 'Öffnet zur anderen Seite'}
            </button>
          )}
          {single.doorStyle !== 'garage' && (
            <button onClick={() => setOpeningProperties(services, ids, { hingeFlipped: !single.hingeFlipped })}>
              <Icon name="hinge" />
              {single.doorStyle === 'sliding' || single.doorStyle === 'lift-slide' ? 'Schiebt zur anderen Seite' : 'Scharnier wechseln'}
            </button>
          )}
        </div>
      )}
      {allDoors && <DoorDesignPicker services={services} doors={openings} />}
      {allWindows && <WindowPicker services={services} openings={openings} />}
      {allWindows && <FrameColorPicker services={services} openings={openings} />}
      <ShadePicker services={services} openings={openings} />
    </>
  );
}

function ObjectProperties({ services, objects }: { services: EditorServices; objects: readonly PlacedObject[] }) {
  const ids = objects.map((object) => object.id);
  const single = objects.length === 1 ? objects[0] : undefined;
  const sizes = objects.map((object) => objectSize(object));
  const set = (values: Parameters<typeof setObjectProperties>[2]) => setObjectProperties(services, ids, values);
  const commonSize = (pick: (size: (typeof sizes)[number]) => number) => common(sizes, pick);
  const ladders = objects.every(isAtticLadder);
  // An open void is only an area in the plan
  const voids = objects.every(isVoid);
  const allStairs = !ladders && objects.every((object) => objectItem(object).stair);
  const tooHigh = single ? tooHighForSlope(activeFloor(services), single) : null;
  // Stairs made to measure get their width and depth from their dimensions (see StairConfigEditor)
  const custom = objects.some((object) => object.catalogId === CUSTOM_STAIR_ID);
  const placeholders = objects.every((object) => isPlaceholderId(object.catalogId));
  // Switches and sockets have a fixed size and look the same from left and right
  const devices = objects.every((object) => objectItem(object).device);
  // Folding tables: one button; it folds them all up unless all of them are folded already
  const foldable = objects.every((object) => findCatalogItem(object.catalogId).foldable);
  const allFolded = foldable && objects.every((object) => object.folded);
  return (
    <>
      <h2>{single ? (single.label && placeholders ? single.label : objectItem(single).name) : `${objects.length} Möbel`}</h2>
      {single && <SwitchControls services={services} device={single} />}
      <FurnitureDesignPicker services={services} objects={objects} />
      <ObjectLights services={services} objects={objects} />
      <ObjectDecor services={services} objects={objects} />
      <ExteriorFields services={services} objects={objects} />
      {placeholders && <PlaceholderFields services={services} objects={objects} />}
      {!custom && !devices && (
        <>
          <NumberField label="Breite" value={commonSize((size) => round1(size.width))} unit="cm" min={1} onCommit={(width) => set({ width })} />
          <NumberField label="Tiefe" value={commonSize((size) => round1(size.depth))} unit="cm" min={1} onCommit={(depth) => set({ depth })} />
        </>
      )}
      {!ladders && !voids && !devices && <NumberField label="Höhe" value={commonSize((size) => round1(size.height))} unit="cm" min={1} onCommit={(height) => set({ height })} />}
      <NumberField label="Drehung" value={common(objects, (object) => object.rotation)} unit="°" onCommit={(rotation) => set({ rotation })} />
      {!ladders && !voids && (
        <NumberField
          label="Höhe über Boden"
          value={common(objects, (object) => object.elevation)}
          unit="cm"
          onCommit={(elevation) => set({ elevation })}
        />
      )}
      {tooHigh !== null && (
        <p className="error">Zu hoch für die Dachschräge: Hier sind nur {formatMeters(tooHigh)} Platz.</p>
      )}
      {ladders && <AtticLadderNote services={services} ladder={single} />}
      {objects.every(isPlatform) && (
        <>
          <StairRailingPicker services={services} stairs={objects} />
          <div className="heading-row">
            <span>{voids ? 'Offen bis ins Geschoss darunter' : 'Geländer an allen freien Seiten'}</span>
            <Info label={voids ? 'Luftraum' : 'Balkon und Terrasse'}>
              {voids
                ? 'Der Luftraum schneidet den Boden hier und die Decke darunter aus. Das Geländer steht an allen freien Seiten, an Wänden und vor der Treppe bleibt es weg. Zur Wohnfläche zählt der Luftraum nicht.'
                : 'Das Geländer steht an allen freien Seiten; an Hauswänden und zwischen zwei aneinanderstoßenden Flächen bleibt es weg. So lassen sich auch Balkone über Eck zusammensetzen. Für den Zugang eine Terrassentür in die Hauswand setzen.'}
            </Info>
          </div>
        </>
      )}
      {allStairs && (
        <>
          <StairConfigEditor services={services} stairs={objects} />
          <StairRailingPicker services={services} stairs={objects} />
          <div className="heading-row">
            <span>Führt ins Geschoss darüber</span>
            <Info label="Treppe">
              Im Geschoss darüber entsteht automatisch eine Deckenöffnung, so groß wie für die Kopfhöhe nötig. Die Höhe der Treppe folgt der
              Geschosshöhe. Das Geländer erscheint an freien Seiten, an Wänden ein Handlauf.
            </Info>
          </div>
        </>
      )}
      {objects.every((object) => objectItem(object).light) && (
        <LampBrightness services={services} objects={objects} />
      )}
      {foldable && (
        <button
          className="wide-action"
          onClick={() => setFolded(services, ids, !allFolded)}
          title="Auf- oder zuklappen (beim Begehen und in VR auch mit F, Klick oder Trigger)"
        >
          <Icon name="fold" />
          {allFolded ? (ladders ? 'Ausklappen' : 'Aufklappen') : 'Zuklappen'}
        </button>
      )}
      {objects.every((object) => findCatalogItem(object.catalogId).openSides) && <ShelfSidesPicker services={services} objects={objects} />}
      <div className="button-pair">
        <button onClick={() => rotateObjects(services, ids, -90)} title="90° nach links drehen (Shift+R)">
          <Icon name="rotateLeft" />
          90°
        </button>
        <button onClick={() => rotateObjects(services, ids, 90)} title="90° nach rechts drehen (R)">
          <Icon name="rotateRight" />
          90°
        </button>
      </div>
      <div className="button-row">
        {!devices && (
          <button
            onClick={() => mirrorObjects(services, ids)}
            aria-pressed={objects.every((object) => object.mirrored)}
            title="Links und rechts tauschen, z. B. beim Ecksofa die lange Seite auf die andere Seite (Taste X)"
          >
            <Icon name="mirror" />
            Spiegeln
          </button>
        )}
        <button onClick={() => duplicateObjects(services, ids)} title="Duplizieren (Strg+D)">
          <Icon name="duplicate" />
          Duplizieren
        </button>
        {!custom && !devices && (
          <button onClick={() => resetObjectSize(services, ids)} title="Größe aus dem Katalog wiederherstellen">
            <Icon name="resetSize" />
            Originalgröße
          </button>
        )}
      </div>
    </>
  );
}

/** A door or window that reaches into the slope of the roof is built lower in 3D: say so. */
function SlopeOpeningNote({ floor, opening }: { floor: Floor; opening: Opening }) {
  const attic = hasAtticRooms(floor) ? atticShape(floor) : null;
  const room = attic ? openingRoom(floor, attic, opening) : Infinity;
  if (opening.sillHeight + opening.height <= room) return null;
  return (
    <div className="heading-row">
      <span>Dachschräge: hier nur {formatMeters(Math.max(0, room))} Platz</span>
      <Info label="Unter der Dachschräge">
        In 3D wird {opening.kind === 'door' ? 'die Tür' : 'das Fenster'} deshalb niedriger gebaut oder weggelassen. Mehr Licht bringen Dachfenster
        und Gauben (unter „Dach“).
      </Info>
    </div>
  );
}

const CLIMB = 'Beim Begehen klappst du sie davor mit F (am Handy mit dem Knopf) aus und läufst dann einfach hinauf.';

/** Where an attic ladder leads, how to climb it, and whether there is room to step off at the top. */
function AtticLadderNote({ services, ladder }: { services: EditorServices; ladder: PlacedObject | undefined }) {
  const floor = activeFloor(services);
  const target = ladderTarget(services.project.project, floor);
  const room = ladder && target === 'loft' ? landingHeadroom(floor, ladder) : Infinity;
  const short = {
    floor: 'Führt ins Geschoss darüber',
    loft: `Führt auf den Dachboden (${formatMeters(loftHeight(floor))} hoch)`,
    low: `Dachboden zu niedrig: nur ${formatMeters(loftHeight(floor))}`,
    open: 'Kein Dachboden: Räume offen bis zum First',
    none: 'Darüber ist noch nichts',
  }[target];
  const long = {
    floor: CLIMB,
    loft: CLIMB,
    low: 'Unter dem First ist zu wenig Platz zum Hinaufsteigen. Ein steileres Dach schafft Raum.',
    open: 'Hier reichen die Räume offen bis unter den First, es gibt also keinen Dachboden darüber.',
    none: 'Der Dachboden entsteht unter einem Sattel- oder Pultdach.',
  }[target];
  return (
    <>
      <div className="heading-row">
        <span>{short}</span>
        <Info label="Dachbodentreppe">{long}</Info>
      </div>
      {room < Math.min(150, loftHeight(floor) * 0.7) && (
        <p className="error">
          Oben sind nur {formatMeters(Math.max(0, room))} Platz. Dreh die Treppe längs zum First oder rück sie näher darunter.
        </p>
      )}
    </>
  );
}

/** Label and color of placeholders: e.g. "Einbauschrank" in light brown. */
function PlaceholderFields({ services, objects }: { services: EditorServices; objects: readonly PlacedObject[] }) {
  const ids = objects.map((object) => object.id);
  const same = (pick: (object: PlacedObject) => string) => (objects.every((object) => pick(object) === pick(objects[0]!)) ? pick(objects[0]!) : null);
  const stored = same((object) => object.label ?? '') ?? '';
  const [label, setLabel] = useState(stored);
  useEffect(() => setLabel(stored), [stored]);
  const color = same((object) => object.color ?? PLACEHOLDER_COLOR) ?? PLACEHOLDER_COLOR;
  return (
    <>
      <label className="field" title="Text auf dem Platzhalter im Plan, z. B. Sauna oder Einbauschrank">
        <span>Beschriftung</span>
        <span className="field-input wide">
          <input
            className="text"
            value={label}
            maxLength={60}
            placeholder="z. B. Einbauschrank"
            onChange={(e) => setLabel(e.target.value)}
            onBlur={() => setObjectLabel(services, ids, label)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') {
                setLabel(stored);
                (e.target as HTMLInputElement).blur();
              }
            }}
            aria-label="Beschriftung des Platzhalters"
          />
        </span>
      </label>
      <label className="field color-field">
        <span>Farbe</span>
        <input
          type="color"
          value={color}
          onChange={(e) => setObjectColor(services, ids, e.target.value, `placeholder-color-${ids.join(',')}`)}
          aria-label="Farbe des Platzhalters"
        />
      </label>
    </>
  );
}

/** Brightness slider for selected lamps (0 % = off … 300 %). */
function LampBrightness({ services, objects }: { services: EditorServices; objects: readonly PlacedObject[] }) {
  const ids = objects.map((object) => object.id);
  const value = common(objects, (object) => object.brightness ?? 1);
  const realistic = useStore(services.editor, (s) => s.renderMode === 'realistic');
  const lampMode = useStore(services.editor, (s) => s.lampMode);
  const percent = Math.round((value ?? 1) * 100);
  const mergeKey = `brightness-${ids.join(',')}`;
  return (
    <div className="lamp-brightness">
      <label className="light-label" htmlFor="lamp-brightness">
        <Icon name="lamp" size={18} /> Helligkeit
        <output className="light-value">{value === null ? 'verschieden' : percent === 0 ? 'aus' : `${percent} %`}</output>
      </label>
      <input
        id="lamp-brightness"
        type="range"
        min={0}
        max={300}
        step={5}
        value={percent}
        onChange={(e) => setLampBrightness(services, ids, Number(e.target.value) / 100, mergeKey)}
        aria-label="Helligkeit der Lampe in Prozent"
      />
      {(!realistic || lampMode === 'off') && (
        <p className="note">Sichtbar in 3D „Realistisch“{lampMode === 'off' && ' mit eingeschalteten Lampen'}.</p>
      )}
    </div>
  );
}

function RoomProperties({ services, room }: { services: EditorServices; room: Room }) {
  const living = atticPlan(activeFloor(services))?.living.get(room.id);
  const [name, setName] = useState(room.name);
  useEffect(() => setName(room.name), [room.name]);
  return (
    <>
      <h2>Raum</h2>
      <label className="field">
        <span>Name</span>
        <input
          className="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => (name.trim() ? renameRoom(services, room.id, name) : setName(room.name))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') {
              setName(room.name);
              (e.target as HTMLInputElement).blur();
            }
          }}
        />
      </label>
      <dl className="facts">
        <dt className="heading-row">
          Nettofläche
          <Info label="Raum und Fläche">
            Räume werden automatisch aus den Wänden erkannt. Die Fläche wird bis zu den Wandinnenseiten gemessen.
            {living !== undefined && ' Zur Wohnfläche zählt unter der Schräge der Teil unter 1 m Höhe nicht, der zwischen 1 und 2 m halb. Ein Luftraum zählt nicht mit.'}
          </Info>
        </dt>
        <dd>{formatSquareMeters(roomAreaSquareMeters(room))}</dd>
        {living !== undefined && (
          <>
            <dt>Wohnfläche</dt>
            <dd>{formatSquareMeters(living)}</dd>
          </>
        )}
        <dt>Umfang</dt>
        <dd>{formatMeters(polygonPerimeter(room.polygon))}</dd>
      </dl>
      <RoomDecor services={services} room={room} />
      <RoomLights services={services} room={room} />
      <RoomSpots services={services} room={room} />
      <RoomMaterials services={services} room={room} />
    </>
  );
}

/** Floor, ceiling and wall materials of a room. */
function RoomMaterials({ services, room }: { services: EditorServices; room: Room }) {
  const floor = activeFloor(services);
  const wallSides: (string | undefined)[] = [];
  for (const wall of floor.walls) {
    const rooms = wallSideRooms(wall, floor.rooms);
    if (rooms.left?.id === room.id) wallSides.push(wall.materialLeftId);
    if (rooms.right?.id === room.id) wallSides.push(wall.materialRightId);
  }
  return (
    <>
      <h3>Oberflächen</h3>
      <MaterialPicker
        label="Boden"
        floor
        value={room.floorMaterialId}
        fallbackId={DEFAULT_MATERIALS.floor}
        groups={FLOOR_GROUPS}
        onChange={(material, mergeKey) => setRoomSurfaceMaterial(services, room.id, 'floor', material, mergeKey)}
      />
      {wallSides.length > 0 && (
        <MaterialPicker
          label="Wände"
          value={commonMaterial(wallSides)}
          fallbackId={DEFAULT_MATERIALS.wall}
          groups={WALL_GROUPS}
          onChange={(material, mergeKey) => setRoomWallsMaterial(services, room.id, material, mergeKey)}
        />
      )}
      <RoomStrip services={services} room={room} />
      <MaterialPicker
        label="Decke"
        value={room.ceilingMaterialId}
        fallbackId={DEFAULT_MATERIALS.ceiling}
        groups={CEILING_GROUPS}
        onChange={(material, mergeKey) => setRoomSurfaceMaterial(services, room.id, 'ceiling', material, mergeKey)}
      />
    </>
  );
}

/** Facade material of the whole floor (all wall sides that face outside). */
function FacadeMaterial({ services }: { services: EditorServices }) {
  const floor = activeFloor(services);
  const outside: (string | undefined)[] = [];
  for (const wall of floor.walls) {
    const rooms = wallSideRooms(wall, floor.rooms);
    if (!rooms.left) outside.push(wall.materialLeftId);
    if (!rooms.right) outside.push(wall.materialRightId);
  }
  if (outside.length === 0) return null;
  return (
    <>
      <MaterialPicker
        label="Fassade"
        value={commonMaterial(outside)}
        fallbackId={DEFAULT_MATERIALS.facade}
        groups={FACADE_GROUPS}
        onChange={(material, mergeKey) => setFacadeMaterial(services, material, mergeKey)}
      />
      <HousePlinth services={services} />
    </>
  );
}

/** Name, height and deleting of the active floor (Phase 7). */
/** Name of the whole house (shown on the welcome screen, used as file name when saving). */
function HouseName({ services }: { services: EditorServices }) {
  const projectName = useStore(services.project, (s) => s.project.name);
  const [name, setName] = useState(projectName);
  useEffect(() => setName(projectName), [projectName]);
  const commit = () => {
    if (name.trim() && name.trim() !== projectName) renameProject(services, name);
    else setName(projectName);
  };
  return (
    <label className="field" title="Name des Hauses: steht auf dem Startbildschirm und im Dateinamen beim Speichern">
      <span>Haus</span>
      <span className="field-input wide">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') {
              setName(projectName);
              (e.target as HTMLInputElement).blur();
            }
          }}
          aria-label="Name des Hauses"
        />
      </span>
    </label>
  );
}

function FloorSettings({ services, floor }: { services: EditorServices; floor: Floor }) {
  const [name, setName] = useState(floor.name);
  useEffect(() => setName(floor.name), [floor.name]);
  const commitName = () => {
    if (name.trim() && name.trim() !== floor.name) renameFloor(services, floor.id, name);
    else setName(floor.name);
  };
  return (
    <>
      <label className="field">
        <span>Geschoss</span>
        <span className="field-input wide">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') {
                setName(floor.name);
                (e.target as HTMLInputElement).blur();
              }
            }}
            aria-label="Name des Geschosses"
          />
        </span>
      </label>
      <NumberField
        label="Geschosshöhe"
        value={floor.height}
        unit="cm"
        min={MIN_FLOOR_HEIGHT}
        onCommit={(height) => setFloorHeight(services, floor.id, height)}
        info={`Von Fußboden zu Fußboden, inklusive Decke. Der Fußboden liegt ${floor.elevation < 0 ? `${formatMeters(-floor.elevation)} unter` : `${formatMeters(floor.elevation)} über`} dem des Erdgeschosses. Treppen passen sich an. Höchstens ${formatMeters(MAX_FLOOR_HEIGHT)}.`}
      />
    </>
  );
}

/** Moving and deleting the active floor (under "Mehr"). */
function FloorActions({ services, floor }: { services: EditorServices; floor: Floor }) {
  const floors = floorsBottomUp(services.project.project);
  const level = floors.findIndex((candidate) => candidate.id === floor.id);
  const move = (direction: 'up' | 'down') => {
    const name = shiftFloor(services, floor.id, direction);
    if (name) services.editor.notify(`Geschoss getauscht: jetzt ${name}`);
  };
  const remove = () => {
    const filled = floor.walls.length + floor.objects.length > 0;
    if (!filled || window.confirm(`${floor.name} mit allen Wänden und Möbeln löschen?`)) {
      removeFloor(services, floor.id);
      services.editor.notify(`${floor.name} gelöscht`);
    }
  };
  if (floors.length < 2) return null;
  return (
    <div className="floor-actions">
      <div className="floor-move">
        <button
          onClick={() => move('down')}
          disabled={level === 0}
          title="Dieses Geschoss mit allem darauf eine Ebene nach unten schieben (tauscht mit dem Geschoss darunter)"
        >
          <Icon name="chevronDown" />
          Nach unten
        </button>
        <button
          onClick={() => move('up')}
          disabled={level === floors.length - 1}
          title="Dieses Geschoss mit allem darauf eine Ebene nach oben schieben (tauscht mit dem Geschoss darüber)"
        >
          <Icon name="chevronUp" />
          Nach oben
        </button>
      </div>
      <button className="danger" onClick={remove} title="Dieses Geschoss löschen">
        <Icon name="trash" />
        Geschoss löschen
      </button>
    </div>
  );
}


/** Where the height of a neighbouring house comes from, in plain words. */
function neighbourHeightNote(area: SiteArea | undefined): string {
  if (area?.roof) {
    const source = area.heightFrom === 'measured' ? 'Dachform und Höhe stammen aus dem 3D-Gebäudemodell des Landes Hessen (Höhe auf etwa 1 m genau). ' : '';
    return `${source}Die Höhe zählt bis zum höchsten Punkt des Dachs. Änderst du sie, wachsen Wände und Dach mit. Verschiebst du eine Ecke, wird das Haus zum schlichten Klotz.`;
  }
  const blocks = area ? 'Dieses Nachbarhaus ist ein schlichter Klotz. ' : 'Nachbarhäuser ohne bekannte Dachform sind schlichte Klötze. ';
  if (area?.heightFrom === 'measured') return `${blocks}Die Höhe stammt aus dem 3D-Gebäudemodell des Landes Hessen (auf etwa 1 m genau).`;
  if (area?.heightFrom === 'storeys') {
    return `${blocks}Die Höhe ist aus den Geschossen im Kataster geschätzt (3 m je Geschoss und 0,5 m für Sockel und Dachrand). Kennst du sie genauer, trag sie hier ein.`;
  }
  if (area?.heightFrom === 'guess') {
    return `${blocks}Das Kataster nennt für dieses Haus keine Geschosse, die Höhe ist deshalb nur geschätzt (Wohnhaus: zwei Geschosse, Garage oder Schuppen: 2,8 m). Kennst du sie, trag sie hier ein.`;
  }
  return `${blocks}Die Höhe kannst du hier anpassen.`;
}

/** Garden areas: kind and area (Phase 7). */
function SiteAreaProperties({ services, areas }: { services: EditorServices; areas: readonly SiteArea[] }) {
  const ids = areas.map((area) => area.id);
  const kind = areas.every((area) => area.kind === areas[0]?.kind) ? areas[0]?.kind : undefined;
  const area = areas.reduce((sum, item) => sum + polygonArea(item.polygon), 0) / 10000;
  const label = areas.length === 1 ? areas[0]?.label : undefined;
  const single = areas.length === 1 ? areas[0] : undefined;
  return (
    <>
      <h2>{areas.length === 1 && kind ? siteKindInfo(kind).name : `${areas.length} Flächen`}</h2>
      <dl className="facts">
        {label && (
          <>
            <dt>Kataster</dt>
            <dd>{label}</dd>
          </>
        )}
        {single?.storeys !== undefined && (
          <>
            <dt>Geschosse</dt>
            <dd>{single.storeys} (laut Kataster)</dd>
          </>
        )}
        <dt>{kind === 'neighbour' ? 'Grundfläche' : 'Fläche'}</dt>
        <dd>{formatSquareMeters(area)}</dd>
      </dl>
      {kind === 'neighbour' && (
        <>
          <NumberField
            label="Höhe"
            value={common(areas, (item) => item.height ?? NEIGHBOUR_HEIGHT)}
            unit="cm"
            min={100}
            onCommit={(height) => setNeighbourHeight(services, ids, height)}
            info={neighbourHeightNote(single)}
          />
        </>
      )}
      <Heading title="Art" info="Verschieben: Fläche ziehen. Form ändern: an den Eckpunkten ziehen." />
      <div className="site-kinds" role="radiogroup" aria-label="Art der Fläche">
        {SITE_KINDS.map((option) => (
          <button
            key={option.id}
            role="radio"
            aria-checked={kind === option.id}
            className={`site-kind${kind === option.id ? ' on' : ''}`}
            onClick={() => setSiteAreaKind(services, ids, option.id)}
          >
            <span className="swatch" style={{ background: option.color }} aria-hidden="true" />
            {option.name}
          </button>
        ))}
      </div>
    </>
  );
}

/** Height points of the terrain (format 12): their height above ±0. */
function TerrainPointProperties({ services, points }: { services: EditorServices; points: readonly TerrainPoint[] }) {
  const ids = points.map((point) => point.id);
  const areas = useStore(services.editor, (s) => s.layout === 'areas');
  return (
    <>
      <h2>{points.length === 1 ? 'Höhenpunkt' : `${points.length} Höhenpunkte`}</h2>
      <NumberField
        label="Höhe über ±0"
        value={common(points, (point) => point.height)}
        unit="cm"
        min={TERRAIN_HEIGHT_RANGE[0]}
        onCommit={(height) => setTerrainHeight(services, ids, height)}
        info={`±0 ist der Fußboden im Erdgeschoss. Liegt das Gelände hier tiefer, gib eine negative Zahl ein (z. B. −80 für 80 cm tiefer). Zwischen den Höhenpunkten verläuft das Gelände gerade; ein einzelner Punkt hebt oder senkt das ganze Gelände. Weitere Punkte setzt du ${areas ? 'unter „Grundstück“ mit „Höhe“' : 'im Garten-Werkzeug unter „Höhenpunkt“'}.`}
      />
    </>
  );
}
