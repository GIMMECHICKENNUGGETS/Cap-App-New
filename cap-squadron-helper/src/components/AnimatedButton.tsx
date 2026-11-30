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
  contentStyle?: StyleProp<ViewStyle>;
  elevated?: boolean;
  shadowOffset?: number;
  shadowColor?: string;
  children?: React.ReactNode;
}

/**
 * Clean, responsive eServices-style blocky button without heavy offset drop-shadows.
 */
export function AnimatedButton({
  style,
  children,
  disabled,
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

  return (
    <Pressable
      disabled={disabled}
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
        Platform.OS === 'web'
          ? ({ cursor: disabled ? 'not-allowed' : 'pointer', userSelect: 'none' } as any)
          : undefined,
      ]}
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
