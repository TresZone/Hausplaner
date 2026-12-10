/** Touch screens (phones, tablets): the device's main pointer is a finger. */
export const TOUCH_QUERY = '(pointer: coarse)';

/**
 * Whether a text field may take focus by itself when a form appears ("autoFocus").
 *
 * On phones and tablets that opens the on-screen keyboard at once, before the form is laid out: iOS then does not
 * move the page up, and the keyboard covers the rest of the form (choices and buttons). There the field waits for
 * a tap instead, so the whole form is seen first. With mouse and keyboard the field still gets focus right away.
 */
export function autoFocusText(matchMedia: ((query: string) => { matches: boolean }) | undefined = globalThis.matchMedia?.bind(globalThis)): boolean {
  return !matchMedia?.(TOUCH_QUERY).matches;
}
