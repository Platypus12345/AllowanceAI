import React, { createContext, useCallback, useContext, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Fonts } from '@/constants/theme';

type ToastType = 'success' | 'error' | 'warning' | 'info';

type ToastItem = { id: number; message: string; type: ToastType };

const ToastContext = createContext<((opts: { message: string; type?: ToastType; duration?: number }) => void) | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const insets = useSafeAreaInsets();

  const showToast = useCallback(
    ({
      message,
      type = 'info',
      duration = 3000,
    }: {
      message: string;
      type?: ToastType;
      duration?: number;
    }) => {
      const id = Date.now();
      setToasts((prev) => [...prev, { id, message, type }]);
      setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), duration);
    },
    []
  );

  const accent = (type: ToastType) => {
    if (type === 'success') return Colors.secondaryContainer;
    if (type === 'error') return Colors.errorContainer;
    if (type === 'warning') return Colors.tertiaryContainer;
    return Colors.primaryContainer;
  };

  const icon = (type: ToastType) => {
    if (type === 'success') return '✅';
    if (type === 'error') return '❌';
    if (type === 'warning') return '⚠️';
    return 'ℹ️';
  };

  return (
    <ToastContext.Provider value={showToast}>
      {children}
      <View style={[styles.container, { top: insets.top + 8 }]} pointerEvents="box-none">
        {toasts.map((t) => (
          <View key={t.id} style={[styles.toast, { borderLeftColor: accent(t.type) }]}>
            <Text style={styles.icon}>{icon(t.type)}</Text>
            <Text style={styles.message}>{t.message}</Text>
          </View>
        ))}
      </View>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast requires ToastProvider');
  return ctx;
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 9999,
    gap: 8,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: Colors.outline,
    borderLeftWidth: 8,
    backgroundColor: Colors.surfaceContainer,
  },
  icon: { fontSize: 18 },
  message: {
    flex: 1,
    color: Colors.onSurface,
    fontSize: 14,
    fontFamily: Fonts.plusBold,
  },
});
