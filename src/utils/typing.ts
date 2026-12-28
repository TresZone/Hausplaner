/**
 * True when a key press goes to a field the user types into (text input, text area, select, editable text).
 * Keyboard shortcuts must leave those keys alone: e.g. the walk mode took the space bar for jumping, so an
 * address typed in a dialog opened during a walk lost its spaces.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const element = target as { tagName?: unknown; isContentEditable?: unknown };
  if (element.isContentEditable === true) return true;
  return typeof element.tagName === 'string' && ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName.toUpperCase());
}

/** True while a dialog covers the app: keys then belong to the dialog, not to the plan behind it. */
export function dialogOpen(): boolean {
  return document.querySelector('[aria-modal="true"]') !== null;
}
