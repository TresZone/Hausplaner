import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorStore } from '../editor2d/editorState';
import { BusyBar } from '../ui/BusyBar';
import { BusyTracker, PAINT_FRAMES, nextPaint } from '../utils/busy';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('busy line', () => {
  it('shows while at least one job runs', () => {
    const busy = new BusyTracker();
    expect(busy.active).toBe(false);
    const endScene = busy.begin();
    const endTextures = busy.begin();
    expect(busy.get().jobs).toBe(2);
    endScene();
    endScene(); // ending twice changes nothing
    expect(busy.active).toBe(true);
    endTextures();
    expect(busy.active).toBe(false);
    expect(busy.get().jobs).toBe(0);
  });

  it('starts a job only after the line could be drawn, and always ends it', async () => {
    const busy = new BusyTracker();
    let ranWhileBusy = false;
    const result = await busy.run(() => {
      ranWhileBusy = busy.active;
      return 42;
    });
    expect(result).toBe(42);
    expect(ranWhileBusy).toBe(true);
    expect(busy.active).toBe(false);

    await expect(busy.run(() => Promise.reject(new Error('kaputt')))).rejects.toThrow('kaputt');
    expect(busy.active).toBe(false);

    // The job waits for the next paint: right after run() it has not started yet
    let started = false;
    const pending = busy.run(() => {
      started = true;
    });
    expect(busy.active).toBe(true);
    expect(started).toBe(false);
    await pending;
    expect(started).toBe(true);
  });

  it('notifies listeners (the line appears and disappears)', () => {
    const busy = new BusyTracker();
    const seen: number[] = [];
    busy.subscribe(() => seen.push(busy.get().jobs));
    const end = busy.begin();
    end();
    expect(seen).toEqual([1, 0]);
  });

  it('nextPaint resolves outside the browser too', async () => {
    await expect(nextPaint()).resolves.toBeUndefined();
  });

  it('waits several frames, so the line is surely on screen before a job blocks the page', async () => {
    const frames: Array<() => void> = [];
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => frames.push(callback));
    let painted = false;
    const waiting = nextPaint().then(() => {
      painted = true;
    });
    for (let frame = 1; frame <= PAINT_FRAMES; frame++) {
      expect(painted).toBe(false);
      frames.shift()!();
      await Promise.resolve();
    }
    await waiting;
    expect(painted).toBe(true);
    expect(PAINT_FRAMES).toBeGreaterThanOrEqual(2);
  });

  it('is part of every editor, so every slow job can use it', () => {
    const editor = new EditorStore('floor');
    expect(editor.busy).toBeInstanceOf(BusyTracker);
  });

  it('renders a thin progress line only while busy', () => {
    const busy = new BusyTracker();
    expect(renderToStaticMarkup(createElement(BusyBar, { busy }))).toBe('');
    busy.begin();
    const html = renderToStaticMarkup(createElement(BusyBar, { busy }));
    expect(html).toContain('class="busy-bar"');
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-label="Lädt …"');
  });
});
