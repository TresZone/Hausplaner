import { C } from '../catalog/parts';
import type { Finish } from '../catalog/types';

export type FabricSize = 512 | 1024 | 2048;
export type FinishMap = { name: string; repeat: number; bump: number; roughness: number; max: FabricSize };
export const parquet: FinishMap = { name: 'parquet', repeat: 3.4, bump: 1.55, roughness: 1, max: 1024 };
const finishes: Record<string, FinishMap> = {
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
export function finishMap(finish: Finish, color: string): FinishMap | undefined {
  if (finish === 'wood' && color === C.lightWood) return finishes.maple;
  if (finish === 'wood' && color !== C.bark) return finishes[color === C.walnut || color === C.darkWood ? 'walnut' : 'oak'];
  if (finish === 'leather') return finishes.leather;
  if (finish !== 'fabric') return undefined;
  if (color === C.velvet || color === C.fabricBlue) return finishes.velvet;
  if (color === C.pillow || color === C.blanket) return finishes.cotton;
  if (color === C.towel || color === C.towelBlue) return finishes.waffle;
  if (color === C.rug || color === C.rugEdge || color === C.rugBlue || color === C.fabricRust || color === C.fabricGreen)
    return finishes.tweed;
  const smooth: readonly string[] = [C.linen, C.canvas, C.shade, C.rattan];
  return finishes[smooth.includes(color) ? 'linen' : 'boucle'];
}
export function finishUrl(look: FinishMap, size: FabricSize, kind: string): string {
  return './textures/v1/interior/' + look.name + '/' + kind + '-' + Math.min(size, look.max) + '.webp';
}
