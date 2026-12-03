import { Store } from '../utils/store';
import type { Command } from './commands';
import type { Project } from './types';

interface HistoryEntry {
  readonly command: Command;
  /** Consecutive commands with the same key (e.g. one mouse drag) collapse into a single undo step. */
  readonly mergeKey?: string;
}

interface ProjectState {
  readonly project: Project;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoLabel: string | null;
  readonly redoLabel: string | null;
}

const HISTORY_LIMIT = 200;

/** Holds the current project and the undo/redo history. The only place where the project is replaced. */
export class ProjectStore extends Store<ProjectState> {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];

  constructor(project: Project) {
    super({ project, canUndo: false, canRedo: false, undoLabel: null, redoLabel: null });
  }

  get project(): Project {
    return this.get().project;
  }

  execute(command: Command, options: { mergeKey?: string } = {}): void {
    let project = this.project;
    const top = this.undoStack[this.undoStack.length - 1];
    let entry = command;
    if (options.mergeKey && top?.mergeKey === options.mergeKey) {
      project = top.command.revert(project);
      this.undoStack.pop();
      // Undo goes back to the state before the first step of the merged group, whichever state
      // the new command was built from (drag start or the previous step)
      const first = top.command;
      entry = { label: command.label, apply: (p) => command.apply(p), revert: (p) => first.revert(p) };
    }
    project = command.apply(project);
    this.undoStack.push({ command: entry, mergeKey: options.mergeKey });
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack = [];
    this.commit(project);
  }

  /** Reverts and drops the last command if it belongs to the given merge group (e.g. a drag back to the origin). */
  cancelMerge(mergeKey: string): void {
    const top = this.undoStack[this.undoStack.length - 1];
    if (top?.mergeKey !== mergeKey) return;
    this.undoStack.pop();
    this.commit(top.command.revert(this.project));
  }

  undo(): void {
    const entry = this.undoStack.pop();
    if (!entry) return;
    this.redoStack.push(entry);
    this.commit(entry.command.revert(this.project));
  }

  redo(): void {
    const entry = this.redoStack.pop();
    if (!entry) return;
    this.undoStack.push({ command: entry.command });
    this.commit(entry.command.apply(this.project));
  }

  /** Replaces the whole project (new / load) and clears the history. */
  load(project: Project): void {
    this.undoStack = [];
    this.redoStack = [];
    this.commit(project);
  }

  private commit(project: Project): void {
    const lastUndo = this.undoStack[this.undoStack.length - 1];
    const lastRedo = this.redoStack[this.redoStack.length - 1];
    this.replace({
      project,
      canUndo: lastUndo !== undefined,
      canRedo: lastRedo !== undefined,
      undoLabel: lastUndo?.command.label ?? null,
      redoLabel: lastRedo?.command.label ?? null,
    });
  }
}
