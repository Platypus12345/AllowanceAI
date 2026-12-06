/**
 * Resolve frontend base URL for redirects (OAuth, password reset).
 * Prefers the first HTTPS production URL in CLIENT_URL when set.
 */
function getClientBaseUrl() {
  const raw = process.env.CLIENT_URL || 'http://localhost:5173';
  const urls = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const production = urls.find(
    (u) => u.startsWith('https://') && !u.includes('localhost') && !u.includes('127.0.0.1')
  );

  return (production || urls[0]).replace(/\/$/, '');
}

function getGoogleCallbackUrl() {
  const url =
    process.env.GOOGLE_CALLBACK_URL ||
    (process.env.NODE_ENV === 'production'
      ? 'https://allowanceai-api.onrender.com/api/auth/google/callback'
      : 'http://localhost:5000/api/auth/google/callback');

  return url.replace(/\/$/, '');
}

/**
 * Where the mobile OAuth flow hands back to the app.
 *
 * A fixed server-side value, NOT a redirect target supplied by the client. Letting the
 * caller name the redirect would turn this endpoint into an open redirect that hands a
 * credential to any address an attacker can get into the URL — the classic OAuth
 * mistake, and the reason the allowed destination lives here instead.
 *
 * The scheme must match `expo.scheme` in mobile/app.json (`allowanceai`). They are two
 * halves of one contract: change one and the login dead-ends in the browser with no
 * error, because Android simply finds no app registered for the scheme.
 */
function getMobileAuthRedirect() {
  const url = process.env.MOBILE_AUTH_REDIRECT || 'allowanceai://auth-callback';
  return url.replace(/\/$/, '');
}

module.exports = {
  getClientBaseUrl,
  getGoogleCallbackUrl,
  getMobileAuthRedirect,
};
