// Auth entry. Four views behind one route: landing, signup, login, forgot.
//
// Styled per docs/Design.md §2: full-bleed --acc-yellow, one off-white bordered block,
// rotated -1.5deg. This is the only screen that uses the rotation, because it is the only
// one with no data to misalign — the class drops the rotation under 480px and under
// prefers-reduced-motion.

import { useState, useEffect } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../api/axios';
import { validateRegistration } from '../utils/validation';
import { toast } from '../utils/toastBus';

/** The yellow canvas every view sits on. */
function AuthShell({ children, rotate = false }) {
  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center px-4 py-10"
      style={{ background: 'var(--color-acc-yellow)' }}
    >
      <div className="w-full max-w-md">
        <h1 className="mb-5 text-center font-display text-4xl uppercase tracking-tight sm:text-5xl">
          AllowanceAI
        </h1>
        <div className={rotate ? 'nb-rotate' : undefined}>{children}</div>
      </div>
    </div>
  );
}

function BackButton({ onClick }) {
  return (
    <button type="button" onClick={onClick} className="nb-btn nb-block-flat mb-4 px-3 py-1 text-sm">
      ← Back
    </button>
  );
}

function ErrorNote({ children }) {
  if (!children) return null;
  return (
    <div
      className="nb-block nb-block-flat mb-4 p-3"
      style={{ background: 'var(--color-acc-coral)' }}
    >
      <p className="text-sm">{children}</p>
    </div>
  );
}

