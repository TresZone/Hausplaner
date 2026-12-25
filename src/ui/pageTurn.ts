import { type RefObject, useLayoutEffect } from 'react';
import { WELCOME_EXIT_MS } from './motion';

/**
 * A page that turns from its lower left corner to the upper right. The fold is a straight line that wanders over
 * the page. Everything of the page lies ahead of it: the part that still rests, and on top the mirror image of the
 * part already turned, as the back of the paper. So one frame with a straight edge at the fold cuts both, and its
 * content moves against it to stay in place.
 *
 * Only `transform` and `opacity` move: the graphics card plays those in step, also while the app is busy. A moving
 * `clip-path` looks the same in a still, but browsers redraw it now and then and lose the page for some frames.
 */

/** Where the page goes (screen coordinates, y down): a little flatter than the diagonal, as a hand would pull it. */
const ANGLE = -Math.PI / 4.4;
const U = { x: Math.cos(ANGLE), y: Math.sin(ANGLE) };
/** Slow while the corner lifts, then one swing. */
const EASING = 'cubic-bezier(0.42, 0.06, 0.58, 0.94)';
/** Share of the time after which a page smaller than the window dissolves, instead of flying across the app. */
const FADE_FROM = 0.66;
/** Room for the shadow around the page (px). */
const SHADOW_PX = 80;

/** The page in its window (px). */
export interface PageSize {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

const px = (value: number) => `${value.toFixed(2)}px`;

/** Way of a point of the page along the turn, measured from the lower left corner. */
export function alongTurn(page: PageSize, x: number, y: number): number {
  return x * U.x + (y - page.height) * U.y;
}

/** How far the fold has to go: to the upper right corner. */
export function turnLength(page: PageSize): number {
  return alongTurn(page, page.width, 0);
}

/** Size of the frame: from the fold beyond the page in every direction. */
export function frameReach(page: PageSize): number {
  return Math.ceil(Math.hypot(page.width, page.height)) + SHADOW_PX;
}

/** Puts the left edge of the frame on the fold, `reach` to both sides of the way. */
export function frameAtFold(page: PageSize, way: number): string {
  return `translate(${px(page.left + way * U.x)}, ${px(page.top + page.height + way * U.y)}) rotate(${ANGLE}rad) translate(0px, ${px(-frameReach(page))})`;
}

/** The opposite for what lies in the frame: the page rests where it was, its back is mirrored at the fold. */
export function inFrame(page: PageSize, way: number, mirrored: boolean): string {
  return `scale(${mirrored ? -1 : 1}, 1) translate(0px, ${px(frameReach(page))}) rotate(${-ANGLE}rad) translate(${px(-way * U.x)}, ${px(-page.height - way * U.y)})`;
}

/** A strip of light or shadow on the page that ends at the fold. */
const strip = (page: PageSize, way: number, width: number) =>
  `translate(${px(way * U.x)}, ${px(page.height + way * U.y)}) rotate(${ANGLE}rad) translate(${px(-width)}, ${px(-frameReach(page))})`;

function layer(parent: HTMLElement, className: string): HTMLElement {
  const element = document.createElement('div');
  element.className = className;
  parent.prepend(element);
  return element;
}

/**
 * Turns `page`, which lies in `.page-still` in `.page-ahead` in the window (no boxes of their own until then);
 * returns what puts everything back.
 */
export function turnPage(page: HTMLElement): () => void {
  const still = page.parentElement, ahead = still?.parentElement, stage = ahead?.parentElement;
  if (!still || !ahead || !stage || typeof page.animate !== 'function') return () => undefined;
  const size: PageSize = { left: page.offsetLeft, top: page.offsetTop, width: page.offsetWidth, height: page.offsetHeight };
  const card = size.width < stage.clientWidth || size.height < stage.clientHeight;
  const end = turnLength(size), reach = frameReach(size);
  const paper = { width: px(size.width), height: px(size.height), borderRadius: getComputedStyle(page).borderRadius };

  const under = layer(stage, 'page-under');
  Object.assign(under.style, paper, { left: px(size.left), top: px(size.top) });
  const gap = layer(under, 'page-strip page-gap');
  const back = layer(ahead, 'page-back');
  Object.assign(back.style, paper);
  const bend = layer(layer(back, 'page-paper'), 'page-strip page-bend');
  const changed = [ahead, still, page].map((element) => [element, element.style.cssText] as const);
  Object.assign(ahead.style, { display: 'block', width: px(reach), height: px(2 * reach) });
  Object.assign(still.style, { display: 'block', width: paper.width, height: paper.height });
  Object.assign(page.style, { width: paper.width, height: paper.height, maxHeight: 'none' });

  const turns: Animation[] = [];
  const play = (element: HTMLElement, transform: (way: number) => string) =>
    turns.push(element.animate([{ transform: transform(0) }, { transform: transform(end) }], { duration: WELCOME_EXIT_MS, easing: EASING, fill: 'both' }));
  play(ahead, (way) => frameAtFold(size, way));
  play(still, (way) => inFrame(size, way, false));
  play(back, (way) => inFrame(size, way, true));
  const bendWidth = Math.min(190, 0.3 * Math.min(size.width, size.height) + 40);
  for (const [element, width] of [[bend, bendWidth], [gap, 60]] as const) {
    Object.assign(element.style, { width: px(width), height: px(2 * reach) });
    play(element, (way) => strip(size, way, width));
  }
  if (card)
    for (const element of [ahead, under])
      turns.push(element.animate([{ opacity: 1 }, { opacity: 1, offset: FADE_FROM }, { opacity: 0 }], { duration: WELCOME_EXIT_MS, fill: 'both' }));
  return () => {
    for (const turn of turns) turn.cancel();
    for (const element of [under, back]) element.remove();
    for (const [element, css] of changed) element.style.cssText = css;
  };
}

/** Turns the page as soon as it is `leaving`. The browser setting "less motion" removes it at once instead. */
export function usePageTurn(page: RefObject<HTMLElement | null>, leaving: boolean): void {
  useLayoutEffect(() => (leaving && page.current ? turnPage(page.current) : undefined), [leaving, page]);
}
