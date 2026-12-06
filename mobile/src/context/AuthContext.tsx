// Real authentication for the mobile app.
//
// Before this, login.tsx called router.replace('/(tabs)') and nothing else — the
// comment in it said "for now, we'll just navigate to the dashboard as a demo". So no
// token was ever stored, every request went out unauthenticated, and the API answered
// 401 to all of them. The screens looked populated only because they fell back to
// empty state. SMS ingestion could never have worked: POST /api/ingest/sms is behind
// verifyJWT like everything else.
//
// The token is stored under 'authToken', which is the key src/api/http.ts already
// reads in its request interceptor, so every existing client picks it up unchanged.

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import * as v2 from '@/src/api/v2Client';
import type { V2User } from '@/src/api/v2Client';

type AuthContextValue = {
  user: V2User | null;
  token: string | null;
  /** True until the stored token has been checked, so screens do not flash the login page. */
  bootstrapping: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  /**
   * Google sign-in. Resolves true on success and false when the user backed out of the
   * browser, which is not an error and must not be shown as one.
   */
  signInWithGoogle: () => Promise<boolean>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/** Turn an axios failure into something worth showing a user. */
function readableError(e: unknown, fallback: string): string {
  if (e && typeof e === 'object') {
    const anyE = e as { response?: { data?: { error?: string; message?: string } }; message?: string };
    const fromServer = anyE.response?.data?.error || anyE.response?.data?.message;
    if (fromServer) return fromServer;
    // No response at all means the request never arrived — nearly always the wrong
    // EXPO_PUBLIC_API_URL, or a phone that cannot see the dev machine. Saying
    // "Request failed" there sends people looking at the wrong thing.
    if (anyE.message === 'Network Error') {
      return 'Could not reach the server. Check EXPO_PUBLIC_API_URL and that the phone is on the same network.';
    }
    if (anyE.message) return anyE.message;
  }
  return fallback;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<V2User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);

  const persist = useCallback(async (res: { token: string; user: V2User }) => {
    await AsyncStorage.multiSet([
      ['authToken', res.token],
      ['userData', JSON.stringify(res.user)],
    ]);
    setToken(res.token);
    setUser(res.user);
  }, []);

  const signOut = useCallback(async () => {
    await AsyncStorage.multiRemove(['authToken', 'userData']);
    setToken(null);
    setUser(null);
  }, []);

  // On launch, trust the stored token only as far as the server confirms it. A token
  // that expired while the app was closed would otherwise land the user on a
  // dashboard where every request 401s, which reads as a broken app rather than a
  // finished session.
  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem('authToken');
        if (!stored) return;
        setToken(stored);
        const fresh = await v2.me();
        setUser(fresh);
        await AsyncStorage.setItem('userData', JSON.stringify(fresh));
      } catch {
        await AsyncStorage.multiRemove(['authToken', 'userData']);
        setToken(null);
        setUser(null);
      } finally {
        setBootstrapping(false);
      }
    })();
  }, []);

  const signIn = useCallback(
    async (email: string, password: string) => {
      try {
        await persist(await v2.login(email.trim().toLowerCase(), password));
      } catch (e) {
        throw new Error(readableError(e, 'Could not sign in.'));
      }
    },
    [persist]
  );

  const signUp = useCallback(
    async (email: string, password: string) => {
      try {
        await persist(await v2.register(email.trim().toLowerCase(), password));
      } catch (e) {
        throw new Error(readableError(e, 'Could not create that account.'));
      }
    },
    [persist]
  );

  /**
   * Google sign-in, in two hops.
   *
   * Hop one opens the system browser at the server's /api/auth/google. Google sends the
   * user back to the server, which redirects to `allowanceai://auth-callback?code=...`;
   * `openAuthSessionAsync` is watching for that scheme and hands us the URL.
   *
   * Hop two trades the code for a token over HTTPS. The token is deliberately NOT in
   * the redirect: on Android a custom scheme is not an exclusive claim, so another
   * installed app can receive that URL. A single-use code that expires in two minutes
   * is worth little to whoever intercepts it; a 30-day JWT would be worth a lot.
   *
   * The system browser is used rather than an in-app WebView on purpose — it shares
   * Chrome's existing Google session, so most users never type a password, and a
   * WebView asking for Google credentials is both phishable and refused by Google.
   */
  const signInWithGoogle = useCallback(async () => {
    const redirectUrl = 'allowanceai://auth-callback';
    const result = await WebBrowser.openAuthSessionAsync(v2.googleAuthStartUrl(), redirectUrl);

    // 'cancel' is the user dismissing the browser, 'dismiss' is iOS doing it for them.
    // Neither is a failure worth an error message.
    if (result.type !== 'success' || !result.url) return false;

    const { queryParams } = Linking.parse(result.url);
    const error = typeof queryParams?.error === 'string' ? queryParams.error : null;
    if (error) {
      throw new Error(
        error === 'invalid_state'
          ? 'That sign-in attempt expired. Please try again.'
          : 'Google sign-in did not complete. Please try again.'
      );
    }

    const code = typeof queryParams?.code === 'string' ? queryParams.code : null;
    if (!code) {
      throw new Error('Google sign-in did not return a code. Please try again.');
    }

    try {
      await persist(await v2.exchangeGoogleCode(code));
      return true;
    } catch (e) {
      throw new Error(readableError(e, 'Could not finish Google sign-in.'));
    }
  }, [persist]);

  const refreshUser = useCallback(async () => {
    try {
      const fresh = await v2.me();
      setUser(fresh);
    } catch {
      // A failed refresh is not a reason to sign the user out — the next real request
      // will 401 and http.ts clears the token then.
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      bootstrapping,
      signIn,
      signUp,
      signInWithGoogle,
      signOut,
      refreshUser,
    }),
    [user, token, bootstrapping, signIn, signUp, signInWithGoogle, signOut, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
