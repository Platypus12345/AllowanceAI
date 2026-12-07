import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, Platform, Alert, Linking } from 'react-native';
import * as Notifications from 'expo-notifications';
import { SMSConfirmSheet } from '@/src/components/SMSConfirmSheet';
import * as ingestClient from '@/src/api/ingestClient';
import * as v2 from '@/src/api/v2Client';
import type { ExpenseCategory } from '@/src/api/budgetClient';
import type { ParsedBankSms, SmsLogEntry } from '@/src/types/sms';
import {
  mergeParsedFromPersisted,
  toPersistedParsed,
  loadAutoSmsEnabled,
  loadPendingQueue,
  loadProcessedIds,
  loadSmsLog,
  saveAutoSmsEnabled,
  savePendingQueue,
  saveProcessedIds,
  saveSmsLog,
} from '@/src/services/smsStorage';
import {
  scanInboxForNewTransactions,
  SCAN_WINDOW_MANUAL,
  registerSmsBackgroundFetch,
  unregisterSmsBackgroundFetch,
  notifyNewBankSms,
  requestNotificationPermissions,
} from '@/src/services/smsListener';
import { checkSmsPermission, requestSmsPermissions } from '@/src/services/smsPermissions';

type SMSContextValue = {
  autoSmsEnabled: boolean;
  setAutoSmsEnabled: (v: boolean) => Promise<void>;
  smsPermissionGranted: boolean;
  refreshSmsPermission: () => Promise<void>;
  requestSmsAccess: () => Promise<boolean>;
  openAppSettings: () => void;
  pendingSMS: ParsedBankSms[];
  smsLog: SmsLogEntry[];
  openConfirmForSmsId: (smsId: string) => void;
  reloadFromStorage: () => Promise<void>;
  /**
   * Scan the inbox now and report what was found.
   *
   * Exposed so the Sync button on the SMS screen can do the real thing. It was not
   * exported before, so that screen had a `setTimeout(2000)` that then claimed "Last 5
   * transaction SMS successfully parsed and categorized" — a fixed string, printed
   * whether or not a single message had been read.
   *
   * The result distinguishes the reasons nothing happened, because "no new messages"
   * and "I was never allowed to look" need different answers from the user.
   */
  runScan: () => Promise<ScanOutcome>;
};

export type ScanOutcome =
  | { status: 'unsupported' }
  | { status: 'disabled' }
  | { status: 'no-permission' }
  | { status: 'ok'; found: number };

const SMSContext = createContext<SMSContextValue | null>(null);

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/**
 * The server's own message, not axios's.
 *
 * `e.message` on an axios error is "Request failed with status code 422", which names
 * the number and hides the reason. The API sends `{ error: "..." }` and for ingest that
 * string is the whole diagnosis -- "SMS is not a parsable bank or UPI transaction"
 * tells you the SERVER could not parse what the phone could, which is a version skew
 * between the two parsers and nothing the user can fix by retrying.
 */
function serverMessage(e: unknown, fallback: string): string {
  const ax = e as { response?: { status?: number; data?: { error?: string } }; message?: string };
  const fromServer = ax?.response?.data?.error;
  if (fromServer) {
    return ax.response?.status === 422
      ? `${fromServer}\n\nThe phone read this message but the server could not. The server is probably running an older build of the parser.`
      : fromServer;
  }
  return ax?.message || fallback;
}

