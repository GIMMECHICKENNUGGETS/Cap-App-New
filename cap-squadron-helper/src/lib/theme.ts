export const THEME = {
  // Dark Civil Air Patrol Tactical Aerospace Surfaces
  bg: '#08111F', // Deep CAP Night Aerospace Navy
  bgSubtle: '#0D1A2E', // Dark Hangar Slate-Navy
  surface: '#11223B', // CAP Command Card Navy
  surfaceMuted: '#172E4D', // Elevated Tactical Panel
  surfaceAccent: '#1E3A61', // Highlighted CAP Panel

  // High-contrast dark-mode text, crisp steel borders & blocky shadows
  ink: '#F1F5FB', // Primary Crisp Insignia White-Silver
  border: '#2B4870', // Tactical Steel-Navy Border
  borderMuted: '#1F3656', // Subtle Panel Divider
  shadow: '#030811', // Solid Deep Navy Block Shadow

  // Typography
  text: '#F1F5FB',
  textSecondary: '#A8BDD8',
  textMuted: '#738EAE',
  textOnDark: '#FFFFFF',

  // CAP-Inspired Insignia Color Scheme
  // (Semantic token names preserved so all tabs/components pick up the Dark CAP palette)
  olive: '#2364AA', // CAP Command Ultramarine / USAF Aerospace Blue
  oliveDark: '#7EB6FF', // Bright Sky-Silver Highlight for headings/accents on dark cards
  oliveLight: '#18375E', // Deep CAP Blue Tint Surface

  ochre: '#EAB308', // CAP Insignia / Command Gold
  ochreDark: '#FDE047', // Bright Gold Text on dark pills
  ochreLight: '#362C0D', // Dark Brass / Gold Tint Surface

  terracotta: '#D72638', // CAP Propeller Crimson Red
  terracottaDark: '#FF858F', // High-contrast Coral-Crimson text on dark badges
  terracottaLight: '#3D1520', // Dark Crimson Tint Surface

  slate: '#3891A6', // Avionics / Radar Cyan-Blue
  slateDark: '#7CE0F4', // Bright Avionics Cyan Text
  slateLight: '#123344', // Dark Radar Cyan Surface

  moss: '#22A06B', // Airfield / Ops Ready Green
  mossLight: '#113529', // Dark Emerald Tint Surface

  // Unit Card Header Swatches (Dark Civil Air Patrol Squadron Headers)
  unitSwatches: [
    '#163B6E', // CAP Command Blue
    '#7A1C28', // CAP Propeller Crimson
    '#1A4B63', // Aerospace Operations Slate
    '#243B6B', // Stratosphere Navy
    '#174A3E', // Search & Rescue Pine
    '#5E4314', // Command Gold-Bronze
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
