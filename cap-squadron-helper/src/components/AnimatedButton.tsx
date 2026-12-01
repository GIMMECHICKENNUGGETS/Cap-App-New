import React, { useRef } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  PressableProps,
  StyleProp,
  StyleSheet,
  ViewStyle,
} from 'react-native';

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
  children?: React.ReactNode;
}

/**
 * Clean, responsive eServices-style blocky button without heavy offset drop-shadows.
 * Supports `outerStyle` for flex/grid layout sizing on the outer Pressable and
 * `href` / `hrefAttrs` for genuine `<a target="_blank">` anchor rendering on web.
 */
export function AnimatedButton({
  style,
  outerStyle,
  children,
  disabled,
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
      duration: 110,
      useNativeDriver: true,
    }).start();
  };

  const scale = pressProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.985],
  });

  const opacity = hoverProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.92],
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
      disabled={disabled}
      onPress={onPress}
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
            opacity: disabled ? 0.5 : opacity,
            transform: [{ scale }],
          },
        ]}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  disabled: {
    opacity: 0.5,
  },
});
