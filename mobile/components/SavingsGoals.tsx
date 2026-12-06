// Savings goals — the "put money aside for a thing" surface, backed by v2 /api/goals.
//
// This lives on the Goals tab alongside the per-category limits, which is where a user
// looking for "my goals" actually goes. The two are different records and are kept
// visually separate: a budget is a ceiling on spending this month, a goal is a balance
// growing toward a target. Mixing them in one list was the confusion worth avoiding.
//
// Putting money into a goal is NOT a spend. The server does not write a transaction for
// a contribution and neither does this screen, so setting 500 aside does not move the
// budget meters or the month's total. The money has not left the user; it has been
// labelled.

import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Alert,
  StyleSheet,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { formatINR } from '@/src/lib/formatINR';
import * as v2 from '@/src/api/v2Client';
import { Colors, Fonts } from '@/constants/theme';

/** What the amount modal is about to do. */
type Mode =
  | { kind: 'add'; goal: v2.V2Goal }
  | { kind: 'withdraw'; goal: v2.V2Goal }
  | { kind: 'create' };

/**
 * Days from today until `iso`, or null when there is no date.
 *
 * Both sides are floored to a UTC day before subtracting. Subtracting raw timestamps
 * would make "tomorrow" read as 0 days whenever the current time of day is later than
 * the target's, which is how a goal due tomorrow ends up labelled "due today".
 */
function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return null;
  const dayMs = 86_400_000;
  const a = Date.UTC(then.getUTCFullYear(), then.getUTCMonth(), then.getUTCDate());
  const now = new Date();
  const b = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((a - b) / dayMs);
}

/** Human wording for a target date. Singular/plural handled; past dates say so. */
function describeDue(iso: string | null): string | null {
  const n = daysUntil(iso);
  if (n == null) return null;
  if (n === 0) return 'Due today';
  if (n === 1) return 'Due tomorrow';
  if (n === -1) return '1 day overdue';
  if (n < 0) return `${-n} days overdue`;
  return `${n} days left`;
}

