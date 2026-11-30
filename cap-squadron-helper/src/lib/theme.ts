export const THEME = {
  // Surfaces (Aviation Horizon — Crisp Cloud & Soft Slate)
  bg: '#EEF3F9',
  bgSubtle: '#E2EBF5',
  surface: '#FFFFFF',
  surfaceMuted: '#F2F6FB',
  surfaceAccent: '#E3EDFA',

  // Borders & soft aerospace shadows (Deep Navy Ink)
  ink: '#132640',
  border: '#CBD8E8',
  borderMuted: '#D9E3EF',
  shadow: 'rgba(19, 38, 64, 0.14)',

  // Typography
  text: '#132640',
  textSecondary: '#475B75',
  textMuted: '#6D819B',
  textOnDark: '#FFFFFF',

  // Switched-Up CAP Aerospace Blue, Rescue Amber & Crimson Palette
  // (Semantic token names preserved so existing screens adapt seamlessly)
  olive: '#1E4B85', // Primary CAP Aerospace Navy
  oliveDark: '#13345F', // Deep Command Navy
  oliveLight: '#DCE9FA', // Sky Tint

  ochre: '#E59524', // Rescue / Insignia Gold-Amber
  ochreDark: '#9E5E08', // Deep Amber
  ochreLight: '#FEF2DC', // Soft Gold Tint

  terracotta: '#C93B4B', // CAP Crimson Red
  terracottaDark: '#962230', // Deep Crimson
  terracottaLight: '#FDE6E9', // Soft Rose Tint

  slate: '#2E6F95', // Horizon Teal-Slate
  slateDark: '#1E4C68', // Deep Teal-Slate
  slateLight: '#DFF0F8', // Mist Cyan Tint

  moss: '#1D7C5D', // Airfield Emerald
  mossLight: '#DCF4EB', // Mint Tint

  // Unit Card Banner Swatches (Aviation & Aerospace Tones)
  unitSwatches: [
    '#1E4B85', // CAP Command Navy
    '#25638A', // Stratosphere Blue
    '#1F6A5E', // SAR Emerald Teal
    '#8C2D46', // Insignia Maroon
    '#3B4A7A', // Night Flight Indigo
    '#9E5E16', // Flight Suit Bronze
  ],
};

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
