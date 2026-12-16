import { C, PLANTER_PROFILE, POT_PROFILE, ball, box, cyl, disc, item, lathe, leafCrown, prism, rbox } from '../parts';
import type { CatalogItem, Part } from '../types';

/** Plants and decoration. */

/** Pot with soil, a few stems and a leafy crown. */
function plant(w: number, h: number, potW: number, potH: number, pot: string = C.pot): Part[] {
  const crownBottom = potH + (h - potH) * 0.28;
  return [
    lathe(0, 0, 0, potW, potW, potH, pot, POT_PROFILE),
    cyl(0, 0, potH - 1.6, potW * 0.86, potW * 0.86, 1.8, C.soil),
    cyl(-potW * 0.1, 0, potH, 2, 2, (h - potH) * 0.5, C.darkWood, { pitch: -8 }),
    cyl(potW * 0.12, potW * 0.05, potH, 2, 2, (h - potH) * 0.45, C.darkWood, { pitch: 10 }),
    ...leafCrown(0, 0, crownBottom, w, w, h - crownBottom),
  ];
}

/** Big leaves leaning outwards around the pot (Monstera). */
function bigLeaves(count: number, radius: number, zMin: number, zMax: number): Part[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * 360 + (i % 2) * 17;
    const rad = (angle * Math.PI) / 180;
    const r = radius * (0.7 + (i % 3) * 0.15);
    const z = zMin + ((zMax - zMin) * ((i * 7) % count)) / count;
    return ball(Math.cos(rad) * r, Math.sin(rad) * r, z, 30, 5, 26, i % 2 ? C.leaf : C.leafDark, { pitch: 55, rotation: angle + 90 });
  });
}

