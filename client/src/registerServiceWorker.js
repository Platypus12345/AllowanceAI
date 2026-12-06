// Service worker registration, replacing the one vite-plugin-pwa injects.
//
// ── Why this file exists ──────────────────────────────────────────────────────
//
// The injected registration was one line:
//
//   navigator.serviceWorker.register('/sw.js', { scope: '/' })
//
// It registers and then does nothing else, which with this config produces a
// deployment that looks like it did not happen. The generated worker precaches
// index.html and serves every navigation from it
// (NavigationRoute + createHandlerBoundToURL('/index.html')), and index.html is what
// names the hashed JS bundle. So after a deploy:
//
//   load 1 — the OLD index.html is served from the precache, naming the OLD bundle.
//            In the background the browser notices sw.js changed and installs the new
//            worker, which calls skipWaiting() and clientsClaim() and takes over.
//   load 2 — the new precache answers, and the new app finally appears.
//
// Every user therefore sees the previous version once after each release, and anyone
// who reloads once and concludes "the deploy did not work" is reading real evidence.
// `registerType: 'autoUpdate'` promises this is handled; the injected script is what
// does not hold up its end.
//
// So: reload the page when a NEW worker takes control.

/** Guard so two events cannot trigger two reloads. */
let reloading = false;

export function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

  // Whether this page is already controlled, captured BEFORE registering.
  //
  // clientsClaim() fires controllerchange on a first-ever visit too, when the page
  // goes from no controller to one. Reloading there would mean every new visitor's
  // first page load flickers for no reason — there is no stale content to escape,
  // because there was no previous version. Only a change of controller on a page that
  // already had one means "a new release just took over".
  const hadController = Boolean(navigator.serviceWorker.controller);

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((registration) => {
        // An explicit check on every load. The browser checks sw.js on navigation by
        // itself, but a PWA opened from the home screen and left running for days may
        // not navigate at all.
        registration.update().catch(() => {});
      })
      .catch(() => {
        // A failed registration costs offline support, not the app. Nothing here is
        // worth showing the user an error about.
      });
  });

  // Delete any API responses cached by a previous version of this app.
  //
  // Earlier builds ran a NetworkFirst route over /api/ with a 10-second network
  // timeout, which was wrong twice over for a finance app:
  //
  //  * Render's free tier sleeps, and a cold start takes far longer than 10s. The
  //    worker would give up and serve the CACHED dashboard — last month's numbers,
  //    presented as current, with nothing on screen to say so.
  //  * A workbox cache is keyed by URL. The Authorization header is not part of that
  //    key, so on a shared browser — a hostel laptop, which is this app's actual
  //    setting — a second user whose request was slow could be handed the first
  //    user's cached /api/dashboard/summary.
  //
  // The route is gone from vite.config.js, but cleanupOutdatedCaches() only prunes
  // PRECACHES: a named runtime cache would sit on disk indefinitely, holding one
  // user's financial data. This removes it.
  if (typeof caches !== 'undefined') {
    caches.delete('api-cache').catch(() => {});
  }
}

export default registerServiceWorker;
