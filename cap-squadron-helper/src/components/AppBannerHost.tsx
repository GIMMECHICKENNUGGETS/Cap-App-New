import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppBanner, BannerCategory, subscribeInAppBanner } from '@/lib/notifications';

const CATEGORY_COLORS: Record<BannerCategory, { bg: string; border: string; title: string; body: string }> = {
  error: { bg: '#FCE8E6', border: '#F6AEA9', title: '#C5221F', body: '#991B1B' },
  success: { bg: '#E6F4EA', border: '#81C995', title: '#137333', body: '#1E8E3E' },
  info: { bg: '#E8F0FE', border: '#93C5FD', title: '#1967D2', body: '#1E40AF' },
  stream: { bg: '#E8F0FE', border: '#93C5FD', title: '#1967D2', body: '#1E40AF' },
  event: { bg: '#E8F0FE', border: '#93C5FD', title: '#1967D2', body: '#1E40AF' },
  attendance: { bg: '#FEF7E0', border: '#FCD34D', title: '#B06000', body: '#92400E' },
};

export function AppBannerHost() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [banners, setBanners] = useState<AppBanner[]>([]);

  useEffect(() => {
    const unsub = subscribeInAppBanner((banner) => {
      setBanners((prev) => [banner, ...prev].slice(0, 3));
      setTimeout(() => {
        setBanners((prev) => prev.filter((item) => item.id !== banner.id));
      }, 4000);
    });
    return unsub;
  }, []);

  if (banners.length === 0) return null;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.container, { top: Math.max(insets.top, 10) + 6 }]}
    >
      {banners.map((banner) => {
        const palette = CATEGORY_COLORS[banner.category] || CATEGORY_COLORS.info;
        return (
          <Pressable
            key={banner.id}
            onPress={() => {
              setBanners((prev) => prev.filter((item) => item.id !== banner.id));
              if (banner.squadronId) {
                const tab =
                  banner.category === 'stream' ||
                  banner.category === 'event' ||
                  banner.category === 'attendance'
                    ? banner.category === 'event'
                      ? 'events'
                      : banner.category
                    : 'stream';
                router.push(`/squadron/${banner.squadronId}?tab=${tab}`);
              }
            }}
            style={[
              styles.toast,
              {
                backgroundColor: palette.bg,
                borderColor: palette.border,
              },
            ]}
          >
            <View style={styles.textWrap}>
              <Text style={[styles.title, { color: palette.title }]} numberOfLines={1}>
                {banner.title}
              </Text>
              {Boolean(banner.body) && (
                <Text style={[styles.body, { color: palette.body }]} numberOfLines={2}>
                  {banner.body}
                </Text>
              )}
            </View>
            <Text style={[styles.dismiss, { color: palette.title }]}>✕</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 9999,
    alignItems: 'center',
    gap: 8,
  },
  toast: {
    width: '100%',
    maxWidth: 460,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 6,
  },
  textWrap: {
    flex: 1,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
  },
  body: {
    fontSize: 12,
    marginTop: 2,
    lineHeight: 16,
  },
  dismiss: {
    fontSize: 13,
    fontWeight: '700',
    paddingHorizontal: 4,
  },
});
