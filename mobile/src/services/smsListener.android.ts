import { Platform } from 'react-native';
import * as TaskManager from 'expo-task-manager';
import * as BackgroundFetch from 'expo-background-fetch';
import * as Notifications from 'expo-notifications';
import type { ParsedBankSms } from '@/src/types/sms';
import { parseSMS } from '@/src/services/smsParser';
import {
  loadAutoSmsEnabled,
  loadPendingQueue,
  loadProcessedIds,
  savePendingQueue,
  toPersistedParsed,
} from '@/src/services/smsStorage';

export const SMS_BACKGROUND_TASK = 'allowanceai_sms_background_poll';

function getSmsAndroid(): {
  list: (
    filter: string,
    fail: (e: string) => void,
    done: (count: number, smsList: string) => void
  ) => void;
} | null {
  if (Platform.OS !== 'android') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-get-sms-android');
    return mod.default ?? mod;
  } catch {
    return null;
  }
}

function listInbox(maxCount: number): Promise<Record<string, unknown>[]> {
  const SmsAndroid = getSmsAndroid();
  if (!SmsAndroid) return Promise.resolve([]);

  const filter = {
    box: 'inbox',
    indexFrom: 0,
    maxCount,
  };

  return new Promise((resolve, reject) => {
    SmsAndroid.list(
      JSON.stringify(filter),
      (fail: string) => reject(new Error(fail)),
      (_count: number, smsList: string) => {
        try {
          const arr = JSON.parse(smsList);
          resolve(Array.isArray(arr) ? arr : []);
        } catch {
          resolve([]);
        }
      }
    );
  });
}

/**
 * How many of the most recent inbox messages a scan reads.
 *
 * BACKGROUND is deliberately small: that scan runs on a timer and on every foreground,
 * so it only has to catch what arrived since the last one. MANUAL is large because a
 * person tapping "Sync now" is asking us to look back -- on a phone with a normal
 * amount of OTP and promo traffic, the 25 newest messages can easily contain no bank
 * SMS at all, which makes a working parser look broken.
 *
 * Widening the window is cheap and cannot create duplicates: every row is checked
 * against processedIds/pendingIds before it is parsed.
 */
export const SCAN_WINDOW_BACKGROUND = 50;
export const SCAN_WINDOW_MANUAL = 300;

/**
 * How far back a message may be dated and still be offered, and how many to offer.
 *
 * The window above is a count of MESSAGES, not a span of time, and on its own it was
 * the wrong control entirely: reading 300 inbox messages on a phone with light SMS
 * traffic reaches back months, so a sync surfaced genuine but ancient transactions and
 * asked the user to confirm spending they did last year. Confirming those would write
 * them into this month's totals and quietly wreck the budget.
 *
 * So age is now the real filter and the count is just an upper bound on how much of the
 * inbox we are willing to read. MAX_RESULTS caps what a single sync offers, because a
 * confirm-one-at-a-time queue of thirty is not a thing anyone works through.
 */
export const SCAN_MAX_AGE_DAYS = 30;
export const SCAN_MAX_RESULTS = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

export async function scanInboxForNewTransactions(
  processedIds: Set<string>,
  pendingIds: Set<string>,
  maxCount: number = SCAN_WINDOW_BACKGROUND,
  maxAgeDays: number = SCAN_MAX_AGE_DAYS,
  maxResults: number = SCAN_MAX_RESULTS
): Promise<ParsedBankSms[]> {
  if (Platform.OS !== 'android') return [];

  const enabled = await loadAutoSmsEnabled();
  if (!enabled) return [];

  let rows: Record<string, unknown>[];
  try {
    rows = await listInbox(maxCount);
  } catch {
    return [];
  }

  const found: ParsedBankSms[] = [];
  const oldestAllowed = Date.now() - maxAgeDays * DAY_MS;

  for (const row of rows) {
    const _id = row._id;
    const body = typeof row.body === 'string' ? row.body : '';
    const address = typeof row.address === 'string' ? row.address : '';
    const date = typeof row.date === 'number' ? row.date : 0;
    const sid = String(_id ?? '');

    if (!sid || processedIds.has(sid) || pendingIds.has(sid)) continue;

    // A message with no usable timestamp is skipped rather than assumed recent: date 0
    // would otherwise sail past the cutoff as 1970 and land in the queue.
    if (!date || date < oldestAllowed) continue;

    const parsed = parseSMS(body, address, sid, date);
    if (parsed) found.push(parsed);
  }

  // Newest first, then capped. The SMS provider usually returns date DESC already, but
  // "usually" is not something to hand the user's budget to -- sort explicitly, or the
  // cap keeps an arbitrary five rather than the latest five.
  found.sort((a, b) => b.date - a.date);
  return found.slice(0, maxResults);
}

async function mergePendingAndMaybeNotify(items: ParsedBankSms[]): Promise<void> {
  if (items.length === 0) return;
  const pending = await loadPendingQueue();
  const existing = new Set(pending.map((p) => p.smsId));
  let changed = false;
  for (const it of items) {
    if (existing.has(it.smsId)) continue;
    existing.add(it.smsId);
    pending.unshift(toPersistedParsed(it));
    changed = true;
  }
  if (changed) await savePendingQueue(pending);
  await notifyNewBankSms(items[0]);
}

TaskManager.defineTask(SMS_BACKGROUND_TASK, async () => {
  try {
    const auto = await loadAutoSmsEnabled();
    if (!auto) return BackgroundFetch.BackgroundFetchResult.NoData;

    const processed = new Set(await loadProcessedIds());
    const pendingQ = await loadPendingQueue();
    const pendingIds = new Set(pendingQ.map((p) => p.smsId));

    const items = await scanInboxForNewTransactions(processed, pendingIds);
    if (items.length === 0) return BackgroundFetch.BackgroundFetchResult.NoData;

    await mergePendingAndMaybeNotify(items);
    return BackgroundFetch.BackgroundFetchResult.NewData;
  } catch {
    return BackgroundFetch.BackgroundFetchResult.Failed;
  }
});

export async function registerSmsBackgroundFetch(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const status = await BackgroundFetch.getStatusAsync();
  if (status === BackgroundFetch.BackgroundFetchStatus.Restricted) return;
  if (status === BackgroundFetch.BackgroundFetchStatus.Denied) return;

  const registered = await TaskManager.isTaskRegisteredAsync(SMS_BACKGROUND_TASK);
  if (registered) return;

  await BackgroundFetch.registerTaskAsync(SMS_BACKGROUND_TASK, {
    minimumInterval: 5 * 60,
    stopOnTerminate: false,
    startOnBoot: true,
  });
}

export async function unregisterSmsBackgroundFetch(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const registered = await TaskManager.isTaskRegisteredAsync(SMS_BACKGROUND_TASK);
  if (registered) {
    await BackgroundFetch.unregisterTaskAsync(SMS_BACKGROUND_TASK);
  }
}

export async function requestNotificationPermissions(): Promise<boolean> {
  const { status: existing } = await Notifications.getPermissionsAsync();
  if (existing === 'granted') return true;
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

export async function notifyNewBankSms(item: ParsedBankSms): Promise<void> {
  await Notifications.setNotificationChannelAsync('sms-auto', {
    name: 'SMS expense detection',
    importance: Notifications.AndroidImportance.HIGH,
  });

  const granted = await requestNotificationPermissions();
  if (!granted) return;

  const symbol = item.type === 'credit' ? '+' : '-';
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'New transaction detected',
      body: `${symbol}₹${item.amount} ${item.merchant} — Tap to review`,
      data: { smsId: item.smsId, type: 'sms-review' },
    },
    trigger: null,
  });
}
