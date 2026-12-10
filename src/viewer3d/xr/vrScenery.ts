import * as THREE from 'three';

/**
 * Things only seen in VR: simple controller models (made of basic shapes, no files from the internet),
 * a pointer ray, the teleport arc with its landing ring, and a small help card on the left hand.
 */

const VALID_COLOR = new THREE.Color('#4fa3ff');
const INVALID_COLOR = new THREE.Color('#e35d5d');

/** Hand-held controller: a rounded handle with a ring, about the size of a Quest controller. */
export function createControllerModel(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'vr-controller';
  const body = new THREE.MeshStandardMaterial({ color: '#2b2e33', roughness: 0.55, metalness: 0.1 });
  const accent = new THREE.MeshStandardMaterial({ color: '#4fa3ff', roughness: 0.4, emissive: '#1d4f86', emissiveIntensity: 0.6 });
  const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.075, 6, 16), body);
  // The grip leans forward like a real controller
  handle.rotation.x = -0.45;
  handle.position.set(0, -0.012, 0.035);
  group.add(handle);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.006, 8, 32), accent);
  ring.rotation.x = Math.PI / 2 - 0.35;
  ring.position.set(0, 0.012, -0.03);
  group.add(ring);
  return group;
}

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
  'Trigger oder A / X: Tür öffnen / schließen',
  'Auf Stuhl, Sofa, Bett zeigen + Trigger: hinsetzen',
  'Sitzend: Trigger oder Stick: aufstehen',
  'B / Y: Hilfe ein- und ausblenden',
];

/** Small card with the controls, drawn into a texture (system font, nothing loaded). */
export function createHelpCard(): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = 'rgba(24, 28, 34, 0.88)';
    context.beginPath();
    context.roundRect(0, 0, canvas.width, canvas.height, 36);
    context.fill();
    context.fillStyle = '#4fa3ff';
    context.font = '600 46px system-ui, sans-serif';
    context.fillText('Hausplaner VR', 44, 74);
    context.fillStyle = '#f2f4f7';
    context.font = '36px system-ui, sans-serif';
    VR_HELP_LINES.forEach((line, i) => context.fillText(line, 44, 140 + i * 56));
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false });
  const card = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.1), material);
  card.name = 'vr-help';
  // Above the left hand, tilted towards the eyes
  card.position.set(0.02, 0.07, -0.02);
  card.rotation.x = -0.6;
  return card;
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
