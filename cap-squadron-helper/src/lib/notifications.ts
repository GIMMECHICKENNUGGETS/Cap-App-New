import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import { AppState, Platform } from 'react-native';

export type BannerCategory = 'success' | 'error' | 'info' | 'stream' | 'event' | 'attendance';

export interface AppBanner {
  id: string;
  category: BannerCategory;
  title: string;
  body?: string;
  createdAt: number;
  squadronId?: string;
  eventId?: string;
  eventName?: string;
}

const NOTIF_SETTING_KEY = 'capapp_dev_in_app_notifications_v1';
const LAST_SEEN_PREFIX = 'capapp_dev_last_seen_v1_';

let inAppEnabled = true;
const lastSeenCache = new Map<string, string>();
const bannerListeners = new Set<(banner: AppBanner) => void>();
const settingListeners = new Set<(enabled: boolean) => void>();

// Hydrate notification preference & last-seen cache on native startup
(async () => {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(NOTIF_SETTING_KEY);
      if (stored !== null) inAppEnabled = stored === 'true';
    } else if (Platform.OS !== 'web') {
      const stored = await AsyncStorage.getItem(NOTIF_SETTING_KEY);
      if (stored !== null) {
        inAppEnabled = stored === 'true';
        settingListeners.forEach((cb) => cb(inAppEnabled));
      }
    }
  } catch {
    // ignore storage errors
  }
})();

export function getInAppNotificationsEnabled(): boolean {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(NOTIF_SETTING_KEY);
      return stored === null || stored === 'true';
    }
  } catch {
    // ignore
  }
  return inAppEnabled;
}

export async function setInAppNotificationsEnabled(enabled: boolean): Promise<boolean> {
  inAppEnabled = enabled;
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(NOTIF_SETTING_KEY, String(enabled));
    } else if (Platform.OS !== 'web') {
      await AsyncStorage.setItem(NOTIF_SETTING_KEY, String(enabled));
    }
  } catch {
    // ignore
  }
  settingListeners.forEach((cb) => cb(enabled));
  return enabled;
}

export function getUserLastSeenAt(userId: string, squadronId: string): string | null {
  const key = `${LAST_SEEN_PREFIX}${userId}_${squadronId}`;
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // ignore
  }
  return lastSeenCache.get(key) ?? null;
}

export async function getUserLastSeenAtAsync(userId: string, squadronId: string): Promise<string | null> {
  const syncVal = getUserLastSeenAt(userId, squadronId);
  if (syncVal) return syncVal;
  if (Platform.OS !== 'web') {
    try {
      const key = `${LAST_SEEN_PREFIX}${userId}_${squadronId}`;
      const stored = await AsyncStorage.getItem(key);
      if (stored) lastSeenCache.set(key, stored);
      return stored;
    } catch {
      return null;
    }
  }
  return null;
}

export function setUserLastSeenAt(
  userId: string,
  squadronId: string,
  timestamp: string = new Date().toISOString()
): void {
  const key = `${LAST_SEEN_PREFIX}${userId}_${squadronId}`;
  lastSeenCache.set(key, timestamp);
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, timestamp);
    } else if (Platform.OS !== 'web') {
      void AsyncStorage.setItem(key, timestamp);
    }
  } catch {
    // ignore
  }
}

export function subscribeInAppNotificationSetting(listener: (enabled: boolean) => void): () => void {
  settingListeners.add(listener);
  return () => {
    settingListeners.delete(listener);
  };
}

export function subscribeInAppBanner(listener: (banner: AppBanner) => void): () => void {
  bannerListeners.add(listener);
  return () => {
    bannerListeners.delete(listener);
  };
}

export function showAppAlert(title: string, body?: string, category?: BannerCategory): void {
  const resolvedCategory: BannerCategory =
    category ||
    (/error|failed|invalid|missing|no people|not found/i.test(title)
      ? 'error'
      : /saved|requested|updated|created|deleted|enabled|copied|sent|joined/i.test(title)
        ? 'success'
        : 'info');

  const banner: AppBanner = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    category: resolvedCategory,
    title,
    body,
    createdAt: Date.now(),
  };
  bannerListeners.forEach((cb) => cb(banner));
}

export async function dispatchDevNotification(payload: {
  category: BannerCategory;
  title: string;
  body: string;
  squadronId?: string;
  eventId?: string;
  eventName?: string;
}): Promise<void> {
  const banner: AppBanner = {
    ...payload,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
  };

  const enabled = getInAppNotificationsEnabled();
  const isForeground =
    Platform.OS === 'web'
      ? typeof document === 'undefined' || document.visibilityState === 'visible'
      : AppState.currentState === 'active';

  if (isForeground && enabled) {
    bannerListeners.forEach((cb) => cb(banner));
    return;
  }

  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'granted') {
        new Notification(banner.title, { body: banner.body });
      } else if (Notification.permission !== 'denied') {
        const perm = await Notification.requestPermission();
        if (perm === 'granted') {
          new Notification(banner.title, { body: banner.body });
        }
      }
    }
    return;
  }

  // Native iOS / Android local notification fallback
  try {
    const Notifications = await import('expo-notifications');
    const perms = await Notifications.getPermissionsAsync();
    let status = perms.status;
    if (status !== 'granted') {
      const req = await Notifications.requestPermissionsAsync();
      status = req.status;
    }
    if (status === 'granted') {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: banner.title,
          body: banner.body,
        },
        trigger: null,
      });
    } else {
      bannerListeners.forEach((cb) => cb(banner));
    }
  } catch {
    bannerListeners.forEach((cb) => cb(banner));
  }
}

export async function copyJoinCode(code?: string | null): Promise<void> {
  if (!code) {
    showAppAlert('No Code Set', 'Tap "Generate Code" to create a join code for this unit.', 'info');
    return;
  }
  try {
    await Clipboard.setStringAsync(code);
    showAppAlert('Copied', `Join code "${code}" copied to clipboard.`, 'success');
  } catch {
    showAppAlert('Unit Join Code', `Code: ${code}`, 'info');
  }
}
