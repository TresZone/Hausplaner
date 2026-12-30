import { daylightPart } from '../catalog/shades';
import { photoLines } from './ledMeshes';
import { SOLID_STAND_IN, type SolidStandIn } from './furniture';
import { WIDE_SHADE_BEAM } from './sceneBuilder';
import type { FloorLamp } from './lampChoice';
import type { Floor } from '../model/types';
import { atticOf, roomWindows, windowCentre, windowHeight } from '../model/attic';
import { pointInPolygon } from '../utils/geometry';
import * as THREE from 'three';
import { AwakeTimer, waitForGPU } from './gpuFence';
import { filterPhoto } from './photoFilter';
import { GradientEquirectTexture, WebGLPathTracer } from 'three-gpu-pathtracer';

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** The live viewer draws a few thousand instances in one patch. Keep that
 * patch as one mesh for path tracing too, baking its instance colours and
 * the distance fade into the vertices. Only spend the remaining photo budget. */
function gardenPhoto(scene: THREE.Scene, patches: THREE.InstancedMesh[], camera: THREE.Camera, budget: number) {
  const instance = new THREE.Matrix4(), normal = new THREE.Matrix3(), p = new THREE.Vector3();
  const tint = new THREE.Color();
  // Reserve the fixed triangle budget for patches in the photo first.
  // Patches behind the camera can still appear in reflections if space allows.
  camera.updateWorldMatrix(true, false);
  const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const view = new THREE.Frustum().setFromProjectionMatrix(instance.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  // The Ultra lawn alone can exceed the photo budget several times over.
  // Reserve space across the entire visible depth before filling reflections.
  const tuft = new THREE.Sphere(p, .27);
  let liveBlades = 0, fixedTriangles = 0;
  const order = patches.map(patch => {
    const visible = view.intersectsSphere(patch.boundingSphere!);
    const [range] = (patch.material as THREE.Material).userData.coverRange as [number, number];
    const g = patch.geometry, blade = g.getAttribute('blade');
    const ids: number[] = [];
    let closest = Infinity;
    for (let i = 0; i < patch.count; i++) {
      patch.getMatrixAt(i, instance);
      const d = p.setFromMatrixPosition(instance).distanceTo(eye);
      if (d >= range * (blade ? 1 : .91) || (visible && blade && !view.intersectsSphere(tuft))) continue;
      ids.push(i);
      closest = Math.min(closest, d);
    }
    // Grass triangles are ordered longest-lived first and are non-indexed.
    let per = g.index?.count ?? g.getAttribute('position').count;
    if (blade) while (per && blade.getZ(per - 1) <= closest) per -= 3;
    if (visible) {
      if (blade) liveBlades += ids.length * per / 3;
      else fixedTriangles += ids.length * per / 3;
    }
    return { patch, visible, ids, per, distance: patch.boundingSphere!.center.distanceToSquared(eye) };
  });
  const fraction = Math.min(1, Math.max(0, budget - fixedTriangles) / Math.max(1, liveBlades));
  order.sort((a, b) => Number(b.visible) - Number(a.visible) || a.distance - b.distance);
  const materials = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  for (const batch of order) {
    const { patch, ids, visible } = batch;
    const source = patch.material as THREE.MeshStandardMaterial;
    const [range, drop] = source.userData.coverRange as [number, number];
    const g = patch.geometry, pos = g.getAttribute('position'), n = g.getAttribute('normal');
    const rgb = g.getAttribute('color'), uv = g.getAttribute('uv');
    const blade = g.getAttribute('blade');
    // Keep at least one tip per tuft until even that would exceed the share.
    let per = batch.per;
    if (!ids.length || !per) continue;
    if (visible && blade && fraction < 1) {
      const share = Math.floor(ids.length * per / 3 * fraction);
      per = 3 * Math.max(1, Math.floor(share / ids.length));
      if (share < ids.length) {
        for (let i = 0; i < share; i++) ids[i] = ids[Math.floor((i + .5) * ids.length / share)]!;
        ids.length = share;
      }
    }
    const triangles = ids.length * per / 3;
    if (!triangles || budget < triangles) continue;
    budget -= triangles;
    const vertices = g.index ? pos.count : per;
    const length = ids.length * vertices;
    const xyz = new Float32Array(length * 3), normals = new Float32Array(length * 3);
    const colors = new Uint8Array(length * 3), coords = new Float32Array(length * 2);
    const indices = new Uint32Array(ids.length * per);
    ids.forEach((id, i) => {
      patch.getMatrixAt(id, instance);
      patch.getColorAt(id, tint);
      normal.getNormalMatrix(instance);
      const d = p.setFromMatrixPosition(instance).distanceTo(eye);
      const sink = drop * THREE.MathUtils.smoothstep(d, range * .62, range);
      const widen = blade ? 1.4 * THREE.MathUtils.smoothstep(d, 2.5, 8.5) : 0;
      for (let j = 0; j < vertices; j++) {
        const k = i * vertices + j;
        p.fromBufferAttribute(pos, j);
        if (blade) {
          const end = blade.getZ(j);
          p.x += blade.getX(j) * widen;
          p.z += blade.getY(j) * widen;
          p.y -= drop * THREE.MathUtils.smoothstep(d, end * .68, end);
        } else p.y -= sink;
        p.applyMatrix4(instance).toArray(xyz, k * 3);
        p.fromBufferAttribute(n, j).applyNormalMatrix(normal).toArray(normals, k * 3);
        colors[k * 3] = 255 * Math.min(1, rgb.getX(j) * tint.r);
        colors[k * 3 + 1] = 255 * Math.min(1, rgb.getY(j) * tint.g);
        colors[k * 3 + 2] = 255 * Math.min(1, rgb.getZ(j) * tint.b);
        if (uv) {
          coords[k * 2] = uv.getX(j) * .46 + instance.elements[12] * 5.3;
          coords[k * 2 + 1] = uv.getY(j) * .46 + instance.elements[14] * 5.3;
        }
      }
      for (let j = 0; j < per; j++) indices[i * per + j] = i * vertices + (g.index ? g.index.getX(j) : j);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(xyz, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3, true));
    geometry.setAttribute('uv', new THREE.BufferAttribute(coords, 2));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    const material = materials.get(source) ?? source.clone();
    materials.set(source, material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = patch.name;
    scene.add(mesh);
  }
}

/** Take a world-space snapshot. The WebGL path tracer works with uninstanced
 * geometry. Exclude shadow-only caps, helper lines, mirror passes and sky dome. */
export function snapshot(source: THREE.Scene, camera: THREE.Camera, fixtures?: readonly FloorLamp[]): THREE.Scene {
  const scene = new THREE.Scene();
  const instance = new THREE.Matrix4();
  source.updateMatrixWorld(true);
  const garden: THREE.InstancedMesh[] = [];
  let triangles = 0;
  source.traverseVisible((o) => {
    if (!camera.layers.test(o.layers)) return;
    if (o instanceof THREE.DirectionalLight || o instanceof THREE.PointLight || o instanceof THREE.SpotLight) {
      if (fixtures && o.name.startsWith('lamp:')) return;
      const light = o.clone(false);
      o.getWorldPosition(light.position);
      if (light instanceof THREE.DirectionalLight || light instanceof THREE.SpotLight) {
        if (o instanceof THREE.DirectionalLight || o instanceof THREE.SpotLight) {
          o.target.getWorldPosition(light.target.position);
          scene.add(light.target);
        }
      }
      scene.add(light);
      return;
    }
    if (!(o instanceof THREE.Mesh) || o.userData.mirrorReflector) return;
    if (o.userData.ledLines) {
      photoLines(scene, o);
      return;
    }
    const solid = o.userData[SOLID_STAND_IN] as SolidStandIn | undefined;
    const geometry = solid?.geometry ?? o.geometry, surface = solid?.material ?? o.material;
    const mats = Array.isArray(surface) ? surface : [surface];
    if (!mats.some((m) => m instanceof THREE.MeshStandardMaterial && m.visible)) return;
    if (o instanceof THREE.InstancedMesh && o.material instanceof THREE.MeshStandardMaterial && o.material.userData.coverRange) {
      garden.push(o);
      return;
    }
    const count = o instanceof THREE.InstancedMesh ? o.count : 1;
    const positions = geometry.getAttribute('position');
    if (!positions?.count) return;
    triangles += (count * (geometry.index?.count ?? positions.count)) / 3;
    if (triangles > 2_500_000) throw Error('Zu viele Dreiecke für den Fotomodus. Versuche ein einzelnes Geschoss.');
    // The path tracer creates one material slot per mesh when merging. Split
    // material arrays (e.g. joined worktops) or all following slots shift.
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      if (!(material instanceof THREE.MeshStandardMaterial) || !material.visible) return;
      // A pendant's actual spot is inside its bulb. Let shadow rays reach it
      // and avoid a second very bright, poorly sampled emission source.
      if (material.userData.glow) {
        const bulb = material.clone();
        bulb.emissiveIntensity = Math.min(1.65, bulb.emissiveIntensity);
        material = Object.assign(bulb, { castShadow: false });
      }
      for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(o.matrixWorld);
        if (o instanceof THREE.InstancedMesh) {
          o.getMatrixAt(i, instance);
          // A lamp that a switch turned on or off is shown by another mesh (see lampGlow.ts)
          if (instance.determinant() === 0) continue;
          mesh.matrix.multiply(instance);
        }
        scene.add(mesh);
      }
    };
    if (!Array.isArray(surface)) add(geometry, surface);
    else
      for (const group of o.geometry.groups) {
        const material = surface[group.materialIndex ?? 0];
        if (!material || !group.count) continue;
        const geo = new THREE.BufferGeometry();
        for (const [key, attribute] of Object.entries(o.geometry.attributes as THREE.BufferGeometry['attributes']))
          geo.setAttribute(key, attribute);
        const indices = o.geometry.index;
        geo.setIndex(Array.from({ length: group.count }, (_, i) => (indices ? indices.getX(group.start + i) : group.start + i)));
        add(geo, material);
      }
  });
  if (garden.length) gardenPhoto(scene, garden, camera, Math.min(280_000, 2_500_000 - triangles));
  // The path tracer cannot read our raster light field. Recreate the actual
  // fixtures once, independently of live shadow slots and their reduced power.
  for (const { lamp, elevation } of fixtures ?? []) {
    // Keep broad ceiling diffusers directed down. A bare source a few cm
    // from the ceiling causes extreme indirect samples from the plaster.
    const wide = lamp.beam !== undefined && lamp.beam >= WIDE_SHADE_BEAM;
    const light = lamp.beam === undefined
      ? new THREE.PointLight(0xffdfbf, lamp.intensity * 0.056, 12, 2)
      : new THREE.SpotLight(0xffdfbf, lamp.intensity * (wide ? 0.083 : 0.049), 12,
          THREE.MathUtils.degToRad(lamp.beam), wide ? 0.22 : 0.63, 2);
    light.name = 'lamp:' + lamp.objectId;
    light.position.copy(lamp.position);
    light.position.y += elevation;
    if (light instanceof THREE.SpotLight) {
      light.target.position.copy(light.position);
      light.target.position.y += lamp.upward ? 1 : -1;
      scene.add(light.target);
    }
    scene.add(light);
  }
  scene.updateMatrixWorld(true);
  return scene;
}

// Small windows are very unlikely to be sampled in only 48 paths. Add a
// bounded approximation of incoming diffuse skylight at the visible room's
// exterior glazing. This is a photographic fill, not a lux simulation.
export function lightInterior(scene: THREE.Scene, eye: THREE.Vector3, floors: readonly Floor[], day: number): number {
  const pos = { x: eye.x * 100, y: eye.z * 100 };
  const floor = floors.find((f) => eye.y * 100 >= f.elevation && eye.y * 100 < f.elevation + f.height);
  const room = floor?.rooms.find((r) => pointInPolygon(pos, r.polygon));
  if (!floor || !room) return 1;
  let count = 0;
  for (const o of floor.openings) {
    if (count >= 6 || day < 0.03) break;
    if (o.kind !== 'window' && !['glass', 'terrace', 'lift-slide'].includes(o.doorStyle ?? '')) continue;
    const wall = floor.walls.find((w) => w.id === o.wallId);
    if (!wall) continue;
    const dx = wall.end.x - wall.start.x,
      dy = wall.end.y - wall.start.y;
    const length = Math.hypot(dx, dy) || 1;
    const side = (sign: number) => ({
      x: wall.start.x + (dx * o.offset - dy * sign * (wall.thickness / 2 + 12)) / length,
      y: wall.start.y + (dy * o.offset + dx * sign * (wall.thickness / 2 + 12)) / length,
    });
    const sign = pointInPolygon(side(1), room.polygon) ? 1 : -1;
    const p = side(sign);
    if (!pointInPolygon(p, room.polygon) || floor.rooms.some((r) => pointInPolygon(side(-sign), r.polygon))) continue;
    const light = new THREE.PointLight(0xfff6ea, day * Math.min(6, (o.width * o.height * daylightPart(o).share) / 10000) * 1.8);
    light.position.set(p.x / 100, (floor.elevation + o.sillHeight + o.height * 0.65) / 100, p.y / 100);
    scene.add(light);
    count++;
  }
  const attic = atticOf(floor);
  for (const window of attic ? roomWindows(attic) : []) {
    if (count >= 6 || day < 0.03) break;
    const p = windowCentre(window);
    if (!pointInPolygon(p, room.polygon)) continue;
    const light = new THREE.PointLight(0xfff6ea, day * Math.min(6, (window.width * window.length) / 10000) * 1.8);
    light.position.set(p.x / 100, (floor.elevation + windowHeight(window) - 25) / 100, p.y / 100);
    scene.add(light);
    count++;
  }
  return 1.68 + day * 0.92;
}

export async function renderArchitecture(
  source: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  daylight: number,
  exposure: number,
  signal: AbortSignal,
  onProgress: (value: number) => void,
  samples = 48,
  floors: readonly Floor[] = [],
  fixtures?: readonly FloorLamp[],
): Promise<string> {
  signal.throwIfAborted();
  const lens = camera.clone();
  lens.aspect = width / height;
  lens.updateProjectionMatrix();
  const scene = snapshot(source, lens, fixtures);
  const sky = new GradientEquirectTexture(256);
  sky.topColor.set('#a0c9ff').multiplyScalar(0.02 + daylight * 1.35);
  sky.bottomColor.set('#f5e5ce').multiplyScalar(0.01 + daylight * 0.64);
  sky.update();
  scene.environment = sky;
  scene.background = sky;
  // A separate canvas keeps the live viewer, its mirrors and XR state intact.
  const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
  let tracer: WebGLPathTracer | undefined;
  try {
    let shaderError = false;
    renderer.debug.onShaderError = () => {
      shaderError = true;
    };
    if (!renderer.extensions.has('EXT_color_buffer_float')) throw Error('HDR-Renderziel nicht verfügbar.');
    const ratio = Math.min(1, 1920 / Math.max(width, height));
    renderer.setSize(Math.round(width * ratio), Math.round(height * ratio), false);
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = exposure * lightInterior(scene, lens.position, floors, daylight);
    tracer = new WebGLPathTracer(renderer);
    tracer.bounces = 5;
    tracer.transmissiveBounces = 6;
    tracer.filterGlossyFactor = 0.45;
    tracer.textureSize.set(512, 512);
    tracer.tiles.set(width > 800 ? 2 : 1, height > 800 ? 2 : 1);
    tracer.renderDelay = 0;
    tracer.fadeDuration = 0;
    tracer.minSamples = 1;
    tracer.rasterizeScene = false;
    tracer.renderToCanvas = false;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    let completed = 0;
    tracer.setScene(scene, lens);
    onProgress(5);
    const compiling = new AwakeTimer();
    while (tracer.samples < samples) {
      await frame();
      signal.throwIfAborted();
      tracer.renderSample();
      const waited = compiling.tick();
      if (shaderError || renderer.getContext().isContextLost() || (!tracer.samples && waited > 60000)) {
        throw Error('Path Tracing auf diesem Gerät nicht verfügbar.');
      }
      if (tracer.samples >= completed + 3 || tracer.samples >= samples) {
        // The first fence also waits for shader compilation.
        await waitForGPU(gl, signal, completed === 0 ? 150000 : 90000);
        completed = tracer.samples;
        onProgress(Math.min(98, 5 + Math.floor((93 * completed) / samples)));
      }
    }
    filterPhoto(renderer, scene, lens, tracer.target.texture);
    if (shaderError || gl.isContextLost()) throw Error('Fotofilter nicht verfügbar.');
    const image = renderer.domElement.toDataURL('image/png');
    onProgress(100);
    return image;
  } finally {
    tracer?.dispose();
    sky.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
