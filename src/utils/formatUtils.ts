// Petits formats d'affichage : points et scores abrégés (1M), montants en Ar, libellés de badge et de vacation, pluriels.
// Utilisé par : WhyFigure.tsx, MyPayroll.tsx, OperatorSheet.tsx, PostsGrid20.tsx et 30 autres fichiers.
// Pour modifier : fonctions pures (aucun écran, aucun serveur). Un montant d'argent passe par formatCurrencyAr ; ne pas refaire un format à la main ailleurs.

const trimNum = (n: number, digits: number): string => parseFloat(n.toFixed(digits)).toString();

export function formatScoreM(value: number | undefined | null): string {
  if (value === undefined || value === null) return '0';
  const num = Number(value);
  if (isNaN(num)) return '0';
  if (num === 0) return '0';

  const abs = Math.abs(num);
  // Millions : M avec jusqu'à 3 décimales (20 467 000 -> 20.467M, 25 000 000 -> 25M)
  if (abs >= 1_000_000) return `${trimNum(num / 1_000_000, 3)}M`;
  // Milliers : k avec jusqu'à 3 décimales (12 500 -> 12.5k)
  if (abs >= 1_000) return `${trimNum(num / 1_000, 3)}k`;
  return trimNum(num, 2);
}

// Niveau d'un opérateur : la valeur enregistrée reste la même, seul le mot affiché change
export const badgeLabel = (b?: string): string =>
  b === 'Top Booster' ? 'Top opérateur' : b === 'Elite' ? 'Excellent' : b === 'Under Watch' ? 'À suivre' : 'Standard';

export function formatPoints(value: number | undefined | null): string {
  return `${formatScoreM(value)} pts`;
}

/** Écrit un nombre entier tapé avec un espace tous les 3 chiffres : « 12000 » → « 12 000 » (affichage seulement ; la virgule et ce qui suit restent tels quels). */
export const groupDigits = (s: string): string => s.replace(/\d+/, m => m.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0'));
/** Le contraire : retire tous les espaces d'un champ (garde seulement ce que le calcul doit lire). */
export const ungroupDigits = (s: string): string => s.replace(/[\s\u00a0\u202f]/g, '');

export function formatCurrencyAr(amount: number | undefined | null): string {
  if (!amount) return '0 Ar';
  return `${amount.toLocaleString('fr-FR').replace(/\u202f/g, '\u00a0')} Ar`; // espace de milliers plus large (insécable)
}

// « 1 avance », « 2 avances » : accord du pluriel (0 et 1 = singulier)
// « 08:00 » -> « 08 » (affichage court d'un shift : « 08-18 »)
const hh = (t: string) => String(t || '').slice(0, 2);
export const shiftHoursLabel = (shift: 'day' | 'night', cfg: { day_shift_start: string; day_shift_end: string; night_shift_start: string; night_shift_end: string }) =>
  shift === 'day' ? `${hh(cfg.day_shift_start)}-${hh(cfg.day_shift_end)}` : `${hh(cfg.night_shift_start)}-${hh(cfg.night_shift_end)}`;

export const plural = (n: number, one: string, many?: string): string =>
  `${n} ${n > 1 ? many || one + 's' : one}`;
