// Caisse du vendeur HORS LIGNE (C14) : règles pures, sans écran, sans réseau, sans stockage. Plan : TODO_CAISSE.md (C14). Contrôlées par : npm run check:pos-offline.
// Principe : sans réseau, la vente est gardée dans une FILE sur l'appareil (utils/posSellerDevice.ts, seule porte vers le stockage local) avec son identifiant. Au retour du réseau
// elle part au serveur (`pos-sale`, avec l'heure de la vente) ; le serveur recalcule tout et ne l'écrit qu'UNE fois, même si l'envoi est répété (identifiant unique).
// Ce que le serveur refuse pour de bon (stock, produit supprimé…) va dans « À revoir » : rien n'est jamais supprimé en silence. Le stock affiché = dernier stock connu − ventes en attente.
// Le vendeur ne garde sur l'appareil QUE ce qu'il voit déjà : produits sans prix d'achat, ses ventes en attente. Jamais d'argent de la caisse, jamais de copie des autres données.
import type { Product } from '../types';
import type { Cart } from './pos';
import { cleanSellerProducts, cleanSpaceNames, sellerErrorText, sellerSaleBody, type SellerProduct, type SellerSale } from './posSeller';

export interface PendingLine { product_id: string; name: string; qty: number; price: number; paid?: number /* prix payé par pièce (prix par article) */ }
/** Une vente faite sans réseau. `at` = heure de l'appareil (ISO) : le serveur la reprend si elle est plausible. `no` = numéro PROVISOIRE (le vrai vient du serveur à l'envoi). */
export interface PendingSale { sale_id: string; at: string; no: string; lines: PendingLine[]; received: number; total: number; change: number; count: number; tries: number; discount: number }
/** Une vente que le serveur a refusée pour de bon (ou trop vieille) : gardée, lisible, à renvoyer ou à supprimer par la personne. */
export interface ReviewSale extends PendingSale { code: string; status: number }
export interface DiscountCfg { on: boolean; max_pct: number; up_max_pct?: number /* hausse maximale d'un prix en % ; absent = réglage éteint */ }
export interface OfflineBox { v: 1; owner: string; products: { at: string; list: SellerProduct[]; discount?: DiscountCfg; spaces?: Record<string, string>; my_space?: string } | null; pending: PendingSale[]; review: ReviewSale[] }

export const OFFLINE_LIMITS = { maxPending: 300, maxReview: 100, maxDays: 7, maxBytes: 1_500_000 } as const;
const DAY_MS = 86_400_000;

export const emptyBox = (owner: string): OfflineBox => ({ v: 1, owner, products: null, pending: [], review: [] });

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const iso = (v: unknown): string => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : '');

function cleanPending(raw: unknown): PendingSale | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const sale_id = str(r.sale_id);
  if (!/^[A-Za-z0-9_.-]{1,80}$/.test(sale_id)) return null;
  const lines: PendingLine[] = (Array.isArray(r.lines) ? r.lines : []).filter(l => l && typeof l === 'object').map((l: any) => ({ product_id: str(l.product_id), name: str(l.name), qty: num(l.qty), price: num(l.price), ...(Number.isInteger(l.paid) && l.paid > 0 ? { paid: l.paid } : {}) })).filter(l => l.product_id && l.qty > 0);
  const at = iso(r.at);
  if (!lines.length || !at) return null;
  return { sale_id, at, no: str(r.no) || tempNo(sale_id), lines, received: num(r.received), total: num(r.total), change: num(r.change), count: num(r.count), tries: Math.max(0, Math.trunc(num(r.tries))), discount: Math.max(0, Math.trunc(num(r.discount))) };
}
/** Lecture prudente de ce qui est gardé sur l'appareil : tout ce qui n'est pas du bon type est ignoré. Jamais d'erreur, jamais NaN. */
export function cleanBox(raw: unknown, owner: string): OfflineBox {
  const box = emptyBox(owner);
  if (!raw || typeof raw !== 'object') return box;
  const r = raw as Record<string, unknown>;
  if (r.owner !== owner) return box; // la file d'une autre personne n'est jamais lue ni envoyée
  const p = r.products as Record<string, unknown> | null | undefined;
  if (p && typeof p === 'object' && iso(p.at)) {
    const d = p.discount as Record<string, unknown> | undefined;
    box.products = { at: iso(p.at), list: cleanSellerProducts(p.list), spaces: cleanSpaceNames(Object.entries((p.spaces && typeof p.spaces === 'object' ? p.spaces : {}) as Record<string, unknown>).map(([id, name]) => ({ id, name }))), ...(typeof p.my_space === 'string' && /^[a-z0-9_-]{1,32}$/.test(p.my_space) ? { my_space: p.my_space } : {}), ...(d && typeof d === 'object' ? { discount: { on: d.on === true, max_pct: typeof d.max_pct === 'number' && d.max_pct >= 1 && d.max_pct <= 100 ? d.max_pct : 20, ...(typeof d.up_max_pct === 'number' && d.up_max_pct >= 1 && d.up_max_pct <= 500 ? { up_max_pct: d.up_max_pct } : {}) } } : {}) };
  }
  const seen = new Set<string>();
  for (const x of Array.isArray(r.pending) ? r.pending : []) { const c = cleanPending(x); if (c && !seen.has(c.sale_id)) { seen.add(c.sale_id); box.pending.push(c); } }
  for (const x of Array.isArray(r.review) ? r.review : []) { const c = cleanPending(x); if (c && !seen.has(c.sale_id)) { seen.add(c.sale_id); box.review.push({ ...c, code: str((x as any).code) || 'error', status: Math.trunc(num((x as any).status)) }); } }
  return box;
}

