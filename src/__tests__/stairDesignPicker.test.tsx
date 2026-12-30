import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createPlacedObject } from '../catalog/placement';
import { findCatalogItem } from '../catalog/catalog';
import { CUSTOM_STAIR_ID, DEFAULT_STAIR_CONFIG } from '../catalog/stairs';
import { EditorStore } from '../editor2d/editorState';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import type { PlacedObject, StairConstruction } from '../model/types';
import { FurnitureDesignPicker } from '../ui/FurnitureDesignPicker';

// The group is closed at first: show what is inside
vi.mock('../ui/PanelGroup', () => ({ PanelGroup: ({ title, children }: { title: string; children: ReactNode }) => <section>{title}{children}</section> }));

const markup = (object: PlacedObject) => {
  const project = createEmptyProject();
  return renderToStaticMarkup(<FurnitureDesignPicker services={{ project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id) }} objects={[object]} />);
};
const stair = (id: string) => createPlacedObject(findCatalogItem(id), { x: 0, y: 0 });
const custom = (construction: StairConstruction): PlacedObject => ({ ...stair(CUSTOM_STAIR_ID), stair: { ...DEFAULT_STAIR_CONFIG, construction } });
const surfaces = (html: string) => [...html.matchAll(/<option value="(body|top|trim)"[^>]*>([^<]*)</g)].map((found) => found[2]);

describe('Design & Farben of stairs', () => {
  it('opens for every stair with its own surfaces and all styles', () => {
    expect(surfaces(markup(stair('stair-straight')))).toEqual(['Setzstufen &amp; Seiten', 'Stufen']);
    expect(surfaces(markup(stair('stair-spiral')))).toEqual(['Stufen', 'Stahl']);
    expect(surfaces(markup(custom('open')))).toEqual(['Stufen', 'Stahl']);
    expect(surfaces(markup(custom('storage')))).toEqual(['Setzstufen &amp; Seiten', 'Stufen']);
    for (const name of ['Original', 'Nordisch', 'Landhaus', 'Loft', 'Atelier', 'Küste']) expect(markup(custom('open'))).toContain(name);
  });

  it('starts with the treads', () => {
    expect(markup(stair('stair-straight'))).toMatch(/<option value="top" selected="">/);
  });

  it('is not shown for the attic ladder and voids', () => {
    expect(markup(stair('attic-ladder'))).toBe('');
    expect(markup(stair('open-void'))).toBe('');
  });
});
