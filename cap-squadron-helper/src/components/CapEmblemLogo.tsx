import React from 'react';
import { StyleSheet, View } from 'react-native';
import { THEME } from '@/lib/theme';

interface CapEmblemLogoProps {
  size?: number;
}

/**
 * CAP-inspired emblem featuring a deep Civil Air Patrol ultramarine roundel
 * framed in tactical gold/silver, an insignia white triangle, and a crimson
 * three-bladed aviation propeller.
 */
export function CapEmblemLogo({ size = 50 }: CapEmblemLogoProps) {
  const outerBorder = Math.max(1.5, Math.round(size * 0.045));
  const roundelSize = Math.round(size * 0.78);
  const triangleHalfBase = Math.round(roundelSize * 0.36);
  const triangleHeight = Math.round(roundelSize * 0.62);
  const bladeWidth = Math.max(3, Math.round(roundelSize * 0.11));
  const bladeLength = Math.round(roundelSize * 0.34);
  const hubSize = Math.max(5, Math.round(roundelSize * 0.17));

  return (
    <View
      style={[
        styles.badgeShield,
        {
          width: size,
          height: size,
          borderRadius: Math.max(4, Math.round(size * 0.12)),
          borderWidth: outerBorder,
        },
      ]}
    >
      {/* Inner Aviation Roundel */}
      <View
        style={[
          styles.roundel,
          {
            width: roundelSize,
            height: roundelSize,
            borderRadius: roundelSize / 2,
          },
        ]}
      >
        {/* White Equilateral-Style Triangle */}
        <View
          style={{
            width: 0,
            height: 0,
            marginTop: -Math.round(size * 0.03),
            borderLeftWidth: triangleHalfBase,
            borderRightWidth: triangleHalfBase,
            borderBottomWidth: triangleHeight,
            borderLeftColor: 'transparent',
            borderRightColor: 'transparent',
            borderBottomColor: '#F8FAFC',
          }}
        />

        {/* Crimson Three-Bladed Propeller Overlay */}
        <View
          style={[
            styles.propellerAnchor,
            {
              top: Math.round(roundelSize * 0.54) - Math.round(hubSize / 2),
            },
          ]}
        >
          {/* Blade 1: Straight Up (0 deg) */}
          <View
            style={[
              styles.propellerBlade,
              {
                width: bladeWidth,
                height: bladeLength,
                borderRadius: bladeWidth / 2,
                top: -bladeLength + Math.round(hubSize * 0.45),
              },
            ]}
          />

          {/* Blade 2: Lower Right (120 deg) */}
          <View
            style={[
              styles.propellerBlade,
              {
                width: bladeWidth,
                height: bladeLength,
                borderRadius: bladeWidth / 2,
                transform: [
                  { rotate: '120deg' },
                  { translateY: -Math.round(bladeLength * 0.42) },
                ],
              },
            ]}
          />

          {/* Blade 3: Lower Left (240 deg) */}
          <View
            style={[
              styles.propellerBlade,
              {
                width: bladeWidth,
                height: bladeLength,
                borderRadius: bladeWidth / 2,
                transform: [
                  { rotate: '240deg' },
                  { translateY: -Math.round(bladeLength * 0.42) },
                ],
              },
            ]}
          />

          {/* Center Spinner Hub */}
          <View
            style={[
              styles.propellerHub,
              {
                width: hubSize,
                height: hubSize,
                borderRadius: hubSize / 2,
              },
            ]}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  badgeShield: {
    backgroundColor: '#0A192F',
    borderColor: THEME.ochre,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: THEME.shadow,
    shadowOffset: { width: 2, height: 2 },
    shadowOpacity: 0.9,
    shadowRadius: 0,
  },
  roundel: {
    backgroundColor: '#1B4D89',
    borderWidth: 1.5,
    borderColor: 'rgba(241, 245, 251, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  propellerAnchor: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  propellerBlade: {
    position: 'absolute',
    backgroundColor: '#D72638',
  },
  propellerHub: {
    backgroundColor: '#9E1B28',
    borderWidth: 1,
    borderColor: '#F8FAFC',
  },
});
