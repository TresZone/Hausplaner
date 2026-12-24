import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { Bounds } from '../utils/geometry';
import { type Daylight, MAX_SUN_INTENSITY, daylightAt } from './daylight';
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
const ENVIRONMENT_STRENGTH = 0.35;

/**
 * Daylight look of the realistic view. Less even fill light and a stronger sun give the house real
 * light and shadow sides; the fill light is slightly blue from above (sky) and warm-green from below
 * (light bounced off the garden), so shaded sides look cool and sunny sides warm, as outdoors.
 */
const SUN_STRENGTH = 4;
const FILL_SKY_COLOR = '#c3d6ee';
const FILL_GROUND_COLOR = '#8a8467';
/** Fill light at night and the part added at full daylight. */
const FILL_NIGHT = 0.12;
const FILL_DAY = 0.6;
/** Image brightness of the realistic view by day and at night (the night look stays as it was). */
const EXPOSURE_DAY = 1.05;
const EXPOSURE_NIGHT = 1;
/** Neutral fill light at night (as before); by day it takes the sky and garden colors above. */
const FILL_NIGHT_COLOR = new THREE.Color('#f4f1ec');
const FILL_NIGHT_GROUND_COLOR = new THREE.Color('#8c7f6c');

/** Haze in the distance: the far garden fades into the sky, which gives the picture depth. */
const HAZE_NEAR = 35; // m
const HAZE_FAR = 320; // m
const HAZE_DAY = new THREE.Color('#c9d8e6');
const HAZE_DUSK = new THREE.Color('#d9b9a0');
const HAZE_NIGHT = new THREE.Color('#0d1218');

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
  private readonly haze = new THREE.Fog('#c9d8e6', HAZE_NEAR, HAZE_FAR);
  /** Colour of the haze in the distance at this time of day. */
  readonly hazeColor = this.haze.color;
  private readonly sky = new Sky();
  private readonly pmrem: THREE.PMREMGenerator;
  private environment: THREE.WebGLRenderTarget | null = null;
  private mode: RenderMode = 'planning';
  private theme: 'light' | 'dark' = 'light';
  private radius = 10;
  private center = new THREE.Vector3();
  private environmentDirty = true;
  current: Daylight = daylightAt(180, 45);

  /** Exposure for the tone mapping of the realistic view at the current time of day. */
  get exposure(): number {
    return THREE.MathUtils.lerp(EXPOSURE_NIGHT, EXPOSURE_DAY, this.current.daylight);
  }

  constructor(
    private readonly scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    private readonly groundMaterial: THREE.MeshStandardMaterial,
  ) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sun.castShadow = true;
    // The sun also sees the invisible shadow hull of walls, floors and ceilings (see sceneBuilder)
    this.sun.shadow.camera.layers.enable(SHADOW_HULL_LAYER);
    // Drawn when something changes, not whenever a lamp's shadow is (see Viewer3D.draw)
    this.sun.shadow.autoUpdate = false;
    this.sun.shadow.needsUpdate = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = SUN_MIN_NORMAL_BIAS;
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

  /** `sun`: where it stands over the plan (see model/sun.ts). */
  configure(mode: RenderMode, sun: { readonly bearing: number; readonly elevation: number }, theme: 'light' | 'dark'): void {
    if (mode !== this.mode) this.environmentDirty = true;
    this.mode = mode;
    this.theme = theme;
    this.current = daylightAt(sun.bearing, sun.elevation);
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

  /**
   * The graphics context was lost and restored: the environment map only lived on the graphics chip, so it
   * is created again on the next realistic frame.
   */
  resetEnvironment(): void {
    this.environment?.dispose();
    this.environment = null;
    this.environmentDirty = true;
    if (this.scene.environment) this.scene.environment = null;
  }

  /**
   * Keeps the sun's normal bias in step with the size of its shadow-map texels (house size, map size and
   * softness change it): enough that a sunlit door leaf or drawer front never shadows itself.
   */
  updateSunShadowBias(): void {
    const shadow = this.sun.shadow;
    shadow.normalBias = sunShadowNormalBias(this.radius, shadow.mapSize.x, shadow.radius);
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
    this.updateSunShadowBias();

    if (realistic) {
      this.sun.color.copy(light.sunColor);
      this.sun.intensity = light.sunIntensity * (SUN_STRENGTH / MAX_SUN_INTENSITY);
      this.sun.visible = light.sunIntensity > 0.01;
      // Soft, slightly warm fill light: stands in for the daylight bouncing around inside the rooms
      this.hemisphere.intensity = FILL_NIGHT + FILL_DAY * light.daylight;
      this.hemisphere.color.copy(FILL_NIGHT_COLOR).lerp(new THREE.Color(FILL_SKY_COLOR), light.daylight);
      this.hemisphere.groundColor.copy(FILL_NIGHT_GROUND_COLOR).lerp(new THREE.Color(FILL_GROUND_COLOR), light.daylight);
      // Haze: bluish by day, warm at sunrise and sunset, dark at night
      const low = 1 - THREE.MathUtils.clamp(light.elevation / 20, 0, 1);
      this.haze.color.copy(HAZE_DAY).lerp(HAZE_DUSK, low * light.daylight).lerp(HAZE_NIGHT, 1 - light.daylight);
      this.scene.fog = this.haze;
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
      this.scene.fog = null;
      this.environmentDirty = true;
      this.groundMaterial.color.set(colors.ground);
    }
  }
}

/** Smallest normal bias (m) of the sun's shadow; the shadow hull's cap above the walls must stay below it. */
export const SUN_MIN_NORMAL_BIAS = 0.02;

/**
 * Normal bias (m) of the sun's shadow map that spans 2 × `radius` meters with `mapSize` texels, softened
 * over `softness` texels. The soft-shadow samples reach about softness + 1 texels to the side; on a thin
 * board that the sun lights at a flat angle, samples farther than its thickness plus the bias land on its
 * own back side and draw faint stepped bands. So the bias grows with the reach of the samples.
 */
export function sunShadowNormalBias(radius: number, mapSize: number, softness: number): number {
  const texel = (2 * radius) / Math.max(mapSize, 1);
  const reach = (Math.max(softness, 1) + 1) * texel;
  return Math.min(0.05, Math.max(SUN_MIN_NORMAL_BIAS, reach * 0.6));
}
