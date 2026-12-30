import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CATALOG, findCatalogItem } from '../catalog/catalog';
import { CATALOG_GROUPS, catalogGroup, openShelf, OWN_SIZE, searchCatalog } from '../catalog/shelves';
import { frontOutline, seenFromFront } from '../catalog/symbol';
import type { EditorServices } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { ProjectStore } from '../model/projectStore';
import { createSampleProject } from '../model/sampleProject';
import { AppContext } from '../ui/AppContext';
import { CatalogPanel } from '../ui/CatalogPanel';
import { ItemSymbol } from '../ui/ItemSymbol';

const shelves = CATALOG_GROUPS.flatMap((group) => group.shelves);
const sections = [...shelves.flatMap((shelf) => shelf.sections), OWN_SIZE];
const names = (query: string) => searchCatalog(query, 'furniture').flatMap((list) => list.items.map((item) => item.id));

describe('shelves of the catalog', () => {
  it('have a place for every item (stairs have their own tool)', () => {
    const placed = new Set(sections.flatMap((section) => section.items));
    expect(CATALOG.filter((item) => item.category !== 'stairs' && !placed.has(item.id)).map((item) => item.id)).toEqual([]);
  });

  it('only name items that exist, each once per shelf', () => {
    for (const id of [...sections.flatMap((section) => section.items), ...shelves.map((shelf) => shelf.symbol)]) {
      expect(findCatalogItem(id).id, id).toBe(id);
    }
    for (const shelf of shelves) {
      const ids = shelf.sections.flatMap((section) => section.items);
      expect(new Set(ids).size, shelf.id).toBe(ids.length);
    }
    expect(new Set(shelves.map((shelf) => shelf.id)).size).toBe(shelves.length);
  });

  it('show no switches, house parts or garden things among the furniture', () => {
    const furniture = catalogGroup('furniture').shelves.flatMap((shelf) => shelf.sections.flatMap((section) => section.items)).map(findCatalogItem);
    for (const item of furniture) expect(['switches', 'exterior', 'outdoor', 'garage', 'roof', 'placeholder'], item.id).not.toContain(item.category);
  });

  it('stay short: at most eight shelves in a group and eight items under a heading', () => {
    for (const group of CATALOG_GROUPS) expect(group.shelves.length).toBeLessThanOrEqual(8);
    for (const section of sections) expect(section.items.length, section.title).toBeLessThanOrEqual(8);
  });

  it('open where they were left', () => {
    const furniture = catalogGroup('furniture');
    expect(openShelf(furniture, undefined).id).toBe('living');
    expect(openShelf(furniture, 'kitchen').id).toBe('kitchen');
    expect(openShelf(furniture, 'gone').id).toBe('living');
  });
});

describe('search in the catalog', () => {
  it('looks through everything, whatever group is open', () => {
    expect(names('Steckdose')).toEqual(expect.arrayContaining(['socket', 'socket-usb']));
    expect(names('zaun')).toContain('fence-picket');
    expect(names('Dachbodentreppe')).toContain('attic-ladder');
    expect(names('platzhalter')).toEqual(['placeholder', 'placeholder-round']);
    expect(names('gibt es nicht')).toEqual([]);
    expect(searchCatalog('  ', 'furniture')).toEqual([]);
  });

  it('also finds things by their heading and shows each once', () => {
    expect(names('Lampen')).toEqual(expect.arrayContaining(['pendant-lamp', 'arc-lamp', 'downlight']));
    for (const query of ['teppich', 'e', 'spiegel', 'regal']) expect(new Set(names(query)).size).toBe(names(query).length);
  });

  it('starts with the open group', () => {
    expect(searchCatalog('tisch', 'garden')[0]!.items[0]!.id).toBe('garden-table');
  });
});

describe('catalog panel', () => {
  const render = (layout: 'classic' | 'areas', state: Parameters<EditorStore['set']>[0], props: Parameters<typeof CatalogPanel>[0]) => {
    const project = createSampleProject();
    const services: EditorServices = { project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id, { layout }) };
    services.editor.set(state);
    return renderToStaticMarkup(createElement(AppContext.Provider, { value: services }, createElement(CatalogPanel, props)));
  };

  it('shows tabs, rooms and headings; "Klassisch" reaches everything through its tabs', () => {
    const html = render('classic', {}, { tabs: CATALOG_GROUPS.map((group) => group.id) });
    for (const text of ['Einrichten', 'Licht &amp; Strom', 'Haus &amp; Technik', 'Kinder', 'Sofas &amp; Sessel', 'Nichts Passendes dabei?']) expect(html).toContain(text);
    expect(html).not.toContain('Mehr im Katalog');
  });

  it('leads to the groups of other areas and says what is being placed', () => {
    const html = render('areas', { tool: 'furniture', catalogGroup: 'power', catalogShelves: { power: 'switches' }, placingItemId: 'light-dimmer' }, {});
    expect(html).toContain('Rollladen');
    expect(html).toContain('Mehr im Katalog');
    expect(html).toContain('In den Plan klicken');
  });

  it('needs no choice of a shelf where there is only one', () => {
    expect(render('areas', { catalogGroup: 'decor' }, {})).not.toContain('shelf-tiles');
  });
});

describe('pictures in the catalog', () => {
  it('show lamps, mirrors and cupboards from the front, beds, rugs and stairs from above', () => {
    for (const id of ['pendant-lamp', 'mirror', 'picture', 'wardrobe', 'fridge', 'light-switch', 'tree']) expect(seenFromFront(findCatalogItem(id)), id).toBe(true);
    for (const id of ['double-bed', 'corner-sofa', 'rug', 'car-suv', 'balcony', 'stair-spiral', 'roof-window', 'smoke-detector']) expect(seenFromFront(findCatalogItem(id)), id).toBe(false);
  });

  it('are complete for every item', () => {
    for (const item of CATALOG) {
      for (const front of [false, true]) expect(renderToStaticMarkup(createElement(ItemSymbol, { item, front })), item.id).not.toMatch(/NaN|Infinity/);
    }
  });

  it('draw a part as wide and high as it is, also when it is tilted', () => {
    const size = (points: readonly { x: number; y: number }[]) => [
      Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x)),
      Math.max(...points.map((p) => p.y)) - Math.min(...points.map((p) => p.y)),
    ];
    const part = { shape: 'box', x: 10, y: 0, z: 20, w: 40, d: 6, h: 80, color: '#ffffff' } as const;
    expect(size(frontOutline(part))).toEqual([40, 80]);
    expect(Math.max(...frontOutline(part).map((p) => p.y))).toBeCloseTo(-20);
    const [width, height] = size(frontOutline({ ...part, shape: 'cylinder', w: 30, d: 30, h: 2, pitch: 90 }));
    expect(width).toBeCloseTo(30);
    expect(height).toBeCloseTo(30);
  });
});
