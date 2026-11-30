export const THEME = {
  // CAP eServices-Inspired Dark Portal Surfaces
  navBar: '#0B111B', // eServices Top Command Bar (Deepest Charcoal-Navy)
  subNavBar: '#121B29', // eServices Secondary Menu / Module Strip
  bg: '#0E1520', // Clean Dark Slate Workspace Background
  bgSubtle: '#131D2C', // Recessed Input / Table Row Background
  surface: '#172233', // Clean Portal Card Surface
  surfaceMuted: '#1E2C42', // Subtle Hover / Secondary Surface
  surfaceAccent: '#233550', // Highlighted Active Surface

  // Crisp 1px Borders, High-Readability Text & Minimal Shadow
  ink: '#F8FAFC', // High-Contrast Crisp White
  border: '#2A3B54', // Clean eServices Structural Divider
  borderMuted: '#202E44', // Subtle Row Divider
  shadow: 'rgba(0, 0, 0, 0.35)',

  // Typography
  text: '#F8FAFC',
  textSecondary: '#B6C4D6',
  textMuted: '#7E91AA',
  textOnDark: '#FFFFFF',

  // CAP eServices Functional Palette
  // (Semantic token names preserved across tabs)
  olive: '#1E5AA8', // CAP eServices Action Blue
  oliveDark: '#7EB8FF', // Accessible Sky-Blue Link / Label Text on Dark
  oliveLight: '#172E4F', // Subtle Blue Tint Surface

  ochre: '#D99B06', // CAP Command Gold Accent
  ochreDark: '#FCD34D', // Crisp Gold Text on Dark
  ochreLight: '#33270B', // Subtle Gold Tint Surface

  terracotta: '#C82333', // CAP Alert Red
  terracottaDark: '#FCA5A5', // Accessible Light Red Text
  terracottaLight: '#3A151C', // Subtle Alert Tint Surface

  slate: '#2E7D9B', // Operations / Info Cyan-Slate
  slateDark: '#7DD3FC', // Crisp Info Text
  slateLight: '#132D3D', // Subtle Info Surface

  moss: '#1E8E5A', // Ready / Approved Green
  mossLight: '#113024', // Subtle Green Tint Surface

  // Clean eServices Unit Accent Bars
  unitSwatches: [
    '#1E5AA8', // CAP Blue
    '#2563EB', // Operations Royal
    '#0284C7', // Aerospace Sky
    '#1E8E5A', // Search & Rescue Green
    '#D99B06', // Command Gold
    '#B91C1C', // Civil Air Patrol Red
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
