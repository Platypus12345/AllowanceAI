// The spend list, backed by the v2 /api/transactions route.
//
// Three things here are deliberate and were wrong in the v1 version of this screen:
//
//  * The filter chips are built from the data, not from a hardcoded enum. v1 had six
//    fixed categories; v2 categories are rows a user can add to, so a fixed list would
//    silently hide every transaction in a category not on it.
//
//  * Credits are shown, not filtered out. The tab is called "Spend", but the SMS
//    pipeline ingests refunds and allowance top-ups too, and a list that dropped them
//    would disagree with the dashboard totals with no way to tell why. They render as
//    +₹ in a distinct colour instead.
//
//  * Rows flagged as duplicates are excluded, matching every server-side aggregate.
//    Without this the list would show a spend twice (SMS then Setu AA) while the
//    month total counted it once.

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  StyleSheet,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { formatINR } from '@/src/lib/formatINR';
import * as v2 from '@/src/api/v2Client';
import type { V2Transaction } from '@/src/api/v2Client';
import { Colors, Fonts } from '@/constants/theme';
import TopAppBar, { useTopBarHeight } from '@/components/TopAppBar';

const UNCATEGORISED = 'Uncategorised';

const CATEGORY_ICONS: Record<string, string> = {
  Food: 'restaurant',
  Transport: 'directions-bus',
  Shopping: 'shopping-bag',
  Entertainment: 'movie',
  Health: 'medical-services',
  Other: 'more-horiz',
};

const CATEGORY_COLORS: Record<string, string> = {
  Food: Colors.secondary,
  Transport: Colors.primary,
  Shopping: Colors.primaryContainer,
  Entertainment: Colors.tertiary,
  Health: Colors.secondaryContainer,
  Other: Colors.tertiaryContainer,
};

/** The category a row belongs to, with the server's null treated as one real bucket. */
function categoryOf(t: V2Transaction): string {
  return t.categoryName || UNCATEGORISED;
}

