// Sign in / create account, against the v2 PostgreSQL API.
//
// What this replaces: a mockup. `handleGoogleLogin` ran router.replace('/(tabs)') and
// nothing else — its own comment said "for now, we'll just navigate to the dashboard
// as a demo" — and the "Create Account" and "Sign in with Email" buttons had no
// onPress at all. No token was ever stored, so every API call the app made went out
// unauthenticated and came back 401, SMS ingestion included.
//
// The Google button is gone rather than left in place. Google sign-in on the server
// redirects to the WEB client's URL with the token in the query string; making that
// work on a phone needs a deep link back into the app and a server that will redirect
// to it, which does not exist yet. A button that silently fakes a login is worse than
// no button, because it fails at the point where someone trusts it.

import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { Colors, Fonts } from '@/constants/theme';
import { useRouter } from 'expo-router';
import { useAuth } from '@/src/context/AuthContext';

export default function LoginScreen() {
  const router = useRouter();
  const { signIn, signUp } = useAuth();

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    // The server enforces this too; checking here saves a round trip and gives a
    // clearer message than a 400.
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      if (mode === 'signup') {
        await signUp(trimmed, password);
      } else {
        await signIn(trimmed, password);
      }
      router.replace('/(tabs)');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.logoContainer}>
            <View style={styles.logoBackground}>
              <MaterialIcons name="account-balance-wallet" size={56} color={Colors.primary} />
            </View>
            <Text style={styles.appName}>AllowanceAI</Text>
            <Text style={styles.tagline}>
              {mode === 'signup' ? 'Create your account' : 'Welcome back'}
            </Text>
          </View>

          <View style={styles.form}>
            <Text style={styles.label}>EMAIL</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor={Colors.outline}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
              editable={!busy}
            />

            <Text style={[styles.label, { marginTop: 18 }]}>PASSWORD</Text>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              placeholder="At least 8 characters"
              placeholderTextColor={Colors.outline}
              secureTextEntry
              autoCapitalize="none"
              textContentType={mode === 'signup' ? 'newPassword' : 'password'}
              editable={!busy}
              onSubmitEditing={submit}
              returnKeyType="go"
            />

            {error ? (
              <View style={styles.errorBox}>
                <MaterialIcons name="error-outline" size={18} color="#FF5C5C" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={[styles.primaryButton, busy && { opacity: 0.6 }]}
              onPress={submit}
              disabled={busy}
            >
              {busy ? (
                <ActivityIndicator color="white" />
              ) : (
                <Text style={styles.primaryText}>
                  {mode === 'signup' ? 'Create account' : 'Sign in'}
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryAction}
              onPress={() => {
                setMode(mode === 'signup' ? 'signin' : 'signup');
                setError(null);
              }}
              disabled={busy}
            >
              <Text style={styles.secondaryText}>
                {mode === 'signup'
                  ? 'Already have an account? Sign in'
                  : 'New here? Create an account'}
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.footerText}>SECURELY MANAGED BY ALLOWANCEAI CLOUD</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: {
    flexGrow: 1,
    padding: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  logoContainer: { alignItems: 'center', marginBottom: 36 },
  logoBackground: {
    width: 108,
    height: 108,
    borderRadius: 36,
    backgroundColor: 'rgba(255,255,255,0.02)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.05)',
    marginBottom: 20,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 20 },
    shadowOpacity: 0.2,
    shadowRadius: 40,
    elevation: 10,
  },
  appName: {
    fontSize: 36,
    fontFamily: Fonts.plusExtraBold,
    color: Colors.onSurface,
    letterSpacing: -1,
  },
  tagline: {
    fontSize: 15,
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    marginTop: 4,
    opacity: 0.7,
  },
  form: { width: '100%' },
  label: {
    fontSize: 10,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurfaceVariant,
    letterSpacing: 1.5,
    marginBottom: 8,
  },
  input: {
    height: 58,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 18,
    fontSize: 16,
    fontFamily: Fonts.plus,
    color: Colors.onSurface,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
    padding: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(255,92,92,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,92,92,0.3)',
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontFamily: Fonts.plus,
    color: '#FF8A8A',
  },
  primaryButton: {
    marginTop: 24,
    height: 60,
    borderRadius: 20,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 10,
  },
  primaryText: { fontSize: 16, fontFamily: Fonts.plusBold, color: 'white' },
  secondaryAction: { alignItems: 'center', paddingVertical: 18 },
  secondaryText: {
    fontSize: 14,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurfaceVariant,
  },
  footerText: {
    marginTop: 24,
    fontSize: 10,
    fontFamily: Fonts.plusBold,
    color: Colors.outline,
    letterSpacing: 2,
    opacity: 0.4,
  },
});
