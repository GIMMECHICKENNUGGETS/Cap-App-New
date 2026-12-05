import { MemberTypeConfig, Squadron, SquadronMember } from '@/types/squadron';

const CADET_RANK_MAP: Record<string, string> = {
  'c/cadet': 'Cadet',
  'c/ab': 'C/AB',
  'c/amn': 'C/Amn',
  'c/a1c': 'C/A1C',
  'c/sra': 'C/SrA',
  'c/ssgt': 'C/SSgt',
  'c/tsgt': 'C/TSgt',
  'c/msgt': 'C/MSgt',
  'c/smsgt': 'C/SMSgt',
  'c/cmsgt': 'C/CMSgt',
  'c/2dlt': 'C/2dLt',
  'c/2ndlt': 'C/2dLt',
  'c/1stlt': 'C/1stLt',
  'c/capt': 'C/Capt',
  'c/maj': 'C/Maj',
  'c/ltcol': 'C/LtCol',
  'c/col': 'C/Col',
};

const SENIOR_RANKS: Array<{ regex: RegExp; canonical: string }> = [
  { regex: /^(?:2d\s*lt|2nd\s*lt|second\s*lieutenant)\b/i, canonical: '2d Lt' },
  { regex: /^(?:1st\s*lt|first\s*lieutenant)\b/i, canonical: '1st Lt' },
  { regex: /^(?:capt|captain)\b/i, canonical: 'Capt' },
  { regex: /^(?:maj|major)\b/i, canonical: 'Maj' },
  { regex: /^(?:lt\s*col|lieutenant\s*colonel)\b/i, canonical: 'Lt Col' },
  { regex: /^(?:col|colonel)\b/i, canonical: 'Col' },
  { regex: /^(?:brig\s*gen|brigadier\s*general)\b/i, canonical: 'Brig Gen' },
  { regex: /^(?:maj\s*gen|major\s*general)\b/i, canonical: 'Maj Gen' },
  { regex: /^(?:tfo|technical\s*flight\s*officer)\b/i, canonical: 'TFO' },
  { regex: /^(?:sfo|senior\s*flight\s*officer)\b/i, canonical: 'SFO' },
  { regex: /^(?:fo|flight\s*officer)\b/i, canonical: 'FO' },
  { regex: /^(?:ssgt|staff\s*sergeant)\b/i, canonical: 'SSgt' },
  { regex: /^(?:tsgt|technical\s*sergeant)\b/i, canonical: 'TSgt' },
  { regex: /^(?:msgt|master\s*sergeant)\b/i, canonical: 'MSgt' },
  { regex: /^(?:smsgt|senior\s*master\s*sergeant)\b/i, canonical: 'SMSgt' },
  { regex: /^(?:cmsgt|chief\s*master\s*sergeant)\b/i, canonical: 'CMSgt' },
  { regex: /^(?:sm|senior\s*member)\b/i, canonical: 'SM' },
];

export const DEFAULT_MEMBER_TYPES: MemberTypeConfig[] = [
  {
    id: 'cadet',
    label: 'Cadet',
    canViewRoster: true,
    canViewChain: true,
    canManagePromotions: false,
    isSystem: true,
  },
  {
    id: 'senior',
    label: 'Senior Member',
    canViewRoster: true,
    canViewChain: true,
    canManagePromotions: false,
    isSystem: true,
  },
  {
    id: 'other',
    label: 'Other',
    canViewRoster: false,
    canViewChain: false,
    canManagePromotions: false,
    isSystem: true,
  },
];

/**
 * Infers the default CAP account type ('cadet' | 'senior' | 'other') on sign-up / join:
 * - Cadet: email domain contains 'cadet' (e.g. @cawgcadets.org) OR name/rank has a C/<rank> / Cadet rank.
 * - Senior: no 'C/' in name/rank, and name or rank includes a recognized CAP senior rank.
 * - Other: otherwise.
 */
