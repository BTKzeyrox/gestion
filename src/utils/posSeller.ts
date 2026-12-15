// Caisse du vendeur (C8, côté site) : règles pures, sans écran ni réseau. Plan : TODO_CAISSE.md (C8). Contrôlées par : npm run check:pos-seller.
// Un vendeur est soit un compte de rôle « Vendeur » (plein écran, C10), soit un opérateur ou un chef d'équipe que le responsable a autorisé (`can_sell`). Il ne reçoit JAMAIS la copie locale des produits, du stock ni de l'argent :
// sa Caisse lit les produits vendables par la route `pos-products` (sans prix d'achat) et vend par `pos-sale` : le serveur recalcule prix, total, monnaie, date et numéro.
// `canSellUser` est la copie exacte de `posCanSell` du serveur (bloc POS de df-api) ; check:pos-seller les compare.
import type { Product } from '../types';
import { cartTotal, changeDue, lineTotal, type Cart } from './pos';
import { DEFAULT_STORAGE_ID, productStorage } from './stock';

import { cleanOrder, cleanZoneId } from './zonePlan';
import { cleanShopPhoto } from './shopPhoto';

export interface SellerUser { role?: unknown; can_sell?: unknown; entry_only?: unknown }

/** Qui peut vendre : le responsable, un Vendeur (rôle « seller »), ou un opérateur / chef d'équipe autorisé (`can_sell` vraiment `true`), jamais un compte « suivi par saisie ». Même règle que `posCanSell` du serveur. */
export const canSellUser = (u: SellerUser | null | undefined): boolean => !!u && u.entry_only !== true && (u.role === 'admin' || u.role === 'seller' || ((u.role === 'employee' || u.role === 'team_lead') && u.can_sell === true));
/** Vrai rôle Vendeur (C10) : le site n'affiche QUE la Caisse, en plein écran (voir views/SellerApp.tsx). */
export const isSellerRole = (u: SellerUser | null | undefined): boolean => !!u && u.role === 'seller';
/** Vendeur = peut vendre ET n'est pas le responsable (le responsable a sa Caisse complète). */
export const isSeller = (u: SellerUser | null | undefined): boolean => !!u && u.role !== 'admin' && canSellUser(u);
/** Pages en plus que le menu d'un rôle donne à un vendeur : la Caisse, rien d'autre. */
export const sellerViews = (u: SellerUser | null | undefined): string[] => (isSeller(u) ? ['pos'] : []);

/** Un produit tel que le serveur le donne au vendeur : seulement ce qui sert à vendre (jamais de prix d'achat ni de fournisseur). */
export interface SellerProduct { id: string; name: string; category: string; unit: string; sell_price_ar: number; photo_url: string; storage_id: string; alert_threshold: number; qty: number; favorite: boolean; zone_id?: string; zone_order?: number }

/** Lecture prudente de la réponse de `pos-products` : tout ce qui n'est pas du bon type est ignoré ou remis à une valeur sûre. Jamais NaN. */
export function cleanSellerProducts(raw: unknown): SellerProduct[] {
  if (!Array.isArray(raw)) return [];
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const out: SellerProduct[] = [];
  for (const p of raw) {
    if (!p || typeof p !== 'object' || typeof (p as any).id !== 'string' || !(p as any).id) continue;
    const price = Math.round(num((p as any).sell_price_ar));
    if (price <= 0) continue; // sans prix de vente, on ne vend pas
    out.push({
      id: (p as any).id, name: typeof (p as any).name === 'string' ? (p as any).name : '', category: typeof (p as any).category === 'string' ? (p as any).category : '',
      unit: typeof (p as any).unit === 'string' && (p as any).unit ? (p as any).unit : 'unité', sell_price_ar: price,
      photo_url: typeof (p as any).photo_url === 'string' ? (p as any).photo_url : '', storage_id: typeof (p as any).storage_id === 'string' ? (p as any).storage_id : '',
      alert_threshold: Math.max(0, num((p as any).alert_threshold)), qty: Math.round(num((p as any).qty) * 100) / 100,
      favorite: (p as any).favorite === true, zone_id: cleanZoneId((p as any).zone_id), zone_order: cleanOrder((p as any).zone_order),
    });
  }
  return out;
}
/** Les mêmes produits dans la forme que les composants de la Caisse attendent (prix d'achat à 0 : le vendeur ne le connaît pas). */
export const sellerAsProducts = (list: SellerProduct[]): Product[] =>
  list.map(p => ({ id: p.id, name: p.name, category: p.category, unit: p.unit, buy_price_ar: 0, sell_price_ar: p.sell_price_ar, alert_threshold: p.alert_threshold, photo_url: p.photo_url, storage_id: p.storage_id, favorite: p.favorite, zone_id: p.zone_id || undefined, zone_order: p.zone_order || undefined }));
