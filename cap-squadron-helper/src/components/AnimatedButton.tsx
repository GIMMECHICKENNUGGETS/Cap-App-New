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
      speed: 38,
      bounciness: 6,
      useNativeDriver: true,
    }).start();
  };

  const animateHover = (toValue: number) => {
    Animated.spring(hoverProgress, {
      toValue,
      speed: 32,
      bounciness: 4,
      useNativeDriver: true,
    }).start();
  };

  const scale = pressProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.97],
  });

  const hoverLiftY = hoverProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -1.5],
  });

  const pressTranslate = pressProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, elevated ? 1.5 : 1],
  });

  const translateY = Animated.add(hoverLiftY, pressTranslate);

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
            shadowOffset: { width: 0, height: shadowOffset },
            shadowOpacity: disabled ? 0.3 : 1,
            shadowRadius: shadowOffset * 2.2,
            elevation: disabled ? 1 : 3,
          },
          disabled && styles.disabled,
          style,
          {
            transform: [{ translateY }, { scale }],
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
    opacity: 0.55,
  },
});