export function inferCapAccountType(
  email?: string | null,
  rawName?: string | null,
  explicitRank?: string | null
): 'cadet' | 'senior' | 'other' {
  const normalizedEmail = (email || '').trim().toLowerCase();
  const domain = normalizedEmail.includes('@')
    ? normalizedEmail.split('@')[1] || ''
    : '';
  const name = (rawName || '').trim();
  const rank = (explicitRank || '').trim();
  const combined = `${rank} ${name}`.trim();

  const hasCadetSlash =
    /(?:^|\s|,)c\/\s*(?:cadet|ab|amn|a1c|sra|ssgt|tsgt|msgt|smsgt|cmsgt|2d\s*lt|2nd\s*lt|1st\s*lt|capt|maj|lt\s*col|col)(?:\s|$|,)/i.test(
      combined
    ) || /(?:^|\s|,)c\/[a-z0-9]+/i.test(combined);

  const hasCadetWordRank = /^cadet$/i.test(rank) || /^cadet\s+/i.test(name);
  const isCadetEmail = domain.includes('cadet');

  if (hasCadetSlash || hasCadetWordRank || isCadetEmail) {
    return 'cadet';
  }

  const seniorTokenPattern =
    /(?:^|\s|,)(?:2d\s*lt|2nd\s*lt|second\s*lieutenant|1st\s*lt|first\s*lieutenant|capt|captain|maj\s*gen|major\s*general|brig\s*gen|brigadier\s*general|lt\s*col|lieutenant\s*colonel|maj|major|col|colonel|cmsgt|chief\s*master\s*sergeant|smsgt|senior\s*master\s*sergeant|msgt|master\s*sergeant|tsgt|technical\s*sergeant|ssgt|staff\s*sergeant|sfo|senior\s*flight\s*officer|tfo|technical\s*flight\s*officer|fo|flight\s*officer|sm|senior\s*member)(?:\s|$|,)/i;

  if (!/\bc\//i.test(combined) && seniorTokenPattern.test(combined)) {
    return 'senior';
  }

  return 'other';
}

export function normalizeSquadronMemberTypes(
  rawTypes?: MemberTypeConfig[] | null
): MemberTypeConfig[] {
  const input = Array.isArray(rawTypes) ? rawTypes : [];
  if (input.length === 0) {
    return DEFAULT_MEMBER_TYPES.map((t) => ({ ...t }));
  }

  const seen = new Set<string>();
  const normalized: MemberTypeConfig[] = [];

  for (const item of input) {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) continue;
    const id = item.id.trim();
    if (seen.has(id)) continue;
    seen.add(id);

    const builtin = DEFAULT_MEMBER_TYPES.find((d) => d.id === id);
    normalized.push({
      id,
      label:
        typeof item.label === 'string' && item.label.trim()
          ? item.label.trim()
          : builtin?.label || id,
      canViewRoster:
        typeof item.canViewRoster === 'boolean'
          ? item.canViewRoster
          : Boolean(builtin?.canViewRoster),
      canViewChain:
        typeof item.canViewChain === 'boolean'
          ? item.canViewChain
          : Boolean(builtin?.canViewChain),
      canManagePromotions:
        typeof item.canManagePromotions === 'boolean'
          ? item.canManagePromotions
          : Boolean(builtin?.canManagePromotions),
      isSystem: Boolean(builtin?.isSystem || item.isSystem),
    });
  }

  for (const builtin of DEFAULT_MEMBER_TYPES) {
    if (!seen.has(builtin.id)) {
      normalized.push({ ...builtin });
    }
  }

  return normalized;
}

