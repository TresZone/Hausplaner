import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { channelAddress, channelAtStart, type ChannelEnvironment, chooseChannel, markStarted } from '../pwa/channel';
import { fetchOwnFile } from '../pwa/ownFiles';
import { ChannelSetting } from '../ui/ChannelSetting';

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

  it('explains in the settings what happens to the house', () => {
    const html = renderToStaticMarkup(<ChannelSetting current="stable" available />);
    expect(html).toContain('Dein Haus hier bleibt unverändert');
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