export const DECOR_ITEMS: CatalogItem[] = [
  item('plant-large', 'Zimmerpflanze, groß', 'decor', [60, 60, 160], plant(60, 160, 38, 38, C.potGrey)),
  item('plant-small', 'Zimmerpflanze, klein', 'decor', [32, 32, 60], plant(32, 60, 20, 18)),
  item('plant-monstera', 'Monstera', 'decor', [90, 90, 140], [
    lathe(0, 0, 0, 40, 40, 36, C.white, PLANTER_PROFILE, { finish: 'ceramic' }),
    cyl(0, 0, 34.4, 34, 34, 1.8, C.soil),
    ...[0, 72, 144, 216, 288].map((angle, i) => cyl(0, 0, 36, 1.6, 1.6, 50 + i * 6, C.leafDark, { pitch: 25, rotation: angle })),
    ...bigLeaves(9, 26, 60, 98),
  ]),
  item('cactus', 'Kaktus', 'decor', [30, 30, 90], [
    lathe(0, 0, 0, 26, 26, 22, C.pot, POT_PROFILE),
    cyl(0, 0, 20.5, 22, 22, 1.8, C.soil),
    lathe(0, 0, 22, 14, 14, 68, C.leafDark, [[0, 0], [0.45, 0], [0.5, 0.15], [0.5, 0.9], [0.32, 0.98], [0, 1]]),
    rbox(8, 0, 46, 9, 5, 5, C.leafDark, 2.4),
    lathe(11, 0, 46, 6, 6, 22, C.leafDark, [[0, 0], [0.5, 0], [0.5, 0.85], [0.3, 0.97], [0, 1]]),
    rbox(-8, 0, 58, 9, 5, 5, C.leafDark, 2.4),
    lathe(-11, 0, 58, 5, 5, 16, C.leafDark, [[0, 0], [0.5, 0], [0.5, 0.85], [0.3, 0.97], [0, 1]]),
  ]),
  item('vanity-set', 'Seifenspender und Tiegel auf Steintablett', 'decor', [14,26,21], [
    rbox(0,0,0,14,26,1.55,C.marble,.68),
    lathe(0,-5,1.55,8.2,8.2,14.3,'#623f2a',
      [[0,0],[.44,0],[.486,.018],[.5,.045],[.5,.765],[.483,.805],[.405,.84],[.2,.9],[.18,1],[0,1]],{finish:'screen'}),
    cyl(0,-5,5.3,8.29,8.29,5.6,'#dbcbaf',{finish:'paint'}),
    cyl(0,-5,14.7,3.8,3.8,2.4,C.blackMetal),
    cyl(0,-5,16.85,1.35,1.35,2.95,C.brass),
    rbox(0,-2.95,19.6,2.3,6.7,1.4,C.blackMetal,.45),
    cyl(0,-.2,18.95,1.22,1.22,.98,C.blackMetal),
    lathe(0,5.9,1.55,9.5,9.5,5.8,'#a7ad96',[[0,0],[.39,0],[.47,.05],[.5,.14],[.5,.94],[.475,1],[0,1]],{finish:'ceramic'}),
    cyl(0,5.9,7.24,9.35,9.35,.45,C.brass),
    cyl(0,5.9,7.66,9.56,9.56,1.45,C.walnut),
  ], {elevation:84}),
  item('eucalyptus-vase', 'Eukalyptus in Keramikvase', 'decor', [44,44,56], [
    lathe(0,0,0,19,19,22,'#686358',[[0,0],[.31,0],[.4,.04],[.49,.21],[.5,.47],[.46,.65],[.27,.83],[.215,.91],[.22,1],[.174,1],[.172,.84],[0,.4]],{finish:'ceramic'}),
    ...Array.from({length:6},(_,i)=>ball(Math.cos(i*2.4)*10,Math.sin(i*2.4)*10,23+3*i,12,10,16,C.leaf)),
  ], {elevation:75}),
  item('coffee-tray','Holztablett mit Kerze und Tasse','decor',[41,24,16],[
    rbox(0,0,0,41,24,1.9,C.walnut,.82),
    cyl(-10,1,1.9,13,13,1.3,C.ceramic),
    lathe(-10,1,3.2,9,9,8,'#cab698',[[0,0],[.36,0],[.45,.2],[.5,1],[.46,1],[.44,.86],[0,.8]],{finish:'ceramic'}),
    cyl(-10,1,10,8,8,.09,'#492314'),
    cyl(11,-3,1.9,9,9,13,'#674834',{finish:'screen'}),
    cyl(11,-3,14.9,8.3,8.3,.25,C.linen),cyl(11,-3,15.1,.3,.3,.9,C.black),
    cyl(2,5,1.9,7.5,7.5,6.6,C.potGrey),cyl(2,5,8.5,7,7,.2,C.linen),
  ],{elevation:42}),
  item('vase-branches', 'Vase mit Zweigen', 'decor', [40, 40, 120], [
    lathe(0, 0, 0, 24, 24, 50, C.ceramic, [[0, 0], [0.32, 0], [0.48, 0.2], [0.5, 0.45], [0.3, 0.8], [0.18, 0.92], [0.22, 1], [0, 1]]),
    ...[-14, -5, 6, 15].map((pitch, i) => cyl(0, 0, 48, 0.9, 0.9, 60 - i * 5, C.bark, { pitch, rotation: i * 50 })),
    ...([[-6, -2, 98], [7, 4, 95], [-2, 8, 104], [3, -9, 100]] as const).map(([x, y, z]) => ball(x, y, z, 9, 9, 7, C.leafLight)),
  ]),
  item('fruit-bowl', 'Obstschale', 'decor', [30, 30, 13], [
    prism(0, 0, 0, 30, 30, 8, C.ceramic, { radius: 15, hollow: { rim: 1, depth: 6, radius: 13, taper: 4, bottomRadius: 4 } }),
    ball(-4, -3, 3, 8, 8, 8, '#c0392b'),
    ball(4, -2, 3, 7.5, 7.5, 7.5, '#e1a73b'),
    ball(0, 5, 3.5, 8, 8, 8, '#8db04a'),
    ball(1, 0, 5, 7, 7, 7, '#c0392b'),
  ], { elevation: 75 }),
  item('mirror', 'Spiegel', 'decor', [60, 4, 160], [
    rbox(0, -0.5, 0, 60, 3, 160, C.oak, 0.8),
    box(0, 1.5, 4, 52, 1, 152, C.mirror),
  ], { againstWall: true, elevation: 20 }),
  item('mirror-round', 'Spiegel, rund', 'decor', [70, 4, 70], [
    prism(0, 0.5, 33.5, 70, 70, 3, C.brass, { radius: 35, hollow: { rim: 3, depth: 0, through: true, radius: 32 }, pitch: 90 }),
    disc(0, 0, 35, 65, 2, C.mirror),
  ], { againstWall: true, elevation: 120 }),
  item('picture', 'Bild', 'decor', [80, 3, 60], [
    box(0, -0.5, 0, 80, 2, 60, C.darkWood),
    box(0, 0.75, 3, 74, 0.5, 54, C.white),
    box(0, 1.1, 10, 58, 0.4, 40, '#7f9fb8'),
    box(-12, 1.35, 10, 20, 0.3, 18, '#c9a35d'),
    box(14, 1.35, 30, 16, 0.3, 14, '#a0594a'),
  ], { againstWall: true, elevation: 130 }),
  item('wall-clock', 'Wanduhr', 'decor', [35, 4, 35], [
    disc(0, -0.5, 17.5, 35, 2.8, C.blackMetal),
    disc(0, 0.6, 17.5, 32, 0.8, C.white),
    box(0, 1.2, 17, 1, 0.4, 13, C.black),
    box(4, 1.5, 16.6, 9, 0.4, 1.4, C.black),
    disc(0, 1.6, 17.5, 2, 0.6, C.black),
  ], { againstWall: true, elevation: 180 }),
  item('curtain', 'Vorhang', 'decor', [150, 12, 250], [
    rbox(0, -3, 245, 150, 2.4, 2.4, C.blackMetal, 1.1),
    ...Array.from({ length: 9 }, (_, i) => cyl(-66 + i * 16.5, i % 2 ? 1.5 : -1.5, 2, 18, 6, 243, C.linen)),
  ], { againstWall: true }),
];
