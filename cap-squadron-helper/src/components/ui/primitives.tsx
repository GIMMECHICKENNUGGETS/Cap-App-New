import React, { useEffect, useRef } from 'react';
import {
  Animated,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { RADIUS, SHADOW, SPACE, THEME, TYPE } from '../../lib/theme';
import { EASE_OUT, useEntrance, useReducedMotion } from '../../lib/motion';

/* ─────────────────────────── FadeUp ─────────────────────────── */

export function FadeUp({
  children,
  index = 0,
  distance = 10,
  style,
  resetKey,
}: {
  children: React.ReactNode;
  index?: number;
  distance?: number;
  style?: StyleProp<ViewStyle>;
  resetKey?: string | number;
}) {
  const animated = useEntrance(index, { distance, resetKey });
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

/* ─────────────────────────── Skeleton ─────────────────────────── */

export function SkeletonBlock({
  width = '100%',
  height = 14,
  radius = RADIUS.sm,
  style,
}: {
  width?: number | `${number}%`;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const sheen = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();

  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(sheen, {
          toValue: 1,
          duration: 900,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
        Animated.timing(sheen, {
          toValue: 0,
          duration: 900,
          easing: EASE_OUT,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, sheen]);

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: THEME.skeleton,
          opacity: sheen.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }),
        },
        style,
      ]}
    />
  );
}

export function SkeletonCard({ rows = 3 }: { rows?: number }) {
  return (
    <View style={styles.skeletonCard}>
      <SkeletonBlock width="42%" height={16} />
      <View style={{ height: SPACE.md }} />
      {Array.from({ length: rows }).map((_, index) => (
        <SkeletonBlock
          key={index}
          width={index === rows - 1 ? '64%' : '100%'}
          height={11}
          style={{ marginBottom: SPACE.sm }}
        />
      ))}
    </View>
  );
}

/** Layout-matched loading state for a whole tab. */
export function SkeletonStack({ count = 3 }: { count?: number }) {
  return (
    <View style={{ gap: SPACE.md }}>
      {Array.from({ length: count }).map((_, index) => (
        <SkeletonCard key={index} rows={index === 0 ? 4 : 2} />
      ))}
    </View>
  );
}

/* ─────────────────────────── StatTile ─────────────────────────── */