export default function LoginPage() {
  const { user, loginWithGoogle, googleLoginLoading, cancelGoogleLoginLoading, refreshAuth } = useAuth();
  const [view, setView] = useState('landing');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authError = params.get('error');
    if (authError === 'auth_failed') {
      setError('Google sign-in failed. Please try again.');
      window.history.replaceState({}, '', '/login');
    }
  }, []);

  const handleGoogleLogin = async () => {
    setError('');
    const result = await loginWithGoogle();
    if (result?.ok === false) {
      cancelGoogleLoginLoading();
      if (result.reason === 'api_cold_start') {
        setError('Server is waking up — this can take up to a minute on free hosting. Please try again.');
        toast({
          message: 'Server is still starting. Wait a moment and tap Google again.',
          type: 'error',
        });
      } else {
        setError('Could not connect to the server. Please try again.');
        toast({ message: 'Could not connect to the server.', type: 'error' });
      }
    }
  };

  const [signupData, setSignupData] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
  });

  const [loginData, setLoginData] = useState({
    email: '',
    password: '',
  });

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  const finishAuth = async (token, userData) => {
    localStorage.setItem('authToken', token);
    localStorage.removeItem('token');
    if (userData) {
      localStorage.setItem('userData', JSON.stringify(userData));
    }
    if (refreshAuth) await refreshAuth();
    navigate('/dashboard', { replace: true });
  };

  const handleSignup = async (e) => {
    e.preventDefault();
    setError('');

    const { isValid, errors } = validateRegistration(signupData);
    if (!isValid) {
      const first = Object.values(errors)[0];
      setError(first);
      toast({ message: first, type: 'warning' });
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/auth/register', {
        name: signupData.name,
        email: signupData.email,
        password: signupData.password,
      });
      await finishAuth(res.data.token, res.data.user);
    } catch (err) {
      setError(err.response?.data?.message || 'Registration failed. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post('/auth/login', {
        email: loginData.email,
        password: loginData.password,
      });
      await finishAuth(res.data.token, res.data.user);
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid email or password');
    } finally {
      setLoading(false);
    }
  };

  if (view === 'landing') {
    return (
      <AuthShell rotate>
        <div className="nb-block p-6">
          <p className="nb-label">Your AI money mentor</p>

          <ul className="mt-4 space-y-3">
            {[
              { title: 'Track expenses automatically', sub: 'Synced from your bank SMS' },
              { title: 'Ask about your own money', sub: 'Answers cite the transactions they used' },
              { title: 'Know what is safe to spend', sub: 'And the maths behind the number' },
            ].map((item) => (
              <li key={item.title} className="nb-block nb-block-flat p-3">
                <p className="font-display text-sm uppercase">{item.title}</p>
                <p className="mt-0.5 text-xs text-ink-soft">{item.sub}</p>
              </li>
            ))}
          </ul>

          <hr className="nb-rule my-5" />

          <ErrorNote>{error}</ErrorNote>

          <div className="space-y-3">
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={googleLoginLoading}
              className="nb-btn nb-btn-primary w-full py-3"
            >
              {googleLoginLoading ? 'Waking up server…' : 'Continue with Google'}
            </button>

            <button
              type="button"
              onClick={() => {
                setView('signup');
                setError('');
              }}
              className="nb-btn w-full py-3"
            >
              Create account
            </button>

            <button
              type="button"
              onClick={() => {
                setView('login');
                setError('');
              }}
              className="nb-btn nb-block-flat w-full py-2 text-sm"
            >
              Sign in with email
            </button>
          </div>
        </div>
      </AuthShell>
    );
  }

  if (view === 'signup') {
    return (
      <AuthShell>
        <BackButton
          onClick={() => {
            setView('landing');
            setError('');
          }}
        />
        <form onSubmit={handleSignup} className="nb-block p-6">
          <h2 className="text-2xl uppercase tracking-tight">Create your account</h2>
          <hr className="nb-rule mt-2 mb-4" />

          <ErrorNote>{error}</ErrorNote>

          <div className="space-y-4">
            <div>
              <label className="nb-label" htmlFor="signup-name">
                Full name
              </label>
              <input
                id="signup-name"
                type="text"
                placeholder="Aditya Singh"
                value={signupData.name}
                onChange={(e) => setSignupData({ ...signupData, name: e.target.value })}
                required
                className="nb-input"
              />
            </div>

            <div>
              <label className="nb-label" htmlFor="signup-email">
                Email
              </label>
              <input
                id="signup-email"
                type="email"
                placeholder="you@example.com"
                value={signupData.email}
                onChange={(e) => setSignupData({ ...signupData, email: e.target.value })}
                required
                className="nb-input"
              />
            </div>

            <div>
              <label className="nb-label" htmlFor="signup-password">
                Password
              </label>
              <input
                id="signup-password"
                type="password"
                placeholder="Min 8 characters"
                value={signupData.password}
                onChange={(e) => setSignupData({ ...signupData, password: e.target.value })}
                required
                className="nb-input"
              />
              {/* Discrete segments, and a word for the verdict — strength is never
                  carried by colour alone (Design.md §6). */}
              {signupData.password ? (
                <div className="mt-2">
                  <div className="nb-meter" style={{ height: '0.75rem' }}>
                    <div
                      className={
                        signupData.password.length < 8 ? 'nb-meter-over' : 'nb-meter-fill'
                      }
                      style={{
                        width:
                          signupData.password.length < 8
                            ? '33%'
                            : signupData.password.length < 12
                              ? '66%'
                              : '100%',
                      }}
                    />
                  </div>
                  <p className="mt-1 text-xs font-bold uppercase tracking-widest">
                    {signupData.password.length < 8
                      ? 'Too short'
                      : signupData.password.length < 12
                        ? 'OK'
                        : 'Strong'}
                  </p>
                </div>
              ) : null}
            </div>

            <div>
              <label className="nb-label" htmlFor="signup-confirm">
                Confirm password
              </label>
              <input
                id="signup-confirm"
                type="password"
                placeholder="Repeat password"
                value={signupData.confirmPassword}
                onChange={(e) => setSignupData({ ...signupData, confirmPassword: e.target.value })}
                required
                className="nb-input"
              />
            </div>

            <button type="submit" disabled={loading} className="nb-btn nb-btn-primary w-full py-3">
              {loading ? 'Creating account…' : 'Get started'}
            </button>
          </div>

          <hr className="nb-rule my-5" />

          <p className="text-center text-sm">
            Already have an account?{' '}
            <button
              type="button"
              onClick={() => {
                setView('login');
                setError('');
              }}
              className="font-bold underline underline-offset-4"
            >
              Sign in
            </button>
          </p>
        </form>
      </AuthShell>
    );
  }

  if (view === 'login') {
    return (
      <AuthShell>
        <BackButton
          onClick={() => {
            setView('landing');
            setError('');
          }}
        />
        <form onSubmit={handleLogin} className="nb-block p-6">
          <h2 className="text-2xl uppercase tracking-tight">Welcome back</h2>
          <hr className="nb-rule mt-2 mb-4" />

          <ErrorNote>{error}</ErrorNote>

          <div className="space-y-4">
            <div>
              <label className="nb-label" htmlFor="login-email">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                placeholder="you@example.com"
                value={loginData.email}
                onChange={(e) => setLoginData({ ...loginData, email: e.target.value })}
                required
                className="nb-input"
              />
            </div>

            <div>
              <label className="nb-label" htmlFor="login-password">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                placeholder="Your password"
                value={loginData.password}
                onChange={(e) => setLoginData({ ...loginData, password: e.target.value })}
                required
                className="nb-input"
              />
              <button
                type="button"
                onClick={() => {
                  setView('forgot');
                  setError('');
                }}
                className="mt-2 text-xs font-bold uppercase tracking-widest underline underline-offset-4"
              >
                Forgot password?
              </button>
            </div>

            <button type="submit" disabled={loading} className="nb-btn nb-btn-primary w-full py-3">
              {loading ? 'Signing in…' : 'Sign in'}
            </button>
          </div>

          <hr className="nb-rule my-5" />

          <p className="text-center text-sm">
            Don&apos;t have an account?{' '}
            <button
              type="button"
              onClick={() => {
                setView('signup');
                setError('');
              }}
              className="font-bold underline underline-offset-4"
            >
              Sign up
            </button>
          </p>
        </form>
      </AuthShell>
    );
  }

  if (view === 'forgot') {
    // Password reset is genuinely not available, not temporarily failing.
    //
    // The v1 flow posted to POST /api/auth/forgot-password, which does not exist on the
    // Prisma auth router — so it returned 404 and this screen showed "Failed to send
    // reset email. Please try again later." That is a lie: retrying never works, and it
    // sends the user to their inbox to wait for mail nobody sent.
    //
    // Rebuilding it properly needs reset-token columns on `users` (a migration, applied
    // to production by hand) plus SMTP credentials. Both are real work, neither belongs
    // the night before a demo. Until then this screen says what is true and points at
    // the sign-in path that does work. Tracked in Tracker.md.
    return (
      <AuthShell>
        <BackButton
          onClick={() => {
            setView('login');
            setError('');
          }}
        />
        <div className="nb-block p-6">
          <h2 className="text-2xl uppercase tracking-tight">Reset password</h2>
          <hr className="nb-rule mt-2 mb-4" />

          <p className="nb-tag nb-tag-coral">NOT AVAILABLE YET</p>

          <p className="mt-4 text-sm">
            AllowanceAI is being rebuilt on a new backend and password reset is one of the
            pieces still to be reconnected. We would rather tell you that than show you a
            &ldquo;check your inbox&rdquo; message for an email that never arrives.
          </p>

          <p className="mt-3 text-sm">
            <span className="font-bold">Sign in with Google instead.</span> If your account
            was created with the same email address, Google sign-in links to it and logs you
            straight in — no password needed.
          </p>

          <button
            type="button"
            onClick={() => {
              setView('login');
              setError('');
            }}
            className="nb-btn nb-btn-primary mt-5 w-full py-3"
          >
            Back to sign in
          </button>
        </div>
      </AuthShell>
    );
  }

  return null;
}
