// Per-category monthly limits, backed by v2 /api/budgets.
//
// Despite the tab name, nothing on this screen is a savings goal. It sets a monthly
// LIMIT per category and shows spend against it, which in v2 is a `budget` row — not a
// `/api/goals` row, which has a targetAmount and a deadline. Pointing this screen at
// /api/goals would have written savings targets through a budget UI.
//
// The percentages are NOT computed here. /api/dashboard/summary already returns
// spent / remaining / percentUsed / overBudget per budget, computed by the same code
// that drives the web dashboard and the home screen. Recomputing them on the phone
// would be a second implementation of the same arithmetic, free to drift from the
// first — and the whole point of the v2 move was that the phone and the browser cannot
// disagree about a number.
//
// Categories with no limit set are listed too, so there is somewhere to tap to set one.

import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { MaterialIcons } from '@expo/vector-icons';
import { formatINR } from '@/src/lib/formatINR';
import * as v2 from '@/src/api/v2Client';
import { Colors, Fonts } from '@/constants/theme';
import TopAppBar, { useTopBarHeight } from '@/components/TopAppBar';
import SavingsGoals from '@/components/SavingsGoals';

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

/** One category's line on this screen. `limit` is null when none has been set. */
type CategoryLimit = {
  categoryId: string | null;
  category: string;
  limit: number | null;
  spent: number;
  percentage: number;
  status: 'safe' | 'warning' | 'danger' | null;
};

/**
 * Status thresholds, matching the web dashboard's budget rows.
 *
 * Derived from percentUsed, which the server computed — this classifies a number it
 * was given, it does not produce one.
 */
function statusFor(percent: number): 'safe' | 'warning' | 'danger' {
  if (percent >= 100) return 'danger';
  if (percent >= 80) return 'warning';
  return 'safe';
}

