// Developer utility only. Run with Node + sharp, passing a directory of Poly Haven
// JPGs named e.g. oak_veneer_01-Diffuse1k.jpg, -nor_gl1k.jpg and -Rough1k.jpg.
const sharp = require('sharp');
const fs = require('node:fs');
const path = require('node:path');
const sources = {
  oak: 'oak_veneer_01',
  walnut: 'american_walnut_veneer',
  boucle: 'wool_boucle',
  leather: 'brown_leather',
  linen: 'rough_linen',
  velvet: 'velour_velvet',
  maple: 'white_maple_veneer',
  cotton: 'cotton_jersey',
  waffle: 'waffle_pique_cotton',
  tweed: 'poly_wool_herringbone',
  parquet: 'herringbone_parquet',
};
async function prepare(name, asset, size) {
  const out = path.join(__dirname, '../public/textures/v1/interior', name);
  fs.mkdirSync(out, { recursive: true });
  const image = (kind) => sharp(path.join(process.argv[2], asset + '-' + kind + (size > 1024 ? '2k' : '1k') + '.jpg'));
  const save = (pipeline, kind) =>
    pipeline
      .resize(size, size, { fit: 'fill' })
      .webp({ quality: kind === 'normal' ? 89 : 83 })
      .toFile(path.join(out, kind + '-' + size + '.webp'));
  // Preserve luminance detail while the user's chosen finish provides the colour.
  const neutral = await image('Diffuse').greyscale().raw().toBuffer({ resolveWithObject: true });
  const mean = neutral.data.reduce((a, b) => a + b, 0) / neutral.data.length;
  const gain = ({ maple: 2.45, cotton: 1.45, waffle: 2, tweed: 1.04, parquet: 1.3 })[name]
    ?? Math.min(3, 183 / mean) * (name === 'boucle' ? 0.32 : 1);
  const { width, height } = neutral.info;
  await save(sharp(neutral.data, { raw: { width, height, channels: 1 } }).linear(gain, 197 - gain * mean), 'color');
  await save(image('nor_gl'), 'normal');
  const rough = image('Rough').greyscale();
  // Bring polished parquet into the range of an oiled domestic floor.
  await save(name === 'parquet' ? rough.linear(2.2, 55) : rough, 'rough');
}
(async () => {
  for (const [name, asset] of Object.entries(sources)) {
    if (process.argv.length > 3 && !process.argv.slice(3).includes(name)) continue;
    for (const size of [512, 1024, 2048]) {
      if (size > 512 && ['waffle', 'tweed', 'cotton'].includes(name)) continue;
      if (size === 2048 && !['oak', 'walnut', 'boucle'].includes(name)) continue;
      await prepare(name, asset, size);
    }
  }
})();
