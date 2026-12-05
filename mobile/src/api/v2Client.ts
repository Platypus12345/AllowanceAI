// The v2 API surface — PostgreSQL-backed, the same endpoints the web client uses.
//
// The rest of mobile/src/api/budgetClient.ts still calls v1 Mongoose routes
// (/budget/stats, /expenses, ...). Those stop working the moment MONGO_URI is removed,
// so anything ported to v2 should come through here instead. Each function below maps
// to a route with server-side tests behind it.

import { api } from '@/src/api/http';

export type V2User = {
  id: string;
  email: string;
  allowance: number | null;
  monthlyAllowance: number | null;
};

export type AuthResponse = { token: string; user: V2User };

export type SpendingHealth = {
  basis: 'allowance' | 'budgets' | null;
  budget: number | null;
  safeToSpendToday: number;
  safeToSpendPerDay: number;
  safetyScore: number;
  status: string;
  statusLabel: string;
  daysLeft: number;
  remaining: number;
  spentToday: number;
  avgDailySpend: number;
  exhausted: boolean;
  message?: string;
};

export type DashboardSummary = {
  generatedAt: string;
  spend: { month: number; today: number; transactionCount: number };
  health: SpendingHealth | null;
  budgets: {
    id: string;
    categoryName: string;
    amount: number;
    spent: number;
    remaining: number;
    percentUsed: number;
    overBudget: boolean;
  }[];
  totals: { budgeted: number; remaining: number };
  goals: {
    id: string;
    title: string;
    targetAmount: number;
    currentAmount: number;
    percent: number;
  }[];
  recentTransactions: {
    id: string;
    amount: number;
    merchant: string | null;
    source: string;
    categoryName: string | null;
    occurredAt: string;
  }[];
};

export type CalendarDay = {
  date: string;
  spent: number;
  received: number;
  transactions: number;
  level: 'none' | 'within' | 'over' | 'far';
  topCategory: { name: string; spent: number } | null;
  biggestExpense: { merchant: string | null; amount: number; categoryName: string | null } | null;
};

export type CalendarResponse = {
  month: { month: number; year: number; daysInMonth: number; isCurrentMonth: boolean; today: string | null };
  baseline: { dailyPace: number; monthMoney: number; basis: string | null; descriptive: boolean };
  totals: { spent: number; transactions: number; maxDaySpend: number; daysWithSpend: number; busiestDay: string | null };
  days: CalendarDay[];
};

export type V2Transaction = {
  id: string;
  amount: number;
  merchant: string | null;
  source: string;
  occurredAt: string;
  isDuplicateFlag: boolean;
  categoryName?: string | null;
};

// ---- auth ------------------------------------------------------------------

export async function login(email: string, password: string): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>('/api/auth/login', { email, password });
  return data;
}

export async function register(email: string, password: string): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>('/api/auth/register', { email, password });
  return data;
}

export async function me(): Promise<V2User> {
  const { data } = await api.get<V2User>('/api/auth/me');
  return data;
}

export async function setAllowance(allowance: number): Promise<void> {
  await api.put('/api/auth/me/allowance', { allowance });
}

// ---- data ------------------------------------------------------------------

/** `fresh` bypasses the 60s server cache — use it right after a write. */
export async function fetchDashboard(fresh = false): Promise<DashboardSummary> {
  const { data } = await api.get<DashboardSummary>(
    `/api/dashboard/summary${fresh ? '?fresh=1' : ''}`
  );
  return data;
}

export async function fetchCalendar(month: number, year: number): Promise<CalendarResponse> {
  const { data } = await api.get<CalendarResponse>('/api/dashboard/calendar', {
    params: { month, year },
  });
  return data;
}

export async function fetchTransactions(): Promise<V2Transaction[]> {
  const { data } = await api.get<V2Transaction[]>('/api/transactions');
  return Array.isArray(data) ? data : [];
}

