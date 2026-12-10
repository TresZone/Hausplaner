import { describe, expect, it } from 'vitest';
import {
  installKeyboardViewport,
  KEYBOARD_OPEN_CLASS,
  revealScroll,
  VISIBLE_HEIGHT_VAR,
  VISIBLE_TOP_VAR,
  visibleArea,
} from '../pwa/keyboardViewport';
import { autoFocusText, TOUCH_QUERY } from '../ui/textFocus';

/**
 * Reported on the iPhone: "Neue Zeichnung" opened the keyboard right away, and the keyboard covered the choices
 * and the buttons below the name field; the same in the address search of the plot dialog. iOS does not shrink
 * the page for the keyboard, so the fixed dialogs reached under it and their buttons could not be scrolled up.
 */

// Source files are read as text (no Node types in this project, hence the loose typing of the module)
const fs = (await import(/* @vite-ignore */ `node:${'fs'}`)) as { readFileSync(path: URL, encoding: 'utf8'): string };
const readFileSync = (path: URL, encoding: 'utf8') => fs.readFileSync(path, encoding);
const styles = readFileSync(new URL('../ui/styles.css', import.meta.url), 'utf8');

describe('text fields on phones', () => {
  it('do not take focus by themselves on touch screens (the keyboard would cover the form)', () => {
    expect(autoFocusText((query) => ({ matches: query === TOUCH_QUERY }))).toBe(false);
    expect(autoFocusText(() => ({ matches: false }))).toBe(true);
    expect(autoFocusText(undefined)).toBe(true);
  });

  it('the welcome screen and the plot dialog use that rule instead of a fixed autoFocus', () => {
    for (const file of ['WelcomeDialog.tsx', 'PlotDialog.tsx']) {
      const source = readFileSync(new URL(`../ui/${file}`, import.meta.url), 'utf8');
      expect(source).toContain('autoFocusText()');
      // Only buttons (no keyboard) may still focus themselves
      const inputs = source.match(/<input[^>]*>/gs) ?? [];
      for (const input of inputs) expect(input).not.toMatch(/autoFocus(?!=\{focus)/);
    }
  });
});

describe('on-screen keyboard', () => {
  it('finds the part of the screen above the keyboard', () => {
    // iPhone 13: 844 px high, keyboard 336 px, page not moved
    expect(visibleArea(844, { height: 508, offsetTop: 0 }, true)).toEqual({ top: 0, height: 508 });
    // iOS moved the page up by 200 px to show the field
    expect(visibleArea(844, { height: 508, offsetTop: 200 }, false)).toBeNull();
    expect(visibleArea(844, { height: 508, offsetTop: 100 }, true)).toEqual({ top: 100, height: 508 });
    // A browser toolbar is no keyboard, and without a focused text field there is none either
    expect(visibleArea(844, { height: 790, offsetTop: 0 }, true)).toBeNull();
    expect(visibleArea(844, { height: 508, offsetTop: 0 }, false)).toBeNull();
  });

  it('scrolls a form so its buttons show above the keyboard, but keeps the field in view', () => {
    const view = { top: 0, bottom: 508 };
    // Name field at 300, form (with the buttons) ends at 700: scroll up by 204 (700 + 12 margin - 508)
    expect(revealScroll({ top: 300, bottom: 352 }, { top: 280, bottom: 700 }, view)).toBe(204);
    // A very tall form: only until the field reaches the top (300 - 12)
    expect(revealScroll({ top: 300, bottom: 352 }, { top: 280, bottom: 1400 }, view)).toBe(288);
    // Already in view: nothing to do
    expect(revealScroll({ top: 100, bottom: 152 }, { top: 80, bottom: 400 }, view)).toBe(0);
    // Field above the visible part: scroll back down to it
    expect(revealScroll({ top: -50, bottom: 2 }, { top: -60, bottom: 300 }, view)).toBe(-62);
  });

  it('marks the page while the keyboard is open and publishes the visible part', () => {
    const listeners = new Map<string, () => void>();
    const viewport = {
      height: 844,
      offsetTop: 0,
      addEventListener: (type: string, listener: () => void) => listeners.set(`viewport:${type}`, listener),
      removeEventListener: (type: string) => listeners.delete(`viewport:${type}`),
    };
    const classes = new Set<string>();
    const vars = new Map<string, string>();
    const frames: Array<() => void> = [];
    const doc = {
      activeElement: { tagName: 'BODY' } as unknown,
      documentElement: {
        clientHeight: 844,
        classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) },
        style: { setProperty: (name: string, value: string) => vars.set(name, value), removeProperty: (name: string) => vars.delete(name) },
      },
      addEventListener: (type: string, listener: () => void) => listeners.set(`doc:${type}`, listener),
      removeEventListener: (type: string) => listeners.delete(`doc:${type}`),
    };
    const win = {
      innerHeight: 844,
      visualViewport: viewport,
      requestAnimationFrame: (callback: () => void) => frames.push(callback),
      cancelAnimationFrame: () => {},
      setTimeout: (callback: () => void) => {
        callback();
        return 0;
      },
    };
    const stop = installKeyboardViewport(win as unknown as Window, doc as unknown as Document);
    expect(classes.has(KEYBOARD_OPEN_CLASS)).toBe(false);

    // Tap into the name field: the keyboard opens
    doc.activeElement = { tagName: 'INPUT', type: 'text' };
    listeners.get('doc:focusin')!();
    viewport.height = 508;
    listeners.get('viewport:resize')!();
    expect(classes.has(KEYBOARD_OPEN_CLASS)).toBe(true);
    expect(vars.get(VISIBLE_HEIGHT_VAR)).toBe('508px');
    expect(vars.get(VISIBLE_TOP_VAR)).toBe('0px');
    // Once laid out, the form is scrolled into view
    expect(frames).toHaveLength(1);

    // Keyboard closed
    doc.activeElement = { tagName: 'BODY' };
    viewport.height = 844;
    listeners.get('doc:focusout')!();
    expect(classes.has(KEYBOARD_OPEN_CLASS)).toBe(false);
    expect(vars.has(VISIBLE_HEIGHT_VAR)).toBe(false);

    stop();
    expect([...listeners.keys()]).toEqual([]);
  });

  it('dialogs and the welcome screen shrink to the part above the keyboard', () => {
    expect(styles).toMatch(/:root\.keyboard-open \.dialog-backdrop \{[^}]*top: var\(--visible-top[^}]*height: var\(--visible-height/);
    expect(styles).toMatch(/:root\.keyboard-open \.export-dialog \{[^}]*max-height: calc\(var\(--visible-height/);
  });
});

describe('update notice on the welcome screen', () => {
  it('sits right below the choices instead of being pushed to the bottom of the screen', () => {
    // "margin-top: auto" took all free space above the notice: the welcome content moved up, the notice down
    const rule = /\.update-banner\.inline \{([^}]*)\}/.exec(styles)![1]!;
    expect(rule).not.toMatch(/margin-top:\s*auto/);
  });
});
