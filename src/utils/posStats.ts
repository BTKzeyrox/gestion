// Caisse C5 : chiffres des graphiques de ventes (ventes par jour, produits les plus vendus, produits qui ne se vendent pas, marge). Règles pures : pas d'écran, pas de serveur, pas d'horloge cachée (`today` et les dates sont donnés).
// Source : les ventes de la Caisse (utils/pos.ts : listSales, dayClosing). Les ventes par jour se lisent dans l'ARGENT (comme la clôture du jour) ; les classements se lisent dans les ventes reconstruites ; les deux donnent le même total (contrôlé).
// Utilisé par : views/admin/graphs/GraphsStock.tsx. Contrôlé par : npm run check:pos-stats.
// Pour modifier : un retour compte pour le jour où l'argent a été rendu (par jour) et pour le jour de la vente (par produit) ; sur une période qui contient les deux, les totaux sont égaux.
import { isTransferMove } from './stockTransfer';
import type { CashEntry, Product, StockMove } from '../types';
import { dayClosing, isItemSale, lineTotal, parseSaleNote, type DayClosing, type SaleView } from './pos';
import { shiftDate } from './posSales';
import { lossReasonOf, productStorage, stockRows, type StockRow } from './stock';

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
 * Ce qui s'est vendu entre `start` et `end` (jour de la vente), retours déduits : quantité, argent, coût d'achat (celui du jour de la vente s'il est gardé, sinon le prix d'achat actuel) et marge.
 * Un produit sans prix d'achat n'a pas de coût ni de marge (null) : on ne devine pas. Un produit inconnu (supprimé) n'est pas dans la liste.
 */
export function soldProducts(sales: SaleView[], products: Product[], start: string, end: string): SoldProduct[] {
  const byId = new Map(products.map(p => [p.id, p]));
  const acc = new Map<string, { qty: number; amount: number; cost: number; unknown: boolean }>();
  for (const s of sales) {
    if (s.date < start || s.date > end) continue;
    const live = s.lines.filter(l => l.remaining > 0);
    // Argent de chaque ligne : prix du catalogue moins ce qui a été rendu ; avec une remise sur la vente, l'argent net de la vente (payé − rendu) est réparti entre les lignes au prorata (plus grand reste), jamais perdu ni inventé
    const gross = live.map(l => lineTotal(l.qty, l.price) - lineTotal(l.returned, l.price));
    const money = isItemSale(s.lines) ? live.map(l => lineTotal(l.qty, l.paid!) - lineTotal(l.returned, l.paid!)) : s.discount > 0 ? spread(s.total - s.returnedAmount, gross) : gross; // prix par article : l'argent de la ligne est exact
    live.forEach((l, i) => {
      if (!byId.has(l.product_id)) return;
      const cur = acc.get(l.product_id) ?? { qty: 0, amount: 0, cost: 0, unknown: false };
      // Coût du jour de la vente s'il est gardé ; sinon (vente ancienne) le prix d'achat actuel ; sans aucun prix : inconnu
      const unit = l.cost ?? (byId.get(l.product_id)!.buy_price_ar > 0 ? byId.get(l.product_id)!.buy_price_ar : null);
      if (unit === null) cur.unknown = true; else cur.cost += l.remaining * unit;
      cur.qty = round2(cur.qty + l.remaining);
      cur.amount += money[i]; // même arrondi que l'argent écrit à la vente et au retour
      acc.set(l.product_id, cur);
    });
  }
  return [...acc].map(([id, v]) => {
    const p = byId.get(id)!;
    const cost = v.unknown ? null : Math.round(v.cost);
    return { product: p, qty: v.qty, amount: v.amount, cost, margin: cost === null ? null : v.amount - cost };
  });
}

