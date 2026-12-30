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
});
