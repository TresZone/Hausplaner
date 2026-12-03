import { useMemo, useState } from 'react';
import { CATALOG, CATEGORIES } from '../catalog/catalog';
import type { CatalogItem } from '../catalog/types';
import { placeCatalogItem } from '../editor2d/actions';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { Icon } from './icons';
import { ItemSymbol } from './ItemSymbol';

const size = (item: CatalogItem) => `${item.width} × ${item.depth} cm`;

/**
 * Furniture catalog with categories and search.
 * Mouse in the plan: the chosen item follows the pointer until it is placed with a click.
 * Touch or 3D view: the item is inserted right away in the middle of the view and can then be dragged.
 */
export function CatalogPanel({ onInserted }: { onInserted?: () => void }) {
  const services = useServices();
  const { editor } = services;
  const category = useStore(editor, (s) => s.catalogCategory);
  const placingItemId = useStore(editor, (s) => s.placingItemId);
  const [query, setQuery] = useState('');

  const items = useMemo(() => {
    const search = query.trim().toLowerCase();
    if (search) return CATALOG.filter((item) => item.name.toLowerCase().includes(search));
    return CATALOG.filter((item) => item.category === category);
  }, [category, query]);

  const choose = (item: CatalogItem, pointerType: string) => {
    const touch = pointerType === 'touch' || pointerType === 'pen' || window.matchMedia('(pointer: coarse)').matches;
    if (touch || editor.get().viewMode === '3d') {
      placeCatalogItem(services, item.id);
      editor.notify(`${item.name} eingefügt – zum Verschieben ziehen`);
      onInserted?.();
    } else {
      editor.set({ placingItemId: placingItemId === item.id ? null : item.id });
    }
  };

  return (
    <div className="panel-content catalog">
      <h2>Möbel</h2>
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
      {!query && (
        <div className="chips" role="tablist" aria-label="Kategorien">
          {CATEGORIES.map((entry) => (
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
      <p className="note">
        {placingItemId ? 'Jetzt in den Plan klicken. Esc bricht ab.' : 'Antippen fügt das Möbelstück ein.'}
      </p>
    </div>
  );
}
