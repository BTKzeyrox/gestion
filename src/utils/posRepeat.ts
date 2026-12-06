// Caisse C11.2 : reconstruit un panier à partir d'une vente passée, sans jamais vendre automatiquement.
// Les prix viennent des produits actuels ; le stock actuel limite chaque quantité.
import type { Product } from '../types';
import { cleanQty, type Cart } from './pos';

export interface RepeatSaleLine { product_id: string; qty: number }
export interface RepeatSale { lines: RepeatSaleLine[] }
export type RepeatChangeReason = 'missing' | 'price' | 'invalid' | 'stock';
export interface RepeatChange { product_id: string; requested: number; qty: number; reason: RepeatChangeReason }
export interface RepeatResult { cart: Cart; changes: RepeatChange[] }

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Reprend les quantités d'une vente avec le catalogue et le stock du moment.
 * Un produit absent, sans prix ou épuisé est retiré ; un stock plus petit ajuste la ligne.
 * `belowZero` conserve la quantité demandée, comme la règle de la Caisse.
 */
export function rebuildCart(sale: RepeatSale, products: Product[], stock: Map<string, number>, belowZero = false): RepeatResult {
  const byId = new Map(products.map(p => [p.id, p]));
  const requested = new Map<string, number>();
  for (const line of sale.lines || []) {
    if (!line || typeof line.product_id !== 'string') continue;
    const qty = Number(line.qty);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    requested.set(line.product_id, round2((requested.get(line.product_id) || 0) + qty));
  }

  const cart: Cart = [];
  const changes: RepeatChange[] = [];
  for (const [product_id, wanted] of requested) {
    const product = byId.get(product_id);
    if (!product) { changes.push({ product_id, requested: wanted, qty: 0, reason: 'missing' }); continue; }
    if (!Number.isFinite(product.sell_price_ar) || product.sell_price_ar <= 0) { changes.push({ product_id, requested: wanted, qty: 0, reason: 'price' }); continue; }
    const valid = cleanQty(product, wanted);
    if (valid === null) { changes.push({ product_id, requested: wanted, qty: 0, reason: 'invalid' }); continue; }
    const have = Number(stock.get(product_id));
    const available = Number.isFinite(have) ? Math.max(0, have) : 0;
    const qty = belowZero ? valid : round2(Math.min(valid, available));
    if (qty <= 0) { changes.push({ product_id, requested: wanted, qty: 0, reason: 'stock' }); continue; }
    cart.push({ product_id, qty });
    if (qty !== wanted) changes.push({ product_id, requested: wanted, qty, reason: 'stock' });
  }
  return { cart, changes };
}

export const repeatChangeNames = (changes: RepeatChange[], products: Product[]): { adjusted: string[]; removed: string[] } => {
  const names = new Map(products.map(p => [p.id, p.name || p.id]));
  return {
    adjusted: changes.filter(c => c.qty > 0 && c.qty < c.requested).map(c => names.get(c.product_id) || c.product_id),
    removed: changes.filter(c => c.qty <= 0).map(c => names.get(c.product_id) || c.product_id),
  };
};