/** Numéro provisoire lisible (le vrai numéro V-AAAAMMJJ-NNN n'existe qu'après l'envoi). */
export const tempNo = (saleId: string): string => `HL-${saleId.replace(/[^A-Za-z0-9]/g, '').slice(-4).toUpperCase().padStart(4, '0')}`;
/** Jour et heure de Madagascar (UTC+3) d'un instant ISO. */
export const madaDate = (at: string): string => new Date(Date.parse(at) + 3 * 3600_000).toISOString().slice(0, 10);
export const madaTime = (at: string): string => new Date(Date.parse(at) + 3 * 3600_000).toISOString().slice(11, 16);

export type MakeResult = { ok: true; sale: PendingSale } | { ok: false; error: 'empty' | 'received' | 'short' | 'discount' };
/** Fabrique la vente en attente (mêmes règles que `sellerSaleBody` : ticket non vide, montant reçu entier et suffisant). Prix, total et monnaie sont calculés ICI pour le client ; le serveur les recalculera à l'envoi. */
export function makePending(saleId: string, cart: Cart, products: Product[], received: string | number, at: string, discount = 0, paid?: Record<string, number>, upPct?: number): MakeResult {
  const b = sellerSaleBody(saleId, cart, products, received, undefined, discount, paid, upPct);
  if (!b.ok) return b;
  const lines: PendingLine[] = cart.map(l => { const p = products.find(x => x.id === l.product_id); return { product_id: l.product_id, name: p?.name ?? '', qty: l.qty, price: p?.sell_price_ar ?? 0, ...(paid && paid[l.product_id] !== undefined ? { paid: paid[l.product_id] } : {}) }; });
  const count = Math.round(cart.reduce((t, l) => t + l.qty, 0) * 100) / 100;
  return { ok: true, sale: { sale_id: saleId, at, no: tempNo(saleId), lines, received: b.body.received, total: b.total, change: b.change, count, tries: 0, discount } };
}

export type EnqueueResult = { ok: true; box: OfflineBox; duplicate: boolean } | { ok: false; error: 'full' };
/** Ajoute la vente à la file. Le même identifiant deux fois (double toucher, retour d'une coupure) ne compte qu'une fois. Refuse si la file est pleine (jamais de perte silencieuse : la personne le voit). */
export function enqueue(box: OfflineBox, sale: PendingSale): EnqueueResult {
  if (box.pending.some(p => p.sale_id === sale.sale_id) || box.review.some(p => p.sale_id === sale.sale_id)) return { ok: true, box, duplicate: true };
  if (box.pending.length >= OFFLINE_LIMITS.maxPending) return { ok: false, error: 'full' };
  const next: OfflineBox = { ...box, pending: [...box.pending, sale] };
  if (JSON.stringify(next).length > OFFLINE_LIMITS.maxBytes) return { ok: false, error: 'full' };
  return { ok: true, box: next, duplicate: false };
}

