/**
 * Registers the generated service worker (see serviceWorkerPlugin.ts) so the app can be
 * installed and starts offline. Skipped in the dev server, in the single-file build
 * (opened via file://) and in browsers without service worker support.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || import.meta.env.MODE === 'single') return;
  if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((error: unknown) => {
      console.warn('Service worker registration failed', error);
    });
  });
}
