// "You pay for these every month" — subscriptions and other repeating debits, detected
// from transaction history by the server (server/services/recurringDetector.js).
//
// Nothing here is declared by the user. The list is inferred, so it can be wrong, and the
// copy says "looks like" rather than asserting. The headline figure is the server's
// `monthlyTotal`, which normalises each charge to a monthly cost before summing — adding
// the raw amounts would put a yearly 1,200 next to a monthly 100 and call it 1,300.
//
// An empty list is explained rather than left blank: "nothing repeats" and "not enough
// history yet" are different answers, and `transactionsConsidered` is what tells them
// apart.

import { useEffect, useState } from 'react';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { BlurView } from 'expo-blur';
import { MaterialIcons } from '@expo/vector-icons';
import { formatINR } from '@/src/lib/formatINR';
import * as v2 from '@/src/api/v2Client';
import { Colors, Fonts } from '@/constants/theme';

/** Wording for when a charge is next expected. Singular cases spelled out. */
function describeNext(days: number): string {
  if (days === 0) return 'due today';
  if (days === 1) return 'due tomorrow';
  if (days === -1) return '1 day late';
  if (days < 0) return `${-days} days late`;
  return `in ${days} days`;
}

export default function RecurringCharges() {
  const [data, setData] = useState<v2.RecurringResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // `cancelled` guards against setting state after unmount and against an earlier
    // response landing after a later one.
    let cancelled = false;
    void (async () => {
      try {
        const result = await v2.fetchRecurring();
        if (!cancelled) setData(result);
      } catch (e) {
        console.error(e);
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // A detection panel that cannot reach the server has nothing useful to say, and an
  // error box about an inferred extra is noise on the home screen. It stays hidden.
  if (failed) return null;

  return (
    <View style={{ marginTop: 24 }}>
      <View style={styles.header}>
        <Text style={styles.title}>Repeating charges</Text>
        {data && data.charges.length > 0 ? (
          <Text style={styles.total}>₹{formatINR(data.monthlyTotal)}/mo</Text>
        ) : null}
      </View>

      <View style={styles.container}>
        <BlurView intensity={20} tint="dark" style={styles.blur}>
          {loading ? (
            <ActivityIndicator color={Colors.primary} style={{ marginVertical: 16 }} />
          ) : !data || data.charges.length === 0 ? (
            <Text style={styles.emptyText}>
              {!data || data.transactionsConsidered < 3
                ? 'Not enough history yet to spot anything repeating. Keep logging spends.'
                : 'Nothing looks like a subscription so far.'}
            </Text>
          ) : (
            data.charges.map((charge, idx) => (
              <View
                key={`${charge.label}-${idx}`}
                style={[styles.row, idx > 0 && styles.rowDivider]}
              >
                <View style={styles.iconBox}>
                  <MaterialIcons name="autorenew" size={18} color={Colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label} numberOfLines={1}>
                    {charge.label || charge.merchant}
                  </Text>
                  <Text style={styles.meta}>
                    {charge.cadence} · next {describeNext(charge.daysUntilNext)}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.amount}>₹{formatINR(charge.typicalAmount)}</Text>
                  {/* Only worth showing when it differs from the charge itself, i.e.
                      when the cycle is not monthly. Otherwise it repeats the number. */}
                  {Math.round(charge.monthlyCost) !== Math.round(charge.typicalAmount) ? (
                    <Text style={styles.meta}>₹{formatINR(charge.monthlyCost)}/mo</Text>
                  ) : null}
                </View>
              </View>
            ))
          )}
        </BlurView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: { fontSize: 18, fontFamily: Fonts.plusExtraBold, color: Colors.onSurface },
  total: { fontSize: 14, fontFamily: Fonts.spaceBold, color: Colors.tertiary },
  container: {
    borderRadius: 28,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.05)',
  },
  blur: { padding: 16 },
  emptyText: {
    color: Colors.onSurfaceVariant,
    fontFamily: Fonts.plus,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 12,
    lineHeight: 18,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  rowDivider: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.05)' },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  label: { fontSize: 14, fontFamily: Fonts.plusBold, color: Colors.onSurface },
  meta: { fontSize: 11, fontFamily: Fonts.plus, color: Colors.onSurfaceVariant, marginTop: 2 },
  amount: { fontSize: 15, fontFamily: Fonts.spaceBold, color: Colors.onSurface },
});
