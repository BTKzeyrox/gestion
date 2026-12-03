// Caisse C9 : ticket de vente imprimable (58 mm ou A6) ou à partager en texte. Règle PURE : aucun écran, aucun réseau, aucune horloge, aucune écriture.
// Le ticket se fabrique à partir d'une vente reconstruite (utils/pos.ts : listSales) ; le numéro vient de la vente (attribué par la caisse ou par le serveur), jamais inventé ici.
// Utilisé par : components/pos/PosReceiptSheet.tsx, utils/posPrint.ts. Contrôle : npm run check:pos-receipt. Interrupteur : Réglages > Conditions > Caisse > « Ticket » (receipt).
import type { Product } from '../types';
import { lineTotal, type SaleView } from './pos';

export type ReceiptSize = '58mm' | 'a6';
export interface ReceiptShop { name: string; address: string; phone: string; tax_id: string }
export interface ReceiptLine { name: string; qty: number; unit: string; price: number; total: number }
export interface Receipt {
  shop: ReceiptShop; no: string; date: string; lines: ReceiptLine[];
  total: number; returned: number; net: number; state: SaleView['state'];
  subtotal: number; discount: number; // total des lignes aux prix du catalogue et remise accordée (0 = aucune) ; `total` est ce que le client a payé
  received?: number; change?: number; // seulement pour une vente qu'on vient de faire (le reçu et la monnaie ne sont pas gardés après)
  credit?: { client: string; balance: number }; // vente à crédit (réglage « Vente à crédit ») : le client et ce qui reste à payer ; absent = payée à la vente
  pay?: { cash: number; mobile: number; card: number; other?: number }; // comment la vente a été payée (réglage « Moyens de paiement ») : affiché seulement s'il y a une part autre qu'en espèces
}

/** Largeur en signes d'un ticket : 32 pour une imprimante 58 mm, 42 pour une feuille A6. */
export const RECEIPT_WIDTH: Record<ReceiptSize, number> = { '58mm': 32, a6: 42 };

const fmtAr = (n: number): string => `${Math.round(n)}`.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' Ar';
const fmtQty = (n: number): string => String(Math.round(n * 100) / 100).replace('.', ',');

/** Les lignes affichées sont celles de la VENTE (quantité vendue, prix du jour de la vente) ; ce qui a été rendu est dit à part (Rendu, Net). */
export function buildReceipt(sale: SaleView, products: Product[], shop: ReceiptShop, deletedName: string, paid?: { received: number; change: number }, pay?: { cash: number; mobile: number; card: number; other?: number }, credit?: { client: string; balance: number }): Receipt {
  const byId = new Map(products.map(p => [p.id, p]));
  const lines: ReceiptLine[] = sale.lines.map(l => {
    const p = byId.get(l.product_id);
    return { name: p?.name || deletedName, qty: l.qty, unit: p?.unit || '', price: l.price, total: lineTotal(l.qty, l.price) };
  });
  return {
    shop, no: sale.no, date: sale.date, lines, total: sale.total, returned: sale.returnedAmount, net: sale.total - sale.returnedAmount, state: sale.state, subtotal: sale.gross, discount: sale.discount,
    ...(paid ? { received: paid.received, change: paid.change } : {}),
    ...(pay && (pay.mobile > 0 || pay.card > 0 || (pay.other ?? 0) > 0) ? { pay } : {}),
    ...(credit ? { credit } : {}),
  };
}

const WORDS = {
  fr: { sale: 'Vente', total: 'TOTAL', returned: 'Rendu', net: 'NET', received: 'Reçu', change: 'Monnaie rendue', cash: 'Espèces', mobile: 'Mobile money', card: 'Carte', other: 'Autre', cancelled: 'VENTE ANNULÉE', thanks: 'Merci de votre visite', tax: 'NIF', subtotal: 'Sous-total', discount: 'Remise', credit: 'À CRÉDIT', due: 'Reste à payer' },
  en: { sale: 'Sale', total: 'TOTAL', returned: 'Refunded', net: 'NET', received: 'Received', change: 'Change given', cash: 'Cash', mobile: 'Mobile money', card: 'Card', other: 'Other', cancelled: 'SALE CANCELLED', thanks: 'Thank you for your visit', tax: 'Tax ID', subtotal: 'Subtotal', discount: 'Discount', credit: 'ON CREDIT', due: 'Balance due' },
} as const;

