// Bundle local image sources only for the optional, downloadable desktop demo.
// The hosted build and the small single-file build stay unchanged.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const images = {};
function addFiles(directory, key) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    const url = key + '/' + entry.name;
    if (entry.isDirectory()) addFiles(file, url);
    else if (/\.(webp|jpg)$/.test(entry.name)) {
      const type = entry.name.endsWith('webp') ? 'webp' : 'jpeg';
      images[url] = 'data:image/' + type + ';base64,' + readFileSync(file, 'base64');
    }
  }
}
addFiles('public/textures/v1', './textures/v1');
const block = '<script type="application/json" id="house-textures">' + JSON.stringify(images).replaceAll('<', '\\u003c') + '</script>';
const html = readFileSync('dist-single/index.html', 'utf8');
if (!html.includes('</head>') || !Object.keys(images).length) throw Error('Missing HTML or textures');
writeFileSync('dist-single/Hausplaner-3D.html', html.replace('</head>', () => block + '</head>'));
