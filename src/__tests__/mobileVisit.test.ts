import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { createFloor, createWall, createOpening } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import { packLines } from '../viewer3d/accentField';
import { accentLines } from '../viewer3d/accentLines';
import { MobileFrames, mobileRatio } from '../viewer3d/mobileView';
import { createReflector, MirrorReflections } from '../viewer3d/mirrors';
import { solidRectangles, wallBlockers, MobileVisibility } from '../viewer3d/mobileVisibility';
import { QUALITY_PROFILES } from '../viewer3d/renderSettings';
import { MobilePost } from '../viewer3d/mobilePost';
import { Viewer3D } from '../viewer3d/Viewer3D';

describe('Indirect light across rooms', () => {
  it('keeps the bedroom strip and avoids overlapping the ceiling reveal and the illuminated bathroom cabinet', () => {
    const [ground, upper] = createSampleProject().floors;
    expect(ground!.objects.filter((o) => o.catalogId === 'led-cove')).toHaveLength(0);
    expect(upper!.objects.filter((o) => o.catalogId === 'led-cove').map((o) => o.position.x)).toEqual([1150]);
    expect(upper!.objects.some((o) => o.catalogId === 'mirror-cabinet')).toBe(true);
  });
  it('clips cove light to its storey even inside a grid cell that touches the next floor', () => {
    const floors = createSampleProject().floors;
    const field = packLines(floors)!;
    const size = field.dims;
    let index = size.x * size.y * size.z * 4;
    const data = field.texture.image.data as Float32Array;
    let clipped = 0;
    for (const f of floors) {
      const ceiling = Math.max(...f.walls.map((w) => w.height)) * 0.01;
      const base = f.elevation * 0.01;
      for (const line of accentLines(f)) {
        if (line.intensity <= 0) continue;
        const top = Math.max(line.a.y, line.b.y);
        if (top <= ceiling && top + line.range > ceiling) {
          expect(data[index + 15]).toBeCloseTo(base + ceiling + 0.003, 4);
          if (f === floors[0]) {
            expect(data[index + 15]).toBeLessThan(floors[1]!.elevation * 0.01);
            clipped++;
          }
        }
        if (Math.min(line.a.y, line.b.y) >= 0) expect(data[index + 11]).toBeGreaterThanOrEqual(base - 0.00301);
        expect(data[index + 7]).toBeCloseTo(line.a.distanceTo(line.b), 4);
        expect(data[index + 12]).toBeCloseTo(line.color.r * line.intensity, 4);
        index += 20;
      }
    }
    expect(clipped).toBeGreaterThan(0);
    field.texture.dispose();
  });
});