export default function SavingsGoals() {
  const [goals, setGoals] = useState<v2.V2Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<Mode | null>(null);
  const [amount, setAmount] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setGoals(await v2.fetchGoals());
    } catch (e: unknown) {
      console.error(e);
      setError('Could not load your goals.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const close = () => {
    setMode(null);
    setAmount('');
    setTitle('');
    setFormError(null);
  };

  const submit = async () => {
    if (!mode) return;
    const value = parseFloat(amount.replace(/,/g, ''));
    if (!Number.isFinite(value) || value <= 0) {
      setFormError('Enter an amount greater than 0.');
      return;
    }
    if (mode.kind === 'create' && !title.trim()) {
      setFormError('Give the goal a name.');
      return;
    }

    setBusy(true);
    setFormError(null);
    try {
      if (mode.kind === 'create') {
        await v2.createGoal({ title: title.trim(), targetAmount: value });
      } else {
        // Negative for a withdrawal — the server clamps the balance at zero, so taking
        // out more than is saved empties the goal rather than going negative.
        const signed = mode.kind === 'withdraw' ? -value : value;
        const result = await v2.contributeToGoal(mode.goal.id, signed);
        // Report what actually moved, not what was asked for. These differ exactly when
        // the clamp bit, and echoing the request there would be a lie about the balance.
        if (result.clamped) {
          Alert.alert(
            'Goal emptied',
            `Only ₹${formatINR(Math.abs(result.applied))} was left to take out.`
          );
        }
      }
      close();
      void load();
    } catch (e: unknown) {
      console.error(e);
      const ax = e as { response?: { data?: { error?: string } } };
      // The sheet stays open with the amount still typed; closing it would look like
      // the money moved.
      setFormError(ax.response?.data?.error || 'That did not go through.');
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = (goal: v2.V2Goal) => {
    Alert.alert('Delete goal?', `"${goal.title}" and its saved balance will be removed.`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await v2.deleteGoal(goal.id);
              void load();
            } catch (e) {
              console.error(e);
              Alert.alert('Could not delete', 'That goal is still there. Try again.');
            }
          })();
        },
      },
    ]);
  };

  const modalTitle =
    mode?.kind === 'create'
      ? 'New goal'
      : mode?.kind === 'withdraw'
        ? `Take out of ${mode.goal.title}`
        : mode?.kind === 'add'
          ? `Add to ${mode.goal.title}`
          : '';

  return (
    <View style={{ marginTop: 8 }}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Savings goals</Text>
        <TouchableOpacity
          onPress={() => {
            setMode({ kind: 'create' });
            setFormError(null);
          }}
          style={styles.newButton}
          accessibilityRole="button"
          accessibilityLabel="New savings goal"
        >
          <MaterialIcons name="add" size={18} color={Colors.primary} />
          <Text style={styles.newButtonText}>New</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.sectionNote}>
        Money set aside. Adding to a goal is not a spend, so your budgets do not move.
      </Text>

      {loading ? (
        <ActivityIndicator color={Colors.primary} style={{ marginVertical: 24 }} />
      ) : error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : goals.length === 0 ? (
        <Text style={styles.emptyText}>
          No goals yet. Tap New to start saving for something.
        </Text>
      ) : (
        goals.map((goal) => {
          const target = v2.goalAmount(goal.targetAmount);
          const saved = v2.goalAmount(goal.currentAmount);
          // Guard the divide: a goal with a 0 target would otherwise render NaN%.
          const percent = target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0;
          const left = Math.max(0, target - saved);
          const done = saved >= target && target > 0;
          const due = describeDue(goal.targetDate);

          return (
            <View key={goal.id} style={styles.card}>
              <BlurView intensity={20} tint="dark" style={styles.cardBlur}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.goalTitle}>{goal.title}</Text>
                    <Text style={styles.goalMeta}>
                      {done ? 'Reached 🎉' : `₹${formatINR(left)} to go`}
                      {due ? ` · ${due}` : ''}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => confirmDelete(goal)}
                    style={styles.iconButton}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${goal.title}`}
                  >
                    <MaterialIcons name="delete-outline" size={20} color={Colors.onSurfaceVariant} />
                  </TouchableOpacity>
                </View>

                <View style={styles.statsRow}>
                  <View>
                    <Text style={styles.statLabel}>Saved</Text>
                    <Text style={styles.statValue}>₹{formatINR(saved)}</Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.statLabel}>Target</Text>
                    <Text style={styles.statValue}>₹{formatINR(target)}</Text>
                  </View>
                </View>

                <View style={styles.progressBar}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${percent}%`,
                        backgroundColor: done ? Colors.secondary : Colors.primary,
                      },
                    ]}
                  />
                </View>
                <Text style={styles.percentText}>{percent}%</Text>

                <View style={styles.actionRow}>
                  <TouchableOpacity
                    onPress={() => {
                      setMode({ kind: 'add', goal });
                      setAmount('');
                      setFormError(null);
                    }}
                    style={[styles.actionButton, styles.actionPrimary]}
                    accessibilityRole="button"
                    accessibilityLabel={`Add money to ${goal.title}`}
                  >
                    <MaterialIcons name="savings" size={16} color="white" />
                    <Text style={styles.actionPrimaryText}>Add money</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={saved <= 0}
                    onPress={() => {
                      setMode({ kind: 'withdraw', goal });
                      setAmount('');
                      setFormError(null);
                    }}
                    style={[styles.actionButton, styles.actionGhost, saved <= 0 && { opacity: 0.35 }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Take money out of ${goal.title}`}
                  >
                    <Text style={styles.actionGhostText}>Take out</Text>
                  </TouchableOpacity>
                </View>
              </BlurView>
            </View>
          );
        })
      )}

      <Modal visible={mode != null} transparent animationType="slide" onRequestClose={close}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{modalTitle}</Text>
              <TouchableOpacity onPress={close} style={styles.closeButton}>
                <MaterialIcons name="close" size={24} color={Colors.onSurfaceVariant} />
              </TouchableOpacity>
            </View>

            {mode?.kind === 'create' ? (
              <>
                <Text style={styles.inputLabel}>What for?</Text>
                <TextInput
                  value={title}
                  onChangeText={setTitle}
                  placeholder="New phone"
                  placeholderTextColor={Colors.onSurfaceVariant}
                  style={styles.textInput}
                  autoFocus
                />
              </>
            ) : null}

            <Text style={styles.inputLabel}>
              {mode?.kind === 'create' ? 'Target (₹)' : 'Amount (₹)'}
            </Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={Colors.onSurfaceVariant}
              style={styles.textInput}
              autoFocus={mode?.kind !== 'create'}
            />

            {formError ? <Text style={styles.formError}>{formError}</Text> : null}

            <TouchableOpacity disabled={busy} onPress={submit} style={styles.saveButton}>
              {busy ? (
                <ActivityIndicator color="white" />
              ) : (
                <Text style={styles.saveButtonText}>
                  {mode?.kind === 'create'
                    ? 'Create goal'
                    : mode?.kind === 'withdraw'
                      ? 'Take out'
                      : 'Add money'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  sectionTitle: { fontSize: 20, fontFamily: Fonts.plusExtraBold, color: Colors.onSurface },
  sectionNote: {
    fontSize: 12,
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    marginBottom: 16,
    lineHeight: 17,
  },
  newButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  newButtonText: { fontSize: 13, fontFamily: Fonts.plusBold, color: Colors.primary },
  errorText: { color: Colors.error, fontFamily: Fonts.plus, marginVertical: 20 },
  emptyText: {
    color: Colors.onSurfaceVariant,
    fontFamily: Fonts.plus,
    marginVertical: 20,
    textAlign: 'center',
  },
  card: {
    borderRadius: 32,
    overflow: 'hidden',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.05)',
  },
  cardBlur: { padding: 20 },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 16 },
  goalTitle: { fontSize: 16, fontFamily: Fonts.plusExtraBold, color: Colors.onSurface },
  goalMeta: {
    fontSize: 12,
    fontFamily: Fonts.plus,
    color: Colors.onSurfaceVariant,
    marginTop: 2,
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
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
  statValue: { fontSize: 18, fontFamily: Fonts.spaceBold, color: Colors.onSurface },
  progressBar: {
    height: 8,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 4 },
  percentText: {
    fontSize: 12,
    fontFamily: Fonts.spaceBold,
    color: Colors.onSurfaceVariant,
    marginTop: 6,
    textAlign: 'right',
  },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 16,
  },
  actionPrimary: { flex: 1, backgroundColor: Colors.primary },
  actionPrimaryText: { color: 'white', fontFamily: Fonts.plusBold, fontSize: 14 },
  actionGhost: {
    paddingHorizontal: 18,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  actionGhostText: { color: Colors.onSurface, fontFamily: Fonts.plusBold, fontSize: 14 },
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  modalContent: {
    backgroundColor: '#121212',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    padding: 24,
    paddingBottom: 40,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.1)',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  modalTitle: { fontSize: 20, fontFamily: Fonts.plusExtraBold, color: Colors.onSurface, flex: 1 },
  closeButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.05)',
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
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 16,
    padding: 16,
    fontSize: 20,
    fontFamily: Fonts.spaceBold,
    color: Colors.onSurface,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  formError: { color: Colors.error, fontFamily: Fonts.plus, fontSize: 13, marginBottom: 12 },
  saveButton: {
    backgroundColor: Colors.primary,
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 4,
  },
  saveButtonText: { color: 'white', fontFamily: Fonts.plusBold, fontSize: 16 },
});
