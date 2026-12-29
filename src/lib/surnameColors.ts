// Deterministic museum-archival surname color palette calibrated for contrast on
// both warm parchment (#F7F4EE) and candlelit dark (#151311) surfaces.
const SURNAME_PALETTE: { light: string; dark: string; softLight: string; softDark: string }[] = [
  { light: '#1B4332', dark: '#52B788', softLight: 'rgba(27,67,50,0.12)', softDark: 'rgba(82,183,136,0.18)' }, // Deep Forest Ink
  { light: '#9A3412', dark: '#E07A5F', softLight: 'rgba(154,52,18,0.12)', softDark: 'rgba(224,122,95,0.18)' }, // Terracotta
  { light: '#1E3A8A', dark: '#7AA2F7', softLight: 'rgba(30,58,138,0.12)', softDark: 'rgba(122,162,247,0.18)' }, // Deep Lapis
  { light: '#78350F', dark: '#D4A373', softLight: 'rgba(120,53,15,0.12)', softDark: 'rgba(212,163,115,0.20)' }, // Antique Bronze
  { light: '#6B2148', dark: '#D67FA6', softLight: 'rgba(107,33,72,0.12)', softDark: 'rgba(214,127,166,0.18)' }, // Plum Ink
  { light: '#0F5C6E', dark: '#5BB6C7', softLight: 'rgba(15,92,110,0.12)', softDark: 'rgba(91,182,199,0.18)' }, // Slate Teal
  { light: '#4B5320', dark: '#A7B86A', softLight: 'rgba(75,83,32,0.12)', softDark: 'rgba(167,184,106,0.18)' }, // Archival Olive
  { light: '#7F1D1D', dark: '#DF6C6C', softLight: 'rgba(127,29,29,0.12)', softDark: 'rgba(223,108,108,0.18)' }, // Oxblood
  { light: '#3E4C63', dark: '#94A9C9', softLight: 'rgba(62,76,99,0.12)', softDark: 'rgba(148,169,201,0.18)' }, // Prussian Slate
  { light: '#6C584C', dark: '#C7B2A3', softLight: 'rgba(108,88,76,0.12)', softDark: 'rgba(199,178,163,0.18)' }, // Warm Umber
  { light: '#285943', dark: '#72C2A0', softLight: 'rgba(40,89,67,0.12)', softDark: 'rgba(114,194,160,0.18)' }, // Pine
  { light: '#8A5A00', dark: '#E2B455', softLight: 'rgba(138,90,0,0.12)', softDark: 'rgba(226,180,85,0.18)' }, // Ochre Gold
];

function hashString(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export function normalizeSurnameKey(surname?: string): string {
  const cleaned = (surname || '').trim().toLowerCase();
  return cleaned || 'unknown';
}

export function buildSurnameColorMap(surnames: string[]): Map<string, number> {
  // Rank most common surnames first so top family groups get the most distinct leading hues
  const counts = new Map<string, number>();
  for (const s of surnames) {
    const key = normalizeSurnameKey(s);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const indexMap = new Map<string, number>();
  sorted.forEach(([key], idx) => {
    indexMap.set(key, idx % SURNAME_PALETTE.length);
  });
  return indexMap;
}

export function getSurnameSwatch(
  surname: string | undefined,
  colorMap?: Map<string, number>
): { light: string; dark: string; softLight: string; softDark: string } {
  const key = normalizeSurnameKey(surname);
  const idx = colorMap?.has(key)
    ? (colorMap.get(key) as number)
    : hashString(key) % SURNAME_PALETTE.length;
  return SURNAME_PALETTE[idx % SURNAME_PALETTE.length];
}

export function getSurnameHex(
  surname: string | undefined,
  isDark: boolean,
  colorMap?: Map<string, number>
): string {
  const swatch = getSurnameSwatch(surname, colorMap);
  return isDark ? swatch.dark : swatch.light;
}
