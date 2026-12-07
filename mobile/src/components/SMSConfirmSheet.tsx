import { useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  StyleSheet,
  Dimensions,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Building2, X } from 'lucide-react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { ParsedBankSms } from '@/src/types/sms';
import type { ExpenseCategory } from '@/src/api/budgetClient';
import { formatINRDecimal } from '@/src/lib/formatINR';
import { formatDateTime, formatRelativeDay, formatTime } from '@/src/lib/formatDate';
import { Colors, Fonts, Type, Space, Brutal, Wash } from '@/constants/theme';

const { height: SCREEN_H } = Dimensions.get('window');
const SHEET_HEIGHT = Math.round(SCREEN_H * 0.7);

const CATEGORIES: ExpenseCategory[] = [
  'Food',
  'Transport',
  'Shopping',
  'Entertainment',
  'Health',
  'Other',
];

type Props = {
  visible: boolean;
  parsed: ParsedBankSms | null;
  onClose: () => void;
  onIgnore: () => void;
  onAddExpense: (payload: {
    category: ExpenseCategory;
    description: string;
  }) => Promise<void>;
  onUpdateAllowance: (payload: { description: string }) => Promise<void>;
};

export function SMSConfirmSheet({
  visible,
  parsed,
  onClose,
  onIgnore,
  onAddExpense,
  onUpdateAllowance,
}: Props) {
  const [category, setCategory] = useState<ExpenseCategory>('Other');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (parsed) {
      setCategory(parsed.suggestedCategory as ExpenseCategory);
      setDescription(parsed.merchant);
    }
  }, [parsed]);

  if (!parsed) return null;

  const fmt = formatINRDecimal(parsed.amount);

  // When it happened, from the SMS's own timestamp. Shown because a queued message is
  // not necessarily a recent one, and confirming a months-old transaction writes it
  // into THIS month's totals -- the date is the only thing that tells the user before
  // they tap, rather than after.
  const whenRelative = `${formatRelativeDay(parsed.date)}${formatTime(parsed.date) ? ` at ${formatTime(parsed.date)}` : ''}`;
  const whenExact = formatDateTime(parsed.date);

  const subline = parsed.upiId
    ? `via UPI · ${parsed.upiId}`
    : parsed.bankName
      ? `${parsed.bankName}${parsed.last4 ? ` · ···${parsed.last4}` : ''}`
      : parsed.sender;

  // The label is always ink: these fills are the bright `*Container` values, and the
  // darker `error`/`secondary`/`tertiary` siblings are text colours for PAPER, not for
  // sitting on top of their own accent.
  const badgeFill =
    parsed.type === 'debit'
      ? Colors.errorContainer
      : parsed.type === 'credit'
        ? Colors.secondaryContainer
        : Colors.tertiaryContainer;
  const badgeLabel =
    parsed.type === 'debit' ? 'DEBIT' : parsed.type === 'credit' ? 'CREDIT' : 'REFUND';

  const primaryAction = async () => {
    setBusy(true);
    try {
      if (parsed.type === 'credit') {
        await onUpdateAllowance({ description });
      } else {
        await onAddExpense({ category, description });
      }
    } finally {
      setBusy(false);
    }
  };

  const isSpend = parsed.type === 'debit' || parsed.type === 'refund';

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}>
        <View style={[styles.sheet, { height: SHEET_HEIGHT }]}>
          <View style={styles.grabberRow}>
            <View style={styles.grabber} />
          </View>

          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.headerIcon}>
                <Building2 color={Colors.onSurface} size={22} />
              </View>
              <Text style={styles.headerTitle}>New Transaction Detected</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={12} style={styles.closeBtn}>
              <X color={Colors.onSurface} size={22} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <View style={styles.amountBlock}>
              <Text style={styles.amount}>₹{fmt}</Text>
              <View style={[styles.badge, { backgroundColor: badgeFill }]}>
                <Text style={styles.badgeText}>{badgeLabel}</Text>
              </View>
              <Text style={styles.merchant}>{parsed.merchant}</Text>
              <Text style={styles.subline}>{subline}</Text>
              <View style={styles.whenRow}>
                <MaterialIcons name="schedule" size={14} color={Colors.onSurface} />
                <Text style={styles.whenText}>{whenRelative}</Text>
              </View>
              {whenRelative.startsWith('Today') || whenRelative.startsWith('Yesterday') ? null : (
                <Text style={styles.whenExact}>{whenExact}</Text>
              )}
            </View>

            {isSpend && (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>CATEGORY</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chipRow}>
                  {CATEGORIES.map((c) => {
                    const selected = c === category;
                    return (
                      <TouchableOpacity
                        key={c}
                        onPress={() => setCategory(c)}
                        activeOpacity={0.85}
                        style={[styles.chip, selected ? styles.chipOn : styles.chipOff]}>
                        <Text style={selected ? styles.chipTextOn : styles.chipTextOff}>{c}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>DESCRIPTION</Text>
              <TextInput
                value={description}
                onChangeText={setDescription}
                placeholder="Add a note..."
                placeholderTextColor={Colors.onSurfaceVariant}
                multiline
                style={styles.input}
              />
            </View>

            <TouchableOpacity
              disabled={busy}
              onPress={primaryAction}
              activeOpacity={0.9}
              style={[
                styles.primaryBtn,
                {
                  backgroundColor:
                    parsed.type === 'credit' ? Colors.secondaryContainer : Colors.primaryContainer,
                },
                busy && styles.btnBusy,
              ]}>
              <Text style={styles.primaryBtnText}>
                {parsed.type === 'credit'
                  ? busy
                    ? 'Updating…'
                    : 'Update Allowance'
                  : busy
                    ? 'Saving…'
                    : 'Add to Expenses'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={onIgnore} style={styles.ignoreBtn}>
              <Text style={styles.ignoreText}>Ignore</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(13,13,13,0.45)',
  },
  sheet: {
    backgroundColor: Colors.background,
    borderTopWidth: Brutal.borderWidth,
    borderColor: Colors.outline,
    overflow: 'hidden',
  },
  grabberRow: { alignItems: 'center', paddingTop: 12, paddingBottom: 8 },
  grabber: { width: 40, height: 4, backgroundColor: Wash.medium },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.container,
    paddingBottom: Space.cardGap,
    borderBottomWidth: Brutal.borderWidth,
    borderBottomColor: Colors.outline,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: Space.gutter, flex: 1 },
  headerIcon: {
    width: 40,
    height: 40,
    backgroundColor: Wash.soft,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: Brutal.borderWidth,
    borderColor: Colors.outline,
  },
  headerTitle: {
    flex: 1,
    color: Colors.onSurface,
    fontFamily: Fonts.plusBold,
    fontSize: 16,
  },
  closeBtn: { padding: 4 },

  body: { flex: 1 },
  bodyContent: { paddingHorizontal: Space.container, paddingBottom: Space.stackLoose },

  amountBlock: { alignItems: 'center', paddingVertical: 24 },
  amount: {
    color: Colors.onSurface,
    fontFamily: Fonts.display,
    fontSize: 36,
    lineHeight: 42,
  },
  badge: {
    marginTop: Space.gutter,
    paddingHorizontal: Space.gutter,
    paddingVertical: 4,
    borderWidth: Brutal.borderWidth,
    borderColor: Colors.outline,
  },
  badgeText: {
    color: Colors.onSurface,
    fontFamily: Fonts.plusBold,
    ...Type.labelCaps,
  },
  merchant: {
    color: Colors.onSurface,
    fontFamily: Fonts.plusSemiBold,
    fontSize: 18,
    marginTop: Space.cardGap,
    textAlign: 'center',
  },
  subline: {
    color: Colors.onSurfaceVariant,
    fontFamily: Fonts.plus,
    fontSize: 12,
    marginTop: Space.stackTight,
    textAlign: 'center',
  },

  whenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: Space.gutter,
    paddingHorizontal: Space.gutter,
    paddingVertical: 4,
    backgroundColor: Wash.soft,
    borderWidth: 1,
    borderColor: Colors.outline,
  },
  whenText: {
    color: Colors.onSurface,
    fontFamily: Fonts.plusBold,
    fontSize: 12,
  },
  whenExact: {
    color: Colors.onSurfaceVariant,
    fontFamily: Fonts.plus,
    fontSize: 11,
    marginTop: Space.stackTight,
  },

  field: { marginBottom: 20 },
  fieldLabel: {
    color: Colors.onSurfaceVariant,
    fontFamily: Fonts.plusBold,
    marginBottom: 8,
    ...Type.labelCaps,
  },
  chipRow: { gap: 10, paddingRight: 24 },
  chip: {
    paddingHorizontal: Space.cardGap,
    paddingVertical: 8,
    borderColor: Colors.outline,
  },
  chipOn: { backgroundColor: Colors.primaryContainer, borderWidth: Brutal.borderWidth },
  chipOff: { backgroundColor: Wash.subtle, borderWidth: 1 },
  chipTextOn: {
    color: Colors.onPrimaryContainer,
    fontFamily: Fonts.plusBold,
    fontSize: 14,
  },
  chipTextOff: {
    color: Colors.onSurfaceVariant,
    fontFamily: Fonts.plusMedium,
    fontSize: 14,
  },

  input: {
    backgroundColor: Colors.surfaceContainer,
    borderWidth: Brutal.borderWidth,
    borderColor: Colors.outline,
    paddingHorizontal: Space.cardGap,
    paddingVertical: Space.gutter,
    color: Colors.onSurface,
    fontFamily: Fonts.plus,
    fontSize: 15,
    minHeight: 80,
    textAlignVertical: 'top',
  },

  primaryBtn: {
    paddingVertical: Space.cardGap,
    alignItems: 'center',
    borderWidth: Brutal.borderWidth,
    borderColor: Colors.outline,
    marginBottom: Space.gutter,
  },
  btnBusy: { opacity: 0.6 },
  primaryBtnText: {
    color: Colors.onPrimaryContainer,
    fontFamily: Fonts.plusBold,
    fontSize: 16,
  },
  ignoreBtn: { paddingVertical: Space.cardGap, alignItems: 'center' },
  ignoreText: {
    color: Colors.onSurfaceVariant,
    fontFamily: Fonts.plusMedium,
    fontSize: 15,
  },
});
