import { channelsFor } from '../catalog/accents';
import { CATALOG, CATEGORIES } from '../catalog/catalog';
import { availableZones, collections, detailKeys, hasProfiles, profiles, type SampleId, samples, stairCollections, supportsDetail, zoneKeys, zones } from '../catalog/design';
import { CUSTOM_STAIR_ID } from '../catalog/stairs';
import { isPlaceholderId } from '../catalog/items/placeholder';
import type { CatalogItem, CategoryId } from '../catalog/types';

/**
 * The parts of docs/PLAN-FORMAT.md that are made from the catalog itself: section 10 (the furniture catalog)
 * and the tables of furniture designs in section 6. A test compares them with the file, so the lists other
 * tools and AI assistants read are always complete and current (`UPDATE_DOCS=1 npm test` writes them).
 */

export const CATALOG_SECTION_START = '## 10. Möbelkatalog';
export const CATALOG_SECTION_END = '## 11. ';
export const DESIGN_TABLES_START = '<!-- design tables: generated from src/catalog/design.ts, do not edit by hand -->';
export const DESIGN_TABLES_END = '<!-- end of design tables -->';

/** Extra notes below a category's heading. */
const CATEGORY_NOTES: Partial<Record<CategoryId, string>> = {
  exterior:
    'Alles, was an der Hauswand sitzt, hat den Rücken bei `rotation: 0` oben (−y): Für die Fassade unten im Plan passt also `rotation: 0`. Die Mitte liegt um T/2 vor der Außenseite der Wand (Wandachse + halbe Wanddicke). **Eingangsstufen**: Die oberste Fläche liegt auf Fußbodenhöhe, `elevation` = −Höhe der Stufen (34 cm: `-34`); dafür muss das Gelände vor dem Haus tiefer liegen, siehe `site.terrain`. **Hausnummer**: Text in `label`, höchstens 6 Zeichen aus Ziffern und kleinen Buchstaben, z. B. `"12a"`. **Zäune, Gartenmauer und Tor** wachsen beim Strecken mit (mehr Pfosten und Latten): ein 8 m langer Zaun ist ein Objekt mit `scale.x` = 4. **Balkone, Dachterrasse und französischer Balkon** gehören ins Obergeschoss, siehe Abschnitt 6.',
  lighting:
    'Einbaustrahler sitzen bündig in der Decke: `elevation` = Raumhöhe − Höhe des Strahlers. `downlight-row` ist eine ganze Reihe; beim Strecken kommen Strahler dazu (etwa alle 90 cm).',
  switches:
    'Ab Format 25. Rücken an die Wand wie bei jedem Wandmöbel, `elevation` und `scale` weglassen. Schalter schalten von selbst alles in ihrem Raum; wie man ihnen einzelne Lampen oder Rollläden zuweist (`controls`), steht in Abschnitt 6. Der Rauchmelder hängt in der Mitte der Decke.',
  garage:
    'Die Garage selbst besteht aus Wänden (ein Raum wie jeder andere) mit einer Tür im Design `garage`. Autos und Fahrräder zeigen mit der Front nach +y (bei `rotation: 0` nach unten im Plan).',
  stairs:
    'Die **Dachbodentreppe** (`attic-ladder`) führt nicht ins nächste Geschoss, sondern auf den Dachboden unter dem Dach. Sie gehört unter die flache Decke des obersten Geschosses, siehe Abschnitt 7. Der **Luftraum** (`open-void`, ab Format 23) ist ein Loch im Boden des Obergeschosses mit Geländer, siehe Abschnitt 6.',
  roof:
    'Dachfenster und Gauben liegen in der Dachschräge des obersten Geschosses (ab Format 20). B × T ist die Fläche im Plan, die Höhe ergibt sich aus der Schräge. Wie man sie setzt, steht in Abschnitt 7. Der **Schornstein** (`chimney`, ab Format 23) gehört ins oberste Geschoss; seine Höhe setzt die App selbst (über das Dach hinaus), `scale.z` weglassen.',
};

const CATEGORY_TITLES: Partial<Record<CategoryId, string>> = { placeholder: 'Platzhalter (`placeholder`, ab Format 7)' };

function sizeText(item: CatalogItem): string {
  if (item.id === CUSTOM_STAIR_ID) return 'aus `stair` berechnet, siehe Abschnitt 6';
  const size = `${item.width} × ${item.depth} × ${item.height}`;
  if (isPlaceholderId(item.id)) return `${size} (Größe über \`scale\`, dazu \`label\` und \`color\`)`;
  return item.elevation ? `${size} (Höhe über Boden ${item.elevation})` : size;
}

function extras(item: CatalogItem): string {
  const notes: string[] = [];
  if (item.keywords?.length) notes.push(item.keywords.join(', '));
  if (item.openSides) notes.push('Seitenwände weglassbar (`openSides`)');
  if (item.foldable) notes.push('auf- und zuklappbar (`folded`)');
  return notes.join('; ');
}

