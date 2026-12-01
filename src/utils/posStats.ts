// Caisse C5 : chiffres des graphiques de ventes (ventes par jour, produits les plus vendus, produits qui ne se vendent pas, marge). Règles pures : pas d'écran, pas de serveur, pas d'horloge cachée (`today` et les dates sont donnés).
// Source : les ventes de la Caisse (utils/pos.ts : listSales, dayClosing). Les ventes par jour se lisent dans l'ARGENT (comme la clôture du jour) ; les classements se lisent dans les ventes reconstruites ; les deux donnent le même total (contrôlé).
// Utilisé par : views/admin/graphs/GraphsStock.tsx. Contrôlé par : npm run check:pos-stats.
// Pour modifier : un retour compte pour le jour où l'argent a été rendu (par jour) et pour le jour de la vente (par produit) ; sur une période qui contient les deux, les totaux sont égaux.
import type { CashEntry, Product } from '../types';
import { dayClosing, lineTotal, type DayClosing, type SaleView } from './pos';
import { shiftDate } from './posSales';
import type { StockRow } from './stock';

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Ventes par jour, d'après l'argent : `days` jours qui se terminent à `endDate` (ordre croissant). Net = ventes − argent rendu, comme la clôture du jour. */
export function salesPerDay(cash: CashEntry[], endDate: string, days: number): DayClosing[] {
  const n = Math.max(1, Math.min(120, Math.floor(days)));
  const out: DayClosing[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(dayClosing(cash, shiftDate(endDate, -i)));
  return out;
}

export interface SalesPeriodTotal { sales: number; total: number; returns: number; net: number }
/** Total d'une liste de jours (ou de n'importe quelle suite de clôtures). */
export const sumDays = (d: DayClosing[]): SalesPeriodTotal => ({ sales: d.reduce((t, x) => t + x.sales, 0), total: d.reduce((t, x) => t + x.total, 0), returns: d.reduce((t, x) => t + x.returns, 0), net: d.reduce((t, x) => t + x.net, 0) });

export interface SoldProduct { product: Product; qty: number; amount: number; cost: number | null; margin: number | null }

/**
 * Ce qui s'est vendu entre `start` et `end` (jour de la vente), retours déduits : quantité, argent, coût d'achat (prix d'achat actuel × quantité) et marge.
 * Un produit sans prix d'achat n'a pas de coût ni de marge (null) : on ne devine pas. Un produit inconnu (supprimé) n'est pas dans la liste.
 */
export function soldProducts(sales: SaleView[], products: Product[], start: string, end: string): SoldProduct[] {
  const byId = new Map(products.map(p => [p.id, p]));
  const acc = new Map<string, { qty: number; amount: number }>();
  for (const s of sales) {
    if (s.date < start || s.date > end) continue;
    const live = s.lines.filter(l => l.remaining > 0);
    // Argent de chaque ligne : prix du catalogue moins ce qui a été rendu ; avec une remise sur la vente, l'argent net de la vente (payé − rendu) est réparti entre les lignes au prorata (plus grand reste), jamais perdu ni inventé
    const gross = live.map(l => lineTotal(l.qty, l.price) - lineTotal(l.returned, l.price));
    const money = s.discount > 0 ? spread(s.total - s.returnedAmount, gross) : gross;
    live.forEach((l, i) => {
      if (!byId.has(l.product_id)) return;
      const cur = acc.get(l.product_id) ?? { qty: 0, amount: 0 };
      cur.qty = round2(cur.qty + l.remaining);
      cur.amount += money[i]; // même arrondi que l'argent écrit à la vente et au retour
      acc.set(l.product_id, cur);
    });
  }
  return [...acc].map(([id, v]) => {
    const p = byId.get(id)!;
    const cost = p.buy_price_ar > 0 ? Math.round(v.qty * p.buy_price_ar) : null;
    return { product: p, qty: v.qty, amount: v.amount, cost, margin: cost === null ? null : v.amount - cost };
  });
}

/** Argent net vendu sur la période (jour de la vente, retours déduits), même pour un produit disparu : sert à comparer avec l'argent de la caisse. */
export function soldAmount(sales: SaleView[], start: string, end: string): number {
  let t = 0;
  for (const s of sales) if (s.date >= start && s.date <= end) t += s.total - s.returnedAmount; // payé − rendu (sans remise : prix du catalogue moins ce qui a été rendu, comme avant)
  return t;
}

/** Répartit `amount` (Ar entiers) entre des lignes au prorata de `weights`, au plus grand reste : la somme des parts fait exactement `amount`. Poids tous nuls : tout sur la première ligne. */
export function spread(amount: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!weights.length) return [];
  if (sum <= 0) return weights.map((_, i) => (i === 0 ? amount : 0));
  const exact = weights.map(w => (amount * w) / sum);
  const out = exact.map(Math.floor);
  let left = amount - out.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; left > 0 && k < order.length; k++, left--) out[order[k].i] += 1;
  return out;
}

/** Les plus vendus : par argent (puis par quantité, puis par nom). */
export const topSold = (rows: SoldProduct[], n = 5): SoldProduct[] => rows.slice().sort((a, b) => b.amount - a.amount || b.qty - a.qty || a.product.name.localeCompare(b.product.name)).slice(0, n);

/** Produits qui ne se vendent pas : du stock (quantité > 0) mais aucune vente nette sur la période. Les plus chers en stock d'abord (argent immobilisé). */
export function unsoldProducts(rows: StockRow[], sold: SoldProduct[], n = 5): StockRow[] {
  const sellers = new Set(sold.filter(s => s.qty > 0).map(s => s.product.id));
  return rows.filter(r => r.qty > 0 && !sellers.has(r.product.id)).sort((a, b) => b.value - a.value || a.product.name.localeCompare(b.product.name)).slice(0, n);
}

export interface MarginSummary { amount: number; cost: number; margin: number; pct: number | null; withoutCost: number; withoutCostAmount: number }
/** Marge = vente − achat, sur les produits qui ont un prix d'achat. Les autres sont comptés à part (jamais mélangés dans le pourcentage). */
export function marginSummary(rows: SoldProduct[]): MarginSummary {
  let amount = 0, cost = 0, withoutCost = 0, withoutCostAmount = 0;
  for (const r of rows) {
    if (r.cost === null) { withoutCost += 1; withoutCostAmount += r.amount; continue; }
    amount += r.amount; cost += r.cost;
  }
  const margin = amount - cost;
  return { amount, cost, margin, pct: amount > 0 ? Math.round((margin / amount) * 1000) / 10 : null, withoutCost, withoutCostAmount };
}

/** Les meilleures marges (en argent), seulement les produits avec un prix d'achat. */
export const topMargin = (rows: SoldProduct[], n = 5): SoldProduct[] => rows.filter(r => r.margin !== null).sort((a, b) => (b.margin as number) - (a.margin as number) || a.product.name.localeCompare(b.product.name)).slice(0, n);
