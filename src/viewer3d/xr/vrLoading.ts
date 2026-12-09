import * as THREE from 'three';

/**
 * Getting the house ready for the headset without freezing the page.
 *
 * On the screen the realistic look draws through the effect passes (ambient occlusion, bloom), in VR it
 * draws straight into the headset's image. three.js needs other shader programs for that (tone mapping and
 * colour output happen in the shader then), so entering VR means compiling every program of the house
 * again – and with many lamps and their shadows those programs are big. On Windows, Chrome and Edge
 * translate shaders for Direct3D, which can take seconds per program. Done in one go in the first VR frame,
 * the page stopped answering and the headset showed "Seite reagiert nicht".
 *
 * Now VR starts with a light loading screen in the headset. The house is built, then its programs are
 * handed to the graphics driver to compile in the background (KHR_parallel_shader_compile), and the house
 * is only drawn once they are all ready. The same happens when something changes the programs while in VR
 * (a lower quality level, lamps switched on, the plan edited on the PC).
 */

/** Steps of getting ready, in this order. */
export type VRPrepStage = 'start' | 'scene' | 'textures' | 'shaders';

/** Share of the progress bar each step ends at. */
const STAGE_END: Record<VRPrepStage, number> = { start: 0.05, scene: 0.2, textures: 0.35, shaders: 1 };

/**
 * Progress 0 … 1 for the loading screen. `done`/`total` count what is finished within the step
 * (textures generated, shader programs compiled).
 */
export function vrPrepProgress(stage: VRPrepStage, done = 0, total = 0): number {
  const order: VRPrepStage[] = ['start', 'scene', 'textures', 'shaders'];
  const index = order.indexOf(stage);
  const from = index === 0 ? 0 : STAGE_END[order[index - 1]!];
  const to = STAGE_END[stage];
  const share = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  return from + (to - from) * share;
}

/**
 * Longest wait (ms) for the driver to finish compiling. A driver that never reports "ready" must not keep
 * the player in the loading screen forever: after this the house is drawn anyway.
 */
export const VR_COMPILE_TIMEOUT_MS = 90_000;

/** Longest wait (ms) for generated textures; the house can also show their simple stand-ins. */
export const VR_TEXTURE_TIMEOUT_MS = 8_000;

/** Text on the loading panel (German, like the app). */
export function vrLoadingText(progress: number): { title: string; detail: string } {
  const percent = Math.round(Math.min(1, Math.max(0, progress)) * 100);
  return { title: 'Haus wird vorbereitet …', detail: `${percent} % – gleich geht es los` };
}

/** Distance (m) of the loading panel in front of the eyes. */
const PANEL_DISTANCE = 1.6;

/**
 * What the headset shows while the house is being prepared: a dark room with a floor grid and a panel with
 * a progress bar in front of the eyes. Only basic materials (no lights, no shadows): their programs are tiny
 * and compile at once.
 */
export class VRLoadingScreen {
  readonly scene = new THREE.Scene();
  private readonly panel: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly grid: THREE.GridHelper;
  private readonly canvas: HTMLCanvasElement;
  private readonly texture: THREE.CanvasTexture;
  private shownPercent = -1;
  private placed = false;
  private readonly head = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly target = new THREE.Vector3();

