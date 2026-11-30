export const THEME = {
  // Surfaces (Warm field-manual paper & stone)
  bg: '#F2EDE2',
  bgSubtle: '#E8E1D1',
  surface: '#FBF8F1',
  surfaceMuted: '#EFE9DB',
  surfaceAccent: '#E2E9DD',

  // Borders & hard offset shadows (Ink / Charcoal)
  ink: '#1F241D',
  border: '#1F241D',
  borderMuted: '#B8B09E',
  shadow: '#1F241D',

  // Typography
  text: '#1F241D',
  textSecondary: '#4A5244',
  textMuted: '#6D7466',
  textOnDark: '#FBF8F1',

  // Natural CAP Field Palette
  olive: '#355238',
  oliveDark: '#263C28',
  oliveLight: '#DDE8DC',

  ochre: '#C87D2F',
  ochreDark: '#9A5B1A',
  ochreLight: '#F7E7CE',

  terracotta: '#B84A39',
  terracottaDark: '#8F3325',
  terracottaLight: '#F9DFDA',

  slate: '#3B5360',
  slateDark: '#283A44',
  slateLight: '#DCE6EC',

  moss: '#2E6A47',
  mossLight: '#D8EFE0',

  // Unit Card Banner Swatches (Natural Earthy Tones)
  unitSwatches: [
    '#355238', // Forest Olive
    '#3B5360', // Field Slate
    '#9E5827', // Warm Terracotta Clay
    '#4A5D3F', // Sage Pine
    '#6B533B', // Saddle Umber
    '#2F4B4E', // Deep Spruce
  ],
};

export const DEV_USER_ID = '00000000-0000-0000-0000-000000123456';
export const DEV_USER_EMAIL = 'dev@capsquadron.local';
export const DEV_USER_PASSWORD = 'cap-dev-access-123456';
export const DEV_SECRET_SEQUENCE = '123456';

export function isDevAccessUser(user?: { id?: string | null; email?: string | null; user_metadata?: any } | null): boolean {
  if (!user) return false;
  return (
    user.id === DEV_USER_ID ||
    user.email === DEV_USER_EMAIL ||
    Boolean(user.user_metadata?.is_dev)
  );
}
