import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, createOpening, createSampleFloor, createWall } from '../model/factory';
import { computeWallOutlines } from '../model/wallOutlines';
import { createSampleProject } from '../model/sampleProject';
import { FurnitureLibrary, type LampPosition, lampPositions, mergeNearbyLamps } from '../viewer3d/furniture';
import { createMaterials } from '../viewer3d/materials';
import { PHOTO_PROFILE, QUALITY_ORDER, QUALITY_PROFILES, isIntegratedGraphics } from '../viewer3d/renderSettings';
import { LAMP_RANGE, buildFloor } from '../viewer3d/sceneBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';
import { type WallCorner, wallFaces } from '../viewer3d/wallPieces';

const wall = createWall({ x: 0, y: 0 }, { x: 400, y: 0 }, { thickness: 24, height: 250 });
const outline = computeWallOutlines([wall]).get(wall.id)!;

/** Point on the segment a–b, strictly between its ends (a "T-junction" corner of another face). */
function strictlyInside(p: WallCorner, a: WallCorner, b: WallCorner): boolean {
  const ab = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const ap = { x: p.x - a.x, y: p.y - a.y, z: p.z - a.z };
  const length2 = ab.x ** 2 + ab.y ** 2 + ab.z ** 2;
  const t = (ap.x * ab.x + ap.y * ab.y + ap.z * ab.z) / length2;
  if (t <= 1e-6 || t >= 1 - 1e-6) return false;
  const dx = ap.x - ab.x * t;
  const dy = ap.y - ab.y * t;
  const dz = ap.z - ab.z * t;
  return Math.hypot(dx, dy, dz) < 1e-6;
}

describe('wall faces (stripes and hairlines on walls)', () => {
  it('builds a plain wall as a closed box without hidden faces', () => {
    const faces = wallFaces(wall, outline, []);
    expect(faces.map((face) => face.kind).sort()).toEqual(['bottom', 'left', 'reveal', 'reveal', 'right', 'top']);
  });

  it('leaves a real hole for a window and has no corner in the middle of another face edge', () => {
    const window = createOpening('window', wall.id, 200, { width: 100, height: 120, sillHeight: 90 });
    const door = createOpening('door', wall.id, 330, { width: 80, height: 200, sillHeight: 0 });
    const faces = wallFaces(wall, outline, [window, door]);
    // Sill and lintel of the window, the lintel underside of the door and the window
    expect(faces.filter((face) => face.kind === 'sill')).toHaveLength(1);
    expect(faces.filter((face) => face.kind === 'bottom').length).toBeGreaterThanOrEqual(3);
    // The window's sides (reveals) are faces, too
    expect(faces.filter((face) => face.kind === 'reveal').length).toBeGreaterThanOrEqual(4);
    // No T-junctions: such corners leave hairline cracks on the graphics card
    const corners = faces.flatMap((face) => face.corners);
    for (const face of faces) {
      for (let i = 0; i < 4; i++) {
        const a = face.corners[i]!;
        const b = face.corners[(i + 1) % 4]!;
        expect(corners.some((corner) => strictlyInside(corner, a, b))).toBe(false);
      }
    }
    // Nothing is left inside the window opening
    const inHole = faces.some((face) =>
      face.corners.every((c) => c.x > 150 + 1e-6 && c.x < 250 - 1e-6 && c.z > 90 + 1e-6 && c.z < 210 - 1e-6),
    );
    expect(inHole).toBe(false);
  });

  it('only the full-height parts get the dark top', () => {
    const window = createOpening('window', wall.id, 200, { width: 100, height: 120, sillHeight: 90 });
    const tops = wallFaces(wall, outline, [window]).filter((face) => face.kind === 'top');
    expect(tops.length).toBeGreaterThan(0);
    expect(tops.every((face) => face.corners.every((corner) => corner.z === 250))).toBe(true);
  });
});

describe('shadow hull of the cut view', () => {
  it('does not stick out of the tops of the walls (the sun drew dark stripes there)', () => {
    const textures = new TextureCache();
    const surfaces = new SurfaceMaterials(textures);
    surfaces.configure('realistic', 32);
    const furniture = new FurnitureLibrary(textures);
    furniture.configure({ mode: 'realistic', textureSize: 32, detailed: false });
    const floor = createSampleFloor(createEmptyProject().floors[0]!);
    const group = buildFloor(floor, new Set(), { materials: createMaterials(), surfaces, furniture, mode: 'realistic', maxLamps: 0, lampsOn: false });
    const hull = group.getObjectByName('shadow-hull') as THREE.Mesh;
    const positions = hull.geometry.getAttribute('position');
    const top = Math.max(...floor.walls.map((w) => w.height)) / 100;
    let highest = -Infinity;
    for (let i = 0; i < positions.count; i++) highest = Math.max(highest, positions.getY(i));
    // The sun's shadow lookup is moved 2 cm along the surface normal; anything lower cannot shade the top
    expect(highest - top).toBeLessThan(0.02);
  });
});

