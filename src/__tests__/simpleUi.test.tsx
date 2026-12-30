import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { groundFloor } from '../model/cellar';
import type { EditorServices } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { ONLINE_SERVERS } from '../io/online/onlineFetch';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { createSampleProject } from '../model/sampleProject';
import type { Project } from '../model/types';
import { AppContext } from '../ui/AppContext';
import { ChannelSetting } from '../ui/ChannelSetting';
import type * as InfoModule from '../ui/Info';
import { NumberField } from '../ui/NumberField';
import { ONLINE_PROMISE, PlotSources } from '../ui/OnlineInfo';
import { PlotDialog } from '../ui/PlotDialog';
import { PropertiesPanel } from '../ui/PropertiesPanel';
import { DGM_DOWNLOAD_URL, TerrainSection } from '../ui/TerrainSection';
import { HINTS } from '../ui/ToolHint';
import { AREA_TOUR_STEPS, stepText, TOUR_STEPS } from '../ui/tourSteps';

/**
 * Philipp: "überall soooo viele Texte" – only a short sentence stays visible, every explanation sits behind an (i).
 * The bubbles open on a tap, so here they are replaced by <aside>: the tests can read what is inside.
 */
vi.mock('../ui/Info', async (original) => {
  const real = await original<typeof InfoModule>();
  const Info = ({ label, children }: { label: string; children: ReactNode }) => (
    <aside>
      {label}: {children}
    </aside>
  );
  const Heading = ({ title, info }: { title: string; info?: ReactNode }) => (
    <>
      <h3>{title}</h3>
      {info && <Info label={title}>{info}</Info>}
    </>
  );
  const Row = ({ title, info, children }: { title: string; info?: ReactNode; children: ReactNode }) => (
    <div>
      {title}
      {info && <Info label={title}>{info}</Info>}
      {children}
    </div>
  );
  return { ...real, Info, Heading, Row };
});
// Read as text (no Node types in this project, hence the loose typing of the module)
const fs = (await import(/* @vite-ignore */ `node:${'fs'}`)) as { readdirSync(path: URL): string[]; readFileSync(path: URL, encoding: 'utf8'): string };
const real = await vi.importActual<typeof InfoModule>('../ui/Info');

function services(project: Project = createEmptyProject()): EditorServices {
  return { project: new ProjectStore(project), editor: new EditorStore(groundFloor(project)!.id) };
}
const withoutExplanations = (html: string) => html.replace(/<aside>[\s\S]*?<\/aside>/g, '');
const dialog = (project: Project) =>
  renderToStaticMarkup(
    <AppContext.Provider value={services(project)}>
      <PlotDialog onClose={() => undefined} />
    </AppContext.Provider>,
  );

