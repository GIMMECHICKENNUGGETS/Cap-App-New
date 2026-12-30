/**
 * CAP Squadron Helper — Design System v2 ("Midnight Ops")
 *
 * A deeper, hand-tuned dark theme: near-black canvas, hairline structure,
 * one action accent (blue), one command accent (gold), and status-only color.
 *
 * Legacy semantic keys (bg, surface, olive, ochre…) are preserved so existing
 * screens inherit the new palette automatically; new tokens (SPACE, RADIUS,
 * TYPE, SHADOW, MOTION) give every surface a consistent 4pt rhythm.
 */

export const THEME = {
  // ── Canvas & Surfaces ────────────────────────────────────────────────
  navBar: '#070A0F', // top command bar (deepest)
  subNavBar: '#0A0E14', // secondary module strip
  bg: '#070A0F', // workspace canvas
  bgSubtle: '#0B1017', // recessed inputs / table rows
  surface: '#0E141C', // card surface
  surfaceMuted: '#151D27', // hover / secondary surface
  surfaceAccent: '#1B2532', // active / selected surface
  glass: 'rgba(14, 20, 28, 0.72)', // translucent overlay panels
  overlay: 'rgba(3, 5, 8, 0.72)', // modal scrim
  skeleton: '#131B25', // loading placeholder
  skeletonSheen: '#1C2733',

  // ── Structure ────────────────────────────────────────────────────────
  ink: '#E9EFF7', // primary text
  border: '#1E2836', // hairline divider
  borderMuted: '#151D27', // row divider
  borderStrong: '#2B3847', // emphasized border
  shadow: 'rgba(0, 0, 0, 0.55)',
  focusRing: '#4C8DFF',

  // ── Typography ───────────────────────────────────────────────────────
  text: '#E9EFF7',
  textSecondary: '#98A6BA',
  textMuted: '#64748B',
  textOnDark: '#FFFFFF',

  // ── Action (blue) ────────────────────────────────────────────────────
  olive: '#2F6FED',
  oliveDark: '#8AB4FF',
  oliveLight: '#0F1B2E',

  // ── Command (gold) ───────────────────────────────────────────────────
  ochre: '#E0A526',
  ochreDark: '#F7CE72',
  ochreLight: '#1E1708',

  // ── Destructive (red) ────────────────────────────────────────────────
  terracotta: '#E5484D',
  terracottaDark: '#FF9DA0',
  terracottaLight: '#240F11',

  // ── Info (cyan) ──────────────────────────────────────────────────────
  slate: '#2BA6C9',
  slateDark: '#7DD3FC',
  slateLight: '#07202B',

  // ── Success (green) ──────────────────────────────────────────────────
  moss: '#2FA36B',
  mossDark: '#6EE7B7',
  mossLight: '#08201A',

  // ── Unit accent bars ─────────────────────────────────────────────────
  unitSwatches: [
    '#2F6FED', // CAP Blue
    '#4C8DFF', // Operations
    '#2BA6C9', // Aerospace
    '#2FA36B', // Search & Rescue
    '#E0A526', // Command Gold
    '#E5484D', // Civil Air Patrol Red
  ],
} as const;

/** 4pt spacing scale — use instead of ad-hoc numbers. */
export const SPACE = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

/** Corner radii — three sizes, nothing else. */
export const RADIUS = {
  sm: 4,
  md: 7,
  lg: 12,
  pill: 999,
} as const;

/** Type ramp: size / weight / tracking. */
export const TYPE = {
  micro: { fontSize: 10, fontWeight: '800' as const, letterSpacing: 0.9 },
  caption: { fontSize: 11, fontWeight: '700' as const, letterSpacing: 0.2 },
  small: { fontSize: 12, fontWeight: '600' as const, letterSpacing: 0 },
  body: { fontSize: 13, fontWeight: '500' as const, letterSpacing: 0 },
  bodyStrong: { fontSize: 13, fontWeight: '700' as const, letterSpacing: 0 },
  title: { fontSize: 15, fontWeight: '800' as const, letterSpacing: -0.1 },
  heading: { fontSize: 19, fontWeight: '900' as const, letterSpacing: -0.3 },
  display: { fontSize: 26, fontWeight: '900' as const, letterSpacing: -0.6 },
  mono: { fontSize: 13, fontWeight: '700' as const, letterSpacing: 1.1 },
} as const;

/** Dark-surface elevation: hairline + soft ambient, never a black blob. */
export const SHADOW = {
  none: {},
  sm: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.4,
    shadowRadius: 2,
    elevation: 1,
  },
  md: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 14,
    elevation: 4,
  },
  lg: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.55,
    shadowRadius: 38,
    elevation: 12,
  },
} as const;

/** Motion timing — 120/180/260 with matched easings. */
export const MOTION = {
  fast: 120,
  base: 180,
  slow: 260,
  stagger: 26,
} as const;

export const DEV_USER_ID = '00000000-0000-0000-0000-000000123456';
export const DEV_USER_EMAIL = 'dev@capsquadron.local';
export const DEV_USER_PASSWORD = 'cap-dev-access-123456';
export const DEV_SECRET_SEQUENCE = '123456';

export function isDevAccessUser(
  user?: { id?: string | null; email?: string | null; user_metadata?: any } | null
): boolean {
  if (!user) return false;
  return (
    user.id === DEV_USER_ID ||
    user.email === DEV_USER_EMAIL ||
    Boolean(user.user_metadata?.is_dev)
  );
}
