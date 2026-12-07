// The daily-spend heatmap, ported from client/src/components/SpendCalendar.jsx.
//
// All the bucketing and all the grading live in server/services/calendarService.js and
// arrive on `level`. This file lays the days out and decides nothing: if a day looks
// wrong, the fix is in that service, not here, so the phone and the browser cannot
// disagree about what counts as a heavy day.
//
// THE LEGEND WORDING IS NOT COSMETIC. When nothing has been declared -- no allowance,
// no monthly budget -- there is no daily pace to be over, and `baseline.descriptive` is
// true. Grading against an invented figure and telling the user they are "over" would
// be a judgement the data does not support, so the words change to describe instead:
// "a heavier day" rather than "over your daily pace".

import { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import Block from '@/components/ui/Block';
import { Colors, Fonts, Type, Space, Brutal, Wash } from '@/constants/theme';
import { formatINR } from '@/src/lib/formatINR';
import * as v2 from '@/src/api/v2Client';
import type { CalendarResponse, CalendarDay } from '@/src/api/v2Client';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// Monday-first, matching the web's columnFor().
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

type Level = CalendarDay['level'];

const LEVEL_LABELS: Record<'judged' | 'descriptive', Record<Level, string>> = {
  judged: {
    none: 'Nothing spent',
    within: 'Within your daily pace',
    over: 'Over your daily pace',
    far: 'More than double your pace',
  },
  descriptive: {
    none: 'Nothing spent',
    within: 'A lighter day',
    over: 'A heavier day',
    far: 'Your busiest days',
  },
};

/**
 * The heat ramp, taken value-for-value from the web's --heat-* tokens.
 *
 * `over` is a dark amber with PAPER text, not the bright yellow with ink: the bright
 * value only reaches about 3.7:1 behind ink, and a figure inside a cell is text that
 * has to be read, not a decorative fill.
 */
const HEAT: Record<Level, { bg: string; fg: string }> = {
  none: { bg: Colors.background, fg: Colors.onSurface },
  within: { bg: '#ffd95a', fg: Colors.onSurface },
  over: { bg: '#8f6400', fg: Colors.background },
  far: { bg: '#ff5c5c', fg: Colors.onSurface },
};

/** "1.2k" for a cell, which is too narrow for a full rupee figure. */
function compact(n: number): string {
  if (!n) return '';
  if (n < 1000) return String(Math.round(n));
  const k = n / 1000;
  return `${k >= 10 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`;
}

/** Parse a YYYY-MM-DD key as UTC, as the web does — the keys are built UTC server-side,
 *  and reading them locally shifts every day by the timezone offset. */
function keyToUtc(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function columnFor(key: string): number {
  return (keyToUtc(key).getUTCDay() + 6) % 7;
}

/** "Friday, 5 December" without Intl options, which Hermes does not reliably honour. */
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function longDate(key: string): string {
  const d = keyToUtc(key);
  return `${DAY_NAMES[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export default function SpendCalendar({ refreshToken }: { refreshToken?: unknown }) {
  const now = useMemo(() => new Date(), []);
  const [month, setMonth] = useState(now.getUTCMonth() + 1);
  const [year, setYear] = useState(now.getUTCFullYear());
  const [data, setData] = useState<CalendarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await v2.fetchCalendar(month, year);
      setData(res);
      setError(null);
    } catch {
      // One message, because there is one action: the calendar is a read of data the
      // dashboard already has, so a failure here is a connection problem, not a state
      // the user can fix by changing something.
      setError('Could not load your calendar.');
    } finally {
      setLoading(false);
    }
  }, [month, year]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  // A day selected in one month must not stay selected after navigating to another.
  useEffect(() => {
    setSelected(null);
  }, [month, year]);

  const labels = data?.baseline.descriptive ? LEVEL_LABELS.descriptive : LEVEL_LABELS.judged;

  const leadingBlanks = data && data.days.length > 0 ? columnFor(data.days[0].date) : 0;

  const step = (delta: number) => {
    const next = new Date(Date.UTC(year, month - 1 + delta, 1));
    setMonth(next.getUTCMonth() + 1);
    setYear(next.getUTCFullYear());
  };

  // There is no spend to show in a month that has not happened, so forward is disabled
  // rather than loading an empty grid the user has to navigate back out of.
  const atCurrentMonth = year === now.getUTCFullYear() && month === now.getUTCMonth() + 1;

  const selectedDay = selected && data ? data.days.find((d) => d.date === selected) : null;

  return (
    <Block style={styles.block}>
      <View style={styles.header}>
        <Text style={styles.title}>
          {MONTHS[month - 1]} {year}
        </Text>
        <View style={styles.nav}>
          <TouchableOpacity
            onPress={() => step(-1)}
            style={styles.navBtn}
            accessibilityLabel="Previous month"
            hitSlop={8}>
            <MaterialIcons name="chevron-left" size={20} color={Colors.onSurface} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => step(1)}
            disabled={atCurrentMonth}
            style={[styles.navBtn, atCurrentMonth && styles.navBtnOff]}
            accessibilityLabel="Next month"
            hitSlop={8}>
            <MaterialIcons
              name="chevron-right"
              size={20}
              color={atCurrentMonth ? Colors.onSurfaceVariant : Colors.onSurface}
            />
          </TouchableOpacity>
        </View>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {loading && !data ? (
        <View style={styles.loading}>
          <ActivityIndicator color={Colors.onSurface} />
        </View>
      ) : null}

      {data ? (
        <>
          <Text style={styles.summary}>
            {formatINR(data.totals.spent)} across {data.totals.daysWithSpend} day
            {data.totals.daysWithSpend === 1 ? '' : 's'}
            {data.baseline.dailyPace > 0 ? ` · ${formatINR(data.baseline.dailyPace)}/day is your pace` : ''}
          </Text>

          <View style={styles.weekRow}>
            {WEEKDAYS.map((w, i) => (
              <View key={i} style={styles.weekCell}>
                <Text style={styles.weekText}>{w}</Text>
              </View>
            ))}
          </View>

          <View style={styles.grid}>
            {Array.from({ length: leadingBlanks }, (_, i) => (
              <View key={`blank-${i}`} style={styles.cellWrap} />
            ))}
            {data.days.map((d) => {
              const dayNum = Number(d.date.slice(8, 10));
              const isToday = data.month.today === d.date;
              const heat = HEAT[d.level];
              const isSel = selected === d.date;
              return (
                <View key={d.date} style={styles.cellWrap}>
                  <TouchableOpacity
                    onPress={() => setSelected(isSel ? null : d.date)}
                    activeOpacity={0.8}
                    accessibilityLabel={`${longDate(d.date)}: ${
                      d.spent > 0
                        ? `${formatINR(d.spent)} across ${d.transactions} transaction${d.transactions === 1 ? '' : 's'}`
                        : 'nothing spent'
                    }. ${labels[d.level]}${isToday ? '. Today' : ''}`}
                    style={[
                      styles.cell,
                      { backgroundColor: heat.bg },
                      isToday && styles.cellToday,
                      isSel && styles.cellSelected,
                    ]}>
                    <Text style={[styles.dayNum, { color: heat.fg }]}>{dayNum}</Text>
                    <Text style={[styles.dayAmt, { color: heat.fg }]} numberOfLines={1}>
                      {compact(d.spent)}
                    </Text>
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>

          {selectedDay ? (
            <Block background={Colors.background} shadow={false} padding={12} style={styles.detail}>
              <View style={styles.detailHead}>
                <Text style={styles.detailTitle}>{longDate(selectedDay.date)}</Text>
                <TouchableOpacity onPress={() => setSelected(null)} hitSlop={8}>
                  <Text style={styles.detailClose}>CLOSE</Text>
                </TouchableOpacity>
              </View>
              {selectedDay.spent > 0 || selectedDay.received > 0 ? (
                <View style={styles.detailBody}>
                  <Text style={styles.detailLine}>
                    <Text style={styles.detailKey}>Spent: </Text>
                    {formatINR(selectedDay.spent)} ({selectedDay.transactions} transaction
                    {selectedDay.transactions === 1 ? '' : 's'})
                  </Text>
                  {selectedDay.received > 0 ? (
                    <Text style={styles.detailLine}>
                      <Text style={styles.detailKey}>Received: </Text>
                      {formatINR(selectedDay.received)}
                    </Text>
                  ) : null}
                  {selectedDay.topCategory ? (
                    <Text style={styles.detailLine}>
                      <Text style={styles.detailKey}>Most of it: </Text>
                      {selectedDay.topCategory.name} ({formatINR(selectedDay.topCategory.spent)})
                    </Text>
                  ) : null}
                  {selectedDay.biggestExpense ? (
                    <Text style={styles.detailLine}>
                      <Text style={styles.detailKey}>Biggest: </Text>
                      {selectedDay.biggestExpense.merchant || 'Unnamed'} (
                      {formatINR(selectedDay.biggestExpense.amount)})
                    </Text>
                  ) : null}
                  <Text style={styles.detailLevel}>{labels[selectedDay.level]}</Text>
                </View>
              ) : (
                <Text style={styles.detailLine}>Nothing spent or received this day.</Text>
              )}
            </Block>
          ) : null}

          <View style={styles.legend}>
            {(['none', 'within', 'over', 'far'] as Level[]).map((lvl) => (
              <View key={lvl} style={styles.legendItem}>
                <View style={[styles.swatch, { backgroundColor: HEAT[lvl].bg }]} />
                <Text style={styles.legendText}>{labels[lvl]}</Text>
              </View>
            ))}
          </View>

          {data.baseline.descriptive ? (
            <Text style={styles.legendNote}>
              Graded against your own busiest day, because no allowance or monthly budget has
              been set — so there is no daily pace to be over yet.
            </Text>
          ) : null}
        </>
      ) : null}
    </Block>
  );
}

const styles = StyleSheet.create({
  block: { marginBottom: Space.cardGap },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  title: {
    color: Colors.onSurface,
    fontFamily: Fonts.display,
    fontSize: 17,
    textTransform: 'uppercase',
  },
  nav: { flexDirection: 'row', gap: 8 },
  navBtn: {
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderWidth: Brutal.borderWidth,
    borderColor: Colors.outline,
    backgroundColor: Colors.primaryContainer,
  },
  navBtnOff: { backgroundColor: Wash.subtle },

  error: {
    color: Colors.error,
    fontFamily: Fonts.plusBold,
    fontSize: 13,
    marginBottom: 8,
  },
  loading: { paddingVertical: 24, alignItems: 'center' },

  summary: {
    color: Colors.onSurfaceVariant,
    fontFamily: Fonts.plus,
    fontSize: 13,
    marginBottom: Space.gutter,
  },

  weekRow: { flexDirection: 'row', marginBottom: 4 },
  weekCell: { width: `${100 / 7}%`, alignItems: 'center' },
  weekText: {
    color: Colors.onSurfaceVariant,
    fontFamily: Fonts.plusBold,
    ...Type.labelCaps,
  },

  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cellWrap: { width: `${100 / 7}%`, padding: 2 },
  cell: {
    aspectRatio: 1,
    borderWidth: 1,
    borderColor: Colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellToday: { borderWidth: Brutal.borderWidth },
  // Selection is a thicker ink edge rather than a colour, because the fill is already
  // carrying the day's level and a second colour would compete with it.
  cellSelected: { borderWidth: 3 },
  dayNum: { fontFamily: Fonts.plusBold, fontSize: 12 },
  dayAmt: { fontFamily: Fonts.space, fontSize: 9 },

  detail: { marginTop: Space.gutter },
  detailHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  detailTitle: {
    color: Colors.onSurface,
    fontFamily: Fonts.display,
    fontSize: 13,
    textTransform: 'uppercase',
    flex: 1,
  },
  detailClose: {
    color: Colors.onSurfaceVariant,
    fontFamily: Fonts.plusBold,
    ...Type.labelCaps,
  },
  detailBody: { gap: 3 },
  detailLine: {
    color: Colors.onSurface,
    fontFamily: Fonts.plus,
    fontSize: 13,
  },
  detailKey: { fontFamily: Fonts.plusBold },
  detailLevel: {
    color: Colors.onSurfaceVariant,
    fontFamily: Fonts.plusBold,
    marginTop: 4,
    ...Type.labelCaps,
  },

  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: Space.gutter,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  swatch: {
    width: 12,
    height: 12,
    borderWidth: 1,
    borderColor: Colors.outline,
  },
  legendText: {
    color: Colors.onSurfaceVariant,
    fontFamily: Fonts.plus,
    fontSize: 11,
  },
  legendNote: {
    color: Colors.onSurfaceVariant,
    fontFamily: Fonts.plus,
    fontSize: 11,
    marginTop: 8,
  },
});
