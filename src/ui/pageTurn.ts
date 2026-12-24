import { type RefObject, useLayoutEffect } from 'react';
import { WELCOME_EXIT_MS } from './motion';

/**
 * A page that turns from its lower left corner to the upper right. The fold is a straight line that wanders over
 * the page: behind it the page is cut away, and the mirror image of that part lies in front of it as the back of
 * the paper. Every value moves in a straight line with the fold, so two keyframes per layer are exact and the
 * browser can play them without any script in between.
 */

/** Where the page goes (screen coordinates, y down): a little flatter than the diagonal, as a hand would pull it. */
const ANGLE = -Math.PI / 4.4;
const U = { x: Math.cos(ANGLE), y: Math.sin(ANGLE) };
/** Slow while the corner lifts, then one swing. */
const EASING = 'cubic-bezier(0.42, 0.06, 0.58, 0.94)';
/** The page ends a little under the bend, or its soft edge would shine through as a light line. */
const SEAM_PX = 1.5;
/** Beyond every screen (px): the cut only needs to be straight on one side. */
const FAR = 6000;

export interface PageSize {
  readonly width: number;
  readonly height: number;
  /** Free space right of and above the page, which the turned page still has to cross. */
  readonly right: number;
  readonly above: number;
}

const px = (value: number) => `${value.toFixed(2)}px`;

/** Way of a point along the turn, measured from the lower left corner. */
export function alongTurn(page: PageSize, x: number, y: number): number {
  return x * U.x + (y - page.height) * U.y;
}

/** How far the fold has to go until the turned page has left the screen. */
export function turnLength(page: PageSize): number {
  return alongTurn(page, page.width + page.right, -page.above);
}

/** One side of the fold as a clip path in coordinates of the page: `ahead` the part still lying, else the turned one. */
export function sideOfFold(page: PageSize, way: number, ahead: boolean): string {
  const x = way * U.x, y = page.height + way * U.y;
  const s = ahead ? FAR : -FAR;
  const corners = [
    [x - U.y * FAR, y + U.x * FAR],
    [x + U.y * FAR, y - U.x * FAR],
    [x + U.y * FAR + U.x * s, y - U.x * FAR + U.y * s],
    [x - U.y * FAR + U.x * s, y + U.x * FAR + U.y * s],
  ];
  return `polygon(${corners.map(([a, b]) => `${px(a!)} ${px(b!)}`).join(', ')})`;
}

/** Mirrors the page at the fold (transform origin: lower left corner); `lift` moves it a little further, for shadows. */
export function mirrorAtFold(way: number, lift = 0): string {
  const mirror = [1 - 2 * U.x * U.x, -2 * U.x * U.y, -2 * U.x * U.y, 1 - 2 * U.y * U.y].map((value) => value.toFixed(5));
  return `translate(${px((2 * way + lift) * U.x)}, ${px((2 * way + lift) * U.y)}) matrix(${mirror.join(', ')}, 0, 0)`;
}

/** A strip of light or shadow that ends at the fold. */
const strip = (page: PageSize, way: number, width: number) =>
  `translate(${px(way * U.x)}, ${px(page.height + way * U.y)}) rotate(${ANGLE}rad) translate(${px(-width)}, ${px(-FAR / 2)})`;

function layer(parent: HTMLElement, className: string): HTMLElement {
  const element = document.createElement('div');
  element.className = className;
  parent.append(element);
  return element;
}

/** Turns `page`, which lies in `stage`; returns what removes the turned layers again. */
export function turnPage(stage: HTMLElement, page: HTMLElement): () => void {
  if (typeof page.animate !== 'function') return () => undefined;
  const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = page;
  const size: PageSize = { width, height, right: Math.max(0, stage.clientWidth - left - width), above: Math.max(0, top) };
  const end = turnLength(size);
  const radius = getComputedStyle(page).borderRadius;

  const layers = layer(stage, 'page-turn');
  layers.setAttribute('aria-hidden', 'true');
  Object.assign(layers.style, { left: px(left), top: px(top), width: px(width), height: px(height), borderRadius: radius });
  const under = layer(layers, 'page-under');
  const shades = [30, 23, 17, 11, 6, 2].map((lift) => [layer(layers, 'page-shade'), lift] as const);
  const back = layer(layers, 'page-back');
  const bend = Math.min(190, 0.3 * Math.min(width, height) + 40);
  const strips = [[layer(back, 'page-bend'), bend], [layer(under, 'page-gap'), 60]] as const;

  const play = (element: HTMLElement, frame: (way: number) => Keyframe) =>
    element.animate([frame(0), frame(end)], { duration: WELCOME_EXIT_MS, easing: EASING, fill: 'both' });
  const turns = [play(page, (way) => ({ clipPath: sideOfFold(size, way + SEAM_PX, true) }))];
  for (const [element, lift] of [[back, 0] as const, ...shades]) {
    element.style.transformOrigin = '0 100%';
    turns.push(play(element, (way) => ({ clipPath: sideOfFold(size, way, false), transform: mirrorAtFold(way, lift) })));
  }
  for (const [element, wide] of strips) {
    Object.assign(element.style, { width: px(wide), height: px(FAR) });
    turns.push(play(element, (way) => ({ transform: strip(size, way, wide) })));
  }
  return () => {
    for (const turn of turns) turn.cancel();
    layers.remove();
  };
}

/** Turns the page as soon as it is `leaving`. The browser setting "less motion" removes it at once instead. */
export function usePageTurn(stage: RefObject<HTMLElement | null>, page: RefObject<HTMLElement | null>, leaving: boolean): void {
  useLayoutEffect(() => {
    if (leaving && stage.current && page.current) return turnPage(stage.current, page.current);
    return undefined;
  }, [leaving, stage, page]);
}
