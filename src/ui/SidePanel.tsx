import { useEffect, useRef, useState } from 'react';
import { CATALOG_GROUPS, catalogGroup } from '../catalog/shelves';
import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { CatalogPanel } from './CatalogPanel';
import { Icon } from './icons';
import { COMPACT_QUERY } from './preferences';
import { PropertiesPanel, useSelectionTitle } from './PropertiesPanel';
import { useMediaQuery } from './useMediaQuery';

const ALL_GROUPS = CATALOG_GROUPS.map((group) => group.id);

/**
 * Properties of the selected object, or the catalog while its tool is active.
 * On large screens a panel on the right, on phones a sheet that slides up from the bottom
 * (collapsed it only shows the title).
 */
export function SidePanel() {
  const { editor } = useServices();
  const compact = useMediaQuery(COMPACT_QUERY);
  const selectionTitle = useSelectionTitle();
  // "Arbeitsbereiche" on large screens: the furniture catalog of "Einrichten" sits on the left, this panel keeps the selection
  const catalogLeft = useStore(editor, (s) => s.layout === 'areas' && s.workArea === 'furnish') && !compact;
  const catalog = useStore(editor, (s) => (s.tool === 'furniture' || s.tool === 'stairs' ? s.tool : null));
  // "Klassisch" has one button for the whole catalog, so its groups are tabs; the areas have a button for each
  const areas = useStore(editor, (s) => s.layout === 'areas');
  const groupName = useStore(editor, (s) => catalogGroup(s.catalogGroup).name);
  const panelFocus = useStore(editor, (s) => s.panelFocus);
  const showCatalog = catalog !== null;
  const [expanded, setExpanded] = useState(false);
  // The catalog opens the sheet; leaving the furniture tool closes it again
  useEffect(() => setExpanded(showCatalog), [showCatalog]);

  // Changing between furniture and stairs keeps the sheet open
  useEffect(() => {
    if (catalog) setExpanded(true);
  }, [catalog]);

  // A drawing tool chosen in the panel ("Höhenpunkt setzen"): on phones the sheet makes room for the plan
  const drawing = useStore(editor, (s) => s.tool === 'wall' || s.tool === 'door' || s.tool === 'window' || s.tool === 'site');
  useEffect(() => {
    if (drawing && compact) setExpanded(false);
  }, [drawing, compact]);

  // A button asked for a group of the panel ("Dach"): on phones the sheet opens to show it
  useEffect(() => {
    if (panelFocus && compact) setExpanded(true);
  }, [panelFocus, compact]);

  // Another area, floor or selection starts at the top of the sheet, not halfway down the previous content
  const body = useRef<HTMLDivElement>(null);
  const workArea = useStore(editor, (s) => s.workArea);
  const floorId = useStore(editor, (s) => s.activeFloorId);
  useEffect(() => {
    if (body.current && !editor.get().panelFocus) body.current.scrollTop = 0;
  }, [workArea, floorId, selectionTitle, catalog, editor]);

  const showsCatalog = catalog !== null && !(catalog === 'furniture' && catalogLeft);
  const content = showsCatalog && catalog ? <CatalogPanel kind={catalog} tabs={areas ? undefined : ALL_GROUPS} onInserted={() => setExpanded(false)} /> : <PropertiesPanel />;
  const catalogTitle = catalog === 'stairs' ? 'Treppen' : areas ? groupName : 'Einrichten';
  const title = showsCatalog ? catalogTitle : selectionTitle;

  if (!compact) {
    return (
      <aside className="panel" data-tour="panel" aria-label={showsCatalog ? catalogTitle : 'Eigenschaften'}>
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
      <div ref={body} className="sheet-body">
        {content}
      </div>
    </aside>
  );
}