describe('Mobile frame budget', () => {
  it('keeps the lowest setting sharp on a Retina phone without supersampling 1x screens', () => {
    expect(mobileRatio('low', 'still', 3, 430, 818)).toBe(1.75);
    expect(mobileRatio('low', 'moving', 3, 430, 818)).toBeGreaterThan(1);
    expect(mobileRatio('low', 'limited', 3, 430, 818)).toBeGreaterThan(1);
    expect(mobileRatio('high', 'still', 1, 430, 818)).toBe(1);
    expect(mobileRatio('high', 'still', 3, 2048, 1536) ** 2 * 2048 * 1536).toBeLessThanOrEqual(1550001);
  });
  it('only draws one sharp settled frame, but always draws pending light and door changes', () => {
    const frames = new MobileFrames(),
      camera = new THREE.PerspectiveCamera();
    expect(frames.update(camera, 0, false)).toBe(true);
    expect(frames.update(camera, 20, false)).toBe(false);
    camera.rotateY(0.1);
    expect(frames.update(camera, 40, false)).toBe(true);
    expect(frames.phase).toBe('moving');
    expect(frames.update(camera, 120, false)).toBe(false);
    expect(frames.update(camera, 230, false)).toBe(true);
    expect(frames.phase).toBe('still');
    expect(frames.update(camera, 300, false)).toBe(false);
    expect(frames.update(camera, 330, true)).toBe(true);
    frames.reset();
    expect(frames.update(camera, 350, false)).toBe(true);
  });
  it('responds to sustained pressure, ignores pauses and recovers after smooth motion', () => {
    const frames = new MobileFrames(),
      camera = new THREE.PerspectiveCamera();
    let time = 0;
    frames.update(camera, time, false);
    const step = (ms: number) => {
      camera.position.z += 0.1;
      time += ms;
      frames.update(camera, time, false);
    };
    step(16);
    for (let i = 0; i < 8; i++) step(50);
    step(2000);
    expect(frames.phase).toBe('moving');
    step(50);
    expect(frames.phase).toBe('limited');
    for (let i = 0; i < 53; i++) step(16);
    expect(frames.phase).toBe('limited');
    step(16);
    expect(frames.phase).toBe('moving');
  });
  it('goes down one more step when fewer pixels were not enough, and back up one step at a time', () => {
    const frames = new MobileFrames(), camera = new THREE.PerspectiveCamera();
    let time = 0;
    const run = (count: number, ms: number) => {
      for (let i = 0; i < count; i++) {
        camera.position.z += 0.1;
        frames.update(camera, (time += ms), false);
      }
      return frames.phase;
    };
    expect(run(5, 16)).toBe('moving');
    frames.strain();
    expect(run(1, 16)).toBe('moving');
    expect(run(12, 50)).toBe('limited');
    frames.strain();
    expect(run(5, 50)).toBe('strained');
    expect(mobileRatio('medium', 'strained', 3, 390, 844)).toBeLessThan(mobileRatio('medium', 'limited', 3, 390, 844));
    // Standing still for a moment does not forget it
    expect([frames.update(camera, (time += 500), false), frames.phase]).toEqual([true, 'still']);
    expect(run(2, 16)).toBe('strained');
    expect(run(54, 16)).toBe('limited');
    expect(run(54, 16)).toBe('moving');
  });
  it('sharpens the picture in motion step by step while the phone keeps up, and remembers what was too much', () => {
    const frames = new MobileFrames(), camera = new THREE.PerspectiveCamera();
    let time = 0;
    const run = (count: number, ms: number) => {
      for (let i = 0; i < count; i++) {
        camera.position.z += 0.1;
        frames.update(camera, (time += ms), false);
      }
      return frames.phase;
    };
    const seconds = (phase: string, ms: number) => {
      let count = 0;
      while (frames.phase !== phase && count < 10000) run(++count && 1, ms);
      return (count * ms) / 1000;
    };
    run(2, 17);
    expect(frames.phase).toBe('moving');
    expect(seconds('smooth', 17)).toBeLessThan(0.7);
    expect(seconds('sharp', 17)).toBeLessThan(1.5);
    // Kept while standing: the next step starts with it
    frames.update(camera, (time += 1000), false);
    expect(frames.phase).toBe('still');
    expect(run(2, 17)).toBe('sharp');
    // Single lost pictures are no reason to change anything, several in a row are
    for (let i = 0; i < 10; i++) run(1, 33), run(20, 17);
    expect(frames.phase).toBe('sharp');
    expect(run(5, 33)).toBe('fine');
    // Too much once more: the next try takes longer each time
    const first = seconds('sharp', 17);
    run(5, 33);
    expect(seconds('sharp', 17)).toBeGreaterThan(1.5 * first);
    // A phone that cannot do more than 30 pictures a second never leaves the base
    frames.reset();
    run(600, 33);
    expect(frames.phase).toBe('moving');
    expect(mobileRatio('medium', 'fine', 3, 390, 780)).toBeGreaterThan(mobileRatio('medium', 'smooth', 3, 390, 780));
    expect(mobileRatio('medium', 'sharp', 3, 390, 780)).toBe(mobileRatio('medium', 'still', 3, 390, 780));
  });
  it('never builds the house anew during a walk: the simpler one waits until the view rests afterwards', () => {
    const { trackFrameTime, applyPendingQuality } = Viewer3D.prototype as unknown as Record<string, (this: unknown) => void>;
    const frames = new MobileFrames(), camera = new THREE.PerspectiveCamera();
    const now = vi.spyOn(performance, 'now');
    const lowerQuality = vi.fn();
    const viewer = {
      renderer: { xr: { isPresenting: false } }, services: { editor: { get: () => ({ renderQuality: 'auto' }) } },
      mobileVisit: true, mobileFrames: frames, walk: { isActive: true }, qualityLevel: 'medium',
      lastFrameTime: 0, slowFrames: 0, loading: null, pendingQuality: null, lowerQuality, markSlowUpdate: vi.fn(),
    };
    const frame = (time: number, move: boolean) => {
      now.mockReturnValue(time);
      if (move) camera.position.z += 0.1;
      frames.update(camera, time, false);
      if (frames.phase === 'limited') trackFrameTime!.call(viewer);
      applyPendingQuality!.call(viewer);
    };
    let time = 1000;
    for (let i = 0; i < 60; i++) frame((time += 50), true);
    expect(frames.phase).toBe('strained');
    frame((time += 1000), false); // stands still for a moment
    expect(frames.phase).toBe('still');
    expect(lowerQuality).not.toHaveBeenCalled();
    viewer.walk.isActive = false;
    frame((time += 20), true);
    expect(lowerQuality).not.toHaveBeenCalled();
    frame((time += 500), false);
    frame((time += 500), false);
    expect(lowerQuality.mock.calls).toEqual([['low']]);
    now.mockRestore();
  });
  it('reuses separate motion and still buffers and keeps both valid on rotation', () => {
    const post = new MobilePost({} as THREE.WebGLRenderer, new THREE.Scene(), new THREE.PerspectiveCamera());
    post.setSize(430, 818, 1.9);
    const still = post.sourceSize;
    expect(still.width).toBe(817);
    post.phase = 'moving';
    const moving = post.sourceSize;
    expect(moving.width).toBe(580);
    post.setSize(818, 430, 1.9);
    expect(post.sourceSize).toBe(moving);
    expect(moving.height).toBe(580);
    post.phase = 'still';
    expect(post.sourceSize).toBe(still);
    expect(still.height).toBe(817);
    post.dispose();
  });
  it('gives an attic ladder in front of the held picture its own buffer, so the first step resizes nothing', () => {
    const drawn: (THREE.WebGLRenderTarget | null)[] = [];
    let target: THREE.WebGLRenderTarget | null = null;
    const renderer = { autoClear: true, getRenderTarget: () => target, setRenderTarget: (t: typeof target) => { target = t; }, render: () => { drawn.push(target); } };
    const post = new MobilePost(renderer as unknown as THREE.WebGLRenderer, new THREE.Scene(), new THREE.PerspectiveCamera());
    vi.spyOn(post as unknown as { finish: () => void }, 'finish').mockImplementation(() => {});
    post.setSize(430, 818, 1.9);
    const still = post.sourceSize;
    post.phase = 'moving';
    const moving = post.sourceSize, size = [moving.width, moving.height];
    const released = vi.fn();
    moving.addEventListener('dispose', released);
    post.phase = 'still';
    post.renderParts([]);
    const front = drawn[0]!;
    expect(front).not.toBe(moving);
    expect([front.width, front.height]).toEqual([still.width, still.height]);
    expect([moving.width, moving.height]).toEqual(size);
    expect(released).not.toHaveBeenCalled();
    const freed = vi.fn();
    front.addEventListener('dispose', freed);
    post.release();
    expect(freed).toHaveBeenCalledTimes(1);
    post.dispose();
  });
});