/** Garde la liste des produits du vendeur (la dernière lue au serveur). Les images en données (data:) sont retirées : elles rempliraient la mémoire de l'appareil. */
export function withProducts(box: OfflineBox, list: SellerProduct[], at: string, discount?: DiscountCfg, spaces?: Record<string, string>, mySpace?: string | null): OfflineBox {
  return { ...box, products: { at, list: list.map(p => (p.photo_url.startsWith('data:') ? { ...p, photo_url: '' } : p)), ...(discount ? { discount } : {}), ...(spaces ? { spaces } : {}), ...(mySpace ? { my_space: mySpace } : {}) } };
}

/** Les ventes en attente trop vieilles (plus de 7 jours) passent dans « À revoir » : le serveur les refuserait comme datées d'aujourd'hui, et un stock vieux de 7 jours n'a plus de sens. */
export function expireOld(box: OfflineBox, nowMs: number): OfflineBox {
  const old = box.pending.filter(p => nowMs - Date.parse(p.at) > OFFLINE_LIMITS.maxDays * DAY_MS);
  if (!old.length) return box;
  const ids = new Set(old.map(p => p.sale_id));
  return { ...box, pending: box.pending.filter(p => !ids.has(p.sale_id)), review: [...box.review, ...old.map(p => ({ ...p, code: 'old', status: 0 }))].slice(-OFFLINE_LIMITS.maxReview) };
}

/** Quantités déjà vendues mais pas encore envoyées, par produit. */
export function pendingQty(pending: PendingSale[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of pending) for (const l of s.lines) m.set(l.product_id, Math.round(((m.get(l.product_id) ?? 0) + l.qty) * 100) / 100);
  return m;
}
/** Le stock que le vendeur voit : dernier stock connu moins les ventes en attente (jamais sous 0). */
export function stockAfterPending(list: SellerProduct[], pending: PendingSale[]): SellerProduct[] {
  if (!pending.length) return list;
  const m = pendingQty(pending);
  return list.map(p => (m.has(p.id) ? { ...p, qty: Math.max(0, Math.round((p.qty - (m.get(p.id) ?? 0)) * 100) / 100) } : p));
}

export type Verdict = 'sent' | 'retry' | 'review';
/** Que faire de la réponse du serveur pour une vente en attente. Réseau coupé, serveur en panne, session expirée = on garde et on réessaiera. Refus clair du serveur = « À revoir ». */
export function verdictOf(r: { ok: boolean; status: number }): Verdict {
  if (r.ok) return 'sent'; // enregistrée, ou déjà enregistrée (duplicate) : dans les deux cas elle est au serveur
  if (r.status === 0 || r.status >= 500 || r.status === 408 || r.status === 429 || r.status === 401) return 'retry';
  return 'review';
}

/** Applique le résultat d'UN envoi sur la file COURANTE (pas sur une copie périmée : d'autres ventes ont pu être ajoutées pendant l'envoi). */
export function settle(box: OfflineBox, saleId: string, verdict: Verdict, code = '', status = 0): OfflineBox {
  const s = box.pending.find(p => p.sale_id === saleId);
  if (!s) return box;
  const rest = box.pending.filter(p => p.sale_id !== saleId);
  if (verdict === 'sent') return { ...box, pending: rest };
  if (verdict === 'retry') return { ...box, pending: box.pending.map(p => (p.sale_id === saleId ? { ...p, tries: p.tries + 1 } : p)) };
  return { ...box, pending: rest, review: [...box.review, { ...s, code: code || 'error', status }].slice(-OFFLINE_LIMITS.maxReview) };
}
/** « Renvoyer » une vente à revoir (le responsable a réglé le problème, ex. remis du stock). Elle repart avec le MÊME identifiant. */
export function retryReview(box: OfflineBox, saleId: string): OfflineBox {
  const r = box.review.find(x => x.sale_id === saleId);
  if (!r || box.pending.length >= OFFLINE_LIMITS.maxPending) return box;
  const { code: _c, status: _s, ...sale } = r;
  return { ...box, review: box.review.filter(x => x.sale_id !== saleId), pending: [...box.pending, { ...sale, tries: 0 }] };
}
export const dropReview = (box: OfflineBox, saleId: string): OfflineBox => ({ ...box, review: box.review.filter(x => x.sale_id !== saleId) });