describe('explanation bubble', () => {
  it('stays inside the window, below its button or above it near the lower edge', () => {
    const at = (left: number, top: number) => ({ left, right: left + 44, top, bottom: top + 44 });
    const phone = [390, 664] as const;
    const below = real.bubblePlace(at(340, 100), ...phone);
    expect(below.left + below.width).toBeLessThanOrEqual(390 - 12);
    expect(below.top).toBeDefined();
    const above = real.bubblePlace(at(4, 600), ...phone);
    expect(above.left).toBe(12);
    expect(above.bottom).toBeDefined();
    expect(above.top).toBeUndefined();
    // Phone held sideways: never taller than the room there is
    const sideways = real.bubblePlace(at(300, 150), 844, 340);
    expect(sideways.maxHeight).toBeLessThanOrEqual(340 - 150);
    expect(real.bubblePlace(at(10, 10), 280, 600).width).toBe(280 - 24);
  });

  it('is closed at first and says what it explains', () => {
    const html = renderToStaticMarkup(<real.Info label="Kniestock">Lange Erklärung</real.Info>);
    expect(html).toContain('aria-label="Erklärung: Kniestock"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('Lange Erklärung');
  });

  it('switches and "Mehr" are usable without sight', () => {
    const html = renderToStaticMarkup(<real.SwitchRow title="Deko" on onChange={() => undefined} />);
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('aria-label="Deko"');
    const more = renderToStaticMarkup(<real.More hint="Drehen">INHALT</real.More>);
    expect(more).toMatch(/^<details class="more"><summary>/);
    expect(more).toContain('INHALT');
  });

  it('belongs to its field without being part of the label (a tap on (i) must not focus the field)', () => {
    const html = renderToStaticMarkup(<NumberField label="Kniestock" value={1} unit="cm" info="Text" onCommit={() => undefined} />);
    expect(html).toMatch(/<label[^>]*>Kniestock<\/label><aside>/);
  });
});

describe('switching the online mode on', () => {
  it('is one button with one promise; every rule and server is one tap away', () => {
    const html = dialog(createEmptyProject());
    expect(html.match(/class="primary"/g)).toHaveLength(1);
    expect(html).toContain('Online-Modus einschalten');
    expect(html).toContain('Zurzeit nur in Hessen');
    const visible = html.replace(/<details[\s\S]*<\/details>/, '');
    expect(visible).toContain(ONLINE_PROMISE);
    expect(visible).not.toContain('OpenStreetMap');
    const details = html.slice(html.indexOf('<details'));
    expect(details).toContain('Was wird gesendet?');
    expect(details).toContain('IP-Adresse');
    for (const server of ONLINE_SERVERS) {
      expect(details).toContain(server.origin.replace('https://', ''));
      expect(details).toContain(renderToStaticMarkup(<>{server.sends}</>));
    }
  });

  it('shows the search right away once it is on, still with the rules', () => {
    const html = dialog(createEmptyProject('Haus', 'online'));
    expect(html).toContain('Adresse des Grundstücks');
    expect(html).toContain('Was wird gesendet?');
    expect(html).not.toContain('Online-Modus einschalten');
  });
});

describe('explanations are behind the (i), not gone', () => {
  it('licences of the official data', () => {
    const html = renderToStaticMarkup(<PlotSources />);
    expect(withoutExplanations(html)).toContain('© OpenStreetMap-Mitwirkende');
    expect(html).toContain('Datenlizenz Deutschland – Zero – 2.0');
    expect(html).toContain('ODbL');
  });

  it('what happens to the house in the beta', () => {
    expect(renderToStaticMarkup(<ChannelSetting current="stable" available />)).toContain('Dein Haus hier bleibt unverändert');
  });

  it('download center of Hessen in "Gelände"', () => {
    const html = renderToStaticMarkup(<TerrainSection services={services(createSampleProject())} />);
    expect(html).toContain(`href="${DGM_DOWNLOAD_URL.replace(/&/g, '&amp;')}"`);
    expect(html).toContain('target="_blank"');
    expect(DGM_DOWNLOAD_URL).toMatch(/^https:\/\/gds\.hessen\.de\/.*DGM1/);
  });

  it('floor height, garden and slope', () => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    const app = services(createSampleProject());
    const panel = () =>
      renderToStaticMarkup(
        <AppContext.Provider value={app}>
          <PropertiesPanel />
        </AppContext.Provider>,
      );
    expect(panel()).toContain('Von Fußboden zu Fußboden, inklusive Decke');
    app.editor.set({ layout: 'areas', workArea: 'garden' });
    expect(panel()).toContain('unter „Grundstück“');
    vi.unstubAllGlobals();
  });
});

describe('texts stay short', () => {
  it('tips for the tools: at most two sentences', () => {
    for (const [tool, hint] of Object.entries(HINTS)) expect(hint.text.length, tool).toBeLessThanOrEqual(120);
  });

  it('tutorial: every step fits on a small card', () => {
    for (const step of [...TOUR_STEPS, ...AREA_TOUR_STEPS]) {
      for (const context of [{ touch: true, compact: true }, { touch: false, compact: false }]) {
        expect(stepText(step, context).length, step.id).toBeLessThanOrEqual(210);
      }
    }
  });

  it('no paragraph longer than a short sentence or two is always visible', () => {
    const folder = new URL('../ui/', import.meta.url);
    const long: string[] = [];
    for (const name of fs.readdirSync(folder).filter((file) => file.endsWith('.tsx'))) {
      const source = fs.readFileSync(new URL(name, folder), 'utf8').replace(/<Info [\s\S]*?<\/Info>/g, '');
      for (const [, text] of source.matchAll(/<p className="(?:note|settings-note|light-card-note)[^>]*>([^<{]*)/g)) {
        const plain = text!.replace(/\s+/g, ' ').trim();
        if (plain.length > 110) long.push(`${name}: ${plain}`);
      }
    }
    expect(long).toEqual([]);
  });
});