/** Gain des hausses : sur les pièces restantes (retours déduits), ce qui a été payé EN PLUS du prix normal (payé > prix du catalogue). Marche sans prix d'achat. */
export function upGain(sales: SaleView[], start: string, end: string): number {
  let t = 0;
  for (const s of sales) {
    if (s.date < start || s.date > end || !isItemSale(s.lines)) continue;
    for (const l of s.lines) if (l.remaining > 0 && l.paid! > l.price) t += lineTotal(l.remaining, l.paid!) - lineTotal(l.remaining, l.price);
  }
  return t;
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

// ---------- Pertes, bénéfice net, résultat par produit, valeur par stockage ----------
export interface LossRow { product: Product; qty: number; cost: number | null }
export interface LossSummary { rows: LossRow[]; cost: number; withoutCost: number; byReason: { reason: string; qty: number; cost: number }[] }

/**
 * Pertes entre `start` et `end` : les ajustements négatifs (après comptage) et les sorties qui ne sont ni des ventes (ni leurs retours) ni des lignes de travail,
 * comptés au prix d'achat actuel. Un produit sans prix d'achat est listé sans coût (null) et compté à part : on ne devine pas. Un produit inconnu (supprimé) n'est pas compté.
 */
export function lossSummary(moves: StockMove[], products: Product[], start: string, end: string): LossSummary {
  const byId = new Map(products.map(p => [p.id, p]));
  const acc = new Map<string, number>();
  const why = new Map<string, { qty: number; cost: number }>();
  for (const m of moves) {
    if (m.date < start || m.date > end || !byId.has(m.product_id) || m.work_post_id || parseSaleNote(m.note) || isTransferMove(m)) continue; // un transfert n'est pas une perte
    const q = m.type === 'out' ? Math.abs(m.qty) : m.type === 'adjust' && m.qty < 0 ? Math.abs(m.qty) : 0;
    if (q > 0) {
      acc.set(m.product_id, round2((acc.get(m.product_id) ?? 0) + q));
      const r = lossReasonOf(m.note) ?? 'Autre', w = why.get(r) ?? { qty: 0, cost: 0 };
      why.set(r, { qty: round2(w.qty + q), cost: w.cost + Math.round(q * (byId.get(m.product_id)?.buy_price_ar || 0)) });
    }
  }
  const rows: LossRow[] = [...acc].map(([id, qty]) => { const p = byId.get(id)!; return { product: p, qty, cost: p.buy_price_ar > 0 ? Math.round(qty * p.buy_price_ar) : null }; })
    .sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0) || a.product.name.localeCompare(b.product.name));
  return { rows, cost: rows.reduce((t, r) => t + (r.cost ?? 0), 0), withoutCost: rows.filter(r => r.cost === null).length, byReason: [...why].map(([reason, v]) => ({ reason, ...v })).sort((x, y) => y.cost - x.cost) };
}

export interface ProfitSummary { sold: number; cost: number; margin: number; loss: number; net: number; withoutCost: number }
/** Bénéfice net = marge des ventes − pertes. Les produits sans prix d'achat (vente ou perte) sont comptés à part, jamais mélangés au calcul. */
export const profitSummary = (m: MarginSummary, l: LossSummary): ProfitSummary => ({ sold: m.amount, cost: m.cost, margin: m.margin, loss: l.cost, net: m.margin - l.cost, withoutCost: m.withoutCost + l.withoutCost });

export interface ProductResult { product: Product; qtySold: number; amount: number; margin: number | null; lossQty: number; lossCost: number; net: number | null; stockQty: number; storage: string }
/** Une ligne par produit qui a vendu ou perdu quelque chose : vendu, marge, pertes, net (null sans prix d'achat) et stock restant. Les meilleurs d'abord, les produits sans net à la fin. */
export function productResults(sold: SoldProduct[], loss: LossSummary, rows: StockRow[]): ProductResult[] {
  const s = new Map(sold.map(x => [x.product.id, x])), l = new Map(loss.rows.map(x => [x.product.id, x]));
  const out: ProductResult[] = [];
  for (const r of rows) {
    const a = s.get(r.product.id), b = l.get(r.product.id);
    if (!a && !b) continue;
    const lossCost = b?.cost ?? 0;
    const margin = a ? a.margin : null;
    out.push({ product: r.product, qtySold: a?.qty ?? 0, amount: a?.amount ?? 0, margin, lossQty: b?.qty ?? 0, lossCost, net: margin === null ? (a ? null : b && b.cost !== null ? -b.cost : null) : margin - lossCost, stockQty: r.qty, storage: productStorage(r.product) });
  }
  return out.sort((x, y) => (x.net === null ? 1 : 0) - (y.net === null ? 1 : 0) || (y.net ?? 0) - (x.net ?? 0) || x.product.name.localeCompare(y.product.name));
}

export interface StorageTotal { id: string; name: string; products: number; buyValue: number; sellValue: number }
/** Valeur de chaque stockage : au prix d'achat et au prix de vente (quantité en stock, jamais négative). Chaque produit est dans UN seul stockage : aucun produit n'est compté deux fois. */
export function storageTotals(products: Product[], moves: StockMove[], spaces: { id: string; name: string }[]): StorageTotal[] {
  const rows = stockRows(products, moves);
  return spaces.map(sp => {
    const mine = rows.filter(r => productStorage(r.product) === sp.id);
    return { id: sp.id, name: sp.name, products: mine.length, buyValue: mine.reduce((t, r) => t + r.value, 0), sellValue: mine.reduce((t, r) => t + Math.round(Math.max(0, r.qty) * r.product.sell_price_ar), 0) };
  });
}
