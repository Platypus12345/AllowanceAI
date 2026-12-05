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
import * as v2 from '@/src/api/v2Client';
import type { V2User } from '@/src/api/v2Client';

type AuthContextValue = {
  user: V2User | null;
  token: string | null;
  /** True until the stored token has been checked, so screens do not flash the login page. */
  bootstrapping: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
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
    () => ({ user, token, bootstrapping, signIn, signUp, signOut, refreshUser }),
    [user, token, bootstrapping, signIn, signUp, signOut, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
