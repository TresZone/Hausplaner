import { CATALOG, CATEGORIES } from '../catalog/catalog';
import { CUSTOM_STAIR_ID } from '../catalog/stairs';
import { isPlaceholderId } from '../catalog/items/placeholder';
import type { CatalogItem, CategoryId } from '../catalog/types';

/**
 * Section 10 of docs/PLAN-FORMAT.md (the furniture catalog), made from the catalog itself. A test compares
 * it with the file, so the list other tools and AI assistants read is always complete and current
 * (`UPDATE_DOCS=1 npm test` writes it).
 */

export const CATALOG_SECTION_START = '## 10. Möbelkatalog';
export const CATALOG_SECTION_END = '## 11. ';

/** Extra notes below a category's heading. */
const CATEGORY_NOTES: Partial<Record<CategoryId, string>> = {
  garage:
    'Die Garage selbst besteht aus Wänden (ein Raum wie jeder andere) mit einer Tür im Design `garage`. Autos und Fahrräder zeigen mit der Front nach +y (bei `rotation: 0` nach unten im Plan).',
  stairs:
    'Eine ausklappbare **Dachbodentreppe** ist keine Treppe ins nächste Geschoss, sondern ein Gegenstand: `attic-ladder` (Kategorie Technik & Haushalt).',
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
  if (item.toggle) notes.push(`umschaltbar zu \`${item.toggle.id}\``);
  return notes.join('; ');
}

const itemName = (item: CatalogItem): string => (item.id === CUSTOM_STAIR_ID ? `${item.name} (ab Format 7)` : item.name);

export function catalogSection(): string {
  const lines = [
    CATALOG_SECTION_START,
    '',
    'Maße bei Standardgröße (`scale` 1). Die Ids ändern sich nie; neue kommen dazu. **Vor einem Platzhalter hier suchen**, auch in anderen Kategorien und in der Spalte „Auch gesucht als“: Wärmepumpe, Lüftungsanlage, Batteriespeicher, Zählerschrank und Dachbodentreppe gibt es zum Beispiel.',
    '',
    '<!-- Generated from the catalog (src/io/catalogDocs.ts). Do not edit by hand: run `UPDATE_DOCS=1 npm test`. -->',
  ];
  for (const category of CATEGORIES) {
    const items = CATALOG.filter((item) => item.category === category.id);
    if (items.length === 0) continue;
    lines.push('', `### ${CATEGORY_TITLES[category.id] ?? `${category.name} (\`${category.id}\`)`}`, '');
    const note = CATEGORY_NOTES[category.id];
    if (note) lines.push(note, '');
    lines.push('| catalogId | Name | B × T × H (cm) | Auch gesucht als / Hinweise |', '|---|---|---|---|');
    for (const item of items) lines.push(`| \`${item.id}\` | ${itemName(item)} | ${sizeText(item)} | ${extras(item)} |`);
  }
  lines.push('', '');
  return lines.join('\n');
}

/** The file with section 10 replaced by the current catalog. */
export function withCatalogSection(markdown: string): string {
  const start = markdown.indexOf(CATALOG_SECTION_START);
  const end = markdown.indexOf(CATALOG_SECTION_END, start);
  if (start < 0 || end < 0) throw new Error('docs/PLAN-FORMAT.md: section 10 not found');
  return markdown.slice(0, start) + catalogSection() + markdown.slice(end);
}
