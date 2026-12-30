import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { RADIUS, SHADOW, SPACE, THEME, TYPE } from '../../lib/theme';
import { EASE_OUT } from '../../lib/motion';

export type ToastTone = 'success' | 'error' | 'info' | 'command';

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** milliseconds; defaults to 3200 */
  duration?: number;
}

interface ToastRecord extends ToastOptions {
  id: number;
}

type Listener = (toast: ToastRecord) => void;

const listeners = new Set<Listener>();
let nextId = 1;

/** Fire a toast from anywhere — no provider hook required. */
export function showToast(options: ToastOptions) {
  const record: ToastRecord = {
    id: nextId++,
    tone: 'info',
    duration: 3200,
    ...options,
  };
  listeners.forEach((listener) => listener(record));
  return record.id;
}

const TONE_STYLES: Record<ToastTone, { accent: string; glow: string }> = {
  success: { accent: THEME.mossDark, glow: 'rgba(47, 163, 107, 0.16)' },
  error: { accent: THEME.terracottaDark, glow: 'rgba(229, 72, 77, 0.16)' },
  info: { accent: THEME.oliveDark, glow: 'rgba(76, 141, 255, 0.16)' },
  command: { accent: THEME.ochreDark, glow: 'rgba(224, 165, 38, 0.16)' },
};

function ToastRow({ toast, onDone }: { toast: ToastRecord; onDone: (id: number) => void }) {
  const progress = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tone = TONE_STYLES[toast.tone ?? 'info'];

  const dismiss = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    Animated.timing(progress, {
      toValue: 0,
      duration: 160,
      easing: EASE_OUT,
      useNativeDriver: true,
    }).start(() => onDone(toast.id));
  }, [onDone, progress, toast.id]);

  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1,
      duration: 200,
      easing: EASE_OUT,
      useNativeDriver: true,
    }).start();
    timer.current = setTimeout(dismiss, toast.duration ?? 3200);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [dismiss, progress, toast.duration]);

  return (
    <Animated.View
      style={[
        styles.toast,
        {
          borderLeftColor: tone.accent,
          backgroundColor: '#111A24',
          opacity: progress,
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [16, 0],
              }),
            },
          ],
        },
      ]}
    >
      <View style={[styles.toastGlyph, { backgroundColor: tone.glow }]}>
        <View style={[styles.toastGlyphDot, { backgroundColor: tone.accent }]} />
      </View>
      <View style={styles.toastCopy}>
        <Text style={styles.toastTitle} numberOfLines={2}>
          {toast.title}
        </Text>
        {Boolean(toast.description) && (
          <Text style={styles.toastDescription} numberOfLines={3}>
            {toast.description}
          </Text>
        )}
      </View>
      <Pressable
        onPress={dismiss}
        accessibilityRole="button"
        accessibilityLabel="Dismiss notification"
        hitSlop={10}
        style={styles.toastClose}
      >
        <Text style={styles.toastCloseText}>✕</Text>
      </Pressable>
    </Animated.View>
  );
}

export function ToastHost() {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);

  useEffect(() => {
    const listener: Listener = (toast) => {
      setToasts((current) => [...current.slice(-2), toast]);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const handleDone = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  if (toasts.length === 0) return null;

  return (
    <View pointerEvents="box-none" style={styles.host}>
      {toasts.map((toast) => (
        <ToastRow key={toast.id} toast={toast} onDone={handleDone} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: Platform.OS === 'web' ? SPACE.xl : SPACE.lg,
    alignItems: 'center',
    gap: SPACE.sm,
    zIndex: 9999,
    paddingHorizontal: SPACE.lg,
  },
  toast: {
    width: '100%',
    maxWidth: 420,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACE.md,
    paddingVertical: SPACE.md + 2,
    paddingHorizontal: SPACE.md + 2,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    borderLeftWidth: 3,
    backgroundColor: '#111A24',
    ...SHADOW.lg,
  },
  toastGlyph: {
    width: 26,
    height: 26,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  toastGlyphDot: { width: 8, height: 8, borderRadius: 4 },
  toastCopy: { flex: 1, minWidth: 0 },
  toastTitle: {
    ...TYPE.bodyStrong,
    color: THEME.ink,
  },
  toastDescription: {
    ...TYPE.small,
    color: THEME.textSecondary,
    marginTop: 3,
    lineHeight: 17,
  },
  toastClose: { paddingHorizontal: 2, paddingVertical: 1 },
  toastCloseText: { fontSize: 12, fontWeight: '800', color: THEME.textMuted },
});
