import { describe, expect, it } from 'vitest';
import { EditorStore } from '../editor2d/editorState';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { QuietTime } from '../utils/quiet';
import { canPrepareVisit, viewServices } from '../viewer3d/viewServices';

function setup() {
  const project = createEmptyProject();
  const editor = new EditorStore(project.floors[0]!.id, { viewMode: 'split', renderMode: 'planning', renderQuality: 'medium' });
  const services = { project: new ProjectStore(project), editor };
  return { editor, visit: viewServices(services, 'visit').editor, planner: viewServices(services, 'planner').editor };
}

describe('the visit prepared behind the plan', () => {
  it('sees the same state before and after opening, so nothing is built twice', () => {
    const { editor, visit } = setup();
    editor.set({ selectedIds: ['sofa'], timeOfDay: 20 });
    const before = visit.get();
    expect(before).toMatchObject({ viewMode: '3d', renderMode: 'realistic', wholeHouse: true, selectedIds: [], timeOfDay: 20 });
    editor.showView('3d');
    expect(visit.get()).toEqual(before);
    expect(visit.get().selectedIds).toBe(before.selectedIds);
  });

  it('uses the quality chosen in the last visit', () => {
    const { editor, visit } = setup();
    editor.showView('3d');
    visit.set({ renderQuality: 'high', ultra: true });
    editor.showView('split');
    expect(editor.get().renderQuality).toBe('medium');
    expect(visit.get()).toMatchObject({ renderQuality: 'high', ultra: true });
  });

  it('does not disturb the plan while hidden', () => {
    const { editor, visit } = setup();
    const before = editor.get();
    visit.set({ view3dCenter: { x: 1, y: 2 }, walking: true, timeOfDay: 3 });
    visit.notify('Grafikspeicher');
    const end = visit.busy.begin();
    expect(editor.busy.active).toBe(false);
    end();
    expect(editor.get()).toEqual(before);
  });

  it('opens and leaves the visit through any view alike', () => {
    const { editor, planner, visit } = setup();
    planner.showView('3d');
    expect(editor.visitOrigin).toBe('split');
    visit.showView('split');
    expect(editor.get()).toMatchObject({ viewMode: 'split', renderMode: 'planning' });
  });

  it('hands over the end of a walk when the visit is left', () => {
    const { editor, visit } = setup();
    editor.showView('3d');
    visit.set({ walking: true });
    expect(editor.get().walking).toBe(true);
    editor.showView('split');
    visit.set({ walking: false });
    expect(editor.get().walking).toBe(false);
  });

  it('lets the planner sleep unchanged during a visit', () => {
    const { editor, planner } = setup();
    editor.set({ selectedIds: ['sofa'] });
    const before = planner.get();
    editor.showView('3d');
    editor.set({ timeOfDay: 5 });
    expect(planner.get()).toBe(before);
    editor.showView('split');
    expect(planner.get()).toBe(editor.get());
    expect(planner.get()).toMatchObject({ viewMode: 'split', renderMode: 'planning', timeOfDay: 5 });
  });

  it('is prepared on capable PCs only', () => {
    const pc = { handheld: false, mode: 'production' };
    expect(canPrepareVisit(pc)).toBe(true);
    expect(canPrepareVisit({ ...pc, memory: 8, cores: 8 })).toBe(true);
    expect(canPrepareVisit({ ...pc, memory: 4 })).toBe(false);
    expect(canPrepareVisit({ ...pc, cores: 2 })).toBe(false);
    expect(canPrepareVisit({ ...pc, handheld: true })).toBe(false);
    expect(canPrepareVisit({ ...pc, mode: 'single' })).toBe(false);
  });

  it('waits until the user pauses', () => {
    let now = 0;
    const page = new EventTarget(), quiet = new QuietTime(page, () => now);
    now = 3000;
    expect(quiet.elapsed).toBe(3000);
    page.dispatchEvent(new Event('pointermove'));
    expect(quiet.elapsed).toBe(0);
    quiet.dispose();
    now = 5000;
    page.dispatchEvent(new Event('keydown'));
    expect(quiet.elapsed).toBe(2000);
  });
});
