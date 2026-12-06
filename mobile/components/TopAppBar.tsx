// The app bar: a wordmark and the signed-in user's initial. Nothing else.
//
// WHAT WAS REMOVED
//
//  * A notification bell with a permanent red unread dot and no onPress. It could not
//    be tapped and the dot was a literal, so it claimed unread notifications that did
//    not exist and offered no way to read them.
//  * A level badge ("L1"), hardcoded. There is no level system.
//  * `userName = 'Aditya'` as a default parameter — every user who was not Aditya saw
//    Aditya's initial, because no caller ever passed the prop.
//
// The initial now comes from the real session, so it is right or the bar shows nothing.

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Fonts } from '../constants/theme';
import { useAuth } from '@/src/context/AuthContext';

/** The bar's content height, above the status-bar inset. */
export const TOP_BAR_CONTENT_HEIGHT = 60;

/**
 * How far a screen must push its content down to clear the bar.
 *
 * The bar is absolutely positioned so content scrolls underneath it, which means every
 * screen has to know its height. They each hardcoded 80 — less than the real height on
 * any phone with a notch, because the bar is its content PLUS the status-bar inset. The
 * result was the title row sliding under the wordmark, which is what the app actually
 * looked like. A hook cannot drift from the component the way a literal did.
 */
export function useTopBarHeight() {
  const insets = useSafeAreaInsets();
  return insets.top + TOP_BAR_CONTENT_HEIGHT;
}

export default function TopAppBar() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const initial = user?.email ? user.email.trim().charAt(0).toUpperCase() : null;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.content}>
        {initial ? (
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initial}</Text>
          </View>
        ) : null}
        <Text style={styles.appName}>AllowanceAI</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    backgroundColor: Colors.background,
    borderBottomWidth: 2,
    borderBottomColor: Colors.outline,
  },
  content: {
    height: TOP_BAR_CONTENT_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
  },
  avatar: {
    width: 32,
    height: 32,
    borderWidth: 2,
    borderColor: Colors.outline,
    backgroundColor: Colors.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: Colors.onPrimaryContainer,
    fontFamily: Fonts.plusExtraBold,
    fontSize: 15,
  },
  appName: {
    fontSize: 19,
    fontFamily: Fonts.display,
    color: Colors.onSurface,
  },
});