/** Les stockages qu'un vendeur voit : ceux de ses produits (« main » d'abord, puis les autres), nommés avec les vrais noms reçus du serveur (« Stockage 1, 2… » à défaut). Un seul = pas de choix à faire. */
export function sellerSpaces(list: SellerProduct[], names: Record<string, string> = {}): { id: string; name: string }[] {
  const ids = [...new Set(list.map(productStorage))].sort((a, b) => (a === DEFAULT_STORAGE_ID ? -1 : b === DEFAULT_STORAGE_ID ? 1 : a.localeCompare(b)));
  return ids.map((id, i) => ({ id, name: names[id] || `Stockage ${i + 1}` })); // le vrai nom donné par le serveur ; « Stockage N » seulement si on ne l'a pas (ancien serveur, ou jamais chargé)
}
/** Noms des stockages reçus du serveur (id → nom) : on ne garde que du texte court, rien d'autre. */
export function cleanSpaceNames(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!Array.isArray(raw)) return out;
  for (const x of raw.slice(0, 50)) {
    const id = x && typeof (x as any).id === 'string' ? (x as any).id : '';
    const name = x && typeof (x as any).name === 'string' ? (x as any).name.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
    if (/^[a-z0-9_-]{1,32}$/.test(id) && name) out[id] = name;
  }
  return out;
}
/** Photos des stockages reçues du serveur (id → photo) : on ne garde que les photos valables (utils/shopPhoto.ts), rien d'autre. */
export function cleanSpacePhotos(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!Array.isArray(raw)) return out;
  for (const x of raw.slice(0, 50)) {
    const id = x && typeof (x as any).id === 'string' ? (x as any).id : '';
    const photo = x ? cleanShopPhoto((x as any).photo_url) : '';
    if (/^[a-z0-9_-]{1,32}$/.test(id) && photo) out[id] = photo;
  }
  return out;
}
/** Les produits d'UN seul stockage : le vendeur ne mélange jamais deux stockages dans la liste, la recherche ou le ticket. */
export const sellerInSpace = (list: SellerProduct[], spaceId: string): SellerProduct[] => list.filter(p => productStorage(p) === spaceId);
export const sellerQty = (list: SellerProduct[]): Map<string, number> => new Map(list.map(p => [p.id, p.qty]));

/** Identifiant de vente choisi par l'appareil (lettres, chiffres, _ . -, 80 au plus). Une même vente renvoyée avec le MÊME identifiant ne s'écrit qu'une fois. */
export function newSaleId(rand: () => number = Math.random, now: () => number = Date.now): string {
  const r = (): string => Math.floor(rand() * 0x7fffffff).toString(36).padStart(5, '0');
  return `sale-${now().toString(36)}-${r()}${r()}`;
}
/** Garde l'identifiant tant que le ticket et le montant reçu ne changent pas (retour après une coupure du réseau = même vente) ; un ticket différent = nouvelle vente. */
export function createSaleIdKeeper(gen: () => string = newSaleId): { idFor: (cart: Cart, received: string | number, discount?: number, paid?: Record<string, number>) => string; clear: () => void } {
  let sig = '', id = '';
  return {
    idFor: (cart, received, discount = 0, paid) => {
      const s = JSON.stringify([cart.map(l => [l.product_id, l.qty]).sort(), String(received).trim(), discount, paid ? Object.entries(paid).sort() : 0]);
      if (!id || s !== sig) { id = gen(); sig = s; }
      return id;
    },
    clear: () => { sig = ''; id = ''; },
  };
}

