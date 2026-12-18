import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EditorStore } from '../editor2d/editorState';
import { VisitLoading } from '../viewer3d/VisitLoading';

function screen(percent: number, label: string, origin: '2d' | 'split' = 'split') {
  return renderToStaticMarkup(
    <VisitLoading percent={percent} label={label} origin={origin} onBack={() => {}} onClosed={() => {}} />,
  );
}

describe('illustrated visit loading screen', () => {
  it('draws the house locally and keeps the return action available', () => {
    const html = screen(5, 'Haus und Grundstück');
    expect(html).toContain('<h2>Dein Haus wird gezeichnet</h2>');
    expect(html).toContain('class="visit-sketch" aria-hidden="true"');
    expect(html).toContain('<svg');
    expect(html).not.toContain('<progress');
    expect(html).toContain('Zurück zu Beides</button>');
  });

  it('remembers each new origin and restores the planner settings on return', () => {
    const editor = new EditorStore('eg', { viewMode: '2d', renderMode: 'planning', renderQuality: 'medium' });
    for (const origin of ['2d', 'split', '2d'] as const) {
      editor.showView(origin);
      editor.showView('3d');
      editor.showView('3d');
      expect(editor.visitOrigin).toBe(origin);
      editor.set({ renderQuality: 'high' });
      editor.showView(editor.visitOrigin);
      expect(editor.get()).toMatchObject({
        viewMode: origin,
        wholeHouse: false,
        renderMode: 'planning',
        renderQuality: 'medium',
      });
    }
  });

  it('respects explicit tab changes even when they differ from the origin', () => {
    const editor = new EditorStore('eg', { viewMode: 'split' });
    editor.showView('3d');
    editor.showView('2d');
    expect(editor.get().viewMode).toBe('2d');
  });

  it('offers the plan when the visit starts from the plan', () => {
    const html = screen(5, 'Haus und Grundstück', '2d');
    expect(html).toContain('Zurück zum Plan</button>');
    expect(html).not.toContain('Zurück zu Beides');
  });

  it('shows completion only when the renderer has finished', () => {
    expect(screen(91, 'Schatten und Spiegelungen')).not.toContain('Dein Haus ist bereit');
    expect(screen(100, '3D-Ansicht')).toContain('Dein Haus ist bereit');
  });

  it.each([
    [57, 'Materialien'],
    [91, 'Schatten und Spiegelungen'],
  ] as const)('reports the actual loading stage and %i percent independently of the animation', (percent, label) => {
    const html = screen(percent, label);
    expect(html).toContain('role="status">' + label);
    expect(html).toContain('role="progressbar" aria-label="Dein Haus wird gezeichnet"');
    expect(html).toContain('aria-valuenow="' + percent + '"');
    expect(html).toContain(percent + ' %');
  });
});