/** Corps envoyé à `pos-sale` : produit + quantité, montant reçu, identifiant, heure de l'appareil, remise en Ar (seulement s'il y en a une ; le serveur revérifie le réglage et le plafond). JAMAIS de prix, de total ni d'auteur (le serveur les recalcule). */
export const pendingBody = (s: PendingSale): { sale_id: string; lines: { product_id: string; qty: number; paid?: number }[]; received: number; sold_at: string; discount?: number } =>
  ({ sale_id: s.sale_id, lines: s.lines.map(l => (l.paid !== undefined ? { product_id: l.product_id, qty: l.qty, paid: l.paid } : { product_id: l.product_id, qty: l.qty })), received: s.received, sold_at: s.at, ...(s.discount > 0 && !s.lines.some(l => l.paid !== undefined) ? { discount: s.discount } : {}) }); // prix par article : la remise vient des prix, jamais envoyée en plus

export interface SendResult { ok: boolean; status: number; code?: string }
export interface FlushStats { sent: number; review: number; stopped: boolean }
/**
 * Envoie les ventes en attente, la plus ancienne d'abord, UNE à la fois. S'arrête au premier « réessayer » (réseau coupé : inutile d'insister).
 * `getBox` donne toujours la file à jour, `apply` y applique un changement : une vente ajoutée pendant l'envoi n'est jamais perdue.
 */
export async function flushPending(getBox: () => OfflineBox, apply: (f: (b: OfflineBox) => OfflineBox) => void, send: (s: PendingSale) => Promise<SendResult>, max = 100): Promise<FlushStats> {
  const st: FlushStats = { sent: 0, review: 0, stopped: false };
  const tried = new Set<string>();
  for (let i = 0; i < max; i++) {
    const next = getBox().pending.find(p => !tried.has(p.sale_id));
    if (!next) break;
    tried.add(next.sale_id);
    let r: SendResult;
    try { r = await send(next); } catch { r = { ok: false, status: 0 }; }
    const v = verdictOf(r);
    apply(b => settle(b, next.sale_id, v, r.code, r.status));
    if (v === 'sent') st.sent++;
    else if (v === 'review') st.review++;
    else { st.stopped = true; break; }
  }
  return st;
}

/** Les ventes en attente dans la forme de « Mes ventes » (état « pending »), seulement celles d'AUJOURD'HUI (jour de Madagascar). */
export function pendingAsSales(pending: PendingSale[], todayDate: string): SellerSale[] {
  return pending.filter(p => madaDate(p.at) === todayDate).map(p => ({
    id: p.sale_id, no: p.no, date: madaDate(p.at), time: madaTime(p.at), total: p.total, received: p.received, change: p.change, count: p.count, by: '', state: 'pending', returned: 0, discount: 0, at: '',
    lines: p.lines.map(l => ({ product_id: l.product_id, name: l.name, qty: l.qty, price: l.price, returned: 0 })),
  })).sort((a, b) => b.time.localeCompare(a.time) || b.no.localeCompare(a.no));
}

/** Texte en clair du motif d'une vente « À revoir ». */
export function reviewReason(r: { code: string; status: number }, names: string[], t: (fr: string, en: string) => string): string {
  if (r.code === 'old') return t('Vente de plus de 7 jours : elle n\'a pas été envoyée.', 'Sale older than 7 days: it was not sent.');
  if (r.code === 'bad_id') return t('Cette vente appartient à un autre compte.', 'This sale belongs to another account.');
  if (r.code === 'discount_off' || r.code === 'discount_cap') return sellerErrorText(r.code, r.status || 400, names, t) + t(' Les remises ont changé depuis cette vente : prévenez le responsable.', ' Discount rules changed since this sale: tell the manager.');
  return sellerErrorText(r.code, r.status || 400, names, t);
}
/** Combien de jours reste-t-il avant qu'une vente en attente soit trop vieille (0 = dernier jour). */
export const daysLeft = (s: PendingSale, nowMs: number): number => Math.max(0, OFFLINE_LIMITS.maxDays - Math.floor((nowMs - Date.parse(s.at)) / DAY_MS));
