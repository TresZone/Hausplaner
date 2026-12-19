import * as THREE from 'three';
import type { Floor } from '../model/types';
import { windowPanes } from '../catalog/windows';
import { glazingUpdates, sashId, SWING_START } from './windowMotion';
import { doorSides, TERRACE_FRAME_WIDTH } from '../catalog/doors';
import { createReflector, type MirrorFace } from './mirrors';
import { CM } from './meshBuilder';

// Group all panes in the plane of a wall. A single reflected view serves the
// whole run and only one of the two faces can ever face the camera.
export function windowReflections(floor: Floor): THREE.Group {
  const group = new THREE.Group();
  group.name = 'window-reflections';
  for (const wall of floor.walls) {
    const windows = floor.openings.filter(o => o.wallId === wall.id && o.kind === 'window'
      && o.width > 2 * TERRACE_FRAME_WIDTH && o.height > 2 * TERRACE_FRAME_WIDTH);
    if (!windows.length) continue;
    const dx = wall.end.x - wall.start.x,
      dz = wall.end.y - wall.start.y;
    const angle = Math.atan2(-dz, dx);
    for (const sign of [1, -1]) {
      const faces: MirrorFace[] = windows
        .map((o) => ({
          shape: 'rect' as const,
          x: sign * o.offset,
          y: 0.6,
          z: o.sillHeight + o.height / 2,
          w: o.width - 2 * TERRACE_FRAME_WIDTH,
          h: o.height - 2 * TERRACE_FRAME_WIDTH,
        }));
      const pane = createReflector(faces[0]!, faces.slice(1));
      // Keep one planar reflection per wall. Clip its individual quads to
      // the glass that remains in the wall when a casement swings inward.
      const pos = pane.geometry.getAttribute('position');
      const quads = windows.map((o, i) => {
        const sides = doorSides(wall, o, floor.rooms);
        const direction = sign * (sides.right && !sides.left ? -1 : 1);
        const parts = windowPanes(o);
        const ids = parts.map(p => p.opens ? sashId(o.id, p.side) : null);
        const lo = pos.getX(i * 4), hi = pos.getX(i * 4 + 1);
        return { lo, hi, left: ids[direction === 1 ? 0 : ids.length - 1],
          right: ids[direction === 1 ? ids.length - 1 : 0], mask: 0 };
      });
      glazingUpdates.set(pane, states => {
        let anyGlass = false;
        quads.forEach((q, i) => {
          const left = !!q.left && states.angle(q.left) > SWING_START;
          const right = !!q.right && states.angle(q.right) > SWING_START;
          anyGlass ||= !left || !right;
          const mask = Number(left) + 2 * Number(right);
          if (mask === q.mask) return;
          q.mask = mask;
          const center = (q.lo + q.hi) / 2;
          for (const j of [4 * i, 4 * i + 2]) {
            pos.setX(j, left ? center : q.lo);
            pos.setX(j + 1, right ? center : q.hi);
          }
          pos.needsUpdate = true;
          pane.geometry.boundingSphere = null;
        });
        pane.userData.emptyGlazing = !anyGlass;
      });
      pane.name = 'glazing';
      pane.rotation.y = angle + (sign === 1 ? 0 : Math.PI);
      pane.position.applyQuaternion(pane.quaternion);
      pane.position.x += wall.start.x * CM;
      pane.position.z += wall.start.y * CM;
      pane.userData.glazing = true;
      pane.renderOrder = 1;
      const m = pane.material as THREE.ShaderMaterial;
      m.transparent = true;
      m.depthWrite = false;
      m.uniforms['daylight'] = { value: 0 };
      m.fragmentShader = `
        uniform sampler2D tDiffuse;
        uniform float daylight;
        varying vec4 vUv;
        void main(){
          vec3 room=texture2D(tDiffuse,vUv.xy/max(vUv.w,.001)).rgb;
          gl_FragColor=vec4(clamp(room,vec3(0.),vec3(4.)),mix(.19,.048,daylight));
        }`;
      group.add(pane);
    }
  }
  return group;
}
