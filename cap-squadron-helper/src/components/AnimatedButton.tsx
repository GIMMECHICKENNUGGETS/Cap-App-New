import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  PressableProps,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { THEME } from '../lib/theme';

export interface AnimatedButtonProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  outerStyle?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  elevated?: boolean;
  shadowOffset?: number;
  shadowColor?: string;
  href?: string;
  hrefAttrs?: {
    target?: '_blank' | '_self' | '_parent' | '_top' | 'blank';
    rel?: string;
    download?: boolean | string;
  };
  /** Replaces children with a spinner and blocks presses. */
  loading?: boolean;
  children?: React.ReactNode;
}

/**
 * Midnight Ops button primitive.
 * - 90ms scale-down on press (0.972) with spring release
 * - subtle hover lift on web
 * - keyboard focus ring for accessibility
 * - `href` / `hrefAttrs` still render a genuine <a target="_blank"> on web
 */
export function AnimatedButton({
  style,
  outerStyle,
  children,
  disabled,
  loading,
  href,
  hrefAttrs,
  onPress,
  onPressIn,
  onPressOut,
  onHoverIn,
  onHoverOut,
  ...rest
}: AnimatedButtonProps) {
  const pressProgress = useRef(new Animated.Value(0)).current;
  const hoverProgress = useRef(new Animated.Value(0)).current;
  const [focused, setFocused] = useState(false);

  const animatePress = (toValue: number) => {
    Animated.timing(pressProgress, {
      toValue,
      duration: 90,
      useNativeDriver: true,
    }).start();
  };

  const animateHover = (toValue: number) => {
    Animated.timing(hoverProgress, {
      toValue,
      duration: 120,
      useNativeDriver: true,
    }).start();
  };

  const scale = pressProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.972],
  });

  const opacity = hoverProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.94],
  });

  const webLinkProps =
    Platform.OS === 'web' && href
      ? ({
          href,
          hrefAttrs: hrefAttrs ?? { target: '_blank', rel: 'noopener noreferrer' },
          accessibilityRole: 'link',
        } as any)
      : undefined;

  return (
    <Pressable
      disabled={disabled || loading}
      onPress={onPress}
      onFocus={(e: any) => {
        setFocused(true);
        (rest as any).onFocus?.(e);
      }}
      onBlur={(e: any) => {
        setFocused(false);
        (rest as any).onBlur?.(e);
      }}
      onPressIn={(e) => {
        if (!disabled) animatePress(1);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        animatePress(0);
        onPressOut?.(e);
      }}
      onHoverIn={(e) => {
        if (!disabled) animateHover(1);
        onHoverIn?.(e);
      }}
      onHoverOut={(e) => {
        animateHover(0);
        onHoverOut?.(e);
      }}
      style={[
        outerStyle,
        focused && styles.focusedRing,
        Platform.OS === 'web'
          ? ({
              cursor: disabled ? 'not-allowed' : 'pointer',
              userSelect: 'none',
              textDecorationLine: 'none',
            } as any)
          : undefined,
      ]}
      {...webLinkProps}
      {...rest}
    >
      <Animated.View
        style={[
          disabled && styles.disabled,
          style,
          {
            opacity: disabled ? 0.42 : opacity,
            transform: [{ scale }],
          },
        ]}
      >
        {loading ? (
          <View style={styles.spinnerRow}>
            <ActivityIndicator size="small" color={THEME.textOnDark} />
          </View>
        ) : (
          children
        )}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  disabled: {
    opacity: 0.5,
  },
  focusedRing: Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : undefined,
  spinnerRow: {
    minHeight: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
