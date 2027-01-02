import { C } from '../catalog/parts';
import type { Finish } from '../catalog/types';

export type FabricSize = 512 | 1024 | 2048;
export type FinishMap = { name: string; repeat: number; bump: number; roughness: number; max: FabricSize };
// The photographed finishes are neutral. Their physical repeat is in metres.
// New scans have pre-calibrated roughness so the same colour can read as very different materials.
export const surfaceFinishes: Readonly<Partial<Record<string, FinishMap>>> = {
  'oak-parquet': { name: 'naturalOak', repeat: 2.4, bump: 0.94, roughness: 1, max: 1024 },
  'oak-light': { name: 'paleOak', repeat: 2.24, bump: 0.86, roughness: 1, max: 1024 },
  walnut: { name: 'walnutPlanks', repeat: 2.1, bump: 0.87, roughness: 1, max: 1024 },
  'carpet-grey': { name: 'loopPile', repeat: 0.465, bump: 0.93, roughness: 1, max: 512 },
  'carpet-beige': { name: 'cutPile', repeat: 0.61, bump: 1.15, roughness: 1, max: 512 },
  marble: { name: 'calacatta', repeat: 2.23, bump: 0.34, roughness: 1, max: 1024 },
};
export const plank = '#c99e77';
const finishes: Record<string, FinishMap> = {
  plank: { name: 'oakPlanks', repeat: 1.55, bump: .65, roughness: .61, max: 1024 },
  ash: { name: 'ash', repeat: 1, bump: 0.52, roughness: 0.8, max: 1024 },
  smoked: { name: 'smoked', repeat: 1, bump: 0.5, roughness: 0.8, max: 1024 },
  chenille: { name: 'chenille', repeat: 0.395, bump: 0.74, roughness: 0.78, max: 1024 },
  suede: { name: 'suede', repeat: 0.32, bump: 0.62, roughness: 0.8, max: 512 },
  hide: { name: 'hide', repeat: 0.3, bump: 0.61, roughness: 0.81, max: 1024 },
  twill: { name: 'twill', repeat: 0.29, bump: 0.66, roughness: 0.78, max: 512 },
  woolRug: { name: 'woolRug', repeat: 0.48, bump: 0.94, roughness: 0.8, max: 512 },
  maple: { name: 'maple', repeat: 1, bump: 0.53, roughness: 0.51, max: 1024 },
  cotton: { name: 'cotton', repeat: 0.264, bump: 0.75, roughness: 0.9, max: 512 },
  waffle: { name: 'waffle', repeat: 0.28, bump: 0.82, roughness: 0.94, max: 512 },
  tweed: { name: 'tweed', repeat: 0.27, bump: 0.78, roughness: 0.88, max: 512 },
  oak: { name: 'oak', repeat: 1.83, bump: 0.45, roughness: 0.46, max: 2048 },
  walnut: { name: 'walnut', repeat: 1, bump: 0.45, roughness: 0.42, max: 2048 },
  boucle: { name: 'boucle', repeat: 0.235, bump: 0.47, roughness: 0.91, max: 2048 },
  linen: { name: 'linen', repeat: 0.27, bump: 0.54, roughness: 0.88, max: 1024 },
  velvet: { name: 'velvet', repeat: 0.28, bump: 0.4, roughness: 0.8, max: 1024 },
  leather: { name: 'leather', repeat: 0.4, bump: 0.62, roughness: 0.48, max: 1024 },
};
/** Solid slab of the live-edge tables, one sheet for the whole board (tools/make_slab.py). */
export const slabFinish: FinishMap = { name: 'slab', repeat: 1, bump: 0.9, roughness: 0.82, max: 1024 };
export function finishMap(finish: Finish, color: string): FinishMap | undefined {
  if (finish === 'wood') {
    if (color === plank) return finishes.plank;
    if (color === C.bark) return undefined;
    if (color === C.wood) return finishes.ash;
    if (color === C.lightWood) return finishes.maple;
    if (color === C.darkWood) return finishes.smoked;
    if (color === C.walnut) return finishes.walnut;
    return finishes.oak;
  }
  if (finish === 'leather') return color === C.leather ? finishes.hide : finishes.leather;
  if (finish !== 'fabric') return undefined;
  if (color === C.rug) return finishes.woolRug;
  if (color === C.rugBlue) return surfaceFinishes['carpet-grey'];
  if (color === C.rugEdge) return finishes.tweed;
  if (color === C.velvet || color === C.velvetGreen) return finishes.velvet;
  if (color === C.fabricBlue || color === '#8aa0b9' || color === C.fabricSlate || color === C.canvas) return finishes.twill;
  if (color === C.pillow || color === C.blanket) return finishes.cotton;
  if (color === C.towel || color === C.towelBlue) return finishes.waffle;
  if (color === C.fabricRust || color === C.fabricGreen || color === '#93a68c') return finishes.suede;
  if (color === C.fabricGrey || color === '#b1b1ab') return finishes.tweed;
  if (color === C.linen || color === C.shade || color === C.rattan) return finishes.linen;
  if (color === C.fabricSand || color === '#d8c8b1' || color === '#d9cfbf') return finishes.chenille;
  return finishes.boucle;
}
export function finishUrl(look: FinishMap, size: FabricSize, kind: string): string {
  return './textures/v1/interior/' + look.name + '/' + kind + '-' + Math.min(size, look.max) + '.webp';
}
