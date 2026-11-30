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
import { THEME } from '@/lib/theme';

export interface AnimatedButtonProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  elevated?: boolean;
  shadowOffset?: number;
  shadowColor?: string;
  children?: React.ReactNode;
}

export function AnimatedButton({
  style,
  children,
  disabled,
  elevated = false,
  shadowOffset = 3,
  shadowColor = THEME.shadow,
  onPressIn,
  onPressOut,
  onHoverIn,
  onHoverOut,
  ...rest
}: AnimatedButtonProps) {
  const pressProgress = useRef(new Animated.Value(0)).current;
  const hoverProgress = useRef(new Animated.Value(0)).current;

  const animatePress = (toValue: number) => {
    Animated.spring(pressProgress, {
      toValue,
      speed: 42,
      bounciness: 5,
      useNativeDriver: true,
    }).start();
  };

  const animateHover = (toValue: number) => {
    Animated.spring(hoverProgress, {
      toValue,
      speed: 34,
      bounciness: 4,
      useNativeDriver: true,
    }).start();
  };

  const scale = pressProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.975],
  });

  const hoverLift = hoverProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -1],
  });

  const pressOffset = pressProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, elevated ? Math.min(shadowOffset, 2.5) : 1],
  });

  const translateX = pressOffset;
  const translateY = Animated.add(hoverLift, pressOffset);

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
          elevated && {
            shadowColor,
            shadowOffset: { width: shadowOffset, height: shadowOffset },
            shadowOpacity: disabled ? 0.35 : 0.95,
            shadowRadius: 0,
            elevation: disabled ? 1 : 4,
          },
          disabled && styles.disabled,
          style,
          {
            transform: [{ translateX }, { translateY }, { scale }],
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
    opacity: 0.52,
  },
});
