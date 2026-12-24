import * as THREE from 'three';
import type { Vec2 } from '../model/types';
import { boundsOf, clipToHalfPlane, pointInPolygon, projectOnSegment } from '../utils/geometry';
import { noiseCode } from './fire';
import { sceneClock } from './liveScenery';
import { CM } from './meshBuilder';

/**
 * Water in ponds and pools. The surface is one flat mesh; everything that makes it look like water is worked
 * out for each pixel: small moving waves, the sky and a dark line of trees mirrored in them, and below the
 * surface a bottom that sinks away from the shore and disappears in the depth. It needs no second picture of
 * the scene, so phones can afford it.
 */

/** Water is seen to move from this far away (m). */
export const WATER_WITHIN = 18;

const surface = /* glsl */ `
uniform float time;
varying vec3 waterAt;
varying vec2 waterBasin; // distance to the shore (m), 1 = pool
${noiseCode}
/** Noise with its slope: x = height, yz = slope. */
vec3 ripple(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6. - 15.) + 10.), du = 30. * f * f * (f * (f - 2.) + 1.);
  float a = hash21(i), b = hash21(i + vec2(1., 0.)), c = hash21(i + vec2(0., 1.)), d = hash21(i + vec2(1., 1.));
  return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y,
    du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
}
vec2 waveSlope(vec2 p, float far) {
  // A light breeze: long waves, short ones across, and fine ones that fade out with the distance
  vec2 slope = ripple(p * 1.3 + vec2(time * .23, time * .11)).yz * .05;
  slope += ripple(p.yx * vec2(3.1, -2.7) + vec2(-time * .37, time * .29)).zy * vec2(1., -1.) * .042;
  slope += ripple(p * 7.3 + vec2(time * .55, -time * .63)).yz * .03 * smoothstep(14., 3., far);
  return slope;
}
vec3 pondBottom(vec2 p) {
  float wide = noise2(p * 2.3), stones = noise2(p * 21.), fine = noise2(p * 63.);
  vec3 ground = mix(vec3(.2, .165, .105), vec3(.1, .115, .055), smoothstep(.3, .75, wide));
  return ground * (.55 + .55 * smoothstep(.2, .8, stones) + .3 * fine);
}
vec3 poolBottom(vec2 p) {
  vec2 tile = abs(fract(p * 5.) - .5);
  float joint = smoothstep(.5, .46, max(tile.x, tile.y));
  return mix(vec3(.2, .36, .42), vec3(.08, .3, .42) * (.88 + .2 * hash21(floor(p * 5.))), joint);
}
`;

/** Colour below the surface: the bottom seen through the bent line of sight, dimmed by the water above it. */
const depths = /* glsl */ `
  vec3 waterEye = cameraPosition - waterAt;
  float waterFar = length(waterEye);
  waterEye /= waterFar;
  vec2 waterTilt = waveSlope(waterAt.xz, waterFar);
  vec3 waterNormal = normalize(vec3(-waterTilt.x, 1., -waterTilt.y));
  vec3 bent = refract(-waterEye, waterNormal, .752);
  float pool = waterBasin.y;
  float waterDepth = mix(.95 * smoothstep(.02, 1.25, waterBasin.x) + .02, 1.25 * smoothstep(-.12, .1, waterBasin.x), pool);
  vec2 bottomAt = waterAt.xz + bent.xz / max(.35, -bent.y) * waterDepth;
  vec3 bottom = pool > .5 ? poolBottom(bottomAt) : pondBottom(bottomAt);
  // Sunlight gathered by the waves dances on shallow ground
  float net = abs(noise2(bottomAt * 5.5 + time * .4) - noise2(bottomAt.yx * 5.1 - time * .33));
  bottom *= 1. + (1. - smoothstep(.0, .16, net)) * .7 * exp(-waterDepth * 1.4);
  float way = waterDepth * (1. + 1. / max(.35, -bent.y));
  vec3 clear_ = exp(-way * mix(vec3(2.1, 1.05, 1.35), vec3(.75, .16, .1), pool));
  diffuseColor.rgb = bottom * clear_ + mix(vec3(.012, .034, .027), vec3(.015, .17, .26), pool) * (1. - clear_);
`;

