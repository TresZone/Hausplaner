import { describe, expect, it } from 'vitest';
import { type ServiceWorkerLike, type UpdateContainer, type UpdateRegistration, UpdateService } from '../pwa/updates';

/** A fake service worker that changes its state on demand. */
class FakeWorker implements ServiceWorkerLike {
  private readonly listeners = new Set<() => void>();
  constructor(public state: string) {}
  addEventListener(_type: 'statechange', listener: () => void) {
    this.listeners.add(listener);
  }
  removeEventListener(_type: 'statechange', listener: () => void) {
    this.listeners.delete(listener);
  }
  become(state: string) {
    this.state = state;
    for (const listener of [...this.listeners]) listener();
  }
}

function setup(options: { controller?: boolean; newVersion?: boolean; fail?: boolean; online?: boolean } = {}) {
  const controllerListeners: Array<() => void> = [];
  let reloads = 0;
  const incoming = options.newVersion ? new FakeWorker('installing') : null;
  const registration: UpdateRegistration = {
    installing: null,
    waiting: null,
    async update() {
      if (options.fail) throw new Error('network');
      if (incoming) {
        (registration as { installing: ServiceWorkerLike | null }).installing = incoming;
        // The new worker installs, activates itself and takes over the page
        queueMicrotask(() => {
          incoming.become('activated');
          for (const listener of controllerListeners) listener();
        });
      }
    },
  };
  const container: UpdateContainer = {
    controller: options.controller === false ? null : {},
    getRegistration: async () => registration,
    addEventListener: (_type, listener) => controllerListeners.push(listener),
  };
  const service = new UpdateService({
    container,
    reload: () => reloads++,
    isOnline: () => options.online ?? true,
    now: () => 1000,
  });
  return { service, fireControllerChange: () => controllerListeners.forEach((l) => l()), reloads: () => reloads };
}

describe('looking for updates', () => {
  it('says "unavailable" without a service worker (dev server, single file)', async () => {
    const service = new UpdateService({ container: null, reload: () => undefined, isOnline: () => true, now: () => 0 });
    expect(service.get().state).toBe('unavailable');
    expect(await service.check()).toBe('unavailable');
  });

  it('reports the newest version when nothing new is found', async () => {
    const { service } = setup();
    expect(await service.check()).toBe('latest');
    expect(service.get().lastChecked).toBe(1000);
  });

  it('finds a new version and reloads on request', async () => {
    const { service, reloads } = setup({ newVersion: true });
    expect(await service.check()).toBe('ready');
    service.applyUpdate();
    expect(reloads()).toBe(1);
  });

  it('notices a version that arrived in the background (app start)', () => {
    const { service, fireControllerChange } = setup();
    fireControllerChange();
    expect(service.get().state).toBe('ready');
  });

  it('does not call the very first installation an update', () => {
    const { service, fireControllerChange } = setup({ controller: false });
    fireControllerChange();
    expect(service.get().state).toBe('idle');
  });

  it('tells "offline" apart from other errors', async () => {
    expect(await setup({ fail: true, online: false }).service.check()).toBe('offline');
    expect(await setup({ fail: true, online: true }).service.check()).toBe('error');
  });
});