export type SellerBodyResult = { ok: true; body: { sale_id: string; lines: { product_id: string; qty: number; paid?: number }[]; received: number; sold_at?: string; discount?: number }; total: number; change: number } | { ok: false; error: 'empty' | 'received' | 'short' | 'discount' };
/**
 * Corps de la demande `pos-sale` : seulement produit + quantité par ligne et montant reçu entier. JAMAIS de prix, de total, de date ni d'auteur (le serveur les recalcule).
 * Le site vérifie quand même total et monnaie pour refuser tout de suite un montant trop petit (le serveur le refuse aussi).
 * `soldAt` (heure de l'appareil, ISO) n'est donné que pour une vente faite SANS réseau puis envoyée plus tard (C14) : le serveur la reprend si elle est plausible (`soldAtInfo`).
 */
export function sellerSaleBody(saleId: string, cart: Cart, products: Product[], received: string | number, soldAt?: string, discount = 0, paid?: Record<string, number>, upPct?: number): SellerBodyResult {
  if (!cart.length) return { ok: false, error: 'empty' };
  const gross = cartTotal(cart, products);
  if (paid && Object.keys(paid).length > 0) { // prix par article : la remise vient des prix payés ; le serveur la recalcule et revérifie réglage et plafond
    let down = 0, up = 0;
    for (const l of cart) {
      const cat = products.find(p => p.id === l.product_id)?.sell_price_ar ?? 0, pd = paid[l.product_id] ?? cat;
      if (!Number.isInteger(pd) || pd < 1 || (pd > cat && (!upPct || pd > Math.floor(cat * (1 + Math.min(500, upPct) / 100))))) return { ok: false, error: 'discount' }; // plus cher que le prix normal : seulement si le réglage est allumé, jusqu'à la hausse maximale
      down += Math.max(0, lineTotal(l.qty, cat) - lineTotal(l.qty, pd)); up += Math.max(0, lineTotal(l.qty, pd) - lineTotal(l.qty, cat));
    }
    if (down !== discount || down >= gross) return { ok: false, error: 'discount' };
    const total = gross - down + up, c = changeDue(total, received);
    if (!c.ok) return { ok: false, error: c.error };
    return { ok: true, total, change: c.change, body: { sale_id: saleId, lines: cart.map(l => (paid[l.product_id] !== undefined ? { product_id: l.product_id, qty: l.qty, paid: paid[l.product_id] } : { product_id: l.product_id, qty: l.qty })), received: total + c.change, ...(soldAt ? { sold_at: soldAt } : {}) } };
  }
  if (!Number.isInteger(discount) || discount < 0 || discount >= gross) return { ok: false, error: 'discount' }; // remise : Ar entiers, jamais toute la vente (le serveur revérifie réglage et plafond)
  const total = gross - discount;
  const c = changeDue(total, received);
  if (!c.ok) return { ok: false, error: c.error };
  return { ok: true, total, change: c.change, body: { sale_id: saleId, lines: cart.map(l => ({ product_id: l.product_id, qty: l.qty })), received: total + c.change, ...(soldAt ? { sold_at: soldAt } : {}), ...(discount > 0 ? { discount } : {}) } };
}

