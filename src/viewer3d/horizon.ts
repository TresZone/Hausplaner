import * as THREE from 'three';
import type { Bounds } from '../utils/geometry';
import { CM } from './meshBuilder';
import type { GroundGrid } from './terrainScene';

/** Just inside the edge of the ground (GROUND_EXTENT / 2), beyond every house of the neighbourhood (m). */
const RADIUS = 192;
/** Height of the ring relative to its radius. */
const HEIGHT = 0.16;
/** The ring reaches this far into the ground (m), so no sky shows between the ground and the hills. */
const DEPTH = 6;
const SEGMENTS = 192;

/**
 * Soft hills in the haze where the ground ends, drawn by a small shader: no photo, no light, no shadow. They
 * take the colour of the haze, so they belong to every time of day. Without them (switch in the settings) the
 * ground simply ends in the haze.
 *
 * On a slope the hills stand on the ground in every direction: lower where it falls away, higher where it rises.
 * Only the farthest ones never sink below the height of the house, where the distance is always seen.
 */
export class Horizon {
  private readonly ground = new THREE.Vector3();
  private readonly daylight = { value: 1 };
  private readonly haze = { value: new THREE.Color() };
  private readonly material = new THREE.ShaderMaterial({
    uniforms: { daylight: this.daylight, haze: this.haze, origin: { value: this.ground } },
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    vertexShader: `
      attribute float foot;
      varying vec3 world;
      varying float ground;
      void main() {
        ground = foot;
        vec4 p = modelMatrix * vec4(position, 1.);
        world = p.xyz;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `
      uniform vec3 origin, haze;
      uniform float daylight;
      varying vec3 world;
      varying float ground;
      // Whole waves around the circle, so the ring has no seam
      float hills(float turn, float seed) {
        return .5 + .5 * (.5 * sin(turn * 3. + seed) + .3 * sin(turn * 7. + seed * 2.3) + .2 * sin(turn * 13. + seed * 4.1));
      }
      float woods(float turn, float seed) {
        return abs(sin(turn * 61. + seed)) * .5 + abs(sin(turn * 97. + seed * 1.7)) * .3 + abs(sin(turn * 173.)) * .2;
      }
      void main() {
        vec3 delta = world - origin;
        float turn = atan(delta.z, delta.x), h = (delta.y - ground) / ${RADIUS.toFixed(1)}, soft = fwidth(h) * 1.2 + .0006;
        vec3 green = mix(vec3(.004, .006, .008), vec3(.1, .15, .075), daylight);
        float far = max(.042 + .036 * hills(turn, 1.3), .006 + .014 * hills(turn, 1.3) - ground / ${RADIUS.toFixed(1)});
        float middle = .022 + .028 * hills(turn, 4.2);
        float near = .007 + .019 * hills(turn, 2.6) + .0035 * woods(turn, 2.);
        vec3 air = haze * mix(.22, .92, daylight);
        vec3 color = mix(green, air, .82);
        color = mix(color, mix(green, air, .6), smoothstep(middle + soft, middle - soft, h));
        color = mix(color, mix(green, air, .36), smoothstep(near + soft, near - soft, h));
        float alpha = smoothstep(far + soft, far - soft, h);
        // Seen from far above or outside, the ring would stand there like a wall
        alpha *= 1. - smoothstep(.35, .7, length(cameraPosition - origin) / ${RADIUS.toFixed(1)});
        gl_FragColor = vec4(color, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  private mesh?: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  private grid: GroundGrid | null | undefined;

  /** `grid`: the drawn terrain the hills stand on; null on flat ground. */
  update(scene: THREE.Scene, bounds: Bounds, active: boolean, day: number, haze: THREE.Color, grid: GroundGrid | null = null): void {
    this.daylight.value = day;
    this.haze.value.copy(haze);
    if (!active) {
      if (this.mesh) this.mesh.visible = false;
      return;
    }
    const x = (bounds.minX + bounds.maxX) * 0.005;
    const z = (bounds.minY + bounds.maxY) * 0.005;
    if (!this.mesh) {
      this.mesh = new THREE.Mesh(new THREE.CylinderGeometry(RADIUS, RADIUS, 1, SEGMENTS, 1, true), this.material);
      this.mesh.name = 'horizon';
      this.mesh.renderOrder = -10;
      scene.add(this.mesh);
    }
    if (this.grid !== grid || this.ground.x !== x || this.ground.z !== z) {
      this.grid = grid;
      this.ground.set(x, 0, z);
      this.mesh.position.copy(this.ground);
      this.stand(this.mesh.geometry);
    }
    this.mesh.visible = true;
  }

  /** Puts the ring onto the ground: every corner knows the height of the ground there (m). */
  private stand(ring: THREE.CylinderGeometry): void {
    const position = ring.getAttribute('position');
    const uv = ring.getAttribute('uv');
    const feet = new Float32Array(position.count);
    for (let i = 0; i < position.count; i++) {
      const spot = { x: (position.getX(i) + this.ground.x) / CM, y: (position.getZ(i) + this.ground.z) / CM };
      const foot = this.grid ? this.grid.heightAt(spot) * CM : 0;
      feet[i] = foot;
      position.setY(i, uv.getY(i) > 0.5 ? Math.max(foot, 0) + RADIUS * HEIGHT : foot - DEPTH);
    }
    position.needsUpdate = true;
    ring.setAttribute('foot', new THREE.BufferAttribute(feet, 1));
    ring.computeBoundingSphere();
  }

  dispose(): void {
    this.mesh?.removeFromParent();
    this.mesh?.geometry.dispose();
    this.material.dispose();
  }
}
