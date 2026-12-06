// Landing pad for `allowanceai://auth-callback`.
//
// The normal Google flow never renders this. `WebBrowser.openAuthSessionAsync` is
// watching for this scheme and resolves its own promise with the URL, so AuthContext
// handles the code and the browser closes without the deep link ever being routed.
//
// This exists for the case where that session is no longer listening — the app was
// killed while the browser was open, or Android delivered the link to a cold start. The
// link then arrives as ordinary navigation, and without a route for it expo-router
// shows its "Unmatched Route" developer screen, which looks like a crash to anyone who
// just tried to sign in.
//
// It deliberately does NOT try to redeem the code. The code is single-use and the
// in-flight session may already have spent it, so a second attempt would usually fail
// and replace a recoverable state with an error. Sending the user back to the login
// screen to tap once more is the honest outcome.

import { useEffect } from 'react';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Colors, Fonts } from '@/constants/theme';

export default function AuthCallbackScreen() {
  const router = useRouter();

  useEffect(() => {
    // Replace, not push: this screen must not be reachable with the back gesture.
    const t = setTimeout(() => router.replace('/login'), 1200);
    return () => clearTimeout(t);
  }, [router]);

  return (
    <View style={styles.container}>
      <ActivityIndicator color={Colors.primary} />
      <Text style={styles.text}>Finishing sign-in…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    backgroundColor: Colors.background,
  },
  text: { fontFamily: Fonts.plus, color: Colors.onSurfaceVariant, fontSize: 14 },
});
