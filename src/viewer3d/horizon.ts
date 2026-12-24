import * as THREE from 'three';
import type { Bounds } from '../utils/geometry';

/** Just inside the edge of the ground (GROUND_EXTENT / 2), beyond every house of the neighbourhood (m). */
const RADIUS = 192;
/** Height of the ring relative to its radius. */
const HEIGHT = 0.16;

/**
 * Soft hills in the haze where the ground ends, drawn by a small shader: no photo, no light, no shadow. They
 * take the colour of the haze, so they belong to every time of day. Without them (switch in the settings) the
 * ground simply ends in the haze.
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
      varying vec3 world;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.);
        world = p.xyz;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `
      uniform vec3 origin, haze;
      uniform float daylight;
      varying vec3 world;
      // Whole waves around the circle, so the ring has no seam
      float hills(float turn, float seed) {
        return .5 + .5 * (.5 * sin(turn * 3. + seed) + .3 * sin(turn * 7. + seed * 2.3) + .2 * sin(turn * 13. + seed * 4.1));
      }
      float woods(float turn, float seed) {
        return abs(sin(turn * 61. + seed)) * .5 + abs(sin(turn * 97. + seed * 1.7)) * .3 + abs(sin(turn * 173.)) * .2;
      }
      void main() {
        vec3 delta = world - origin;
        float turn = atan(delta.z, delta.x), h = delta.y / ${RADIUS.toFixed(1)}, soft = fwidth(h) * 1.2 + .0006;
        vec3 green = mix(vec3(.004, .006, .008), vec3(.1, .15, .075), daylight);
        float far = .042 + .036 * hills(turn, 1.3);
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

  update(scene: THREE.Scene, bounds: Bounds, active: boolean, day: number, haze: THREE.Color): void {
    this.daylight.value = day;
    this.haze.value.copy(haze);
    if (!active) {
      if (this.mesh) this.mesh.visible = false;
      return;
    }
    if (!this.mesh) {
      const ring = new THREE.CylinderGeometry(RADIUS, RADIUS, RADIUS * HEIGHT, 96, 1, true).translate(0, RADIUS * (HEIGHT / 2 - 0.02), 0);
      this.mesh = new THREE.Mesh(ring, this.material);
      this.mesh.name = 'horizon';
      this.mesh.renderOrder = -10;
      scene.add(this.mesh);
    }
    this.ground.set((bounds.minX + bounds.maxX) * 0.005, 0, (bounds.minY + bounds.maxY) * 0.005);
    this.mesh.position.copy(this.ground);
    this.mesh.visible = true;
  }

  dispose(): void {
    this.mesh?.removeFromParent();
    this.mesh?.geometry.dispose();
    this.material.dispose();
  }
}
