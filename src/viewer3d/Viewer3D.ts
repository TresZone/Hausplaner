import { trimGeometry } from './trim';
import { RoomLight } from './roomLight';
import { prepareVisitLight } from './visitLight';
import { DesktopResolution, DesktopWalkFrames, FULL_SHARPNESS, visitTextures } from './visitPreparation';
import { mountedLights } from './accentLines';
import { CLOSE_NEAR, orbitNear } from './depthRange';
import * as THREE from 'three';
import { isHandheld } from '../utils/device';
import { QuietTime } from '../utils/quiet';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { type EditorServices, activeFloor, snapObjectTo } from '../editor2d/actions';
import { updateObjects } from '../model/commands';
import { type Floor, type Id, type PlacedObject, type Project, SURROUNDING_KINDS } from '../model/types';
import type { Vec2 } from '../utils/vec2';
import { FOLD_RIG, type FoldRigData, FurnitureLibrary, JOINED_OBJECT_IDS, OBJECT_IDS, applyFold } from './furniture';
import { objectContains } from '../catalog/placement';
import { GardenCover } from './gardenCover';
import { Horizon } from './horizon';
import { WindowMotion } from './windowMotion';
import { windowReflections } from './windowReflections';
import { LiveScenery } from './liveScenery';
import { liveLampBudget, LiveLampShadows, type LampShadow, type Mover } from './liveShadows';
import { MirrorReflections } from './mirrors';
import { Sightlines } from './sightlines';
import { boundsOf, type Bounds } from '../utils/geometry';
import { createMaterials, disposeMaterials, groundSurface, keepShadeBehindGlass, type Materials } from './materials';
import { SPECIAL_MATERIALS } from '../catalog/materials';
import { shadeOf } from '../catalog/shades';
import { SceneLighting } from './lighting';
import { lightTurn, programBatches, type LightTurn, type VisitProgress } from './lightTurn';
import { switchLeds } from './ledMeshes';
import { LampGlow } from './lampGlow';
import { floorNow, type LiveHouse } from './liveField';
import { type ShadeCurtain, floorCurtains } from './shades';
import { LampStates, ShadeStates } from './switchStates';
import { CM } from './meshBuilder';
import { SolidSurfaces } from './solidFirst';
import { MobileVisibility } from './mobileVisibility';
import { MobileFrames, mobileRatio } from './mobileView';
import { MobilePost } from './mobilePost';
import { OrbitGlide } from './orbitGlide';
import { PostProcessing } from './postProcessing';
import {
  LOW_MEMORY_MAX_LAMPS,
  LOW_MEMORY_MAX_MIRRORS,
  ULTRA_PROFILE,
  QUALITY_ORDER,
  QUALITY_PROFILES,
  isIntegratedGraphics,
  photoProfile,
  photoRenderPlan,
  type QualityLevel,
  type QualityProfile,
  type QualitySetting,
  type RenderMode,
} from './renderSettings';
import { buildFloor, disposeGroup, isSpotLamp, lampLights } from './sceneBuilder';
import {
  type FloorLamp,
  type LampBudget,
  LAMP_CHOICE_STEP,
  chooseLampSlots,
  floorAtHeight,
  fixedShadows,
  floorLamps,
  lampBudget,
  lampChoiceKey,
  lampKey,
  lampSlots,
  lampSlotsKey,
} from './lampChoice';
import { DoorShadowWatch } from './doorShadows';
import { PAINT_FRAMES } from '../utils/busy';
import { buildFloorRoof, roofBounds, roofRise } from './roofBuilder';
import { buildGutters } from './gutters';
import { buildSite } from './siteBuilder';
import { AerialGround } from './aerialGround';
import { buildingProject } from '../model/building';
import { eaveHeight } from '../model/roofShape';
import { GROUND_EXTENT, GROUND_OFFSET, type GroundLattice, type SceneGround, groundGeometry, groundLattice, groundTiles, onDrawnGround, plinthGeometry, pondKey, projectOnGround, sceneGround } from './terrainScene';
import { boxCorners, northRotation } from '../model/parcels';
import { sunInPlan } from '../model/sun';
import { floorAbove, floorBelow, floorsBottomUp } from '../model/stairs';
import { isBuried, isCellar, lightWells, openGround } from '../model/cellar';
import { coveredPieces } from '../model/buildingParts';
import { buildLightWells, cutHoles, flatGroundGeometry } from './groundHoles';
import { ceilingHoles, floorHoles, floorRailings, holeKey } from '../model/platforms';
import { SurfaceMaterials } from './surfaceMaterials';
import { TextureCache, applySurfaceTextures } from './textureCache';
import { variationFor } from './antiTiling';
import { type WalkStatus, WalkMode } from './walk/WalkMode';
import { DoorStates, ensureDoorStart } from './walk/doors';
import { FoldStates } from './walk/folding';
import { lightAfter } from './walk/switches';
import { DOOR_PIVOT, type DoorPivotData, GARAGE_DOOR, type GarageDoorData, applyMovingDoor } from './doors';
import { DOOR_OPEN_ANGLE } from '../catalog/doors';
import { VRMode } from './xr/VRMode';
import { UltraWatch } from './ultraWatch';
import { programLimit, textureBytes, untilDone, UPLOAD_PORTION } from './gentleLoad';
import {
  type VRInfo,
  VRLoadingScreen,
  type VRPrepStage,
  VR_COMPILE_TIMEOUT_MS,
  VR_INFO_IDLE,
  VR_TEXTURE_TIMEOUT_MS,
  pendingPrograms,
  sameVRInfo,
  vrPrepProgress,
} from './xr/vrLoading';
import { XRFrameClock } from './xr/frameClock';
import {
  VR_END_TIMEOUT_MS,
  VR_MIRROR_SCALE,
  VR_NO_TRACKING_HINT_S,
  VR_SLOW_FRAME_MS,
  VR_WATCHDOG_INTERVAL_MS,
  isStandaloneHeadset,
  vrStall,
  useProjectionLayer,
  vrRenderPlan,
  withClassicLayer,
  xrBindingPrototype,
} from './xr/vrSupport';
import { buildVRShading, disposeVRShading, showHalos } from './xr/vrShading';

/** The project as the 3D view shows it: garden furniture on the slope, roof windows, dormers and the loft built in. */
const shownHouse = (project: Project): Project => buildingProject(projectOnGround(project));

/** Few cores or little memory: start with the lowest quality. */
/** Lights of one lamp: frees the shadow maps and the shade cap geometry. */
function disposeLampHolder(holder: THREE.Object3D): void {
  holder.traverse((object) => {
    if (object instanceof THREE.Light) object.dispose();
    if (object instanceof THREE.Mesh) object.geometry.dispose();
  });
}

function isWeakDevice(): boolean {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 8;
  return cores <= 2 || memory <= 2;
}

function graphicsName(renderer: THREE.WebGLRenderer): string {
  try {
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
  } catch {
    return '';
  }
}


const NO_SELECTION: ReadonlySet<string> = new Set();

/** Frames slower than this (ms) while the camera moves count as "slow". */
const SLOW_FRAME_MS = 40;
const SLOW_FRAMES_BEFORE_DOWNGRADE = 20;
/** After losing its graphics, the 3D view waits this long (ms) for the browser to give them back. */
const CONTEXT_RESTORE_TIMEOUT_MS = 5000;
/**
 * Shadow maps (sun and every lamp) are re-rendered at most this often (ms) while the model keeps changing,
 * e.g. while furniture is dragged. Lamp shadows render the scene six times each, so this keeps dragging smooth.
 */
const SHADOW_INTERVAL_MS = 120;

/** Visit on PCs: so many mirrors and window panes draw their reflection again in one picture (see MirrorSettings). */
const REFLECTIONS_PER_PICTURE = 1;

/** Preparing a hidden visit: how long the user must pause (ms) before it starts, after later changes, and between its steps. */
const PREPARE_QUIET_MS = { first: 2500, again: 6000, step: 700 } as const;
const PREPARE_POLL_MS = 400;
/** From outside the eye is further away than on a walk: flames and water count up to this many times their distance. */
const ORBIT_REACH = 2.5;

export interface ViewerOptions {
  /** Starts out of sight (see setShown). */
  readonly hidden?: boolean;
  /** Keep the scene ready while hidden, whenever the user pauses. */
  readonly prepare?: boolean;
}
/** Frames to wait before a slow update, so the busy line is drawn before the page blocks for a moment. */
const SLOW_UPDATE_PAINT_FRAMES = PAINT_FRAMES;
/** Textures are made in many small steps; show the busy line only when that takes longer than this (ms). */
const TEXTURE_BUSY_DELAY_MS = 200;

/** Small numbers that identify objects of the (immutable) model, for the cache keys of the floor groups. */
const refIds = new WeakMap<object, number>();
let nextRefId = 1;
function refId(value: object | undefined | null): number {
  if (!value) return 0;
  let id = refIds.get(value);
  if (id === undefined) {
    id = nextRefId++;
    refIds.set(value, id);
  }
  return id;
}

/** The garden with the holes over the cellar: lawn drawn across the house must not cover the stairs down. */
function openedSite(holes: readonly (readonly Vec2[])[], site: THREE.Group): THREE.Group {
  if (holes.length === 0) return site;
  site.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || !node.name.startsWith('site:') || Array.isArray(node.material)) return;
    const geometry = node.geometry as THREE.BufferGeometry;
    const cut = cutHoles(geometry, holes);
    if (cut !== geometry) geometry.dispose();
    node.geometry = cut;
  });
  return site;
}

/** A built 3D group and the inputs it was built from. */
interface CachedGroup {
  readonly key: string;
  readonly group: THREE.Group;
}
/** Pointer movement (px) before a press on furniture becomes a drag. */
const DRAG_THRESHOLD_PX = 5;
/** Two clicks or taps on the same door within this time (ms) open or close it in the orbit view. */
const DOUBLE_TAP_MS = 400;

/** Furniture being dragged across the floor in the 3D view. */
interface ObjectDrag {
  readonly pointerId: number;
  readonly objectId: Id;
  readonly floor: Floor;
  /** Floor point under the pointer minus the object's position when the drag started (cm). */
  readonly grab: Vec2;
  readonly start: { readonly x: number; readonly y: number };
  readonly mergeKey: string;
  moved: boolean;
}

/** Settings for a photo (still image) from the current camera. */
export interface PhotoOptions {
  readonly width: number;
  readonly height: number;
  /**
   * Phone or tablet: their browsers close the page when the graphics need too much memory, so the photo
   * uses smaller shadow maps and renders fewer pixels (see photoRenderPlan).
   */
  readonly lowMemory?: boolean;
}

/** The graphics chip dropped the 3D view (e.g. out of memory) while a photo was rendered. */
export class GraphicsContextLostError extends Error {
  constructor() {
    super('WebGL context lost');
    this.name = 'GraphicsContextLostError';
  }
}

/**
 * 3D view of the project. Reads the model from the stores and rebuilds the scene whenever it changes;
 * it never modifies the model. Renders only when something changed (camera moved, model edited, resize).
 *
 * Two looks share the same model: "Planung" (plain colors, fast) and "Realistisch" (textures, sky,
 * environment light, soft shadows, ambient occlusion, bloom, lamps as lights).
 */
