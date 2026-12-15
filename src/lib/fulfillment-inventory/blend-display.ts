/** Presentation aliases only. Keep saved product, source row and price identities intact. */
const blendNames: Readonly<Record<string, string>> = {
  KLW80: 'KLOW',
  KLOW80: 'KLOW',
  GLOW70: 'GLOW',
  BB10: 'Wolverine',
  BB20: 'Wolverine',
};

export function blendDisplayName(name: string, sourceCode: string): string {
  const blend = blendNames[sourceCode.trim().toUpperCase()];
  if (!blend || new RegExp(`^${blend}\\b`, 'i').test(name)) return name;
  return `${blend} — ${name}`;
}
