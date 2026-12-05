// Unknown /api routes answer in JSON, like every other API response.
//
// Express's default 404 is an HTML page, so a client calling a route this server does
// not have got `<!DOCTYPE html>` where it expected `{ error }`. Every error handler in
// the web and mobile clients reads `response.data.error`, which is undefined for HTML,
// so a missing endpoint surfaced as a generic "something went wrong" with no clue that
// the route was simply absent. The commonest way to hit this is a server process older
// than the route the client is calling — which is exactly how it was found.
//
// Mount this AFTER every /api route, as `app.use('/api', apiNotFound)`.
module.exports = function apiNotFound(req, res) {
  res.status(404).json({ error: `No such API route: ${req.method} /api${req.path}` });
};
