// Stock : règles pures (sans écran, sans serveur). Utilisées par l'onglet « Stock » et par le contrôle `npm run check:stock`.
// Elles reprennent les mêmes règles que le serveur (`cleanProduct` et `cleanStockMove` dans df-api) : le serveur revérifie toujours.
import { isTransferMove } from './stockTransfer';
import { cleanShopPhoto } from './shopPhoto';
import type { Product, StockMove, StockMoveType } from '../types';
import { parseAmount, MAX_AMOUNT } from './finance';

export const MAX_QTY = 1_000_000_000;
export const DEFAULT_UNIT = 'unité';
export const round2 = (n: number): number => Math.round(n * 100) / 100;

export interface ProductDraft { name: string; category?: string; unit?: string; buy_price?: string | number; sell_price?: string | number; alert_threshold?: string | number; photo_url?: string; code?: string; favorite?: boolean; storage_id?: string; zone_id?: string; zone_order?: number }
export type ProductError = 'name' | 'buy' | 'sell' | 'threshold' | 'photo' | 'code';
export type ProductResult =
  | { ok: true; clean: { name: string; category: string; unit: string; buy_price_ar: number; sell_price_ar: number; alert_threshold: number; photo_url: string; code: string; favorite: boolean } }
  | { ok: false; error: ProductError };

export const MAX_CODE_LENGTH = 32;
/** Code produit (C7) : espaces autour retirés ; 32 caractères au plus, sans espace ni caractère de contrôle à l'intérieur ; vide = pas de code. null = refusé. Même règle que le serveur (`cleanProduct`). */
export function cleanProductCode(v: unknown): string | null {
  const c = typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : null;
  if (c === null || c.length > MAX_CODE_LENGTH || /[\s\u0000-\u001f\u007f]/.test(c)) return null;
  return c;
}
/** Un autre produit a déjà ce code (majuscules ignorées) ? Un code vide ne gêne jamais. */
export function codeTaken(products: Pick<Product, 'id' | 'code'>[], code: string, exceptId?: string): boolean {
  const k = code.trim().toLowerCase();
  return !!k && products.some(p => p.id !== exceptId && (p.code || '').trim().toLowerCase() === k);
}

/** Vide = 0. Sinon un nombre ≥ 0. */
const money = (v: string | number | undefined): number => (v === undefined || String(v).trim() === '' ? 0 : parseAmount(v));

