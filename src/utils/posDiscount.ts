// Caisse C9 : remise sur toute la vente (en Ar ou en %), plafond réglable, et arrondi à 50 Ar vers le bas. Règle PURE : aucun écran, aucun réseau, aucune horloge.
// Le résultat est UN seul montant de remise (Ar entiers) : `buildSale` (utils/pos.ts) l'écrit dans les notes des mouvements (« · remise 500 ») et la ligne d'argent « Ventes » est ce que le client a vraiment payé.
// Les retours se font ensuite au prorata de ce qui a été payé (utils/pos.ts : netShare, buildReturn).
// Utilisé par : db/parts/stock.ts (sellCart), components/pos/PosPaySheet.tsx. Contrôle : npm run check:pos-discount.
// Interrupteurs : Réglages > Conditions > Caisse > « Remises » (discounts) et « Arrondi à 50 Ar » (round_50), éteints au départ ; plafond « Remise maximale » (discount_max_pct, 20 % si non réglé).
export type DiscountKind = 'pct' | 'ar' | 'final'; // final = le prix final négocié (le client discute : 6 000 → 5 000) ; la remise est calculée = prix − prix final
export interface DiscountInput { kind: DiscountKind; value: string | number; paid?: Record<string, number> /* prix payé par pièce, par produit (prix par article) : la remise `value` est alors la somme des baisses */; up?: number /* somme des hausses (prix payé plus haut que le prix normal) */ }
export const DEFAULT_MAX_PCT = 20;
export const DEFAULT_UP_PCT = 50; // hausse maximale d'un prix (réglage « Prix plus haut que le prix normal »), en % du prix normal
export const ROUND_STEP = 50;

export type DiscountError = 'value' | 'cap' | 'total';
export type DiscountResult =
  | { ok: true; manual: number; rounding: number; discount: number; total: number }
  | { ok: false; error: DiscountError };

/** Plus grande remise MANUELLE permise : `maxPct` % de la vente, vers le bas (jamais plus de la vente). */
export const manualCap = (gross: number, maxPct: number): number => Math.min(Math.max(0, gross - 1), Math.floor((gross * Math.max(0, Math.min(100, maxPct))) / 100));
/** Plus grande remise TOTALE (manuelle + arrondi) que `buildSale` accepte : le plafond manuel + 49 Ar d'arrondi si l'arrondi est allumé. */
export const totalCap = (gross: number, maxPct: number, round50: boolean): number => Math.min(Math.max(0, gross - 1), manualCap(gross, maxPct) + (round50 ? ROUND_STEP - 1 : 0));

const parseNum = (v: string | number): number => { if (typeof v === 'number') return v; const s = String(v).replace(/\s/g, '').replace(',', '.'); return s === '' || !/^\d+(\.\d+)?$/.test(s) ? NaN : Number(s); };

/**
 * Calcule la remise d'une vente de total `gross` (avant remise).
 * - `enabled` : réglage « Remises » allumé. Éteint : la saisie est ignorée.
 * - Une saisie vide = pas de remise manuelle. « Prix final » : ce que le client paie (au plus le prix) ; la remise = prix − prix final. « % » : plus de 0 et au plus 100 ; « Ar » : un nombre entier d'Ar. Arrondi à l'Ar.
 * - Refus : saisie illisible ('value'), au-dessus du plafond ('cap'), qui ne laisse pas au moins 1 Ar à payer ('total').
 * - `round50` : après la remise manuelle, le total est arrondi VERS LE BAS au multiple de 50 Ar (jamais en dessous de 1 Ar) ; l'arrondi s'ajoute à la remise, jamais au prix.
 */
export function computeDiscount(gross: number, input: DiscountInput | undefined, opts: { enabled: boolean; maxPct: number; round50: boolean }): DiscountResult {
  let manual = 0;
  const raw = input && opts.enabled ? String(input.value ?? '').trim() : '';
  if (raw !== '') {
    const n = parseNum(input!.value);
    if (!Number.isFinite(n) || n <= 0 || (input!.kind === 'pct' && n > 100) || (input!.kind === 'final' && Math.round(n) > gross)) return { ok: false, error: 'value' };
    manual = input!.kind === 'pct' ? Math.round((gross * n) / 100) : input!.kind === 'final' ? gross - Math.round(n) : Math.round(n);
    if (input!.kind === 'final' && manual === 0) return { ok: true, manual: 0, rounding: 0, discount: 0, total: gross }; // prix final = prix : pas de remise
    if (manual < 1) return { ok: false, error: 'value' }; // une remise qui s'arrondit à 0 Ar n'est pas une remise
    if (manual >= gross) return { ok: false, error: 'total' };
    if (manual > manualCap(gross, opts.maxPct)) return { ok: false, error: 'cap' };
  }
  const after = gross - manual;
  const rounding = opts.round50 && !input?.paid && after >= ROUND_STEP + 1 ? after % ROUND_STEP : 0; // prix par article : pas d'arrondi en plus
  const discount = manual + rounding;
  return { ok: true, manual, rounding, discount, total: gross - discount };
}
