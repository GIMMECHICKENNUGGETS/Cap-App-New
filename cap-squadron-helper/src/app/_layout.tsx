import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppBannerHost } from '@/components/AppBannerHost';
import { CapIdRequiredModalHost } from '@/components/CapIdRequiredModalHost';
import { ToastHost } from '@/components/ui/ToastHost';
import { THEME } from '@/lib/theme';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <View style={styles.root}>
        <StatusBar style="light" />
        {/* Ambient canvas glow — two ultra-soft washes, no gradient dependency */}
        <View pointerEvents="none" style={styles.glowTop} />
        <View pointerEvents="none" style={styles.glowBottom} />
        <Stack screenOptions={{ headerShown: false, contentStyle: styles.stack }} />
        <CapIdRequiredModalHost />
        <AppBannerHost />
        <ToastHost />
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: THEME.bg,
  },
  stack: {
    backgroundColor: THEME.bg,
  },
  glowTop: {
    position: 'absolute',
    top: -220,
    left: '50%',
    marginLeft: -320,
    width: 640,
    height: 440,
    borderRadius: 320,
    backgroundColor: 'rgba(47, 111, 237, 0.10)',
  },
  glowBottom: {
    position: 'absolute',
    bottom: -260,
    right: -140,
    width: 520,
    height: 520,
    borderRadius: 260,
    backgroundColor: 'rgba(224, 165, 38, 0.05)',
  },
});