export function checkProductDraft(d: ProductDraft): ProductResult {
  const name = String(d.name || '').trim().slice(0, 80);
  if (!name) return { ok: false, error: 'name' };
  const buy = money(d.buy_price), sell = money(d.sell_price), thr = d.alert_threshold === undefined || String(d.alert_threshold).trim() === '' ? 0 : parseAmount(d.alert_threshold);
  if (!Number.isFinite(buy) || buy < 0 || buy > MAX_AMOUNT) return { ok: false, error: 'buy' };
  if (!Number.isFinite(sell) || sell < 0 || sell > MAX_AMOUNT) return { ok: false, error: 'sell' };
  if (!Number.isFinite(thr) || thr < 0 || thr > MAX_QTY) return { ok: false, error: 'threshold' };
  const photo = String(d.photo_url || '').trim();
  if (photo && (photo.length > 500 || !/^https:\/\//i.test(photo))) return { ok: false, error: 'photo' }; // le serveur vérifie en plus que l'adresse vient de notre Cloudinary
  const code = cleanProductCode(d.code);
  if (code === null) return { ok: false, error: 'code' };
  return { ok: true, clean: { name, category: String(d.category || '').trim().slice(0, 40), unit: String(d.unit || '').trim().slice(0, 16) || DEFAULT_UNIT, buy_price_ar: Math.round(buy), sell_price_ar: Math.round(sell), alert_threshold: round2(thr), photo_url: photo, code, favorite: d.favorite === true } };
}

export interface MoveDraft { product_id: string; type: StockMoveType; qty: string | number; date: string; note?: string; unit_cost?: string | number; cost_ar?: number; supplier_id?: string; work_post_id?: string }
export type MoveError = 'type' | 'qty' | 'date' | 'cost' | 'product';
export type MoveResult =
  | { ok: true; clean: { product_id: string; type: StockMoveType; qty: number; date: string; note: string; unit_cost_ar?: number; cost_ar?: number; supplier_id?: string; work_post_id?: string } }
  | { ok: false; error: MoveError };

const isRealDate = (d: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const p = new Date(`${d}T00:00:00Z`);
  return !isNaN(p.getTime()) && p.toISOString().slice(0, 10) === d;
};

export function checkMoveDraft(d: MoveDraft): MoveResult {
  if (d.type !== 'in' && d.type !== 'out' && d.type !== 'adjust') return { ok: false, error: 'type' };
  if (!String(d.product_id || '')) return { ok: false, error: 'product' };
  const qty = round2(parseAmount(d.qty));
  if (!Number.isFinite(qty) || Math.abs(qty) > MAX_QTY || qty === 0 || (d.type !== 'adjust' && qty < 0)) return { ok: false, error: 'qty' };
  if (!isRealDate(String(d.date || ''))) return { ok: false, error: 'date' };
  const out: { product_id: string; type: StockMoveType; qty: number; date: string; note: string; unit_cost_ar?: number; cost_ar?: number; supplier_id?: string; work_post_id?: string } = { product_id: String(d.product_id), type: d.type, qty, date: d.date, note: String(d.note || '').slice(0, 300) };
  if (d.type === 'in' && d.unit_cost !== undefined && String(d.unit_cost).trim() !== '') {
    const c = parseAmount(d.unit_cost);
    if (!Number.isFinite(c) || c < 0 || c > MAX_AMOUNT) return { ok: false, error: 'cost' };
    out.unit_cost_ar = Math.round(c);
  }
  if (d.type === 'out' && typeof d.cost_ar === 'number' && Number.isFinite(d.cost_ar) && d.cost_ar > 0 && d.cost_ar <= MAX_AMOUNT) out.cost_ar = Math.round(d.cost_ar); // coût du jour d'une vente
  if (d.type === 'in' && typeof d.supplier_id === 'string' && d.supplier_id.trim()) out.supplier_id = d.supplier_id.trim().slice(0, 80); // seule une entrée a un fournisseur
  if ((d.type === 'in' || d.type === 'out') && typeof d.work_post_id === 'string' && d.work_post_id.trim()) out.work_post_id = d.work_post_id.trim().slice(0, 80); // mouvement créé par une ligne de travail validée (E8) : sert à ne jamais le créer deux fois
  return { ok: true, clean: out };
}

/** Effet d'un mouvement sur la quantité : entrée +, sortie −, ajustement = sa valeur (+ ou −). */
export const moveDelta = (m: StockMove): number => (m.type === 'out' ? -Math.abs(m.qty) : m.type === 'in' ? Math.abs(m.qty) : m.qty);

/** Quantité de chaque produit, calculée avec les mouvements (jusqu'à `upTo` compris, si donné). */
export function quantities(products: Product[], moves: StockMove[], upTo?: string): Map<string, number> {
  const q = new Map<string, number>(products.map(p => [p.id, 0]));
  for (const m of moves) {
    if (upTo && m.date > upTo) continue;
    if (q.has(m.product_id)) q.set(m.product_id, round2((q.get(m.product_id) || 0) + moveDelta(m)));
  }
  return q;
}

export interface StockRow { product: Product; qty: number; value: number; low: boolean; empty: boolean; negative: boolean }

/** Une ligne par produit : quantité, valeur (quantité × prix d'achat, jamais négative), voyant rouge sous le seuil. */
export function stockRows(products: Product[], moves: StockMove[]): StockRow[] {
  const q = quantities(products, moves);
  return products.map(p => {
    const qty = q.get(p.id) || 0;
    return { product: p, qty, value: Math.round(Math.max(0, qty) * p.buy_price_ar), low: p.alert_threshold > 0 && qty <= p.alert_threshold, empty: qty <= 0, negative: qty < 0 };
  }).sort((a, b) => a.product.name.localeCompare(b.product.name));
}

export const stockValue = (rows: StockRow[]): number => rows.reduce((t, r) => t + r.value, 0);
/** Valeur d'un produit au PRIX DE VENTE (quantité × prix de vente, jamais négative) : se remplit même sans prix d'achat. */
export const sellValueOf = (r: StockRow): number => Math.round(Math.max(0, r.qty) * r.product.sell_price_ar);
export const stockSellValue = (rows: StockRow[]): number => rows.reduce((t, r) => t + sellValueOf(r), 0);
/** Produits en stock sans prix d'achat : leur valeur d'achat (0) et leur bénéfice ne sont pas calculés. */
export const withoutBuyPrice = (rows: StockRow[]): number => rows.filter(r => r.qty > 0 && !(r.product.buy_price_ar > 0)).length;

/** Valeur du stock à la fin de chacun des `n` derniers mois (prix d'achat actuels appliqués aux quantités de l'époque). */
export function valueByMonth(products: Product[], moves: StockMove[], today: string, n = 12): { labels: string[]; keys: string[]; values: number[] } {
  const keys: string[] = [], labels: string[] = [], values: number[] = [];
  const y0 = Number(today.slice(0, 4)), m0 = Number(today.slice(5, 7)) - 1;
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y0, m0 - i, 1));
    const key = d.toISOString().slice(0, 7);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    const upTo = i === 0 ? today : last;
    const q = quantities(products, moves, upTo);
    keys.push(key); labels.push(key.slice(5) + '/' + key.slice(2, 4));
    values.push(Math.round(products.reduce((t, p) => t + Math.max(0, q.get(p.id) || 0) * p.buy_price_ar, 0)));
  }
  return { labels, keys, values };
}

