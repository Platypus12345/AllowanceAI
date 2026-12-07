// The v2 API surface — PostgreSQL-backed, the same endpoints the web client uses.
//
// The rest of mobile/src/api/budgetClient.ts still calls v1 Mongoose routes
// (/budget/stats, /expenses, ...). Those stop working the moment MONGO_URI is removed,
// so anything ported to v2 should come through here instead. Each function below maps
// to a route with server-side tests behind it.

import { api, apiBaseUrl } from '@/src/api/http';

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
  /** budget / days in the month — the planned rate, which never moves. */
  planRatePerDay?: number | null;
  /** how far today has gone past its share, positive. 0 when within it. */
  overToday?: number | null;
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
  totals: {
    budgeted: number;
    /**
     * Headroom left across budgets, summed per pot and clamped at zero each.
     *
     * NOT `budgeted - spent`. Category budgets are separate pots: an overspent one
     * contributes 0 rather than a negative that would cancel another's slack, and
     * spend in categories with no budget is not deducted from them at all — it is
     * reported as `unbudgetedSpend`.
     */
    remaining: number;
    /** How far over-budget categories have gone past their caps, as a positive number. */
    overspent: number;
    overBudgetCount: number;
    /** Month spend that no budget covers. */
    unbudgetedSpend: number;
  };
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

/**
 * Delete a transaction. Also removes its assistant embedding server-side, so the
 * assistant stops citing a spend that no longer appears in any total.
 *
 * 404 means it is already gone (or never belonged to this user) — treated as success,
 * because a second tap on a slow connection should not read as a failure.
 */
