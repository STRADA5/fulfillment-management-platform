/** Presentation aliases only. Keep saved product, source row and price identities intact. */
const blendNames: Readonly<Record<string, string>> = {
  KLW80: 'KLOW',
  KLOW80: 'KLOW',
  GLOW70: 'GLOW',
  BB10: 'Wolverine',
  BB20: 'Wolverine',
};

const legacyCompositionCorrections: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bBBC157\b/gi, 'BPC-157'],
  [/\bBPC157\b/gi, 'BPC-157'],
  [/\bGHK[_ -]?CO(?=\d|\b)/gi, 'GHK-CU'],
  [/\bGHK[_ -]?CU(?=\d|\b)/gi, 'GHK-CU'],
  [/\bTB500\b/gi, 'TB-500'],
];

/** Normalize legacy composition text for display only; source rows and price identities stay unchanged. */
export function normalizeBlendCompositionName(name: string): string {
  const hasLegacyCompositionToken = legacyCompositionCorrections.some(([pattern]) => {
    pattern.lastIndex = 0;
    const matched = pattern.test(name);
    pattern.lastIndex = 0;
    return matched;
  });
  const corrected = legacyCompositionCorrections.reduce(
    (value, [pattern, replacement]) => value.replace(pattern, replacement),
    name,
  );
  if (!hasLegacyCompositionToken) return corrected;
  return corrected
    .replace(/([A-Za-z])(?=\d)/g, '$1 ')
    .replace(/(\d)(?=mg\b)/gi, '$1 ')
    .replace(/\s*\+\s*/g, ' + ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function blendDisplayName(name: string, sourceCode: string): string {
  const blend = blendNames[sourceCode.trim().toUpperCase()];
  const displayName = normalizeBlendCompositionName(name);
  if (!blend || new RegExp(`^${blend}\\b`, 'i').test(displayName)) return displayName;
  return `${blend} — ${displayName}`;
}
