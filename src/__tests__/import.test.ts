import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog/catalog';
import { SURFACE_MATERIALS } from '../catalog/materials';
import { replaceProjectUndoable, type EditorServices } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { buildClaudePrompt, extractProjectData, parsePastedProject, PLAN_FORMAT_URL } from '../io/claudeExchange';
import { parseProject, parseProjectWithReport, ProjectFormatError, serializeProject } from '../io/projectJson';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { createSampleProject } from '../model/sampleProject';
import { MODEL_VERSION, STAIR_RAILING_STYLES } from '../model/types';
import { DOOR_STYLES } from '../catalog/doors';
import { STAIR_CONSTRUCTIONS } from '../catalog/stairs';
import { withGeneratedSections } from '../io/catalogDocs';

// Files in docs/ that a foreign tool (or a Claude chat) uses to write plans (read as plain text)
import example from '../../docs/beispiel-plan.hausplan.json?raw';
import formatDescription from '../../docs/PLAN-FORMAT.md?raw';
import schemaText from '../../docs/plan-format.schema.json?raw';

describe('plan format for other tools (docs/PLAN-FORMAT.md)', () => {
  it('loads the example file without any repair notes', () => {
    const { project, warnings } = parseProjectWithReport(example);
    expect(warnings).toEqual([]);
    const floor = project.floors[0]!;
    expect(floor.walls).toHaveLength(5);
    expect(floor.openings).toHaveLength(4);
    expect(floor.objects.map((o) => o.catalogId)).toEqual(['double-bed', 'wardrobe', 'corner-sofa', 'placeholder', 'dining-table']);
    // Format 7: mirrored corner sofa and a labelled placeholder
    expect(floor.objects[2]?.mirrored).toBe(true);
    expect(floor.objects[3]).toMatchObject({ label: 'Einbauregal', color: '#c9b79c' });
    // Rooms come from the walls, the names from the file
    expect(floor.rooms.map((room) => room.name).sort()).toEqual(['Schlafen', 'Wohnen / Essen']);
    expect(floor.roof?.kind).toBe('gable');
    expect(project.site.areas).toHaveLength(1);
  });

  it('keeps the example in the current format version and in the schema', () => {
    const data = JSON.parse(example) as { version: number };
    const schema = JSON.parse(schemaText) as { properties: { version: { maximum: number } } };
    expect(data.version).toBe(MODEL_VERSION);
    expect(schema.properties.version.maximum).toBe(MODEL_VERSION);
  });

  it('lists every catalog item and material in the format description', () => {
    const text = formatDescription;
    for (const item of CATALOG) expect(text, item.id).toContain(`| \`${item.id}\` | `);
    for (const material of SURFACE_MATERIALS) expect(text, material.id).toContain(`\`${material.id}\``);
  });

  it('keeps the catalog list in docs/PLAN-FORMAT.md exactly as the catalog (names, sizes, search words)', async () => {
    const expected = withGeneratedSections(formatDescription);
    // UPDATE_DOCS=1 npm test writes the current list into the file (no Node types in this project, hence the casts)
    const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
    if (env.UPDATE_DOCS === '1' && expected !== formatDescription) {
      const fsName = 'node:fs';
      const fs = (await import(/* @vite-ignore */ fsName)) as { writeFileSync: (path: URL, text: string) => void };
      fs.writeFileSync(new URL('../../docs/PLAN-FORMAT.md', import.meta.url), expected);
      return;
    }
    expect(formatDescription, 'docs/PLAN-FORMAT.md is out of date: run UPDATE_DOCS=1 npm test').toBe(expected);
  });

  it('names catalog items that exist only as such, never as examples for a placeholder', () => {
    // A placeholder example that the catalog has (e.g. heat pump) made AI assistants use a gray box instead
    const placeholderRule = buildClaudePrompt(null, '').split('\n').find((line) => line.includes('"catalogId":"placeholder"')) ?? '';
    for (const word of ['Wärmepumpe', 'Lüftung', 'Zählerschrank', 'Batteriespeicher', 'Dachbodentreppe']) {
      expect(placeholderRule.split('Nur was')[1] ?? '', word).not.toContain(word);
    }
    expect(placeholderRule).toContain('attic-ladder');
  });

  it('repairs hand-written files and reports what it changed', () => {
    const { project, warnings } = parseProjectWithReport(
      JSON.stringify({
        floors: [
          {
            walls: [
              { id: 'w', start: [0, 0], end: { x: 500, y: 0 } },
              { id: 'w', start: { x: 500, y: 0 }, end: { x: 500, y: 400 } },
              { id: 'null', start: { x: 0, y: 0 }, end: { x: 0, y: 0 } },
            ],
            openings: [
              { wallId: 'w', kind: 'window', offset: 900, width: 100 },
              { wallId: 'missing', kind: 'door', offset: 50 },
            ],
            objects: [{ catalogId: 'stair-straight', position: { x: 100, y: 100 } }, { catalogId: 'flying-carpet', position: { x: 0, y: 0 } }],
          },
          { height: 300, walls: [] },
        ],
      }),
    );
    const [ground, upper] = project.floors;
    // Missing version → current format; duplicate id replaced; zero-length wall skipped
    expect(warnings.some((w) => w.includes('Formatversion'))).toBe(true);
    expect(ground!.walls).toHaveLength(2);
    expect(new Set(ground!.walls.map((wall) => wall.id)).size).toBe(2);
    expect(warnings.some((w) => w.includes('ohne Länge'))).toBe(true);
    // Window beyond the wall end is put back onto the wall; the door without a wall is skipped
    expect(ground!.openings).toHaveLength(1);
    expect(ground!.openings[0]!.offset).toBe(450);
    expect(warnings.some((w) => w.includes('ohne passende Wand'))).toBe(true);
    // Stairs without a height factor follow the floor height; unknown furniture is kept and reported
    expect(ground!.objects[0]!.scale.z).toBeCloseTo(275 / 275);
    expect(ground!.objects).toHaveLength(2);
    expect(warnings.some((w) => w.includes('flying-carpet'))).toBe(true);
    // Floors without elevation are stacked
    expect(upper!.elevation).toBe(275);
    expect(upper!.height).toBe(300);
  });

  it('rejects unusable files with an understandable German message', () => {
    expect(() => parseProject('{"floors": [')).toThrow(/kein gültiges JSON/);
    expect(() => parseProject('[]')).toThrow(/JSON-Objekt/);
    expect(() => parseProject(JSON.stringify({ version: MODEL_VERSION, floors: [] }))).toThrow(/keine Stockwerke/);
    expect(() => parseProject(JSON.stringify({ version: 99, floors: [{}] }))).toThrow(/neueren Programmversion/);
    expect(() => parseProject(JSON.stringify({ floors: [{ walls: [{ start: { x: 0 }, end: { x: 1, y: 1 } }] }] }))).toThrow(
      /Stockwerk 1, Wand 1/,
    );
  });

  it('still reads its own files unchanged', () => {
    const sample = createSampleProject();
    expect(parseProjectWithReport(serializeProject(sample))).toEqual({ project: sample, warnings: [] });
  });
});

