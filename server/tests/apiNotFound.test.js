// An API that returns HTML for a route it does not have breaks every client's error
// handling at once: `response.data.error` is undefined for an HTML body, so a missing
// endpoint reads as an unexplained generic failure rather than a missing endpoint.
//
// This was not hypothetical. The calendar heatmap shipped, a server process that
// predated the route was still running, and the dashboard showed "Could not load your
// calendar" — the same message it shows when the API is unreachable, when it crashes,
// and when it returns a 500. Four causes, one sentence, four different fixes.

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const apiNotFound = require('../middleware/apiNotFound');

function appWith404() {
  const app = express();
  app.get('/api/real', (req, res) => res.json({ ok: true }));
  app.use('/api', apiNotFound);
  return app;
}

async function get(app, path) {
  const server = app.listen(0);
  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}${path}`);
    return { status: res.status, type: res.headers.get('content-type'), text: await res.text() };
  } finally {
    server.close();
  }
}

describe('unknown /api routes answer in JSON', () => {
  test('a missing route returns a parseable { error }, not an HTML page', async () => {
    const res = await get(appWith404(), '/api/dashboard/calendar');

    assert.equal(res.status, 404);
    assert.match(res.type, /application\/json/);

    // The negative control — this is the whole point of the middleware. Express's
    // default 404 body begins with "<!DOCTYPE html>", and it is what shipped before.
    assert.ok(
      !res.text.trim().startsWith('<'),
      `body must not be HTML, got: ${res.text.slice(0, 80)}`
    );

    const body = JSON.parse(res.text);
    assert.equal(typeof body.error, 'string');
    // The message has to name the route, or it is no more useful than the HTML was.
    assert.match(body.error, /\/api\/dashboard\/calendar/);
    assert.match(body.error, /GET/);
  });

  test('a route that DOES exist is untouched', async () => {
    // Negative control for the mount position: a catch-all placed wrongly would
    // swallow real routes, and every one of these tests would still pass without it.
    const res = await get(appWith404(), '/api/real');

    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(res.text), { ok: true });
  });

  test('the method is reported, so POST-vs-GET mistakes are visible', async () => {
    const app = appWith404();
    const server = app.listen(0);
    try {
      const { port } = server.address();
      const res = await fetch(`http://127.0.0.1:${port}/api/real`, { method: 'POST' });
      const body = await res.json();

      assert.equal(res.status, 404);
      // GET /api/real exists; POST does not. Without the method in the message this
      // reads as "the route is missing", which would send someone looking in the
      // wrong place entirely.
      assert.match(body.error, /POST/);
      assert.ok(!/GET/.test(body.error), `must not claim GET: ${body.error}`);
    } finally {
      server.close();
    }
  });
});
