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
  const catalog = useStore(editor, (s) => (s.tool === 'furniture' || s.tool === 'stairs' ? s.tool : null));
  const showCatalog = catalog !== null;
  const [expanded, setExpanded] = useState(false);
  // The catalog opens the sheet; leaving the furniture tool closes it again
  useEffect(() => setExpanded(showCatalog), [showCatalog]);

  // Changing between furniture and stairs keeps the sheet open
  useEffect(() => {
    if (catalog) setExpanded(true);
  }, [catalog]);

  const content = catalog ? <CatalogPanel kind={catalog} onInserted={() => setExpanded(false)} /> : <PropertiesPanel />;
  const catalogTitle = catalog === 'stairs' ? 'Treppen' : 'Möbel';
  const title = catalog ? catalogTitle : selectionTitle;

  if (!compact) {
    return (
      <aside className="panel" data-tour="panel" aria-label={catalog ? catalogTitle : 'Eigenschaften'}>
        {content}
      </aside>
    );
  }
  return (
    <aside className={`sheet${expanded ? ' expanded' : ''}`} data-tour="panel" aria-label="Eigenschaften">
      <button className="sheet-header" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
        <span className="sheet-grabber" aria-hidden="true" />
        <span className="sheet-title">{title}</span>
        <Icon name={expanded ? 'chevronDown' : 'chevronUp'} />
      </button>
      <div className="sheet-body">{content}</div>
    </aside>
  );
}