describe('Antialiasing on mobile', () => {
  function makePost(hdr: number[], depth: number[]) {
    const gl = {
      RENDERBUFFER: 1,
      SAMPLES: 2,
      RGBA16F: 3,
      DEPTH_COMPONENT24: 4,
      isContextLost: () => false,
      getInternalformatParameter: (_target: number, format: number) => new Int32Array(format === 3 ? hdr : depth),
    };
    return new MobilePost(
      { getContext: () => gl } as unknown as THREE.WebGLRenderer,
      new THREE.Scene(),
      new THREE.PerspectiveCamera(),
    );
  }

  it.each(['low', 'medium', 'high'] as const)('uses the %s coverage setting after settling and in motion only while there is time', (level) => {
    const post = makePost([4, 2], [4, 2]);
    const profile = QUALITY_PROFILES[level];
    post.configure(profile, level);
    post.setSize(430, 818, mobileRatio(level, 'still', 3, 430, 818));
    const still = post.sourceSize;
    expect(still.samples).toBe(profile.antialiasSamples);
    expect(still.resolveDepthBuffer).toBe(profile.ambientOcclusion);
    post.phase = 'moving';
    expect(post.sourceSize.samples).toBe(0);
    post.phase = 'limited';
    expect(post.sourceSize.samples).toBe(0);
    // A phone that keeps up gets smooth edges in motion too, and finally the very picture it shows at rest
    const { width } = post.sourceSize;
    for (const phase of ['smooth', 'fine'] as const) {
      post.phase = phase;
      post.setSize(430, 818, mobileRatio(level, 'still', 3, 430, 818));
      expect(post.sourceSize).not.toBe(still);
      expect(post.sourceSize.samples).toBe(profile.antialiasSamples);
      expect(post.sourceSize.resolveDepthBuffer).toBe(profile.ambientOcclusion);
      expect(post.sourceSize.width).toBeGreaterThanOrEqual(width);
      expect(post.sourceSize.width).toBeLessThan(still.width);
    }
    post.phase = 'sharp';
    expect(post.sourceSize).toBe(still);
    post.phase = 'still';
    expect(post.sourceSize).toBe(still);
    post.dispose();
  });
  it('only picks a sample count supported by both color and depth', () => {
    const post = makePost([4, 2], [2]);
    post.configure(QUALITY_PROFILES.high, 'high');
    expect(post.sourceSize.samples).toBe(2);
    post.dispose();
    const incompatible = makePost([4], [2]);
    incompatible.configure(QUALITY_PROFILES.high, 'high');
    expect(incompatible.sourceSize.samples).toBe(0);
    incompatible.dispose();
  });
  it('uses the spatial filter alone for unsupported or memory-constrained devices', () => {
    const post = makePost([], []);
    post.configure(QUALITY_PROFILES.low, 'low');
    expect(post.sourceSize.samples).toBe(0);
    post.dispose();
    const weak = makePost([4], [4]);
    weak.configure({ ...QUALITY_PROFILES.high, antialiasSamples: 0 }, 'high');
    expect(weak.sourceSize.samples).toBe(0);
    weak.dispose();
  });
  it('does not reallocate when changing lamps, but releases obsolete multisample storage on quality changes', () => {
    const post = makePost([4, 2], [4, 2]);
    post.configure(QUALITY_PROFILES.high, 'high');
    let released = 0;
    post.sourceSize.addEventListener('dispose', () => {
      released++;
    });
    post.configure({ ...QUALITY_PROFILES.high, bloom: false }, 'high');
    expect(released).toBe(0);
    post.configure(QUALITY_PROFILES.low, 'low');
    expect(released).toBe(1);
    expect(post.sourceSize.samples).toBe(2);
    post.dispose();
  });
});

