// Developer tool. Run with Node and sharp, passing a folder of Poly Haven
// 1k JPGs named <asset>-Diffuse1k.jpg, -nor_gl1k.jpg and -Rough1k.jpg.
// All authored repeats are periodic. No texture synthesis runs on the render thread.
const sharp = require('sharp');
const fs = require('node:fs');
const path = require('node:path');
const raw = { width: 1024, height: 1024, channels: 3 };
const frac = (x) => x - Math.floor(x);
const rand = (x, y) => frac(Math.sin(x * 127.1 + y * 311.7 + 37.5) * 43758.5453);
const smooth = (x) => x * x * (3 - 2 * x);
const clamp = (x) => Math.min(1, Math.max(0, x));
function noise(x, y, n) {
  x = frac(x) * n;
  y = frac(y) * n;
  const i = Math.floor(x),
    j = Math.floor(y);
  const a = smooth(frac(x)),
    b = smooth(frac(y));
  const row = (k) => rand(i, k) * (1 - a) + rand((i + 1) % n, k) * a;
  return row(j) * (1 - b) + row((j + 1) % n) * b;
}
const sources = {
  // Wood scans oriented vertically, independently cut to staggered lengths.
  naturalOak: { asset: 'white_oak_veneer', boards: 12, contrast: 1.55, gloss: 0.43 },
  paleOak: { asset: 'oak_veneer_03', boards: 14, rotate: true, contrast: 2, gloss: 0.5 },
  walnutPlanks: { asset: 'smoked_walnut_veneer', boards: 10, rotate: true, contrast: 0.79, gloss: 0.38 },
  ash: { asset: 'ash_veneer', rotate: true, contrast: 1.54, gloss: 0.45, large: true },
  smoked: { asset: 'smoked_walnut_veneer', rotate: true, contrast: 0.9, gloss: 0.42, large: true },
  chenille: { asset: 'knitted_fleece', contrast: 1.16, gloss: 0.87, large: true },
  suede: { asset: 'scuba_suede', contrast: 2.1, gloss: 0.82 },
  hide: { asset: 'leather_white', contrast: 1.68, gloss: 0.46, large: true },
  twill: { asset: 'denim_fabric_04', contrast: 1.26, gloss: 0.88 },
  loopPile: { asset: 'knitted_fleece', pile: 1, contrast: 1.08, gloss: 0.96 },
  cutPile: { asset: 'scuba_suede', pile: 2, contrast: 1.87, gloss: 0.91 },
  woolRug: { asset: 'rough_linen', pile: 3, contrast: 1.18, gloss: 0.92 },
  calacatta: { asset: 'marble_rock_01', marble: true, contrast: 0.35, gloss: 0.2, large: true },
};
async function prepare(name, opt) {
  const folder = path.join(__dirname, '../public/textures/v1/interior', name);
  fs.mkdirSync(folder, { recursive: true });
  async function get(kind) {
    const src = sharp(path.join(process.argv[2], opt.asset + '-' + kind + '1k.jpg'));
    if (opt.rotate) src.rotate(90);
    src.resize(1024, 1024, { fit: 'fill' });
    if (kind !== 'nor_gl') src.greyscale();
    return src.raw().toBuffer();
  }
  const [base, normal, rough] = await Promise.all(['Diffuse', 'nor_gl', 'Rough'].map(get));
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const mean = avg(base),
    gloss = avg(rough);
  const colorOut = new Uint8ClampedArray(3 * base.length),
    roughOut = new Uint8ClampedArray(base.length),
    normalOut = new Uint8ClampedArray(colorOut.length);
  for (let y = 0; y < 1024; y++)
    for (let x = 0; x < 1024; x++) {
      const u = x / 1024,
        v = y / 1024,
        i = y * 1024 + x;
      let a = u,
        b = v,
        shade = 0,
        warm = 0,
        wear = 0,
        dx = 0,
        dy = 0;
      if (opt.boards) {
        // Split each lane into two pieces. A board bevel is only a few mm wide.
        const k = Math.floor(u * opt.boards),
          t = frac(u * opt.boards);
        const j = frac(v + rand(k, 13)),
          cut = 0.38 + 0.25 * rand(k, 14);
        const board = 2 * k + (j < cut ? 0 : 1);
        const z = j < cut ? j : j - cut;
        const end = (j < cut ? cut : 1 - cut) - z;
        a = frac(t * 0.16 + rand(board, 27));
        b = frac(z * 1.58 + rand(board, 6));
        const sx = ((t < 0.5 ? t : t - 1) * 1024) / opt.boards,
          sy = (z < end ? z : -end) * 1024;
        const lip = (d) => Math.sign(d) * Math.exp(-Math.abs(d) * 1.5);
        const gap = Math.exp(-Math.min(Math.abs(sx), Math.abs(sy)) * 2);
        dx = lip(sx) * 40;
        dy = lip(sy) * 40;
        warm = (rand(board, 4) - 0.5) * 12;
        shade = 20 * (rand(board, 19) - 0.5) - gap * 66;
        wear = gap * 0.25 + 0.06 * (rand(board, 20) - 0.5) + 0.06 * (noise(u, v, 8) - 0.5);
      }
      const p = Math.floor(a * 1024) + Math.floor(b * 1024) * 1024;
      let grey = 197 + opt.contrast * (base[p] - mean) + shade;
      if (name === 'chenille') {
        // Slub yarns: broad changes in ply, then alternating warp and weft.
        // Leave variation at several scales so the lower mip levels keep the weave.
        const warp = noise(u + 0.007 * noise(u, v, 8), v, 64);
        const weft = noise(v + 0.002 * noise(u, v, 5), u, 96);
        const ply = noise(u * 3, v, 14) + noise(u, v * 3, 18) - 1;
        const loops = Math.sin((u * 70 + 0.18 * warp) * Math.PI * 2) * Math.cos((v * 74 + 0.24 * weft) * Math.PI * 2);
        grey += 13 * ply + 26 * (warp + weft - 1) + 17 * loops;
        dx += (warp - 0.5) * 68;
        dy += (weft - 0.5) * 72;
        wear = 0.1 * ply;
      }
      if (name === 'hide') {
        // Soft creasing on the leather, with a shallower gloss along rubbed areas.
        const crease = noise(u + 0.068 * noise(u, v, 5), v, 18);
        const grain = Math.exp(-Math.abs(crease - 0.5) * 37);
        const polish = noise(u, v, 6) - 0.5;
        grey += 28 * polish - 18 * grain;
        wear = 0.16 * polish + 0.085 * grain;
        dy += 16 * grain;
      }
      if (opt.pile) {
        const stroke = noise(u, v, 6) - 0.5;
        const tuft = rand(x, y) - 0.5;
        const knit = Math.sin((u * 64 + v * 4) * Math.PI * 2) * Math.cos(v * 128 * Math.PI);
        grey += stroke * 18 + tuft * 37 + (opt.pile === 1 ? 10 : 3) * knit;
        dx += tuft * 71;
        dy += (rand(y, x) - 0.5) * 70;
        if (opt.pile === 3) {
          const diamond = Math.min(Math.abs(frac(u + v) - 0.5), Math.abs(frac(u - v) - 0.5));
          grey -= smooth(clamp((0.052 - diamond) * 108)) * 49;
          grey += smooth(clamp((0.028 - diamond) * 150)) * 37;
        }
      }
      if (opt.marble) {
        // A family of mineral seams embedded in a honed slab, without grout.
        const stone = (base[p] - mean) / 255;
        const drift = 0.37 * noise(u, v, 3) + 0.112 * noise(u, v, 8) + 0.06 * noise(u, v, 20) + 0.013 * noise(u, v, 78) + 0.01 * stone;
        const line = Math.abs(frac(v + u + drift) - 0.5);
        const fork = Math.abs(frac(v + u + drift + noise(u, v, 5) * 0.24) - 0.5);
        const vein = Math.exp(-line * 148) + 0.32 * Math.exp(-line * 19) + 0.68 * Math.exp(-fork * 300);
        grey = 205 + stone * 37 - 68 * vein + 12 * (noise(u, v, 6) - 0.5);
        warm = 4 - 9 * vein;
        wear = vein * 0.07;
      }
      colorOut[3 * i] = grey + warm;
      colorOut[3 * i + 1] = grey;
      colorOut[3 * i + 2] = grey - warm;
      const nx = normal[3 * p] - 128,
        ny = normal[3 * p + 1] - 128;
      const scale = opt.marble ? 0.075 : opt.boards ? 0.65 : 1;
      const xx = dx + scale * (opt.rotate ? ny : nx),
        yy = dy + scale * (opt.rotate ? -nx : ny);
      normalOut[3 * i] = 128 + xx;
      normalOut[3 * i + 1] = 128 + yy;
      normalOut[3 * i + 2] = 128 + Math.sqrt(Math.max(0, 127 * 127 - xx * xx - yy * yy));
      roughOut[i] = 255 * (opt.gloss + wear) + 0.42 * (rough[p] - gloss);
    }
  for (const size of opt.boards || opt.large ? [512, 1024] : [512]) {
    for (const [kind, bytes] of [
      ['color', colorOut],
      ['normal', normalOut],
      ['rough', roughOut],
    ]) {
      const src = sharp(Buffer.from(bytes), { raw: { ...raw, channels: kind === 'rough' ? 1 : 3 } });
      await src
        .resize(size, size)
        .webp({ quality: kind === 'color' ? 85 : kind === 'normal' ? 87 : 77 })
        .toFile(path.join(folder, kind + '-' + size + '.webp'));
    }
  }
  console.log(name);
}
(async () => {
  for (const [name, opt] of Object.entries(sources))
    if (process.argv.length === 3 || process.argv.slice(3).includes(name)) await prepare(name, opt);
})();
