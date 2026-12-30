import * as THREE from 'three';
import type { Floor } from '../model/types';
import { windowPanes } from '../catalog/windows';
import { glazingUpdates, sashId, SWING_START } from './windowMotion';
import { doorSides, TERRACE_FRAME_WIDTH } from '../catalog/doors';
import { createReflector, glassState, type GlassFace, type GlassState, type MirrorFace } from './mirrors';
import { CM } from './meshBuilder';

const VERTEX_SHADER = `
  uniform mat4 textureMatrix;
  varying vec4 vUv;
  varying vec3 vEye;
  varying vec3 vFacing;
  void main(){
    vUv=textureMatrix*vec4(position,1.);
    vec4 eye=modelViewMatrix*vec4(position,1.);
    vEye=eye.xyz;
    vFacing=normalMatrix*vec3(0.,0.,1.);
    gl_Position=projectionMatrix*eye;
  }`;

// The five samples lie less than a pixel apart: they smooth the edges in the reflection, which has no
// multisampling of its own. Glass reflects more the flatter the eye looks at it.
const FRAGMENT_SHADER = `
  uniform sampler2D tDiffuse;
  uniform float daylight;
  uniform float strength;
  uniform vec2 texel;
  uniform vec4 drawn;
  varying vec4 vUv;
  varying vec3 vEye;
  varying vec3 vFacing;
  vec3 room(vec2 at){ return clamp(texture2D(tDiffuse,clamp(at,drawn.xy,drawn.zw)).rgb,vec3(0.),vec3(4.)); }
  void main(){
    vec2 at=vUv.xy/max(vUv.w,.001);
    vec2 a=texel*vec2(.7,.3);
    vec2 b=texel*vec2(-.3,.7);
    vec3 color=room(at)*.28+(room(at+a)+room(at-a)+room(at+b)+room(at-b))*.18;
    float grazing=1.-abs(dot(normalize(vEye),normalize(vFacing)));
    float share=mix(.19,.048,daylight)*(1.+2.*pow(grazing,4.));
    gl_FragColor=vec4(color,share*strength);
  }`;

function glassPane(faces: readonly MirrorFace[], angle: number, start: { readonly x: number; readonly y: number }, state: GlassState) {
  const pane = createReflector(faces[0]!, faces.slice(1));
  pane.name = 'glazing';
  pane.rotation.y = angle;
  pane.position.applyQuaternion(pane.quaternion);
  pane.position.x += start.x * CM;
  pane.position.z += start.y * CM;
  pane.userData.glazing = true;
  pane.userData.glass = state;
  pane.renderOrder = 1;
  const material = pane.material as THREE.ShaderMaterial;
  material.transparent = true;
  material.depthWrite = false;
  material.uniforms['daylight'] = { value: 0 };
  material.uniforms['strength'] = { value: 0 };
  material.uniforms['texel'] = { value: new THREE.Vector2() };
  material.uniforms['drawn'] = { value: new THREE.Vector4(0, 0, 1, 1) };
  material.vertexShader = VERTEX_SHADER;
  material.fragmentShader = FRAGMENT_SHADER;
  return pane;
}

/** Sets which part of a window (between `lo` and `hi`) still has its glass in the plane of the wall. */
function setGlass(pane: THREE.Mesh, index: number, lo: number, hi: number): void {
  const position = pane.geometry.getAttribute('position');
  for (const row of [4 * index, 4 * index + 2]) {
    position.setX(row, lo);
    position.setX(row + 1, hi);
  }
  position.needsUpdate = true;
  pane.geometry.boundingSphere = null;
  const face = (pane.userData.faces as GlassFace[])[index]!;
  face.x = (lo + hi) / 2;
  face.w = hi - lo;
}

/**
 * Reflections in the window glass. All closed windows of a wall share one reflected view, and only one of
 * the two faces can ever face the camera. A casement that swings open leaves the plane of its wall: its
 * glass then gets a reflection of its own that turns with it.
 */
export function windowReflections(floor: Floor): THREE.Group {
  const group = new THREE.Group();
  group.name = 'window-reflections';
  for (const wall of floor.walls) {
    const windows = floor.openings.filter(o => o.wallId === wall.id && o.kind === 'window'
      && o.width > 2 * TERRACE_FRAME_WIDTH && o.height > 2 * TERRACE_FRAME_WIDTH);
    if (!windows.length) continue;
    const wallAngle = Math.atan2(-(wall.end.y - wall.start.y), wall.end.x - wall.start.x);
    for (const sign of [1, -1]) {
      const angle = wallAngle + (sign === 1 ? 0 : Math.PI);
      const faces = windows.map((o): MirrorFace => ({
        shape: 'rect',
        x: sign * o.offset,
        y: 0.6,
        z: o.sillHeight + o.height / 2,
        w: o.width - 2 * TERRACE_FRAME_WIDTH,
        h: o.height - 2 * TERRACE_FRAME_WIDTH,
      }));
      const state = glassState();
      const pane = glassPane(faces, angle, wall.start, state);
      group.add(pane);
      const casements = windows.map((o, i) => {
        const sides = doorSides(wall, o, floor.rooms);
        const direction = sign * (sides.right && !sides.left ? -1 : 1);
        const parts = windowPanes(o);
        // In the order of the pane's own x axis
        const ordered = direction === 1 ? parts : [...parts].reverse();
        const face = faces[i]!;
        const width = face.w / parts.length;
        const { x, w } = (pane.userData.faces as GlassFace[])[i]!;
        const lo = x - w / 2, hi = x + w / 2;
        const leaves = ordered.flatMap((part, k) => {
          if (!part.opens) return [];
          const leaf = glassPane([{ ...face, x: face.x + (k - (parts.length - 1) / 2) * width, w: width }], angle, wall.start, glassState());
          leaf.name = 'glazing-leaf';
          leaf.updateMatrix();
          leaf.matrixAutoUpdate = false;
          leaf.userData.emptyGlazing = true;
          group.add(leaf);
          return [{ id: sashId(o.id, part.side), leaf, rest: leaf.matrix.clone(), first: k === 0, last: k === parts.length - 1 }];
        });
        return { lo, hi, leaves, mask: 0 };
      });
      glazingUpdates.set(pane, (states, swing) => {
        let anyGlass = false;
        casements.forEach((window, i) => {
          let left = false, right = false, mask = 0;
          window.leaves.forEach(({ id, leaf, rest, first, last }, k) => {
            const open = states.angle(id) > SWING_START;
            const leafState = leaf.userData.glass as GlassState;
            // Whichever pane takes over continues at the strength of the other one
            if (open && leaf.userData.emptyGlazing) Object.assign(leafState, state);
            else if (!open && !leaf.userData.emptyGlazing && leafState.fade > state.fade) Object.assign(state, leafState);
            leaf.userData.emptyGlazing = !open;
            if (!open) return;
            const turned = swing(id);
            if (turned) leaf.matrix.multiplyMatrices(turned, rest);
            leaf.matrixWorldNeedsUpdate = true;
            left ||= first;
            right ||= last;
            mask += 1 << k;
          });
          anyGlass ||= !left || !right;
          if (mask === window.mask) return;
          window.mask = mask;
          const center = (window.lo + window.hi) / 2;
          setGlass(pane, i, left ? center : window.lo, right ? center : window.hi);
        });
        pane.userData.emptyGlazing = !anyGlass;
      });
    }
  }
  return group;
}