describe('Way to the attic ladder', () => {
  const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

  it('leaves out the mirror of another storey, which costs a whole second picture', () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(80, 0.5, 0.05, 100);
    const mirror = createReflector({ shape: 'rect', x: 0, y: 0, z: 100, w: 80, h: 80 });
    scene.add(mirror);
    const mirrors = new MirrorReflections();
    mirrors.collect(scene);
    const settings = { count: 1, scale: 0.35, width: 400, height: 800 };
    const reflects = (height: number, sameStorey: boolean) => {
      camera.position.set(0, height, 3);
      camera.lookAt(0, 1, 0);
      mirrors.update(camera, { ...settings, sameStorey });
      return mirrors.active.length === 1;
    };
    expect([reflects(1.65, true), reflects(4.4, true), reflects(4.4, false)]).toEqual([true, false, true]);
  });

  it('sees the floor around a stairwell as few large pieces', () => {
    // A hall in four parts around a hole, 2 × 1 m
    const parts = [rect(0, 0, 6, 1), rect(0, 1, 2, 2), rect(4, 1, 6, 2), rect(0, 2, 6, 3)];
    const found = solidRectangles(parts);
    expect(found).toContainEqual([0, 0, 6, 1]);
    expect(found).toContainEqual([0, 0, 2, 3]);
    expect(found).toContainEqual([4, 0, 6, 3]);
    // Nothing covers the hole
    expect(found.every(([x0, y0, x1, y1]) => x1 <= 2 || x0 >= 4 || y1 <= 1 || y0 >= 2)).toBe(true);
  });
});