export function SMSProvider({ children }: { children: React.ReactNode }) {
  const [autoSmsEnabled, setAutoState] = useState(true);
  const [smsPermissionGranted, setSmsPermissionGranted] = useState(false);
  const [pendingPersisted, setPendingPersisted] = useState<ParsedBankSms[]>([]);
  const [smsLog, setSmsLog] = useState<SmsLogEntry[]>([]);
  const [sheetItem, setSheetItem] = useState<ParsedBankSms | null>(null);
  const appState = useRef(AppState.currentState);

  const pendingSMS = useMemo(
    () => pendingPersisted.map((p) => mergeParsedFromPersisted(p)),
    [pendingPersisted]
  );

  const reloadFromStorage = useCallback(async () => {
    const [pend, log, auto] = await Promise.all([
      loadPendingQueue(),
      loadSmsLog(),
      loadAutoSmsEnabled(),
    ]);
    setPendingPersisted(pend);
    let mergedLog = [...log];
    const logIds = new Set(mergedLog.map((l) => l.id));
    for (const p of pend) {
      if (!logIds.has(p.smsId)) {
        logIds.add(p.smsId);
        mergedLog = [
          {
            id: p.smsId,
            amount: p.amount,
            merchant: p.merchant,
            type: p.type,
            status: 'pending' as const,
            date: p.date,
          },
          ...mergedLog,
        ];
      }
    }
    if (mergedLog.length !== log.length) {
      await saveSmsLog(mergedLog);
    }
    setSmsLog(mergedLog);
    setAutoState(auto);
  }, []);

  const refreshSmsPermission = useCallback(async () => {
    if (Platform.OS !== 'android') {
      setSmsPermissionGranted(false);
      return;
    }
    const ok = await checkSmsPermission();
    setSmsPermissionGranted(ok);
  }, []);

  const openAppSettings = useCallback(() => {
    Linking.openSettings();
  }, []);

  const persistProcessed = useCallback(async (next: string[]) => {
    await saveProcessedIds(next);
  }, []);

  const persistPending = useCallback(async (next: ParsedBankSms[]) => {
    setPendingPersisted(next);
    await savePendingQueue(next);
  }, []);

  const persistLog = useCallback(async (next: SmsLogEntry[]) => {
    setSmsLog(next);
    await saveSmsLog(next);
  }, []);

  const setAutoSmsEnabled = useCallback(
    async (v: boolean) => {
      setAutoState(v);
      await saveAutoSmsEnabled(v);
      if (Platform.OS === 'android') {
        if (v) {
          await requestNotificationPermissions();
          await registerSmsBackgroundFetch();
        } else {
          await unregisterSmsBackgroundFetch();
        }
      }
    },
    []
  );

  const openConfirmForSmsId = useCallback(
    (smsId: string) => {
      const p = pendingSMS.find((x) => x.smsId === smsId);
      if (p) setSheetItem(p);
    },
    [pendingSMS]
  );

  const runScan = useCallback(async (): Promise<ScanOutcome> => {
    if (Platform.OS !== 'android') return { status: 'unsupported' };
    if (!autoSmsEnabled) return { status: 'disabled' };
    const granted = await checkSmsPermission();
    if (!granted) return { status: 'no-permission' };

    const proc = new Set(await loadProcessedIds());
    const pendRows = await loadPendingQueue();
    const pendIds = new Set(pendRows.map((p) => p.smsId));
    // A manual sync looks back further than the background scan -- see the window
    // constants in smsListener.android.ts for why.
    const items = await scanInboxForNewTransactions(proc, pendIds, SCAN_WINDOW_MANUAL);
    if (items.length === 0) return { status: 'ok', found: 0 };

    let nextPending = [...pendRows];
    const currentLog = await loadSmsLog();
    let nextLog = [...currentLog];
    let changed = false;

    for (const it of items) {
      if (nextPending.some((p) => p.smsId === it.smsId)) continue;
      nextPending = [toPersistedParsed(it), ...nextPending];
      changed = true;
      if (!nextLog.some((l) => l.id === it.smsId)) {
        nextLog = [
          {
            id: it.smsId,
            amount: it.amount,
            merchant: it.merchant,
            type: it.type,
            status: 'pending',
            date: it.date,
          },
          ...nextLog,
        ];
      }
    }

    if (changed) {
      await persistPending(nextPending);
      await persistLog(nextLog);
      await notifyNewBankSms(items[0]);
      setSheetItem((cur) => cur ?? mergeParsedFromPersisted(toPersistedParsed(items[0])));
    }

    return { status: 'ok', found: items.length };
  }, [autoSmsEnabled, persistPending, persistLog]);

  const requestSmsAccess = useCallback(async () => {
    const ok = await requestSmsPermissions();
    await refreshSmsPermission();
    if (ok && autoSmsEnabled) {
      setTimeout(() => {
        void runScan();
      }, 300);
    }
    return ok;
  }, [refreshSmsPermission, autoSmsEnabled, runScan]);

  useEffect(() => {
    reloadFromStorage();
    refreshSmsPermission();
  }, [reloadFromStorage, refreshSmsPermission]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    (async () => {
      if (autoSmsEnabled) {
        await requestNotificationPermissions();
        await registerSmsBackgroundFetch();
      } else {
        await unregisterSmsBackgroundFetch();
      }
    })();
  }, [autoSmsEnabled]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (appState.current.match(/inactive|background/) && next === 'active') {
        reloadFromStorage();
        refreshSmsPermission();
        runScan();
      }
      appState.current = next;
    });
    return () => sub.remove();
  }, [reloadFromStorage, refreshSmsPermission, runScan]);

  useEffect(() => {
    if (Platform.OS !== 'android' || !autoSmsEnabled || !smsPermissionGranted) return;
    runScan();
    const t = setInterval(runScan, 45_000);
    return () => clearInterval(t);
  }, [autoSmsEnabled, smsPermissionGranted, runScan]);

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as { smsId?: string };
      if (data?.smsId) {
        setTimeout(() => openConfirmForSmsId(String(data.smsId)), 400);
      }
    });
    return () => sub.remove();
  }, [openConfirmForSmsId]);

  const markProcessed = useCallback(async (smsId: string) => {
    const current = await loadProcessedIds();
    if (current.includes(smsId)) return;
    const next = [...current, smsId];
    await persistProcessed(next);
  }, [persistProcessed]);

  const updateLogStatus = useCallback(
    async (
      smsId: string,
      status: SmsLogEntry['status'],
      patch: Partial<SmsLogEntry> = {},
      fallback?: Omit<SmsLogEntry, 'status'>
    ) => {
      const current = await loadSmsLog();
      const idx = current.findIndex((e) => e.id === smsId);
      let next: SmsLogEntry[];
      if (idx === -1 && fallback) {
        next = [{ ...fallback, status, ...patch }, ...current];
      } else if (idx === -1) {
        next = current;
      } else {
        next = current.map((e) => (e.id === smsId ? { ...e, status, ...patch } : e));
      }
      await persistLog(next);
    },
    [persistLog]
  );

  const handleCloseSheet = useCallback(() => {
    setSheetItem(null);
  }, []);

  const handleIgnore = useCallback(async () => {
    if (!sheetItem) return;
    const id = sheetItem.smsId;
    await markProcessed(id);
    await updateLogStatus(id, 'ignored', {}, {
      id,
      amount: sheetItem.amount,
      merchant: sheetItem.merchant,
      type: sheetItem.type,
      date: sheetItem.date,
    });
    const pend = await loadPendingQueue();
    const nextPend = pend.filter((p) => p.smsId !== id);
    await persistPending(nextPend);
    const nxt = nextPend[0] ? mergeParsedFromPersisted(nextPend[0]) : null;
    setSheetItem(nxt);
  }, [sheetItem, markProcessed, updateLogStatus, persistPending]);

  const handleAddExpense = useCallback(
    async ({ category, description }: { category: ExpenseCategory; description: string }) => {
      if (!sheetItem) return;
      const id = sheetItem.smsId;
      try {
        if (!sheetItem.raw) {
          Alert.alert('Could not save expense', 'Missing original SMS text to ingest.');
          return;
        }
        const created = await ingestClient.ingestSms({
          sender: sheetItem.sender,
          body: sheetItem.raw,
          receivedAt: sheetItem.date,
        });
        await markProcessed(id);
        const pend = await loadPendingQueue();
        const rest = pend.filter((p) => p.smsId !== id);
        await persistPending(rest);
        await updateLogStatus(
          id,
          'added',
          {
            category,
            description: description || sheetItem.merchant,
            linkedExpenseId: created.id,
          },
          {
            id,
            amount: sheetItem.amount,
            merchant: sheetItem.merchant,
            type: sheetItem.type,
            date: sheetItem.date,
          }
        );
        const nxt = rest[0] ? mergeParsedFromPersisted(rest[0]) : null;
        setSheetItem(nxt);
      } catch (e: unknown) {
        Alert.alert('Could not save expense', serverMessage(e, 'Request failed'));
      }
    },
    [sheetItem, markProcessed, updateLogStatus, persistPending]
  );

  const handleUpdateAllowance = useCallback(
    async ({ description }: { description: string }) => {
      if (!sheetItem) return;
      const id = sheetItem.smsId;
      try {
        // Ported off the v1 Mongoose routes (/budget/stats, /budget/allowance), which
        // read a different user record entirely from the one the v2 dashboard shows —
        // so a top-up applied here used to be invisible on the web app.
        //
        // Read-modify-write is not atomic, and that is a known limit: two credit SMS
        // confirmed at the same moment would lose one increment. The write is driven
        // by a person tapping a sheet, one at a time, so the race needs a deliberate
        // effort to hit. A PATCH that increments server-side is the real fix.
        const current = await v2.me();
        const nextAllowance = (current.allowance ?? 0) + Math.abs(sheetItem.amount);
        await v2.setAllowance(nextAllowance);
        await markProcessed(id);
        const pend = await loadPendingQueue();
        const rest = pend.filter((p) => p.smsId !== id);
        await persistPending(rest);
        await updateLogStatus(
          id,
          'added',
          { description: description || sheetItem.merchant },
          {
            id,
            amount: sheetItem.amount,
            merchant: sheetItem.merchant,
            type: sheetItem.type,
            date: sheetItem.date,
          }
        );
        const nxt = rest[0] ? mergeParsedFromPersisted(rest[0]) : null;
        setSheetItem(nxt);
      } catch (e: unknown) {
        Alert.alert('Could not update allowance', serverMessage(e, 'Request failed'));
      }
    },
    [sheetItem, markProcessed, updateLogStatus, persistPending]
  );

  const value = useMemo<SMSContextValue>(
    () => ({
      autoSmsEnabled,
      setAutoSmsEnabled,
      smsPermissionGranted,
      refreshSmsPermission,
      requestSmsAccess,
      openAppSettings,
      pendingSMS,
      smsLog,
      openConfirmForSmsId,
      reloadFromStorage,
      runScan,
    }),
    [
      autoSmsEnabled,
      setAutoSmsEnabled,
      smsPermissionGranted,
      refreshSmsPermission,
      requestSmsAccess,
      openAppSettings,
      pendingSMS,
      smsLog,
      openConfirmForSmsId,
      reloadFromStorage,
      runScan,
    ]
  );

  return (
    <SMSContext.Provider value={value}>
      {children}
      <SMSConfirmSheet
        visible={!!sheetItem}
        parsed={sheetItem}
        onClose={handleCloseSheet}
        onIgnore={handleIgnore}
        onAddExpense={handleAddExpense}
        onUpdateAllowance={handleUpdateAllowance}
      />
    </SMSContext.Provider>
  );
}

export function useSMS() {
  const ctx = useContext(SMSContext);
  if (!ctx) throw new Error('useSMS must be used within SMSProvider');
  return ctx;
}