export class Viewer3D {
  private readonly renderer: THREE.WebGLRenderer;
  /** A photo is being rendered: use the photo settings instead of the quality level. */
  private photo = false;
  /** The photo being rendered uses the lighter settings for phones and tablets. */
  private photoLowMemory = false;
  /**
   * The browser took the graphics away (too little memory, app in the background): nothing can be drawn
   * until it gives them back ('webglcontextrestored').
   */
  private contextLost = false;
  private readonly ultraWatch = new UltraWatch();
  private readonly roomLight = new RoomLight();
  private loading: {
    percent: number;
    /** Only the light changes (time of day, lamps): the house stays as it is. */
    turn?: LightTurn;
    steps?: Generator<number>;
    frame?: { gl: WebGL2RenderingContext; sync: WebGLSync; since: number };
  } | null = null;
  private lightDirty = false;
  private notifyProgress(percent: number, label: string): void {
    this.onProgress({ percent, label, turn: this.loading?.turn });
  }
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, CLOSE_NEAR, 1000);
  private readonly controls: OrbitControls;
  private readonly glide: OrbitGlide;
  private readonly materials: Materials;
  private readonly lighting: SceneLighting;
  private readonly horizon = new Horizon();
  private readonly cover = new GardenCover();
  private readonly coverEye = new THREE.Vector3();
  private readonly ground: THREE.Mesh;
  /** The flat ground plane (no terrain); the sloped ground replaces it while the project has a terrain. */
  private readonly flatGround: THREE.BufferGeometry;
  /** What the current ground mesh was built from (terrain, house footprint). */
  private groundKey = '';
  /** The drawn triangles of the terrain; null on flat ground. */
  private groundGrid: GroundLattice | null = null;
  /** Where a cellar opens the ground (plan cm). */
  private groundHoles: readonly (readonly Vec2[])[] = [];
  /** Aerial photo of the real plot on the ground (online projects, switch "Luftbild"). */
  private readonly aerialGround = new AerialGround();
  private readonly textures: TextureCache;
  private readonly surfaces: SurfaceMaterials;
  private readonly furniture: FurnitureLibrary;
  private post: PostProcessing | MobilePost | null = null;
  private readonly mobileFrames = new MobileFrames();
  private readonly desktopFrames = new DesktopWalkFrames();
  private readonly resolution = new DesktopResolution();
  private appliedUltra = false;
  private readonly visibility = new MobileVisibility();
  private readonly solids = new SolidSurfaces();
  private get desktopVisit(): boolean {
    return this.presentation && !this.lowMemoryDevice && !this.photo && !this.vr.isActive;
  }
  private viewDirty = true;
  private get mobileVisit(): boolean {
    return this.presentation && this.lowMemoryDevice && !this.photo && !this.vr?.isActive &&
      !isStandaloneHeadset(navigator.userAgent);
  }
  private realisticGround: THREE.MeshStandardMaterial | null = null;
  private mode: RenderMode = 'planning';
  /** Quality level in use (the setting "auto" starts from the device and steps down when slow). */
  private qualityLevel: QualityLevel = 'high';
  private appliedShadowType: THREE.ShadowMapType | null = null;
  private sceneKey = '';
  private shadowsDirty = true;
  /** The house changed: lamp shadows must be drawn again, too (otherwise only the sun's shadow is). */
  private lampShadowsDirty = true;
  /** Lamps whose shadows still wait to be drawn again (PCs, one per picture). */
  private staleLamps: (THREE.PointLight | THREE.SpotLight)[] = [];
  /** Light sources of the lamps nearest to the viewer (see lampChoice.ts), kept apart from the cached floors. */
  private lampGroup: THREE.Group | null = null;
  /** Phones and tablets: little graphics memory for lamp shadows (see LOW_MEMORY_MAX_LAMPS). */
  private readonly lowMemoryDevice = isHandheld();
  /** The light of each chosen lamp (by lampKey) and the layer of its shade cap; kept while the lamp stays chosen. */
  private lampHolders = new Map<string, { holder: THREE.Group; layer: number; objectId: string }>();
  private lampKey = '';
  /** How many point and spot lights the shader programs were built for (see lampSlots). */
  private lampSlotsKey = '';
  /** VR: lamps that just got a light and still have to draw their shadow, one per frame (by lampKey). */
  private pendingLampShadows: string[] = [];
  /** Lamps that may get a light, the floors they are on, and where the viewer was at the last choice. */
  private fixtures: FloorLamp[] = [];
  private lampFloors: Floor[] = [];
  private lampFocus: THREE.Vector3 | null = null;
  private qualitySetting: QualitySetting | null = null;
  private content: THREE.Group | null = null;
  /** Furniture meshes of `content`, collected once per rebuild (VR looks at them ten times a second). */
  private furnitureMeshes: THREE.Object3D[] | null = null;
  /**
   * Built floors and garden, reused while their inputs stay the same: editing one floor only rebuilds that
   * floor. `cacheVersion` changes with the look and quality (the materials are recreated then).
   */
  private readonly groupCache = new Map<string, CachedGroup>();
  private cacheVersion = 0;
  private lastShadowUpdate = Number.NEGATIVE_INFINITY;
  private shadowTimer: ReturnType<typeof setTimeout> | null = null;
  /** Group of the active floor inside `content`: furniture is picked and dragged only there. */
  private activeContent: THREE.Group | null = null;
  private readonly cleanups: Array<() => void> = [];
  private frameHandle: number | null = null;
  private needsRebuild = true;
  /** Ends the busy line of a slow update (new look, lamps, quality, walk) once it is drawn. */
  private busyEnd: (() => void) | null = null;
  /** Frames to wait before a slow update, so the busy line is on screen before the page blocks. */
  private paintWait = 0;
  /** Ends the busy line while textures are still being generated. */
  private textureBusyEnd: (() => void) | null = null;
  /** Since when (ms) textures have been generated without a pause. */
  private textureBusySince: number | null = null;
  /** Look, quality, lamps and sun: a change makes three.js rebuild its shader programs (slow). */
  private programKey = '';
  /** Height of the sun at the last change of the settings: tells whether the day begins or ends. */
  private sunHeight = 0;
  /** Inputs of the materials and lamps all floors were built with (see applyQuality). */
  private buildKey = '';
  private readonly doorShadows = new DoorShadowWatch();
  /** Visit on PCs: lamp shadows follow doors and windows while they move. */
  private readonly liveShadows = new LiveLampShadows();
  private liveShadowPicture = 0;
  /** Draws nothing but shadow maps (see drawShadowMaps). */
  private shadowTarget: THREE.WebGLRenderTarget | null = null;
  private readonly shadowEye = new THREE.PerspectiveCamera(1, 1, 0.1, 0.2);
  private shownProjectId: string | null = null;
  private fittedProjectId: string | null = null;
  private width = 0;
  private height = 0;
  /** True once the user moved the camera; until then it is re-fitted when the view size changes. */
  private cameraTouched = false;
  private readonly walk: WalkMode;
  private readonly vr: VRMode;
  /** Quality level before VR started (VR may use a lower one). */
  private qualityBeforeVR: QualityLevel | null = null;
  /** VR only, "Realistisch": baked shade and lamp glow instead of ambient occlusion and bloom. */
  private vrShading: THREE.Group | null = null;
  private vrShadingKey = '';
  /** Most lamps with light while VR runs (null outside VR). */
  private vrMaxLamps: number | null = null;
  /**
   * Getting the house ready for the headset (see xr/vrLoading.ts): while set, the headset shows the loading
   * screen and the house's shader programs compile in the background.
   */
  private vrPrep: { stage: VRPrepStage; since: number; pending: Set<THREE.Material>; total: number; texturesSince: number } | null = null;
  /** Something changed the shader programs while in VR (lamps, quality): check them before the next frame. */
  private vrProgramsDirty = false;
  private vrLoading: VRLoadingScreen | null = null;
  private vrStartTime = 0;
  private vrError: string | null = null;
  private vrInfo: VRInfo = VR_INFO_IDLE;
  /** The running VR session (null outside VR): its end is handled only once. */
  private vrSession: XRSession | null = null;
  /** Time steps that match the headset's display (see xr/frameClock.ts). */
  private readonly xrClock = new XRFrameClock();
  /** When (performance.now) the headset last asked for a frame. */
  private lastXRFrame = 0;
  /** Checks on the PC whether the headset still asks for frames (it stops when it falls asleep). */
  private vrWatchdog: ReturnType<typeof setInterval> | null = null;
  /** Show what the headset sees on the monitor, too (costs one more, smaller picture every other frame). */
  private vrMirror = false;
  private mirrorCamera: THREE.PerspectiveCamera | null = null;
  private mirrorFrame = 0;
  /** Real reflections of the mirrors in the realistic view (see mirrors.ts). */
  private readonly sight = new Sightlines();
  private readonly mirrors = new MirrorReflections(this.sight);
  /** When (performance.now) the reflections were last chosen. */
  private lastReflections = 0;
  private readonly drawingSize = new THREE.Vector2();
  /** How far each door is open (view state, not saved) and the turning parts of the doors in the scene. */
  private readonly doorStates = new DoorStates();
  private readonly windows = new WindowMotion();
  private doorPivots: Array<{ readonly object: THREE.Object3D; readonly data: DoorPivotData }> = [];
  private garageDoors: Array<{ readonly object: THREE.Object3D; readonly data: GarageDoorData }> = [];
  /** Folding tables in the scene: how far each is folded lives in foldStates (view state, like doors). */
  private readonly foldStates = new FoldStates();
  /** Lamps switched on or off and shutters driven up or down with the switches of the house (view state, too). */
  private readonly lampStates = new LampStates();
  private readonly shadeStates = new ShadeStates();
  private readonly lampGlow: LampGlow;
  /** Version of the lamp states in the picture, and the switches whose light was worked out ahead. */
  private shownLamps = 0;
  private expectedLight = '';
  private curtains: Array<{ readonly curtain: ShadeCurtain; readonly group: THREE.Object3D }> = [];
  private foldRigs: Array<{ readonly object: THREE.Object3D; readonly data: FoldRigData }> = [];
  private lastDoorTap: { readonly id: string; readonly time: number } | null = null;
  private readonly timer = new THREE.Timer();
  private lastFrameTime = 0;
  private slowFrames = 0;
  /** Phones: the picture on screen is held while an ladder or a fire moves in front of it (see drawParts). */
  private pictureHeld = false;
  private heldParts: readonly THREE.Object3D[] = [];
  private readonly scenery = new LiveScenery();
  /** Phones: a simpler house to build once the view rests outside a walk (see trackFrameTime). */
  private pendingQuality: QualityLevel | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private objectDrag: ObjectDrag | null = null;
  /** Press on empty space: a click without dragging clears the selection. */
  private emptyPress: { readonly pointerId: number; readonly x: number; readonly y: number } | null = null;
  private dragCounter = 0;
  private shown = true;
  /** Only for a visit that is prepared while hidden. */
  private quiet: QuietTime | null = null;
  private prepareTimer: ReturnType<typeof setTimeout> | null = null;
  private preparedOnce = false;
  /** Look or time of day changed while hidden; the plan changed since the scene was built. */
  private settingsStale = false;
  private modelStale = true;

  constructor(
    private readonly container: HTMLElement,
    private readonly services: EditorServices,
    onWalkStatus: (status: WalkStatus) => void = () => undefined,
    private readonly onVRStatus: (active: boolean) => void = () => undefined,
    private readonly onVRInfo: (info: VRInfo) => void = () => undefined,
    private readonly onProgress: (progress: VisitProgress | null) => void = () => undefined,
    options: ViewerOptions = {},
  ) {
    this.shown = !options.hidden;
    if (options.prepare) this.quiet = new QuietTime(window);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    // VR (WebXR): only used once a session starts; until then rendering is unchanged
    this.renderer.xr.enabled = true;
    this.renderer.shadowMap.enabled = true;
    // Nothing that casts shadows moves while the camera moves: render shadows only after changes
    // (see shadowsDirty). This keeps lamp shadows affordable on phones.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.watchContextLoss();

    this.materials = createMaterials();
    this.textures = new TextureCache(() => { this.lightDirty = true; this.requestRender(); });
    this.surfaces = new SurfaceMaterials(this.textures);
    this.furniture = new FurnitureLibrary(this.textures);
    this.lampGlow = new LampGlow(this.furniture);
    this.lighting = new SceneLighting(this.scene, this.renderer, this.materials.ground);

    const groundGeometry = new THREE.PlaneGeometry(GROUND_EXTENT, GROUND_EXTENT);
    // Texture coordinates in meters, like the garden areas: the lawn and the ground share one grass texture
    const uv = groundGeometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * GROUND_EXTENT, uv.getY(i) * GROUND_EXTENT);
    this.flatGround = groundGeometry;
    this.ground = new THREE.Mesh(groundGeometry, this.materials.ground);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = GROUND_OFFSET * CM; // a little below the room floors to avoid flickering
    this.ground.receiveShadow = true;
    this.scene.add(this.ground, this.cover.root);
    this.scene.add(this.aerialGround.mesh);

    // Orbit camera: left drag rotates, right/middle drag pans, wheel zooms
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.glide = new OrbitGlide(this.controls, this.camera);
    this.controls.screenSpacePanning = true;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02; // stay above the ground
    this.controls.minDistance = 0.5;
    this.controls.maxDistance = 300;
    this.controls.addEventListener('change', () => this.requestRender());
    this.controls.addEventListener('start', () => {
      this.cameraTouched = true;
    });
    this.controls.addEventListener('end', () => this.publishViewCenter());
    this.attachFurnitureInput();
    this.camera.position.set(8, 12, 18);
    this.controls.target.set(0, 0, 0);

    this.walk = new WalkMode(this.camera, this.renderer.domElement, (status) => {
      this.controls.enabled = !status.active;
      this.applyPixelRatio();
      if (!status.active) {
        this.controls.update();
        this.requestRender();
      }
      // Remember where the walk ended: the next walk on the same floor continues there
      const spot = status.active ? null : this.walk?.lastSpot;
      if (spot && spot !== services.editor.get().walkSpot) services.editor.set({ walking: false, walkSpot: spot });
      else services.editor.set({ walking: status.active });
      onWalkStatus(status);
    }, this.doorStates, this.foldStates, this.windows, this.lampStates, this.shadeStates);

    this.vr = new VRMode(
      this.renderer,
      this.scene,
      this.camera,
      this.doorStates,
      (origin, direction, maxDistance) => {
        this.raycaster.set(origin, direction);
        return this.doorAt(this.raycaster, maxDistance);
      },
      (origin, direction, maxDistance) => {
        this.raycaster.set(origin, direction);
        return this.furnitureAt(this.raycaster, maxDistance);
      },
      this.foldStates,
      (origin, direction, maxDistance) => {
        this.raycaster.set(origin, direction);
        return this.tableAt(this.raycaster, maxDistance);
      },
      this.windows,
      this.lampStates,
      this.shadeStates,
    );

    // Look speed while walking (settings); follows changes right away
    this.walk.setLookSensitivity(services.editor.get().lookSensitivity);
    this.cleanups.push(services.editor.subscribe(() => this.walk.setLookSensitivity(services.editor.get().lookSensitivity)));

    this.applyViewSettings(true);
    this.shownProjectId = services.project.project.id;
    // Test hook for automated screenshots (open the app with #debug3d)
    if (this.shown && window.location.hash === '#debug3d') (window as unknown as { viewer3d?: Viewer3D }).viewer3d = this;

    this.cleanups.push(
      services.project.subscribe(() => {
        this.modelStale = true;
        // Another house was opened: building it takes a moment
        if (services.project.project.id !== this.shownProjectId) {
          this.shownProjectId = services.project.project.id;
          if (this.presentation && this.shown && !this.vr.isActive) {
            if (this.walk.isActive) this.stopWalk(); // it stood in the house before
            this.cancelVisitWork();
            this.loading = { percent: 5 };
            this.notifyProgress(5, 'Haus und Grundstück');
          } else this.markSlowUpdate();
        }
        this.invalidate();
      }),
    );
    let previousSettings = this.settingsKey();
    const updateSettings = () => {
      const key = this.settingsKey();
      if (key !== previousSettings) {
        previousSettings = key;
        if (this.shown) this.applyViewSettings(false);
        else {
          this.settingsStale = true;
          this.requestRender();
        }
      }
    };
    // The plan matters, too: the sun turns with the north of the plot
    this.cleanups.push(services.editor.subscribe(updateSettings), services.project.subscribe(updateSettings));
    // Aerial photo: a new photo arrived, it was switched off, or the plan was turned against north
    let previousAerial = services.editor.get().aerial;
    let previousGeo = services.project.project.site.geo;
    const updateAerial = () => {
      const aerial = services.editor.get().aerial;
      const geo = services.project.project.site.geo;
      if (aerial === previousAerial && geo === previousGeo) return;
      previousAerial = aerial;
      previousGeo = geo;
      this.updateAerialGround();
    };
    this.cleanups.push(services.editor.subscribe(updateAerial), services.project.subscribe(updateAerial));
    this.updateAerialGround();
    let previousSelection = services.editor.get().selectedIds;
    let previousFloor = services.editor.get().activeFloorId;
    let previousWholeHouse = services.editor.get().wholeHouse;
    this.cleanups.push(
      services.editor.subscribe(() => {
        const { selectedIds, activeFloorId, wholeHouse } = services.editor.get();
        if (selectedIds !== previousSelection || activeFloorId !== previousFloor || wholeHouse !== previousWholeHouse) {
          previousSelection = selectedIds;
          previousFloor = activeFloorId;
          previousWholeHouse = wholeHouse;
          this.invalidate();
        }
      }),
    );
    const observer = new ResizeObserver(() => this.onResize());
    observer.observe(container);
    this.cleanups.push(() => observer.disconnect());
    this.onResize();
  }

  /**
   * Hides or shows the viewer while it stays alive. Hidden it draws nothing; a visit that is prepared gets
   * its rooms, light and shaders ready in the pauses of the user, so that opening "3D" shows it at once.
   */
  setShown(shown: boolean): void {
    if (shown === this.shown) return;
    if (!shown) {
      if (this.vr.isActive) this.stopVR();
      if (this.walk.isActive) this.stopWalk();
    }
    this.shown = shown;
    if (this.frameHandle !== null) cancelAnimationFrame(this.frameHandle);
    this.frameHandle = null;
    this.stopPreparing();
    this.resolution.reset();
    if (!shown) {
      this.ultraWatch.end();
      this.requestRender();
      return;
    }
    if (window.location.hash === '#debug3d') (window as unknown as { viewer3d?: Viewer3D }).viewer3d = this;
    if (this.settingsStale) this.applyStaleSettings();
    if (this.presentation && this.needsRebuild && this.modelStale) this.loading ??= { percent: 5 };
    if (this.loading) this.notifyProgress(this.loading.percent, this.loading.turn ? 'Licht und Schatten' : 'Haus und Grundstück');
    this.timer.update();
    this.requestRender();
  }

  private applyStaleSettings(): void {
    this.settingsStale = false;
    this.applyViewSettings(false);
    // Another look or quality builds everything again: worth the loading screen, like a change of the plan
    if (this.needsRebuild) this.modelStale = true;
  }

  private stopPreparing(): void {
    if (this.prepareTimer !== null) clearTimeout(this.prepareTimer);
    this.prepareTimer = null;
  }

  /** The next step of the hidden preparation, as soon as the user pauses. */
  private prepareSoon(): void {
    const { quiet } = this;
    if (!quiet || this.prepareTimer !== null) return;
    const running = !this.needsRebuild && !!(this.loading?.steps || this.loading?.frame);
    this.prepareTimer = setTimeout(() => {
      this.prepareTimer = null;
      if (this.contextLost) return;
      const pause = running && !this.needsRebuild ? PREPARE_QUIET_MS.step
        : this.preparedOnce ? PREPARE_QUIET_MS.again : PREPARE_QUIET_MS.first;
      if (document.visibilityState !== 'visible' || quiet.elapsed < pause) {
        this.prepareSoon();
        return;
      }
      if (this.settingsStale) this.applyStaleSettings();
      if (this.needsRebuild && this.modelStale) this.loading ??= { percent: 5 };
      this.renderFrame();
    }, running && quiet.elapsed > PREPARE_QUIET_MS.step ? 0 : PREPARE_POLL_MS);
  }

  dispose(): void {
    this.stopPreparing();
    this.ultraWatch.end();
    this.quiet?.dispose();
    this.cancelVisitWork();
    this.busyEnd?.();
    this.textureBusyEnd?.();
    void this.renderer.xr.getSession()?.end().catch(() => undefined);
    if (this.vrWatchdog !== null) clearInterval(this.vrWatchdog);
    this.vrWatchdog = null;
    this.vrSession = null;
    this.renderer.setAnimationLoop(null);
    this.vr.dispose();
    this.vrLoading?.dispose();
    if (this.vrShading) disposeVRShading(this.vrShading);
    this.walk.dispose();
    for (const cleanup of this.cleanups) cleanup();
    if (this.frameHandle !== null) cancelAnimationFrame(this.frameHandle);
    this.controls.dispose();
    if (this.shadowTimer !== null) clearTimeout(this.shadowTimer);
    this.roomLight.dispose();
    this.clearGroupCache();
    this.removeLamps();
    this.furniture.dispose();
    this.surfaces.dispose();
    this.textures.dispose();
    this.horizon.dispose();
    this.cover.dispose();
    this.solids.dispose();
    this.shadowTarget?.dispose();
    this.lighting.dispose();
    this.post?.dispose();
    this.realisticGround?.dispose();
    if (this.ground.geometry !== this.flatGround) this.ground.geometry.dispose();
    this.clearGroundTiles();
    this.flatGround.dispose();
    this.aerialGround.dispose();
    disposeMaterials(this.materials);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** Starts the first-person walk (touch = joystick and swipe instead of mouse and keyboard). */
  startWalk(touch: boolean): void {
    if (this.needsRebuild) this.rebuild();
    this.walk.start(shownHouse(this.services.project.project), activeFloor(this.services), touch, this.services.editor.get().walkSpot);
    this.timer.update();
    // Walking shows the whole house (all floors and the roof)
    this.markSlowUpdate();
    this.invalidate();
  }

  stopWalk(): void {
    this.walk.stop();
    this.invalidate();
  }

  get vrActive(): boolean {
    return this.vr.isActive;
  }

  /**
   * Starts VR (must be called from a click: browsers only open VR after a user action). The headset shows
   * the whole house; the player starts in the largest room of the selected floor. Throws if the browser
   * refuses (no headset, permission denied).
   */
  async startVR(): Promise<void> {
    const xr = navigator.xr;
    if (!xr || this.vr.isActive) return;
    // Request first: the click only counts for a moment
    const session = await xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    if (this.walk.isActive) this.walk.stop();
    const plan = vrRenderPlan(navigator.userAgent, this.services.editor.get().renderQuality, this.qualityLevel);
    this.renderer.xr.setReferenceSpaceType('local-floor');
    this.renderer.xr.setFramebufferScaleFactor(plan.framebufferScale);
    this.qualityBeforeVR = this.qualityLevel;
    this.qualityLevel = plan.quality;
    this.vrMaxLamps = plan.maxLamps;
    this.slowFrames = 0;
    // three.js restores the canvas size after the session ends and then reports 'sessionend'
    const onEnd = () => {
      this.renderer.xr.removeEventListener('sessionend', onEnd);
      this.endVR(session);
    };
    this.renderer.xr.addEventListener('sessionend', onEnd);
    try {
      // Chrome / Edge on a PC: the classic layer (a projection layer there never reaches the headset)
      const start = () => this.renderer.xr.setSession(session);
      if (useProjectionLayer(session.enabledFeatures, navigator.userAgent)) await start();
      else await withClassicLayer(xrBindingPrototype(), start);
    } catch (error) {
      this.renderer.xr.removeEventListener('sessionend', onEnd);
      void session.end().catch(() => undefined);
      this.qualityLevel = this.qualityBeforeVR;
      this.qualityBeforeVR = null;
      this.vrMaxLamps = null;
      throw error;
    }
    this.renderer.xr.setFoveation(plan.foveation);
    if (this.frameHandle !== null) {
      cancelAnimationFrame(this.frameHandle);
      this.frameHandle = null;
    }
    this.controls.enabled = false;
    this.vrSession = session;
    this.vrStartTime = performance.now();
    this.lastXRFrame = this.vrStartTime;
    this.xrClock.reset();
    this.pendingLampShadows = [];
    this.vrError = null;
    this.vrWatchdog = setInterval(() => this.checkVRFrames(), VR_WATCHDOG_INTERVAL_MS);
    // The player's place first: the lamps nearest to it get the lights
    this.vr.start(shownHouse(this.services.project.project), activeFloor(this.services));
    this.applyQuality();
    // The house is built and its shaders compiled over the next frames, behind a loading screen
    this.needsRebuild = true;
    this.vrLoading ??= new VRLoadingScreen();
    this.vrPrep = { stage: 'start', since: performance.now(), pending: new Set(), total: 0, texturesSince: 0 };
    this.timer.update();
    // Only the headset's own frames: three.js also starts the page's frame loop here, and on a PC that one
    // keeps running while VR is on. Drawing the whole house a second time per frame (into nothing) cost
    // half the computer's time and made the headset drop frames – the stutter while walking.
    this.renderer.setAnimationLoop((time, frame) => {
      if (frame) this.renderXRFrame(time, frame);
    });
    this.onVRStatus(true);
    this.reportVRInfo();
  }

  /** Leaves VR (the headset's own button or "VR beenden" on the screen). */
  stopVR(): void {
    void this.endVRSession();
  }

  /**
   * Ends VR and starts it again (must be called from a click). For a headset that woke up from standby
   * with a black picture: the old session is stuck, a new one gets a fresh connection to the headset.
   */
  async restartVR(): Promise<void> {
    await this.endVRSession();
    await this.startVR();
  }

  /**
   * Asks the browser to end the session. A headset that fell asleep may never answer: then three.js and
   * this view are told the session ended anyway, so the page is usable again and VR can start anew.
   */
  private async endVRSession(): Promise<void> {
    const session = this.vrSession;
    if (!session) return;
    const ended = new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => resolve(false), VR_END_TIMEOUT_MS);
      const onEnd = () => {
        clearTimeout(timeout);
        resolve(true);
      };
      session.addEventListener('end', onEnd, { once: true });
    });
    void session.end().catch(() => undefined);
    if (await ended) return;
    // three.js cleans up on the session's 'end' event (it does not look at the event itself)
    if (this.vrSession === session) session.dispatchEvent(new Event('end'));
  }

  /**
   * Runs on the PC once a second while VR is on. A headset that is taken off falls asleep and stops asking
   * for frames; with Virtual Desktop or Quest Link the session often does not come back from that and the
   * headset stays black. So the PC card says what is going on and offers "VR neu starten"; on a PC, a
   * session that stays silent for long is ended, so the next "VR" click starts cleanly.
   */
  private checkVRFrames(): void {
    if (!this.vrSession) return;
    const stall = vrStall(performance.now() - this.lastXRFrame, isStandaloneHeadset(navigator.userAgent));
    if (stall.end) {
      void this.endVRSession();
      return;
    }
    this.reportVRInfo(stall.paused);
  }

  /** Shows what the headset sees on the monitor as well (PC only; off by default). */
  setVRMirror(on: boolean): void {
    this.vrMirror = on;
  }

  /** The VR session ended: back to the normal view. */
  private endVR(session: XRSession): void {
    if (this.vrSession !== session) return;
    this.vrSession = null;
    if (this.vrWatchdog !== null) clearInterval(this.vrWatchdog);
    this.vrWatchdog = null;
    this.pendingLampShadows = [];
    this.renderer.setAnimationLoop(null);
    this.vr.stop();
    this.vrPrep = null;
    this.vrProgramsDirty = false;
    this.vrMaxLamps = null;
    this.vrLoading?.dispose();
    this.vrLoading = null;
    this.updateVRShading();
    if (this.qualityBeforeVR) this.qualityLevel = this.qualityBeforeVR;
    this.qualityBeforeVR = null;
    this.controls.enabled = !this.walk.isActive;
    this.controls.update();
    this.applyQuality();
    this.onResize();
    this.invalidate();
    this.onVRStatus(false);
    this.vrInfo = VR_INFO_IDLE;
    this.onVRInfo(VR_INFO_IDLE);
  }

  /**
   * VR in the realistic look: lays the baked shade over floors and ceilings and puts a glow around lit
   * lamps (see xr/vrShading.ts). Outside VR (or in "Planung") it removes them again, so the normal views
   * stay exactly as they are. Built again only when the house, the look or the lamps change.
   */
  private updateVRShading(): void {
    const wanted = this.vr.isActive && this.mode === 'realistic';
    const project = this.services.project.project;
    const key = wanted ? `${refId(project)}` : '';
    if (key === this.vrShadingKey) return;
    this.vrShadingKey = key;
    if (this.vrShading) {
      this.scene.remove(this.vrShading);
      disposeVRShading(this.vrShading);
      this.vrShading = null;
    }
    if (!wanted) return;
    this.vrShading = buildVRShading(project);
    showHalos(this.vrShading, (ref) => this.lampStates.level(ref), this.lampsOn);
    this.scene.add(this.vrShading);
  }

  /** One frame in VR: called by the headset 72–120 times per second; `time` is the headset's frame time (ms). */
  private renderXRFrame(time: number, frame: XRFrame): void {
    try {
      this.lastXRFrame = performance.now();
      this.timer.update();
      // Steps in the headset's own rhythm: walking with the stick stays smooth (see xr/frameClock.ts)
      const dt = this.xrClock.step(time);
      // The head is followed even while the house is being prepared
      this.vr.update(dt, frame);
      if (this.prepareVR()) {
        this.drawVRLoading();
      } else {
        if (this.paintWait > 0) this.paintWait -= 1;
        this.stepDoors(dt);
        // The realistic tour keeps a fixed set of shadows throughout the session.
        this.followLamps();
        this.draw();
        if (this.vrMirror) this.drawVRMirror();
        this.updateBusy();
        this.trackFrameTime();
      }
    } catch (error) {
      // One faulty frame must not leave the headset black: note the first error (shown on the PC) and
      // keep going with the next frame
      if (this.vrError === null) {
        this.vrError = error instanceof Error ? error.message : String(error);
        console.error('VR frame failed', error);
      }
      try {
        this.drawVRLoading();
      } catch {
        // Nothing more can be drawn in this frame
      }
    }
    this.reportVRInfo();
  }

  /**
   * Gets the house ready for the headset without blocking the page (see xr/vrLoading.ts). Returns true
   * while it is not ready yet: then the headset shows the loading screen instead of the house.
   */
  private prepareVR(): boolean {
    if (!this.vrPrep && !this.needsRebuild && !this.vrProgramsDirty) return false;
    const now = performance.now();
    const prep = (this.vrPrep ??= { stage: 'scene', since: now, pending: new Set(), total: 0, texturesSince: 0 });
    if (prep.stage === 'start') {
      // The very first frame shows only the loading screen, so the headset has a picture at once
      prep.stage = 'scene';
      return true;
    }
    if (this.needsRebuild || prep.stage === 'scene') {
      if (this.needsRebuild) this.rebuild();
      this.vrProgramsDirty = false;
      prep.stage = 'textures';
      prep.texturesSince = now;
    }
    if (prep.stage === 'textures') {
      // Generated textures arrive in the background; wait a moment for them so the house does not pop in
      if (this.textures.busy && now - prep.texturesSince < VR_TEXTURE_TIMEOUT_MS) return true;
      if (this.mode === 'realistic') this.updateEnvironmentInVR();
      // Hands the shader programs to the driver: with KHR_parallel_shader_compile it compiles them in the
      // background, the first draw would otherwise wait for every one of them
      prep.pending = this.renderer.compile(this.scene, this.camera) as Set<THREE.Material>;
      prep.total = prep.pending.size;
      prep.stage = 'shaders';
    }
    if (this.vrProgramsDirty) {
      // Lamps or quality changed while the programs compiled: check again
      this.vrProgramsDirty = false;
      prep.stage = 'scene';
      return true;
    }
    const left = pendingPrograms(prep.pending, (material) => (this.renderer.properties.get(material) as { currentProgram?: { isReady(): boolean } }).currentProgram);
    if (left > 0 && now - prep.since < VR_COMPILE_TIMEOUT_MS) {
      this.vrLoading?.setProgress(vrPrepProgress('shaders', prep.total - left, prep.total));
      return true;
    }
    // Ready: the house's shadows are drawn with the next frame
    this.vrPrep = null;
    this.shadowsDirty = true;
    this.lampShadowsDirty = true;
    this.lastShadowUpdate = Number.NEGATIVE_INFINITY;
    return false;
  }

  /**
   * The sky reflection is made once by rendering a small room into a cube texture. While VR runs, three.js
   * would draw that with the headset's cameras instead: switch VR off for that moment.
   */
  private updateEnvironmentInVR(): void {
    const xr = this.renderer.xr;
    const enabled = xr.enabled;
    xr.enabled = false;
    try {
      this.lighting.updateEnvironment();
    } finally {
      xr.enabled = enabled;
    }
  }

  /** The loading screen in the headset (light: basic materials only). */
  private drawVRLoading(): void {
    const loading = (this.vrLoading ??= new VRLoadingScreen());
    const prep = this.vrPrep;
    if (prep && prep.stage !== 'shaders') loading.setProgress(vrPrepProgress(prep.stage));
    loading.follow(this.camera, this.vr.floorHeight);
    this.renderer.render(loading.scene, this.camera);
  }

  /**
   * Draws what the headset sees into the page as well, every other frame and at monitor size (the canvas
   * is not used by the headset itself, which draws into its own picture).
   */
  private drawVRMirror(): void {
    this.mirrorFrame = (this.mirrorFrame + 1) % 2;
    if (this.mirrorFrame !== 0) return;
    const renderer = this.renderer;
    const canvas = renderer.domElement;
    const width = Math.max(1, Math.round(canvas.clientWidth * VR_MIRROR_SCALE));
    const height = Math.max(1, Math.round(canvas.clientHeight * VR_MIRROR_SCALE));
    // three.js made the canvas as large as the headset's picture; the mirror needs far fewer pixels
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const head = renderer.xr.getCamera();
    const mirror = (this.mirrorCamera ??= new THREE.PerspectiveCamera(80, 1, 0.05, 500));
    mirror.aspect = width / height;
    mirror.near = this.camera.near;
    mirror.far = this.camera.far;
    mirror.updateProjectionMatrix();
    head.matrixWorld.decompose(mirror.position, mirror.quaternion, mirror.scale);
    const target = renderer.getRenderTarget();
    const xr = renderer.xr;
    xr.enabled = false;
    try {
      renderer.setRenderTarget(null);
      renderer.setViewport(0, 0, width, height);
      renderer.render(this.scene, mirror);
    } finally {
      xr.enabled = true;
      renderer.setRenderTarget(target);
    }
  }

  /** Tells the VR card on the PC how far the headset is (only when something changed). */
  private reportVRInfo(paused = false): void {
    if (!this.vr.isActive) return;
    const prep = this.vrPrep;
    const info: VRInfo = {
      paused,
      preparing: prep ? (this.vrLoading?.percent ?? 0) / 100 : null,
      noTracking: !this.vr.hasTracking && performance.now() - this.vrStartTime > VR_NO_TRACKING_HINT_S * 1000,
      error: this.vrError,
    };
    if (sameVRInfo(info, this.vrInfo)) return;
    this.vrInfo = info;
    this.onVRInfo(info);
  }

  /** Doors swing open or shut, folding tables fold; their shadows follow. */
  private stepDoors(dt: number): void {
    // A pause before the first frame must not make them jump
    const slowly = this.foldStates.slowlyMoving;
    const doorMoved = this.doorStates.step(Math.min(dt, 0.1));
    if (doorMoved) this.applyDoorAngles();
    const tableMoved = this.foldStates.step(Math.min(dt, 0.1));
    if (tableMoved) this.applyFoldShares();
    const shadeMoved = this.shadeStates.step(Math.min(dt, 0.1));
    if (shadeMoved) this.applyShades();
    if (this.lampStates.version !== this.shownLamps) this.applySwitches();
    this.stepRoomLight();
    const ladder = this.lowMemoryDevice && slowly && tableMoved && !doorMoved && !shadeMoved;
    const moved = doorMoved || tableMoved || shadeMoved;
    const refresh = this.doorShadows.update(moved, ladder, this.mobileFrames.phase === 'still');
    if (this.desktopVisit) {
      this.followWithShadows(moved, dt);
      return;
    }
    if (this.mobileVisit) this.refreshLampShadows(moved);
    if (refresh) {
      // Door leaves cast shadows: the sun's follow at once, the lamps' once the door has stopped
      if (refresh.sun) this.shadowsDirty = true;
      if (refresh.lamps && !this.mobileVisit) this.lampShadowsDirty = true;
      // On phones the ladder moves in front of a held picture (see drawParts): that one stays as it is
      this.requestRender(!ladder || !this.foldStates.slowlyMoving);
    }
  }

  /** How the switches of the house stand now. */
  private get liveHouse(): LiveHouse {
    return { lamps: this.lampStates, lampsOn: this.lampsOn, shades: this.shadeStates };
  }

  /** Lowers every curtain as far as it is now; the daylight in the rooms follows (see liveField.ts). */
  private applyShades(): void {
    for (const { curtain } of this.curtains) curtain.apply(this.shadeStates.closed(curtain.id));
    if (this.presentation) this.roomLight.follow(this.liveHouse);
    this.shadowsDirty = true;
    this.requestRender();
  }

  /**
   * Works out the changed light of rooms bit by bit, so that pictures keep coming meanwhile. Standing in front of a
   * switch the light it would bring is worked out ahead: then the press shows at once.
   */
  private stepRoomLight(): void {
    if (!this.presentation || this.loading) return;
    if (!this.roomLight.pending) {
      const keys = this.vr.isActive ? this.vr.keysInReach : this.walk.keysInReach;
      const wanted = keys.length ? `${this.lampStates.version}|${keys.map((key) => key.id).join()}` : '';
      if (wanted === this.expectedLight) return;
      this.expectedLight = wanted;
      const { shades, lampsOn } = this.liveHouse;
      for (const key of keys) {
        const level = lightAfter(key, this.lampStates);
        if (level !== null) this.roomLight.expect({ lamps: this.lampStates.preview(key.lamps, level), lampsOn, shades });
      }
      if (!this.roomLight.pending) return;
    }
    // At rest the next picture may come a little later
    const budget = this.vr.isActive ? 2 : this.lowMemoryDevice ? 4 : this.walk.isActive ? 5 : 12;
    if (this.roomLight.work(budget)) this.requestRender();
    else this.requestRender(false);
  }

  /** Light sources that are switched off stay in the scene: another number of them means other shaders. */
  private dimLamps(): void {
    for (const { holder, objectId } of this.lampHolders.values()) {
      for (const light of holder.children) {
        if (!(light instanceof THREE.PointLight || light instanceof THREE.SpotLight) || light.userData.fire) continue;
        light.userData.full ??= light.intensity;
        light.intensity = (light.userData.full as number) * this.lampStates.level(objectId);
      }
    }
  }

  /** Shows lamps and shutters as they are switched now. */
  private applySwitches(): void {
    const { lampsOn, lampStates } = this;
    this.shownLamps = lampStates.version;
    if (this.content && this.lampGlow.apply((ref) => lampStates.level(ref), lampsOn ? 1 : 0)) {
      this.lightDirty = true;
      this.furnitureMeshes = null;
    }
    this.dimLamps();
    if (this.presentation) {
      this.roomLight.update(this.lighting.current.daylight, lampsOn || lampStates.anyExtra);
      this.roomLight.follow(this.liveHouse);
    }
    if (this.vrShading) showHalos(this.vrShading, (ref) => lampStates.level(ref), lampsOn);
    this.requestRender();
  }

  /**
   * Visit on phones: once something has stopped, the lamps that shine on it draw their shadows again. Not all
   * lamps at once: the fire in the garden alone would draw the whole house six times for a ladder upstairs.
   */
  private refreshLampShadows(moved: boolean): void {
    if (!moved && !this.liveShadows.pending) return;
    const atOnce = this.mobileFrames.phase === 'still' ? Infinity : 1;
    const lamps = this.liveShadows.step(moved, this.lampShadows(), moved ? 0 : atOnce);
    if (!lamps.length) return;
    for (const light of lamps) light.shadow.needsUpdate = true;
    this.renderer.shadowMap.needsUpdate = true;
    this.requestRender();
  }

  /** Visit on PCs: the shadows of the sun and of the lamps nearby follow what moves, picture by picture. */
  private followWithShadows(moved: boolean, dt: number): void {
    if (!moved && !this.liveShadows.pending) return;
    const most = this.premium ? 3 : this.qualityLevel === 'high' ? 2 : 1;
    const budget = moved ? liveLampBudget(most, dt, this.liveShadowPicture++) : Math.max(1, liveLampBudget(most, dt, 0));
    const lamps = this.liveShadows.step(moved, this.lampShadows(), budget);
    for (const light of lamps) light.shadow.needsUpdate = true;
    if (moved || lamps.length) {
      this.shadowsDirty = true;
      // On a slow PC the usual pause between two shadow updates stays
      if (dt < 1 / 25 || lamps.length) this.lastShadowUpdate = Number.NEGATIVE_INFINITY;
    }
    this.requestRender();
  }

  private lampShadows(): LampShadow[] {
    const lamps: LampShadow[] = [];
    for (const { holder } of this.lampHolders.values()) {
      holder.traverse((light) => {
        if (!(light instanceof THREE.PointLight || light instanceof THREE.SpotLight) || !light.castShadow) return;
        const position = light.getWorldPosition(new THREE.Vector3());
        const cone = light instanceof THREE.SpotLight
          ? { axis: light.target.getWorldPosition(new THREE.Vector3()).sub(position).normalize(), angle: light.angle } : undefined;
        lamps.push({ light, position, reach: light.distance || Infinity, cone });
      });
    }
    return lamps;
  }

  /** Everything in the house whose movement changes shadows. */
  private movers(): Mover[] {
    const mover = (object: THREE.Object3D, value: () => number): Mover => ({ value, bounds: (box) => box.setFromObject(object) });
    return [
      ...this.doorPivots.map(({ object, data }) => mover(object, () => this.doorStates.angle(data.id))),
      ...this.garageDoors.map(({ object, data }) => mover(object, () => this.doorStates.angle(data.id))),
      ...this.foldRigs.map(({ object, data }) => mover(object, () => this.foldStates.share(data.id))),
      ...this.windows.movers(this.doorStates),
      ...this.curtains.map(({ curtain, group }): Mover => ({
        value: () => this.shadeStates.closed(curtain.id),
        bounds: (box) => curtain.bounds(box).applyMatrix4(group.matrixWorld),
      })),
    ];
  }

  /**
   * Draws the shadow maps that are due, without a picture. The picture afterwards can then leave out what
   * the eye does not see (see mobileVisibility.ts), although a lamp behind a wall still needs it.
   */
  private drawShadowMaps(): void {
    const target = (this.shadowTarget ??= new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }));
    // Far away from everything: only the lights matter
    this.shadowEye.position.set(0, 1e6, 0);
    const previous = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.shadowEye);
    this.renderer.setRenderTarget(previous);
  }

  /** Desktop: capture the mouse again after the browser released it. */
  lockPointer(): void {
    this.walk.lock();
  }

  setJoystick(x: number, y: number): void {
    this.walk.setStick({ x, y });
  }

  /** Jump button pressed (true) or released (false). */
  setJump(held: boolean): void {
    this.walk.setJump(held);
  }

  /** One of the actions shown while walking: a door, a switch, a table or a seat (see WalkStatus.actions). */
  act(id: string): void {
    if (this.walk.act(id)) this.requestRender();
  }

  /** Turns every door leaf in the scene to its current angle. */
  private applyDoorAngles(): void {
    this.windows.apply(this.doorStates);
    for (const { object, data } of this.doorPivots) {
      object.rotation.y = data.sign * this.doorStates.angle(data.id);
      data.press(this.doorStates.leverAngle(data.id));
    }
    for (const { object, data } of this.garageDoors) {
      applyMovingDoor(object, data.layout, this.doorStates.angle(data.id) / DOOR_OPEN_ANGLE);
    }
  }

  /** Folds every folding table in the scene as far as it is folded now. */
  private applyFoldShares(): void {
    for (const { object, data } of this.foldRigs) {
      applyFold(data, this.foldStates.share(data.id));
      object.updateMatrixWorld(true);
    }
  }

  /** Id of the first folding table the ray hits (VR: folding it with the trigger). */
  private tableAt(raycaster: THREE.Raycaster, maxDistance: number): string | null {
    if (this.foldRigs.length === 0) return null;
    const hit = raycaster.intersectObjects(this.foldRigs.map((rig) => rig.object), true)[0];
    if (!hit || hit.distance > maxDistance) return null;
    let object: THREE.Object3D | null = hit.object;
    while (object && !object.userData[FOLD_RIG]) object = object.parent;
    return object ? (object.userData[FOLD_RIG] as FoldRigData).id : null;
  }

  /** Id of the door leaf under the pointer (any floor shown). */
  private pickDoor(event: PointerEvent): string | null {
    if (!this.content) return null;
    this.setPointerFromEvent(event);
    return this.doorAt(this.raycaster);
  }

  /** Closest moving leaf under the cursor or a controller ray. */
  private doorAt(raycaster: THREE.Raycaster, maxDistance = Infinity): string | null {
    const targets = [...this.doorPivots.map((pivot) => pivot.object), ...this.garageDoors.map((door) => door.object)];
    const hit = raycaster.intersectObjects(targets, true)[0];
    const pane = this.windows.pick(raycaster.ray, Math.min(maxDistance, hit?.distance ?? Infinity));
    if (pane) return pane.id;
    if (!hit || hit.distance > maxDistance) return null;
    let object: THREE.Object3D | null = hit.object;
    while (object && !object.userData[DOOR_PIVOT] && !object.userData[GARAGE_DOOR]) object = object.parent;
    if (!object) return null;
    return ((object.userData[DOOR_PIVOT] ?? object.userData[GARAGE_DOOR]) as { id: string }).id;
  }

  /** The first piece of furniture the ray hits on any floor shown (VR: sitting down), with the hit point. */
  private furnitureAt(raycaster: THREE.Raycaster, maxDistance: number): { objectId: Id; point: THREE.Vector3 } | null {
    if (!this.content) return null;
    if (!this.furnitureMeshes) {
      const meshes: THREE.Object3D[] = [];
      this.content.traverse((object) => {
        if (object.userData[OBJECT_IDS]) meshes.push(object);
      });
      this.furnitureMeshes = meshes;
    }
    const hit = raycaster.intersectObjects(this.furnitureMeshes, false)[0];
    if (!hit || hit.distance > maxDistance) return null;
    // Instanced furniture: the instance tells the object; a folding table is a plain mesh of its own
    const objectId = (hit.object.userData[OBJECT_IDS] as Id[])[hit.instanceId ?? 0];
    return objectId ? { objectId, point: hit.point } : null;
  }

  /** Moves the camera so that the whole floor is visible from a raised front-left angle. */
  resetCamera(): void {
    const bounds = this.planBounds();
    const center = new THREE.Vector3(((bounds.minX + bounds.maxX) / 2) * CM, 0, ((bounds.minY + bounds.maxY) / 2) * CM);
    const width = (bounds.maxX - bounds.minX) * CM;
    const depth = (bounds.maxY - bounds.minY) * CM;
    // Radius of a sphere around the house (all floors and the roof)
    const height = this.houseHeight();
    const radius = Math.max(Math.hypot(width, depth, height) / 2, 2);
    // Use the narrower of the vertical and horizontal field of view so the house fits in split view, too
    const vertical = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const horizontal = Math.atan(Math.tan(vertical) * this.camera.aspect);
    const distance = (radius / Math.sin(Math.min(vertical, horizontal))) * 1.05;
    const direction = new THREE.Vector3(-0.45, 0.85, 0.75).normalize();
    this.controls.target.copy(center).setY(Math.max(1, height / 3));
    this.camera.position.copy(center).addScaledVector(direction, distance);
    this.controls.update();
    this.cameraTouched = false;
    this.publishViewCenter();
    this.requestRender();
  }

  /**
   * Turns the orbit camera to these pieces of furniture on the active floor, seen from above into the open house.
   * `covered` is the part of the view's height, from the top, that lies behind a card.
   */
  showFurniture(objects: readonly PlacedObject[], covered = 0): void {
    const bounds = boundsOf(objects.map((object) => object.position));
    if (!bounds || this.walk.isActive || this.vr.isActive) return;
    // Under the roof there would be nothing to see
    if (this.services.editor.get().wholeHouse) this.services.editor.set({ wholeHouse: false });
    const floor = activeFloor(this.services);
    const center = new THREE.Vector3(((bounds.minX + bounds.maxX) / 2) * CM, (floor.elevation + 70) * CM, ((bounds.minY + bounds.maxY) / 2) * CM);
    const radius = Math.max(1.3, Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) * CM * 0.5 + 0.8);
    const vertical = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const narrow = Math.atan(Math.tan(vertical) * Math.min(1 - covered, this.camera.aspect));
    // Same side as before, but steep enough to look over the walls
    const direction = this.camera.position.clone().sub(this.controls.target).setY(0);
    if (direction.lengthSq() < 0.01) direction.set(-0.5, 0, 0.8);
    direction.normalize().multiplyScalar(0.5).setY(0.87);
    const distance = (radius / Math.sin(narrow)) * 1.1;
    // Aiming behind the room moves the room itself down, out from under the card
    const behind = direction.clone().setY(0).normalize().multiplyScalar((-covered * distance * Math.tan(vertical)) / 0.87);
    this.controls.target.copy(center).add(behind);
    this.camera.position.copy(this.controls.target).addScaledVector(direction, distance);
    this.controls.update();
    this.cameraTouched = true;
    this.publishViewCenter();
    this.requestRender();
  }

  /** Tells the editor where the camera looks, so new furniture appears in the middle of the 3D view. */
  private publishViewCenter(): void {
    const target = this.controls.target;
    this.services.editor.set({ view3dCenter: { x: Math.round(target.x / CM), y: Math.round(target.z / CM) } });
  }

  // ------------------------------------------------------------ furniture: select and drag in 3D

  /**
   * Pressing on furniture selects it and drags it over the floor; everything else goes to the orbit
   * controls. The listeners run in the capture phase so they can claim the press before OrbitControls.
   */
  private attachFurnitureInput(): void {
    const canvas = this.renderer.domElement;
    const down = (event: PointerEvent) => this.onPointerDown(event);
    const move = (event: PointerEvent) => this.onPointerMove(event);
    const up = (event: PointerEvent) => this.onPointerUp(event);
    canvas.addEventListener('pointerdown', down, { capture: true });
    canvas.addEventListener('pointermove', move, { capture: true });
    canvas.addEventListener('pointerup', up, { capture: true });
    canvas.addEventListener('pointercancel', up, { capture: true });
    this.cleanups.push(() => {
      canvas.removeEventListener('pointerdown', down, { capture: true });
      canvas.removeEventListener('pointermove', move, { capture: true });
      canvas.removeEventListener('pointerup', up, { capture: true });
      canvas.removeEventListener('pointercancel', up, { capture: true });
    });
  }

  private setPointerFromEvent(event: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(pointer, this.camera);
  }

  /** Id of the piece of furniture under the pointer. */
  private pickObject(event: PointerEvent): Id | null {
    if (!this.activeContent) return null;
    this.setPointerFromEvent(event);
    const meshes: THREE.Object3D[] = [];
    this.activeContent.traverse((object) => {
      if (object.userData[OBJECT_IDS] || object.userData[JOINED_OBJECT_IDS]) meshes.push(object);
    });
    const hit = this.raycaster.intersectObjects(meshes, false)[0];
    if (!hit) return null;
    const joined = hit.object.userData[JOINED_OBJECT_IDS] as Id[] | undefined;
    if (joined) {
      // A worktop shared by several kitchen units: the unit under the pointer
      const local = hit.object.worldToLocal(hit.point.clone());
      const point = { x: local.x / CM, y: local.z / CM };
      const objects = activeFloor(this.services).objects.filter((object) => joined.includes(object.id));
      return (objects.find((object) => objectContains(object, point)) ?? objects.find((object) => objectContains(object, point, 5)))?.id ?? null;
    }
    // Instanced furniture: the instance tells the object; a folding table is a plain mesh of its own
    const ids = hit.object.userData[OBJECT_IDS] as Id[];
    return ids[hit.instanceId ?? 0] ?? null;
  }

  /** Point on the floor under the pointer, in plan coordinates (cm). */
  private floorPoint(event: PointerEvent): Vec2 | null {
    this.setPointerFromEvent(event);
    const elevation = activeFloor(this.services).elevation * CM;
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -elevation);
    const hit = this.raycaster.ray.intersectPlane(plane, new THREE.Vector3());
    return hit ? { x: hit.x / CM, y: hit.z / CM } : null;
  }

  private onPointerDown(event: PointerEvent): void {
    if (this.walk.isActive) return;
    if (this.services.editor.get().viewMode !== 'split') {
      if (event.button === 0) this.emptyPress = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
      return;
    }
    if (this.objectDrag) {
      // A second finger while dragging furniture: ignore it instead of starting to orbit
      event.stopImmediatePropagation();
      return;
    }
    if (event.button !== 0) return;
    const id = this.pickObject(event);
    if (!id) {
      this.emptyPress = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
      return;
    }
    const floor = activeFloor(this.services);
    const object = floor.objects.find((candidate) => candidate.id === id);
    const point = this.floorPoint(event);
    if (!object || !point) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    const { selectedIds } = this.services.editor.get();
    if (selectedIds.length !== 1 || selectedIds[0] !== id) this.services.editor.set({ tool: 'select', selectedIds: [id] });
    this.renderer.domElement.setPointerCapture(event.pointerId);
    this.objectDrag = {
      pointerId: event.pointerId,
      objectId: id,
      floor,
      grab: { x: point.x - object.position.x, y: point.y - object.position.y },
      start: { x: event.clientX, y: event.clientY },
      mergeKey: `drag3d-${++this.dragCounter}`,
      moved: false,
    };
    this.renderer.domElement.style.cursor = 'grabbing';
  }

  private onPointerMove(event: PointerEvent): void {
    if (this.services.editor.get().viewMode !== 'split') return;
    const drag = this.objectDrag;
    if (!drag) {
      if (event.pointerType === 'mouse' && event.buttons === 0 && !this.walk.isActive) {
        this.renderer.domElement.style.cursor = this.pickObject(event) ? 'grab' : '';
      }
      return;
    }
    if (event.pointerId !== drag.pointerId) return;
    event.stopImmediatePropagation();
    if (!drag.moved && Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) < DRAG_THRESHOLD_PX) return;
    drag.moved = true;
    const object = drag.floor.objects.find((candidate) => candidate.id === drag.objectId);
    const point = this.floorPoint(event);
    if (!object || !point) return;
    const placement = snapObjectTo(
      this.services,
      object,
      { x: point.x - drag.grab.x, y: point.y - drag.grab.y },
      !event.shiftKey,
    );
    const change = { position: placement.position, rotation: placement.rotation };
    this.services.project.execute(updateObjects(drag.floor, new Map([[object.id, change]]), 'Möbel verschieben'), {
      mergeKey: drag.mergeKey,
    });
  }

  private onPointerUp(event: PointerEvent): void {
    const drag = this.objectDrag;
    if (drag && event.pointerId === drag.pointerId) {
      event.stopImmediatePropagation();
      this.objectDrag = null;
      if (this.renderer.domElement.hasPointerCapture(event.pointerId)) {
        this.renderer.domElement.releasePointerCapture(event.pointerId);
      }
      this.renderer.domElement.style.cursor = event.pointerType === 'mouse' ? 'grab' : '';
      return;
    }
    const press = this.emptyPress;
    if (press && press.pointerId === event.pointerId) {
      this.emptyPress = null;
      const clicked = Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_THRESHOLD_PX;
      if (clicked && event.type === 'pointerup') {
        // Double click / double tap on a door opens or closes it
        const door = this.pickDoor(event);
        const now = performance.now();
        if (door && this.lastDoorTap?.id === door && now - this.lastDoorTap.time < DOUBLE_TAP_MS) {
          this.doorStates.toggle(door);
          this.lastDoorTap = null;
          this.requestRender();
        } else this.lastDoorTap = door ? { id: door, time: now } : null;
      }
      if (clicked && event.type === 'pointerup' && this.services.editor.get().viewMode === 'split' && this.services.editor.get().selectedIds.length > 0) {
        this.services.editor.set({ selectedIds: [] });
      }
    }
  }

  private settingsKey(): string {
    const { theme, renderMode, renderQuality, lampMode, viewMode, landscape, ultra } = this.services.editor.get();
    const { bearing, elevation } = this.sunPosition;
    return `${viewMode}|${landscape}|${ultra}|${theme}|${renderMode}|${renderQuality}|${bearing.toFixed(2)}|${elevation.toFixed(2)}|${lampMode}`;
  }

  /** The sun over the plan at the chosen date and time, for the place and the north of the plot. */
  private get sunPosition() {
    const { timeOfDay, sunDay } = this.services.editor.get();
    return sunInPlan(this.services.project.project.site, timeOfDay, sunDay);
  }

  private initialQuality(): QualityLevel {
    const setting = this.services.editor.get().renderQuality;
    if (setting !== 'auto') return setting;
    // Phones, tablets and laptops with built-in graphics start in the middle; slow frames step down from there
    if (isStandaloneHeadset(navigator.userAgent) || isWeakDevice()) return 'low';
    if (window.matchMedia('(pointer: coarse)').matches || isIntegratedGraphics(graphicsName(this.renderer))) return 'medium';
    return 'high';
  }

  private get presentation(): boolean {
    return this.mode === 'realistic' && this.services.editor.get().viewMode === '3d';
  }

  private get premium(): boolean {
    return this.presentation && this.services.editor.get().ultra && this.qualityLevel === 'high'
      && !this.lowMemoryDevice && !this.vr.isActive;
  }

  private get profile(): QualityProfile {
    if (!this.photo && this.premium) return ULTRA_PROFILE;
    return this.photo ? photoProfile(this.photoLowMemory) : QUALITY_PROFILES[this.qualityLevel];
  }

  /** Lamps give light in the realistic view when switched on, or automatically when it is dark. */
  private get lampsOn(): boolean {
    const { lampMode } = this.services.editor.get();
    return lampMode === 'on' || (lampMode === 'auto' && this.lighting.current.dark);
  }

  private get lampCandidates(): readonly FloorLamp[] {
    return this.lampsOn ? this.fixtures : [];
  }

  /** Lamps that shine now, as bright as their switches say (photo mode draws each of them). */
  private get litLamps(): FloorLamp[] {
    const { lampsOn, lampStates } = this;
    if (!lampsOn && !lampStates.anyExtra) return [];
    return this.fixtures.flatMap((entry) => {
      const level = entry.lamp.fire ? (lampsOn ? 1 : 0) : lampStates.level(entry.lamp.objectId);
      return level > 0 ? [{ ...entry, lamp: { ...entry.lamp, intensity: entry.lamp.intensity * level } }] : [];
    });
  }

  /** Applies look, quality, time of day, lamps and theme from the editor state. */
  private applyViewSettings(initial: boolean): void {
    this.shadowsDirty = true;
    const state = this.services.editor.get();
    if (state.renderQuality !== this.qualitySetting) {
      this.qualitySetting = state.renderQuality;
      this.qualityLevel = this.initialQuality();
      this.slowFrames = 0;
      this.pendingQuality = null;
    }
    if (state.viewMode !== 'split') {
      this.objectDrag = null;
      this.emptyPress = null;
      this.renderer.domElement.style.cursor = '';
    } else {
      if (this.walk.isActive) this.stopWalk();
      if (this.vr.isActive) this.stopVR();
    }
    const entering = !this.loading && (initial || this.mode !== state.renderMode || this.buildKey.split('|')[0] !== state.viewMode);
    this.mode = state.renderMode;
    // The quality slider can enable Ultra after the initial visit, even during a walk.
    const upgrade = !this.appliedUltra && this.premium;
    this.appliedUltra = this.premium;
    if (!this.premium) this.ultraWatch.end();
    if (!this.presentation) {
      this.cancelVisitWork();
      this.loading = null;
      this.onProgress(null);
      if (this.mode !== 'realistic') this.roomLight.detach();
    } else if ((entering && !this.walk.isActive && !this.vr.isActive) || (upgrade && !this.loading)) {
      this.loading = { percent: 5 };
      this.notifyProgress(5, upgrade && !entering ? 'Ultra-Details' : 'Haus und Grundstück');
    }
    this.lighting.configure(this.mode, this.sunPosition, state.theme);
    this.updateHorizon();
    const lampsOn = this.lampsOn;
    // Another general setting counts for all lamps, whatever was switched before
    this.lampStates.follow(lampsOn);
    this.roomLight.update(this.lighting.current.daylight, lampsOn || this.lampStates.anyExtra);
    // Lamp shades glow brightly when on, so the bloom catches them; ceilings get less self-light at night
    const glow = this.mode === 'realistic' ? { on: this.presentation ? 4.65 : 6, off: 0.08 } : { on: 1, off: 0.06 };
    this.furniture.setGlow(this.mode === 'realistic' ? (lampsOn ? glow.on : glow.off) : 0.55, glow);
    this.surfaces.setCeilingGlow(this.mode === 'realistic' ? (this.presentation ? 0.028 : 0.2) + (this.presentation ? 0.18 : 0.8) * this.lighting.current.daylight : 0.55);
    const rebuildAll = this.applyQuality();
    const { elevation } = this.sunPosition;
    const turn = lightTurn(this.sunHeight, elevation, lampsOn);
    this.sunHeight = elevation;
    // Materials and furniture detail depend on look and quality
    const sceneKey = `${this.mode}|${this.qualityLevel}`;
    const rebuild = initial || rebuildAll || sceneKey !== this.sceneKey;
    if (rebuild) {
      this.sceneKey = sceneKey;
      this.needsRebuild = true;
    }
    // New lamps, materials or a sun that rises or sets: three.js compiles its shaders again, which can take
    // a few seconds on phones. Say so first.
    const programKey = `${sceneKey}|${lampsOn}|${this.lighting.sun.visible}`;
    if (rebuild || programKey !== this.programKey) {
      this.programKey = programKey;
      if (this.content) switchLeds(this.content, lampsOn);
      if (this.vr.isActive) {
        this.vrProgramsDirty = true;
        this.updateVRShading();
      }
      // The sun's shadow takes a texture slot by day, which a lamp can have at night
      this.updateLamps();
      if (this.content && !this.needsRebuild) this.applySwitches();
      this.mobileFrames.reset();
      if (!rebuild && !this.needsRebuild && this.presentation && !this.vr.isActive && (!this.loading || this.loading.turn)) {
        this.startTurn(turn);
      } else this.markSlowUpdate();
    }
    this.requestRender();
  }

  /** The same house in another light: prepared in small steps behind the turning sky (see turnLight). */
  private startTurn(turn: LightTurn): void {
    this.cancelVisitWork();
    // Turned on or back before it was done: the new light starts over
    this.loading = { percent: 5, turn, steps: this.turnLight() };
    this.notifyProgress(5, 'Licht und Schatten');
  }

  /**
   * The next frame will take a while (scene rebuild, shader compilation): turn on the busy line and draw
   * that frame only after the line is on screen.
   */
  private markSlowUpdate(): void {
    if (this.busyEnd) return; // already waiting for one: no extra delay while e.g. a slider moves
    this.busyEnd = this.services.editor.busy.begin();
    this.paintWait = SLOW_UPDATE_PAINT_FRAMES;
    this.lastShadowUpdate = Number.NEGATIVE_INFINITY; // new shadows in that same frame, not a little later
    this.requestRender();
  }

  /** Busy line while textures are generated in the background, and the end of a finished slow update. */
  private updateBusy(): void {
    if (this.paintWait === 0 && this.busyEnd) {
      const end = this.busyEnd;
      this.busyEnd = null;
      // The sketch already covers the first frame. Don't flash a leftover line when it lifts.
      if (this.loading) end();
      else requestAnimationFrame(() => requestAnimationFrame(end));
    }
    if (!this.textures.busy) {
      this.textureBusySince = null;
      this.textureBusyEnd?.();
      this.textureBusyEnd = null;
      return;
    }
    // A single new texture is ready in a moment: no line for that, it would only flicker
    const now = performance.now();
    this.textureBusySince ??= now;
    if (!this.textureBusyEnd && now - this.textureBusySince >= TEXTURE_BUSY_DELAY_MS) {
      this.textureBusyEnd = this.services.editor.busy.begin();
    }
  }

  /** Puts the loaded aerial photo on the ground where the plot lies (or hides it). */
  private updateAerialGround(): void {
    const project = this.services.project.project;
    const aerial = this.services.editor.get().aerial;
    const geo = project.site.geo;
    const corners = aerial && geo && project.mode === 'online' ? boxCorners(geo, aerial.box) : null;
    this.cover.setAerial(corners);
    this.aerialGround.update(aerial, corners, Math.min(8, this.renderer.capabilities.getMaxAnisotropy()), undefined, this.groundGrid, this.groundHoles);
    this.shadowsDirty = true;
    this.requestRender();
  }

  /** Grass for the realistic view. */
  private groundMaterial(): THREE.MeshStandardMaterial {
    if (this.realisticGround) return this.realisticGround;
    // Little sky reflection: at flat angles grass would otherwise look misty
    const material = groundSurface(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, envMapIntensity: 0.3 }));
    // Same grass as the lawns (texture coordinates of the ground in meters, see the constructor)
    this.textures.useSurface(SPECIAL_MATERIALS.grass, 256, 512, material, (set, look) => applySurfaceTextures(material, set, look));
    this.realisticGround = material;
    return material;
  }

  /** Applies resolution, shadows, textures and effects of the current quality level and look. */
  private applyQuality(): boolean {
    this.shadowsDirty = true;
    // Materials and furniture detail depend on look, quality and photo: when one of them changes, build every
    // floor again. The time of day and the lamps only change the light.
    const { viewMode, ultra } = this.services.editor.get();
    const buildKey = `${viewMode}|${ultra}|${this.premium}|${this.mode}|${this.qualityLevel}|${this.photo}|${this.services.editor.get().theme}`;
    const rebuildAll = buildKey !== this.buildKey;
    if (rebuildAll) {
      this.mobileFrames.reset();
      this.buildKey = buildKey;
      this.cacheVersion += 1;
    }
    const profile = this.profile;
    const realistic = this.mode === 'realistic';
    if (!this.renderer.xr.isPresenting) this.renderer.setPixelRatio(this.targetPixelRatio());
    // Realistic: the soft AgX curve (warm lamp light at night) plus a daylight look in the last pass
    this.renderer.toneMapping = realistic ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = realistic ? this.lighting.exposure : 1;
    // PCF shadows in both views (softened by the radius in the realistic view). The blurred VSM type
    // cannot be used: three.js does not support it for lamps (point lights), so walls would not block them.
    const shadowType = THREE.PCFShadowMap;
    this.renderer.shadowMap.type = shadowType;
    const sun = this.lighting.sun;
    const mapSize = realistic ? profile.shadowMapSize : Math.min(profile.shadowMapSize, 2048);
    sun.shadow.radius = realistic ? profile.shadowRadius : 1;
    sun.shadow.bias = realistic ? -0.0002 : -0.0004;
    if (sun.shadow.mapSize.x !== mapSize || this.appliedShadowType !== shadowType) {
      sun.shadow.mapSize.set(mapSize, mapSize);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      if (this.appliedShadowType !== null && this.appliedShadowType !== shadowType) this.refreshMaterials();
      this.appliedShadowType = shadowType;
    }
    this.lighting.updateSunShadowBias();
    this.textures.anisotropy = Math.min(profile.anisotropy, this.renderer.capabilities.getMaxAnisotropy());
    // Hiding the photo repeats costs extra texture reads: only the lowest level gets just the soft patches
    this.textures.variation = variationFor(this.qualityLevel);
    // Phones and tablets keep the small photos: their browsers reload the page when graphics memory runs short.
    // Taking a photo keeps the size of the quality level, so the photo does not wait for other files.
    const finishSize = this.presentation ? (this.lowMemoryDevice || this.qualityLevel !== 'high' ? 512 : this.premium ? 2048 : 1024) : undefined;
    this.surfaces.configure(this.mode, profile.textureSize, this.lowMemoryDevice ? 512 : QUALITY_PROFILES[this.qualityLevel].photoSize, finishSize);
    this.ground.material = this.presentation
      ? groundSurface(this.surfaces.get('grass', 'grass', 'ground'))
      : realistic ? this.groundMaterial() : this.materials.ground;
    for (const tile of this.ground.children) (tile as THREE.Mesh).material = this.ground.material;
    this.furniture.configure({
      mode: this.mode,
      textureSize: profile.textureSize,
      finishSize,
      detailed: realistic && profile.detailedFurniture,
      reflections: realistic,
    });
    if (realistic) {
      if (this.mobileVisit !== (this.post instanceof MobilePost)) {
        this.post?.dispose();
        this.post = this.mobileVisit ? new MobilePost(this.renderer, this.scene, this.camera, this.roomLight.finer) : null;
      }
      this.post ??= new PostProcessing(this.renderer, this.scene, this.camera);
      this.post.setGrading(Math.max(this.presentation ? 0.55 : 0, this.lighting.current.daylight));
      this.post.configure({
        ambientOcclusion: profile.ambientOcclusion,
        ambientOcclusionScale: profile.ambientOcclusionScale,
        ambientOcclusionSamples: profile.ambientOcclusionSamples,
        // The glow only catches lit lamp shades: without lamps it would cost time for nothing
        bloom: (this.mobileVisit || profile.bloom) && this.lampsOn,
        antialiasSamples: this.mobileVisit && isWeakDevice() ? 0 : profile.antialiasSamples,
      }, this.qualityLevel);
    } else if (this.post instanceof MobilePost) {
      this.post.dispose();
      this.post = null;
    }
    this.resolution.reset();
    if (this.width > 0) this.resizeTargets();
    return rebuildAll;
  }

  private targetPixelRatio(): number {
    if (this.mobileVisit) return mobileRatio(this.qualityLevel, 'still', window.devicePixelRatio || 1, this.width, this.height);
    const profile = this.profile;
    return Math.min(window.devicePixelRatio || 1, this.walk?.isActive ? profile.walkPixelRatio : profile.pixelRatio);
  }

  /** Walking starts or ends: switch between the walk and the still resolution. */
  private applyPixelRatio(): void {
    if (this.renderer.xr.isPresenting) return;
    const ratio = this.targetPixelRatio();
    if (this.renderer.getPixelRatio() === ratio) return;
    this.renderer.setPixelRatio(ratio);
    if (this.width > 0) this.resizeTargets();
  }

  /** Shader programs depend on the shadow type: rebuild them after switching. */
  private refreshMaterials(): void {
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const list = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of list) material.needsUpdate = true;
    });
  }

  private resizeTargets(): void {
    // The headset decides the size while VR runs
    if (this.renderer.xr.isPresenting) return;
    this.renderer.setSize(this.width, this.height);
    this.post?.setSize(this.width, this.height, this.renderer.getPixelRatio());
  }

  /** Counts slow frames while the camera moves and lowers the quality if it stays slow ("auto" only). */
  private trackFrameTime(): void {
    const now = performance.now();
    const interval = now - this.lastFrameTime;
    this.lastFrameTime = now;
    if (interval > 200) return; // first frame after a pause, not representative
    // In VR every missed frame of the headset counts (it shows stutter there)
    const slow = this.renderer.xr.isPresenting ? VR_SLOW_FRAME_MS : SLOW_FRAME_MS;
    this.slowFrames = interval > slow ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 1);
    if (this.slowFrames < SLOW_FRAMES_BEFORE_DOWNGRADE || this.services.editor.get().renderQuality !== 'auto') return;
    const next = QUALITY_ORDER[QUALITY_ORDER.indexOf(this.qualityLevel) + 1];
    this.slowFrames = 0;
    if (this.mobileVisit) {
      // A new house takes a phone seconds, in the middle of a step. Save pixels and reflections at once
      // and build the simpler house later (see applyPendingQuality).
      this.mobileFrames.strain();
      this.pendingQuality = next ?? null;
      return;
    }
    if (next) this.lowerQuality(next);
  }

  private lowerQuality(level: QualityLevel): void {
    this.qualityLevel = level;
    this.applyQuality();
    this.needsRebuild = true;
  }

  /** Phones: builds the simpler house that a slow visit asked for, but never while someone walks or swipes. */
  private applyPendingQuality(): void {
    const level = this.pendingQuality;
    if (!level || this.walk.isActive || this.loading || this.mobileFrames.phase !== 'still') return;
    this.pendingQuality = null;
    this.lowerQuality(level);
    this.markSlowUpdate();
  }

  /** Places the orbit camera (meters, world coordinates); used by automated screenshot tests. */
  lookFrom(eye: [number, number, number], target: [number, number, number]): void {
    this.camera.position.set(...eye);
    this.controls.target.set(...target);
    this.controls.update();
    this.requestRender();
  }

  /** Quality in use right now (shown next to "Auto" in the settings). */
  get activeQuality(): QualityLevel {
    return this.qualityLevel;
  }

  private updateHorizon(): void {
    const { landscape } = this.services.editor.get();
    this.horizon.update(this.scene, this.planBounds(true), this.presentation && landscape, this.lighting.current.daylight, this.lighting.hazeColor, this.groundGrid);
  }

  /** Area of the house in the plan: walls of all floors (the garden is only included for the sun's shadows). */
  private planBounds(withSite = false): Bounds {
    const project = this.services.project.project;
    const points = project.floors.flatMap((floor) => floor.walls.flatMap((wall) => [wall.start, wall.end]));
    // Streets and neighbouring houses reach far: the sun's shadows stay sharp on the own house and garden
    if (withSite) points.push(...project.site.areas.filter((area) => !SURROUNDING_KINDS.includes(area.kind)).flatMap((area) => area.polygon));
    return boundsOf(points) ?? { minX: -500, minY: -500, maxX: 500, maxY: 500 };
  }

  /** Height of the house (m): top of the highest floor plus its roof. */
  private houseHeight(): number {
    const floors = floorsBottomUp(this.services.project.project);
    const top = floors[floors.length - 1];
    if (!top) return 2.5;
    const bounds = top.roof ? roofBounds(top, top.roof) : null;
    const rise = top.roof && bounds ? roofRise(top.roof, bounds) : 0;
    const walls = top.walls.reduce((max, wall) => Math.max(max, wall.height), 0);
    const eave = top.roof ? eaveHeight(top, top.roof) : walls;
    return Math.max((top.elevation + Math.max(walls, eave + rise)) * CM, 2.5);
  }

  private invalidate(): void {
    this.needsRebuild = true;
    this.requestRender();
  }

  private onResize(): void {
    this.width = this.container.clientWidth;
    this.height = this.container.clientHeight;
    if (this.width === 0 || this.height === 0) return;
    if (this.mobileVisit && !this.renderer.xr.isPresenting) {
      this.renderer.setPixelRatio(this.targetPixelRatio());
      this.mobileFrames.reset();
    }
    this.resizeTargets();
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.walk.fitFov();
    // e.g. switching from "Beides" to "3D": keep the whole house in view unless the user moved the camera
    if (!this.cameraTouched && this.fittedProjectId !== null && !this.walk.isActive) this.resetCamera();
    // A prepared visit comes into view with another size: draw at once, or it would flash empty for a moment
    if (this.quiet && this.shown && !this.loading && !this.needsRebuild && !this.renderer.xr.isPresenting) {
      this.viewDirty = true;
      this.renderFrame();
    } else this.requestRender();
  }

  private requestRender(dirty = true): void {
    if (dirty) this.viewDirty = true;
    if (!this.shown) {
      this.prepareSoon();
      return;
    }
    // In VR the headset asks for every frame itself
    if (this.frameHandle !== null || this.renderer.xr.isPresenting) return;
    this.frameHandle = requestAnimationFrame(() => {
      this.frameHandle = null;
      this.renderFrame();
    });
  }

  private rebuild(): void {
    // Editing, photographs and XR require the complete scene in the same call.
    for (const _ of this.buildScene(false)) { /* no frame breaks outside a visit */ }
  }

  /** Only the visit yields between storeys and while the light worker runs. */
  private *buildScene(progressive: boolean): Generator<number> {
    this.shadowsDirty = true;
    this.lampShadowsDirty = true;
    this.needsRebuild = false;
    this.modelStale = false;
    this.lampGlow.release();
    if (this.content) this.scene.remove(this.content);
    // The project as shown: with everything under the roof, and garden furniture on the slope
    const model = this.services.project.project;
    const project = shownHouse(model);
    const ground = sceneGround(model);
    const modelActive = activeFloor(this.services);
    const active = project.floors.find((floor) => floor.id === modelActive.id) ?? modelActive;
    const { selectedIds: editingSelection, wholeHouse, viewMode } = this.services.editor.get();
    const selectedIds = viewMode === '3d' ? [] : editingSelection;
    const selected = new Set(selectedIds);
    const selectionKey = selectedIds.join(',');
    // Normally the house is cut above the active floor so you can look into it;
    // "Ganzes Haus" and the walk show every floor and the roof.
    const showAll = wholeHouse || this.walk.isActive || this.vr.isActive;
    const floors = floorsBottomUp(project).filter((floor) => showAll || floor.elevation <= active.elevation);
    // Start with the light worker while the outline is being drawn. Texture
    // downloads and the model batches can then run during the finer strokes.
    // In the cut view the floors below the active one are covered by it: their lamps would light nothing
    // you can see, but every lamp costs time for every pixel
    this.lampFloors = floors;
    this.roomLight.prepareLines(this.mode === 'realistic' ? floors : [], this.presentation);
    const fixtures = this.mode === 'realistic' ? floorLamps(showAll ? floors : [active], !this.presentation) : [];
    this.fixtures = fixtures;
    const shadows = this.presentation ? fixedShadows(fixtures, this.lampBudget()) : undefined;
    if (shadows) {
      // Keep the same bake across the lamp switch. An actual shadow map owns
      // its direct light, while every fixture still contributes diffuse bounce.
      const size = this.lowMemoryDevice || this.qualityLevel === 'low' ? 96 : this.premium ? 192 : 128;
      const shadowIds = shadows.map(({ lamp }) => lamp.objectId);
      if (progressive) {
        for (const part of prepareVisitLight(project.floors, size, shadowIds)) {
          yield 9 + Math.round(20 * part);
        }
      }
      this.roomLight.prepare(project.floors, size, shadowIds,
        !this.lowMemoryDevice && !this.vr.isActive && (this.qualityLevel === 'high' || this.photo));
    }
    if (progressive) yield 30;

    const content = new THREE.Group();
    content.name = 'house';
    this.activeContent = null;
    const used = new Set<string>();
    const ordered = [active, ...floors.filter((floor) => floor.id !== active.id)];
    let builtFloors = 0;
    for (const floor of ordered) {
      if (!floors.includes(floor)) continue;
      const isActive = floor.id === active.id;
      const below = floorBelow(project, floor);
      const above = floorAbove(project, floor);
      const hasFloorAbove = above !== undefined;
      const aboveShown = above !== undefined && floors.includes(above);
      // Top floor: its roof in the whole-house view. Lower floors: flat roofs over the parts the floor above
      // does not cover, whenever that floor is shown too
      const withRoof = hasFloorAbove ? aboveShown && !isBuried(project, floor) : showAll && floor.roof !== undefined;
      // Everything the floor's group depends on: the floor itself, the stairs below (holes, railings),
      // whether a floor lies above (wall height), the roof and the selection. Lamp lights are built apart
      // (updateLamps), so walking from room to room does not build the floors again
      const key = [
        this.cacheVersion,
        refId(floor),
        holeKey(below, 'stairs'),
        holeKey(above, 'voids'),
        hasFloorAbove,
        aboveShown,
        withRoof,
        isActive ? selectionKey : '',
        // Roofs over the parts the floor above leaves free follow that floor's walls
        withRoof && above ? refId(above.walls) : '',
        // Downpipes run past the floors below
        withRoof && (floor.roof?.gutter || floor.annexRoofs?.some((roof) => roof.gutter)) ? project.floors.filter((other) => other.elevation < floor.elevation).map((other) => refId(other.walls)).join() + floor.elevation : '',
        // Racks on a flat roof face south: they turn with the north of the plot
        withRoof && (floor.roof?.solar?.mount || floor.annexRoofs?.some((roof) => roof.solar?.mount)) ? (northRotation(project.site) ?? 0) : '',
      ].join('|');
      const name = `floor:${floor.id}`;
      const selection = isActive ? selected : NO_SELECTION;
      let preparedFurniture: THREE.Group | undefined;
      if (progressive && floor.objects.length && this.groupCache.get(name)?.key !== key) {
        const furniture = this.furniture.buildInSlices(mountedLights(floor).objects, selection, floor);
        let step = furniture.next();
        while (!step.done) {
          yield 30 + Math.floor(30 * (builtFloors + step.value * 0.8) / floors.length);
          step = furniture.next();
        }
        preparedFurniture = step.value;
      }
      const group = this.cachedGroup(name, key, used, () => {
        const built = buildFloor(
          floor,
          selection,
          {
            materials: this.materials,
            surfaces: this.surfaces,
            furniture: this.furniture,
            preparedFurniture,
            mode: this.mode,
            maxLamps: 0,
            lampShadowSize: this.profile.lampShadowSize,
            lampsOn: this.lampsOn,
          },
          {
            floorAbove: hasFloorAbove,
            floorHoles: floorHoles(below, floor),
            ceilingHoles: ceilingHoles(floor, above),
            railings: floorRailings(below, floor),
            aboveShown,
            roofShown: withRoof && !hasFloorAbove,
          },
        );
        if (this.presentation) {
          if (!this.lowMemoryDevice && this.qualityLevel === 'high') built.add(windowReflections(floor));
          const trim = trimGeometry(floor);
          if (trim) {
            const mesh = new THREE.Mesh(trim, this.materials.frame);
            mesh.name = 'skirting-and-sills';
            mesh.receiveShadow = true;
            built.add(mesh);
          }
        }
        if (withRoof) {
          const roof = buildFloorRoof(
            floor,
            above,
            this.surfaces,
            this.materials.fascia,
            { glass: this.materials.solarGlass, frame: this.materials.solarFrame },
            northRotation(project.site) ?? 0,
            this.surfaces.visiting ? this.materials.visitGlass : this.mode === 'realistic' ? this.materials.glassRealistic : this.materials.glass,
          );
          if (roof) built.add(roof);
          const gutters = buildGutters(floor, above, project.floors.filter((other) => other.elevation < floor.elevation), this.materials);
          if (gutters) built.add(gutters);
        }
        return built;
      });
      if (isActive) this.activeContent = group;
      content.add(group);
      builtFloors++;
      if (progressive) yield 30 + Math.round(30 * builtFloors / floors.length);
    }
    // Above a cellar the ground is open; looked at alone all of it is
    const holes = openGround(project, floors.every(isCellar));
    const groundKey = this.updateGround(model, ground, holes);
    const siteKey = `${this.cacheVersion}|${refId(project.site)}|${selectionKey}|${groundKey}`;
    const siteGroup = this.cachedGroup('site', siteKey, used, () =>
      openedSite(holes, buildSite(
        project.site,
        this.surfaces,
        this.materials,
        selected,
        this.materials.siteSelected,
        {
          boundary: this.materials.plotBoundary,
          stone: this.materials.boundaryStone,
          neighbour: this.materials.neighbourBoundary,
        },
        ground && this.groundGrid && onDrawnGround(ground, this.groundGrid),
      )),
    );
    const wells = lightWells(project);
    if (wells.length > 0) content.add(this.cachedGroup('light-wells', `${this.cacheVersion}|${JSON.stringify(wells)}`, used, () => buildLightWells(wells, this.surfaces.get('concrete', 'concrete', 'wall'), this.materials.railing)));
    content.add(siteGroup);
    if (this.presentation) {
      const compact = this.lowMemoryDevice || this.vr.isActive;
      const level = this.premium ? 'ultra' : this.qualityLevel;
      this.cover.configure(model, siteGroup, ground ? this.ground.geometry : undefined, level, compact);
    } else this.cover.dispose();
    if (ground) content.add(this.cachedGroup('plinth', `${this.cacheVersion}|${groundKey}`, used, () => this.buildPlinths(ground)));
    // Floors that are no longer shown (or were deleted) are freed
    for (const [name, entry] of this.groupCache) {
      if (used.has(name)) continue;
      disposeGroup(entry.group);
      this.groupCache.delete(name);
    }
    this.furniture.trimDesigns(content);
    this.textures.trimFinishes();
    this.content = content;
    this.furnitureMeshes = null;
    this.scene.add(this.content);
    this.mirrors.collect(content);
    this.windows.collect(content, this.doorStates);
    if (this.mobileVisit || this.desktopVisit) this.visibility.collect(content, floors, this.ground);
    else this.visibility.clear();
    if (this.desktopVisit) this.solids.collect(content);
    else this.solids.clear();
    this.doorPivots = [];
    this.garageDoors = [];
    this.foldRigs = [];
    content.traverse((object) => {
      const rig = object.userData[FOLD_RIG] as FoldRigData | undefined;
      if (rig) {
        // Tables start as stored in the plan and fold when that changes (the button in the panel)
        this.foldStates.sync(rig.id, rig.folded, rig.seconds);
        this.foldRigs.push({ object, data: rig });
      }
      const data = object.userData[DOOR_PIVOT] as DoorPivotData | undefined;
      if (data) {
        this.doorStates.ensureHinged(data.id, !data.startsClosed);
        this.doorPivots.push({ object, data });
      }
      const garage = object.userData[GARAGE_DOOR] as GarageDoorData | undefined;
      if (garage) {
        // Garage doors start closed (a garage seen from outside) and move slowly, like a motor-driven door;
        // sliding doors start open as drawn, lift-and-slide doors closed
        ensureDoorStart(this.doorStates, garage.layout);
        this.garageDoors.push({ object, data: garage });
      }
    });
    this.curtains = [];
    for (const floor of project.floors) for (const opening of floor.openings) {
      const shade = shadeOf(opening);
      if (shade) this.shadeStates.sync(opening.id, shade.closed);
    }
    content.updateMatrixWorld(true);
    for (const group of content.children) for (const curtain of floorCurtains.get(group) ?? []) {
      this.curtains.push({ curtain, group });
      curtain.apply(this.shadeStates.closed(curtain.id));
    }
    this.applyDoorAngles();
    this.applyFoldShares();
    this.scenery.collect(content);
    this.liveShadows.collect(this.desktopVisit || this.mobileVisit ? this.movers() : [], this.sight);
    this.lampGlow.collect(content, project.floors);
    this.roomLight.attach(content);
    this.updateLamps(this.lampsOn ? shadows : undefined);
    this.applySwitches();
    // A photo waits for the light of every room
    if (this.photo) this.roomLight.finish();
    this.lighting.fitTo(this.planBounds(true));
    this.updateHorizon();
    if (this.walk.isActive) this.walk.updateWorld(project);
    if (this.vr.isActive) this.vr.updateWorld(project);
    this.updateVRShading();

    // Frame the house when a project is opened (or the first walls appear)
    if (this.fittedProjectId !== project.id && active.walls.length > 0 && !this.walk.isActive && !this.vr.isActive) {
      this.fittedProjectId = project.id;
      this.resetCamera();
    }
  }

  /**
   * The ground: flat, or following the terrain (format 12). Rebuilt only when the terrain or the footprint of the
   * floors on the ground changes. Returns the key it was built for.
   */
  private updateGround(project: Project, ground: SceneGround | null, holes: readonly (readonly Vec2[])[]): string {
    const onGround = floorsBottomUp(project).filter((floor) => floor.elevation <= 0);
    const key = ground
      ? [JSON.stringify(holes), refId(project.site.terrain), refId(project.site.parcels), pondKey(project), ...onGround.map((floor) => `${floor.elevation}:${refId(floor.walls)}:${refId(floor.rooms)}`)].join('|')
      : holes.length > 0 ? JSON.stringify(holes) : '';
    if (key === this.groundKey) return key;
    this.groundKey = key;
    if (this.ground.geometry !== this.flatGround) this.ground.geometry.dispose();
    this.clearGroundTiles();
    this.groundGrid = null;
    if (!ground) {
      this.ground.geometry = holes.length > 0 ? cutHoles(flatGroundGeometry(), holes) : this.flatGround;
      this.ground.rotation.x = holes.length > 0 ? 0 : -Math.PI / 2;
      this.ground.position.y = GROUND_OFFSET * CM;
    } else {
      const points = [
        // The terrain points or the imported terrain model (format 13)
        { x: ground.surface.bounds.minX, y: ground.surface.bounds.minY },
        { x: ground.surface.bounds.maxX, y: ground.surface.bounds.maxY },
        ...project.floors.flatMap((floor) => floor.walls.flatMap((wall) => [wall.start, wall.end])),
        ...(project.site.parcels ?? []).filter((parcel) => parcel.main).flatMap((parcel) => parcel.polygon),
      ];
      const bounds = boundsOf(points) ?? { minX: -500, minY: -500, maxX: 500, maxY: 500 };
      const margin = 1000;
      this.groundGrid = groundLattice(ground, {
        minX: bounds.minX - margin,
        minY: bounds.minY - margin,
        maxX: bounds.maxX + margin,
        maxY: bounds.maxY + margin,
      });
      this.ground.geometry = cutHoles(groundGeometry(this.groundGrid), holes);
      this.ground.rotation.x = 0;
      this.ground.position.y = 0;
      if (this.lowMemoryDevice) {
        for (const geometry of groundTiles(this.ground.geometry)) {
          const tile = new THREE.Mesh(geometry, this.ground.material);
          tile.name = 'ground-tile';
          tile.receiveShadow = true;
          this.ground.add(tile);
        }
        // The parts are drawn instead
        this.ground.geometry.setDrawRange(0, 0);
      }
    }
    this.groundHoles = holes;
    this.updateAerialGround();
    return key;
  }

  private clearGroundTiles(): void {
    for (const tile of this.ground.children) (tile as THREE.Mesh).geometry.dispose();
    this.ground.clear();
  }

  /** Plinths under the walls of the floors on the ground, where the ground falls away (format 12). */
  private buildPlinths(ground: SceneGround): THREE.Group {
    const group = new THREE.Group();
    group.name = 'plinths';
    const material = this.surfaces.get('concrete', 'concrete', 'wall');
    const cellars = ground.footprints.filter(({ floor }) => isCellar(floor)).flatMap(({ floor }) => coveredPieces(floor));
    for (const footprint of ground.footprints) {
      const geometry = plinthGeometry(footprint, ground, isCellar(footprint.floor) ? [] : cellars);
      if (!geometry) continue;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `plinth:${footprint.floor.id}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }

  /** Where the viewer is (walk, VR) or looks at (orbit camera), in world meters. */
  private lampFocusPoint(): THREE.Vector3 {
    // The player's place, not the headset camera: that one only moves there with the first frame
    if (this.vr.isActive) return this.vr.viewerPosition();
    if (this.walk.isActive) return this.camera.position.clone();
    return this.controls.target.clone();
  }

  /** Chooses the lamps nearest to the viewer again once they moved far enough (only if not all are lit). */
  private followLamps(): void {
    if (this.presentation) return;
    const budget = this.lampBudget();
    const spots = this.lampCandidates.filter((entry) => isSpotLamp(entry.lamp)).length;
    if (this.lampCandidates.length <= budget.lamps && spots <= budget.spots) return;
    const focus = this.lampFocusPoint();
    if (this.lampFocus && this.lampFocus.distanceTo(focus) < LAMP_CHOICE_STEP) return;
    this.updateLamps();
  }

  /**
   * How many lamps may give light: the quality level's number, at most LOW_MEMORY_MAX_LAMPS on phones and
   * tablets, and never more than the graphics chip has texture slots for.
   */
  private lampBudget(): LampBudget {
    const { maxTextures, maxVaryings } = this.renderer.capabilities;
    let wanted = this.lowMemoryDevice ? Math.min(this.profile.maxLamps, LOW_MEMORY_MAX_LAMPS) : this.profile.maxLamps;
    if (this.vr.isActive && this.vrMaxLamps !== null) wanted = Math.min(wanted, this.vrMaxLamps);
    return lampBudget(wanted, {
      maxTextures: maxTextures - (this.presentation ? 2 : 0) - (this.roomLight.hasLines ? 1 : 0),
      maxVaryings,
      sunShadow: this.presentation || (this.lighting.sun.visible && this.lighting.sun.castShadow),
    });
  }

  /** Real lights supplement the cached illumination in presentation mode. */
  private updateLamps(fixed?: FloorLamp[]): void {
    const budget = this.lampBudget();
    const focus = this.lampFocus = this.lampFocusPoint();
    const chosen = this.presentation
      ? fixed ?? fixedShadows(this.lampCandidates, budget)
      : chooseLampSlots(this.lampCandidates, focus, floorAtHeight(this.lampFloors, focus.y)?.id, lampSlots(this.lampCandidates, budget));
    const slots = lampSlots(chosen, budget);
    const shadowSize = this.profile.lampShadowSize;
    const variant = this.presentation ? '|visit' : '';
    const key = lampChoiceKey(chosen, shadowSize) + variant;
    if (key === this.lampKey) return;
    this.lampKey = key;
    // Same number of point and spot lights as before: the shader programs stay as they are
    const slotsKey = lampSlotsKey(slots, shadowSize);
    const programsChange = slotsKey !== this.lampSlotsKey;
    this.lampSlotsKey = slotsKey;
    if (chosen.length === 0) {
      this.removeLamps();
      if (this.vr.isActive) this.vrProgramsDirty = true;
      this.requestRender();
      return;
    }
    const keys = chosen.map((entry) => lampKey(entry, shadowSize) + variant);
    const wanted = new Set(keys);
    const group = this.lampGroup ?? new THREE.Group();
    group.name = 'lamp-lights';
    for (const [holderKey, { holder }] of this.lampHolders) {
      if (wanted.has(holderKey)) continue;
      group.remove(holder);
      disposeLampHolder(holder);
      this.lampHolders.delete(holderKey);
    }
    const usedLayers = new Set([...this.lampHolders.values()].map(({ layer }) => layer));
    // While walking in VR (not while the house is being prepared, then all shadows are drawn at once)
    const staggered = this.renderer.xr.isPresenting && !this.vrPrep && !programsChange;
    chosen.forEach(({ elevation, lamp, outside }, index) => {
      const holderKey = keys[index]!;
      if (this.lampHolders.has(holderKey)) return;
      let layer = 0;
      while (usedLayers.has(layer)) layer += 1;
      usedLayers.add(layer);
      const holder = new THREE.Group();
      holder.position.y = elevation;
      const lights = lampLights(lamp, shadowSize, layer);
      if (this.presentation) {
        for (const light of lights) {
          if (!(light instanceof THREE.SpotLight || light instanceof THREE.PointLight)) continue;
          if (!lamp.fire) light.color.set('#ffdab2');
          // Project a broader emitter under a shade. On high settings the
          // blocker search below narrows the filter again at contact.
          const wide = lamp.beam !== undefined && lamp.beam >= 48 && light instanceof THREE.SpotLight;
          light.shadow.radius = wide
            ? THREE.MathUtils.clamp(light.shadow.mapSize.x / 99, 3, 20)
            : THREE.MathUtils.clamp(light.shadow.mapSize.x / 225, 2.25, 7);
          if (light instanceof THREE.SpotLight) {
            light.intensity *= outside ? 0.75 : 0.45;
            light.penumbra = 0.57;
          } else light.intensity *= outside ? 0.72 : lamp.beam !== undefined ? 0.62 : 0.47;
        }
      }
      holder.add(...lights);
      group.add(holder);
      this.lampHolders.set(holderKey, { holder, layer, objectId: lamp.objectId });
      if (staggered) {
        // VR: each lamp draws the house six times for its shadow; one lamp per frame keeps the headset smooth
        holder.traverse((object) => {
          if (object instanceof THREE.PointLight || object instanceof THREE.SpotLight) object.shadow.needsUpdate = false;
        });
        this.pendingLampShadows.push(holderKey);
      }
    });
    if (!this.lampGroup) {
      this.lampGroup = group;
      this.scene.add(group);
    }
    // New lights draw their shadow maps once (they start with needsUpdate); the others keep theirs
    if (!staggered) this.shadowsDirty = true;
    this.dimLamps();
    // Other kinds of lights mean other shader programs: in VR they compile behind the loading screen first
    if (this.vr.isActive && programsChange) this.vrProgramsDirty = true;
    this.requestRender();
  }

  /** The light of a fire is never quite still. Its shadows are not drawn again for that. */
  private flicker(now: number): void {
    const t = now / 1000;
    for (const { holder } of this.lampHolders.values()) {
      for (const light of holder.children) {
        if (!(light instanceof THREE.PointLight) || !light.userData.fire) continue;
        light.userData.steady ??= light.intensity;
        light.intensity = light.userData.steady * (0.95 + 0.04 * Math.sin(t * 7.3) + 0.035 * Math.sin(t * 12.7 + 1.9) + 0.03 * Math.sin(t * 3.1));
      }
    }
  }

  /** VR: the next lamp that just got a light draws its shadow (one per frame, see updateLamps). */
  private drawNextLampShadow(): void {
    while (this.pendingLampShadows.length > 0) {
      const entry = this.lampHolders.get(this.pendingLampShadows.shift()!);
      if (!entry) continue; // chosen again away before its turn
      entry.holder.traverse((object) => {
        if ((object instanceof THREE.PointLight || object instanceof THREE.SpotLight) && object.castShadow) object.shadow.needsUpdate = true;
      });
      this.renderer.shadowMap.needsUpdate = true;
      return;
    }
  }

  private removeLamps(): void {
    for (const { holder } of this.lampHolders.values()) disposeLampHolder(holder);
    this.lampHolders.clear();
    this.lampKey = '';
    this.lampSlotsKey = '';
    this.pendingLampShadows = [];
    this.staleLamps = [];
    if (!this.lampGroup) return;
    this.scene.remove(this.lampGroup);
    this.lampGroup = null;
  }

  /** Returns the cached group if it was built from the same inputs, otherwise builds it again. */
  private cachedGroup(name: string, key: string, used: Set<string>, build: () => THREE.Group): THREE.Group {
    used.add(name);
    const cached = this.groupCache.get(name);
    if (cached?.key === key) return cached.group;
    if (cached) disposeGroup(cached.group);
    const group = build();
    this.groupCache.set(name, { key, group });
    return group;
  }

  private clearGroupCache(): void {
    for (const entry of this.groupCache.values()) disposeGroup(entry.group);
    this.groupCache.clear();
  }

  /** Ultra was too much for this PC: goes on with "Hoch" until it is chosen again. */
  private giveUpUltra(reason: string): void {
    this.ultraWatch.end();
    this.services.editor.set({ ultra: false });
    this.services.editor.notify(`${reason} Deshalb läuft die Besichtigung jetzt mit „Hoch“.`);
  }

  /** PCs: waits until the graphics card has finished its portion (see gentleLoad.ts). */
  private *portionDone(percent: number): Generator<number> {
    const gl = this.renderer.getContext();
    if (this.desktopVisit && 'fenceSync' in gl) yield* untilDone(gl as WebGL2RenderingContext, percent);
  }

  private cancelVisitWork(): void {
    const visit = this.loading;
    if (!visit) return;
    visit.steps?.return(undefined); // closes the light worker via its finally block
    visit.steps = undefined;
    if (visit.frame && !this.contextLost) visit.frame.gl.deleteSync(visit.frame.sync);
    visit.frame = undefined;
  }

  private finishVisit(): void {
    this.cancelVisitWork();
    this.cover.showAll(false);
    this.preparedOnce = true;
    // Report first: the last report names what was loading, too, so the same loading screen lifts again.
    // Finished out of sight: no loading screen to lift later
    if (this.shown) this.notifyProgress(100, '3D-Ansicht');
    else this.onProgress(null);
    this.loading = null;
    if (!this.shown) this.ultraWatch.end();
  }

  /** Prepare the first realistic view and upgrades to Ultra. Keep the planner and VR synchronous. */
  private *prepareVisit(): Generator<number> {
    this.needsRebuild = false; // or the next picture would start all over while this one waits
    if (this.premium) {
      let ready = false, waiting = true;
      void this.ultraWatch.begin().then((fine) => {
        ready = fine;
        // Switches to "Hoch", which starts this preparation over
        if (!fine && waiting) this.giveUpUltra('Mit „Ultra“ ist der PC oder der Browser beim letzten Mal hängen geblieben.');
      });
      try {
        while (!ready) yield 5;
      } finally {
        waiting = false;
      }
    }
    yield* this.buildScene(true);
    this.cover.showAll(true);
    yield 63;
    // Out of sight there is time to hand over every texture bit by bit, so the first picture does not block
    const upload = this.desktopVisit || !this.shown;
    let total = this.textures.pending;
    while (this.textures.pending) {
      total = Math.max(total, this.textures.pending);
      this.updateBusy();
      yield Math.floor(65 + (upload ? 12 : 21) * (1 - this.textures.pending / total));
    }
    if (upload) {
      this.cover.update(this.camera.position);
      const maps = visitTextures(this.scene);
      let done = 0, bytes = 0, start = performance.now();
      for (const map of maps) {
        this.renderer.initTexture(map);
        done++;
        bytes += textureBytes(map.image);
        const percent = 78 + Math.floor(8 * done / maps.size);
        if (bytes >= UPLOAD_PORTION) {
          yield* this.portionDone(percent);
          bytes = 0;
          start = performance.now();
        } else if (performance.now() - start > 6) {
          yield percent;
          start = performance.now();
        }
      }
    }
    yield 87;
    this.lighting.updateEnvironment();
    if (upload || this.compilesInParallel) yield* this.compilePrograms(88, 92);
    if (this.desktopVisit) yield* this.drawLampShadows(92, 95);
    yield 95;
  }

  private get compilesInParallel(): boolean {
    return this.renderer.extensions.has('KHR_parallel_shader_compile');
  }

  /**
   * Hands the shaders of the house to the driver in parallel where supported. Both
   * post-processing paths use a linear offscreen target, not the sRGB canvas.
   */
  private *compilePrograms(from: number, to: number): Generator<number> {
    if (this.lightDirty && this.content) this.roomLight.attach(this.content);
    const linear = new THREE.WebGLRenderTarget(1, 1);
    const programs = new Set<THREE.Material>();
    const programOf = (material: THREE.Material) =>
      (this.renderer.properties.get(material) as { currentProgram?: { isReady(): boolean; getUniforms(): unknown } }).currentProgram;
    // PCs: only a few at the same time, so the driver and the processor are never flooded (see gentleLoad.ts)
    const limit = this.desktopVisit ? programLimit(navigator.hardwareConcurrency) : Infinity;
    const translating = new Set<THREE.Material>();
    try {
      // Writing the source of a hundred shaders takes a while, too: a few objects at a time
      let start = performance.now();
      const batches = programBatches(this.scene, limit === Infinity ? 10 : 2);
      for (const [i, batch] of batches.entries()) {
        const previous = this.renderer.getRenderTarget();
        this.renderer.setRenderTarget(linear);
        try {
          for (const material of this.renderer.compile(batch, this.camera, this.scene)) {
            programs.add(material);
            translating.add(material);
          }
        } finally {
          this.renderer.setRenderTarget(previous);
        }
        const percent = from + Math.floor((to - from) * 0.6 * i / batches.length);
        const since = performance.now();
        while (pendingPrograms(translating, programOf) >= limit && performance.now() - since < 10_000) yield percent;
        if (performance.now() - start < 6) continue;
        yield percent;
        start = performance.now();
      }
    } finally {
      linear.dispose();
    }
    const since = performance.now();
    const count = programs.size;
    const waiting = new Set(programs);
    while (performance.now() - since < 10_000) {
      const left = pendingPrograms(waiting, programOf);
      if (!left) break;
      yield from + Math.floor((to - from) * 0.6 * (count - left) / count);
    }
    // The first use of a program waits for it, above all without the parallel extension. One after the other
    // the page stays alive; all of them in the first picture would hold it for seconds
    let done = 0, start = performance.now();
    for (const material of programs) {
      programOf(material)?.getUniforms();
      done++;
      if (performance.now() - start < 6) continue;
      yield from + Math.floor((to - from) * (0.6 + 0.4 * done / count));
      start = performance.now();
    }
  }

  /** Day and night, lamps on and off: shaders first, then the shadows of one lamp per picture. */
  private *turnLight(): Generator<number> {
    yield 6;
    yield* this.compilePrograms(10, 65);
    yield* this.drawLampShadows(65, 93);
    this.shadowsDirty = true;
    this.lastShadowUpdate = Number.NEGATIVE_INFINITY;
    yield 95;
  }

  /** Each lamp draws the whole house up to six times: one lamp per picture. */
  private *drawLampShadows(from: number, to: number): Generator<number> {
    const lights: (THREE.PointLight | THREE.SpotLight)[] = [];
    this.lampGroup?.traverse((object) => {
      if ((object instanceof THREE.PointLight || object instanceof THREE.SpotLight) && object.castShadow
        && (object.shadow.needsUpdate || this.lampShadowsDirty)) lights.push(object);
    });
    for (const light of lights) light.shadow.needsUpdate = false;
    this.lampShadowsDirty = false;
    this.staleLamps = [];
    for (const [i, light] of lights.entries()) {
      light.shadow.needsUpdate = true;
      this.renderer.shadowMap.needsUpdate = true;
      this.drawShadowMaps();
      const percent = from + Math.floor((to - from) * (i + 1) / lights.length);
      yield percent;
      yield* this.portionDone(percent);
    }
  }

  private renderFrame(): void {
    if (this.width === 0 || this.height === 0 || this.contextLost) return;
    if (this.paintWait > 0) {
      // A slow update is next: give the browser a frame to show the busy line first
      this.paintWait -= 1;
      this.requestRender();
      return;
    }
    const visit = this.loading;
    if (visit) {
      if (this.needsRebuild) {
        this.cancelVisitWork();
        visit.steps = this.prepareVisit();
      }
      if (visit.steps) {
        const step = visit.steps.next();
        if (!step.done) {
          const percent = step.value;
          if (percent > visit.percent) {
            visit.percent = percent;
            const label = visit.turn ? 'Licht und Schatten' : percent < 30 ? 'Raumlicht' : percent < 63 ? 'Haus und Einrichtung'
              : percent < 87 ? 'Materialien' : 'Schatten und Spiegelungen';
            this.notifyProgress(percent, label);
          }
          this.requestRender();
          return;
        }
        visit.steps = undefined;
        if (this.walk.isActive) this.timer.update();
      }
      if (visit.frame) {
        // The GL commands may have been submitted long before the GPU has
        // finished the first image. Poll without blocking the browser.
        const { gl, sync, since } = visit.frame;
        if (performance.now() - since < 5000 && gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED) {
          this.requestRender(false);
          return;
        }
        this.finishVisit();
        if (this.walk.isActive) this.timer.update();
        // One more look even if nothing changed: a fire in the first picture has to go on burning
        this.requestRender(this.walk.isActive || this.viewDirty || this.lightDirty || this.shadowsDirty);
        return;
      }
    } else if (this.needsRebuild) this.rebuild();
    const dt = this.timer.update().getDelta();
    this.stepDoors(dt);
    if (this.walk.isActive) {
      // Walking needs a continuous loop (physics and gravity run every frame)
      this.walk.update(dt);
      this.requestRender(false);
    } else {
      // The camera keeps gliding for a few frames; the controls emit 'change' while it moves
      this.glide.update(dt * 1000, this.height);
    }
    this.followLamps();
    if (this.mirrors.fading) this.requestRender();
    else if (this.mirrors.pending) this.requestRender(false);
    if (this.desktopVisit && !this.loading) {
      if (this.resolution.update(this.camera, performance.now())) this.viewDirty = true;
      // Come back for the sharp picture at rest
      if (this.resolution.moving && !this.walk.isActive) this.requestRender(false);
    }
    // Flames move all the time: their reflections take turns without holding up the others
    if (this.desktopVisit && (this.viewDirty || this.lightDirty || this.shadowsDirty)) this.mirrors.invalidate();
    const resting = !this.loading && (this.desktopVisit || this.mobileVisit) ? this.movingScenery() : [];
    // From outside nothing else asks for further pictures: without this a fire would stand still with the camera
    if (resting.length && !this.walk.isActive) this.requestRender(false);
    if (this.desktopVisit) {
      // On a walk the light of a fire flickers over everything around it, so the whole picture is drawn
      const holds = resting.length > 0 && !this.resolution.moving && this.post instanceof PostProcessing && (!this.walk.isActive || this.qualityLevel === 'low');
      if (!holds && resting.length && this.scenery.due(performance.now())) this.viewDirty = true;
      const redraw = this.desktopFrames.update(this.camera,
        this.viewDirty || this.lightDirty || this.shadowsDirty || this.renderer.shadowMap.needsUpdate || this.mirrors.pending || !!this.loading);
      const held = this.holdsPictureOf(resting, holds);
      if (holds) {
        if (redraw || !held || this.scenery.due(performance.now())) this.drawParts(this.post as PostProcessing, resting, redraw || !held);
        this.updateBusy();
        return;
      }
      if (!resting.length && this.post instanceof PostProcessing) this.post.release();
      if (!redraw) {
        this.updateBusy();
        return;
      }
    }
    if (this.post instanceof MobilePost && this.mobileVisit) {
      const redraw = this.mobileFrames.update(this.camera, performance.now(),
        this.viewDirty || this.lightDirty || this.shadowsDirty || !!this.loading, this.foldStates.slowlyMoving);
      this.post.phase = this.mobileFrames.phase;
      if (!this.walk.isActive) this.mobileFrames.forgive();
      if (this.post.phase !== 'still' && !this.walk.isActive) this.requestRender(false);
      const parts = [...(this.foldStates.slowlyMoving ? this.ladders() : []), ...resting];
      // The held picture must not already show a part that begins to move now
      const held = this.holdsPictureOf(parts, this.post.phase === 'still' && parts.length > 0 && !this.loading);
      if (this.pictureHeld) {
        if (redraw || !held || this.foldStates.slowlyMoving || this.scenery.due(performance.now())) this.drawParts(this.post, parts, redraw || !held);
        this.applyPendingQuality();
        this.updateBusy();
        return;
      }
      if (!parts.length) this.post.release();
      // Between two steps or turns of the head the eye rests for a moment: the ladder must not stop there, too
      if (!redraw && !this.foldStates.slowlyMoving) {
        this.updateBusy();
        return;
      }
    }
    this.viewDirty = false;
    const { post } = this;
    if (this.loading && this.mobileVisit && post instanceof MobilePost) this.draw(() => (post.prepare(), post.render()));
    else this.draw();
    this.updateBusy();
    if (this.loading) {
      const gl = this.renderer.getContext();
      if ('fenceSync' in gl) {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          gl.flush();
          this.loading.frame = { gl, sync, since: performance.now() };
          this.notifyProgress(98, '3D-Ansicht');
          this.requestRender(false);
          return;
        }
      }
      this.finishVisit();
      return;
    }
    // Which walls hide a fire is only known from the picture just drawn: look again whether it has to go on burning
    if (this.desktopVisit || this.mobileVisit) this.requestRender(false);
    this.applyPendingQuality();
    // In Auto mode, give dynamic resolution first chance to recover the
    // frame rate. A single high resolution still is not a slow walking frame.
    if (this.mobileVisit ? this.mobileFrames.phase === 'limited' : !this.desktopVisit || this.resolution.exhausted) this.trackFrameTime();
  }

  /** Flames and water in sight that go on moving in the resting view (see LiveScenery). */
  private movingScenery(): THREE.Mesh[] {
    if (!this.shown) return [];
    return this.scenery.inSight(this.camera, (box) => this.visibility.hides(box), this.walk.isActive ? 1 : ORBIT_REACH);
  }

  /** Whether the picture held so far shows the house without exactly these parts; `holds`: it is held from now on. */
  private holdsPictureOf(parts: readonly THREE.Object3D[], holds: boolean): boolean {
    const held = this.pictureHeld && parts.length === this.heldParts.length && parts.every((part, i) => part === this.heldParts[i]);
    this.heldParts = parts;
    this.pictureHeld = holds;
    return held;
  }

  private ladders(): THREE.Object3D[] {
    return this.foldRigs.filter(({ data }) => data.seconds).map(({ object }) => object);
  }

  /**
   * An attic ladder moves for seconds in front of a resting eye (phones), a fire burns all the time. Drawing the
   * whole house for each of these pictures would stutter, so everything else is drawn once and held.
   */
  private drawParts(post: MobilePost | PostProcessing, parts: readonly THREE.Object3D[], changed: boolean): void {
    this.scenery.advance(performance.now());
    if (changed) {
      this.viewDirty = false;
      if (post instanceof PostProcessing) this.draw(() => post.hold(parts));
      else this.holdWithout(post, parts);
    }
    post.renderParts(parts);
  }

  private holdWithout(post: MobilePost, parts: readonly THREE.Object3D[]): void {
    for (const part of parts) part.visible = false;
    try {
      this.draw(() => post.hold());
    } finally {
      for (const part of parts) part.visible = true;
    }
  }

  private draw(render = () => this.post!.render()): void {
    this.scenery.advance(performance.now());
    // A phone holds the picture of the room at rest: there the light of a fire stays even
    if (this.desktopVisit) this.flicker(performance.now());
    if (this.presentation) this.cover.update(this.vr.isActive ? this.vr.viewerPosition(this.coverEye) : this.camera.position);
    if (this.lightDirty && (this.presentation || this.roomLight.hasLines) && this.content) this.roomLight.attach(this.content);
    this.lightDirty = false;
    this.fitNearPlane();
    if (this.shadowsDirty) {
      const wait = SHADOW_INTERVAL_MS - (performance.now() - this.lastShadowUpdate);
      if (wait <= 0) {
        this.shadowsDirty = false;
        this.lastShadowUpdate = performance.now();
        this.renderer.shadowMap.needsUpdate = true;
        this.lighting.sun.shadow.needsUpdate = true;
        if (this.lampShadowsDirty) {
          // Each lamp draws the whole house six times (once per side of a cube) – only after real changes
          this.lampShadowsDirty = false;
          this.scene.traverse((object) => {
            if (!(object instanceof THREE.PointLight || object instanceof THREE.SpotLight) || !object.castShadow) return;
            // PCs: one after the other, too. Until its turn a lamp keeps the shadows it has
            if (this.desktopVisit && !this.photo && object.shadow.map) {
              if (!this.staleLamps.includes(object)) this.staleLamps.push(object);
            } else object.shadow.needsUpdate = true;
          });
        }
      } else if (this.shadowTimer === null) {
        // Changes keep coming (e.g. dragging): draw now with the old shadows and update them a little later
        this.shadowTimer = setTimeout(() => {
          this.shadowTimer = null;
          this.requestRender();
        }, wait);
      }
    }
    const stale = this.staleLamps.shift();
    if (stale) {
      stale.shadow.needsUpdate = true;
      this.renderer.shadowMap.needsUpdate = true;
      this.requestRender();
    }
    keepShadeBehindGlass(this.materials, this.post instanceof PostProcessing && !this.renderer.xr.isPresenting);
    if (this.renderer.xr.isPresenting) {
      if (!this.shadowsDirty) this.drawNextLampShadow();
      // VR: the effects (ambient occlusion, bloom) work on one flat image and cannot be used for two eyes
      if (this.mode === 'realistic') this.updateEnvironmentInVR();
      // Mirrors only shine in VR: a reflection drawn for the head would not match the two eyes
      this.mirrors.disable();
      this.renderer.render(this.scene, this.camera);
    } else if (this.mode === 'realistic' && this.post) {
      this.lighting.updateEnvironment();
      this.updateMirrors();
      if (this.post instanceof PostProcessing) {
        this.post.solids = this.desktopVisit ? this.solids : null;
        this.post.setSharpness(this.sharpness);
      }
      // The light's camera needs all potential casters when refreshing shadows.
      if (this.renderer.shadowMap.needsUpdate && (this.mobileVisit || this.desktopVisit)) this.drawShadowMaps();
      if (!this.renderer.shadowMap.needsUpdate && (this.mobileVisit || this.desktopVisit)) {
        this.visibility.render(this.scene, this.camera, render, this.cover.root);
      } else render();
    } else this.renderer.render(this.scene, this.camera);
  }

  private get sharpness() {
    return this.desktopVisit ? this.resolution.current : FULL_SHARPNESS;
  }

  /** Chooses the mirrors that reflect in this frame: the nearest ones in view, as many as the quality allows. */
  private updateMirrors(): void {
    const profile = this.profile;
    const compact = this.presentation && profile.mirrors === 0;
    const strained = this.mobileVisit && this.mobileFrames.phase === 'strained';
    const count = strained ? 0 : compact ? 1 : this.lowMemoryDevice && !this.photo ? Math.min(profile.mirrors, LOW_MEMORY_MAX_MIRRORS) : profile.mirrors;
    this.renderer.getDrawingBufferSize(this.drawingSize);
    if (this.post instanceof MobilePost) {
      // Keep the reflection at a stable resolution as the eye stops and starts.
      const ratio = mobileRatio(this.qualityLevel, 'moving', this.renderer.getPixelRatio(), this.width, this.height);
      this.drawingSize.set(this.width * ratio, this.height * ratio);
    }
    // While the view moves with fewer pixels, its reflections need no more either
    this.drawingSize.multiplyScalar(this.sharpness.picture);
    // After a pause without pictures a transition starts with a normal step instead of jumping to its end
    const now = performance.now();
    const elapsed = Math.min((now - this.lastReflections) / 1000, 0.05);
    this.lastReflections = now;
    this.mirrors.update(this.camera, {
      count, sameStorey: this.mobileVisit, appliances: this.presentation && !this.lowMemoryDevice && !compact,
      glazing: this.presentation && !this.lowMemoryDevice ? profile.glazing : 0,
      glazingScale: profile.glazingScale,
      elapsed: this.photo ? undefined : elapsed,
      // Photos and the first picture show every reflection at once
      perPicture: this.desktopVisit && !this.loading ? REFLECTIONS_PER_PICTURE : undefined,
      daylight: this.lighting.current.daylight,
      scale: compact ? 0.35 : profile.mirrorScale, width: this.drawingSize.x, height: this.drawingSize.y,
    });
  }

  /** Moves the near plane out when the orbit camera is far away, so distant flat surfaces do not flicker. */
  private fitNearPlane(): void {
    const orbiting = !this.walk.isActive && !this.renderer.xr.isPresenting;
    const near = orbiting ? orbitNear(this.camera.position.distanceTo(this.controls.target)) : CLOSE_NEAR;
    if (Math.abs(near - this.camera.near) < 1e-4) return;
    this.camera.near = near;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Renders a still image from the current camera in the best quality the device can afford: all textures
   * finished, high-quality shadows and effects, rendered larger and scaled down for smooth edges. Phones and
   * tablets (`lowMemory`) get a smaller pixel budget and lighter shadow maps, because their browsers reload
   * the page when it needs too much memory. Returns a PNG data URL; the image may be smaller than requested.
   * Throws GraphicsContextLostError when the graphics chip dropped the view during the render.
   */
  async tracePhoto(options: PhotoOptions, signal: AbortSignal, progress: (value: number) => void): Promise<string> {
    if (!this.presentation || this.lowMemoryDevice || this.vr.isActive) throw Error('Nur in der realistischen PC-Ansicht verfügbar.');
    const {renderArchitecture} = await import('./architecturePhoto');
    return renderArchitecture(this.scene, this.camera, options.width, options.height,
      this.lighting.current.daylight, this.renderer.toneMappingExposure, signal, progress, 48, 
      this.services.project.project.floors.map((floor) => floorNow(floor, (ref) => this.lampStates.level(ref), this.shadeStates)), this.litLamps);
  }

  capturePhoto(options: PhotoOptions): string {
    if (this.contextLost) throw new GraphicsContextLostError();
    if (this.needsRebuild) this.rebuild();
    this.textures.flush();
    const lowMemory = options.lowMemory ?? false;
    const plan = photoRenderPlan(options.width, options.height, {
      maxTextureSize: this.renderer.capabilities.maxTextureSize,
      lowMemory,
    });
    const previousPixelRatio = this.renderer.getPixelRatio();
    try {
      this.photo = this.mode === 'realistic' && !isWeakDevice();
      this.photoLowMemory = lowMemory;
      this.applyQuality();
      this.rebuild();
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(plan.renderWidth, plan.renderHeight, false);
      this.post?.setSize(plan.renderWidth, plan.renderHeight, 1);
      this.camera.aspect = plan.renderWidth / plan.renderHeight;
      this.camera.updateProjectionMatrix();
      this.walk.fitFov();
      this.shadowsDirty = true;
      this.lastShadowUpdate = Number.NEGATIVE_INFINITY; // the photo needs current shadows right away
      this.draw();
      if (this.contextLost || this.renderer.getContext().isContextLost()) throw new GraphicsContextLostError();
      const canvas = document.createElement('canvas');
      canvas.width = plan.width;
      canvas.height = plan.height;
      const context = canvas.getContext('2d');
      if (context) {
        context.imageSmoothingQuality = 'high';
        context.drawImage(this.renderer.domElement, 0, 0, plan.width, plan.height);
      }
      const url = canvas.toDataURL('image/png');
      // Free the copy right away (phones count it against the page's memory until it is collected)
      canvas.width = 0;
      canvas.height = 0;
      return url;
    } finally {
      // Back to the normal view, also when the render failed
      this.photo = false;
      this.photoLowMemory = false;
      // First back to the view size, then the pixel ratio: three.js applies a new pixel ratio to the current
      // size at once, and the photo size times 2 was a huge image for a moment (the main cause of the crash).
      this.renderer.setSize(Math.max(1, this.width), Math.max(1, this.height), false);
      this.renderer.setPixelRatio(previousPixelRatio);
      this.applyQuality();
      this.needsRebuild = true;
      this.camera.aspect = this.width / Math.max(1, this.height);
      this.camera.updateProjectionMatrix();
      this.walk.fitFov();
      this.requestRender();
    }
  }

  /**
   * Phones drop the graphics of a page when memory gets short (or the app goes to the background) and give
   * them back a moment later. three.js keeps the scene and uploads it again; here the view waits meanwhile,
   * then redraws everything that only lived on the graphics chip (shadow maps, environment light).
   */
  private watchContextLoss(): void {
    const canvas = this.renderer.domElement;
    let restoreTimer: ReturnType<typeof setTimeout> | null = null;
    const lost = (event: Event) => {
      event.preventDefault(); // allows the browser to restore the context
      this.contextLost = true;
      this.cancelVisitWork();
      if (document.visibilityState !== 'visible') return;
      // Never load Ultra again right after it knocked out the graphics card: that can take the whole PC with it
      if (this.premium && this.shown) this.giveUpUltra('„Ultra“ war gerade zu viel für die Grafikkarte.');
      else this.services.editor.notify('Die 3D-Ansicht braucht gerade zu viel Grafikspeicher und wird neu aufgebaut …');
      if (restoreTimer !== null) clearTimeout(restoreTimer);
      restoreTimer = setTimeout(() => {
        restoreTimer = null;
        if (this.contextLost) {
          this.services.editor.notify('Die 3D-Ansicht konnte nicht wiederhergestellt werden. Bitte lade die Seite neu.', 'error');
        }
      }, CONTEXT_RESTORE_TIMEOUT_MS);
    };
    const restored = () => {
      if (restoreTimer !== null) clearTimeout(restoreTimer);
      restoreTimer = null;
      this.contextLost = false;
      this.lighting.resetEnvironment();
      this.needsRebuild = true;
      this.shadowsDirty = true;
      this.lampShadowsDirty = true;
      this.lastShadowUpdate = Number.NEGATIVE_INFINITY;
      this.requestRender();
    };
    const resume = () => {
      if (document.visibilityState !== 'visible') {
        this.ultraWatch.end();
        return;
      }
      if (this.mobileVisit || this.desktopVisit) this.requestRender();
      if (this.premium && this.shown) void this.ultraWatch.begin();
    };
    // Closing the page is a proper end
    const leave = () => this.ultraWatch.end();
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', resume);
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    this.cleanups.push(() => {
      if (restoreTimer !== null) clearTimeout(restoreTimer);
      window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', resume);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
    });
  }
}