export default function GoalsScreen() {
  const tabBarHeight = useBottomTabBarHeight();
  // Measured, not guessed: the bar is its content plus the status-bar inset.
  const topBar = useTopBarHeight();

  const [rows, setRows] = useState<CategoryLimit[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState<CategoryLimit | null>(null);
  const [editLimit, setEditLimit] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [summary, categories] = await Promise.all([
        v2.fetchDashboard(),
        v2.fetchCategoriesFull(),
      ]);

      // Budgets that exist, with the server's own spend figures.
      const byName = new Map<string, CategoryLimit>();
      for (const b of summary.budgets) {
        byName.set(b.categoryName, {
          categoryId: categories.find((c) => c.name === b.categoryName)?.id ?? null,
          category: b.categoryName,
          limit: b.amount,
          spent: b.spent,
          percentage: Math.round(b.percentUsed),
          status: statusFor(b.percentUsed),
        });
      }

      // Then every category without one, so a limit can be set from here at all.
      for (const c of categories) {
        if (byName.has(c.name)) continue;
        byName.set(c.name, {
          categoryId: c.id,
          category: c.name,
          limit: null,
          spent: 0,
          percentage: 0,
          status: null,
        });
      }

      setRows(
        [...byName.values()].sort((a, b) => {
          // Categories with a limit first — those are the ones being tracked.
          if ((a.limit == null) !== (b.limit == null)) return a.limit == null ? 1 : -1;
          return a.category.localeCompare(b.category);
        })
      );
    } catch (e: unknown) {
      console.error(e);
      setError('Could not load your budgets.');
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

  const openEditor = (row: CategoryLimit) => {
    setEditing(row);
    setEditLimit(row.limit != null ? String(row.limit) : '');
    setSaveError(null);
  };

  const closeEditor = () => {
    setEditing(null);
    setEditLimit('');
    setSaveError(null);
  };

  const saveGoal = async () => {
    if (!editing) return;
    const limitNum = parseFloat(editLimit.replace(/,/g, ''));
    if (isNaN(limitNum) || limitNum <= 0) {
      setSaveError('Enter an amount greater than 0.');
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      // Creates or updates. A blind POST would stack a second budget on the same
      // category and the dashboard would sum both into a limit nobody set.
      await v2.setCategoryLimit(editing.categoryId, limitNum);
      closeEditor();
      void load();
    } catch (e: unknown) {
      console.error(e);
      const ax = e as { response?: { data?: { error?: string } } };
      // Left open on failure, with the amount still typed — closing it would look
      // like the limit saved.
      setSaveError(ax.response?.data?.error || 'Could not save that limit.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={['left', 'right']} style={{ flex: 1 }}>
      <TopAppBar />
      <View style={{ flex: 1, paddingTop: topBar }}>
        <View style={{ paddingHorizontal: 20, marginBottom: 16 }}>
          <Text style={{ fontSize: 24, fontFamily: Fonts.plusExtraBold, color: Colors.onSurface }}>
            Budgets &amp; goals
          </Text>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: tabBarHeight + 100, paddingHorizontal: 20 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />}
        >
          <View style={{ marginBottom: 4 }}>
            <Text style={styles.sectionTitle}>Monthly limits</Text>
            <Text style={styles.sectionNote}>
              A ceiling on what you spend per category this month. Tap one to change it.
            </Text>
          </View>

          {loading && rows.length === 0 ? (
            <ActivityIndicator color={Colors.primary} style={{ marginTop: 40 }} />
          ) : error ? (
            <View style={{ padding: 40, alignItems: 'center' }}>
              <Text style={{ color: Colors.error, fontFamily: Fonts.plus, textAlign: 'center' }}>
                {error}
              </Text>
            </View>
          ) : rows.length === 0 ? (
            <View style={{ padding: 40, alignItems: 'center' }}>
              <Text style={{ color: Colors.onSurfaceVariant, fontFamily: Fonts.plus, textAlign: 'center' }}>
                No categories yet.
              </Text>
            </View>
          ) : (
            rows.map((item) => {
              const icon = CATEGORY_ICONS[item.category] || 'more-horiz';
              const color = CATEGORY_COLORS[item.category] || Colors.outline;
              const hasLimit = item.limit !== null;

              let statusColor = Colors.secondary;
              if (item.status === 'warning') statusColor = Colors.tertiary;
              else if (item.status === 'danger') statusColor = Colors.error;

              return (
                <TouchableOpacity
                  key={item.category}
                  activeOpacity={0.8}
                  onPress={() => openEditor(item)}
                  style={styles.goalCard}
                >
                  <View style={styles.cardBlur}>
                    <View style={styles.cardHeader}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                        <View style={[styles.iconContainer, { backgroundColor: `${color}15` }]}>
                          <MaterialIcons name={icon as any} size={24} color={color} />
                        </View>
                        <View>
                          <Text style={styles.categoryTitle}>{item.category}</Text>
                          {hasLimit && (
                            <Text style={[styles.statusText, { color: statusColor }]}>{item.status || 'safe'}</Text>
                          )}
                        </View>
                      </View>
                      <MaterialIcons name="edit" size={16} color={Colors.onSurfaceVariant} style={{ opacity: 0.4 }} />
                    </View>

                    <View style={styles.statsRow}>
                      <View>
                        <Text style={styles.statLabel}>Spent</Text>
                        <Text style={styles.statValue}>₹{formatINR(item.spent)}</Text>
                      </View>
                      {hasLimit && (
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={styles.statLabel}>Limit</Text>
                          <Text style={styles.statValue}>₹{formatINR(item.limit ?? 0)}</Text>
                        </View>
                      )}
                    </View>

                    <View style={styles.progressContainer}>
                      <View style={styles.progressBar}>
                        {hasLimit ? (
                          <View
                            style={[
                              styles.progressFill,
                              { width: `${Math.min(100, item.percentage || 0)}%`, backgroundColor: statusColor }
                            ]}
                          />
                        ) : (
                          <View style={styles.dashedBar} />
                        )}
                      </View>
                      {hasLimit && (
                        <Text style={[styles.percentageText, { color: statusColor }]}>{item.percentage}%</Text>
                      )}
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })
          )}

          <View style={styles.sectionDivider} />

          <SavingsGoals />
        </ScrollView>
      </View>

      {/* Editor Modal */}
      <Modal visible={!!editing} transparent animationType="slide" onRequestClose={closeEditor}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{editing?.category} limit</Text>
              <TouchableOpacity onPress={closeEditor} style={styles.closeButton}>
                <MaterialIcons name="close" size={24} color={Colors.onSurfaceVariant} />
              </TouchableOpacity>
            </View>

            <Text style={styles.inputLabel}>Monthly Limit (₹)</Text>
            <TextInput
              value={editLimit}
              onChangeText={setEditLimit}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={Colors.onSurfaceVariant}
              style={styles.textInput}
              autoFocus
            />
            {saveError ? (
              <Text style={{ color: Colors.error, fontFamily: Fonts.plus, fontSize: 13, marginTop: 8 }}>
                {saveError}
              </Text>
            ) : null}

            <TouchableOpacity
              disabled={saving}
              onPress={saveGoal}
              style={styles.saveButton}
            >
              {saving ? (
                <ActivityIndicator color={Colors.onPrimary} />
              ) : (
                <Text style={styles.saveButtonText}>Save Goal</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  sectionTitle: {
    fontSize: 20,
    fontFamily: Fonts.plusExtraBold,
    color: Colors.onSurface,
  },
  sectionNote: {
    fontSize: 12,
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    marginTop: 4,
    marginBottom: 16,
    lineHeight: 17,
  },
  sectionDivider: {
    height: 1,
    backgroundColor: 'rgba(13,13,13,0.10)',
    marginTop: 8,
    marginBottom: 24,
  },
  goalCard: {
    borderRadius: 0,
    overflow: 'hidden',
    marginBottom: 16,
    borderWidth: 2,
    borderColor: 'rgba(13,13,13,0.06)',
  },
  cardBlur: {
    padding: 20,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 20,
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryTitle: {
    fontSize: 16,
    fontFamily: Fonts.plusExtraBold,
    color: Colors.onSurface,
  },
  statusText: {
    fontSize: 10,
    fontFamily: Fonts.plusBold,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginTop: 2,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: 12,
  },
  statLabel: {
    fontSize: 10,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurfaceVariant,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 4,
  },
  statValue: {
    fontSize: 18,
    fontFamily: Fonts.spaceBold,
    color: Colors.onSurface,
  },
  progressContainer: {
    position: 'relative',
  },
  progressBar: {
    height: 8,
    backgroundColor: 'rgba(13,13,13,0.06)',
    borderRadius: 0,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 0,
  },
  dashedBar: {
    height: '100%',
    width: '100%',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: 'rgba(13,13,13,0.20)',
    borderRadius: 0,
  },
  percentageText: {
    position: 'absolute',
    right: 0,
    top: -24,
    fontSize: 12,
    fontFamily: Fonts.spaceBold,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(13,13,13,0.45)',
  },
  modalContent: {
    backgroundColor: Colors.surfaceContainer,
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
    padding: 24,
    paddingBottom: 40,
    borderTopWidth: 1,
    borderTopColor: 'rgba(13,13,13,0.10)',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  modalTitle: {
    fontSize: 20,
    fontFamily: Fonts.plusExtraBold,
    color: Colors.onSurface,
  },
  closeButton: {
    width: 40,
    height: 40,
    borderRadius: 0,
    backgroundColor: 'rgba(13,13,13,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputLabel: {
    fontSize: 10,
    fontFamily: Fonts.plusBold,
    color: Colors.onSurfaceVariant,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 8,
  },
  textInput: {
    backgroundColor: 'rgba(13,13,13,0.06)',
    borderRadius: 0,
    padding: 16,
    fontSize: 20,
    fontFamily: Fonts.spaceBold,
    color: Colors.onSurface,
    marginBottom: 24,
    borderWidth: 2,
    borderColor: 'rgba(13,13,13,0.10)',
  },
  saveButton: {
    backgroundColor: Colors.primary,
    borderRadius: 0,
    paddingVertical: 16,
    alignItems: 'center',
  },
  saveButtonText: {
    color: Colors.onPrimary,
    fontFamily: Fonts.plusBold,
    fontSize: 16,
  },
});