export function StatTile({
  label,
  value,
  hint,
  accent = THEME.olive,
  index = 0,
  style,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  accent?: string;
  index?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const animated = useEntrance(index, { distance: 8 });
  return (
    <Animated.View style={[styles.statTile, style, animated]}>
      <View style={[styles.statAccent, { backgroundColor: accent }]} />
      <Text style={styles.statLabel} numberOfLines={1}>
        {label}
      </Text>
      <Text style={styles.statValue} numberOfLines={1}>
        {value}
      </Text>
      {Boolean(hint) && (
        <Text style={styles.statHint} numberOfLines={1}>
          {hint}
        </Text>
      )}
    </Animated.View>
  );
}

/* ─────────────────────────── EmptyState ─────────────────────────── */

export function EmptyState({
  glyph = '◇',
  title,
  description,
  action,
  accent = THEME.ochre,
  compact = false,
}: {
  glyph?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
  accent?: string;
  compact?: boolean;
}) {
  return (
    <View style={[styles.emptyState, compact && { paddingVertical: SPACE.lg }]}>
      <View style={[styles.emptyGlyph, { borderColor: accent }]}>
        <Text style={[styles.emptyGlyphText, { color: accent }]}>{glyph}</Text>
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      {Boolean(description) && <Text style={styles.emptyDescription}>{description}</Text>}
      {action ? <View style={{ marginTop: SPACE.md }}>{action}</View> : null}
    </View>
  );
}

/* ─────────────────────────── Sparkline ─────────────────────────── */

export function Sparkline({
  values,
  height = 34,
  accent = THEME.olive,
  style,
}: {
  values: number[];
  height?: number;
  accent?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const series = values.length > 0 ? values : [0];
  const max = Math.max(...series, 1);
  return (
    <View style={[styles.sparkline, { height }, style]}>
      {series.map((value, index) => {
        const ratio = Math.max(0.08, value / max);
        const isLast = index === series.length - 1;
        return (
          <View
            key={`${index}-${value}`}
            style={[
              styles.sparkBar,
              {
                height: Math.round(ratio * height),
                backgroundColor: isLast ? accent : THEME.surfaceAccent,
              },
            ]}
          />
        );
      })}
    </View>
  );
}

/* ─────────────────────────── ProgressBar ─────────────────────────── */

export function ProgressBar({
  value,
  accent = THEME.moss,
  height = 6,
  style,
}: {
  /** 0…1 */
  value: number;
  accent?: string;
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const width = useRef(new Animated.Value(0)).current;
  const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

  useEffect(() => {
    Animated.timing(width, {
      toValue: clamped,
      duration: 380,
      easing: EASE_OUT,
      useNativeDriver: false,
    }).start();
  }, [clamped, width]);

  return (
    <View style={[styles.progressTrack, { height, borderRadius: height / 2 }, style]}>
      <Animated.View
        style={{
          height,
          borderRadius: height / 2,
          backgroundColor: accent,
          width: width.interpolate({
            inputRange: [0, 1],
            outputRange: ['0%', '100%'],
          }),
        }}
      />
    </View>
  );
}

/* ─────────────────────────── Small bits ─────────────────────────── */

export function SectionLabel({ children, accent }: { children: React.ReactNode; accent?: string }) {
  return (
    <View style={styles.sectionLabelRow}>
      <View style={[styles.sectionLabelRule, accent ? { backgroundColor: accent } : null]} />
      <Text style={styles.sectionLabelText}>{children}</Text>
    </View>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.kbd}>
      <Text style={styles.kbdText}>{children}</Text>
    </View>
  );
}

export function CountPill({
  value,
  tone = 'neutral',
}: {
  value: React.ReactNode;
  tone?: 'neutral' | 'accent' | 'success' | 'command' | 'danger';
}) {
  const map = {
    neutral: { bg: THEME.surfaceMuted, border: THEME.border, text: THEME.textSecondary },
    accent: { bg: THEME.oliveLight, border: THEME.olive, text: THEME.oliveDark },
    success: { bg: THEME.mossLight, border: THEME.moss, text: THEME.mossDark },
    command: { bg: THEME.ochreLight, border: THEME.ochre, text: THEME.ochreDark },
    danger: { bg: THEME.terracottaLight, border: THEME.terracotta, text: THEME.terracottaDark },
  }[tone];

  return (
    <View
      style={{
        backgroundColor: map.bg,
        borderColor: map.border,
        borderWidth: 1,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: RADIUS.sm,
        alignSelf: 'flex-start',
      }}
    >
      <Text style={{ ...TYPE.micro, color: map.text, letterSpacing: 0.6 }}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  skeletonCard: {
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: RADIUS.md,
    padding: SPACE.lg,
  },
  statTile: {
    flex: 1,
    minWidth: 132,
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: RADIUS.md,
    paddingVertical: SPACE.md,
    paddingHorizontal: SPACE.md + 2,
    overflow: 'hidden',
    ...SHADOW.sm,
  },
  statAccent: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 2,
    opacity: 0.9,
  },
  statLabel: {
    ...TYPE.micro,
    color: THEME.textMuted,
    letterSpacing: 0.9,
  },
  statValue: {
    ...TYPE.display,
    fontVariant: ['tabular-nums'],
    color: THEME.ink,
    marginTop: 2,
  },
  statHint: {
    ...TYPE.small,
    color: THEME.textSecondary,
    marginTop: 1,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: SPACE.xl + 4,
    paddingHorizontal: SPACE.lg,
  },
  emptyGlyph: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.sm,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACE.md,
    backgroundColor: THEME.bgSubtle,
  },
  emptyGlyphText: { fontSize: 17, fontWeight: '900' },
  emptyTitle: { ...TYPE.title, color: THEME.ink, textAlign: 'center' },
  emptyDescription: {
    ...TYPE.small,
    color: THEME.textMuted,
    textAlign: 'center',
    marginTop: 6,
    maxWidth: 340,
    lineHeight: 18,
  },
  sparkline: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 3,
  },
  sparkBar: {
    flex: 1,
    minWidth: 3,
    borderRadius: 1.5,
  },
  progressTrack: {
    backgroundColor: THEME.surfaceAccent,
    overflow: 'hidden',
    width: '100%',
  },
  sectionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    marginBottom: SPACE.sm,
  },
  sectionLabelRule: {
    width: 14,
    height: 2,
    backgroundColor: THEME.ochre,
    borderRadius: 1,
  },
  sectionLabelText: {
    ...TYPE.micro,
    color: THEME.textMuted,
    letterSpacing: 1.1,
  },
  kbd: {
    minWidth: 18,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    backgroundColor: THEME.surfaceMuted,
    alignItems: 'center',
  },
  kbdText: {
    fontSize: 10,
    fontWeight: '800',
    color: THEME.textSecondary,
    fontVariant: ['tabular-nums'],
  },
});