/**
 * Record a spend by hand.
 *
 * `direction` follows the parser convention the whole v2 stack shares: a debit is
 * stored POSITIVE and a credit negative, so spend sums stay comparable across
 * sms / setu_aa / manual. Sending a negative amount for a spend would quietly
 * subtract it from the month instead.
 */
export async function createTransaction(input: {
  amount: number;
  merchant?: string | null;
  categoryId?: string | null;
  occurredAt?: string;
  direction?: 'debit' | 'credit';
}): Promise<{ transaction: V2Transaction; duplicateOf?: string | null }> {
  const { data } = await api.post('/api/transactions', {
    direction: 'debit',
    ...input,
  });
  return data;
}

export async function fetchCategories(): Promise<{ id: string; name: string }[]> {
  try {
    const { data } = await api.get<{ id: string; name: string }[]>('/api/categories');
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

// ---- v1-shaped adapter -----------------------------------------------------

/**
 * The v2 dashboard summary, reshaped into the `BudgetStats` the existing screens
 * render.
 *
 * An adapter rather than a rewrite of every screen: the figures move to PostgreSQL
 * now, and the JSX can follow at its own pace. The v2 server is the only thing doing
 * arithmetic here — `health` is computed by server/services/spendingHealth.js and the
 * same block drives the web dashboard, so the phone and the browser cannot disagree
 * about what is safe to spend.
 *
 * `spentToday` is carried separately because v1's `spentAmount` was the MONTH total
 * while the home screen's greeting printed it as "spent today".
 */
export type V1ShapedStats = {
  totalAllowance: number;
  spentAmount: number;
  spentToday: number;
  remainingBalance: number;
  dailyLimit: number;
  daysLeftInMonth: number;
  chartData: { name: string; value: number }[];
  survival?: {
    safetyScore: number;
    status: 'safe' | 'tight' | 'danger';
    message: string;
    badgeLabel: string;
    projectedLeftover: number;
    leftoverMessage: string;
    ringColor: string;
    dailyLimit: number;
  };
};

const RING = {
  safe: '#2EC4B6',
  tight: '#FFD23F',
  danger: '#FF5C5C',
};

export function toV1Shape(s: DashboardSummary): V1ShapedStats {
  const h = s.health;

  // v1's survival badge has three states; v2's status has four (it adds `moderate`).
  // Folding moderate into safe rather than tight: moderate means on pace, and
  // colouring an on-pace day amber would be a warning the user has not earned.
  const status: 'safe' | 'tight' | 'danger' =
    h?.status === 'danger' ? 'danger' : h?.status === 'tight' ? 'tight' : 'safe';

  return {
    totalAllowance: h?.budget ?? s.totals.budgeted ?? 0,
    spentAmount: s.spend.month,
    spentToday: s.spend.today,
    remainingBalance: h?.remaining ?? s.totals.remaining ?? 0,
    dailyLimit: h?.safeToSpendPerDay ?? 0,
    daysLeftInMonth: h?.daysLeft ?? 0,
    chartData: s.budgets.map((b) => ({ name: b.categoryName, value: b.spent })),
    // No basis means nobody has said what there is to spend. v1 would have shown a
    // confident 0% here; omitting `survival` lets the screen fall back to its neutral
    // copy instead of scoring a month against a figure nobody provided.
    survival: h && h.basis
      ? {
          safetyScore: h.safetyScore,
          status,
          message: h.exhausted
            ? h.message || 'Your budget for this month is gone.'
            : `₹${Math.round(h.safeToSpendToday)} safe to spend today.`,
          badgeLabel: h.statusLabel,
          projectedLeftover: h.remaining,
          leftoverMessage: `₹${Math.round(h.remaining)} remaining this month, ${h.daysLeft} day${
            h.daysLeft === 1 ? '' : 's'
          } left.`,
          ringColor: RING[status],
          dailyLimit: h.safeToSpendPerDay,
        }
      : undefined,
  };
}

/** One call for the home screen: v2 figures in the shape the screen already renders. */
export async function fetchV1ShapedStats(fresh = false): Promise<V1ShapedStats> {
  return toV1Shape(await fetchDashboard(fresh));
}