/** Message en clair pour un refus du serveur (ou une coupure du réseau, status 0). Jamais de texte technique. */
export function sellerErrorText(code: unknown, status: number, names: string[], t: (fr: string, en: string) => string): string {
  const who = names.filter(Boolean).join(', ');
  if (status === 0) return t('Pas de réseau : la vente n\'est PAS enregistrée. Reconnectez-vous puis touchez « Valider la vente » à nouveau (elle ne sera enregistrée qu\'une fois).', 'No network: the sale is NOT saved. Reconnect and tap “Confirm sale” again (it will be saved only once).');
  switch (code) {
    case 'stock': return t(`Stock insuffisant${who ? ` : ${who}` : ''}.`, `Not enough stock${who ? `: ${who}` : ''}.`);
    case 'short': return t('Le montant reçu est plus petit que le total.', 'The amount received is smaller than the total.');
    case 'price_missing': return t(`Prix de vente manquant${who ? ` : ${who}` : ''}. Prévenez le responsable.`, `Selling price missing${who ? `: ${who}` : ''}. Tell the manager.`);
    case 'product_missing': return t('Un produit du ticket n\'existe plus. Actualisez la liste.', 'A product on the ticket no longer exists. Refresh the list.');
    case 'qty_decimal': return t('Une quantité décimale n\'est permise que pour kg, litre ou mètre.', 'A decimal quantity is only allowed for kg, litre or metre.');
    case 'forbidden': return t('Vous n\'avez plus le droit de vendre. Prévenez le responsable.', 'You are no longer allowed to sell. Tell the manager.');
    case 'bad_received': case 'received': return t('Montant reçu illisible.', 'Amount received is not readable.');
    case 'empty': return t('Le ticket est vide.', 'The ticket is empty.');
    case 'space': return t('Ce produit n\'est pas dans votre stockage. Demandez au responsable de le changer.', 'This product is not in your storage. Ask the manager to change it.');
    case 'discount_off': return t('Les remises ne sont plus permises. Enlevez la remise.', 'Discounts are no longer allowed. Remove the discount.');
    case 'discount_cap': case 'bad_discount': case 'bad_paid': case 'discount': return t('Remise refusée (trop grande). Baissez-la.', 'Discount refused (too large). Lower it.');
    case 'bad_answer': return t('Réponse du serveur illisible : la vente est peut-être enregistrée. Regardez « Mes ventes », ou touchez « Valider la vente » à nouveau (elle ne sera écrite qu\'une fois).', 'Unreadable server answer: the sale may be saved. Check “My sales”, or tap “Confirm sale” again (it will be saved only once).');
    case 'too_many': return t('Trop de lignes dans le ticket.', 'Too many lines on the ticket.');
    case 'credit': return t('Vente à crédit : faites d\'abord un retour, puis une nouvelle vente.', 'Credit sale: make a return first, then a new sale.');
    case 'admin': return t('Seul le responsable peut faire cela.', 'Only the manager can do this.');
    case 'seller_off': return t('Les retours et échanges par le vendeur ne sont pas permis. Demandez au responsable.', 'Returns and exchanges by the seller are not allowed. Ask the manager.');
    case 'not_yours': return t('Cette vente a été faite par quelqu\'un d\'autre. Demandez au responsable.', 'This sale was made by someone else. Ask the manager.');
    case 'reason': return t('Dites pourquoi (au moins 3 lettres).', 'Say why (at least 3 letters).');
    case 'too_old': return t('Trop tard pour cette vente : demandez au responsable.', 'Too late for this sale: ask the manager.');
    case 'over_limit': return t('Montant trop grand pour vous : demandez au responsable.', 'Amount too large for you: ask the manager.');
    case 'already': return t('Il n\'y a plus rien à rendre sur cette vente.', 'Nothing left to return on this sale.');
    case 'qty': case 'bad_qty': return t('Quantité refusée : on ne peut pas rendre plus que ce qui reste.', 'Quantity refused: you cannot return more than what is left.');
    case 'sale': case 'sale_missing': return t('Vente introuvable. Actualisez la liste.', 'Sale not found. Refresh the list.');
    default: return status >= 500 ? t('Le serveur ne répond pas bien. La vente n\'est PAS enregistrée : réessayez dans un instant.', 'The server is not answering well. The sale is NOT saved: try again in a moment.') : t('La vente n\'a pas pu être enregistrée. Rien n\'a été écrit.', 'The sale could not be saved. Nothing was written.');
  }
}

