import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';

/**
 * Motion primitives for the "Midnight Ops" theme.
 * All durations/easings live here so every surface moves at the same tempo.
 */

export const EASE_OUT = Easing.bezier(0.22, 1, 0.36, 1);
export const EASE_IN = Easing.bezier(0.4, 0, 1, 1);
export const EASE_IN_OUT = Easing.bezier(0.65, 0, 0.35, 1);

/** Respect OS-level reduce-motion. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (mounted) setReduced(Boolean(value));
      })
      .catch(() => undefined);

    const sub = AccessibilityInfo.addEventListener?.(
      'reduceMotionChanged',
      (value: boolean) => setReduced(Boolean(value))
    );

    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);

  return reduced;
}

/**
 * Entrance animation: fade + rise. `index` staggers a list of items.
 * Re-runs whenever `resetKey` changes (e.g. tab switch).
 */
export function useEntrance(
  index = 0,
  options?: { distance?: number; duration?: number; resetKey?: string | number }
) {
  const { distance = 10, duration = 260, resetKey } = options ?? {};
  const reduced = useReducedMotion();
  const value = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduced) {
      value.setValue(1);
      return;
    }
    value.setValue(0);
    Animated.timing(value, {
      toValue: 1,
      duration,
      delay: Math.min(index, 10) * 26,
      easing: EASE_OUT,
      useNativeDriver: true,
    }).start();
  }, [value, index, duration, reduced, resetKey]);

  const animatedStyle = {
    opacity: value,
    transform: [
      {
        translateY: value.interpolate({
          inputRange: [0, 1],
          outputRange: [distance, 0],
        }),
      },
    ],
  };

  return animatedStyle;
}

/** Cross-fade a value change (numbers, statuses) without layout jump. */
export function useValueFlash(trigger: string | number) {
  const value = useRef(new Animated.Value(1)).current;
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    value.setValue(0.55);
    Animated.timing(value, {
      toValue: 1,
      duration: 240,
      easing: EASE_OUT,
      useNativeDriver: true,
    }).start();
  }, [trigger, value]);

  return { opacity: value };
}

/** Press physics used by buttons: scale 0.97 in 90ms, released with spring. */
export function usePressScale(reducedMotion?: boolean) {
  const scale = useRef(new Animated.Value(1)).current;

  const onPressIn = useCallback(() => {
    if (reducedMotion) return;
    Animated.timing(scale, {
      toValue: 0.972,
      duration: 90,
      easing: EASE_OUT,
      useNativeDriver: true,
    }).start();
  }, [scale, reducedMotion]);

  const onPressOut = useCallback(() => {
    if (reducedMotion) return;
    Animated.spring(scale, {
      toValue: 1,
      friction: 5,
      tension: 220,
      useNativeDriver: true,
    }).start();
  }, [scale, reducedMotion]);

  return { scale, onPressIn, onPressOut };
}

/** Simple looping pulse for live indicators ("LIVE", "SIGN-IN OPEN"). */
export function usePulse(active = true) {
  const value = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!active || reduced) {
      value.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(value, {
          toValue: 1,
          duration: 1100,
          easing: EASE_IN_OUT,
          useNativeDriver: true,
        }),
        Animated.timing(value, {
          toValue: 0,
          duration: 1100,
          easing: EASE_IN_OUT,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [active, value, reduced]);

  return {
    opacity: value.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }),
    scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.15] }),
  };
}
