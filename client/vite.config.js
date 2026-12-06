import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // The plugin's own registration script is a bare `register()` that never
      // reloads when a new worker takes control, which made every deploy appear to
      // have failed until the user reloaded a second time. src/registerServiceWorker.js
      // replaces it and is imported by main.jsx.
      injectRegister: null,
      includeAssets: ['icon.svg', 'favicon.svg'],
      manifest: {
        name: 'AllowanceAI',
        short_name: 'AllowanceAI',
        description: 'AI-powered personal finance for hostel students',
        theme_color: '#f4f1e8',
        background_color: '#f4f1e8',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        navigateFallback: '/index.html',
        // No runtime cache over /api/. There used to be a NetworkFirst route here
        // with a 10-second network timeout, and it was wrong twice over for an app
        // holding someone's finances:
        //
        //  * Render's free tier sleeps and a cold start takes much longer than 10s,
        //    so the worker gave up and served the CACHED dashboard — a previous
        //    month's numbers presented as current, with nothing on screen saying so.
        //    "I deployed and nothing changed" is exactly what that looks like.
        //  * A workbox cache is keyed by URL, and the Authorization header is not
        //    part of that key. On a shared browser — a hostel laptop, which is this
        //    app's actual setting — a second user whose request was slow could be
        //    handed the first user's cached /api/dashboard/summary.
        //  * `statuses: [0, 200]` also cached opaque responses, so a blocked
        //    cross-origin request could be stored as though it had succeeded.
        //
        // The app shell is still precached, so the app opens offline — it just shows
        // its own "could not reach the API" state instead of inventing figures.
        // registerServiceWorker.js deletes the old 'api-cache' from existing installs,
        // because cleanupOutdatedCaches() prunes precaches and not runtime caches.
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
});
