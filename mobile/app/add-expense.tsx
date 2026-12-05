// Manual entry, backed by POST /api/transactions.
//
// Categories are fetched, not hardcoded. v1 had a six-value enum and sent the category
// as a STRING; v2 stores a categoryId foreign key, so sending "Food" would either be
// rejected or silently dropped — the expense would save with no category and quietly
// stop counting against that category's budget.
//
// v2 has no 409-duplicate handshake. ingestService records the row and marks it
// `isDuplicateFlag` when it looks like one already in the ledger; aggregates then skip
// it. So there is no "Add anyway" prompt to answer: the save always succeeds, and this
// screen says when the server thought it was a repeat rather than pretending it did not.

import { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { BlurView } from 'expo-blur';
import { X } from 'lucide-react-native';
import * as v2 from '@/src/api/v2Client';
import type { V2Category } from '@/src/api/v2Client';
import { validateExpense } from '@/src/utils/validation';
import { useToast } from '@/src/context/ToastContext';
import * as Haptics from 'expo-haptics';

export default function AddExpenseModal() {
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [amount, setAmount] = useState('');
  const [categories, setCategories] = useState<V2Category[]>([]);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // A failed category fetch must not block the entry. categoryId stays null and the
  // transaction saves uncategorised, which is a real state the server accepts — losing
  // the amount because a category list did not load would be the worse outcome.
  useEffect(() => {
    let alive = true;
    v2.fetchCategoriesFull()
      .then((rows) => {
        if (alive) setCategories(rows);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const categoryName =
    categories.find((c) => c.id === categoryId)?.name ?? '';

  const saveExpense = async (n: number, desc: string) => {
    const res = await v2.createTransaction({
      amount: n,
      merchant: desc,
      categoryId,
      direction: 'debit',
    });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    // The server flags repeats rather than refusing them. Saying so beats a plain
    // success message when the figure is about to be left out of the month's total.
    toast({
      message: res?.duplicateOf
        ? 'Saved, but it matches one already recorded — not counted twice.'
        : 'Expense added! ✅',
      type: 'success',
    });
    router.back();
  };

  const onSubmit = async () => {
    const n = parseFloat(amount.replace(/,/g, ''));
    const desc = description.trim() || categoryName || 'Expense';
    // The validator wants a non-empty category; uncategorised is legitimate in v2, so
    // it is given the resolved description instead of being failed on a missing name.
    const { isValid, errors: vErr } = validateExpense(n, categoryName || 'Uncategorised', desc);
    if (!isValid) {
      setErrors(vErr);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      await saveExpense(n, desc);
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { error?: string; message?: string } } };
      // v2 routes report failures as { error }; the v1 ones used { message }. Both are
      // read so a server-sent reason is never swallowed into a generic string.
      const msg =
        ax.response?.data?.error || ax.response?.data?.message || 'Could not save expense.';
      toast({ message: msg, type: 'error' });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      className="flex-1 bg-[#050d1a]"
      style={{ paddingBottom: insets.bottom }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1">
        <View className="flex-row items-center justify-between px-4 py-3 border-b border-white/10">
          <Text className="text-white text-xl font-bold">Add expense</Text>
          <TouchableOpacity onPress={() => router.back()} hitSlop={12}>
            <X color="#94a3b8" size={26} />
          </TouchableOpacity>
        </View>

        <ScrollView
          className="flex-1 px-4 pt-4"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
          <Text className="text-slate-400 text-xs uppercase tracking-widest mb-2">Amount (₹)</Text>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor="#64748b"
            className={`bg-white/5 border rounded-2xl px-4 py-3 text-white text-lg ${
              errors.amount ? 'border-red-400 mb-1' : 'border-white/10 mb-6'
            }`}
          />
          {/* validateExpense already produced these; before this they were computed,
              stored and never rendered, so a rejected amount just did nothing. */}
          {errors.amount ? (
            <Text className="text-red-400 text-xs mb-5">{errors.amount}</Text>
          ) : null}

          <Text className="text-slate-400 text-xs uppercase tracking-widest mb-2">Category</Text>
          <View className="flex-row flex-wrap gap-2 mb-6">
            {categories.map((c) => (
              <TouchableOpacity
                key={c.id}
                onPress={() => setCategoryId(categoryId === c.id ? null : c.id)}
                className={`px-4 py-2 rounded-full border ${
                  categoryId === c.id
                    ? 'bg-sky-500/30 border-sky-400'
                    : 'bg-white/5 border-white/10'
                }`}>
                <Text
                  className={categoryId === c.id ? 'text-white font-bold' : 'text-slate-400 font-medium'}>
                  {c.name}
                </Text>
              </TouchableOpacity>
            ))}
            {categories.length === 0 && (
              <Text className="text-slate-500 text-sm">
                No categories available — this will save uncategorised.
              </Text>
            )}
          </View>

          <Text className="text-slate-400 text-xs uppercase tracking-widest mb-2">Description</Text>
          <TextInput
            value={description}
            onChangeText={setDescription}
            placeholder="What was this for?"
            placeholderTextColor="#64748b"
            className={`bg-white/5 border rounded-2xl px-4 py-3 text-white min-h-[88px] ${
              errors.description ? 'border-red-400 mb-1' : 'border-white/10 mb-8'
            }`}
            multiline
          />
          {errors.description ? (
            <Text className="text-red-400 text-xs mb-7">{errors.description}</Text>
          ) : null}

          <TouchableOpacity
            disabled={saving}
            onPress={() => void onSubmit()}
            activeOpacity={0.9}
            className="rounded-2xl overflow-hidden">
            <BlurView
              intensity={25}
              tint="dark"
              className="bg-sky-500 py-4 items-center rounded-2xl border border-sky-400/40">
              {saving ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text className="text-white font-bold text-base">Save expense</Text>
              )}
            </BlurView>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