const code = (names: readonly string[]): string => names.map((name) => `\`${name}\``).join(' ');

/** Fields of `design` that change something on the item (all others are ignored when a file is read). */
const designFields = (item: CatalogItem): string =>
  code([...availableZones(item), ...(hasProfiles(item) ? ['profile'] : []), ...detailKeys.filter((key) => supportsDetail(item, key))]);

const itemName = (item: CatalogItem): string => (item.id === CUSTOM_STAIR_ID ? `${item.name} (ab Format 7)` : item.name);

export function catalogSection(): string {
  const lines = [
    CATALOG_SECTION_START,
    '',
    'Maße bei Standardgröße (`scale` 1). Die Ids ändern sich nie; neue kommen dazu. **Vor einem Platzhalter hier suchen**, auch in anderen Kategorien und in der Spalte „Auch gesucht als“: Wärmepumpe, Lüftungsanlage, Batteriespeicher, Zählerschrank und Dachbodentreppe gibt es zum Beispiel.',
    '',
    'Die Spalten `design` und `indirect` nennen die Felder, die bei diesem Möbel etwas bewirken (siehe „Design und Farben“ und „Indirektes Licht“ in Abschnitt 6). Andere Felder ignoriert die App. Leer heißt: nicht einstellbar.',
    '',
    '<!-- Generated from the catalog (src/io/catalogDocs.ts). Do not edit by hand: run `UPDATE_DOCS=1 npm test`. -->',
  ];
  for (const category of CATEGORIES) {
    const items = CATALOG.filter((item) => item.category === category.id);
    if (items.length === 0) continue;
    lines.push('', `### ${CATEGORY_TITLES[category.id] ?? `${category.name} (\`${category.id}\`)`}`, '');
    const note = CATEGORY_NOTES[category.id];
    if (note) lines.push(note, '');
    lines.push('| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise | `design` | `indirect` |', '|---|---|---|---|---|---|');
    for (const item of items) {
      const cells = [`\`${item.id}\``, itemName(item), sizeText(item), extras(item), designFields(item), code(channelsFor(item.id))];
      lines.push(`| ${cells.join(' | ')} |`);
    }
  }
  lines.push('', '');
  return lines.join('\n');
}

/** Style templates and surfaces of `design` with their German names and colors. */
export function designTables(): string {
  const styles = Object.entries(collections).map(
    ([id, { name, profile, colors }]) => `| \`${id}\` | ${name} | \`${profile}\` (${profiles[profile]}) | ${zoneKeys.map((zone) => `\`${colors[zone]}\``).join(' | ')} |`,
  );
  const surfaces = (Object.keys(samples) as SampleId[]).map(
    (id) => `| \`${id}\` | ${samples[id].name} | \`${samples[id].color}\` | ${code(zoneKeys.filter((zone) => zones[zone].options.includes(id)))} |`,
  );
  return [
    DESIGN_TABLES_START,
    '',
    'Was jeder Stil (`style`) vorgibt:',
    '',
    `| \`style\` | Name | \`profile\` | ${zoneKeys.map((zone) => `\`${zone}\``).join(' | ')} |`,
    `|---|---|---|${zoneKeys.map(() => '---').join('|')}|`,
    ...styles,
    '',
    'Bei Treppen (ab Format 24) gibt der Stil andere Flächen vor:',
    '',
    '| `style` | `top` (Stufen) | `body` (Setzstufen und Seiten) | `trim` (Stahl) |',
    '|---|---|---|---|',
    ...Object.entries(stairCollections).map(([id, { top, body, trim }]) => `| \`${id}\` | \`${top}\` | \`${body}\` | \`${trim}\` |`),
    '',
    'Alle Oberflächen (gelten nur für die genannten Felder; Bezüge aus Leder, `leather` und `hide`, nur auf Sitzmöbeln):',
    '',
    '| Wert | Name | Farbe | Erlaubt bei |',
    '|---|---|---|---|',
    ...surfaces,
    '',
    DESIGN_TABLES_END,
  ].join('\n');
}

/** `markdown` with the text from `start` up to `end` replaced (`end` itself stays). */
function replaceBetween(markdown: string, start: string, end: string, text: string): string {
  const from = markdown.indexOf(start);
  const to = markdown.indexOf(end, from);
  if (from < 0 || to < 0) throw new Error(`docs/PLAN-FORMAT.md: "${start}" not found`);
  return markdown.slice(0, from) + text + markdown.slice(to);
}

/** The file with all generated parts replaced by the current catalog. */
export function withGeneratedSections(markdown: string): string {
  const withDesigns = replaceBetween(markdown, DESIGN_TABLES_START, DESIGN_TABLES_END, designTables().slice(0, -DESIGN_TABLES_END.length));
  return replaceBetween(withDesigns, CATALOG_SECTION_START, CATALOG_SECTION_END, catalogSection());
}
