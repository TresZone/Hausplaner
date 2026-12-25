/**
 * Portions for the graphics card. Getting a visit ready used to hand over everything at once: about 60 shader
 * programs, hundreds of megabytes of textures and the shadows of 20 lamps in a single picture, 13 times the work
 * of a normal one. A PC with a strong graphics card froze at that moment. Now each portion is finished before
 * the next one starts.
 */

/** Shader programs the driver translates at the same time: most processor cores stay free for the PC itself. */
export function programLimit(cores: number | undefined): number {
  return Math.max(2, Math.min(6, Math.floor((cores ?? 4) / 3)));
}

/** Texture data (bytes) handed over before the graphics card has to catch up. */
export const UPLOAD_PORTION = 32 * 1024 * 1024;

/** Graphics memory of a color texture with its smaller copies. */
export function textureBytes(image: unknown): number {
  const { width = 0, height = 0 } = (image ?? {}) as { width?: number; height?: number };
  return Math.round((width * height * 4 * 4) / 3);
}

/** Longest wait for one portion; a browser that never reports the end must not block the visit. */
const LONGEST_WAIT_MS = 2000;

type FenceContext = Pick<WebGL2RenderingContext, 'fenceSync' | 'clientWaitSync' | 'deleteSync' | 'flush' | 'SYNC_GPU_COMMANDS_COMPLETE' | 'TIMEOUT_EXPIRED'>;

/** Yields `percent` once per picture until the graphics card has done everything it was given so far. */
export function* untilDone(gl: FenceContext, percent: number, now: () => number = () => performance.now()): Generator<number> {
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) return;
  gl.flush();
  const since = now();
  try {
    do yield percent;
    while (now() - since < LONGEST_WAIT_MS && gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED);
  } finally {
    gl.deleteSync(sync);
  }
}
