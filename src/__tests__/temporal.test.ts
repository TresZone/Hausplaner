import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { finerTextures } from '../viewer3d/roomLight';
import { applyAntiTiling } from '../viewer3d/antiTiling';
import { pixelShift, TemporalPicture, withShift } from '../viewer3d/temporal';

const makeCamera = () => {
  const camera = new THREE.PerspectiveCamera(68, 0.5, 0.05, 100);
  camera.position.set(1, 1.65, 4);
  camera.lookAt(0, 1, 0);
  camera.updateMatrixWorld(true);
  return camera;
};

/** Stands in for the graphics chip: notes what was drawn where and with which values. */
function makeRenderer() {
  let target: THREE.WebGLRenderTarget | null = null;
  const passes: { into: THREE.WebGLRenderTarget | null; before: THREE.Texture; known: number; rested: boolean; toBefore: THREE.Matrix4 }[] = [];
  const renderer = {
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => void (target = next),
    render: (mesh: THREE.Mesh) => {
      const { uniforms } = mesh.material as THREE.ShaderMaterial;
      passes.push({ into: target, before: uniforms['before']!.value, known: uniforms['known']!.value, rested: uniforms['rested']!.value, toBefore: uniforms['toBefore']!.value.clone() });
    },
  };
  return { renderer: renderer as unknown as THREE.WebGLRenderer, passes };
}

describe('sharp pictures in motion', () => {
  it('looks through every pixel at many places, evenly around its middle', () => {
    const shifts = Array.from({ length: 24 }, (_, i) => pixelShift(i, 1.7));
    expect(new Set(shifts.map(String)).size).toBe(24);
    for (const axis of [0, 1]) {
      expect(shifts.every((shift) => Math.abs(shift[axis]!) <= 0.5)).toBe(true);
      expect(Math.abs(shifts.reduce((sum, shift) => sum + shift[axis]!, 0) / 24)).toBeLessThan(0.05);
    }
  });

  it('shifts the picture by exactly that part of a pixel and leaves the camera as it was', () => {
    const camera = makeCamera(), before = camera.projectionMatrix.clone();
    const point = new THREE.Vector3(0.2, 0.9, 0.3);
    const pixel = () => {
      const p = point.clone().project(camera);
      return [((p.x + 1) / 2) * 400, ((p.y + 1) / 2) * 800] as const;
    };
    const [x, y] = pixel();
    withShift(camera, 0.3, -0.2, 400, 800, () => {
      const [sx, sy] = pixel();
      expect([sx - x, sy - y]).toEqual([expect.closeTo(0.3, 4), expect.closeTo(-0.2, 4)]);
    });
    expect(camera.projectionMatrix.equals(before)).toBe(true);
    expect(() => withShift(camera, 0.3, 0, 400, 800, () => { throw Error('interrupted'); })).toThrow('interrupted');
    expect(camera.projectionMatrix.equals(before)).toBe(true);
  });

  it('goes on from the sharp picture at rest and finds every point of the house again', () => {
    const { renderer, passes } = makeRenderer(), camera = makeCamera();
    const temporal = new TemporalPicture(), small = new THREE.WebGLRenderTarget(60, 120), rest = new THREE.WebGLRenderTarget(100, 200, { depthTexture: new THREE.DepthTexture(100, 200) });
    temporal.setSize(100, 200);
    const point = new THREE.Vector3(0.2, 0.9, 0.3), atRest = point.clone().project(camera);
    temporal.begin(rest, camera);
    camera.position.x += 0.05;
    camera.rotateY(0.02);
    camera.updateMatrixWorld(true);
    const first = temporal.render(renderer, camera, small, () => undefined);
    expect([passes[0]!.before === rest.texture, passes[0]!.known, first.width]).toEqual([true, 1, 100]);
    const found = point.clone().project(camera).applyMatrix4(passes[0]!.toBefore);
    expect([found.x, found.y]).toEqual([expect.closeTo(atRest.x, 5), expect.closeTo(atRest.y, 5)]);
    // Then each picture goes on from the one before, never reading what it writes
    const second = temporal.render(renderer, camera, small, () => undefined);
    expect([passes[1]!.before === first.texture, second === first]).toEqual([true, false]);
    // Distances: from the depth of the picture at rest, then from the ones put together
    expect(passes.map((pass) => pass.rested)).toEqual([true, false]);
    // Turning the phone starts anew
    temporal.setSize(200, 100);
    temporal.render(renderer, camera, small, () => undefined);
    expect(passes[2]!.known).toBe(0);
    temporal.dispose();
  });

  it('reads the textures as fine as the large picture needs them, also on surfaces with shifted pieces', () => {
    const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
    applyAntiTiling(material, { tiling: 'free', textureSize: 1, repeatSize: 1, patches: 0.1, dry: 0, level: 'full' });
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    const code = finerTextures(shader.fragmentShader);
    expect(code).toContain('#define texture2D(map, uv) texture(map, uv, finer)');
    expect(code).toContain('atDx = dFdx(atUv) * exp2(finer);');
    expect(code).toContain('atDy = dFdy(atUv) * exp2(finer);');
  });
});