export function getMemberTypePermissions(
  squadron: Squadron | null | undefined,
  member: SquadronMember | null | undefined,
  isAdmin: boolean,
  isDevUser = false
): {
  memberType: MemberTypeConfig;
  canViewRoster: boolean;
  canViewChain: boolean;
  canManagePromotions: boolean;
} {
  const types = normalizeSquadronMemberTypes(squadron?.member_types);
  const typeId = member?.account_type || 'other';
  const matched =
    types.find((t) => t.id === typeId) ||
    types.find((t) => t.id === 'other') ||
    DEFAULT_MEMBER_TYPES[2];

  if (isAdmin || isDevUser) {
    return {
      memberType: matched,
      canViewRoster: true,
      canViewChain: true,
      canManagePromotions: true,
    };
  }

  return {
    memberType: matched,
    canViewRoster: Boolean(matched.canViewRoster),
    canViewChain: Boolean(matched.canViewChain),
    canManagePromotions: Boolean(
      member?.can_manage_promotions || matched.canManagePromotions
    ),
  };
}

/**
 * Returns true if the member's formatted name or rank represents a CAP Cadet Officer
 * (C/2dLt, C/1stLt, C/Capt, C/Maj, C/LtCol, C/Col).
 */
export function isCadetOfficerNameOrRank(
  fullName?: string | null,
  explicitRank?: string | null
): boolean {
  const combined = `${explicitRank || ''} ${fullName || ''}`.trim();
  return /(?:^|\s|,)c\/\s*(?:2d\s*lt|2nd\s*lt|1st\s*lt|capt|maj|lt\s*col|col)(?:\s|$|,)/i.test(
    combined
  );
}

/**
 * Classifies a cadet grade into 'airman_nco' (Cadet through C/CMSgt) vs 'officer' (C/2dLt through C/Col).
 */
export function getCadetRankTier(grade?: string | null): 'airman_nco' | 'officer' {
  const g = (grade || '').trim();
  if (/^c\/(?:2dlt|2ndlt|1stlt|capt|maj|ltcol|col)$/i.test(g.replace(/\s+/g, ''))) {
    return 'officer';
  }
  return 'airman_nco';
}

