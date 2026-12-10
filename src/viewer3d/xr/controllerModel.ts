import * as THREE from 'three';
import type { Vec3 } from './locomotion';
import {
  CONTROLLER_LAYOUT,
  FINGERS,
  THUMB_BASE,
  fingerJoints,
  gripCurl,
  indexJoints,
  mirrorFor,
  onHead,
  thumbMiddle,
  thumbTarget,
} from './handPose';
import type { FingerState, ThumbSpot } from './vrInput';

/**
 * A Quest-style controller made of basic shapes (nothing loaded from the internet), with the letters on
 * its buttons, a coloured ring and an "L" / "R" badge, plus a see-through hand whose fingers follow the
 * controller's touch sensors. Buttons light up while a finger rests on them and more while pressed.
 * With the help switched on, labels next to the buttons say what each one does.
 */

export type Handedness = 'left' | 'right';

/** Colour of each side: blue left, orange right (ring, badge, lit buttons, labels). */
export const HAND_COLORS: Record<Handedness, string> = { left: '#4fa3ff', right: '#ff9f40' };

/** Letters on the face buttons of a Quest controller. */
export const BUTTON_LETTERS: Record<Handedness, { primary: string; secondary: string }> = {
  left: { primary: 'X', secondary: 'Y' },
  right: { primary: 'A', secondary: 'B' },
};

/** One label next to the controller: title (the button) and what it does, where it points to. */
export interface ControllerLabel {
  readonly title: string;
  readonly text: string;
  /** Where the label is and the point on the controller its line leads to (right-hand grip space, m). */
  readonly at: Vec3;
  readonly anchor: Vec3;
}

const { faceZ, thumbSpots, trigger: TRIGGER, grip: GRIP } = CONTROLLER_LAYOUT;
const onFace = (spot: ThumbSpot): Vec3 => onHead({ ...thumbSpots[spot], z: faceZ - 0.004 });
const { headPivot: PIVOT } = CONTROLLER_LAYOUT;
/** Position inside the tilted head group of a point given on the untilted head. */
const inHead = (point: Vec3): THREE.Vector3 => new THREE.Vector3(point.x, point.y - PIVOT.y, point.z - PIVOT.z);

/** What the buttons do, in German like the app (must match VRControls). */
export function controllerLabels(handedness: Handedness): ControllerLabel[] {
  const letters = BUTTON_LETTERS[handedness];
  const stick =
    handedness === 'left'
      ? { title: 'Linker Stick', text: 'gehen · drücken: rennen' }
      : { title: 'Rechter Stick', text: 'zur Seite: drehen · vor: Teleport' };
  return [
    { title: handedness === 'left' ? 'LINKS (L)' : 'RECHTS (R)', text: 'diese Hand', at: { x: 0.0, y: 0.015, z: -0.175 }, anchor: { x: 0, y: 0.005, z: -0.075 } },
    { ...stick, at: { x: 0.1, y: -0.03, z: -0.12 }, anchor: onFace('stick') },
    { title: letters.primary, text: 'Tür · hinsetzen · aufstehen', at: { x: -0.11, y: 0.02, z: -0.085 }, anchor: onFace('primary') },
    { title: letters.secondary, text: 'Beschriftung ein / aus', at: { x: -0.1, y: -0.035, z: -0.14 }, anchor: onFace('secondary') },
    { title: 'Trigger (Zeigefinger)', text: 'Tür · hinsetzen · aufstehen', at: { x: 0.09, y: -0.08, z: -0.035 }, anchor: TRIGGER },
  ].map((label) => ({ ...label, at: mirrorFor(handedness, label.at), anchor: mirrorFor(handedness, label.anchor) }));
}

/** Highlight strength of a button: 0 idle, finger on it, pressed. */
const GLOW = { idle: 0, touched: 0.55, pressed: 1.6 } as const;

type Part = ThumbSpot | 'trigger' | 'grip';

const UP = new THREE.Vector3(0, 1, 0);

