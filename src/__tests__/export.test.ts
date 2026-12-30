import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildExportScene, prepareForExport } from '../io/modelExport';
import { createPdf, deflate, rgbBytes } from '../io/pdf';
import { exportBounds } from '../io/planExport';
import { layoutImageSheet, layoutPrintSheet, scaleBarSteps } from '../io/sheetLayout';
import { floorsBottomUp } from '../model/stairs';
import { createSampleProject } from '../model/sampleProject';

const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);
const box = (width: number, height: number) => ({ minX: 0, minY: 0, maxX: width, maxY: height });

describe('PDF', () => {
  const page = (encoding: 'flate' | 'jpeg') => ({
    widthMm: 297,
    heightMm: 210,
    image: { width: 2, height: 1, encoding, data: new Uint8Array([1, 2, 3, 4, 5, 6]) },
  });

  it('writes a valid file structure with one image per page', () => {
    const bytes = createPdf([page('flate'), page('jpeg')], { title: 'Haus – Grundriss', creationDate: new Date(0) });
    const content = text(bytes);
    expect(content.startsWith('%PDF-1.4')).toBe(true);
    expect(content.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(content).toContain('/Count 2');
    expect(content).toContain('/Filter /FlateDecode');
    expect(content).toContain('/Filter /DCTDecode');
    // A4 landscape in points
    expect(content).toContain('/MediaBox [0 0 841.89 595.28]');
    // Every cross-reference entry points exactly at its object
    const startxref = Number(/startxref\n(\d+)/.exec(content)![1]);
    const table = content.slice(startxref).split('\n');
    const count = Number(table[1]!.split(' ')[1]);
    for (let id = 1; id < count; id++) {
      const offset = Number(table[2 + id]!.slice(0, 10));
      expect(content.slice(offset, offset + `${id} 0 obj`.length)).toBe(`${id} 0 obj`);
    }
  });

  it('compresses page images losslessly', async () => {
    const rgb = rgbBytes(new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255]));
    expect([...rgb]).toEqual([10, 20, 30, 40, 50, 60]);
    const compressed = await deflate(new Uint8Array(30000).fill(7));
    expect(compressed).not.toBeNull();
    expect(compressed!.length).toBeLessThan(1000);
    const restored = new Uint8Array(
      await new Response(new Blob([compressed as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer(),
    );
    expect(restored.length).toBe(30000);
    expect(restored[29999]).toBe(7);
  });
});

describe('sheet layout', () => {
  it('picks the largest standard scale that fits the paper', () => {
    // 10 × 8 m house: 1:100 on A4 landscape (1:50 would need 20 cm × 16 cm plus margins)
    const house = layoutPrintSheet(box(1000, 800), 'A4', 'auto');
    expect(house.scale).toBe(100);
    expect(house.portrait).toBe(false);
    expect(house.fits).toBe(true);
    // On A3 the same house fits at 1:50
    expect(layoutPrintSheet(box(1000, 800), 'A3', 'auto').scale).toBe(50);
    // A long, narrow plan is printed upright
    expect(layoutPrintSheet(box(600, 1800), 'A4', 'auto').portrait).toBe(true);
  });

  it('reports when a fixed scale does not fit', () => {
    expect(layoutPrintSheet(box(1000, 800), 'A4', 50).fits).toBe(false);
    expect(layoutPrintSheet(box(1000, 800), 'A4', 200).fits).toBe(true);
  });

  it('sizes image sheets to the plan', () => {
    const sheet = layoutImageSheet(box(1000, 800), 50);
    // 200 mm × 160 mm plan plus margins, padding and title block
    expect(sheet.widthMm).toBeCloseTo(200 + 2 * 24, 6);
    expect(sheet.heightMm).toBeCloseTo(160 + 2 * 24 + 20, 6);
    expect(sheet.fits).toBe(true);
  });

  it('makes a readable scale bar', () => {
    expect(scaleBarSteps(100, 257)).toEqual({ stepM: 1, count: 5 });
    const large = scaleBarSteps(500, 257);
    expect(large.stepM * large.count).toBeGreaterThan(10);
  });

  it('includes garden areas and furniture only when asked', () => {
    const project = createSampleProject();
    const ground = floorsBottomUp(project)[1]!;
    const walls = exportBounds(project, [ground], { furniture: false, dimensions: true, garden: false })!;
    const garden = exportBounds(project, [ground], { furniture: true, dimensions: true, garden: true })!;
    expect(walls.minX).toBeCloseTo(-348.25, 6); // annex on the west side
    expect(walls.maxY).toBeCloseTo(1018.25, 6);
    expect(garden.maxY).toBeGreaterThan(1300); // garden path
    expect(garden.minX).toBeLessThan(-250); // trees in the garden
  });
});

describe('3D model export', () => {
  it('builds the whole house without lights and with plain meshes instead of instances', () => {
    const { scene, dispose } = buildExportScene(createSampleProject(), { textures: false, roof: true, garden: true });
    const types = new Set<string>();
    let meshes = 0;
    scene.traverse((object) => {
      types.add(object.type);
      if (object instanceof THREE.Mesh) meshes += 1;
    });
    expect(types.has('InstancedMesh')).toBe(false);
    expect([...types].some((type) => type.endsWith('Light'))).toBe(false);
    expect(meshes).toBeGreaterThan(100);
    const house = scene.children[0]!;
    expect(house.children.map((child) => child.name)).toEqual(['Kellergeschoss', 'Erdgeschoss', 'Dachgeschoss', 'Dachboden', 'Lichtschächte', 'Garten']);
    expect(house.getObjectByName('Dach')).toBeDefined();
    expect(house.getObjectByName('shadow-hull')).toBeUndefined();
    dispose();
  });

  it('expands instanced meshes into placed copies', () => {
    const root = new THREE.Group();
    const instanced = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ side: THREE.BackSide }), 3);
    for (let i = 0; i < 3; i++) instanced.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i, 0, 0));
    root.add(instanced, new THREE.PointLight());
    prepareForExport(root);
    const meshes: THREE.Mesh[] = [];
    root.traverse((object) => {
      if (object instanceof THREE.Mesh) meshes.push(object);
    });
    expect(meshes).toHaveLength(3);
    expect(meshes.map((mesh) => mesh.position.x)).toEqual([0, 1, 2]);
    expect((meshes[0]!.material as THREE.Material).side).toBe(THREE.DoubleSide);
    expect(root.children.some((child) => child instanceof THREE.Light)).toBe(false);
  });
});

describe('performance settings', () => {
  it('walks with at most the still resolution, and less on low quality', async () => {
    const { QUALITY_PROFILES } = await import('../viewer3d/renderSettings');
    for (const profile of Object.values(QUALITY_PROFILES)) expect(profile.walkPixelRatio).toBeLessThanOrEqual(profile.pixelRatio);
    expect(QUALITY_PROFILES.low.walkPixelRatio).toBe(1);
  });
});
