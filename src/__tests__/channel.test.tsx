import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { serviceWorkerPlugin } from '../../serviceWorkerPlugin';
import { channelAddress, channelAtStart, type ChannelEnvironment, chooseChannel, markStarted } from '../pwa/channel';
import { UpdateService } from '../pwa/updates';
import { fetchOwnFile } from '../pwa/ownFiles';
import { installedVersion, versionName } from '../pwa/version';
import { ChannelSetting } from '../ui/ChannelSetting';
import { VersionLine } from '../ui/UpdateBanner';

const STABLE = 'https://example.org/Hausplaner/';
const BETA = STABLE + 'beta/';

function environment(page: string, { caches = [] as string[], online = true, entries = {} as Record<string, string> } = {}) {
  const saved = new Map(Object.entries(entries));
  const asked: string[] = [];
  const env: ChannelEnvironment = {
    page,
    storage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => void saved.set(key, value), removeItem: (key) => void saved.delete(key) },
    cacheNames: async () => caches,
    load: async (url) => {
      asked.push(url);
      if (!online) throw new TypeError('offline');
      return { ok: true };
    },
  };
  return { env, saved, asked };
}

describe('stable version and beta', () => {
  it('finds the other channel from any page of the app', () => {
    expect(channelAddress('beta', STABLE)).toBe(BETA);
    expect(channelAddress('beta', STABLE + 'index.html#x')).toBe(BETA);
    expect(channelAddress('stable', BETA + 'index.html')).toBe(STABLE);
  });

  it('switches without touching a saved house and remembers the choice', async () => {
    const houses = { 'hausplaner.autosave': 'stable house', 'beta.hausplaner.autosave': 'beta house' };
    const { env, saved, asked } = environment(STABLE, { entries: houses });
    expect(await chooseChannel('beta', env)).toBe(BETA);
    expect(asked).toEqual([BETA + 'beta.webmanifest']);
    expect(await channelAtStart(env)).toBe(BETA);
    expect(await chooseChannel('stable', { ...env, page: BETA })).toBe(STABLE);
    expect(await channelAtStart(env)).toBeNull();
    expect(Object.fromEntries(saved)).toMatchObject(houses);
  });

  it('starts the beta offline only when it is installed', async () => {
    const entries = { 'hausplaner.channel': 'beta' };
    expect(await channelAtStart(environment(STABLE, { online: false, entries }).env)).toBeNull();
    expect(await channelAtStart(environment(STABLE, { online: false, entries, caches: ['hausplanerBeta-textures-v1', 'hausplaner-1'] }).env)).toBeNull();
    expect(await channelAtStart(environment(STABLE, { online: false, entries, caches: ['hausplanerBeta-2026'] }).env)).toBe(BETA);
    expect(await chooseChannel('beta', environment(STABLE, { online: false }).env)).toBeNull();
  });

  it('comes back to the stable version when the beta does not start', async () => {
    const { env, saved } = environment(STABLE, { entries: { 'hausplaner.channel': 'beta' } });
    expect(await channelAtStart(env)).toBe(BETA);
    markStarted(env.storage);
    expect([await channelAtStart(env), await channelAtStart(env)]).toEqual([BETA, BETA]);
    expect(await channelAtStart(env)).toBeNull();
    expect(saved.has('hausplaner.channel')).toBe(false);
  });

  it('offers both versions in the settings, the explanation behind the (i)', () => {
    const html = renderToStaticMarkup(<ChannelSetting current="stable" available />);
    expect(html).toContain('aria-label="Erklärung: Kanal"');
    expect(html).toMatch(/aria-checked="true"[^>]*>Hauptversion/);
    expect(renderToStaticMarkup(<ChannelSetting current="beta" available />)).toMatch(/aria-checked="true"[^>]*>Beta/);
    expect(renderToStaticMarkup(<ChannelSetting available={false} />)).toBe('');
  });
});

describe('files of the app itself', () => {
  it('are read only from the server the app came from', async () => {
    await expect(fetchOwnFile('https://elsewhere.example/version.json', BETA)).rejects.toThrow('Not a file of the app');
    await expect(fetchOwnFile('//elsewhere.example/version.json', BETA)).rejects.toThrow('Not a file of the app');
  });
});

describe('version number', () => {
  it('is written next to the service worker, which keeps it for offline starts', () => {
    const files: { fileName: string; source: string }[] = [];
    const generate = serviceWorkerPlugin(true, '0.2.87').generateBundle as unknown as (options: object, bundle: object) => void;
    generate.call({ emitFile: (file: (typeof files)[number]) => void files.push(file) } as never, {}, {});
    expect(JSON.parse(files.find((file) => file.fileName === 'version.json')!.source)).toEqual({ version: '0.2.87' });
    expect(files.find((file) => file.fileName === 'sw.js')!.source).toContain('"./version.json"');
  });

  it('accepts only a number from the server', async () => {
    const answer = (body: unknown, ok = true) => async () => ({ ok, json: async () => body });
    expect(await installedVersion(answer({ version: '0.2.88' }))).toBe('0.2.88');
    expect(await installedVersion(answer({ version: '<b>' }))).toBeNull();
    expect(await installedVersion(answer({}, false))).toBeNull();
    expect([versionName('0.2.88', true), versionName('0.2.88', false)]).toEqual(['0.2.88 Beta', '0.2.88']);
  });

  it('shows the running version and the new one once it has arrived', async () => {
    let changed = () => {};
    const updates = new UpdateService({
      container: { controller: {}, getRegistration: async () => undefined, addEventListener: (_type, listener) => void (changed = listener) },
      reload: () => undefined, isOnline: () => true, now: () => 0, installedVersion: async () => '0.2.88',
    });
    const line = () => renderToStaticMarkup(<VersionLine updates={updates} version="0.2.87" />);
    expect(line()).toBe('<p class="welcome-version">Version 0.2.87</p>');
    changed();
    await Promise.resolve();
    expect(line()).toContain('Neu: 0.2.88');
    expect(renderToStaticMarkup(<VersionLine updates={updates} version={null} />)).toBe('');
  });
});
