import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { decorateHouse, type EditorServices } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { groundFloor } from '../model/cellar';
import { ProjectStore } from '../model/projectStore';
import { createSampleProject } from '../model/sampleProject';
import { AppContext } from '../ui/AppContext';
import { DecorCard } from '../ui/DecorSection';
import { LightSettingsCard } from '../ui/ViewControls';
import viewSource from '../viewer3d/Viewer3DView.tsx?raw';

const services = (): EditorServices => {
  const project = createSampleProject();
  return { project: new ProjectStore(project), editor: new EditorStore(groundFloor(project)!.id) } as EditorServices;
};
const nothing = () => undefined;
const settings = (app: EditorServices, onDecor?: () => void) =>
  renderToStaticMarkup(
    <AppContext.Provider value={app}>
      <LightSettingsCard activeQuality="high" onClose={nothing} onDecor={onDecor} />
    </AppContext.Provider>,
  );

describe('settings of the 3D view', () => {
  it('lead to the decoration and say how much there is', () => {
    const app = services();
    decorateHouse(app, false);
    expect(settings(app, nothing)).toMatch(/Deko<span class="light-value">Keine/);
    decorateHouse(app, true);
    expect(settings(app, nothing)).toMatch(/Deko<span class="light-value">Überall/);
    // In the split view the panel beside the picture has it
    expect(settings(app)).not.toContain('Deko');
  });

  it('come back from the decoration, which needs no button of its own any more', () => {
    const card = renderToStaticMarkup(
      <AppContext.Provider value={services()}>
        <DecorCard onBack={nothing} onClose={nothing} onShow={nothing} />
      </AppContext.Provider>,
    );
    expect(card).toContain('Zurück zu den Einstellungen');
    expect(card).toContain('Ganzes Haus');
    expect(viewSource).not.toContain('name="decor"');
  });
});
