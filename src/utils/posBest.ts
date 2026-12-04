// « Plus vendu » de la Caisse (C13, étape P3) : règles pures, sans écran, sans serveur, sans horloge cachée (`today` est donné).
// Utilisé par : views/admin/PosPage.tsx (badge sur la carte + tri « Plus vendus »). Contrôlé par : npm run check:pos-best. Plan : TODO_CAISSE.md (C13).
// Source : les mêmes chiffres que le graphique « Produits les plus vendus » (utils/posStats.ts : soldProducts + topSold) — argent net vendu, retours et annulations déduits, classé par argent puis par quantité puis par nom.
//
// Semaine = les 7 derniers jours (aujourd'hui compris), mois = les 30 derniers jours. Un seul produit gagne chaque période.
// Pour qu'un « plus vendu » ait un sens il faut au moins 2 produits vendus sur la période (un seul produit vendu = rien à comparer, pas de badge).
// Le tri « Plus vendus » (utils/posSort.ts) se sert des mêmes montants ; un produit non vendu compte 0.
import type { Product } from '../types';
import type { SaleView } from './pos';
import { shiftDate } from './posSales';
import { soldProducts, topSold } from './posStats';

export const WEEK_DAYS = 7;
export const MONTH_DAYS = 30;
export const MIN_SOLD_PRODUCTS = 2;
export type BestKind = 'week' | 'month' | 'both';

export interface BestInfo {
  week: string | null; // id du produit le plus vendu des 7 derniers jours (ou null)
  month: string | null; // id du produit le plus vendu des 30 derniers jours (ou null)
  weekAmount: Map<string, number>; // argent net vendu par produit sur 7 jours
  monthAmount: Map<string, number>; // argent net vendu par produit sur 30 jours
}

function period(sales: SaleView[], products: Product[], today: string, days: number): { winner: string | null; amount: Map<string, number> } {
  const rows = soldProducts(sales, products, shiftDate(today, -(days - 1)), today).filter(r => r.amount > 0 || r.qty > 0);
  const amount = new Map<string, number>(rows.map(r => [r.product.id, r.amount]));
  const winner = rows.length >= MIN_SOLD_PRODUCTS ? topSold(rows, 1)[0]?.product.id ?? null : null;
  return { winner, amount };
}

/** Le plus vendu de la semaine et du mois, et l'argent net vendu par produit (pour le tri). `today` = « AAAA-MM-JJ ». */
export function bestSellers(sales: SaleView[], products: Product[], today: string): BestInfo {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) return { week: null, month: null, weekAmount: new Map(), monthAmount: new Map() };
  const w = period(sales, products, today, WEEK_DAYS);
  const m = period(sales, products, today, MONTH_DAYS);
  return { week: w.winner, month: m.winner, weekAmount: w.amount, monthAmount: m.amount };
}

/** Le badge d'un produit : 'week', 'month', 'both' (les deux) ou null. */
export function bestKind(info: BestInfo | null | undefined, productId: string): BestKind | null {
  if (!info) return null;
  const w = info.week === productId, m = info.month === productId;
  return w && m ? 'both' : w ? 'week' : m ? 'month' : null;
}
