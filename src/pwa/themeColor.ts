// Colour of the top bar per theme (matches --surface in styles.css).
export const THEME_COLORS = { light: '#ffffff', dark: '#1b1d21' } as const;

/**
 * Colour behind the phone's status bar (clock, battery) and of the browser bars: always the dark top-bar
 * tone, in both colour modes. styles.css paints the page background (which iOS 26 samples for the status
 * bar of the installed app) in the same colour, and index.html and the manifest start with it.
 */
export const STATUS_BAR_COLOR = THEME_COLORS.dark;

/**
 * Keeps the browser / installed-app status bar dark whatever theme is chosen in the app (not only the
 * system setting), and tells the browser which colour scheme the app's controls use.
 */
export function syncThemeColor(theme: 'light' | 'dark'): void {
  if (typeof document === 'undefined') return;
  const tags = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  tags.forEach((tag, i) => {
    if (i === 0) {
      tag.removeAttribute('media');
      tag.content = STATUS_BAR_COLOR;
    } else tag.remove();
  });
  document.documentElement.style.colorScheme = theme;
}

/**
 * Switches the page to a colour mode: the CSS variables follow `data-theme` on <html>.
 * Called before React draws anything (main.tsx) and before each paint after a change (App, layout effect),
 * so the app never shows a frame in the wrong colours (that was the short flicker on opening).
 */
export function applyTheme(theme: 'light' | 'dark', root: HTMLElement | undefined = globalThis.document?.documentElement): void {
  if (!root) return;
  root.dataset.theme = theme;
  syncThemeColor(theme);
}
