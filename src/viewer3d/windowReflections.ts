import * as THREE from 'three';
import type { Floor } from '../model/types';
import { TERRACE_FRAME_WIDTH } from '../catalog/doors';
import { createReflector, type MirrorFace } from './mirrors';
import { CM } from './meshBuilder';

// Group all fixed panes along each wall. A single reflected view serves the
// whole run and only one of the two faces can ever face the camera.
export function windowReflections(floor: Floor): THREE.Group {
  const group = new THREE.Group();
  group.name = 'window-reflections';
  for (const wall of floor.walls) {
    const windows = floor.openings.filter((o) => o.wallId === wall.id && o.kind === 'window');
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
        }))
        .filter((f) => f.w > 0 && f.h > 0);
      if (!faces.length) continue;
      const pane = createReflector(faces[0]!, faces.slice(1));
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