const cut = (s: string, w: number): string => (s.length > w ? s.slice(0, Math.max(1, w - 1)) + '…' : s);
const center = (s: string, w: number): string => { const c = cut(s, w); return ' '.repeat(Math.max(0, Math.floor((w - c.length) / 2))) + c; };
/** Texte à gauche, montant à droite, sur exactement `w` signes (le texte est coupé si besoin, le montant jamais). */
const row = (left: string, right: string, w: number): string => { const l = cut(left, Math.max(1, w - right.length - 1)); return l + ' '.repeat(Math.max(1, w - l.length - right.length)) + right; };

/** Le ticket en lignes de texte, chacune d'au plus `width` signes. */
export function receiptText(r: Receipt, lang: 'fr' | 'en', width: number): string[] {
  const W = Math.max(24, Math.floor(width));
  const w = WORDS[lang];
  const rule = '-'.repeat(W);
  const out: string[] = [];
  if (r.shop.name) out.push(center(r.shop.name, W));
  if (r.shop.address) out.push(center(r.shop.address, W));
  if (r.shop.phone) out.push(center(r.shop.phone, W));
  if (r.shop.tax_id) out.push(center(`${w.tax} ${r.shop.tax_id}`, W));
  if (out.length) out.push(rule);
  out.push(row(`${w.sale} ${r.no}`, r.date, W), rule);
  for (const l of r.lines) {
    out.push(cut(l.name, W));
    out.push(row(`  ${fmtQty(l.qty)}${l.unit ? ` ${l.unit}` : ''} x ${fmtAr(l.price)}`, fmtAr(l.total), W));
  }
  out.push(rule);
  if (r.discount > 0) out.push(row(w.subtotal, fmtAr(r.subtotal), W), row(w.discount, `-${fmtAr(r.discount)}`, W)); // remise sur la vente : sous-total, remise, puis ce qui a été payé
  out.push(row(w.total, fmtAr(r.total), W));
  if (r.pay) { // payé autrement qu'en espèces seules : une ligne par moyen utilisé
    if (r.pay.cash > 0) out.push(row(w.cash, fmtAr(r.pay.cash), W));
    if (r.pay.mobile > 0) out.push(row(w.mobile, fmtAr(r.pay.mobile), W));
    if (r.pay.card > 0) out.push(row(w.card, fmtAr(r.pay.card), W));
    if ((r.pay.other ?? 0) > 0) out.push(row(w.other, fmtAr(r.pay.other ?? 0), W));
  }
  if (r.returned > 0) out.push(row(w.returned, `-${fmtAr(r.returned)}`, W), row(w.net, fmtAr(r.net), W));
  if (r.credit) out.push(rule, center(w.credit, W), center(r.credit.client, W), row(w.due, fmtAr(r.credit.balance), W)); // vente à crédit : rien n'a été encaissé, le ticket dit qui doit combien
  if (!r.credit && r.received !== undefined && r.change !== undefined && r.returned === 0) out.push(row(w.received, fmtAr(r.received), W), row(w.change, fmtAr(r.change), W));
  if (r.state === 'cancelled') out.push(rule, center(w.cancelled, W));
  out.push(rule, center(w.thanks, W));
  return out;
}

export const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Page complète à imprimer : tout le texte est échappé (un nom de produit ne peut jamais injecter de code). */
export function receiptHtml(r: Receipt, size: ReceiptSize, lang: 'fr' | 'en'): string {
  const text = receiptText(r, lang, RECEIPT_WIDTH[size]).map(escapeHtml).join('\n');
  const page = size === '58mm' ? '@page{size:58mm auto;margin:2mm}' : '@page{size:A6;margin:6mm}';
  const font = size === '58mm' ? '10px' : '12px';
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${escapeHtml(`${WORDS[lang].sale} ${r.no}`)}</title><style>${page}html,body{margin:0;padding:0;background:#fff;color:#000}pre{margin:0;font:${font}/1.35 ui-monospace,Menlo,Consolas,monospace;white-space:pre}</style></head><body><pre>${text}</pre></body></html>`;
}
