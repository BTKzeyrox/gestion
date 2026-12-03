// Caisse C4 : aides pures pour l'onglet « Ventes du jour » (heure d'une vente, jour précédent/suivant, texte de la clôture à copier, choix de retour).
// Utilisé par : components/pos/PosSales.tsx. Contrôlé par : npm run check:pos-sales. Les règles de retour et de clôture sont dans utils/pos.ts (buildReturn, dayClosing) : ne pas les refaire ici.
// Pour modifier : l'heure est celle de Madagascar (UTC+3, hmMada) ; un horodatage absent ou faux donne une heure vide, jamais une erreur.
import type { MethodClosing } from './posClosing';
import type { StockMove } from '../types';
import { hmMada } from './dayDetail';
import { buildReturn, lineTotal, parseSaleNote, type CartLine, type DayClosing, type SaleView } from './pos';

const round2 = (n: number): number => Math.round(n * 100) / 100;
const fmtAr = (n: number): string => `${Math.round(n).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} Ar`;

/** Heure (HH:MM, Madagascar) de chaque vente = celle de sa première ligne vendue. Vente sans horodatage : pas d'entrée. */
export function saleTimes(moves: StockMove[]): Map<string, string> {
  const first = new Map<string, string>();
  for (const m of moves) {
    const n = parseSaleNote(m.note);
    if (!n || n.kind !== 'sale' || m.type !== 'out') continue;
    const at = String(m.created_at || '');
    if (!at || !Number.isFinite(Date.parse(at))) continue;
    const old = first.get(n.no);
    if (!old || at < old) first.set(n.no, at);
  }
  return new Map([...first].map(([no, at]) => [no, hmMada(at)]));
}

/** Les ventes d'un jour (la plus récente d'abord, comme listSales). */
export const salesOfDay = (sales: SaleView[], date: string): SaleView[] => sales.filter(s => s.date === date);

/** Jour d'avant / d'après (`delta` en jours) ; une date fausse reste telle quelle. */
export function shiftDate(date: string, delta: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const d = new Date(`${date}T00:00:00Z`);
  if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) return date; // « 2026-02-31 » n'existe pas : le navigateur le décalerait en mars
  d.setUTCDate(d.getUTCDate() + Math.trunc(delta));
  return d.toISOString().slice(0, 10);
}
/** « 2026-11-29 » → « 29/11/2026 ». */
export const fmtDay = (date: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}` : date);

/** Nombre d'articles d'une vente (somme des quantités, arrondie). */
export const saleItems = (s: SaleView): number => round2(s.lines.reduce((t, l) => t + l.qty, 0));

/** Montant rendu au client pour ces quantités (une ligne = quantité × prix de la vente, arrondie à l'Ar comme le serveur). Quantité invalide ou trop grande : plafonnée au reste. */
export function pickAmount(sale: SaleView, picks: Record<string, number>): number {
  if (sale.discount > 0) { // vente avec remise : le montant rendu est celui que `buildReturn` écrira (au prorata de ce qui a été payé)
    const r = buildReturn({ sale, picks: picksToLines(picks), date: '2026-01-01', kind: 'return' });
    return r.ok ? r.amount : 0;
  }
  let amount = 0;
  for (const l of sale.lines) {
    const q = Number(picks[l.product_id]);
    if (!Number.isFinite(q) || q <= 0) continue;
    amount += lineTotal(Math.min(round2(q), l.remaining), l.price);
  }
  return amount;
}
/** Les choix de retour en lignes pour `db.returnSale` (quantités à 0 ignorées). */
export function picksToLines(picks: Record<string, number>): CartLine[] {
  return Object.entries(picks).map(([product_id, qty]) => ({ product_id, qty: round2(Number(qty)) })).filter(p => Number.isFinite(p.qty) && p.qty > 0);
}

/** Texte de la clôture du jour, prêt à copier (WhatsApp, cahier…). Même chiffres que la carte affichée. */
export function closingText(c: DayClosing, lang: 'fr' | 'en' = 'fr', byMethod?: MethodClosing, credit?: { count: number; total: number }): string {
  const fr = lang !== 'en';
  const split = byMethod && byMethod.nonCash ? byMethod : undefined; // C9 : seulement s'il y a eu un paiement autre qu'en espèces
  return [
    fr ? `Clôture de la caisse du ${fmtDay(c.date)}` : `Cash register closing for ${fmtDay(c.date)}`,
    `${fr ? 'Ventes' : 'Sales'} : ${c.sales} · ${fmtAr(c.total)}`,
    ...(split ? [`${fr ? 'Dont' : 'Of which'} : ${[`${fr ? 'espèces' : 'cash'} ${fmtAr(split.cash)}`, `mobile money ${fmtAr(split.mobile)}`, `${fr ? 'carte' : 'card'} ${fmtAr(split.card)}`, ...(split.other > 0 ? [`${fr ? 'autre' : 'other'} ${fmtAr(split.other)}`] : [])].join(' · ')}`] : []),
    ...(credit && credit.count > 0 ? [`${fr ? 'Vendu à crédit (pas encaissé)' : 'Sold on credit (not collected)'} : ${credit.count} · ${fmtAr(credit.total)}`] : []),
    ...(split && split.debtCash + split.debtMobile + split.debtCard + split.debtOther > 0 ? [`${fr ? 'Dettes encaissées' : 'Debts collected'} : ${[`${fr ? 'espèces' : 'cash'} ${fmtAr(split.debtCash)}`, `mobile money ${fmtAr(split.debtMobile)}`, `${fr ? 'carte' : 'card'} ${fmtAr(split.debtCard)}`].join(' · ')}`] : []),
    `${fr ? 'Retours rendus' : 'Refunds given'} : ${fmtAr(c.returns)}`,
    `${fr ? 'Espèces attendues en caisse' : 'Cash expected in the drawer'} : ${fmtAr(split ? split.expectedCash : c.expectedCash)}`,
  ].join('\n');
}
