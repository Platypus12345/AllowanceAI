const express = require('express');
const passport = require('passport');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const router = express.Router();
const verifyJWT = require('../middleware/verifyJWT');
const prisma = require('../config/prisma');
const { getClientBaseUrl, getMobileAuthRedirect } = require('../config/appUrls');
const authCodes = require('../services/authCodeStore');

function signToken(userId) {
  return jwt.sign({ userId }, process.env.JWT_SECRET || 'secret', { expiresIn: '30d' });
}

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    _id: user.id,
    email: user.email,
    googleId: user.googleId || null,
    allowance: user.monthlyAllowance != null ? Number(user.monthlyAllowance) : null,
    monthlyAllowance: user.monthlyAllowance != null ? Number(user.monthlyAllowance) : null,
    createdAt: user.createdAt,
  };
}

// Start the Google flow. `?client=mobile` makes it finish in the app instead of the
// browser; anything else is the web flow and behaves exactly as before.
//
// Which client started the flow is recorded SERVER-SIDE against the state nonce, not
// read back off the callback URL. A `client` parameter trusted at the callback would
// let anyone who can make the browser hit that URL choose where a freshly minted
// credential gets sent.
router.get('/google', (req, res, next) => {
  const state = authCodes.issueState(req.query.client === 'mobile' ? 'mobile' : 'web');
  passport.authenticate('google', { scope: ['profile', 'email'], state, session: false })(
    req,
    res,
    next
  );
});

router.get(
  '/google/callback',
  (req, res, next) => {
    // Redeemed FIRST, before passport looks at the response, so a callback we did not
    // initiate is refused without a user ever being looked up or created. This is the
    // CSRF protection for the flow: the previous version had none, because passport's
    // own `state: true` support needs a session and this API is stateless.
    const client = authCodes.redeemState(req.query.state);
    if (!client) {
      return res.redirect(`${getClientBaseUrl()}/login?error=invalid_state`);
    }

    // Where a failure has to be reported changes with the client: sending the phone to
    // a web login page would strand the user in a browser tab with no way back.
    const fail = (reason) =>
      client === 'mobile'
        ? res.redirect(`${getMobileAuthRedirect()}?error=${reason}`)
        : res.redirect(`${getClientBaseUrl()}/login?error=${reason}`);

    passport.authenticate('google', { session: false }, (err, user) => {
      if (err) {
        console.error('PASSPORT AUTH ERROR:', err.message);
        return fail('auth_failed');
      }
      if (!user) {
        return fail('no_user');
      }

      if (client === 'mobile') {
        // A code, not the token. See services/authCodeStore.js for why a JWT must not
        // travel in a custom-scheme redirect.
        const code = authCodes.issueCode(user.id);
        return res.redirect(`${getMobileAuthRedirect()}?code=${code}`);
      }

      const token = signToken(user.id);
      res.redirect(`${getClientBaseUrl()}/auth/callback?token=${token}`);
    })(req, res, next);
  }
);

// Second half of the mobile flow: the app trades its one-time code for a real token
// over HTTPS. POST so the code cannot end up in a server access log or a Referer
// header the way a query string would.
router.post('/google/exchange', async (req, res) => {
  try {
    const { code } = req.body || {};
    const userId = authCodes.redeemCode(code);
    if (!userId) {
      // One message for every failure mode — unknown, already spent, expired. Telling
      // them apart would say whether a captured code was ever valid.
      return res.status(401).json({ message: 'That sign-in link has expired. Try again.' });
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(401).json({ message: 'That sign-in link has expired. Try again.' });
    }

    res.json({ token: signToken(user.id), user: sanitizeUser(user) });
  } catch (error) {
    console.error('Google code exchange failed:', error);
    res.status(500).json({ message: 'Sign-in failed. Try again.' });
  }
});

router.post('/register', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email?.trim() || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }
    if (password.length < 8) {
      return res.status(400).json({ message: 'Password must be at least 8 characters' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const existing = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    if (existing) {
      return res.status(400).json({ message: 'An account with this email already exists' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
      },
    });

    const token = signToken(user.id);
    res.status(201).json({ token, user: sanitizeUser(user) });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ message: 'Registration failed. Try again.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email?.trim() || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });
    if (!user) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    // An account created through Google has no password at all, and saying "invalid
    // email or password" to someone whose password is correct-by-absence sent users
    // round in circles retyping a password that never existed. It is the single
    // most confusing state this endpoint had.
    //
    // THE TRADE-OFF, STATED PLAINLY: this reveals that an email is registered, which
    // the generic message deliberately hid. That is account enumeration, and it is
    // accepted here on the same grounds Google and Slack accept it — a user who
    // cannot discover how to sign in has no security either. It leaks only for
    // accounts with no password, so it cannot be used to confirm a password guess,
    // and `code` is given so clients can offer the Google button rather than parse
    // prose.
    if (!user.passwordHash) {
      return res.status(401).json({
        message: user.googleId
          ? 'This account was created with Google. Use "Continue with Google" to sign in.'
          : 'This account has no password set. Sign in with Google, or reset your password.',
        code: 'oauth_only',
      });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const token = signToken(user.id);
    res.json({ token, user: sanitizeUser(user) });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Login failed. Try again.' });
  }
});

router.get('/me', verifyJWT, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
    });
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(sanitizeUser(user));
  } catch (error) {
    console.error('Fetch me error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/me/allowance', verifyJWT, async (req, res) => {
  try {
    const { allowance } = req.body;
    if (allowance == null || isNaN(Number(allowance)) || Number(allowance) < 0) {
      return res.status(400).json({ error: 'Valid allowance amount is required' });
    }
    const user = await prisma.user.update({
      where: { id: req.userId },
      data: { monthlyAllowance: Number(allowance) },
    });
    res.json(sanitizeUser(user));
  } catch (error) {
    console.error('Update allowance error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