export async function deleteTransaction(id: string): Promise<void> {
  try {
    await api.delete(`/api/transactions/${id}`);
  } catch (e: any) {
    if (e?.response?.status === 404) return;
    throw e;
  }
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
    /** "Planned ₹323/day · now ₹192/day" — absent if the API predates the plan rate. */
    paceMessage?: string;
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
          // `safeToSpendToday` is clamped at 0 server-side, so a day that went 4,808 over
          // and a day that landed exactly on target both read as "₹0 safe to spend today".
          // When there is an overage, say the overage — it is the number that differs.
          message: h.exhausted
            ? h.message || 'Your budget for this month is gone.'
            : (h.overToday ?? 0) > 0
              ? `₹${Math.round(h.overToday ?? 0)} over today's share.`
              : `₹${Math.round(h.safeToSpendToday)} safe to spend today.`,
          badgeLabel: h.statusLabel,
          projectedLeftover: h.remaining,
          leftoverMessage: `₹${Math.round(h.remaining)} remaining this month, ${h.daysLeft} day${
            h.daysLeft === 1 ? '' : 's'
          } left including today.`,
          // The plan rate beside the adjusted rate. `safeToSpendPerDay` is recomputed from
          // what is left, so a heavy day quietly LOWERS it and the smaller figure is then
          // shown as though it were always the plan. Holding the fixed plan rate next to it
          // makes the cost of that day visible instead of absorbing it. Omitted against an
          // older API with no `planRatePerDay`, rather than comparing against nothing.
          paceMessage:
            h.planRatePerDay && h.planRatePerDay > 0
              ? `Planned ₹${Math.round(h.planRatePerDay)}/day · now ₹${Math.round(
                  h.safeToSpendPerDay,
                )}/day`
              : undefined,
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

// ---- categories ------------------------------------------------------------

export type V2Category = {
  id: string;
  name: string;
  isDefault: boolean;
};

export async function fetchCategoriesFull(): Promise<V2Category[]> {
  const { data } = await api.get<V2Category[]>('/api/categories');
  return Array.isArray(data) ? data : [];
}

// ---- budgets ---------------------------------------------------------------
//
// What the Goals tab calls a "goal" is a per-category monthly LIMIT, which in v2 is a
// budget row, not a `/api/goals` savings goal. The two were easy to confuse and getting
// it wrong would have written savings targets into the budget UI.

export type V2Budget = {
  id: string;
  amount: number | string;
  period: string;
  categoryId: string | null;
  category: { id: string; name: string } | null;
};

export async function fetchBudgets(): Promise<V2Budget[]> {
  const { data } = await api.get<V2Budget[]>('/api/budgets');
  return Array.isArray(data) ? data : [];
}

export async function createBudget(input: {
  categoryId: string | null;
  amount: number;
  period?: string;
}): Promise<V2Budget> {
  const { data } = await api.post('/api/budgets', { period: 'monthly', ...input });
  return data;
}

export async function updateBudget(
  id: string,
  input: { amount?: number; period?: string; categoryId?: string | null }
): Promise<V2Budget> {
  const { data } = await api.put(`/api/budgets/${id}`, input);
  return data;
}

export async function deleteBudget(id: string): Promise<void> {
  await api.delete(`/api/budgets/${id}`);
}

/**
 * Set a category's monthly limit, creating or updating as needed.
 *
 * The screen only knows "this category should cap at N" — it should not have to track
 * whether a budget row already exists, and a blind POST would stack duplicate budgets
 * for the same category, which the dashboard would then sum into a limit nobody set.
 */
export async function setCategoryLimit(
  categoryId: string | null,
  amount: number
): Promise<V2Budget> {
  const existing = (await fetchBudgets()).find(
    (b) => (b.categoryId ?? null) === categoryId && b.period === 'monthly'
  );
  return existing
    ? updateBudget(existing.id, { amount })
    : createBudget({ categoryId, amount });
}

// ---- savings goals ---------------------------------------------------------

// A savings goal: money set aside toward a target, with an optional date to hit it by.
//
// `targetDate`, not `deadline` — this type said `deadline` until it was checked against
// server/routes/goals.js, which returns a Prisma `Goal` row whose column is
// `target_date`/`targetDate`. Nothing read the field, so the mismatch never showed up as
// a bug; it would have read `undefined` the first time a screen tried to show the date.
//
// Amounts arrive as strings, not numbers: they are PostgreSQL `numeric`, and the driver
// hands those over as strings so no cent is lost to a float. Call `goalAmount` on them
// rather than trusting arithmetic on the raw value.
export type V2Goal = {
  id: string;
  title: string;
  targetAmount: number | string;
  currentAmount: number | string;
  targetDate: string | null;
};

/** Coerce a `numeric` field to a number, treating anything unparseable as 0. */
export function goalAmount(value: number | string | null | undefined): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export async function fetchGoals(): Promise<V2Goal[]> {
  const { data } = await api.get<V2Goal[]>('/api/goals');
  return Array.isArray(data) ? data : [];
}

export async function createGoal(input: {
  title: string;
  targetAmount: number;
  currentAmount?: number;
  targetDate?: string | null;
}): Promise<V2Goal> {
  const { data } = await api.post<V2Goal>('/api/goals', input);
  return data;
}

export async function updateGoal(
  id: string,
  input: { title?: string; targetAmount?: number; currentAmount?: number; targetDate?: string | null }
): Promise<V2Goal> {
  const { data } = await api.put<V2Goal>(`/api/goals/${id}`, input);
  return data;
}

export async function deleteGoal(id: string): Promise<void> {
  await api.delete(`/api/goals/${id}`);
}

/**
 * Move money into (positive) or out of (negative) a goal's saved balance.
 *
 * Deliberately NOT a transaction. Putting 500 aside for a phone is not spending 500, and
 * the server does not write a transaction row for it either — if it did, every
 * contribution would inflate the month's spend and the budget meters would move for
 * money the user still has.
 *
 * The server adds the delta in SQL and clamps the result at zero, so two contributions
 * racing cannot lose one, and taking out more than is saved empties the goal instead of
 * going negative. `applied` is the movement that actually happened and `clamped` says the
 * request was trimmed, which is what the UI should report rather than echoing the amount
 * it asked for.
 */
export async function contributeToGoal(
  id: string,
  amount: number
): Promise<V2Goal & { applied: number; clamped: boolean }> {
  const { data } = await api.post<V2Goal & { applied: number; clamped: boolean }>(
    `/api/goals/${id}/contribute`,
    { amount }
  );
  return data;
}

// ---- recurring charges -----------------------------------------------------

/** One charge the server believes repeats, detected from transaction history. */
export type RecurringCharge = {
  label: string;
  merchant: string;
  categoryName: string | null;
  typicalAmount: number;
  monthlyCost: number;
  periodDays: number;
  /** "every month", "every 2 weeks", ... — the server's own wording for the cycle. */
  cadence: string;
  occurrences: number;
  firstSeen: string;
  lastSeen: string;
  nextDue: string;
  /** Negative once the charge is overdue, which may mean it lapsed. */
  daysUntilNext: number;
  transactionIds: string[];
};

export type RecurringResponse = {
  charges: RecurringCharge[];
  monthlyTotal: number;
  windowStart: string;
  transactionsConsidered: number;
};

/**
 * Subscriptions and other repeating debits, inferred from what has already been ingested.
 *
 * `transactionsConsidered` is returned so an empty list can be explained honestly:
 * "nothing repeats yet" and "there is not enough history to tell" are different answers,
 * and only one of them means the user is paying for nothing.
 */
export async function fetchRecurring(): Promise<RecurringResponse> {
  const { data } = await api.get<RecurringResponse>('/api/transactions/recurring');
  return {
    charges: Array.isArray(data?.charges) ? data.charges : [],
    monthlyTotal: Number(data?.monthlyTotal) || 0,
    windowStart: data?.windowStart ?? '',
    transactionsConsidered: Number(data?.transactionsConsidered) || 0,
  };
}

// ---- assistant -------------------------------------------------------------

export type AssistantCitation = {
  text: string;
  source_id?: string | null;
  found_by?: string | null;
};

export type AssistantAnswer = {
  answer: string;
  citations?: AssistantCitation[];
  ungrounded_numbers?: (string | number)[];
  indexed_count?: number;
};

/**
 * Whether the server has an assistant, and if not, WHICH not.
 *
 * This used to return a plain boolean with `catch { return false }`, which collapsed two
 * completely different situations into one: "the server told me there is no assistant"
 * and "I could not reach the server to ask". They need opposite handling. The first is
 * permanent until someone sets an env var, and disabling the input is right. The second
 * is usually a free-tier instance asleep -- the API takes 20s+ on its first request
 * after idling, against a 30s client timeout -- and disabling the input there is the
 * worst possible response: the screen latches to "Unavailable" and the user can never
 * send the question that would have shown them the real error.
 *
 * So: 'unreachable' is its own state, it carries the reason, and the caller lets the
 * user try anyway.
 */
export type AssistantStatus =
  | { state: 'configured' }
  | { state: 'unconfigured' }
  | { state: 'unreachable'; reason: string };

export async function assistantStatus(): Promise<AssistantStatus> {
  try {
    const { data } = await api.get<{ configured: boolean }>('/api/assistant/status');
    return data?.configured ? { state: 'configured' } : { state: 'unconfigured' };
  } catch (e: unknown) {
    const ax = e as { code?: string; response?: { status?: number } };
    const status = ax.response?.status;
    if (status === 401) return { state: 'unreachable', reason: 'Your session expired — sign in again.' };
    if (ax.code === 'ECONNABORTED' || ax.code === 'ETIMEDOUT') {
      return {
        state: 'unreachable',
        reason: 'The server was still waking up. Tap to retry.',
      };
    }
    if (status) return { state: 'unreachable', reason: `The server returned ${status}. Tap to retry.` };
    return { state: 'unreachable', reason: 'Could not reach the server. Tap to retry.' };
  }
}

export async function assistantAsk(question: string): Promise<AssistantAnswer> {
  const { data } = await api.post<AssistantAnswer>('/api/assistant/ask', { question });
  return data;
}

// ---- shareable month reports -----------------------------------------------

/**
 * A link that shows one month's spending to someone with no account.
 *
 * `token` is present ONLY in the response that creates the link. The server stores a
 * SHA-256 of it and nothing else, so there is no endpoint that can return it again —
 * a link not kept at creation time is unrecoverable and has to be replaced.
 */
export type V2ShareLink = {
  id: string;
  month: string;
  detail: 'summary' | 'full';
  expiresAt: string;
  revokedAt: string | null;
  viewCount: number;
  lastViewedAt: string | null;
  createdAt: string;
};

export async function listShareLinks(): Promise<V2ShareLink[]> {
  const { data } = await api.get<V2ShareLink[]>('/api/share');
  return Array.isArray(data) ? data : [];
}

export async function createShareLink(input: {
  month: string;
  detail?: 'summary' | 'full';
  ttlDays?: number;
}): Promise<V2ShareLink & { token: string }> {
  const { data } = await api.post<V2ShareLink & { token: string }>('/api/share', input);
  return data;
}

export async function revokeShareLink(id: string): Promise<void> {
  await api.delete(`/api/share/${id}`);
}

/**
 * The URL to hand to someone else.
 *
 * Built from the WEB origin, not the API's: the recipient opens this in a browser, and
 * the API host serves no such page. `EXPO_PUBLIC_WEB_URL` is inlined at build time like
 * every other EXPO_PUBLIC_* value, so a wrong value here ships in the APK.
 */
export function shareUrlFor(token: string): string {
  const base = (process.env.EXPO_PUBLIC_WEB_URL || '').replace(/\/+$/, '');
  return `${base}/shared/${token}`;
}

/** The current month as YYYY-MM, in the device's own timezone. */
export function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// ---- Google sign-in --------------------------------------------------------

/**
 * Where to send the system browser to begin Google sign-in.
 *
 * `client=mobile` is what makes the server finish the flow by redirecting to the app's
 * own scheme instead of the web client. The server records that choice against the
 * OAuth state nonce rather than trusting it again at the callback, so this parameter
 * cannot be used to redirect a credential somewhere else.
 */
export function googleAuthStartUrl(): string {
  return `${apiBaseUrl.replace(/\/+$/, '')}/api/auth/google?client=mobile`;
}

/**
 * Trade the one-time code from the deep link for a real session.
 *
 * The code is single-use and expires in two minutes; see server/services/authCodeStore.js
 * for why the token itself is not in the redirect.
 */
export async function exchangeGoogleCode(code: string): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>('/api/auth/google/exchange', { code });
  return data;
}