/** Quantité sortie par produit sur la période (bornes comprises). */
export function usedInRange(moves: StockMove[], start: string, end: string): Map<string, number> {
  const u = new Map<string, number>();
  for (const m of moves) if (m.type === 'out' && m.date >= start && m.date <= end && !isTransferMove(m)) u.set(m.product_id, round2((u.get(m.product_id) || 0) + Math.abs(m.qty)));
  return u;
}

export function topUsed(products: Product[], moves: StockMove[], start: string, end: string, n = 5): { product: Product; used: number }[] {
  const u = usedInRange(moves, start, end);
  return products.map(p => ({ product: p, used: u.get(p.id) || 0 })).filter(x => x.used > 0).sort((a, b) => b.used - a.used || a.product.name.localeCompare(b.product.name)).slice(0, n);
}

const shiftDay = (iso: string, days: number): string => new Date(new Date(`${iso}T00:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10);

/** Produits bientôt en rupture : jours restants = quantité ÷ sorties par jour des 30 derniers jours. Sans sortie récente : on ne devine pas (null). */
export function runOutSoon(rows: StockRow[], moves: StockMove[], today: string, windowDays = 30): { product: Product; qty: number; daysLeft: number | null }[] {
  const used = usedInRange(moves, shiftDay(today, -(windowDays - 1)), today);
  return rows
    .map(r => {
      const perDay = (used.get(r.product.id) || 0) / windowDays;
      return { product: r.product, qty: r.qty, daysLeft: r.qty <= 0 ? 0 : perDay > 0 ? Math.ceil(r.qty / perDay) : null };
    })
    .filter(x => x.daysLeft !== null && x.daysLeft <= 14)
    .sort((a, b) => (a.daysLeft as number) - (b.daysLeft as number) || a.product.name.localeCompare(b.product.name));
}

export interface StockPeriod { entries: number; exits: number; qtyIn: number; qtyOut: number; soldAr: number }
/** Résumé de la période : nombre de mouvements, quantités entrées et sorties, valeur des sorties au prix de vente. */
export function stockPeriod(products: Product[], moves: StockMove[], start: string, end: string): StockPeriod {
  const price = new Map(products.map(p => [p.id, p.sell_price_ar]));
  const r: StockPeriod = { entries: 0, exits: 0, qtyIn: 0, qtyOut: 0, soldAr: 0 };
  for (const m of moves) {
    if (m.date < start || m.date > end || isTransferMove(m)) continue; // un transfert n'est ni une entrée ni une sortie du stock total
    if (m.type === 'in') { r.entries++; r.qtyIn = round2(r.qtyIn + m.qty); }
    if (m.type === 'out') { r.exits++; r.qtyOut = round2(r.qtyOut + m.qty); r.soldAr += Math.round(m.qty * (price.get(m.product_id) || 0)); }
  }
  return r;
}

// ---------- Achat par lot (carton) : prix par pièce, moyenne pondérée, pertes avec raison ----------
const numOf = (v: unknown): number => Number(String(v ?? '').replace(/[\s\u00a0]/g, '').replace(',', '.'));
export interface LotDraft { cartons: string | number; perCarton: string | number; cartonPrice: string | number; transport?: string | number; broken?: string | number }
export type LotResult =
  | { ok: true; pieces: number; sellable: number; total: number; unit: number }
  | { ok: false; error: 'cartons' | 'per' | 'price' | 'transport' | 'broken' };
/**
 * Prix d'un lot : total payé = prix du carton × cartons + transport ; pièces vendables = pièces − pièces cassées à l'arrivée ;
 * prix par pièce = total ÷ pièces vendables (arrondi à l'Ar). La casse à l'arrivée est donc DÉJÀ dans le prix par pièce : on ne la compte pas une 2e fois en perte.
 */
export function lotCost(d: LotDraft): LotResult {
  const cartons = numOf(d.cartons), per = numOf(d.perCarton), price = numOf(d.cartonPrice);
  const transport = d.transport === undefined || String(d.transport).trim() === '' ? 0 : numOf(d.transport);
  const broken = d.broken === undefined || String(d.broken).trim() === '' ? 0 : numOf(d.broken);
  if (!Number.isInteger(cartons) || cartons < 1 || cartons > 100000) return { ok: false, error: 'cartons' };
  if (!Number.isInteger(per) || per < 1 || per > 100000) return { ok: false, error: 'per' };
  if (!Number.isFinite(price) || price <= 0 || price > 1e10) return { ok: false, error: 'price' };
  if (!Number.isFinite(transport) || transport < 0 || transport > 1e10) return { ok: false, error: 'transport' };
  const pieces = cartons * per;
  if (!Number.isInteger(broken) || broken < 0 || broken >= pieces) return { ok: false, error: 'broken' };
  const total = Math.round(price * cartons + transport), sellable = pieces - broken;
  return { ok: true, pieces, sellable, total, unit: Math.max(1, Math.round(total / sellable)) };
}
/** Nouveau prix d'achat quand on remet du stock : moyenne pondérée (ce qui reste × ancien prix + ce qui arrive × nouveau prix). Sans stock ou sans ancien prix : le nouveau prix. */
export function weightedBuyPrice(haveQty: number, oldPrice: number, inQty: number, inUnit: number): number {
  if (!(inQty > 0) || !(inUnit > 0)) return oldPrice;
  if (!(haveQty > 0) || !(oldPrice > 0)) return Math.round(inUnit);
  return Math.round((haveQty * oldPrice + inQty * inUnit) / (haveQty + inQty));
}
export const LOSS_REASONS = ['Casse', 'Vol', 'Périmé', 'Autre'] as const;
export type LossReason = typeof LOSS_REASONS[number];
export const LOSS_REASONS_EN: Record<LossReason, string> = { Casse: 'Breakage', Vol: 'Theft', Périmé: 'Expired', Autre: 'Other' };
/** Note d'une perte : « Perte : Casse — détail ». La raison se relit avec `lossReasonOf`. */
export const lossNote = (reason: LossReason, note?: string): string => `Perte : ${reason}${note && note.trim() ? ` — ${note.trim()}` : ''}`.slice(0, 300);
export const lossReasonOf = (note?: string): LossReason | null => { const m = /^Perte : (Casse|Vol|Périmé|Autre)/.exec(note || ''); return m ? (m[1] as LossReason) : null; };

/** Montant d'un achat de stock (S3.3) : quantité × prix payé par unité, arrondi à l'Ar. 0 si le prix n'est pas connu. */
export const purchaseAmount = (qty: number, unitCost?: number): number => Math.round(Math.abs(qty) * (unitCost || 0));

// ---------- Catégories des produits (liste par défaut, modifiable ; enregistrée dans les réglages) ----------
export const DEFAULT_STOCK_CATEGORIES = ['Papeterie', 'Informatique', 'Matériel et outils', 'Entretien', 'Emballage', 'Alimentation', 'Boissons', 'Autre'];
export const STOCK_CATEGORY_MAX = 30;
export const STOCK_CATEGORY_NAME_MAX = 40;
export const cleanCategoryName = (s: unknown): string => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, STOCK_CATEGORY_NAME_MAX);
/** Clé de comparaison : sans accent ni majuscule, pour qu'« Électricité » et « electricite » soient la même catégorie. */
export const categoryKey = (s: unknown): string => cleanCategoryName(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Nettoie la liste (même règle que le serveur) : noms propres, sans doublon, 30 au plus. Pas une liste = null (une liste vide est gardée). */
export function cleanCategoryList(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of raw) {
    if (typeof x !== 'string') continue;
    const name = cleanCategoryName(x);
    const key = categoryKey(name);
    if (!name || seen.has(key)) continue;
    seen.add(key); out.push(name);
    if (out.length >= STOCK_CATEGORY_MAX) break;
  }
  return out;
}
/** La liste à proposer : celle de l'admin, plus les catégories déjà utilisées par des produits mais absentes de la liste (rien ne disparaît). */
export function categoryOptions(list: string[], products: { category: string }[]): string[] {
  const out = [...list];
  const keys = new Set(out.map(categoryKey));
  for (const p of products) {
    const name = cleanCategoryName(p.category);
    if (name && !keys.has(categoryKey(name))) { keys.add(categoryKey(name)); out.push(name); }
  }
  return out;
}

// ---------- Stockages (Stockage 1, 2…) : chaque produit est dans UN seul stockage, jamais mélangés ----------
export interface StockSpace { id: string; name: string; photo_url?: string } // photo_url : la photo de la boutique (facultative, utils/shopPhoto.ts)
export const DEFAULT_STORAGE_ID = 'main';
export const DEFAULT_STOCK_SPACES: StockSpace[] = [{ id: DEFAULT_STORAGE_ID, name: 'Stockage 1' }];
export const STOCK_SPACE_MAX = 10;
/** Choix « Tous les stockages » : tous les produits ensemble (lecture, suivi, bénéfice et pertes). Ce n'est PAS un vrai stockage : un produit n'y est jamais créé ni déplacé. */
export const ALL_SPACES = '__all__';
export const isStorageId = (s: unknown): s is string => typeof s === 'string' && /^[a-z0-9_-]{1,32}$/.test(s);
/** Le stockage d'un produit ; un produit sans stockage (ancien) est dans le premier. */
/** Le nom écrit est-il celui du stockage ? Sans tenir compte des majuscules ni des espaces en trop. Même règle que le serveur (`spaceNameKey`, route stock-space-delete). */
export const spaceNameKey = (s: string): string => String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
export const sameSpaceName = (typed: string, name: string): boolean => spaceNameKey(typed) !== '' && spaceNameKey(typed) === spaceNameKey(name);
export const productStorage = (p: { storage_id?: string }): string => p.storage_id || DEFAULT_STORAGE_ID;
/** Nettoie la liste des stockages (même règle que le serveur). Pas une liste ou vide = null (on garde alors celle qui existe, ou la liste par défaut). */
export function cleanSpaceList(raw: unknown): StockSpace[] | null {
  if (!Array.isArray(raw)) return null;
  const ids = new Set<string>(), names = new Set<string>();
  const out: StockSpace[] = [];
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue;
    const { id, name: rawName, photo_url: rawPhoto } = x as { id?: unknown; name?: unknown; photo_url?: unknown };
    if (!isStorageId(id) || typeof rawName !== 'string' || ids.has(id)) continue;
    const name = cleanCategoryName(rawName);
    const key = categoryKey(name);
    if (!name || names.has(key)) continue;
    const photo = cleanShopPhoto(rawPhoto);
    ids.add(id); names.add(key); out.push(photo ? { id, name, photo_url: photo } : { id, name });
    if (out.length >= STOCK_SPACE_MAX) break;
  }
  return out.length ? out : null;
}
/** Un identifiant libre pour un nouveau stockage : s2, s3… */
export function newSpaceId(existing: StockSpace[]): string {
  const used = new Set(existing.map(s => s.id));
  for (let n = 2; n < 1000; n++) if (!used.has(`s${n}`)) return `s${n}`;
  return `s${Date.now().toString(36)}`;
}
/** Les produits d'UN stockage et leurs mouvements (jamais ceux des autres stockages). `ALL_SPACES` = tous les produits ensemble. */
export function inSpace<P extends { id: string; storage_id?: string }, M extends { product_id: string }>(products: P[], moves: M[], spaceId: string): { products: P[]; moves: M[] } {
  const mine = spaceId === ALL_SPACES ? products.slice() : products.filter(p => productStorage(p) === spaceId);
  const ids = new Set(mine.map(p => p.id));
  return { products: mine, moves: moves.filter(m => ids.has(m.product_id)) };
}
