import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, createWall } from '../model/factory';
import { createReflector, clipReflection, MirrorReflections } from '../viewer3d/mirrors';
import { MobileVisibility } from '../viewer3d/mobileVisibility';
import { DesktopWalkFrames, visitTextures } from '../viewer3d/visitPreparation';

describe('desktop walks', () => {
  it('prepares shared maps once, including surfaces behind the camera, and skips reflection targets', () => {
    const scene = new THREE.Scene();
    const map = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const normalMap = map.clone();
    const target = new THREE.WebGLRenderTarget();
    const material = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap: target.texture });
    const behind = new THREE.Mesh(new THREE.BoxGeometry(), [material, new THREE.MeshBasicMaterial({ map })]);
    behind.position.z = 5;
    const hidden = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: map.clone() }));
    hidden.visible = false;
    scene.add(behind, hidden, new THREE.Mesh(new THREE.BoxGeometry(), material));
    const textures = visitTextures(scene);
    expect(textures.size).toBe(2);
    expect(textures.has(map) && textures.has(normalMap)).toBe(true);
    target.dispose();
  });

  it('keeps the settled view until a step, a turn, or an external change', () => {
    const frames = new DesktopWalkFrames(), eye = new THREE.PerspectiveCamera();
    const draw = (dirty = false) => frames.update(eye, dirty);
    expect([draw(), draw(), draw(), draw()]).toEqual([true, true, false, false]);
    eye.rotation.y += .001;
    expect([draw(), draw(), draw()]).toEqual([true, true, false]);
    eye.position.z += .01;
    expect([draw(), draw(), draw()]).toEqual([true, true, false]);
    expect([draw(true), draw(true), draw(), draw()]).toEqual([true, true, true, false]);
  });

  it('scissors the horizontally mirrored projection with a safety margin or falls back at the eye plane', () => {
    const camera = new THREE.PerspectiveCamera(90, 1, .01, 50);
    const mirror = createReflector({ shape: 'rect', x: 100, y: -200, z: 0, w: 80, h: 80 });
    const target = mirror.getRenderTarget();
    target.setSize(400, 400);
    mirror.updateMatrixWorld();
    clipReflection(mirror, camera.projectionMatrix);
    expect(target.scissorTest).toBe(true);
    expect(target.scissor.x).toBeCloseTo(57, -1);
    expect(target.scissor.z).toBeGreaterThanOrEqual(86);
    expect(target.scissor.x + target.scissor.z).toBeLessThan(150);
    expect(target.scissor.y + target.scissor.w / 2).toBeCloseTo(200);
    mirror.position.set(0, 0, 0);
    mirror.rotation.y = Math.PI / 3;
    mirror.updateMatrixWorld();
    clipReflection(mirror, camera.projectionMatrix);
    expect(target.scissorTest).toBe(false);
    expect(target.scissor.toArray()).toEqual([0, 0, 400, 400]);
    mirror.dispose();
  });

  it('leaves out rooms behind a wall in a reflection, but never uses the walls behind the glass for that', () => {
    const wall = (y: number) => createWall({ x: -1000, y }, { x: 1000, y });
    // The glass lies in the wall at z = 0; the mirrored eye is behind it, at z = -2
    const floor = { ...createEmptyProject().floors[0]!, elevation: 0, height: 250, walls: [wall(-100), wall(0), wall(400)], openings: [] };
    const scene = new THREE.Scene(), content = new THREE.Group(), group = new THREE.Group();
    group.name = 'furniture';
    scene.add(content.add(group));
    const chair = (z: number) => {
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshBasicMaterial(), 1);
      mesh.name = 'furniture:chair';
      mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0.5, z));
      group.add(mesh);
      return mesh;
    };
    const near = chair(2), far = chair(6);
    const visibility = new MobileVisibility();
    visibility.collect(content, [floor]);
    const eye = new THREE.PerspectiveCamera(75, 1, 0.04, 50);
    eye.position.set(0, 1.5, 2);
    eye.updateMatrixWorld();
    const mirrored = new THREE.PerspectiveCamera(75, 1, 2, 50);
    mirrored.position.set(0, 1.5, -2);
    mirrored.rotation.y = Math.PI;
    mirrored.updateMatrixWorld();
    const target = new THREE.WebGLRenderTarget(400, 400);
    target.scissorTest = true;
    target.scissor.set(10, 10, 380, 380);
    const renderer = { getRenderTarget: () => target } as THREE.WebGLRenderer;
    visibility.render(scene, eye, () => {
      scene.onBeforeRender(renderer, scene, mirrored, null!, null!, null!);
      expect([near.visible, far.visible]).toEqual([true, false]);
      scene.onAfterRender(renderer, scene, mirrored, null!, null!, null!);
    }, new THREE.Group());
    expect([near.visible, far.visible]).toEqual([true, true]);
    // Also without a garden, and for a mirror so close that the whole reflection is drawn
    target.scissorTest = false;
    visibility.render(scene, eye, () => {
      scene.onBeforeRender(renderer, scene, mirrored, null!, null!, null!);
      expect([near.visible, far.visible]).toEqual([true, false]);
      scene.onAfterRender(renderer, scene, mirrored, null!, null!, null!);
    });
    expect([near.visible, far.visible]).toEqual([true, true]);
  });

  it('leaves out pieces that share a model when none of them is in sight, although their common box is', () => {
    const scene = new THREE.Scene(), content = new THREE.Group(), group = new THREE.Group();
    group.name = 'furniture';
    scene.add(content.add(group));
    const trees = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 4, 1), new THREE.MeshBasicMaterial(), 2);
    trees.name = 'furniture:tree';
    group.add(trees);
    const place = (...x: number[]) => x.forEach((value, i) => trees.setMatrixAt(i, new THREE.Matrix4().makeTranslation(value, 2, -5)));
    const eye = new THREE.PerspectiveCamera(60, 1, 0.04, 100);
    eye.position.y = 1.6;
    const visible = () => {
      const visibility = new MobileVisibility();
      visibility.collect(content, []);
      let seen = true;
      visibility.render(scene, eye, () => void (seen = trees.visible));
      return seen;
    };
    place(-20, 20);
    expect(visible()).toBe(false);
    place(-20, 0);
    expect(visible()).toBe(true);
  });

  it('draws only the part of a reflection that the mirror shows, also on phones (no window reflections)', () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(75, 1, .04, 100);
    const mirror = createReflector({ shape: 'rect', x: 0, y: -300, z: 0, w: 80, h: 80 });
    scene.add(mirror);
    scene.updateMatrixWorld(true);
    const mirrors = new MirrorReflections();
    mirrors.collect(scene);
    mirrors.update(camera, { count: 1, scale: 1, width: 400, height: 400 });
    const target = mirror.getRenderTarget();
    expect(mirrors.active).toEqual([mirror]);
    expect(target.scissorTest).toBe(true);
    expect(target.scissor.z).toBeLessThan(150);
    mirrors.release(scene);
  });

  it('clips turf in a reflection independently of the eye, then restores it for the next pass', () => {
    const scene = new THREE.Scene(), garden = new THREE.Group();
    scene.add(garden);
    const patch = (x: number) => {
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 1);
      mesh.name = 'garden-turf';
      mesh.boundingBox = new THREE.Box3(new THREE.Vector3(x, 0, -3), new THREE.Vector3(x + .2, .1, -2.7));
      garden.add(mesh);
      return mesh;
    };
    const left = patch(-1), right = patch(1), behind = patch(-4);
    const view = new THREE.PerspectiveCamera(90, 1, .01, 50);
    const mirror = view.clone();
    mirror.position.x = -2;
    mirror.updateMatrixWorld();
    const target = new THREE.WebGLRenderTarget(400, 400);
    target.scissorTest = true;
    target.scissor.set(0, 0, 200, 400);
    const renderer = { getRenderTarget: () => target } as THREE.WebGLRenderer;
    const visible = () => [left.visible, right.visible, behind.visible];
    const visibility = new MobileVisibility();
    visibility.render(scene, view, () => {
      expect(visible()).toEqual([true, true, false]);
      scene.onBeforeRender(renderer, scene, mirror, null!, null!, null!);
      expect(visible()).toEqual([false, false, true]);
      scene.onAfterRender(renderer, scene, mirror, null!, null!, null!);
      expect(visible()).toEqual([true, true, false]);
    }, garden);
    expect(visible()).toEqual([true, true, true]);
    target.dispose();
  });
});
