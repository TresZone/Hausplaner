import type { FrameColor, Opening, WindowShade } from '../model/types';

/** Sun protection in front of windows and terrace doors (Opening.shade, format 23): roller shutters and external blinds. */

export const SHADE_KINDS: ReadonlyArray<{ readonly id: WindowShade['kind']; readonly name: string }> = [
  { id: 'shutter', name: 'Rollladen' },
  { id: 'raffstore', name: 'Raffstore' },
];

/** Windows and the large glass doors to the terrace can have one. */
export const canHaveShade = (opening: Pick<Opening, 'kind' | 'doorStyle'>): boolean =>
  opening.kind === 'window' || opening.doorStyle === 'terrace' || opening.doorStyle === 'lift-slide';

export const shadeOf = (opening: Opening): WindowShade | undefined => (canHaveShade(opening) ? opening.shade : undefined);

/** Color of slats and rails: its own, otherwise the outer color of the window. */
export const shadeColor = (opening: Opening): FrameColor => opening.shade?.color ?? opening.frameOutside ?? 'white';

/** Lowered slats of a blind still let this much of the daylight between them. */
const BETWEEN_SLATS = 0.25;

/** The part of an opening the daylight comes through: share of its area, and the middle of the free part (cm above the floor). */
export function daylightPart(opening: Opening): { readonly share: number; readonly middle: number } {
  const shade = shadeOf(opening);
  const closed = shade ? Math.min(Math.max(shade.closed, 0), 100) / 100 : 0;
  const free = 1 - closed;
  const slats = shade?.kind === 'raffstore' ? closed * BETWEEN_SLATS : 0;
  const share = free + slats;
  const middle = share > 0 ? (free * (free / 2) + slats * (free + closed / 2)) / share : 0.5;
  return { share, middle: opening.sillHeight + opening.height * middle };
}
