import { useSyncExternalStore } from 'react';

type Listener = () => void;

/** Minimal observable state container (no globals; instances are passed via React context). */
export class Store<T extends object> {
  private state: T;
  private readonly listeners = new Set<Listener>();

  constructor(initial: T) {
    this.state = initial;
  }

  get = (): T => this.state;

  set(update: Partial<T> | ((current: T) => Partial<T>)): void {
    const partial = typeof update === 'function' ? update(this.state) : update;
    let changed = false;
    for (const key of Object.keys(partial) as Array<keyof T>) {
      if (!Object.is(this.state[key], partial[key])) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...partial };
    this.emit();
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  protected replace(next: T): void {
    this.state = next;
    this.emit();
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

/**
 * Subscribes a component to a slice of a store.
 * The selector must return a primitive or a reference that is stored inside the state
 * (never a freshly created object), otherwise React would re-render endlessly.
 */
export function useStore<T extends object, S>(store: Store<T>, selector: (state: T) => S): S {
  const read = () => selector(store.get());
  // The same value when rendering to a string (tests), where there is no browser
  return useSyncExternalStore(store.subscribe, read, read);
}