describe('lamp lights', () => {
  const lamp = (id: string, x: number, z: number, intensity: number, beam?: number): LampPosition => ({
    objectId: id,
    position: new THREE.Vector3(x, 2.2, z),
    intensity,
    ...(beam !== undefined ? { beam } : {}),
  });

  it('combines lamps that hang close together into one light', () => {
    const merged = mergeNearbyLamps([lamp('a', 0, 0, 100, 60), lamp('b', 0.6, 0, 300, 60), lamp('c', 4, 0, 100, 60)]);
    expect(merged).toHaveLength(2);
    expect(merged[0]!.intensity).toBe(400);
    expect(merged[0]!.position.x).toBeCloseTo(0.45); // weighted towards the brighter lamp
    expect(merged[0]!.objectId).toBe('a');
    expect(merged[1]!.objectId).toBe('c');
  });

  it('keeps lamps of different kinds apart (cone of light and light all around)', () => {
    expect(mergeNearbyLamps([lamp('a', 0, 0, 100, 60), lamp('b', 0.3, 0, 100)])).toHaveLength(2);
  });

  it('gives each lamp of the example house its own light (they are far apart)', () => {
    const project = createSampleProject();
    for (const floor of project.floors) {
      const lamps = lampPositions(floor.objects);
      expect(mergeNearbyLamps(lamps)).toHaveLength(lamps.length);
    }
  });

  it('limits the reach of lamp light to about a room', () => {
    expect(LAMP_RANGE).toBeLessThanOrEqual(8);
  });
});

describe('quality levels', () => {
  it('get cheaper from high to low', () => {
    const [high, medium, low] = QUALITY_ORDER.map((level) => QUALITY_PROFILES[level]);
    for (const [better, cheaper] of [
      [high!, medium!],
      [medium!, low!],
    ] as const) {
      expect(cheaper.pixelRatio).toBeLessThanOrEqual(better.pixelRatio);
      expect(cheaper.maxLamps).toBeLessThanOrEqual(better.maxLamps);
      expect(cheaper.ambientOcclusionScale * cheaper.ambientOcclusionSamples).toBeLessThanOrEqual(
        better.ambientOcclusionScale * better.ambientOcclusionSamples,
      );
    }
  });

  it('never renders more than twice the screen pixels while looking around (phones have three times)', () => {
    for (const level of QUALITY_ORDER) expect(QUALITY_PROFILES[level].pixelRatio).toBeLessThanOrEqual(2);
  });

  it('keeps the best settings for photos', () => {
    expect(PHOTO_PROFILE.shadowMapSize).toBeGreaterThanOrEqual(QUALITY_PROFILES.high.shadowMapSize);
    expect(PHOTO_PROFILE.maxLamps).toBeGreaterThanOrEqual(QUALITY_PROFILES.high.maxLamps);
  });

  it('recognizes graphics built into the processor', () => {
    expect(isIntegratedGraphics('ANGLE (AMD, AMD Radeon(TM) Vega 8 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(true);
    expect(isIntegratedGraphics('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(true);
    expect(isIntegratedGraphics('Apple GPU')).toBe(true);
    expect(isIntegratedGraphics('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(false);
    expect(isIntegratedGraphics('ANGLE (AMD, AMD Radeon RX 6600 Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(false);
    expect(isIntegratedGraphics('ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(false);
    expect(isIntegratedGraphics('')).toBe(false);
  });
});

describe('daylight look', () => {
  it('adds color and contrast in the final pass, with a strength that can follow the daylight', async () => {
    const { createGradedOutputPass } = await import('../viewer3d/postProcessing');
    const pass = createGradedOutputPass();
    expect(pass.material.fragmentShader).toContain('uniform float gradingStrength;');
    expect(pass.material.fragmentShader).toContain('daylight look');
    // Off unless the view turns it on (night stays as before)
    expect(pass.uniforms['gradingStrength']!.value).toBe(0);
    pass.dispose();
  });
});
