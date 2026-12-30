import { useMemo, useState } from 'react';
import { CATALOG, findCatalogItem } from '../catalog/catalog';
import { CATALOG_GROUPS, catalogGroup, type CatalogGroupId, type ItemList, openShelf, OWN_SIZE, searchCatalog, sectionItems, type Shelf } from '../catalog/shelves';
import type { CatalogItem } from '../catalog/types';
import { placeFromCatalog } from '../editor2d/actions';
import { isCatalogTool } from '../editor2d/editorState';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon, type IconName } from './icons';
import { Info } from './Info';
import { ItemSymbol } from './ItemSymbol';
import { openCatalog } from './workAreas';

/** Switches and sockets are chosen by what one sees on the wall: width and height. */
const size = (item: CatalogItem) => `${item.width} × ${item.device ? item.height : item.depth} cm`.replaceAll('.', ',');

const STAIRS = CATALOG.filter((item) => item.category === 'stairs');

export const GROUP_ICONS: Record<CatalogGroupId, IconName> = {
  furniture: 'sofa',
  power: 'lamp',
  decor: 'decor',
  house: 'houseAdd',
  garden: 'garden',
};

/** The groups as tabs with an icon above the name, all visible at once. */
function GroupTabs({ groups, active, onChoose }: { groups: readonly CatalogGroupId[]; active: CatalogGroupId; onChoose: (id: CatalogGroupId) => void }) {
  return (
    <div className="catalog-tabs" role="tablist" aria-label="Was möchtest du einfügen?">
      {groups.map((id) => (
        <button key={id} role="tab" aria-selected={id === active} className={id === active ? 'active' : undefined} title={catalogGroup(id).title} onClick={() => onChoose(id)}>
          <Icon name={GROUP_ICONS[id]} size={22} />
          <span>{catalogGroup(id).name}</span>
        </button>
      ))}
    </div>
  );
}

