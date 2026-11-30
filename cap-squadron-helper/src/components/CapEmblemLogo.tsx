import React from 'react';
import { StyleSheet, View } from 'react-native';

interface CapEmblemLogoProps {
  size?: number;
  framed?: boolean;
}

/**
 * Clean white Civil Air Patrol "V" chevron mark (modern CAP / eServices style).
 * Renders a crisp geometric white V with an upper wing-bar notch on dark menu bars.
 */
export function CapEmblemLogo({ size = 36, framed = false }: CapEmblemLogoProps) {
  const stroke = Math.max(3, Math.round(size * 0.145));
  const armHeight = Math.round(size * 0.68);
  const spread = Math.round(size * 0.175);
  const topCapWidth = Math.round(size * 0.24);
  const topCapHeight = Math.max(2, Math.round(stroke * 0.52));

  return (
    <View
      style={[
        styles.container,
        framed && styles.framedBox,
        {
          width: size,
          height: size,
        },
      ]}
    >
      <View
        style={{
          width: size,
          height: armHeight + Math.round(size * 0.08),
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
        }}
      >
        {/* Subtle top horizontal chevron wing shoulders */}
        <View
          style={{
            position: 'absolute',
            top: Math.round(size * 0.04),
            left: Math.round(size * 0.5 - spread - topCapWidth * 0.72),
            width: topCapWidth,
            height: topCapHeight,
            backgroundColor: '#FFFFFF',
            borderRadius: 1,
          }}
        />
        <View
          style={{
            position: 'absolute',
            top: Math.round(size * 0.04),
            right: Math.round(size * 0.5 - spread - topCapWidth * 0.72),
            width: topCapWidth,
            height: topCapHeight,
            backgroundColor: '#FFFFFF',
            borderRadius: 1,
          }}
        />

        {/* Left leg of the clean white CAP V */}
        <View
          style={[
            styles.leg,
            {
              width: stroke,
              height: armHeight,
              transform: [{ translateX: -spread }, { rotate: '-22deg' }],
            },
          ]}
        />

        {/* Right leg of the clean white CAP V */}
        <View
          style={[
            styles.leg,
            {
              width: stroke,
              height: armHeight,
              transform: [{ translateX: spread }, { rotate: '22deg' }],
            },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  framedBox: {
    backgroundColor: '#132033',
    borderWidth: 1,
    borderColor: '#2A3B54',
    borderRadius: 3,
  },
  leg: {
    position: 'absolute',
    backgroundColor: '#FFFFFF',
    borderRadius: 1,
  },
});
