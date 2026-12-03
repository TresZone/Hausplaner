import { describe, expect, it } from 'vitest';
import { loadProject, loadSample, newProject, type EditorServices } from '../editor2d/actions';
import { DEFAULT_TOOL, EditorStore } from '../editor2d/editorState';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';

function freshServices(): EditorServices {
  const project = createEmptyProject();
  return { project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id) };
}

describe('default tool', () => {
  it('is "select", so a first tap never draws a wall', () => {
    expect(DEFAULT_TOOL).toBe('select');
  });

  it('is active when the app starts', () => {
    expect(freshServices().editor.get().tool).toBe('select');
  });

  it('comes back after a new project', () => {
    const services = freshServices();
    services.editor.set({ tool: 'wall' });
    newProject(services);
    expect(services.editor.get().tool).toBe('select');
  });

  it('comes back after loading the example house', () => {
    const services = freshServices();
    services.editor.set({ tool: 'door' });
    loadSample(services);
    expect(services.editor.get().tool).toBe('select');
  });

  it('comes back after opening a file and drops a pending furniture item', () => {
    const services = freshServices();
    services.editor.set({ tool: 'furniture', placingItemId: 'sofa' });
    loadProject(services, createEmptyProject());
    expect(services.editor.get().tool).toBe('select');
    expect(services.editor.get().placingItemId).toBeNull();
  });
});