/** The shelves of a group (rooms for furniture) as small pictures. */
function ShelfTiles({ shelves, active, onChoose }: { shelves: readonly Shelf[]; active: Shelf; onChoose: (id: string) => void }) {
  return (
    <div className={`shelf-tiles${shelves.length % 4 === 0 ? '' : ' three'}`} role="tablist" aria-label="Bereich">
      {shelves.map((entry) => (
        <button key={entry.id} role="tab" aria-selected={entry === active} className={entry === active ? 'active' : undefined} onClick={() => onChoose(entry.id)}>
          <ItemSymbol item={findCatalogItem(entry.symbol)} size={32} />
          <span>{entry.name}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * The catalog: tabs for the groups (`tabs`, where no tool bar offers them), the shelves of the open group and its
 * items under short headings; the search looks through everything. Or the list of stairs (kind "stairs").
 * Mouse in the plan: the chosen item follows the pointer until it is placed with a click.
 * Touch or 3D view: the item is inserted right away in the middle of the view and can then be dragged.
 */
export function CatalogPanel({ kind = 'furniture', tabs, onInserted }: { kind?: 'furniture' | 'stairs'; tabs?: readonly CatalogGroupId[]; onInserted?: () => void }) {
  const services = useServices();
  const { editor } = services;
  const groupId = useStore(editor, (s) => s.catalogGroup);
  const shelves = useStore(editor, (s) => s.catalogShelves);
  const areas = useStore(editor, (s) => s.layout === 'areas');
  const stairs = kind === 'stairs';
  const placingItemId = useStore(editor, (s) => s.placingItemId);
  const [search, setSearch] = useState({ text: '', group: groupId });
  // Another group starts with its own list, not with the search made in the previous one
  const query = search.group === groupId ? search.text : '';

  const group = catalogGroup(groupId);
  const shelf = openShelf(group, shelves[groupId]);
  const lists = useMemo<readonly ItemList[]>(() => {
    if (stairs) return [{ title: '', items: STAIRS }];
    if (query.trim()) return searchCatalog(query, group.id);
    return [...shelf.sections, OWN_SIZE].map(sectionItems);
  }, [group, shelf, query, stairs]);

  const choose = (item: CatalogItem, pointerType: string) => {
    const touch = pointerType === 'touch' || pointerType === 'pen' || window.matchMedia('(pointer: coarse)').matches;
    if (touch || editor.get().viewMode === '3d') {
      // Without a slope for it, a roof window says what is missing instead
      if (!placeFromCatalog(services, item.id)) return;
      editor.notify(`${item.name} eingefügt. Zum Verschieben ziehen.`);
      onInserted?.();
    } else {
      // "Arbeitsbereiche": the catalog stays open beside the plan, so choosing an item also takes up the tool
      const tool = isCatalogTool(editor.get().tool) ? {} : { tool: 'furniture' as const };
      editor.set({ ...tool, placingItemId: placingItemId === item.id ? null : item.id });
    }
  };
  // "Arbeitsbereiche": things for the house and the garden are in other areas, one tap away
  const elsewhere = areas && !stairs && !query ? CATALOG_GROUPS.filter((entry) => entry.id !== groupId && !tabs?.includes(entry.id)) : [];

  return (
    <div className="panel-content catalog">
      {/* Beside "Einrichten" the tabs already say what the list shows */}
      {!(tabs && areas) && <h2>{stairs ? 'Treppen' : tabs ? 'Einrichten' : group.name}</h2>}
      {stairs && (
        <div className="heading-row">
          <span>Führt ins Geschoss darüber</span>
          <Info label="Treppen">
            Jede Treppe reicht genau bis zum Geschoss darüber; die Öffnung in der Decke entsteht von selbst. Die Dachbodentreppe klappt aus der Decke
            und führt unter einem Sattel- oder Pultdach auf den Dachboden.
          </Info>
        </div>
      )}
      {!stairs && tabs && <GroupTabs groups={tabs} active={groupId} onChoose={(id) => openCatalog(services, id)} />}
      {!stairs && (
        <label className="catalog-search">
          <Icon name="search" size={18} />
          <input
            type="search"
            placeholder="Alles durchsuchen"
            value={query}
            onChange={(e) => setSearch({ text: e.target.value, group: groupId })}
            aria-label="Katalog durchsuchen"
          />
        </label>
      )}
      {!stairs && !query && group.shelves.length > 1 && (
        <ShelfTiles shelves={group.shelves} active={shelf} onChoose={(id) => editor.set({ catalogShelves: { ...shelves, [groupId]: id } })} />
      )}
      {lists.map((list) => (
        <section key={list.title} className="catalog-section">
          {list.title && <h3>{list.title}</h3>}
          <ul className="catalog-grid">
            {list.items.map((item) => (
              <li key={item.id}>
                <button
                  className={item.id === placingItemId ? 'catalog-item active' : 'catalog-item'}
                  aria-pressed={item.id === placingItemId}
                  onClick={(e) => choose(item, (e.nativeEvent as PointerEvent).pointerType ?? 'mouse')}
                  title={`${item.name} (${size(item)})`}
                >
                  <ItemSymbol item={item} />
                  <span className="catalog-name">{item.name}</span>
                  <span className="catalog-size">{size(item)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {lists.length === 0 && <p className="note">Nichts gefunden.</p>}
      {elsewhere.length > 0 && (
        <section className="catalog-section">
          <h3>Mehr im Katalog</h3>
          <div className="catalog-more">
            {elsewhere.map((entry) => (
              <button key={entry.id} title={entry.title} onClick={() => openCatalog(services, entry.id)}>
                <Icon name={GROUP_ICONS[entry.id]} size={18} />
                <span>{entry.name}</span>
                <Icon name="chevronRight" size={16} />
              </button>
            ))}
          </div>
        </section>
      )}
      {placingItemId && (
        <div className="catalog-placing" role="status">
          <span>
            <strong>{findCatalogItem(placingItemId).name}</strong>
            In den Plan klicken
          </span>
          <button onClick={() => editor.set({ placingItemId: null })}>Abbrechen</button>
        </div>
      )}
    </div>
  );
}