export default function ExpensesScreen() {
  const router = useRouter();
  const tabBarHeight = useBottomTabBarHeight();
  // Measured, not guessed: the bar is its content plus the status-bar inset.
  const topBar = useTopBarHeight();
  const [selected, setSelected] = useState<string>('All');
  const [items, setItems] = useState<V2Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const rows = await v2.fetchTransactions();
      // Same exclusion every server aggregate applies. A duplicate-flagged row is a
      // spend that arrived twice; showing it would make the list contradict the total.
      setItems(rows.filter((t) => !t.isDuplicateFlag));
    } catch (err) {
      console.error(err);
      setError('Could not load your spending.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = () => {
    setRefreshing(true);
    void load();
  };

  /**
   * Delete one spend, after confirming.
   *
   * The prompt names the amount and the merchant instead of asking about an unnamed row:
   * in a list of similar spends, "are you sure?" does not tell you WHICH one is about to
   * go. The row is removed from local state immediately on success rather than refetching
   * the whole list, so the list does not flash.
   */
  const confirmDelete = useCallback((item: V2Transaction) => {
    const label = `₹${formatINR(Math.abs(item.amount))} at ${item.merchant || 'Unknown'}`;
    Alert.alert(
      'Delete this spend?',
      `${label}

This cannot be undone. Your totals and the assistant both stop counting it.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await v2.deleteTransaction(item.id);
              setItems((prev) => prev.filter((t) => t.id !== item.id));
            } catch {
              setError('Could not delete that spend.');
            }
          },
        },
      ]
    );
  }, []);

  // Chips come from what the user actually has. A category with nothing in it would be
  // a filter that can only ever show an empty list.
  const categories = useMemo(() => {
    const seen = new Set<string>();
    for (const t of items) seen.add(categoryOf(t));
    return ['All', ...[...seen].sort()];
  }, [items]);

  // A filter can outlive the category it names — delete the last Food transaction and
  // "Food" stops existing. Falling back to All beats showing a permanently empty list.
  useEffect(() => {
    if (selected !== 'All' && !categories.includes(selected)) setSelected('All');
  }, [categories, selected]);

  const filtered = useMemo(() => {
    if (selected === 'All') return items;
    return items.filter((t) => categoryOf(t) === selected);
  }, [items, selected]);

  if (loading && !refreshing) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: Colors.background }}>
        <ActivityIndicator color={Colors.primary} size="large" />
      </View>
    );
  }

  return (
    <SafeAreaView edges={['left', 'right']} style={{ flex: 1 }}>
      <TopAppBar />
      <View style={{ flex: 1, paddingTop: topBar }}>
        {/* Header & Filter Section */}
        <View style={{ paddingHorizontal: 20, marginBottom: 16 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <Text style={{ fontSize: 24, fontFamily: Fonts.plusExtraBold, color: Colors.onSurface }}>Spend</Text>
            <TouchableOpacity 
              onPress={() => router.push('/add-expense')}
              style={styles.addButton}
            >
              <MaterialIcons name="add" size={20} color={Colors.onPrimaryContainer} />
              <Text style={styles.addButtonText}>Add New</Text>
            </TouchableOpacity>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {categories.map((cat) => {
              const active = cat === selected;
              return (
                <TouchableOpacity
                  key={cat}
                  onPress={() => setSelected(cat)}
                  style={[
                    styles.filterChip,
                    active && styles.filterChipActive
                  ]}
                >
                  <Text style={[
                    styles.filterChipText,
                    active && styles.filterChipTextActive
                  ]}>
                    {cat}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: tabBarHeight + 100, paddingHorizontal: 20 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}
        >
          {error ? (
            <View style={{ padding: 40, alignItems: 'center' }}>
              <Text style={{ color: Colors.error, fontFamily: Fonts.plus, textAlign: 'center' }}>
                {error}
              </Text>
            </View>
          ) : filtered.length === 0 ? (
            <View style={{ padding: 40, alignItems: 'center' }}>
              <Text style={{ color: Colors.onSurfaceVariant, fontFamily: Fonts.plus }}>
                {items.length === 0 ? 'Nothing recorded yet' : 'Nothing in this category'}
              </Text>
            </View>
          ) : (
            <>
              {/* An undiscoverable gesture is no feature at all, so the long-press is
                  stated once above the list rather than left to be found by accident. */}
              <Text style={styles.listHint}>Long-press a spend to delete it.</Text>
              {filtered.map((item) => {
              const cat = categoryOf(item);
              const color = CATEGORY_COLORS[cat] || Colors.outline;
              const icon = CATEGORY_ICONS[cat] || 'more-horiz';
              // The v2 sign convention: positive is money out, negative is money in.
              // Rendering the raw amount would print a refund as a spend.
              const isCredit = item.amount < 0;
              const magnitude = Math.abs(item.amount);
              return (
                <TouchableOpacity
                  key={item.id}
                  style={styles.transactionCard}
                  activeOpacity={0.7}
                  // Long-press rather than a visible delete button on every row: the list
                  // is the screen people scroll, and a destructive control under the thumb
                  // on every item is a misfire waiting to happen. The hint above the list
                  // says the gesture exists, because an undiscoverable action is no action.
                  onLongPress={() => confirmDelete(item)}
                  delayLongPress={400}
                >
                  <View style={styles.cardBlur}>
                    <View style={[styles.iconContainer, { backgroundColor: `${color}15` }]}>
                      <MaterialIcons
                        name={(isCredit ? 'south-west' : icon) as any}
                        size={24}
                        color={isCredit ? Colors.secondary : color}
                      />
                    </View>
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={styles.transactionTitle}>{item.merchant || cat}</Text>
                      <Text style={styles.transactionSub}>
                        {cat} • {new Date(item.occurredAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                        {item.source === 'sms' ? ' • SMS' : ''}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.transactionAmount,
                        isCredit && { color: Colors.secondary },
                      ]}
                    >
                      {isCredit ? '+' : ''}₹{formatINR(magnitude)}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
              })}
            </>
          )}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primaryContainer,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 0,
    gap: 4,
  },
  addButtonText: {
    color: Colors.onPrimaryContainer,
    fontFamily: Fonts.plusBold,
    fontSize: 14,
  },
  filterChip: {
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: 0,
    backgroundColor: 'rgba(13,13,13,0.06)',
    borderWidth: 2,
    borderColor: 'rgba(13,13,13,0.10)',
  },
  filterChipActive: {
    backgroundColor: 'rgba(128, 131, 255, 0.2)',
    borderColor: Colors.primary,
  },
  filterChipText: {
    color: Colors.onSurfaceVariant,
    fontFamily: Fonts.plusBold,
    fontSize: 14,
  },
  filterChipTextActive: {
    color: Colors.primary,
  },
  listHint: {
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    fontSize: 12,
    marginBottom: 10,
  },
  transactionCard: {
    borderRadius: 0,
    overflow: 'hidden',
    marginBottom: 12,
    borderWidth: 2,
    borderColor: 'rgba(13,13,13,0.06)',
  },
  cardBlur: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  transactionTitle: {
    fontSize: 15,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurface,
  },
  transactionSub: {
    fontSize: 11,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurfaceVariant,
    textTransform: 'uppercase',
    marginTop: 2,
  },
  transactionAmount: {
    fontSize: 16,
    fontFamily: Fonts.spaceBold,
    color: Colors.onSurface,
  },
});
