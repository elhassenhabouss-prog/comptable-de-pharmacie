import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

/**
 * Content-Security-Policy for the production build. Everything is served from
 * the app's own origin (fully offline): no external scripts, no remote APIs.
 * 'unsafe-inline' is limited to styles (React style attributes / charts).
 * Not applied in dev because Vite's dev server injects inline scripts.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function contentSecurityPolicy(): Plugin {
  return {
    name: 'pharmacy-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />\n    <meta name="referrer" content="no-referrer" />`
      );
    },
  };
}

/**
 * Public base path. "/" for local/dev; the GitHub Pages workflow sets BASE_PATH
 * to "/<repository>/" so assets, the manifest and the service worker resolve
 * under the project sub-path.
 */
const BASE = (() => {
  const raw = (process.env.BASE_PATH || '/').trim();
  return ('/' + raw.replace(/^\/+|\/+$/g, '') + '/').replace(/\/+/g, '/');
})();

export default defineConfig(() => {
  return {
    base: BASE,
    plugins: [
      react(),
      tailwindcss(),
      contentSecurityPolicy(),
      VitePWA({
        // 'prompt': a new version waits until the user applies it (see src/utils/pwaUpdate.ts).
        registerType: 'prompt',
        injectRegister: false,
        manifestFilename: 'manifest.webmanifest',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: BASE,
          name: 'محاسب الصيدلية | Comptable de Pharmacie',
          short_name: 'محاسب صيدلية',
          description: 'تطبيق محاسبي متكامل لإدارة الحسابات المالية اليومية للصيدليات دون اتصال بالإنترنت.',
          theme_color: '#0B5C66',
          background_color: '#F2F4F3',
          display: 'standalone',
          orientation: 'portrait-primary',
          dir: 'rtl',
          lang: 'ar',
          start_url: BASE,
          scope: BASE,
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          // ttf = Arabic font embedded in PDF reports (must work offline)
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,ttf}'],
          cleanupOutdatedCaches: true,
          navigateFallback: 'index.html',
        },
        devOptions: {
          // Service worker disabled in dev to avoid stale caches while developing.
          enabled: false,
          type: 'module',
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
