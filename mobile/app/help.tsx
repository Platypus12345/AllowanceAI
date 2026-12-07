// Help — the same eight topics the web Help page carries, with the same words.
//
// WHAT THIS REPLACES
//
// A skeleton. It listed topic TITLES with nothing behind them: tapping one did
// nothing, because there was no content to show. Around them sat an "EMAIL US" button
// with no onPress, an "AI Financial Counselor" card badged NEW for a feature that does
// not exist, and a footer reading "v2.4.0 (Stable Release)" — a version number nobody
// had ever set.
//
// The content now comes from src/data/helpTopics.ts, ported from the web page, so the
// two clients cannot drift into explaining the same feature differently.
//
// Every topic carries a `limit`. That is the part worth keeping: each of these
// features has something it genuinely cannot do, and a help page that only lists
// capabilities is the one people stop trusting the first time something surprises them.

import { useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { Colors, Fonts, Type, Space, Wash } from '@/constants/theme';
import Block from '@/components/ui/Block';
import { HELP_TOPICS, type HelpTopic } from '@/src/data/helpTopics';

/** Rotating accent, so adjacent cards are distinguishable at a glance. */
const ACCENTS = [
  Colors.primaryContainer,
  Colors.secondaryContainer,
  Colors.tertiaryContainer,
];

function matches(topic: HelpTopic, q: string): boolean {
  if (!q) return true;
  const needle = q.toLowerCase();
  return (
    topic.text.toLowerCase().includes(needle) ||
    topic.keywords.toLowerCase().includes(needle) ||
    topic.what.toLowerCase().includes(needle) ||
    topic.how.some(([h, b]) => h.toLowerCase().includes(needle) || b.toLowerCase().includes(needle))
  );
}

export default function HelpScreen() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const visible = useMemo(() => HELP_TOPICS.filter((t) => matches(t, query)), [query]);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={styles.backButton}
        >
          <MaterialIcons name="chevron-left" color={Colors.onSurface} size={28} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Help</Text>
      </View>

      <ScrollView
        contentContainerStyle={{
          padding: Space.container,
          paddingBottom: Space.stackLoose * 2,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.intro}>
          How each part of AllowanceAI actually works, and what it cannot do.
        </Text>

        <View style={styles.searchRow}>
          <MaterialIcons name="search" size={20} color={Colors.onSurfaceVariant} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search help"
            placeholderTextColor={Colors.onSurfaceVariant}
            style={styles.searchInput}
            autoCorrect={false}
          />
          {query ? (
            <TouchableOpacity
              onPress={() => setQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <MaterialIcons name="close" size={20} color={Colors.onSurfaceVariant} />
            </TouchableOpacity>
          ) : null}
        </View>

        {visible.length === 0 ? (
          <Block style={{ marginTop: Space.cardGap }}>
            <Text style={styles.emptyText}>
              Nothing matches “{query}”. Try the Ask AI tab — it can answer questions
              about your own spending that this page cannot.
            </Text>
          </Block>
        ) : (
          visible.map((topic, idx) => {
            const open = openId === topic.id;
            return (
              <Block key={topic.id} style={{ marginTop: Space.cardGap }} padding={0}>
                <TouchableOpacity
                  onPress={() => setOpenId(open ? null : topic.id)}
                  activeOpacity={0.8}
                  style={styles.topicHeader}
                  accessibilityRole="button"
                  accessibilityLabel={topic.text}
                  accessibilityState={{ expanded: open }}
                >
                  <View
                    style={[
                      styles.topicIcon,
                      { backgroundColor: ACCENTS[idx % ACCENTS.length] },
                    ]}
                  >
                    <MaterialIcons name={topic.icon} size={20} color={Colors.onSurface} />
                  </View>
                  <Text style={styles.topicText}>{topic.text}</Text>
                  <MaterialIcons
                    name={open ? 'expand-less' : 'expand-more'}
                    size={22}
                    color={Colors.onSurface}
                  />
                </TouchableOpacity>

                {open ? (
                  <View style={styles.topicBody}>
                    <Text style={styles.what}>{topic.what}</Text>

                    {topic.how.map(([heading, detail]) => (
                      <View key={heading} style={styles.step}>
                        <Text style={styles.stepHeading}>{heading}</Text>
                        <Text style={styles.stepBody}>{detail}</Text>
                      </View>
                    ))}

                    <View style={styles.limitBox}>
                      <Text style={styles.limitLabel}>WHAT IT DOES NOT DO</Text>
                      <Text style={styles.limitText}>{topic.limit}</Text>
                    </View>

                    <Text style={styles.where}>{topic.where}</Text>
                  </View>
                ) : null}
              </Block>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 2,
    borderBottomColor: Colors.outline,
  },
  backButton: { padding: 4 },
  headerTitle: {
    fontFamily: Fonts.display,
    color: Colors.onSurface,
    ...Type.headlineMd,
  },
  intro: {
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    ...Type.body,
    marginBottom: Space.cardGap,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 2,
    borderColor: Colors.outline,
    backgroundColor: Colors.surfaceContainer,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  searchInput: {
    flex: 1,
    fontFamily: Fonts.plus,
    color: Colors.onSurface,
    fontSize: 15,
    padding: 0,
  },
  emptyText: {
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    ...Type.body,
  },
  topicHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  topicIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: Colors.outline,
  },
  topicText: {
    flex: 1,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurface,
    fontSize: 15,
    lineHeight: 20,
  },
  topicBody: {
    paddingHorizontal: 14,
    paddingBottom: 16,
    borderTopWidth: 2,
    borderTopColor: Colors.outline,
    paddingTop: 14,
  },
  what: {
    fontFamily: Fonts.plusBold,
    color: Colors.onSurface,
    ...Type.body,
    marginBottom: 14,
  },
  step: { marginBottom: 12 },
  stepHeading: {
    fontFamily: Fonts.plusBold,
    color: Colors.onSurface,
    fontSize: 13,
    marginBottom: 3,
  },
  stepBody: {
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    fontSize: 13,
    lineHeight: 19,
  },
  limitBox: {
    marginTop: 6,
    padding: 12,
    backgroundColor: Wash.subtle,
    borderLeftWidth: 6,
    borderLeftColor: Colors.errorContainer,
    borderWidth: 2,
    borderColor: Colors.outline,
  },
  limitLabel: {
    fontFamily: Fonts.plusBold,
    color: Colors.onSurfaceVariant,
    ...Type.labelCaps,
    marginBottom: 4,
  },
  limitText: {
    fontFamily: Fonts.plus,
    color: Colors.onSurface,
    fontSize: 13,
    lineHeight: 19,
  },
  where: {
    fontFamily: Fonts.space,
    color: Colors.onSurfaceVariant,
    fontSize: 11,
    marginTop: 12,
  },
});
