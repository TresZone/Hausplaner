// Colour of the top bar per theme (matches --surface in styles.css).
export const THEME_COLORS = { light: '#ffffff', dark: '#1b1d21' } as const;

/**
 * Makes the browser / installed-app status bar follow the theme chosen in the app,
 * not just the system setting. Replaces the media-dependent theme-color tags of index.html.
 */
export function syncThemeColor(theme: 'light' | 'dark'): void {
  if (typeof document === 'undefined') return;
  const tags = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  tags.forEach((tag, i) => {
    if (i === 0) {
      tag.removeAttribute('media');
      tag.content = THEME_COLORS[theme];
    } else tag.remove();
  });
  document.documentElement.style.colorScheme = theme;
}
