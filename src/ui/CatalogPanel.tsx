import { Info } from './Info';
import { useMemo, useState } from 'react';
import { CATALOG, CATEGORIES, matchesSearch } from '../catalog/catalog';
import type { CatalogItem } from '../catalog/types';
import { placeFromCatalog } from '../editor2d/actions';
import { isCatalogTool } from '../editor2d/editorState';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon } from './icons';
import { ItemSymbol } from './ItemSymbol';

/** Switches and sockets are chosen by what one sees on the wall: width and height. */
const size = (item: CatalogItem) => `${item.width} × ${item.device ? item.height : item.depth} cm`.replaceAll('.', ',');

/** Furniture has its own categories; stairs have their own tool ("Treppe") with a short list. */
const FURNITURE_CATEGORIES = CATEGORIES.filter((entry) => entry.id !== 'stairs');
const FURNITURE = CATALOG.filter((item) => item.category !== 'stairs');
const STAIRS = CATALOG.filter((item) => item.category === 'stairs');

/**
 * Furniture catalog with categories and search, or the list of stairs (kind "stairs").
 * Mouse in the plan: the chosen item follows the pointer until it is placed with a click.
 * Touch or 3D view: the item is inserted right away in the middle of the view and can then be dragged.
 */
export function CatalogPanel({ kind = 'furniture', onInserted }: { kind?: 'furniture' | 'stairs'; onInserted?: () => void }) {
  const services = useServices();
  const { editor } = services;
  const storedCategory = useStore(editor, (s) => s.catalogCategory);
  const category = storedCategory === 'stairs' ? 'living' : storedCategory;
  const stairs = kind === 'stairs';
  const placingItemId = useStore(editor, (s) => s.placingItemId);
  const [query, setQuery] = useState('');

  const items = useMemo(() => {
    if (stairs) return STAIRS;
    if (query.trim()) return FURNITURE.filter((item) => matchesSearch(item, query));
    return FURNITURE.filter((item) => item.category === category);
  }, [category, query, stairs]);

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

  return (
    <div className="panel-content catalog">
      <h2>{stairs ? 'Treppen' : 'Möbel'}</h2>
      {stairs && (
        <div className="heading-row">
          <span>Führt ins Geschoss darüber</span>
          <Info label="Treppen">
            Jede Treppe reicht genau bis zum Geschoss darüber; die Öffnung in der Decke entsteht von selbst. Die Dachbodentreppe klappt aus der Decke
            und führt unter einem Sattel- oder Pultdach auf den Dachboden.
          </Info>
        </div>
      )}
      {!stairs && (
        <label className="catalog-search">
          <Icon name="search" size={18} />
          <input
            type="search"
            placeholder="Suchen, z. B. Bett"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Möbel suchen"
          />
        </label>
      )}
      {!stairs && !query && (
        <div className="chips" role="tablist" aria-label="Kategorien">
          {FURNITURE_CATEGORIES.map((entry) => (
            <button
              key={entry.id}
              role="tab"
              aria-selected={entry.id === category}
              className={entry.id === category ? 'chip active' : 'chip'}
              onClick={() => editor.set({ catalogCategory: entry.id })}
            >
              {entry.name}
            </button>
          ))}
        </div>
      )}
      <ul className="catalog-grid">
        {items.map((item) => (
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
      {items.length === 0 && <p className="note">Nichts gefunden.</p>}
      {placingItemId && <p className="note">Jetzt in den Plan klicken. Esc bricht ab.</p>}
    </div>
  );
}
