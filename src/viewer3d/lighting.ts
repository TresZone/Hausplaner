import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { Bounds } from '../utils/geometry';
import { type Daylight, daylightAt } from './daylight';
import { CM } from './meshBuilder';
import type { RenderMode } from './renderSettings';
import { SHADOW_HULL_LAYER } from './sceneBuilder';

const THEME_COLORS = {
  light: { sky: '#dde8f1', ground: '#9fb38a' },
  dark: { sky: '#1a2029', ground: '#3d4a37' },
} as const;

/** Brightness of the visible sky (1 = shader default). */
const SKY_BRIGHTNESS = 0.4;

/** Strength of the environment light at full daylight (it adds to sun and fill light). */
const ENVIRONMENT_STRENGTH = 0.45;

/** The old fixed lighting of the "Planung" view: sun from the back left, constant brightness. */
const PLANNING_SUN_DIRECTION = new THREE.Vector3(-0.6, 1.4, -0.9).normalize();

/**
 * Sun, sky light and background.
 * "Planung": the plain, fixed lighting with a flat background color.
 * "Realistisch": physical sky (atmosphere shader) with the sun at the position of the chosen time,
 * plus a neutral environment map that gives soft light and reflections in all materials.
 */
export class SceneLighting {
  readonly sun = new THREE.DirectionalLight('#fff4e0', 2.4);
  private readonly hemisphere = new THREE.HemisphereLight('#ffffff', '#a89f8c', 1.6);
  private readonly sky = new Sky();
  private readonly pmrem: THREE.PMREMGenerator;
  private environment: THREE.WebGLRenderTarget | null = null;
  private mode: RenderMode = 'planning';
  private hours = 14;
  private theme: 'light' | 'dark' = 'light';
  private radius = 10;
  private center = new THREE.Vector3();
  private environmentDirty = true;
  current: Daylight = daylightAt(14);

  constructor(
    private readonly scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    private readonly groundMaterial: THREE.MeshStandardMaterial,
  ) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sun.castShadow = true;
    // The sun also sees the invisible shadow hull of walls, floors and ceilings (see sceneBuilder)
    this.sun.shadow.camera.layers.enable(SHADOW_HULL_LAYER);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    scene.add(this.hemisphere, this.sun, this.sun.target);
    this.sky.scale.setScalar(900);
    // The atmosphere shader is tuned for a darker exposure; scale it down so the sky seen through
    // windows and doors is bright but not glaring
    this.sky.material.fragmentShader = this.sky.material.fragmentShader.replace(
      'gl_FragColor = vec4( texColor, 1.0 );',
      `gl_FragColor = vec4( texColor * ${SKY_BRIGHTNESS.toFixed(2)}, 1.0 );`,
    );
    this.sky.name = 'sky';
    const uniforms = this.sky.material.uniforms;
    uniforms['turbidity']!.value = 4;
    uniforms['mieCoefficient']!.value = 0.004;
    uniforms['mieDirectionalG']!.value = 0.8;
    scene.background = new THREE.Color();
  }

  configure(mode: RenderMode, hours: number, theme: 'light' | 'dark'): void {
    if (mode !== this.mode || Math.abs(hours - this.hours) > 1e-6) this.environmentDirty = true;
    this.mode = mode;
    this.hours = hours;
    this.theme = theme;
    this.current = daylightAt(hours);
    this.apply();
  }

  /** Sizes the shadow area to the house (call after the model changed). */
  fitTo(bounds: Bounds): void {
    this.center.set(((bounds.minX + bounds.maxX) / 2) * CM, 0, ((bounds.minY + bounds.maxY) / 2) * CM);
    this.radius = Math.max((bounds.maxX - bounds.minX) * CM, (bounds.maxY - bounds.minY) * CM, 6) * 0.75 + 4;
    this.apply();
  }

  /**
   * Creates the environment map on first use in the realistic view. It is a neutral studio-like
   * surrounding (bright panels on grey) rather than the blue sky: inside rooms the light should
   * look like daylight bounced off white walls, not like open sky. Its strength follows the daylight.
   */
  updateEnvironment(): void {
    if (this.mode !== 'realistic' || !this.environmentDirty) return;
    this.environmentDirty = false;
    if (!this.environment) {
      const room = new RoomEnvironment();
      this.environment = this.pmrem.fromScene(room, 0.04);
      room.dispose();
    }
    this.scene.environment = this.environment.texture;
  }

  dispose(): void {
    this.environment?.dispose();
    this.pmrem.dispose();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
  }

  private apply(): void {
    const realistic = this.mode === 'realistic';
    const light = this.current;
    const direction = realistic ? light.direction : PLANNING_SUN_DIRECTION;
    // Keep the sun a little above the horizon for shadows; at night it is switched off anyway
    const shadowDirection = direction.clone().setY(Math.max(direction.y, 0.08)).normalize();
    this.sun.target.position.copy(this.center);
    this.sun.position.copy(this.center).addScaledVector(shadowDirection, this.radius * 2);
    const shadow = this.sun.shadow.camera;
    shadow.left = -this.radius;
    shadow.right = this.radius;
    shadow.top = this.radius;
    shadow.bottom = -this.radius;
    shadow.near = 0.5;
    shadow.far = this.radius * 4.5;
    shadow.updateProjectionMatrix();

    if (realistic) {
      this.sun.color.copy(light.sunColor);
      this.sun.intensity = light.sunIntensity;
      this.sun.visible = light.sunIntensity > 0.01;
      // Soft, slightly warm fill light: stands in for the daylight bouncing around inside the rooms
      this.hemisphere.intensity = 0.12 + 1.0 * light.daylight;
      this.hemisphere.color.set('#f4f1ec');
      this.hemisphere.groundColor.set('#8c7f6c');
      const uniforms = this.sky.material.uniforms;
      uniforms['sunPosition']!.value.copy(light.direction);
      uniforms['rayleigh']!.value = 1 + 2 * (1 - THREE.MathUtils.clamp(light.elevation / 25, 0, 1));
      if (!this.sky.parent) this.scene.add(this.sky);
      this.scene.background = null;
      this.scene.environmentIntensity = ENVIRONMENT_STRENGTH * (0.05 + 0.95 * light.daylight);
      this.groundMaterial.color.set('#ffffff');
    } else {
      const colors = THEME_COLORS[this.theme];
      this.sun.color.set('#fff4e0');
      this.sun.intensity = 2.4;
      this.sun.visible = true;
      this.hemisphere.intensity = 1.6;
      this.hemisphere.color.set('#ffffff');
      this.hemisphere.groundColor.set('#a89f8c');
      if (this.sky.parent) this.scene.remove(this.sky);
      this.scene.background = new THREE.Color(colors.sky);
      this.scene.environment = null;
      this.environmentDirty = true;
      this.groundMaterial.color.set(colors.ground);
    }
  }
}
