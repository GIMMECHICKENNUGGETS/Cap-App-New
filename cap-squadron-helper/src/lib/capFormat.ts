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

function extractBaseNameAndRank(raw: string): { baseName: string; detectedRank: string | null } {
  let name = (raw || '').trim().replace(/\s+/g, ' ');
  let detectedRank: string | null = null;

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
    return CADET_RANK_MAP[key] || `C/${cleaned.replace(/^c\/\s*/i, '').replace(/\s+/g, '')}`;
  }
  const found = SENIOR_RANKS.find((r) => r.regex.test(cleaned));
  return found ? found.canonical : cleaned;
}

export function formatCapMemberName(rawName?: string | null, explicitRank?: string | null): string {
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
