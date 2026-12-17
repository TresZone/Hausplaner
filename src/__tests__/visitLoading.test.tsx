import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { VisitLoading } from '../viewer3d/VisitLoading';

function screen(percent: number, label: string) {
  return renderToStaticMarkup(<VisitLoading percent={percent} label={label} onBack={() => {}} />);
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
