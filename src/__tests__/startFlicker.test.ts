import { describe, expect, it } from 'vitest';
import { applyTheme } from '../pwa/themeColor';

// Source files are read as text (no Node types in this project, hence the loose typing of the module)
const fs = (await import(/* @vite-ignore */ `node:${'fs'}`)) as { readFileSync(path: URL, encoding: 'utf8'): string };
const source = (path: string) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');

describe('no flicker when the app opens', () => {
  it('switches the page to the colour mode via data-theme on <html>', () => {
    const root = { dataset: {} as DOMStringMap } as HTMLElement;
    applyTheme('dark', root);
    expect(root.dataset.theme).toBe('dark');
    applyTheme('light', root);
    expect(root.dataset.theme).toBe('light');
  });

  it('sets the colour mode before React draws the first frame', () => {
    // Cause of the flicker: the theme was only set after the first paint, so dark mode showed one light frame
    const main = source('../main.tsx');
    const apply = main.indexOf('applyTheme(loadTheme())');
    expect(apply).toBeGreaterThan(0);
    expect(apply).toBeLessThan(main.indexOf('createRoot('));
  });

  it('applies later changes before the browser paints (layout effect, not a normal effect)', () => {
    const app = source('../ui/App.tsx');
    expect(app).toContain('useLayoutEffect(() => applyTheme(theme), [theme])');
    expect(app).not.toMatch(/useEffect\(\(\) => \{\s*document\.documentElement\.dataset\.theme/);
  });

  it('on phones the welcome screen is there from the first frame (the plan never shines through)', () => {
    const styles = source('../ui/styles.css');
    expect(styles).toMatch(
      /@media \(max-width: 760px\) \{\s*\.welcome-backdrop:not\(\.leaving\), \.welcome-backdrop:not\(\.leaving\) \.welcome \{ animation: none; \}/,
    );
  });
});
