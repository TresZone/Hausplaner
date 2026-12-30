import { useStore } from '../utils/store';
import { useServices } from './AppContext';
import { CatalogPanel } from './CatalogPanel';
import { Icon } from './icons';
import { COMPACT_QUERY } from './preferences';
import { useMediaQuery } from './useMediaQuery';
import { applyAreaTool, areaToolActive, areaToolEnabled, areaTools, enterArea, FURNISH_GROUPS, WORK_AREAS } from './workAreas';

/**
 * Layout "Arbeitsbereiche": the four areas as tabs. On large screens in the middle of the top bar, on phones as
 * the bar at the bottom (where "Klassisch" has its four tool buttons).
 */
export function AreaTabs({ placement }: { placement: 'top' | 'bottom' }) {
  const services = useServices();
  const area = useStore(services.editor, (s) => s.workArea);
  const buttons = WORK_AREAS.map((entry) => (
    <button
      key={entry.id}
      role="tab"
      aria-selected={area === entry.id}
      className={area === entry.id ? 'active' : undefined}
      onClick={() => enterArea(services, entry.id)}
      title={entry.title}
      data-tour={`area-${entry.id}`}
    >
      <Icon name={entry.icon} size={placement === 'bottom' ? 26 : 20} />
      <span className={placement === 'top' ? 'label' : undefined}>{entry.label}</span>
    </button>
  ));
  if (placement === 'bottom') {
    return (
      <nav className="toolrail area-tabs-bottom" role="tablist" aria-label="Arbeitsbereiche" data-tour="areas toolrail">
        {buttons}
      </nav>
    );
  }
  return (
    <nav className="segmented area-tabs" role="tablist" aria-label="Arbeitsbereiche" data-tour="areas">
      {buttons}
    </nav>
  );
}

/** The buttons of the active area. */
function AreaToolButtons({ size }: { size: number }) {
  const services = useServices();
  const compact = useMediaQuery(COMPACT_QUERY);
  const state = useStore(services.editor, (s) => s);
  useStore(services.project, (s) => s.project.site); // "Platzieren" becomes available with the plot
  return (
    <>
      {areaTools(state.workArea).map((tool) => {
        const active = areaToolActive(tool.id, state);
        return (
          <button
            key={tool.id}
            className={active ? 'active' : undefined}
            aria-pressed={active}
            disabled={!areaToolEnabled(tool.id, services)}
            onClick={() => applyAreaTool(services, tool.id, compact)}
            title={tool.title}
            data-tour={`tool-${tool.id}`}
          >
            <Icon name={tool.icon} size={size} />
            <span>{tool.label}</span>
          </button>
        );
      })}
    </>
  );
}

/**
 * Large screens: the tools of the area on the left. "Einrichten" uses the column for the catalog, which stays open
 * there, so the panel on the right keeps showing the selected piece. It needs no button "Auswählen": as long as
 * nothing from the catalog is being placed, a click in the plan selects.
 */
export function AreaRail() {
  const { editor } = useServices();
  const area = useStore(editor, (s) => s.workArea);
  if (area === 'furnish') {
    return (
      <nav className="area-rail furnish" aria-label="Einrichten" data-tour="toolrail">
        <div data-tour="catalog">
          <CatalogPanel tabs={FURNISH_GROUPS} />
        </div>
      </nav>
    );
  }
  return (
    <nav className="toolrail area-rail" aria-label="Werkzeuge" data-tour="toolrail">
      <AreaToolButtons size={24} />
    </nav>
  );
}

/** Phones: the tools of the area as a row at the top of the plan. */
export function AreaStrip() {
  return (
    <div className="area-strip" role="toolbar" aria-label="Werkzeuge des Bereichs" data-tour="area-tools">
      <AreaToolButtons size={22} />
    </div>
  );
}
