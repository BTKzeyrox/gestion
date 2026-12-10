// Caisse du vendeur : retours et échanges. Règles PURES (aucun réseau) : ce que le site calcule pour AFFICHER ; le serveur et la base refont tous les contrôles (SELLER : sa vente, une raison, plafond, durée).
// Le montant rendu suit la base (`df_return_sale`) : au prix payé, au prorata si la vente avait une remise. Utilisé par : components/pos/PosSellerReturnSheet.tsx, components/pos/PosSellerSales.tsx, db/parts/stock.ts.
// Contrôlé par : npm run check:pos-seller. FR/EN avec t(fr, en) dans les écrans ; les raisons gardées côté serveur sont toujours en français.
import type { SellerSale } from './posSeller';
import { newSaleId } from './posSeller';

export interface ReturnRule { on: boolean; max_ar: number; hours: number }
export const DEFAULT_RETURN_RULE: ReturnRule = { on: false, max_ar: 20000, hours: 24 };
/** Ce que le serveur dit du réglage « Retours par le vendeur » : un mauvais texte = éteint. */
export function cleanReturnRule(raw: unknown): ReturnRule {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const int = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : d);
  return { on: r.on === true, max_ar: int(r.max_ar, 1, 10_000_000, DEFAULT_RETURN_RULE.max_ar), hours: int(r.hours, 1, 720, DEFAULT_RETURN_RULE.hours) };
}

export type ReturnReasonId = 'change' | 'defect' | 'unwanted' | 'other';
/** Les raisons proposées. `restock` = réponse de départ à « Remettre en stock ? » (un produit abîmé ne remonte pas). Le texte gardé côté serveur est `fr`. */
export const RETURN_REASONS: { id: ReturnReasonId; fr: string; en: string; restock: boolean }[] = [
  { id: 'change', fr: 'Le client change de produit', en: 'Customer changes product', restock: true },
  { id: 'defect', fr: 'Produit abîmé ou défaut', en: 'Damaged or faulty product', restock: false },
  { id: 'unwanted', fr: 'Le client n\'en veut plus', en: 'Customer no longer wants it', restock: true },
  { id: 'other', fr: 'Autre raison', en: 'Other reason', restock: true },
];
/** Texte de la raison envoyé au serveur : le texte écrit pour « Autre raison », sinon celui de la raison choisie. */
export function reasonText(id: ReturnReasonId | '', other: string): string {
  if (!id) return '';
  if (id === 'other') return other.replace(/\s+/g, ' ').trim().slice(0, 120);
  return RETURN_REASONS.find(r => r.id === id)?.fr ?? '';
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
/** Ce qui peut encore être rendu sur une ligne : vendu moins déjà rendu, jamais négatif. */
export const leftOf = (l: { qty: number; returned: number }): number => round2(Math.max(0, l.qty - l.returned));
export const returnableLines = (sale: SellerSale): SellerSale['lines'] => sale.lines.filter(l => leftOf(l) > 0);

/** Pourquoi le vendeur ne peut PAS rendre cette vente : 'off' (réglage éteint), 'done' (tout est déjà rendu ou annulé), 'old' (plus dans la durée). `null` = il peut essayer. */
export function returnBlock(sale: SellerSale, rule: ReturnRule, nowMs: number): 'off' | 'done' | 'old' | null {
  if (!rule.on) return 'off';
  if (sale.state === 'pending') return 'done'; // vente gardée sur l'appareil, pas encore envoyée au serveur : rien à rendre pour l'instant
  if (sale.state === 'cancelled' || sale.state === 'returned' || returnableLines(sale).length === 0) return 'done';
  const at = Date.parse(sale.at);
  if (Number.isFinite(at) && nowMs - at > rule.hours * 3_600_000) return 'old';
  return null;
}

/** Argent rendu pour ces quantités : au prix payé ; si la vente avait une remise, au prorata de ce qui a été payé (comme `df_return_sale`). */
export function refundValue(sale: Pick<SellerSale, 'total' | 'discount' | 'lines'>, picks: { product_id: string; qty: number }[]): number {
  const gross = sale.total + sale.discount;
  const item = sale.lines.length > 0 && sale.lines.every(l => (l as { paid?: number }).paid !== undefined); // prix par article : chaque pièce rendue = son prix payé exact
  let amount = 0;
  for (const p of picks) {
    const line = sale.lines.find(l => l.product_id === p.product_id);
    if (!line || !(p.qty > 0)) continue;
    const q = Math.min(p.qty, leftOf(line));
    amount += item ? Math.round(q * (line as { paid?: number }).paid!) : sale.discount > 0 && gross > 0 ? Math.round(q * line.price * sale.total / gross) : Math.round(q * line.price);
  }
  return amount;
}

/** Échange : la valeur rendue est déduite du nouveau prix. `pay` = ce que le client ajoute ; `back` = ce qu'on lui rend si le nouveau produit coûte moins. */
export function exchangeBalance(refund: number, newTotal: number): { pay: number; back: number } {
  return { pay: Math.max(0, Math.round(newTotal - refund)), back: Math.max(0, Math.round(refund - newTotal)) };
}

/** Garde le même identifiant tant que la demande ne change pas (renvoyée après une coupure du réseau = la même, écrite une seule fois). */
export function createOpIdKeeper(gen: () => string = newSaleId): { idFor: (signature: string) => string; clear: () => void } {
  let sig = '', id = '';
  return { idFor: s => { if (!id || s !== sig) { id = gen(); sig = s; } return id; }, clear: () => { sig = ''; id = ''; } };
}

const cleanPicks = (picks: { product_id: string; qty: number }[]) => picks.filter(p => p.qty > 0).map(p => ({ product_id: p.product_id, qty: round2(p.qty) }));
export function returnBody(returnId: string, saleId: string, picks: { product_id: string; qty: number }[], reason: string, restock: boolean) {
  return { return_id: returnId, sale_id: saleId, kind: 'return' as const, picks: cleanPicks(picks), reason, restock };
}
export function exchangeBody(exchangeId: string, saleId: string, picks: { product_id: string; qty: number }[], newSaleId_: string, lines: { product_id: string; qty: number }[], paid: number, reason: string, restock: boolean) {
  return { exchange_id: exchangeId, sale_id: saleId, picks: cleanPicks(picks), new_sale_id: newSaleId_, lines: cleanPicks(lines), paid: Math.round(paid), reason, restock };
}