export class ControllerVisual {
  readonly group = new THREE.Group();
  readonly labels = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly glowing = new Map<Part, THREE.MeshStandardMaterial>();
  private readonly pressable = new Map<Part, THREE.Object3D>();
  private readonly stick: THREE.Object3D;
  private readonly bones: THREE.InstancedMesh;
  private readonly joints: THREE.InstancedMesh;
  private readonly matrix = new THREE.Matrix4();
  private readonly quaternion = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  /** Smoothed finger pose: index on the trigger (0 … 1) and how far it pulls, curls of the other fingers, thumb tip. */
  private indexOn = 1;
  private indexPull = 0;
  private curls = [0.72, 0.72, 0.72];
  private readonly triggerMesh: THREE.Object3D;
  private thumbTip: Vec3;

  constructor(readonly handedness: Handedness) {
    this.group.name = `vr-controller-${handedness}`;
    const color = HAND_COLORS[handedness];
    const mirror = (point: Vec3) => mirrorFor(handedness, point);

    const body = this.material(new THREE.MeshStandardMaterial({ color: '#2b2e33', roughness: 0.55, metalness: 0.1 }));
    const face = this.material(new THREE.MeshStandardMaterial({ color: '#1c1f23', roughness: 0.7 }));
    const ring = this.material(new THREE.MeshStandardMaterial({ color, roughness: 0.4, emissive: color, emissiveIntensity: 0.35 }));

    // Handle along z, the head with the face on top, leaning a little forward
    const handle = this.mesh(new THREE.CapsuleGeometry(CONTROLLER_LAYOUT.handleRadius, 0.052, 6, 16).rotateX(Math.PI / 2), body);
    handle.position.set(0, 0.003, -0.002);
    // Head with face, stick and buttons, tilted back towards the player (see onHead)
    const headGroup = new THREE.Group();
    headGroup.position.set(PIVOT.x, PIVOT.y, PIVOT.z);
    headGroup.rotation.x = CONTROLLER_LAYOUT.headTilt;
    const head = this.mesh(new THREE.CylinderGeometry(0.031, 0.025, 0.02, 28).rotateX(Math.PI / 2), body);
    head.position.copy(inHead({ x: 0, y: -0.01, z: faceZ + 0.0105 }));
    const plate = this.mesh(new THREE.CircleGeometry(0.029, 28).rotateX(Math.PI), face);
    plate.position.copy(inHead({ x: 0, y: -0.01, z: faceZ - 0.0005 }));
    // Tracking ring arching over the face towards the front
    const halo = this.mesh(new THREE.TorusGeometry(0.043, 0.0045, 8, 40), ring);
    halo.position.copy(inHead(mirror({ x: 0.006, y: -0.03, z: faceZ - 0.012 })));
    halo.rotation.set(-1.05, mirror({ x: 0.25, y: 0, z: 0 }).x, 0);
    headGroup.add(head, plate, halo);
    this.group.add(handle, headGroup);

    // Stick: a small shaft with a cap that tilts with the stick
    this.stick = new THREE.Group();
    this.stick.position.copy(inHead(mirror({ ...thumbSpots.stick, z: faceZ })));
    const stickMaterial = this.glow('stick', '#3a3e44', color);
    const shaft = this.mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.008, 10).rotateX(Math.PI / 2), body);
    shaft.position.z = -0.004;
    const cap = this.mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.0035, 20).rotateX(Math.PI / 2), stickMaterial);
    cap.position.z = -0.009;
    this.stick.add(shaft, cap);
    this.pressable.set('stick', cap);
    headGroup.add(this.stick);

    // Face buttons with their letters, the thumb rest and the menu button
    const letters = BUTTON_LETTERS[handedness];
    for (const [part, letter] of [
      ['primary', letters.primary],
      ['secondary', letters.secondary],
    ] as const) {
      const button = new THREE.Group();
      button.position.copy(inHead(mirror({ ...thumbSpots[part], z: faceZ })));
      const top = this.glow(part, '#d9dde3', color, letterTexture(letter, this.textures));
      const disc = this.mesh(new THREE.CylinderGeometry(0.0062, 0.0062, 0.004, 20).rotateX(Math.PI / 2), top);
      disc.position.z = -0.002;
      button.add(disc);
      // The letter on top, upright when looking down at the face with the front away from you
      const label = this.mesh(new THREE.CircleGeometry(0.0058, 20).rotateX(Math.PI), top);
      label.position.z = -0.0041;
      button.add(label);
      this.pressable.set(part, button);
      headGroup.add(button);
    }
    const rest = this.mesh(new THREE.BoxGeometry(0.013, 0.009, 0.0012), this.glow('rest', '#2a2d31', color));
    rest.position.copy(inHead(mirror({ ...thumbSpots.rest, z: faceZ - 0.0008 })));
    const menu = this.mesh(new THREE.CylinderGeometry(0.0032, 0.0032, 0.002, 14).rotateX(Math.PI / 2), body);
    menu.position.copy(inHead(mirror({ ...CONTROLLER_LAYOUT.menu, z: faceZ - 0.001 })));
    headGroup.add(rest, menu);

    // Trigger under the front of the head, grip button on the handle
    const triggerMesh = this.mesh(new THREE.CapsuleGeometry(CONTROLLER_LAYOUT.triggerRadius, 0.012, 4, 10).rotateX(Math.PI / 2 - 0.3), this.glow('trigger', '#3a3e44', color));
    triggerMesh.position.copy(new THREE.Vector3().copy(mirror(TRIGGER)));
    this.pressable.set('trigger', triggerMesh);
    this.triggerMesh = triggerMesh;
    const gripMesh = this.mesh(new THREE.BoxGeometry(0.006, 0.016, 0.032), this.glow('grip', '#3a3e44', color));
    gripMesh.position.copy(new THREE.Vector3().copy(mirror(GRIP)));
    gripMesh.rotation.z = handedness === 'left' ? -0.6 : 0.6;
    this.pressable.set('grip', gripMesh);
    this.group.add(triggerMesh, gripMesh);

    // "L" / "R" on the back of the head, facing the player
    const badge = this.mesh(
      new THREE.CircleGeometry(0.012, 24).rotateX(-Math.PI / 2),
      this.material(new THREE.MeshBasicMaterial({ map: letterTexture(handedness === 'left' ? 'L' : 'R', this.textures, color), toneMapped: false })),
    );
    badge.position.copy(inHead({ x: 0, y: 0.0225, z: faceZ + 0.006 }));
    // Facing straight back (+y of the grip), whatever the head's tilt
    badge.rotation.x = -CONTROLLER_LAYOUT.headTilt;
    headGroup.add(badge);

    // See-through hand: palm, finger bones (cylinders) and joints (balls), each as one instanced mesh
    const skin = this.material(
      new THREE.MeshStandardMaterial({ color: '#f3e6da', roughness: 0.7, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    const palm = this.mesh(new THREE.SphereGeometry(1, 16, 12), skin);
    palm.position.copy(new THREE.Vector3().copy(mirror({ x: 0.03, y: 0.006, z: -0.01 })));
    palm.scale.set(0.011, 0.026, 0.04);
    const boneCount = FINGERS.length * 3 + 2;
    this.bones = new THREE.InstancedMesh(this.geometry(new THREE.CylinderGeometry(1, 1, 1, 10)), skin, boneCount);
    this.joints = new THREE.InstancedMesh(this.geometry(new THREE.SphereGeometry(1, 10, 8)), skin, FINGERS.length * 4 + 3);
    for (const mesh of [this.bones, this.joints]) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
    }
    palm.renderOrder = 2;
    this.group.add(palm, this.bones, this.joints);
    this.thumbTip = thumbTarget('rest', false);

    // Labels with lines to the buttons (shown with the help)
    this.labels.name = 'vr-controller-labels';
    const linePoints: THREE.Vector3[] = [];
    for (const label of controllerLabels(handedness)) {
      const texture = labelTexture(label.title, label.text, color, this.textures);
      const sprite = new THREE.Sprite(
        this.material(new THREE.SpriteMaterial({ map: texture, depthTest: false, depthWrite: false, transparent: true, toneMapped: false })),
      );
      const width = 0.1;
      sprite.scale.set(width, width / 4, 1);
      sprite.position.set(label.at.x, label.at.y, label.at.z);
      sprite.renderOrder = 11;
      this.labels.add(sprite);
      linePoints.push(new THREE.Vector3(label.anchor.x, label.anchor.y, label.anchor.z), new THREE.Vector3(label.at.x, label.at.y, label.at.z));
    }
    const lines = new THREE.LineSegments(
      this.geometry(new THREE.BufferGeometry().setFromPoints(linePoints)),
      this.material(new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.75, depthTest: false, toneMapped: false })),
    );
    lines.renderOrder = 10;
    this.labels.add(lines);
    this.group.add(this.labels);

    this.update(null, 1);
  }

  /** Shows or hides the labels next to the buttons. */
  setLabelsVisible(visible: boolean): void {
    this.labels.visible = visible;
  }

  /** Follows the fingers (null: no data, the hand rests on the controller) and lights the touched buttons. */
  update(fingers: FingerState | null, dt: number): void {
    const state: FingerState = fingers ?? { trigger: 0, triggerTouched: true, squeeze: 0, thumb: 'rest', thumbPressed: false, stick: { x: 0, y: 0 } };
    const glowOf = (touched: boolean, pressed: boolean): number => (pressed ? GLOW.pressed : touched ? GLOW.touched : GLOW.idle);
    const lit: Record<Part, number> = {
      stick: glowOf(state.thumb === 'stick', state.thumb === 'stick' && state.thumbPressed),
      primary: glowOf(state.thumb === 'primary', state.thumb === 'primary' && state.thumbPressed),
      secondary: glowOf(state.thumb === 'secondary', state.thumb === 'secondary' && state.thumbPressed),
      rest: glowOf(state.thumb === 'rest', false),
      trigger: glowOf(state.triggerTouched, state.trigger > 0.5),
      grip: glowOf(state.squeeze > 0.05, state.squeeze > 0.5),
    };
    // With no data from the controller nothing is lit
    for (const [part, material] of this.glowing) material.emissiveIntensity = fingers ? lit[part] : 0;
    // Pressed buttons go in a little
    for (const part of ['primary', 'secondary'] as const) {
      this.pressable.get(part)!.position.z = faceZ - PIVOT.z + (state.thumb === part && state.thumbPressed ? 0.0015 : 0);
    }
    this.stick.rotation.set(-0.35 * state.stick.y, -0.35 * state.stick.x, 0);
    (this.pressable.get('stick') as THREE.Object3D).position.z = state.thumb === 'stick' && state.thumbPressed ? -0.0075 : -0.009;

    // Fingers move smoothly towards their new pose
    const follow = 1 - Math.exp(-Math.max(0, dt) * 25);
    const onTrigger = state.triggerTouched || state.trigger > 0 ? 1 : 0;
    this.indexOn += (onTrigger - this.indexOn) * follow;
    this.indexPull += (state.trigger - this.indexPull) * follow;
    this.curls = this.curls.map((curl) => curl + (gripCurl(state.squeeze) - curl) * follow);
    // The trigger moves back when pulled
    this.triggerMesh.position.y = TRIGGER.y + CONTROLLER_LAYOUT.triggerTravel * this.indexPull;
    const tip = thumbTarget(state.thumb, state.thumbPressed);
    this.thumbTip = {
      x: this.thumbTip.x + (tip.x - this.thumbTip.x) * follow,
      y: this.thumbTip.y + (tip.y - this.thumbTip.y) * follow,
      z: this.thumbTip.z + (tip.z - this.thumbTip.z) * follow,
    };
    this.poseHand();
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    for (const texture of this.textures) texture.dispose();
    this.bones.dispose();
    this.joints.dispose();
  }

  /** Writes the finger bones and joints into the instanced meshes. */
  private poseHand(): void {
    let bone = 0;
    let joint = 0;
    const addJoint = (point: Vec3, radius: number) => {
      const p = mirrorFor(this.handedness, point);
      this.matrix.compose(this.from.set(p.x, p.y, p.z), this.quaternion.identity(), this.scale.setScalar(radius));
      this.joints.setMatrixAt(joint++, this.matrix);
    };
    const addBone = (a: Vec3, b: Vec3, radius: number) => {
      const pa = mirrorFor(this.handedness, a);
      const pb = mirrorFor(this.handedness, b);
      this.from.set(pa.x, pa.y, pa.z);
      this.to.set(pb.x, pb.y, pb.z);
      const length = this.from.distanceTo(this.to);
      const direction = this.to.clone().sub(this.from).normalize();
      this.quaternion.setFromUnitVectors(UP, direction);
      this.matrix.compose(this.from.add(this.to).multiplyScalar(0.5), this.quaternion, this.scale.set(radius, length, radius));
      this.bones.setMatrixAt(bone++, this.matrix);
    };
    FINGERS.forEach((finger, i) => {
      const plane = i === 0 ? indexJoints(this.indexOn, this.indexPull) : fingerJoints(finger, this.curls[i - 1]!);
      const points = plane.map((p) => ({ x: p.x, y: p.y, z: finger.z }));
      points.forEach((point, j) => addJoint(point, finger.thickness * (j === points.length - 1 ? 0.92 : 1)));
      for (let j = 0; j < points.length - 1; j++) addBone(points[j]!, points[j + 1]!, finger.thickness * 0.96);
    });
    const middle = thumbMiddle(this.thumbTip);
    addJoint(THUMB_BASE, 0.0105);
    addJoint(middle, 0.0095);
    addJoint(this.thumbTip, 0.0085);
    addBone(THUMB_BASE, middle, 0.01);
    addBone(middle, this.thumbTip, 0.009);
    this.bones.count = bone;
    this.joints.count = joint;
    this.bones.instanceMatrix.needsUpdate = true;
    this.joints.instanceMatrix.needsUpdate = true;
  }

  private material<T extends THREE.Material>(material: T): T {
    this.materials.push(material);
    return material;
  }

  private geometry<T extends THREE.BufferGeometry>(geometry: T): T {
    this.geometries.push(geometry);
    return geometry;
  }

  private mesh(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geometry(geometry), material);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  }

  /** Material of a button that lights up in the hand's colour when touched or pressed. */
  private glow(part: Part, base: string, color: string, map?: THREE.Texture): THREE.MeshStandardMaterial {
    const material = this.material(
      new THREE.MeshStandardMaterial({ color: base, roughness: 0.45, emissive: color, emissiveIntensity: 0, ...(map ? { map } : {}) }),
    );
    this.glowing.set(part, material);
    return material;
  }
}

/** Light round button face with a dark letter (or a coloured badge with a white letter). */
function letterTexture(letter: string, textures: THREE.Texture[], badge?: string): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = badge ?? '#d9dde3';
    context.beginPath();
    context.arc(32, 32, 32, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = badge ? '#ffffff' : '#1c1f23';
    context.font = '700 40px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(letter, 32, 35);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  textures.push(texture);
  return texture;
}

/** Dark rounded label: the button in the hand's colour, below it what it does. */
function labelTexture(title: string, text: string, color: string, textures: THREE.Texture[]): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = 'rgba(24, 28, 34, 0.9)';
    context.beginPath();
    context.roundRect(2, 2, 508, 124, 22);
    context.fill();
    context.strokeStyle = color;
    context.lineWidth = 4;
    context.stroke();
    context.fillStyle = color;
    context.font = '700 44px system-ui, sans-serif';
    context.fillText(title, 22, 54);
    context.fillStyle = '#f2f4f7';
    context.font = '34px system-ui, sans-serif';
    context.fillText(text, 22, 104, 470);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  textures.push(texture);
  return texture;
}
