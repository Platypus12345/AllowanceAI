// Home — the phone's version of the web dashboard, section for section.
//
// WHAT WAS REMOVED AND WHY
//
//  * "Daily Challenge" — the text ("Don't spend on Snacks today and earn 50 Exp") and
//    its 33% progress bar were string and number literals. Nothing computed them,
//    nothing could complete the challenge, and no Exp existed. It was a picture of a
//    feature.
//  * "View Monthly Wrapped" — linked to /wrapped, a v1 Mongoose screen. Production has
//    no MONGO_URI, so it could only ever error; the web app retired the same route.
//  * The level badge ("L1") — hardcoded `useState(1)`, attached to no gamification.
//
// A demo is worse, not better, for showing things that do not work: the first question
// anyone asks is "what happens if I tap it?".
//
// WHAT "LOADING SURVIVAL STATUS..." ACTUALLY WAS
//
// That string was the fallback for `stats.survival.message`. `survival` is absent until
// an allowance is set, so for every new account it was a permanent state claiming to be
// a transient one. The empty case now says what is actually true and what to do about
// it.

import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { formatINR } from '@/src/lib/formatINR';
import * as v2 from '@/src/api/v2Client';
import type { V1ShapedStats, V2Transaction } from '@/src/api/v2Client';
import TopAppBar, { useTopBarHeight } from '@/components/TopAppBar';
import Block from '@/components/ui/Block';
import RecurringCharges from '@/components/RecurringCharges';
import SpendCalendar from '@/components/SpendCalendar';
import { Colors, Fonts, Type, Space, Wash } from '@/constants/theme';
import { useAuth } from '@/src/context/AuthContext';

function relativeDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (sameDay(d, today)) return 'Today';
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (sameDay(d, yesterday)) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** Status → the accent that means it. Text colours, not fills. */
function statusColor(status?: 'safe' | 'tight' | 'danger') {
  if (status === 'danger') return Colors.error;
  if (status === 'tight') return Colors.tertiary;
  return Colors.secondary;
}

/** Status → the bright sibling, for use as a FILL behind ink. */
function statusFill(status?: 'safe' | 'tight' | 'danger') {
  if (status === 'danger') return Colors.errorContainer;
  if (status === 'tight') return Colors.tertiaryContainer;
  return Colors.secondaryContainer;
}

