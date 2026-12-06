// The tab bar.
//
// THREE TABS RENDERED AS "?" AND NOBODY NOTICED
//
// MaterialIcons names are kebab-case. This file asked for `auto_awesome`,
// `track_changes` and `account_circle`, which are not names in the set, so the icon
// font fell back to its missing-glyph box — a literal question mark — for Ask AI,
// Goals and Profile. `dashboard` and `payments` happen to be valid, which is exactly
// why Home and Spend looked fine and the other three did not.
//
// `MaterialIcons.glyphMap` is the list TypeScript checks against, so typing the names
// as `keyof typeof MaterialIcons.glyphMap` rather than `string` makes a wrong name a
// compile error instead of a question mark on a user's screen. The old `Record<string,
// string>` is what let these through.
//
// THE "EXPLORE" TAB
//
// app/(tabs)/explore.tsx was Expo template scaffolding. It was never declared as a
// Tabs.Screen, but expo-router routes every file in the folder regardless, so it
// appeared anyway and fell through to the `|| 'circle'` default — the grey dot. The
// file is deleted; declaring screens is not enough to hide one.

import { useEffect, useRef } from 'react';
import { Tabs } from 'expo-router';
import { View, Text, TouchableOpacity, StyleSheet, Animated, Keyboard } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Colors, Fonts, Type } from '../../constants/theme';

type IconName = keyof typeof MaterialIcons.glyphMap;

/** Every tab's icon, checked by the compiler against the real glyph set. */
const ICONS: Record<string, IconName> = {
  index: 'dashboard',
  expenses: 'payments',
  goals: 'track-changes',
  profile: 'account-circle',
};

function TabIcon({ name, focused, color }: { name: IconName; focused: boolean; color: string }) {
  const scale = useRef(new Animated.Value(focused ? 1.1 : 1)).current;

  useEffect(() => {
    Animated.spring(scale, {
      toValue: focused ? 1.1 : 1,
      useNativeDriver: true,
      friction: 5,
    }).start();
  }, [focused, scale]);

  return (
    <Animated.View style={{ alignItems: 'center', transform: [{ scale }] }}>
      <MaterialIcons name={name} size={24} color={color} />
      {focused && <View style={styles.activeDot} />}
    </Animated.View>
  );
}

type TabBarProps = {
  state: { routes: { key: string; name: string }[]; index: number };
  descriptors: Record<string, { options: { tabBarLabel?: string; title?: string } }>;
  navigation: {
    emit: (e: { type: string; target: string; canPreventDefault: boolean }) => { defaultPrevented: boolean };
    navigate: (name: string) => void;
  };
};

function CustomTabBar({ state, descriptors, navigation }: TabBarProps) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.tabBarContainer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      {/* A solid bordered bar, not a blur. Translucency is a dark-theme device and has
          no equivalent in the paper-and-ink design the rest of the app now uses. */}
      <View style={styles.barSurface} />
      <View style={styles.tabItemsContainer}>
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const label = options.tabBarLabel ?? options.title ?? route.name;
          const isFocused = state.index === index;

          const onPress = () => {
            Keyboard.dismiss();
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name);
            }
          };

          if (route.name === 'ai') {
            return (
              <View key={route.key} style={styles.fabContainer}>
                <TouchableOpacity
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                    navigation.navigate('ai');
                  }}
                  activeOpacity={0.8}
                  style={[styles.fabButton, isFocused && styles.fabButtonActive]}
                  accessibilityRole="button"
                  accessibilityLabel="Ask AI"
                >
                  <MaterialIcons name="auto-awesome" size={26} color={Colors.onPrimaryContainer} />
                </TouchableOpacity>
                <Text style={[styles.fabLabel, isFocused && { color: Colors.onSurface }]}>
                  Ask AI
                </Text>
              </View>
            );
          }

          const icon = ICONS[route.name];
          // A route with no icon mapped is a route that should not be in the bar.
          // Rendering a placeholder is how `explore` stayed visible for so long.
          if (!icon) return null;

          return (
            <TouchableOpacity
              key={route.key}
              onPress={onPress}
              style={styles.tabItem}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={String(label)}
            >
              <TabIcon
                name={icon}
                focused={isFocused}
                color={isFocused ? Colors.onSurface : Colors.onSurfaceVariant}
              />
              <Text
                style={[
                  styles.tabLabel,
                  { color: isFocused ? Colors.onSurface : Colors.onSurfaceVariant },
                ]}
              >
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

export default function TabLayout() {
  return (
    <Tabs
      tabBar={(props) => <CustomTabBar {...(props as unknown as TabBarProps)} />}
      screenOptions={{ headerShown: false, tabBarHideOnKeyboard: true }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="expenses" options={{ title: 'Spend' }} />
      <Tabs.Screen name="ai" options={{ title: 'Ask AI' }} />
      <Tabs.Screen name="goals" options={{ title: 'Goals' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBarContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingTop: 10,
  },
  barSurface: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: Colors.surfaceContainer,
    borderTopWidth: 2,
    borderTopColor: Colors.outline,
  },
  tabItemsContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
  },
  tabItem: { alignItems: 'center', flex: 1, paddingVertical: 4 },
  tabLabel: {
    ...Type.labelCaps,
    fontFamily: Fonts.plusBold,
    marginTop: 4,
  },
  activeDot: {
    width: 5,
    height: 5,
    borderRadius: 0,
    backgroundColor: Colors.onSurface,
    marginTop: 3,
  },
  fabContainer: { alignItems: 'center', flex: 1 },
  fabButton: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primaryContainer,
    borderWidth: 2,
    borderColor: Colors.outline,
    marginTop: -26,
  },
  fabButtonActive: { backgroundColor: Colors.secondaryContainer },
  fabLabel: {
    ...Type.labelCaps,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurfaceVariant,
    marginTop: 4,
  },
});
