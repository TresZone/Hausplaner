import { describe, expect, it, vi } from 'vitest';
import { programLimit, textureBytes, untilDone } from '../viewer3d/gentleLoad';
import { UltraWatch, type WatchStore } from '../viewer3d/ultraWatch';
import viewerSource from '../viewer3d/Viewer3D.ts?raw';
import { ledCode } from '../viewer3d/accentField';

/** What is on the disk of a PC: `finish` only gets there a little later. */
function disk() {
  const state = { started: null as string | null, finished: null as string | null, unsaved: null as string | null };
  const store: WatchStore = {
    started: async () => state.started,
    start: async (id) => void (state.started = id),
    finished: () => state.unsaved ?? state.finished,
    finish: (id) => void (state.unsaved = id),
  };
  return {
    store,
    save: () => { state.finished = state.unsaved ?? state.finished; },
    /** The PC freezes and is switched off: whatever did not reach the disk is gone. */
    switchOff: () => { state.unsaved = null; },
  };
}

describe('Ultra after a PC froze', () => {
  it('is not loaded again after the PC was switched off hard, and may be chosen again afterwards', async () => {
    const pc = disk();
    const before = new UltraWatch(pc.store);
    expect(await before.begin()).toBe(true);
    before.end();
    pc.save();
    // Froze right after the start, with nothing saved but the mark
    expect(await new UltraWatch(pc.store).begin()).toBe(true);
    pc.switchOff();
    const after = new UltraWatch(pc.store);
    expect(await after.begin()).toBe(false);
    expect(await after.begin()).toBe(true);
  });

  it('counts closing the page or leaving Ultra as a proper end, also while it still starts', async () => {
    const pc = disk();
    const watch = new UltraWatch(pc.store);
    const starting = watch.begin();
    watch.end();
    const again = watch.begin();
    expect(await starting).toBe(true);
    expect(await again).toBe(true);
    watch.end();
    expect(await new UltraWatch(pc.store).begin()).toBe(true);
  });

  it('works without storage', async () => {
    const blocked: WatchStore = { started: () => Promise.reject(new Error('blocked')), start: async () => undefined, finished: () => null, finish: () => undefined };
    expect(await new UltraWatch(blocked).begin()).toBe(true);
  });
});

describe('Portions for the graphics card', () => {
  it('leaves most of the processor free while shaders are translated', () => {
    expect([undefined, 2, 8, 16, 64].map(programLimit)).toEqual([2, 2, 2, 5, 6]);
  });

  it('counts the memory of a texture with its smaller copies', () => {
    expect(textureBytes({ width: 2048, height: 2048 })).toBe(Math.round((2048 * 2048 * 16) / 3));
    expect(textureBytes(undefined)).toBe(0);
  });

  it('waits for the graphics card, but not forever, and frees the fence', () => {
    let time = 0, busy = 3;
    const gl = {
      SYNC_GPU_COMMANDS_COMPLETE: 0x9117, TIMEOUT_EXPIRED: 0x911b,
      fenceSync: () => ({}) as WebGLSync, flush: vi.fn(), deleteSync: vi.fn(),
      clientWaitSync: () => (busy-- > 0 ? 0x911b : 0x911c),
    } as const;
    expect([...untilDone(gl, 80, () => time)]).toEqual([80, 80, 80, 80]);
    expect(gl.flush).toHaveBeenCalledTimes(1);
    busy = Infinity;
    const steps = untilDone(gl, 80, () => (time += 500));
    expect([...steps].length).toBeLessThan(6);
    expect(gl.deleteSync).toHaveBeenCalledTimes(2);
  });

  it('never draws the shadows of all lamps in one picture on PCs', () => {
    expect(viewerSource).toContain('if (this.desktopVisit) yield* this.drawLampShadows(92, 95);');
    expect(viewerSource).toMatch(/if \(this\.desktopVisit && !this\.photo && object\.shadow\.map\) \{\s+if \(!this\.staleLamps\.includes\(object\)\) this\.staleLamps\.push\(object\);/);
  });

  it('does not start over while it waits for the mark on the disk', () => {
    expect(viewerSource).toMatch(/\*prepareVisit\(\): Generator<number> \{\s+this\.needsRebuild = false;/);
  });

  it('gives the loop over light strips an upper limit', () => {
    expect(ledCode).toContain('min(int(addr.y),512)');
  });
});
