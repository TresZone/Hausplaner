/**
 * Keeps forms usable while the on-screen keyboard is open (phones, tablets).
 *
 * iOS (and Chrome on Android since version 108) does not make the page smaller when the keyboard opens: the
 * keyboard simply covers the lower part of it. Dialogs and the welcome screen are fixed to the screen, so their
 * lower part (e.g. the buttons "Zurück" and "Los geht's") lay under the keyboard and could not even be scrolled
 * into view. While the keyboard is open, the visible part of the screen is published as CSS variables, the
 * dialogs shrink to it (styles.css, ".keyboard-open"), and the form with the focused field is scrolled so its
 * buttons show above the keyboard.
 */

/** Class on <html> while the keyboard covers part of the page. */
export const KEYBOARD_OPEN_CLASS = 'keyboard-open';
/** Top of the visible part of the page in px (iOS may move the page up for the keyboard). */
export const VISIBLE_TOP_VAR = '--visible-top';
/** Height of the visible part of the page in px (above the keyboard). */
export const VISIBLE_HEIGHT_VAR = '--visible-height';

/** Less than this is not a keyboard (e.g. the browser's toolbar coming and going), in px. */
const MIN_KEYBOARD_HEIGHT = 120;
/** Space kept between the form and the keyboard, in px. */
const MARGIN = 12;

export interface VisibleArea {
  readonly top: number;
  readonly height: number;
}

interface VisualViewportLike {
  readonly height: number;
  readonly offsetTop: number;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

/**
 * The part of the page that is not covered by the keyboard, or null when no keyboard is open.
 * `layoutHeight` is the page height without keyboard; `viewport` is the visible part (window.visualViewport).
 */
export function visibleArea(layoutHeight: number, viewport: { height: number; offsetTop: number }, typing: boolean): VisibleArea | null {
  if (!typing) return null;
  const covered = layoutHeight - viewport.offsetTop - viewport.height;
  if (!(covered >= MIN_KEYBOARD_HEIGHT)) return null;
  return { top: Math.max(0, Math.round(viewport.offsetTop)), height: Math.round(viewport.height) };
}

interface Span {
  readonly top: number;
  readonly bottom: number;
}

/**
 * How far to scroll (px, positive = content moves up) so that the whole form (`group`) shows in the scroll box
 * (`view`), its bottom with a small margin. The focused field itself always stays visible: a form taller than
 * the box is scrolled only until the field reaches the top.
 */
export function revealScroll(field: Span, group: Span, view: Span): number {
  const wanted = group.bottom + MARGIN - view.bottom;
  if (wanted <= 0) return Math.min(0, field.top - MARGIN - view.top);
  return Math.max(0, Math.min(wanted, field.top - MARGIN - view.top));
}

/** True for elements that open the keyboard. */
function isTextField(element: Element | null): element is HTMLElement {
  if (!element) return false;
  if ((element as HTMLElement).isContentEditable) return true;
  if (element.tagName === 'TEXTAREA') return true;
  if (element.tagName !== 'INPUT') return false;
  const type = (element as HTMLInputElement).type;
  return !['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'].includes(type);
}

/** The nearest ancestor that scrolls vertically. */
function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}

/** Scrolls the form of the focused field into view inside its dialog. */
function revealFocusedForm(doc: Document): void {
  const field = doc.activeElement;
  if (!isTextField(field)) return;
  const box = scrollParent(field);
  if (!box) return;
  const group = field.closest('form') ?? field;
  const delta = revealScroll(field.getBoundingClientRect(), group.getBoundingClientRect(), box.getBoundingClientRect());
  if (delta !== 0) box.scrollTop += delta;
}

/** Starts following the keyboard. Returns a function that stops it. */
export function installKeyboardViewport(win: Window, doc: Document): () => void {
  const viewport = win.visualViewport as VisualViewportLike | null;
  if (!viewport) return () => {};
  const root = doc.documentElement;
  let open = false;
  let frame = 0;

  const update = (focusChanged = false) => {
    // The page height without keyboard: the layout viewport does not shrink for it
    const layoutHeight = Math.max(root.clientHeight, win.innerHeight);
    const area = visibleArea(layoutHeight, viewport, isTextField(doc.activeElement));
    const wasOpen = open;
    open = area !== null;
    if (area) {
      root.style.setProperty(VISIBLE_TOP_VAR, `${area.top}px`);
      root.style.setProperty(VISIBLE_HEIGHT_VAR, `${area.height}px`);
      root.classList.add(KEYBOARD_OPEN_CLASS);
    } else if (wasOpen) {
      root.classList.remove(KEYBOARD_OPEN_CLASS);
      root.style.removeProperty(VISIBLE_TOP_VAR);
      root.style.removeProperty(VISIBLE_HEIGHT_VAR);
    }
    // Once the dialogs have their new size: show the buttons of the form above the keyboard
    if (open && (!wasOpen || focusChanged)) {
      win.cancelAnimationFrame(frame);
      frame = win.requestAnimationFrame(() => revealFocusedForm(doc));
    }
  };
  const onViewport = () => update();
  const onFocusIn = () => update(true);
  // After the keyboard closed the field may keep focus (iOS "Fertig"): look again a moment later
  const onFocusOut = () => win.setTimeout(() => update(), 150);

  viewport.addEventListener('resize', onViewport);
  viewport.addEventListener('scroll', onViewport);
  doc.addEventListener('focusin', onFocusIn);
  doc.addEventListener('focusout', onFocusOut);
  update();
  return () => {
    viewport.removeEventListener('resize', onViewport);
    viewport.removeEventListener('scroll', onViewport);
    doc.removeEventListener('focusin', onFocusIn);
    doc.removeEventListener('focusout', onFocusOut);
    win.cancelAnimationFrame(frame);
  };
}