export default function DashboardScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [stats, setStats] = useState<V1ShapedStats | null>(null);
  const [expenses, setExpenses] = useState<V2Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const tabBarHeight = useBottomTabBarHeight();
  // Measured, not guessed: the bar is its content plus the status-bar inset.
  const topBar = useTopBarHeight();

  // The v2 user record has no display name, only an email. The local part is honest
  // and stable; inventing "User" for everyone was neither.
  const userName = user?.email ? user.email.split('@')[0] : 'there';

  const fetchData = useCallback(async (fresh = false) => {
    try {
      const [s, e] = await Promise.all([
        v2.fetchV1ShapedStats(fresh),
        v2.fetchTransactions().catch(() => []),
      ]);
      setStats(s);
      // Duplicate-flagged rows are excluded from every v2 total, so listing them would
      // mean the items on screen do not add up to the figure above them.
      setExpenses(e.filter((t) => !t.isDuplicateFlag));
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const onRefresh = () => {
    setRefreshing(true);
    void fetchData(true);
  };

  const survival = stats?.survival;
  const hasAllowance = (stats?.totalAllowance ?? 0) > 0;
  const percentUsed =
    hasAllowance && stats
      ? Math.min(100, Math.round((stats.spentAmount / stats.totalAllowance) * 100))
      : 0;

  return (
    <SafeAreaView edges={['left', 'right']} style={styles.screen}>
      <TopAppBar />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingTop: topBar + 8,
          // The tab bar floats, so content must clear it or the last card sits behind
          // the buttons — which is what was happening to the old challenge card.
          paddingBottom: tabBarHeight + Space.stackLoose,
          paddingHorizontal: Space.container,
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />
        }
      >
        <Text style={styles.greeting} numberOfLines={1}>
          Hi, {userName}
        </Text>
        <Text style={styles.subGreeting}>
          You&apos;ve spent{' '}
          <Text style={styles.subGreetingAmount}>₹{formatINR(stats?.spentToday ?? 0)}</Text> today.
        </Text>

        {/* ── Spending health ────────────────────────────────────────────── */}
        <Block style={{ marginTop: Space.cardGap }} padding={18}>
          {survival ? (
            <>
              <View style={[styles.badge, { backgroundColor: statusFill(survival.status) }]}>
                <Text style={styles.badgeText}>{survival.badgeLabel}</Text>
              </View>
              <Text style={styles.healthMessage}>{survival.message}</Text>
              <Text style={styles.healthSub}>{survival.leftoverMessage}</Text>
              {/* The planned rate beside the current one. Without it, overspending just
                  silently lowers the daily figure and the smaller number reads as though
                  it had always been the plan. */}
              {survival.paceMessage ? (
                <Text style={styles.healthPace}>{survival.paceMessage}</Text>
              ) : null}
              <View style={styles.meterTrack}>
                <View
                  style={[
                    styles.meterFill,
                    {
                      width: `${Math.min(100, Math.max(0, survival.safetyScore))}%`,
                      backgroundColor: statusFill(survival.status),
                    },
                  ]}
                />
              </View>
              <Text style={[styles.meterLabel, { color: statusColor(survival.status) }]}>
                {survival.safetyScore}% safety
              </Text>
            </>
          ) : (
            // The honest empty state. Previously this said "Loading survival
            // status..." forever, because the placeholder for a missing value was
            // worded as if the value were on its way.
            <>
              <Text style={styles.healthMessage}>
                {loading ? 'Checking your month…' : 'Set an allowance to track your month'}
              </Text>
              {!loading ? (
                <>
                  <Text style={styles.healthSub}>
                    Without one there is no budget to measure against, so the figures
                    below stay at zero.
                  </Text>
                  <TouchableOpacity
                    style={styles.cta}
                    onPress={() => router.push('/(tabs)/profile')}
                    accessibilityRole="button"
                    accessibilityLabel="Set your allowance"
                  >
                    <Text style={styles.ctaText}>Set allowance</Text>
                    <MaterialIcons name="arrow-forward" size={16} color={Colors.onPrimaryContainer} />
                  </TouchableOpacity>
                </>
              ) : null}
            </>
          )}
        </Block>

        {/* ── Month at a glance ──────────────────────────────────────────── */}
        <Text style={styles.sectionTitle}>This month</Text>
        <View style={styles.statGrid}>
          {[
            { label: 'Allowance', value: stats?.totalAllowance ?? 0, color: Colors.onSurface },
            { label: 'Spent', value: stats?.spentAmount ?? 0, color: Colors.error },
            { label: 'Remaining', value: stats?.remainingBalance ?? 0, color: Colors.secondary },
            {
              label: 'Daily limit',
              value: Math.max(0, stats?.dailyLimit ?? 0),
              color: Colors.onSurface,
            },
          ].map((item) => (
            <View key={item.label} style={styles.statCell}>
              <Block padding={14} shadow={false} style={{ flex: 1 }}>
                <Text style={styles.statLabel}>{item.label.toUpperCase()}</Text>
                <Text style={[styles.statValue, { color: item.color }]}>
                  ₹{formatINR(item.value)}
                </Text>
              </Block>
            </View>
          ))}
        </View>

        {hasAllowance ? (
          <Block style={{ marginTop: Space.cardGap }} padding={16}>
            <View style={styles.rowBetween}>
              <Text style={styles.statLabel}>USED THIS MONTH</Text>
              <Text style={styles.percentText}>{percentUsed}%</Text>
            </View>
            <View style={[styles.meterTrack, { marginTop: 10 }]}>
              <View
                style={[
                  styles.meterFill,
                  {
                    width: `${percentUsed}%`,
                    backgroundColor:
                      percentUsed >= 100
                        ? Colors.errorContainer
                        : percentUsed >= 80
                          ? Colors.tertiaryContainer
                          : Colors.secondaryContainer,
                  },
                ]}
              />
            </View>
            <Text style={styles.daysLeft}>
              {stats?.daysLeftInMonth ?? 0}{' '}
              {stats?.daysLeftInMonth === 1 ? 'day' : 'days'} left in the month
            </Text>
          </Block>
        ) : null}

        {/* ── Repeating charges ──────────────────────────────────────────── */}
        <Text style={styles.sectionTitle}>Your month, day by day</Text>
        <SpendCalendar refreshToken={stats} />

        <RecurringCharges />

        {/* ── Recent transactions ────────────────────────────────────────── */}
        <View style={[styles.rowBetween, { marginTop: Space.stackLoose, marginBottom: 12 }]}>
          <Text style={[styles.sectionTitle, { marginTop: 0 }]}>Recent</Text>
          <TouchableOpacity
            onPress={() => router.push('/(tabs)/expenses')}
            accessibilityRole="button"
            accessibilityLabel="View all transactions"
          >
            <Text style={styles.link}>View all</Text>
          </TouchableOpacity>
        </View>

        <Block padding={0}>
          {expenses.length === 0 ? (
            <Text style={styles.emptyText}>
              {loading ? 'Loading…' : 'Nothing recorded yet. Add a spend to get started.'}
            </Text>
          ) : (
            expenses.slice(0, 6).map((t, idx) => {
              const amount = Number(t.amount);
              const isCredit = amount < 0;
              return (
                <View key={t.id} style={[styles.txRow, idx > 0 && styles.txDivider]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.txMerchant} numberOfLines={1}>
                      {t.merchant || 'Unlabelled'}
                    </Text>
                    <Text style={styles.txMeta}>{relativeDay(t.occurredAt)}</Text>
                  </View>
                  <Text
                    style={[styles.txAmount, { color: isCredit ? Colors.secondary : Colors.onSurface }]}
                  >
                    {isCredit ? '+' : '−'}₹{formatINR(Math.abs(amount))}
                  </Text>
                </View>
              );
            })
          )}
        </Block>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  greeting: {
    fontFamily: Fonts.display,
    color: Colors.onSurface,
    ...Type.displayLg,
  },
  subGreeting: {
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    ...Type.body,
    marginTop: Space.stackTight,
  },
  subGreetingAmount: { fontFamily: Fonts.spaceBold, color: Colors.onSurface },
  badge: {
    alignSelf: 'flex-start',
    borderWidth: 2,
    borderColor: Colors.outline,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginBottom: 12,
  },
  badgeText: {
    fontFamily: Fonts.plusBold,
    color: Colors.onSurface,
    ...Type.labelCaps,
    textTransform: 'uppercase',
  },
  healthMessage: {
    fontFamily: Fonts.plusExtraBold,
    color: Colors.onSurface,
    ...Type.headlineMd,
  },
  healthSub: {
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    ...Type.body,
    marginTop: 6,
  },
  healthPace: {
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    ...Type.caption,
    marginTop: 4,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    marginTop: 14,
    paddingVertical: 10,
    paddingHorizontal: 16,
    backgroundColor: Colors.primaryContainer,
    borderWidth: 2,
    borderColor: Colors.outline,
  },
  ctaText: {
    fontFamily: Fonts.plusBold,
    color: Colors.onPrimaryContainer,
    fontSize: 14,
  },
  meterTrack: {
    height: 14,
    backgroundColor: Wash.subtle,
    borderWidth: 2,
    borderColor: Colors.outline,
    marginTop: 14,
    overflow: 'hidden',
  },
  meterFill: { height: '100%' },
  meterLabel: {
    fontFamily: Fonts.spaceBold,
    fontSize: 12,
    marginTop: 6,
    textAlign: 'right',
  },
  sectionTitle: {
    fontFamily: Fonts.display,
    color: Colors.onSurface,
    ...Type.headlineMd,
    marginTop: Space.stackLoose,
    marginBottom: 12,
  },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  statCell: { width: '50%', paddingHorizontal: 6, marginBottom: 12 },
  statLabel: {
    fontFamily: Fonts.plusBold,
    color: Colors.onSurfaceVariant,
    ...Type.labelCaps,
  },
  statValue: { fontFamily: Fonts.spaceBold, ...Type.dataMd, marginTop: 6 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  percentText: { fontFamily: Fonts.spaceBold, fontSize: 14, color: Colors.onSurface },
  daysLeft: {
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    fontSize: 12,
    marginTop: 8,
  },
  link: { fontFamily: Fonts.plusBold, color: Colors.onSurface, fontSize: 13 },
  emptyText: {
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    ...Type.body,
    padding: 20,
    textAlign: 'center',
  },
  txRow: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  txDivider: { borderTopWidth: 2, borderTopColor: Colors.outline },
  txMerchant: { fontFamily: Fonts.plusBold, color: Colors.onSurface, fontSize: 15 },
  txMeta: { fontFamily: Fonts.plus, color: Colors.onSurfaceVariant, fontSize: 12, marginTop: 2 },
  txAmount: { fontFamily: Fonts.spaceBold, fontSize: 16 },
});