describe('editing with Claude via the clipboard', () => {
  it('builds a prompt with the format rules, the catalog and the current plan', () => {
    const sample = createSampleProject();
    const prompt = buildClaudePrompt(sample, 'Füge ein Gäste-WC hinzu');
    expect(prompt).toContain('Füge ein Gäste-WC hinzu');
    expect(prompt).toContain(PLAN_FORMAT_URL);
    expect(prompt).toContain('y nach UNTEN');
    expect(prompt).toContain('double-bed');
    expect(prompt).toContain('```json');
    // The plan inside the prompt is the real file and can be read back
    expect(parsePastedProject(prompt).project).toEqual(sample);
  });

  it('covers every feature a hand-written plan may use, in the prompt and in docs/PLAN-FORMAT.md', () => {
    // Written as code in the description: `railing`, "railing", `mirrored: true`, site.terrain.points
    const mentioned = (name: string) => new RegExp(`[\`".]${name.replace(/-/g, '\\-')}[\`":]`);
    // Fields of the model that Claude may write (all others are written by the app itself)
    const fields = [
      'elevation', 'height', 'thickness', 'materialLeftId', 'materialRightId', 'wallId', 'offset', 'sillHeight',
      'swingFlipped', 'hingeFlipped', 'doorStyle', 'doorFinish', 'frameInside', 'frameOutside', 'windowMode', 'floorMaterialId',
      'ceilingMaterialId', 'catalogId', 'rotation', 'scale', 'mirrored', 'label', 'color', 'brightness', 'railing',
      'stair', 'construction', 'landingAfter', 'landingDepth', 'gap', 'roof', 'pitch', 'overhang', 'ridge', 'flipped',
      'materialId', 'solar', 'mount', 'terrain', 'points', 'openSides', 'folded',
    ];
    const prompt = buildClaudePrompt(null, '');
    for (const field of fields) {
      expect(prompt, field).toContain(`"${field}"`);
      expect(formatDescription, field).toMatch(mentioned(field));
    }
    const values = [
      ...DOOR_STYLES.map((style) => style.id), ...STAIR_RAILING_STYLES, ...STAIR_CONSTRUCTIONS,
      'gable', 'shed', 'flat', 'lawn', 'terrace', 'paving', 'gravel', 'bed', 'water', 'road', 'sidewalk', 'neighbour',
      'straight', 'placeholder', 'stair-custom', 'south', 'eastWest',
    ];
    for (const value of values) {
      expect(prompt, value).toContain(value);
      expect(formatDescription, value).toMatch(mentioned(value));
    }
  });

  it('asks for a new plan when the current one is not included', () => {
    const prompt = buildClaudePrompt(null, '');
    expect(prompt).toContain('Erstelle einen Grundriss');
    expect(prompt).not.toContain('Aktueller Plan');
  });

  it('finds the plan in a chat answer with text and code fences around it', () => {
    const answer = `Hier ist dein geänderter Plan:\n\n\`\`\`json\n${example}\n\`\`\`\n\nIch habe das Bad vergrößert.`;
    expect(parsePastedProject(answer).project.name).toBe('Beispiel: kleines Haus');
    // Without fences, with text around it
    expect(parsePastedProject(`Klar! ${example} Viel Spaß`).project.floors).toHaveLength(1);
    // A small code block before the plan does not confuse it
    const two = `\`\`\`js\nconst x = 1;\n\`\`\`\n\`\`\`json\n${example}\n\`\`\``;
    expect(parsePastedProject(two).project.floors[0]!.walls).toHaveLength(5);
  });

  it('explains what is wrong with pasted text', () => {
    expect(() => extractProjectData('   ')).toThrow(/leer/);
    expect(() => extractProjectData('Ich kann das leider nicht.')).toThrow(/kein Plan gefunden/);
    expect(() => extractProjectData('```json\n{"floors": [ {"walls": ]}\n```')).toThrow(ProjectFormatError);
  });

  it('replaces the plan as one step that undo takes back', () => {
    const before = createEmptyProject('Alt');
    const services: EditorServices = { project: new ProjectStore(before), editor: new EditorStore(before.floors[0]!.id) };
    const next = parsePastedProject(example).project;
    replaceProjectUndoable(services, next);
    expect(services.project.project).toEqual(next);
    const replaced = services.project.project;
    expect(services.editor.get().activeFloorId).toBe(next.floors[0]!.id);
    expect(services.project.get().undoLabel).toBe('Plan aus Zwischenablage');
    services.project.undo();
    expect(services.project.project).toBe(before);
    services.project.redo();
    expect(services.project.project).toBe(replaced);
  });
});
