import { C } from '../catalog/parts';
import type { Finish } from '../catalog/types';

export type FabricSize = 512 | 1024 | 2048;
export type FinishMap = { name: string; repeat: number; bump: number; roughness: number; max: FabricSize };
const finishes: Record<string, FinishMap> = {
  oak: { name: 'oak', repeat: 1.83, bump: 0.45, roughness: 0.46, max: 2048 },
  walnut: { name: 'walnut', repeat: 1, bump: 0.45, roughness: 0.42, max: 2048 },
  boucle: { name: 'boucle', repeat: 0.36, bump: 0.62, roughness: 0.91, max: 2048 },
  linen: { name: 'linen', repeat: 0.27, bump: 0.54, roughness: 0.88, max: 1024 },
  velvet: { name: 'velvet', repeat: 0.28, bump: 0.4, roughness: 0.8, max: 1024 },
  leather: { name: 'leather', repeat: 0.4, bump: 0.62, roughness: 0.48, max: 1024 },
};
export function finishMap(finish: Finish, color: string): FinishMap | undefined {
  if (finish === 'wood' && color !== C.bark) return finishes[color === C.walnut || color === C.darkWood ? 'walnut' : 'oak'];
  if (finish === 'leather') return finishes.leather;
  if (finish !== 'fabric') return undefined;
  if (color === C.velvet || color === C.fabricBlue) return finishes.velvet;
  const smooth: readonly string[] = [C.pillow, C.linen, C.blanket, C.canvas, C.shade, C.rattan];
  return finishes[smooth.includes(color) ? 'linen' : 'boucle'];
}
export function finishUrl(look: FinishMap, size: FabricSize, kind: string): string {
  return './textures/v1/interior/' + look.name + '/' + kind + '-' + Math.min(size, look.max) + '.webp';
}
