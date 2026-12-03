import { useEffect, useState } from 'react';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { CatalogPanel } from './CatalogPanel';
import { Icon } from './icons';
import { COMPACT_QUERY } from './preferences';
import { PropertiesPanel, useSelectionTitle } from './PropertiesPanel';
import { useMediaQuery } from './useMediaQuery';

/**
 * Properties of the selected object, or the furniture catalog while the furniture tool is active.
 * On large screens a panel on the right, on phones a sheet that slides up from the bottom
 * (collapsed it only shows the title).
 */
export function SidePanel() {
  const { editor } = useServices();
  const compact = useMediaQuery(COMPACT_QUERY);
  const selectionTitle = useSelectionTitle();
  const showCatalog = useStore(editor, (s) => s.tool === 'furniture');
  const [expanded, setExpanded] = useState(false);
  // The catalog opens the sheet; leaving the furniture tool closes it again
  useEffect(() => setExpanded(showCatalog), [showCatalog]);

  const content = showCatalog ? <CatalogPanel onInserted={() => setExpanded(false)} /> : <PropertiesPanel />;
  const title = showCatalog ? 'Möbel' : selectionTitle;

  if (!compact) {
    return (
      <aside className="panel" aria-label={showCatalog ? 'Möbelkatalog' : 'Eigenschaften'}>
        {content}
      </aside>
    );
  }
  return (
    <aside className={`sheet${expanded ? ' expanded' : ''}`} aria-label="Eigenschaften">
      <button className="sheet-header" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
        <span className="sheet-grabber" aria-hidden="true" />
        <span className="sheet-title">{title}</span>
        <Icon name={expanded ? 'chevronDown' : 'chevronUp'} />
      </button>
      <div className="sheet-body">{content}</div>
    </aside>
  );
}
