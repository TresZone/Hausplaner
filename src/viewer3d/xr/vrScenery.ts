import * as THREE from 'three';

/**
 * Things only seen in VR: a pointer ray, the teleport arc with its landing ring and the hint for swapped
 * controllers (the controllers themselves are in controllerModel.ts).
 */

const VALID_COLOR = new THREE.Color('#4fa3ff');
const INVALID_COLOR = new THREE.Color('#e35d5d');

/** Thin ray from the controller's pointing direction (helps aiming at doors). */
export function createPointerRay(): THREE.Line {
  const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -0.6)]);
  const material = new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35 });
  const line = new THREE.Line(geometry, material);
  line.name = 'vr-pointer';
  return line;
}

/** Teleport arc as a dotted path (dots stay visible in a headset, unlike 1-pixel lines) and the landing ring. */
export class TeleportVisual {
  readonly group = new THREE.Group();
  private readonly dots: THREE.InstancedMesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly matrix = new THREE.Matrix4();

  /** `maxDots`: most dots drawn; the arc's points are thinned out to fit. */
  constructor(private readonly maxDots: number) {
    this.group.name = 'vr-teleport';
    this.dots = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.018, 8, 6),
      new THREE.MeshBasicMaterial({ color: VALID_COLOR, toneMapped: false }),
      maxDots,
    );
    this.dots.frustumCulled = false;
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.3, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: VALID_COLOR, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }),
    );
    this.group.add(this.dots, this.ring);
    this.group.visible = false;
  }

  show(path: readonly { x: number; y: number; z: number }[], landing: { x: number; y: number; z: number } | null, valid: boolean): void {
    // Every second point of the arc, skipping the first ones inside the hand
    let count = 0;
    for (let i = 2; i < path.length && count < this.maxDots; i += 2) {
      const p = path[i]!;
      this.matrix.makeTranslation(p.x, p.y, p.z);
      this.dots.setMatrixAt(count++, this.matrix);
    }
    this.dots.count = count;
    this.dots.instanceMatrix.needsUpdate = true;
    const color = valid ? VALID_COLOR : INVALID_COLOR;
    this.dots.material.color.copy(color);
    this.ring.material.color.copy(color);
    this.ring.visible = landing !== null;
    // A hair above the floor, so it is not hidden in it
    if (landing) this.ring.position.set(landing.x, landing.y + 0.015, landing.z);
    this.group.visible = true;
  }

  hide(): void {
    this.group.visible = false;
  }

  dispose(): void {
    this.dots.geometry.dispose();
    this.dots.material.dispose();
    this.dots.dispose();
    this.ring.geometry.dispose();
    this.ring.material.dispose();
  }
}

/** Lines of the help card (German, like the app). */
export const VR_HELP_LINES: readonly string[] = [
  'Linker Stick: gehen (drücken: sprinten)',
  'Rechter Stick zur Seite: drehen',
  'Rechter Stick nach vorn: zielen, loslassen: springen',
  'Trigger oder A / X: Tür öffnen / schließen, Klapptisch klappen',
  'Auf einen Schalter zeigen + Trigger: Licht an / aus, Rollladen hoch / runter',
  'Auf Stuhl, Sofa, Bett zeigen + Trigger: hinsetzen',
  'Sitzend: Trigger oder Stick: aufstehen',
  'B / Y: Beschriftung der Tasten ein- und ausblenden',
  'In der Brille: blauer Controller (L) links, oranger (R) rechts',
];

/**
 * Hint in front of the eyes when the controllers are held in the wrong hands (L belongs in the left hand).
 * Drawn into a texture with the system font, nothing loaded.
 */
export function createSwapHint(): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = 'rgba(24, 28, 34, 0.92)';
    context.beginPath();
    context.roundRect(0, 0, canvas.width, canvas.height, 40);
    context.fill();
    context.fillStyle = '#ffcf5a';
    context.font = '600 56px system-ui, sans-serif';
    context.fillText('Controller vertauscht?', 48, 96);
    context.fillStyle = '#f2f4f7';
    context.font = '42px system-ui, sans-serif';
    context.fillText(SWAP_HINT_TEXT, 48, 184, 928);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
  const card = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.12), material);
  card.name = 'vr-swap-hint';
  card.renderOrder = 12;
  card.visible = false;
  return card;
}

/** Second line of the swap hint. */
export const SWAP_HINT_TEXT = 'Blau mit L in die linke Hand, Orange mit R in die rechte.';

/** What pressing the trigger (or A / X) would do now. */
export type TriggerHint = 'open' | 'close' | 'openGate' | 'closeGate' | 'openWindow' | 'closeWindow' | 'fold' | 'unfold' | 'foldLadder' | 'unfoldLadder' | 'sit' | 'stand' | `switch:${string}`;

/** Text of the small hint low in the view (German, like the app). */
export const TRIGGER_HINT_TEXT: Record<Exclude<TriggerHint, `switch:${string}`>, string> = {
  open: 'Trigger: Tür öffnen',
  close: 'Trigger: Tür schließen',
  openGate: 'Trigger: Gartentor öffnen',
  closeGate: 'Trigger: Gartentor schließen',
  openWindow: 'Trigger: Fenster öffnen',
  closeWindow: 'Trigger: Fenster schließen',
  fold: 'Trigger: Tisch zuklappen',
  unfold: 'Trigger: Tisch aufklappen',
  foldLadder: 'Trigger: Dachbodentreppe zuklappen',
  unfoldLadder: 'Trigger: Dachbodentreppe ausklappen',
  sit: 'Trigger: hinsetzen',
  stand: 'Trigger: aufstehen',
};

/**
 * Small hint low in the field of view saying what the trigger would do right now (door, seat, getting
 * up). One texture per text, drawn once with the system font (those of switches when they are first needed).
 */
export class ActionHint {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly textures = new Map<TriggerHint, THREE.CanvasTexture>();
  private shown: TriggerHint | null = null;

  constructor() {
    for (const [hint, text] of Object.entries(TRIGGER_HINT_TEXT) as [TriggerHint, string][]) this.textures.set(hint, hintTexture(text));
    const material = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.0315), material);
    this.mesh.name = 'vr-action-hint';
    this.mesh.renderOrder = 12;
    this.mesh.visible = false;
  }

  /** The hint shown now (null: none). */
  get current(): TriggerHint | null {
    return this.shown;
  }

  show(hint: TriggerHint | null): void {
    this.shown = hint;
    this.mesh.visible = hint !== null;
    if (!hint) return;
    const texture = this.textures.get(hint) ?? hintTexture(`Trigger: ${hint.slice(hint.indexOf(':') + 1)}`);
    this.textures.set(hint, texture);
    if (this.mesh.material.map !== texture) {
      this.mesh.material.map = texture;
      this.mesh.material.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const texture of this.textures.values()) texture.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

function hintTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 112;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = 'rgba(24, 28, 34, 0.82)';
    context.beginPath();
    context.roundRect(0, 0, canvas.width, canvas.height, 56);
    context.fill();
    context.fillStyle = '#4fa3ff';
    context.beginPath();
    context.arc(56, 56, 14, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#f2f4f7';
    context.font = '600 46px system-ui, sans-serif';
    context.textBaseline = 'middle';
    context.fillText(text, 92, 58, 520);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Frees geometries, materials and textures of everything below `root`. */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Line)) return;
    object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      (material as THREE.MeshBasicMaterial).map?.dispose();
      material.dispose();
    }
  });
}
