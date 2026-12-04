/**
 * Keeps the app pinned to the screen on phones.
 *
 * iOS (above all the installed web app) sometimes leaves the page scrolled after the phone is rotated to
 * landscape and back: the whole app then sits too high (the top bar under the clock), the bottom shows what
 * should be hidden, and taps land in the wrong place. The app itself never scrolls (only panels inside it do),
 * so any scroll of the page is a leftover and can safely be reset. The app height also follows the real
 * window height, because "100dvh" is not always updated after a rotation.
 */

/** The parts of `window` that are used here (a small interface, so tests can pass a fake). */
export interface ViewportWindow {
  readonly scrollX: number;
  readonly scrollY: number;
  readonly innerHeight: number;
  scrollTo(x: number, y: number): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
  setTimeout(handler: () => void, ms: number): number;
  clearTimeout(id: number): void;
  readonly visualViewport?: {
    addEventListener(type: string, listener: () => void): void;
    removeEventListener(type: string, listener: () => void): void;
  } | null;
}

export interface ViewportDocument {
  readonly documentElement: { scrollTop: number; style: { setProperty(name: string, value: string): void } };
  readonly body: { scrollTop: number } | null;
  readonly activeElement: { tagName: string; isContentEditable?: boolean } | null;
  getElementById(id: string): { scrollTop: number; scrollLeft: number } | null;
}

/** CSS variable with the real window height in px (used by `.app` in styles.css). */
export const APP_HEIGHT_VAR = '--app-height';

/** iOS reports the new size a little after a rotation, so look again after these delays (ms). */
const SETTLE_DELAYS = [120, 400, 1000] as const;

/** While a text field has focus the keyboard may scroll the page on purpose: leave it alone then. */
function isTyping(doc: ViewportDocument): boolean {
  const active = doc.activeElement;
  if (!active) return false;
  const tag = active.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable === true;
}

/** Scrolls the page back to the top left and updates the app height. Returns true if it had to scroll. */
export function pinViewport(win: ViewportWindow, doc: ViewportDocument): boolean {
  doc.documentElement.style.setProperty(APP_HEIGHT_VAR, `${Math.round(win.innerHeight)}px`);
  if (isTyping(doc)) return false;
  // "overflow: hidden" boxes can still be scrolled by the browser (rotation, focus), so check #root too
  const root = doc.getElementById('root');
  const scrolled =
    win.scrollX !== 0 ||
    win.scrollY !== 0 ||
    doc.documentElement.scrollTop !== 0 ||
    (doc.body?.scrollTop ?? 0) !== 0 ||
    (root !== null && (root.scrollTop !== 0 || root.scrollLeft !== 0));
  if (!scrolled) return false;
  win.scrollTo(0, 0);
  doc.documentElement.scrollTop = 0;
  if (doc.body) doc.body.scrollTop = 0;
  if (root) {
    root.scrollTop = 0;
    root.scrollLeft = 0;
  }
  return true;
}

/** Starts watching rotation, resizing and page scrolling. Returns a function that stops it. */
export function installViewportGuard(win: ViewportWindow, doc: ViewportDocument): () => void {
  let timers: number[] = [];
  const pin = () => void pinViewport(win, doc);
  const pinAndSettle = () => {
    pin();
    timers.forEach((id) => win.clearTimeout(id));
    timers = SETTLE_DELAYS.map((delay) => win.setTimeout(pin, delay));
  };
  // Keyboard closed: iOS often leaves the page shifted by the keyboard height
  const onFocusOut = () => {
    timers.push(win.setTimeout(pin, 120));
  };

  const windowEvents: ReadonlyArray<[string, () => void]> = [
    ['orientationchange', pinAndSettle],
    ['resize', pinAndSettle],
    ['pageshow', pinAndSettle],
    ['scroll', pin],
    ['focusout', onFocusOut],
  ];
  const viewportEvents: ReadonlyArray<[string, () => void]> = [
    ['resize', pinAndSettle],
    ['scroll', pin],
  ];
  windowEvents.forEach(([type, listener]) => win.addEventListener(type, listener));
  viewportEvents.forEach(([type, listener]) => win.visualViewport?.addEventListener(type, listener));
  pin();

  return () => {
    windowEvents.forEach(([type, listener]) => win.removeEventListener(type, listener));
    viewportEvents.forEach(([type, listener]) => win.visualViewport?.removeEventListener(type, listener));
    timers.forEach((id) => win.clearTimeout(id));
    timers = [];
  };
}
