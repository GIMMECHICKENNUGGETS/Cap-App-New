import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AnimatedButton } from '@/components/AnimatedButton';
import { AppBanner, BannerCategory, subscribeInAppBanner } from '@/lib/notifications';
import { RADIUS, SHADOW, SPACE, THEME, TYPE } from '@/lib/theme';

const CATEGORY_COLORS: Record<
  BannerCategory,
  { bg: string; border: string; title: string; body: string }
> = {
  error: {
    bg: THEME.terracottaLight,
    border: THEME.terracottaDark,
    title: THEME.terracottaDark,
    body: THEME.ink,
  },
  success: {
    bg: THEME.mossLight,
    border: THEME.oliveDark,
    title: THEME.oliveDark,
    body: THEME.ink,
  },
  info: {
    bg: THEME.slateLight,
    border: THEME.slateDark,
    title: THEME.slateDark,
    body: THEME.ink,
  },
  stream: {
    bg: THEME.oliveLight,
    border: THEME.oliveDark,
    title: THEME.oliveDark,
    body: THEME.ink,
  },
  event: {
    bg: THEME.slateLight,
    border: THEME.slateDark,
    title: THEME.slateDark,
    body: THEME.ink,
  },
  attendance: {
    bg: THEME.ochreLight,
    border: THEME.ochreDark,
    title: THEME.ochreDark,
    body: THEME.ink,
  },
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
      }, 4200);
    });
    return unsub;
  }, []);

  if (banners.length === 0) return null;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.container, { top: Math.max(insets.top, 10) + 8 }]}
    >
      {banners.map((banner) => {
        const palette = CATEGORY_COLORS[banner.category] || CATEGORY_COLORS.info;
        return (
          <AnimatedButton
            key={banner.id}
            elevated
            shadowOffset={4}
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
                borderColor: THEME.border,
              },
            ]}
          >
            <View style={[styles.sideStripe, { backgroundColor: palette.border }]} />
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
          </AnimatedButton>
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
    gap: SPACE.sm,
  },
  toast: {
    width: '100%',
    maxWidth: 460,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    borderRadius: RADIUS.md,
    paddingRight: SPACE.md,
    paddingVertical: SPACE.md,
    paddingLeft: SPACE.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.sm,
    ...SHADOW.lg,
  },
  sideStripe: {
    width: 3,
    alignSelf: 'stretch',
    borderRadius: 2,
  },
  textWrap: {
    flex: 1,
  },
  title: {
    ...TYPE.bodyStrong,
    letterSpacing: 0.1,
  },
  body: {
    ...TYPE.caption,
    fontWeight: '500',
    marginTop: 2,
    lineHeight: 16,
  },
  dismiss: {
    fontSize: 13,
    fontWeight: '800',
    paddingHorizontal: 4,
  },
});