describe('Furniture visibility during a visit', () => {
  const wall = createWall({ x: 0, y: 0 }, { x: 600, y: 0 }, { height: 250, thickness: 20 });
  const floor = {
    ...createFloor('EG'),
    walls: [wall],
    openings: [createOpening('door', wall.id, 300, { width: 100, height: 210, sillHeight: 0 })],
  };
  const eye = new THREE.Vector3(3, 1.3, 2);
  const box = (x: number, x2: number, y = 1) =>
    new THREE.Box3(new THREE.Vector3(x, y, -2), new THREE.Vector3(x2, y + 0.5, -1.8));

  it('culls only fully covered boxes and leaves a near-clipped wall alone', () => {
    const patches = wallBlockers(floor);
    const covered = (b: THREE.Box3) => patches.some((p) => p.prepare(eye, 0.02) && p.covers(b));
    expect(covered(box(0, 0.2))).toBe(true);
    expect(covered(box(2.5, 3.5))).toBe(false);
    expect(covered(box(0, 3))).toBe(false);
    expect(covered(box(0, 0.3, 4))).toBe(false);
    expect(patches.some((p) => p.prepare(new THREE.Vector3(2, 1.3, 0.01), 0.02))).toBe(false);
  });
  it('leaves a clear view through a window', () => {
    const window = createOpening('window', wall.id, 300);
    const patches = wallBlockers({ ...floor, openings: [window] });
    expect(patches.some((p) => p.prepare(eye, 0.02) && p.covers(box(2.8, 3.2)))).toBe(false);
  });
  it('restores furniture for a nested mirror camera and after an interrupted render', () => {
    const scene = new THREE.Scene(),
      group = new THREE.Group(),
      mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.MeshBasicMaterial(), 1);
    group.name = 'furniture';
    mesh.name = 'furniture:chair';
    mesh.position.set(0.1, 1.25, -2);
    group.add(mesh);
    scene.add(group);
    const visibility = new MobileVisibility();
    visibility.collect(group, [floor]);
    const camera = new THREE.PerspectiveCamera(90, 1, 0.02, 100);
    camera.position.copy(eye);
    const original = scene.onBeforeRender;
    visibility.render(scene, camera, () => {
      expect(mesh.visible).toBe(false);
      const before = scene.onBeforeRender as unknown as (r: unknown, s: THREE.Scene, c: THREE.Camera) => void;
      before({ getRenderTarget: () => null }, scene, camera.clone());
      expect(mesh.visible).toBe(true);
    });
    expect(() =>
      visibility.render(scene, camera, () => {
        expect(mesh.visible).toBe(false);
        throw Error('interrupted');
      }),
    ).toThrow('interrupted');
    expect(mesh.visible).toBe(true);
    expect(scene.onBeforeRender).toBe(original);
    visibility.clear();
  });
});