  constructor() {
    this.scene.name = 'vr-loading';
    this.scene.background = new THREE.Color('#15181d');
    this.grid = new THREE.GridHelper(12, 24, '#3b4452', '#262c35');
    this.grid.name = 'vr-loading-grid';
    this.scene.add(this.grid);
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 320;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.panel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 0.28),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false, depthWrite: false }),
    );
    this.panel.name = 'vr-loading-panel';
    this.scene.add(this.panel);
    this.setProgress(0);
  }

  /** Redraws the panel when the shown percentage changes. */
  setProgress(progress: number): void {
    const percent = Math.round(Math.min(1, Math.max(0, progress)) * 100);
    if (percent === this.shownPercent) return;
    this.shownPercent = percent;
    const context = this.canvas.getContext('2d');
    if (!context) return;
    const { width, height } = this.canvas;
    const text = vrLoadingText(progress);
    context.clearRect(0, 0, width, height);
    context.fillStyle = 'rgba(30, 34, 41, 0.94)';
    context.beginPath();
    context.roundRect(0, 0, width, height, 40);
    context.fill();
    context.fillStyle = '#f2f4f7';
    context.font = '600 56px system-ui, sans-serif';
    context.fillText(text.title, 56, 100);
    context.fillStyle = '#aab3c0';
    context.font = '38px system-ui, sans-serif';
    context.fillText(text.detail, 56, 168);
    // Progress bar
    const barX = 56;
    const barY = 220;
    const barWidth = width - 112;
    context.fillStyle = '#2f3641';
    context.beginPath();
    context.roundRect(barX, barY, barWidth, 36, 18);
    context.fill();
    context.fillStyle = '#4fa3ff';
    context.beginPath();
    context.roundRect(barX, barY, Math.max(36, (barWidth * percent) / 100), 36, 18);
    context.fill();
    this.texture.needsUpdate = true;
  }

  get percent(): number {
    return this.shownPercent;
  }

  /**
   * Keeps the panel in front of the eyes (it follows the head slowly, so it does not stick to the face)
   * and the grid under the feet. `camera` is the scene camera, which three.js moves along with the headset.
   */
  follow(camera: THREE.Camera, floorY: number): void {
    camera.getWorldPosition(this.head);
    camera.getWorldDirection(this.forward);
    this.forward.y = 0;
    if (this.forward.lengthSq() < 1e-6) this.forward.set(0, 0, -1);
    this.forward.normalize();
    this.target.copy(this.head).addScaledVector(this.forward, PANEL_DISTANCE);
    // Far away (first frame, or the head was just put at the start point): jump there
    if (!this.placed || this.panel.position.distanceTo(this.target) > PANEL_DISTANCE * 1.5) {
      this.panel.position.copy(this.target);
      this.placed = true;
    } else this.panel.position.lerp(this.target, 0.08);
    this.panel.lookAt(this.head);
    this.grid.position.set(this.head.x, floorY, this.head.z);
  }

  dispose(): void {
    this.panel.geometry.dispose();
    this.panel.material.dispose();
    this.texture.dispose();
    this.grid.geometry.dispose();
    (this.grid.material as THREE.Material).dispose();
  }
}

/** Compiling programs that the driver has not finished yet. */
export interface ProgramState {
  isReady(): boolean;
}

/**
 * Removes the materials whose programs are ready (or gone) and returns how many are still compiling.
 * `programOf` looks up the program three.js made for a material.
 */
export function pendingPrograms<M>(pending: Set<M>, programOf: (material: M) => ProgramState | undefined): number {
  for (const material of pending) {
    const program = programOf(material);
    if (!program || program.isReady()) pending.delete(material);
  }
  return pending.size;
}

/** What the VR card on the PC shows besides the controls. */
export interface VRInfo {
  /** Getting the house ready: 0 … 1, or null once the house is shown in the headset. */
  readonly preparing: number | null;
  /** The headset has not sent a head position for a while (headset off, streaming app or runtime stuck). */
  readonly noTracking: boolean;
  /** First error while drawing in VR (shown so it can be reported), or null. */
  readonly error: string | null;
  /** The headset stopped asking for frames (taken off and asleep, or its picture got lost). */
  readonly paused: boolean;
}

export const VR_INFO_IDLE: VRInfo = { preparing: null, noTracking: false, error: null, paused: false };

export function sameVRInfo(a: VRInfo, b: VRInfo): boolean {
  const percent = (value: number | null) => (value === null ? -1 : Math.round(value * 100));
  return percent(a.preparing) === percent(b.preparing) && a.noTracking === b.noTracking && a.error === b.error && a.paused === b.paused;
}
