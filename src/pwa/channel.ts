import { fetchOwnFile } from './ownFiles';

/**
 * Two versions of the app are published side by side: the stable one, and the beta in the folder "beta/".
 * The settings switch between them. Each keeps its own plan and settings (see storage.ts), so a switch never
 * touches a saved house. Only the choice itself is shared.
 */
export type Channel = 'stable' | 'beta';

const CHOICE_KEY = 'hausplaner.channel';
/** Starts of the beta in a row that did not get as far as showing the app. */
const FAILED_KEY = 'hausplaner.channel.failed';
const MAX_FAILED = 2;

/** Cache names of serviceWorkerPlugin.ts, and a small file that is there when the channel is published. */
const FILES: Record<Channel, { cache: string; probe: string }> = {
  stable: { cache: 'hausplaner-', probe: 'manifest.webmanifest' },
  beta: { cache: 'hausplanerBeta-', probe: 'beta.webmanifest' },
};

export const CURRENT_CHANNEL: Channel = import.meta.env.MODE === 'beta' ? 'beta' : 'stable';

/** Only the published web app has a second channel, not the dev server or the single file. */
export const channelsAvailable = (): boolean =>
  import.meta.env.PROD && import.meta.env.MODE !== 'single' && location.protocol.startsWith('http');

/** Start page of a channel, seen from a page of the other one. */
export function channelAddress(target: Channel, page: string): string {
  return new URL(target === 'beta' ? './beta/' : '../', page).href;
}

export interface ChannelEnvironment {
  readonly page: string;
  readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  readonly cacheNames: () => Promise<readonly string[]>;
  readonly load: (url: string) => Promise<{ readonly ok: boolean }>;
}

function browser(): ChannelEnvironment {
  return {
    page: location.href,
    storage: localStorage,
    cacheNames: async () => ('caches' in window ? caches.keys() : []),
    load: (url) => fetchOwnFile(url),
  };
}

/** Installed here already (starts offline, too), or there on the server? */
async function isReachable(target: Channel, env: ChannelEnvironment): Promise<boolean> {
  const { cache, probe } = FILES[target];
  try {
    const names = await env.cacheNames();
    if (names.some((name) => name.startsWith(cache) && !name.includes('textures'))) return true;
    const answer = await env.load(new URL(probe, channelAddress(target, env.page)).href);
    return answer.ok;
  } catch {
    return false;
  }
}

/** Remembers the choice and returns the address to open, or null if that channel cannot be reached now. */
export async function chooseChannel(target: Channel, env: ChannelEnvironment = browser()): Promise<string | null> {
  if (!(await isReachable(target, env))) return null;
  try {
    env.storage.setItem(CHOICE_KEY, target);
    env.storage.removeItem(FAILED_KEY);
  } catch {
    // Storage blocked: the switch works, but only until the next start
  }
  return channelAddress(target, env.page);
}

/**
 * The installed app always starts with the stable version. If the beta was chosen, this returns its address.
 * Not when it cannot be reached, and not when it repeatedly failed to start: nobody gets stuck there.
 */
export async function channelAtStart(env: ChannelEnvironment = browser()): Promise<string | null> {
  try {
    if (env.storage.getItem(CHOICE_KEY) !== 'beta') return null;
    const failed = Number(env.storage.getItem(FAILED_KEY)) || 0;
    if (failed >= MAX_FAILED) {
      env.storage.removeItem(CHOICE_KEY);
      env.storage.removeItem(FAILED_KEY);
      return null;
    }
    if (!(await isReachable('beta', env))) return null;
    env.storage.setItem(FAILED_KEY, String(failed + 1));
    return channelAddress('beta', env.page);
  } catch {
    return null;
  }
}

/** The app is on the screen. */
export function markStarted(storage: ChannelEnvironment['storage'] = localStorage): void {
  try {
    storage.removeItem(FAILED_KEY);
  } catch {
    // Storage blocked: nothing was counted either
  }
}
