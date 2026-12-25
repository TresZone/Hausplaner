import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyProject } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import { BACKDROP_MS, GUIDE_LINES, HOUSE_SKETCH, PLAN_SKETCH, shapeLength, shapePath } from '../ui/sketchBackdrop';
import { SketchBackdrop } from '../ui/SketchBackdrop';
import { GLYPHS, WORDMARK_MS, WORDMARK_TIMING, wordmarkLayout } from '../ui/sketchLettering';
import { SketchWordmark } from '../ui/SketchWordmark';
import { WelcomeDialog } from '../ui/WelcomeDialog';
import { WELCOME_EXIT_MS } from '../ui/motion';
import { alongTurn, frameAtFold, frameReach, inFrame, turnLength, turnPage } from '../ui/pageTurn';

const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe('sketched "Hausplaner" lettering', () => {
  const layout = wordmarkLayout();

  it('has its own drawn shape for every letter (no font file needed)', () => {
    for (const char of 'Hausplaner') expect(GLYPHS[char], char).toBeDefined();
    // H a u s p l a n e r: 3 + 2 + 2 + 1 + 2 + 1 + 2 + 2 + 1 + 2 strokes
    expect(layout.ink).toHaveLength(18);
    for (const stroke of layout.ink) {
      expect(stroke.d.startsWith('M')).toBe(true);
      expect(stroke.length).toBeGreaterThan(5);
      expect(stroke.d).not.toContain('NaN');
    }
  });

  it('keeps all lines inside the picture', () => {
    const [minX, minY, width, height] = layout.viewBox.split(' ').map(Number) as [number, number, number, number];
    const all = [...layout.ink, ...layout.sketch, ...layout.guides].map((part) => part.d);
    for (const d of all) {
      // Path data alternates x and y (arcs: the radii and flags come first, then the end point)
      for (const segment of d.split(/(?=[MLA])/)) {
        const values = numbers(segment.slice(1));
        const [x, y] = segment[0] === 'A' ? values.slice(-2) : values;
        expect(x).toBeGreaterThanOrEqual(minX);
        expect(x).toBeLessThanOrEqual(minX + width);
        expect(y).toBeGreaterThanOrEqual(minY);
        expect(y).toBeLessThanOrEqual(minY + height);
      }
    }
  });

  it('first the guide lines, then the dashed sketch, then the ink – in reading order', () => {
    const t = WORDMARK_TIMING;
    const guideDelays = layout.guides.map((g) => g.delay);
    const sketchDelays = layout.sketch.map((s) => s.delay);
    const inkDelays = layout.ink.map((s) => s.delay);
    expect(Math.min(...guideDelays)).toBeLessThan(Math.min(...sketchDelays));
    expect(Math.min(...sketchDelays)).toBeLessThan(Math.min(...inkDelays));
    // The sketch runs letter by letter, the ink stroke by stroke
    expect(sketchDelays).toEqual([...sketchDelays].sort((a, b) => a - b));
    expect(inkDelays).toEqual([...inkDelays].sort((a, b) => a - b));
    // Many short dashes, the ink never starts a stroke before the previous one ended
    expect(layout.sketch.length).toBeGreaterThan(60);
    for (let i = 1; i < layout.ink.length; i++) {
      const previous = layout.ink[i - 1]!;
      expect(layout.ink[i]!.delay).toBeGreaterThanOrEqual(previous.delay + previous.duration - 0.002);
    }
    const last = layout.ink[layout.ink.length - 1]!;
    expect(last.delay + last.duration).toBeLessThanOrEqual(t.settleStart);
  });

  it('is short: everything is finished after about two and a half seconds', () => {
    expect(WORDMARK_MS).toBeLessThanOrEqual(2600);
    const latest = Math.max(...[...layout.guides, ...layout.sketch].map((p) => p.delay));
    expect(latest * 1000).toBeLessThan(WORDMARK_MS);
  });

  it('renders as one labelled picture with the ink dash as long as each stroke', () => {
    const html = renderToStaticMarkup(createElement(SketchWordmark));
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Hausplaner"');
    const inkStrokes = [...html.matchAll(/stroke-dasharray:([\d.]+) ([\d.]+);--len:([\d.]+)/g)];
    expect(inkStrokes).toHaveLength(layout.ink.length);
    for (const [, dash, gap, len] of inkStrokes) {
      // Hidden at the start (offset past the dash and the round cap), fully drawn at offset 0
      expect(Number(len)).toBeGreaterThan(Number(dash));
      expect(Number(gap)).toBeGreaterThan(Number(len));
    }
    expect(html).toContain('--delay:');
    // No external font or file is loaded
    expect(html).not.toMatch(/href|url\(|<text/);
  });

  it('sits on the welcome screen, at the first start and when coming back', () => {
    const props = {
      onContinue: () => undefined,
      onTutorial: () => undefined,
      onNew: () => undefined,
      onOpen: () => Promise.resolve(false),
      onDismiss: () => undefined,
    };
    for (const project of [createEmptyProject(), createSampleProject()]) {
      const html = renderToStaticMarkup(createElement(WelcomeDialog, { project, ...props }));
      const logo = html.indexOf('welcome-logo');
      const wordmark = html.indexOf('class="wordmark"');
      const title = html.indexOf('id="welcome-title"');
      expect(logo).toBeGreaterThan(0);
      expect(wordmark).toBeGreaterThan(logo);
      expect(title).toBeGreaterThan(wordmark);
    }
  });
});

describe('sketch lines behind the welcome screen', () => {
  const sketches = [HOUSE_SKETCH, PLAN_SKETCH];

  it('draws each sketch stroke by stroke, the pen never in two places at once', () => {
    for (const sketch of sketches) {
      expect(sketch.strokes.length).toBeGreaterThan(5);
      for (let i = 1; i < sketch.strokes.length; i++) {
        const previous = sketch.strokes[i - 1]!;
        expect(sketch.strokes[i]!.delay).toBeGreaterThanOrEqual(previous.delay + previous.duration - 0.002);
      }
      for (const stroke of sketch.strokes) {
        expect(stroke.length).toBeGreaterThan(0);
        expect(stroke.d).not.toContain('NaN');
      }
    }
  });

  it('keeps every line inside its little drawing', () => {
    for (const sketch of sketches) {
      const [, , width, height] = sketch.viewBox.split(' ').map(Number) as [number, number, number, number];
      for (const part of [...sketch.strokes, ...sketch.helpers]) {
        for (const segment of part.d.split(/(?=[MLA])/)) {
          const values = numbers(segment.slice(1));
          const [x, y] = segment[0] === 'A' ? values.slice(-2) : values;
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(width);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(height);
        }
      }
    }
  });

  it('measures lines and the door swing correctly', () => {
    expect(shapeLength({ kind: 'polyline', points: [[0, 0], [3, 4], [3, 10]] })).toBeCloseTo(11);
    expect(shapeLength({ kind: 'arc', center: [0, 0], radius: 10, from: 0, to: 90 })).toBeCloseTo(5 * Math.PI);
    expect(shapePath({ kind: 'arc', center: [0, 0], radius: 10, from: 0, to: 90 })).toBe('M10 0A10 10 0 0 1 0 10');
  });

  it('is finished about together with the lettering and then stays still', () => {
    expect(BACKDROP_MS).toBeLessThanOrEqual(WORDMARK_MS + 300);
    expect(GUIDE_LINES.length).toBeGreaterThanOrEqual(4);
    for (const line of GUIDE_LINES) {
      expect(line.position).toBeGreaterThanOrEqual(0);
      expect(line.position).toBeLessThanOrEqual(100);
    }
  });

  it('lies behind the content of the welcome screen and is hidden from screen readers', () => {
    const html = renderToStaticMarkup(createElement(SketchBackdrop));
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toMatch(/href|url\(|<text/);
    const welcome = renderToStaticMarkup(
      createElement(WelcomeDialog, {
        project: createEmptyProject(),
        onContinue: () => undefined,
        onTutorial: () => undefined,
        onNew: () => undefined,
        onOpen: () => Promise.resolve(false),
        onDismiss: () => undefined,
      }),
    );
    // First child of the card, so the content is painted above it
    expect(welcome.indexOf('class="welcome-art"')).toBeLessThan(welcome.indexOf('welcome-hero'));
    expect(welcome.indexOf('class="welcome-art"')).toBeGreaterThan(welcome.indexOf('role="dialog"'));
  });
});

// The test runner turns CSS imports into empty strings, so the stylesheet is read as a file
// (no Node types in this project, hence the loose typing of the module)
const fs = (await import(/* @vite-ignore */ `node:${'fs'}`)) as { readFileSync(path: URL, encoding: 'utf8'): string };
const styles = fs.readFileSync(new URL('../ui/styles.css', import.meta.url), 'utf8');

describe('leaving the welcome screen like a sheet torn off a notepad', () => {
  const props = {
    onContinue: () => undefined,
    onTutorial: () => undefined,
    onNew: () => undefined,
    onOpen: () => Promise.resolve(false),
    onDismiss: () => undefined,
  };

  it('has no small print at the bottom any more', () => {
    for (const project of [createEmptyProject(), createSampleProject()]) {
      const html = renderToStaticMarkup(createElement(WelcomeDialog, { project, ...props }));
      expect(html).not.toContain('welcome-note');
      expect(html).not.toContain('Deine Pläne bleiben auf deinem Gerät');
    }
  });

  type Matrix = [number, number, number, number, number, number];
  const times = (m: Matrix, n: Matrix): Matrix => [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
  /** What a list of CSS transform functions does to a point. */
  const matrix = (css: string): Matrix =>
    [...css.matchAll(/(\w+)\(([^)]*)\)/g)].reduce<Matrix>((all, [, name, values]) => {
      const [a, b] = numbers(values!) as [number, number];
      if (name === 'translate') return times(all, [1, 0, 0, 1, a, b]);
      if (name === 'scale') return times(all, [a, 0, 0, b, 0, 0]);
      expect(name).toBe('rotate');
      return times(all, [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]);
    }, [1, 0, 0, 1, 0, 0]);
  const at = (m: Matrix, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] as const;
  // A card in the middle of a PC window, and a phone
  const pages = [{ left: 380, top: 60, width: 520, height: 680 }, { left: 0, top: 0, width: 430, height: 932 }];

  it('turns like a page: what still lies stays in place, the fold goes from the lower left to the upper right', () => {
    for (const page of pages) {
      const end = turnLength(page), reach = frameReach(page);
      const corners = [[0, 0], [page.width, 0], [page.width, page.height], [0, page.height]] as const;
      const visible = (way: number, x: number, y: number) => at(matrix(inFrame(page, way, false)), x, y)[0] >= -0.05;
      for (const way of [0, end / 3, end / 2, end]) {
        const frame = matrix(frameAtFold(page, way));
        for (const [x, y] of corners) {
          const [sx, sy] = at(times(frame, matrix(inFrame(page, way, false))), x, y);
          expect(Math.hypot(sx - page.left - x, sy - page.top - y)).toBeLessThan(0.05);
          // The back mirrors every point to the other side of the fold, and the frame is large enough for both
          const lying = at(matrix(inFrame(page, way, false)), x, y), back = at(matrix(inFrame(page, way, true)), x, y);
          expect(back[0]).toBeCloseTo(-lying[0], 1);
          expect(back[1]).toBeCloseTo(lying[1], 1);
          expect(Math.abs(lying[0])).toBeLessThan(reach);
          expect(lying[1] > 0 && lying[1] < 2 * reach).toBe(true);
        }
      }
      expect(corners.every(([x, y]) => visible(0, x, y))).toBe(true);
      expect(corners.some(([x, y]) => visible(end + 1, x, y))).toBe(false);
      const half = alongTurn(page, page.width / 2, page.height / 2);
      expect([visible(half, 0, page.height), visible(half, page.width, 0)]).toEqual([false, true]);
    }
    // Long enough to see, short enough not to hold anybody up
    expect(WELCOME_EXIT_MS).toBeGreaterThanOrEqual(500);
    expect(WELCOME_EXIT_MS).toBeLessThanOrEqual(1100);
  });

  it('moves nothing but transform and opacity: a moving clip-path made the page vanish for some frames', () => {
    const moved: Keyframe[] = [];
    const element = (parent: object | null, width: number): Record<string, unknown> => ({
      parentElement: parent, style: { cssText: '' }, offsetLeft: 380, offsetTop: 60, offsetWidth: width, offsetHeight: 680,
      clientWidth: width, clientHeight: 800, prepend: () => undefined, remove: () => undefined,
      animate: (frames: Keyframe[]) => { moved.push(...frames); return { cancel: () => undefined }; },
    });
    vi.stubGlobal('document', { createElement: () => element(null, 0) });
    vi.stubGlobal('getComputedStyle', () => ({ borderRadius: '20px' }));
    try {
      const page = element(element(element(element(null, 1280), 0), 0), 520);
      turnPage(page as unknown as HTMLElement)();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(moved.length).toBeGreaterThan(8);
    for (const frame of moved) expect(Object.keys(frame).filter((key) => !['transform', 'opacity', 'offset'].includes(key))).toEqual([]);
  });

  it('marks the screen as leaving, so taps already reach the app underneath', () => {
    const html = renderToStaticMarkup(createElement(WelcomeDialog, { project: createSampleProject(), leaving: true, ...props }));
    expect(html).toContain('welcome-backdrop leaving');
    expect(html).toContain('inert');
    expect(styles).toMatch(/\.welcome-backdrop\.leaving \{[^}]*pointer-events: none/);
  });
});
