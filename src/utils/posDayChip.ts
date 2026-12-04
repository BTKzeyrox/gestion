// Caisse C11.5 : la petite pastille « Aujourd'hui · 12 ventes · 184 500 Ar » toujours visible sous le titre. Règles pures. Plan : TODO_CAISSE.md (C11.5, décision D4 : total NET des retours).
// Utilisé par : components/pos/PosDayChip.tsx (page du responsable ET écran vendeur). Contrôlé par : npm run check:pos-day-chip.
// Pour modifier : une vente entièrement annulée ou retournée ne compte pas dans le nombre de ventes ; le total est « ventes moins argent rendu » ; JAMAIS de marge ni de prix d'achat (le vendeur ne les voit pas).
import type { SaleView } from './pos';
import type { SellerSale } from './posSeller';
import { formatCurrencyAr } from './formatUtils';

export interface DayChipData { count: number; net: number }
const live = (state: string): boolean => state !== 'cancelled' && state !== 'returned';
const fin = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? n : 0);

/** Page du responsable : les ventes de CE jour (relues dans les écritures). Nombre = ventes non annulées ; net = ce que les clients ont payé moins ce qui a été rendu (crédit compris). */
export function adminDayChip(sales: ReadonlyArray<Pick<SaleView, 'date' | 'total' | 'returnedAmount' | 'state'>>, date: string): DayChipData {
  let count = 0, total = 0, returned = 0;
  for (const s of sales) {
    if (s.date !== date) continue;
    if (live(s.state)) count++;
    total += fin(s.total); returned += fin(s.returnedAmount);
  }
  return { count, net: Math.max(0, total - returned) };
}

/** Écran vendeur : SES ventes d'aujourd'hui (le serveur ne renvoie que celles-là), même règle que l'onglet « Mes ventes ». */
export function sellerDayChip(sales: ReadonlyArray<Pick<SellerSale, 'total' | 'returned' | 'state'>>): DayChipData {
  let count = 0, total = 0, returned = 0;
  for (const s of sales) { if (live(s.state)) count++; total += fin(s.total); returned += fin(s.returned); }
  return { count, net: Math.max(0, total - returned) };
}

/** Le texte de la pastille (français ou anglais via `t`). Aucune vente : « aucune vente ». */
export function dayChipText(d: DayChipData, t: (fr: string, en: string) => string): string {
  const head = t('Aujourd\'hui', 'Today');
  const count = Math.max(0, Math.floor(fin(d?.count))), net = Math.max(0, fin(d?.net)); // jamais de NaN ni de nombre négatif à l'écran
  if (count <= 0 && net <= 0) return `${head} · ${t('aucune vente', 'no sale yet')}`;
  return `${head} · ${count} ${count > 1 ? t('ventes', 'sales') : t('vente', 'sale')} · ${formatCurrencyAr(net)}`;
}