/** Une vente telle que `pos-sales` la renvoie (lecture prudente). */
export interface SellerSale { id: string; no: string; date: string; time: string; total: number; received: number; change: number; count: number; by: string; state: string; returned: number; discount: number; at: string; lines: { product_id: string; name: string; qty: number; price: number; paid?: number; returned: number }[] }
export function cleanSellerSales(raw: unknown): SellerSale[] {
  if (!Array.isArray(raw)) return [];
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const str = (v: unknown): string => (typeof v === 'string' ? v : '');
  const out: SellerSale[] = [];
  for (const s of raw) {
    if (!s || typeof s !== 'object' || !str((s as any).id) || !str((s as any).no)) continue;
    const rets = Array.isArray((s as any).returns) ? (s as any).returns : [];
    out.push({
      id: (s as any).id, no: (s as any).no, date: str((s as any).date), time: str((s as any).time), total: num((s as any).total), received: num((s as any).received), change: num((s as any).change), count: num((s as any).count),
      by: str((s as any).by), state: str((s as any).state) || 'ok', returned: rets.reduce((t: number, r: any) => t + num(r && r.amount), 0), discount: num((s as any).discount), at: str((s as any).created_at),
      lines: (Array.isArray((s as any).lines) ? (s as any).lines : []).filter((l: any) => l && typeof l === 'object').map((l: any) => ({ product_id: str(l.product_id), name: str(l.name), qty: num(l.qty), price: num(l.price), ...(num(l.paid) > 0 ? { paid: num(l.paid) } : {}), returned: Math.round(rets.reduce((t: number, r: any) => t + (Array.isArray(r && r.lines) ? r.lines.filter((x: any) => x && x.product_id === l.product_id).reduce((u: number, x: any) => u + num(x.qty), 0) : 0), 0) * 100) / 100 })),
    });
  }
  return out.sort((a, b) => (b.time || '').localeCompare(a.time || '') || b.no.localeCompare(a.no));
}
/** Total du jour du vendeur : ventes moins ce que le responsable a rendu depuis. */
export const sellerDayTotal = (sales: SellerSale[]): { count: number; total: number; returned: number; net: number } => {
  const total = sales.reduce((t, s) => t + s.total, 0), returned = sales.reduce((t, s) => t + s.returned, 0);
  return { count: sales.length, total, returned, net: total - returned };
};

/** Reçu en texte simple à partager (message, WhatsApp) : numéro, vendeur, lignes, total, monnaie. Pas de prix d'achat, rien d'autre que ce que le vendeur voit déjà. */
export function sellerReceiptText(sale: { no: string; total: number; change: number; lines: { name: string; qty: number; price: number }[] }, seller: string, t: (fr: string, en: string) => string, fmt: (n: number) => string): string {
  const q = (n: number): string => String(Math.round(n * 100) / 100).replace('.', ',');
  const rows = sale.lines.map(x => `${q(x.qty)} × ${x.name} : ${fmt(Math.round(x.qty * x.price))}`);
  return [t(`Reçu ${sale.no}`, `Receipt ${sale.no}`), seller ? t(`Vendeur : ${seller}`, `Seller: ${seller}`) : '', ...rows, t(`Total : ${fmt(sale.total)}`, `Total: ${fmt(sale.total)}`), t(`Monnaie rendue : ${fmt(sale.change)}`, `Change: ${fmt(sale.change)}`)].filter(Boolean).join('\n');
}

/** Heure d'une vente faite sans réseau, telle que le serveur la reprend (C14) : seulement si elle est lisible, pas dans le futur (10 min de tolérance pour l'horloge de l'appareil) et pas plus vieille que 8 jours.
 *  Sinon `null` : le serveur garde SON heure (celle de la réception), jamais une date inventée. `date` et `time` = jour et heure de Madagascar (UTC+3). Copie exacte de `posSoldAt` du serveur (bloc POS de df-api) ; check:pos-seller les compare. */
export function soldAtInfo(raw: unknown, nowMs: number): { iso: string; date: string; time: string } | null {
  if (typeof raw !== 'string' || raw.length < 20 || raw.length > 40) return null;
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms) || ms > nowMs + 10 * 60_000 || ms < nowMs - 8 * 86_400_000) return null;
  const mada = new Date(ms + 3 * 3_600_000).toISOString();
  return { iso: new Date(ms).toISOString(), date: mada.slice(0, 10), time: mada.slice(11, 16) };
}