/** What the surface mirrors: open sky above, a dark hem of trees and hedges at the horizon. */
const mirrored = /* glsl */ `
  {
    vec3 up = reflect(-waterEye, waterNormal);
    float hem = smoothstep(.05, .3, up.y + .1 * (noise2(vec2(atan(up.x, up.z) * 9., 1.)) - .5));
    vec3 light = vec3(.6);
    #if NUM_HEMI_LIGHTS > 0
      light = hemisphereLights[0].skyColor;
      // The night sky is darker than the little light that fills the scene at night
      light *= mix(.4, 1., smoothstep(.05, .5, light.g));
    #endif
    vec3 sky = mix(vec3(.62, .72, .8), vec3(.2, .4, .72), smoothstep(.1, .85, up.y));
    float shine = .02 + .98 * pow(1. - clamp(dot(waterEye, waterNormal), 0., 1.), 5.);
    reflectedLight.indirectSpecular = light * mix(vec3(.05, .075, .035), sky, hem) * shine * 1.15;
    reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(6.));
  }
`;

/** One material for all water; the mesh says where the shore is (see waterGeometry). */
export function waterMaterial(): THREE.MeshStandardMaterial {
  const clock = sceneClock();
  const material = new THREE.MeshStandardMaterial({ color: '#2d5a5e', roughness: 0.09, metalness: 0 });
  material.name = 'water';
  // Lies in the garden: light from the rooms must not end up on it (see RoomLight.attach)
  material.userData.outdoor = true;
  material.userData.clock = clock;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.time = clock;
    shader.vertexShader = 'attribute vec2 basin;\nvarying vec3 waterAt;\nvarying vec2 waterBasin;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 waterPlace = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        waterPlace = instanceMatrix * waterPlace;
      #endif
      waterAt = (modelMatrix * waterPlace).xyz;
      waterBasin = basin;`,
    );
    shader.fragmentShader = surface + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>\n${depths}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(waterNormal, 0.)).xyz);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${mirrored}`);
  };
  material.customProgramCacheKey = () => 'water';
  return material;
}

/** Most cells along one side of a surface: a lake does not need finer steps than a pond. */
const MOST_CELLS = 36;
const CELL = 25;

/**
 * Water surface inside `outline` (cm). Its corners know their distance to the shore, so it is divided into
 * cells that are fine enough for that; `height` gives the level (cm).
 */
export function waterGeometry(outline: readonly Vec2[], pool: boolean, height: (p: Vec2) => number): THREE.BufferGeometry {
  const bounds = boundsOf(outline)!;
  const cell = Math.max(CELL, Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) / MOST_CELLS);
  const position: number[] = [], basin: number[] = [];
  const shore = (p: Vec2) => {
    let nearest = Infinity;
    for (let i = 0; i < outline.length; i++) nearest = Math.min(nearest, projectOnSegment(p, outline[i]!, outline[(i + 1) % outline.length]!).distance);
    return nearest;
  };
  const known = new Map<string, number>();
  const push = (p: Vec2) => {
    const key = `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
    let distance = known.get(key);
    if (distance === undefined) known.set(key, (distance = shore(p)));
    position.push(p.x * CM, height(p) * CM, p.y * CM);
    basin.push(distance * CM, pool ? 1 : 0);
  };
  for (let x = bounds.minX; x < bounds.maxX; x += cell) {
    for (let y = bounds.minY; y < bounds.maxY; y += cell) {
      const corners = [{ x, y }, { x: x + cell, y }, { x: x + cell, y: y + cell }, { x, y: y + cell }];
      const middle = { x: x + cell / 2, y: y + cell / 2 };
      const away = shore(middle) > cell * 0.75;
      if (away && !pointInPolygon(middle, outline)) continue;
      let piece: Vec2[] = corners;
      if (!away) {
        // The outline, cut down to this cell
        piece = [...outline];
        for (let i = 0; i < 4 && piece.length >= 3; i++) piece = clipToHalfPlane(piece, corners[i]!, corners[(i + 1) % 4]!, true);
        if (piece.length < 3) continue;
      }
      const flat = piece.map((p) => new THREE.Vector2(p.x, p.y));
      if (Math.abs(THREE.ShapeUtils.area(flat)) < 1) continue;
      if (THREE.ShapeUtils.area(flat) < 0) flat.reverse();
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(flat, [])) for (const i of [a!, c!, b!]) push(flat[i]!);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  const normal = new Float32Array(position.length);
  for (let i = 1; i < normal.length; i += 3) normal[i] = 1;
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('basin', new THREE.Float32BufferAttribute(basin, 2));
  return geometry;
}

/** Round water surface of a catalog item (metres, in the item's own coordinates). */
export function roundWater(x: number, y: number, diameter: number, level: number): THREE.BufferGeometry {
  const outline = Array.from({ length: 48 }, (_, i) => {
    const a = (i / 48) * 2 * Math.PI;
    return { x: x + (Math.cos(a) * diameter) / 2, y: y + (Math.sin(a) * diameter) / 2 };
  });
  return waterGeometry(outline, true, () => level);
}