function extractBaseNameAndRank(raw: string): {
  baseName: string;
  detectedRank: string | null;
} {
  let name = (raw || '').trim().replace(/\s+/g, ' ');
  let detectedRank: string | null = null;

  // Handle Google Workspace CAP format: "Last, First C/2dLt" or "Last, First Maj"
  const trailingCadetMatch = name.match(
    /^([^,]+),\s*(.+?)\s+(c\/\s*(?:cadet|ab|amn|a1c|sra|ssgt|tsgt|msgt|smsgt|cmsgt|2d\s*lt|2nd\s*lt|1st\s*lt|capt|maj|lt\s*col|col))$/i
  );
  if (trailingCadetMatch) {
    const [, lastPart, firstPart, rawCadetRank] = trailingCadetMatch;
    const key = rawCadetRank.replace(/\s+/g, '').toLowerCase();
    detectedRank =
      CADET_RANK_MAP[key] ||
      `C/${rawCadetRank.replace(/^c\/\s*/i, '').replace(/\s+/g, '')}`;
    name = `${firstPart.trim()} ${lastPart.trim()}`.replace(/\s+/g, ' ').trim();
    return { baseName: name, detectedRank };
  }

  const trailingSeniorMatch = name.match(
    /^([^,]+),\s*(.+?)\s+(2d\s*lt|2nd\s*lt|1st\s*lt|capt|lt\s*col|brig\s*gen|maj\s*gen|maj|col|cmsgt|smsgt|msgt|tsgt|ssgt|sfo|tfo|fo|sm)$/i
  );
  if (trailingSeniorMatch) {
    const [, lastPart, firstPart, rawSeniorRank] = trailingSeniorMatch;
    const found = SENIOR_RANKS.find((r) => r.regex.test(rawSeniorRank));
    detectedRank = found ? found.canonical : rawSeniorRank;
    name = `${firstPart.trim()} ${lastPart.trim()}`.replace(/\s+/g, ' ').trim();
    return { baseName: name, detectedRank };
  }

  const reversedSeniorMatch = name.match(
    /^(Lt|Col|Gen)\s+(.+?)\s+(2d|2nd|1st|Lt|Brig|Maj)\s+([A-Za-z'-]+)$/i
  );
  if (reversedSeniorMatch) {
    const [, suffix, firstPart, prefix, lastName] = reversedSeniorMatch;
    const combined = `${prefix} ${suffix}`;
    const found = SENIOR_RANKS.find((r) => r.regex.test(combined));
    detectedRank = found ? found.canonical : combined;
    name = `${firstPart} ${lastName}`.replace(/\s+/g, ' ').trim();
    return { baseName: name, detectedRank };
  }

  let changed = true;
  while (changed) {
    changed = false;

    const cadetMatch = name.match(
      /^(?:c\/\s*(cadet|ab|amn|a1c|sra|ssgt|tsgt|msgt|smsgt|cmsgt|2d\s*lt|2nd\s*lt|1st\s*lt|capt|maj|lt\s*col|col)|cadet)\s+(.+)$/i
    );
    if (cadetMatch) {
      const key = cadetMatch[1]
        ? `c/${cadetMatch[1].replace(/\s+/g, '').toLowerCase()}`
        : 'c/cadet';
      detectedRank =
        CADET_RANK_MAP[key] ||
        (cadetMatch[1] ? `C/${cadetMatch[1].replace(/\s+/g, '')}` : 'Cadet');
      name = cadetMatch[2].trim();
      changed = true;
      continue;
    }

    for (const rankEntry of SENIOR_RANKS) {
      const match = name.match(rankEntry.regex);
      if (match) {
        const rest = name.slice(match[0].length).trim();
        if (rest) {
          detectedRank = rankEntry.canonical;
          name = rest;
          changed = true;
          break;
        }
      }
    }

    if (!changed && /^(?:lt|gen)\s+/i.test(name)) {
      const rest = name.replace(/^(?:lt|gen)\s+/i, '').trim();
      if (rest) {
        if (!detectedRank) {
          detectedRank = name.match(/^(lt|gen)/i)?.[1] || null;
        }
        name = rest;
        changed = true;
      }
    }
  }

  return { baseName: name, detectedRank };
}

function normalizeExplicitRank(rank: string): string {
  const cleaned = rank.trim().replace(/\s+/g, ' ');
  const key = cleaned.replace(/\s+/g, '').toLowerCase();
  if (key === 'cadet' || key.startsWith('c/')) {
    return (
      CADET_RANK_MAP[key] ||
      `C/${cleaned.replace(/^c\/\s*/i, '').replace(/\s+/g, '')}`
    );
  }
  const found = SENIOR_RANKS.find((r) => r.regex.test(cleaned));
  return found ? found.canonical : cleaned;
}

export function formatCapMemberName(
  rawName?: string | null,
  explicitRank?: string | null
): string {
  const trimmed = (rawName || '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return 'Cadet / Member';

  const { baseName, detectedRank } = extractBaseNameAndRank(trimmed);
  let finalRank = detectedRank;

  if (explicitRank && explicitRank.trim()) {
    const normalized = normalizeExplicitRank(explicitRank);
    if (!(detectedRank && /^(?:lt|gen)$/i.test(normalized.trim()))) {
      finalRank = normalized;
    }
  }

  return finalRank ? `${finalRank} ${baseName}`.trim() : baseName;
}

/**
 * Strips non-digits from a CAPID input string.
 */
export function sanitizeCapIdInput(raw?: string | null): string {
  return (raw || '').replace(/[^0-9]/g, '').slice(0, 8);
}

/**
 * Validates that a CAPID is 5–8 numeric digits (standard CAPIDs are 6 digits).
 */
export function isValidCapId(raw?: string | null): boolean {
  const digits = sanitizeCapIdInput(raw);
  return digits.length >= 5 && digits.length <= 8;
}

