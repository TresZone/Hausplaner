import type { Plugin } from 'vite';
import { ALLOWED_ORIGINS } from './src/io/online/onlineFetch.ts';

/**
 * Content Security Policy for the built app (format 6, online mode).
 *
 * The browser enforces it for the whole page: scripts only from the app itself, and network connections only to
 * the app itself and the fixed list of official servers of the online mode (src/io/online/onlineFetch.ts).
 * Every other address – other websites, trackers, devices in the home network (router, NAS, 192.168.x.x) – is
 * blocked by the browser, even if a bug in the app tried to reach it. Offline projects additionally never send
 * any request (checked in onlineFetch.ts).
 *
 * "single": the one-file build has its script and styles inside the HTML, so it needs 'unsafe-inline' there.
 * Only built pages get the policy; the dev server ("npm run dev") needs inline scripts for hot reloading.
 */
export function contentSecurityPolicy(single: boolean): string {
  const inline = single ? " 'unsafe-inline'" : '';
  return [
    "default-src 'self'",
    `script-src 'self'${inline}`,
    // React sets style attributes; the one-file build inlines the stylesheet
    "style-src 'self' 'unsafe-inline'",
    // Textures, photos and plan images are created in the app (data: and blob: URLs)
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' data: blob: ${ALLOWED_ORIGINS.join(' ')}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "media-src 'self' data: blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    'upgrade-insecure-requests',
  ].join('; ');
}

export function securityPolicyPlugin(single: boolean): Plugin {
  return {
    name: 'hausplaner-security-policy',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy(single) },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}
