// Caisse (point de vente) : règles pures, sans écran, sans réseau et sans serveur. Plan : TODO_CAISSE.md (étape C1).
// Utilisées par la page Caisse (étapes C2 à C5) et par le contrôle `npm run check:pos`.
// Une vente n'ajoute AUCUN champ nouveau : elle s'écrit avec des mouvements de stock « sortie » et UNE entrée d'argent (catégorie « Ventes »),
// reliés par un numéro `V-AAAAMMJJ-NNN` écrit dans la note. Le serveur garde déjà ces champs (voir TODO_CAISSE.md § 3).
// La quantité en stock n'est jamais écrite par la caisse : seulement des mouvements. Rien n'est jamais supprimé : une correction est une nouvelle ligne.
import type { CashEntry, Product, StockMove } from '../types';
import { MAX_AMOUNT, parseAmount, type CashDraft } from './finance';
import { payNote, splitPay, storedMethod, type PayParts, type SalePay } from './posPay';
import { fuzzyNameCost, newBudget } from './posFuzzy';
import { sortHits, type PosSort } from './posSort';
import { cleanOrder } from './zonePlan';
import { MAX_QTY, round2, type MoveDraft } from './stock';

export const SALES_CATEGORY = 'Ventes';
export const RETURN_CATEGORY = 'Retour client';

// ---------- 1) Recherche de produit ----------

/** Minuscules, sans accents, espaces simples : « Lait  Concentré » → « lait concentre ». */
export const normalize = (s: unknown): string =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export interface PosHit { product: Product; qty: number; empty: boolean; rank: number; byCode?: boolean; soldWeek?: number; soldMonth?: number; favorite?: boolean; fuzzy?: boolean; fuzzyCost?: number }

/**
 * Cherche dans le nom (et la catégorie, en dernier recours). Ignore majuscules et accents, ne dépend pas de l'ordre des mots.
 * Rang -1 (`byCode`) = la recherche est EXACTEMENT le code du produit (C7 : un scanner écrit le code puis envoie Entrée) ; ce produit passe toujours en premier.
 * Rang 0 = le nom commence par la recherche ; 1 = chaque mot tapé commence un mot du nom ; 2 = le nom contient chaque mot tapé ; 3 = seulement la catégorie.
 * Rang 4 (`fuzzy`, C11.4, utils/posFuzzy.ts) = ressemble : une faute de frappe (2 à partir de 7 lettres) ou la MÊME PRONONCIATION (« sez » trouve « chaisse »). Du plus proche (`fuzzyCost` 0) au moins proche, toujours APRÈS tous les résultats exacts ; nom seulement, pas la catégorie.
 * Les produits épuisés sont gardés (marqués `empty`) mais passent après les autres du même rang. Recherche vide = tous les produits.
 * `sold` (C13 / P3, utils/posBest.ts) : argent net vendu par produit sur 7 et 30 jours, seulement pour le tri « Plus vendus ».
 * `sort` (C13 / P1, utils/posSort.ts) : tri choisi par la personne, appliqué SEULEMENT quand la recherche est vide ; quand on tape, la pertinence garde la main (le scanner et « Entrée » ne changent pas).
 */
export function searchProducts(products: Product[], qty: Map<string, number>, query: string, limit = 60, sort: PosSort = [], sold: { week: Map<string, number>; month: Map<string, number> } | null = null): PosHit[] {
  const q = normalize(query);
  const tokens = q ? q.split(' ') : [];
  const hits: PosHit[] = [];
  const budget = newBudget(); // plafond de comparaisons du flou pour CETTE recherche (tablette de 2 Go)
  for (const p of products) {
    const have = qty.get(p.id) ?? 0;
    const base = { product: p, qty: have, empty: have <= 0, soldWeek: sold?.week.get(p.id) ?? 0, soldMonth: sold?.month.get(p.id) ?? 0, favorite: p.favorite === true };
    if (!tokens.length) { hits.push({ ...base, rank: 0 }); continue; }
    const name = normalize(p.name);
    const words = name.split(' ');
    if (p.code && normalize(p.code) === q) { hits.push({ ...base, rank: -1, byCode: true }); continue; }
    let rank = -1;
    if (name.startsWith(q)) rank = 0;
    else if (tokens.every(t => words.some(w => w.startsWith(t)))) rank = 1;
    else if (tokens.every(t => name.includes(t))) rank = 2;
    else { const hay = `${name} ${normalize(p.category)}`; if (tokens.every(t => hay.includes(t))) rank = 3; }
    if (rank >= 0) hits.push({ ...base, rank });
    else { // ressemblance (C11.4) : mots du nom séparés aussi aux tirets et aux points (« riz-local »), du plus proche au moins proche
      const cost = fuzzyNameCost(tokens, words.flatMap(w => w.split(/[^a-z0-9]+/).filter(Boolean)), budget);
      if (cost >= 0) hits.push({ ...base, rank: 4, fuzzy: true, fuzzyCost: cost });
    }
  }
  // Ordre habituel (aucun tri choisi) : sans recherche, les produits NUMÉROTÉS dans leur zone d'abord (1, 2, 3… — épuisés compris : un numéro est une place fixe), puis le reste ; avec une recherche, la pertinence garde la main.
  const zoneNo = (h: PosHit): number => (tokens.length ? 0 : cleanOrder(h.product.zone_order) || 1e9);
  hits.sort((a, b) => a.rank - b.rank || zoneNo(a) - zoneNo(b) || Number(a.empty) - Number(b.empty) || (a.fuzzyCost ?? 0) - (b.fuzzyCost ?? 0) || a.product.name.localeCompare(b.product.name));
  return (tokens.length ? hits : sortHits(hits, sort)).slice(0, limit); // le tri choisi passe AVANT la coupe à `limit` : « le plus cher » est bien le plus cher de tous
}

// ---------- 2) Panier ----------

export interface CartLine { product_id: string; qty: number }
export type Cart = CartLine[];
export type CartError = 'qty' | 'product';
export type CartResult = { ok: true; cart: Cart } | { ok: false; error: CartError; cart: Cart };

const DECIMAL_UNITS = new Set(['kg', 'g', 'l', 'litre', 'litres', 'liter', 'liters', 'ml', 'cl', 'm', 'metre', 'metres', 'meter', 'meters', 'cm']);
/** Une quantité décimale (1,5 kg) n'a de sens que pour kg, litre, mètre… Une « unité », une boîte ou une pièce reste entière. */
export const allowsDecimal = (unit: unknown): boolean => DECIMAL_UNITS.has(normalize(unit));

/** Quantité valable pour ce produit : nombre fini, > 0, ≤ MAX_QTY, entier sauf kg / litre… ; arrondie à 2 décimales. null = refusée. */
export function cleanQty(product: Pick<Product, 'unit'>, v: string | number): number | null {
  const n = parseAmount(v);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_QTY) return null;
  const r = round2(n);
  if (r <= 0) return null;
  if (!allowsDecimal(product.unit) && !Number.isInteger(r)) return null;
  return r;
}

/** Ajoute un produit : le même produit s'additionne (jamais deux lignes pour un produit). */
export function cartAdd(cart: Cart, product: Product, qty: string | number = 1): CartResult {
  const q = cleanQty(product, qty);
  if (q === null) return { ok: false, error: 'qty', cart };
  const have = cart.find(l => l.product_id === product.id);
  if (!have) return { ok: true, cart: [...cart, { product_id: product.id, qty: q }] };
  const sum = round2(have.qty + q);
  if (sum > MAX_QTY) return { ok: false, error: 'qty', cart };
  return { ok: true, cart: cart.map(l => (l.product_id === product.id ? { ...l, qty: sum } : l)) };
}

/** Remplace la quantité d'une ligne (clavier numérique). Une quantité refusée ne change rien. */
export function cartSetQty(cart: Cart, product: Product, qty: string | number): CartResult {
  if (!cart.some(l => l.product_id === product.id)) return { ok: false, error: 'product', cart };
  const q = cleanQty(product, qty);
  if (q === null) return { ok: false, error: 'qty', cart };
  return { ok: true, cart: cart.map(l => (l.product_id === product.id ? { ...l, qty: q } : l)) };
}

/** Bouton « − » : enlève 1 ; arrivé à 0 (ou moins), la ligne disparaît. */
export function cartStep(cart: Cart, product: Product, delta: 1 | -1): CartResult {
  const line = cart.find(l => l.product_id === product.id);
  if (!line) return delta > 0 ? cartAdd(cart, product, 1) : { ok: false, error: 'product', cart };
  const next = round2(line.qty + delta);
  if (next <= 0) return cartRemove(cart, product.id);
  return cartSetQty(cart, product, next);
}

export function cartRemove(cart: Cart, productId: string): CartResult {
  if (!cart.some(l => l.product_id === productId)) return { ok: false, error: 'product', cart };
  return { ok: true, cart: cart.filter(l => l.product_id !== productId) };
}
export const cartClear = (): Cart => [];

/** Total d'une ligne en Ar entiers (arrondi comme `Math.round`, comme le serveur). */
export const lineTotal = (qty: number, priceAr: number): number => Math.round(qty * priceAr);

/** Total du panier : somme des lignes arrondies une par une (le ticket tombe toujours juste). Un produit inconnu compte 0. */
export function cartTotal(cart: Cart, products: Product[]): number {
  const byId = new Map(products.map(p => [p.id, p]));
  return cart.reduce((t, l) => t + lineTotal(l.qty, byId.get(l.product_id)?.sell_price_ar ?? 0), 0);
}
/** Nombre d'articles (somme des quantités), pour « 3 articles ». */
export const cartCount = (cart: Cart): number => round2(cart.reduce((t, l) => t + l.qty, 0));

// ---------- 3) Espèces ----------

export type CashError = 'received' | 'short';
export type ChangeResult = { ok: true; change: number } | { ok: false; error: CashError };

/** Monnaie à rendre = reçu − total. Refus si le montant reçu n'est pas un nombre, ou s'il est plus petit que le total. */
export function changeDue(total: number, received: string | number): ChangeResult {
  const r = parseAmount(received);
  if (!Number.isFinite(r) || r < 0 || r > MAX_AMOUNT) return { ok: false, error: 'received' };
  const rounded = Math.round(r);
  if (rounded < total) return { ok: false, error: 'short' };
  return { ok: true, change: rounded - total };
}

// ---------- 4) Stock ----------

export interface StockProblem { product_id: string; have: number; want: number }

/** On ne vend pas plus que le stock. Renvoie les lignes qui feraient passer un produit sous zéro (liste vide = tout va bien). `allowBelowZero` : réglage plus tard (C6), éteint au départ. */
export function stockProblems(cart: Cart, qty: Map<string, number>, allowBelowZero = false): StockProblem[] {
  if (allowBelowZero) return [];
  return cart.filter(l => round2((qty.get(l.product_id) ?? 0) - l.qty) < 0).map(l => ({ product_id: l.product_id, have: qty.get(l.product_id) ?? 0, want: l.qty }));
}

// ---------- 5) Numéro de vente et notes ----------

const NO_RE = /^V-(\d{8})-(\d{3,})$/;
const NOTE_RE = /^(Vente|Retour|Annulation|Paiement) (V-\d{8}-\d{3,})(?: · prix (\d+))?(?: · payé (\d+))?(?: · remise (\d+))?(?: · crédit ([A-Za-z0-9_-]{1,80}))?/;
export type SaleNoteKind = 'sale' | 'return' | 'cancel' | 'payment';
export interface SaleNote { kind: SaleNoteKind; no: string; price?: number; paid?: number /* prix payé par pièce (vente à prix par article) */; discount?: number; credit?: string }

/** « Vente V-20261129-004 · prix 1500 » → { kind, no, price }. Toute autre note (entrée normale, ajustement…) → null : la caisse ne touche jamais aux autres lignes. */
export function parseSaleNote(note: unknown): SaleNote | null {
  const m = NOTE_RE.exec(String(note ?? ''));
  if (!m) return null;
  return { kind: m[1] === 'Vente' ? 'sale' : m[1] === 'Retour' ? 'return' : m[1] === 'Paiement' ? 'payment' : 'cancel', no: m[2], ...(m[3] !== undefined ? { price: Number(m[3]) } : {}), ...(m[4] !== undefined ? { paid: Number(m[4]) } : {}), ...(m[5] !== undefined ? { discount: Number(m[5]) } : {}), ...(m[6] !== undefined ? { credit: m[6] } : {}) };
}
const KIND_WORD: Record<SaleNoteKind, string> = { sale: 'Vente', return: 'Retour', cancel: 'Annulation', payment: 'Paiement' };
const lineNote = (kind: SaleNoteKind, no: string, price: number, discount = 0, credit = '', paid?: number): string => `${KIND_WORD[kind]} ${no} · prix ${Math.round(price)}${paid !== undefined ? ` · payé ${Math.round(paid)}` : ''}${discount > 0 ? ` · remise ${Math.round(discount)}` : ''}${credit ? ` · crédit ${credit}` : ''}`;
const headNote = (kind: SaleNoteKind, no: string, extra: string): string => `${KIND_WORD[kind]} ${no}${extra ? ` · ${extra}` : ''}`;

/** Prochain numéro du jour : le plus grand NNN déjà écrit ce jour-là + 1 (sur les mouvements ET l'argent), sur 3 chiffres. */
export function nextSaleNumber(date: string, moves: Pick<StockMove, 'note'>[], cash: Pick<CashEntry, 'note'>[] = []): string {
  const day = date.replace(/-/g, '');
  let max = 0;
  for (const x of [...moves, ...cash]) {
    const p = parseSaleNote(x.note);
    const m = p && NO_RE.exec(p.no);
    if (m && m[1] === day) max = Math.max(max, Number(m[2]));
  }
  return `V-${day}-${String(max + 1).padStart(3, '0')}`;
}

// ---------- 6) Fabrication des écritures d'une vente ----------

export type SaleError = 'empty' | 'price' | 'product' | 'stock' | 'received' | 'short' | 'date' | 'total' | 'parts' | 'ref' | 'discount' | 'client';
export interface SaleInput { cart: Cart; products: Product[]; qty: Map<string, number>; date: string; no: string; received: string | number; allowBelowZero?: boolean; pay?: SalePay; discount?: number; discountCap?: number; credit?: { client_id: string }; paid?: Record<string, number> /* prix payé par pièce, par produit (seulement ceux qui changent) : vente à prix par article */; maxUpPct?: number /* hausse maximale d'un prix en % (réglage « Prix plus haut que le prix normal ») ; absent = un prix plus haut est refusé */ }
export type SaleResult =
  | { ok: true; no: string; total: number; gross: number; discount: number; received: number; change: number; count: number; moves: MoveDraft[]; cash: CashDraft; pay: PayParts; credit?: string }
  | { ok: false; error: SaleError; ids?: string[] };

const isRealDate = (d: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

/**
 * Fabrique TOUTES les écritures d'une vente, ou refuse (rien à moitié) :
 * un mouvement `out` par ligne (note « Vente V-… · prix 1500 ») + une seule entrée d'argent « Ventes » du total (note « Vente V-… · 3 articles »).
 * Refus : panier vide, produit inconnu, prix de vente à 0 (`ids` = les produits en cause), stock insuffisant, montant reçu trop petit.
 */
export function buildSale(i: SaleInput): SaleResult {
  if (!i.cart.length) return { ok: false, error: 'empty' };
  if (!isRealDate(i.date) || !NO_RE.test(i.no)) return { ok: false, error: 'date' };
  const byId = new Map(i.products.map(p => [p.id, p]));
  const unknown = i.cart.filter(l => !byId.has(l.product_id)).map(l => l.product_id);
  if (unknown.length) return { ok: false, error: 'product', ids: unknown };
  const free = i.cart.filter(l => !(byId.get(l.product_id)!.sell_price_ar > 0)).map(l => l.product_id);
  if (free.length) return { ok: false, error: 'price', ids: free };
  const short = stockProblems(i.cart, i.qty, i.allowBelowZero);
  if (short.length) return { ok: false, error: 'stock', ids: short.map(s => s.product_id) };
  const gross = cartTotal(i.cart, i.products);
  if (gross < 1) return { ok: false, error: 'total' };
  const itemPaid = i.paid && Object.keys(i.paid).length > 0 ? i.paid : null; // prix par article : la remise vient des prix, pas d'un montant global
  if (itemPaid && i.discount) return { ok: false, error: 'discount' };
  let itemDisc = 0, itemUp = 0; // baisses (remise) et hausses (prix payé plus haut que le prix normal)
  if (itemPaid) for (const l of i.cart) {
    const cat = byId.get(l.product_id)!.sell_price_ar, pd = itemPaid[l.product_id] ?? cat;
    if (!Number.isInteger(pd) || pd < 1 || (pd > cat && (!i.maxUpPct || pd > Math.floor(cat * (1 + Math.min(500, i.maxUpPct) / 100))))) return { ok: false, error: 'discount' };
    itemDisc += Math.max(0, lineTotal(l.qty, cat) - lineTotal(l.qty, pd)); itemUp += Math.max(0, lineTotal(l.qty, pd) - lineTotal(l.qty, cat));
  }
  const discount = itemPaid ? itemDisc : i.discount === undefined ? 0 : i.discount; // C9 : remise sur toute la vente, en Ar entiers (calculée par utils/posDiscount.ts)
  if (!Number.isInteger(discount) || discount < 0 || discount >= gross || (i.discountCap !== undefined && discount > i.discountCap)) return { ok: false, error: 'discount' };
  const total = gross - discount + itemUp; // ce que le client paie (catalogue − baisses + hausses)
  if (i.credit && !/^[A-Za-z0-9_-]{1,80}$/.test(i.credit.client_id)) return { ok: false, error: 'client' };
  const sp = i.credit ? { ok: true as const, parts: { cash: 0, mobile: 0, card: 0 } } : splitPay(total, i.pay); // vente à crédit : rien n'est payé maintenant (le client doit `total`) // C9 : espèces seules (comme avant), mobile money, carte ou mixte
  if (!sp.ok) return { ok: false, error: sp.error };
  let change = 0, received = i.credit ? 0 : total;
  if (sp.parts.cash > 0) { // la monnaie ne se calcule que sur la part payée en espèces
    const c = changeDue(sp.parts.cash, i.received);
    if (!c.ok) return { ok: false, error: c.error };
    change = c.change; received = Math.round(parseAmount(i.received));
  }
  const count = cartCount(i.cart);
  const moves: MoveDraft[] = i.cart.map(l => ({ product_id: l.product_id, type: 'out', qty: l.qty, date: i.date, note: lineNote('sale', i.no, byId.get(l.product_id)!.sell_price_ar, discount, i.credit?.client_id, itemPaid ? (itemPaid[l.product_id] ?? byId.get(l.product_id)!.sell_price_ar) : undefined), ...(byId.get(l.product_id)!.buy_price_ar > 0 ? { cost_ar: byId.get(l.product_id)!.buy_price_ar } : {}) }));
  const pn = payNote(i.pay, sp.parts);
  const method = storedMethod(i.pay, sp.parts);
  const cash: CashDraft = { kind: 'in', category: SALES_CATEGORY, amount: total, date: i.date, note: headNote('sale', i.no, `${count} article${count > 1 ? 's' : ''}${discount > 0 ? ` · remise ${discount}` : ''}${pn ? ` · ${pn}` : ''}`), ...(method !== 'espèces' ? { payment_method: method } : {}) };
  return { ok: true, no: i.no, total, gross, discount, received, change, count, moves, cash, pay: sp.parts, ...(i.credit ? { credit: i.credit.client_id } : {}) }; // vente à crédit : `cash` n'est PAS écrit (aucun argent reçu)
}

// ---------- 7) Ventes reconstruites, retours, annulations ----------

export interface SaleLineView { product_id: string; qty: number; returned: number; remaining: number; price: number; paid?: number /* prix payé par pièce (vente à prix par article ; alors TOUTES les lignes l'ont) */; cost?: number /* prix d'achat par pièce le jour de la vente ; absent = vente ancienne */ }
export interface SaleView {
  no: string; date: string; lines: SaleLineView[];
  total: number; // ce que le client a payé : total des lignes − remise (sans remise : le total des lignes)
  gross: number; // total des lignes vendues, aux prix du catalogue (avant remise)
  discount: number; // remise accordée sur toute la vente en Ar (0 = aucune) ; écrite dans les notes des mouvements (« · remise 500 »)
  credit?: string; // vente à crédit : l'identifiant du client qui doit l'argent (écrit dans les notes des mouvements : « · crédit cl-… ») ; absent = payée à la vente
  returnedAmount: number; // argent rendu (retours + annulation) ; avec une remise : au prorata de ce qui a été payé
  state: 'ok' | 'partial' | 'returned' | 'cancelled';
}

/** Reconstruit les ventes à partir des mouvements qui portent un numéro (jamais d'autre ligne). Ordre : les plus récentes d'abord. */
/** Part de ce qui a été payé qui correspond à `part` (en prix du catalogue) d'une vente de total `gross` avec `discount` : proportionnelle ; toute la vente (part = gross) rend exactement gross − discount. */
export const netShare = (gross: number, discount: number, part: number): number => gross > 0 ? Math.round((part * (gross - discount)) / gross) : 0;

/** Vente à prix par article : toutes les lignes ont un prix payé. Alors l'argent de chaque ligne = quantité × prix payé (jamais de prorata). */
export const isItemSale = (lines: { paid?: number }[]): boolean => lines.length > 0 && lines.every(l => l.paid !== undefined);

export function listSales(moves: StockMove[]): SaleView[] {
  const sales = new Map<string, { date: string; lines: Map<string, { qty: number; returned: number; price: number; paid?: number; costQty: number; costSum: number }>; cancelled: boolean; discount: number; credit: string }>();
  const ordered = moves.filter(m => parseSaleNote(m.note)).slice().sort((a, b) => a.date.localeCompare(b.date) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
  for (const m of ordered) { // d'abord les ventes, ensuite les retours (un retour sans vente connue est ignoré)
    const n = parseSaleNote(m.note)!;
    if (n.kind !== 'sale' || m.type !== 'out') continue;
    const s = sales.get(n.no) ?? { date: m.date, lines: new Map(), cancelled: false, discount: 0, credit: '' };
    if (n.discount && n.discount > s.discount) s.discount = n.discount;
    if (n.credit && !s.credit) s.credit = n.credit;
    const l = s.lines.get(m.product_id) ?? { qty: 0, returned: 0, price: n.price ?? 0, ...(n.paid !== undefined ? { paid: n.paid } : {}), costQty: 0, costSum: 0 };
    l.qty = round2(l.qty + Math.abs(m.qty));
    if (typeof m.cost_ar === 'number' && m.cost_ar > 0) { l.costQty = round2(l.costQty + Math.abs(m.qty)); l.costSum += Math.abs(m.qty) * m.cost_ar; }
    s.lines.set(m.product_id, l); sales.set(n.no, s);
  }
  for (const m of ordered) {
    const n = parseSaleNote(m.note)!;
    if (n.kind === 'sale' || m.type !== 'in') continue;
    const s = sales.get(n.no), l = s?.lines.get(m.product_id);
    if (!s || !l) continue;
    l.returned = round2(l.returned + Math.abs(m.qty));
    if (n.kind === 'cancel') s.cancelled = true;
  }
  const out: SaleView[] = [];
  for (const [no, s] of sales) {
    const lines: SaleLineView[] = [...s.lines].map(([product_id, l]) => ({ product_id, qty: l.qty, returned: Math.min(l.qty, l.returned), remaining: round2(Math.max(0, l.qty - l.returned)), price: l.price, ...(l.paid !== undefined ? { paid: l.paid } : {}), ...(l.costQty > 0 && l.costQty >= l.qty ? { cost: l.costSum / l.qty } : {}) }));
    const gross = lines.reduce((t, l) => t + lineTotal(l.qty, l.price), 0);
    const item = isItemSale(lines); // prix par article : le payé et le rendu se comptent ligne par ligne, au prix payé
    const paidTotal = item ? lines.reduce((t, l) => t + lineTotal(l.qty, l.paid!), 0) : gross;
    const discount = item ? (paidTotal < gross && paidTotal >= 1 ? gross - paidTotal : 0) : s.discount > 0 && s.discount < gross ? s.discount : 0; // une remise illisible ou plus grande que la vente est ignorée (jamais de montant négatif)
    const grossReturned = lines.reduce((t, l) => t + lineTotal(l.returned, l.price), 0);
    const total = item ? paidTotal : gross - discount;
    const returnedAmount = item ? lines.reduce((t, l) => t + lineTotal(l.returned, l.paid!), 0) : discount > 0 ? netShare(gross, discount, grossReturned) : grossReturned;
    const allBack = lines.every(l => l.remaining === 0);
    out.push({ no, date: s.date, lines, total, gross, discount, ...(s.credit ? { credit: s.credit } : {}), returnedAmount, state: allBack ? (s.cancelled ? 'cancelled' : 'returned') : lines.some(l => l.returned > 0) ? 'partial' : 'ok' });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || b.no.localeCompare(a.no));
}

export type ReturnError = 'empty' | 'sale' | 'qty' | 'date' | 'already';
export interface ReturnInput { sale: SaleView; picks: CartLine[]; date: string; kind: 'return' | 'cancel'; method?: string; credit?: { paid: number; refunded: number }; reason?: string; restock?: boolean }
export type ReturnResult =
  | { ok: true; no: string; amount: number; value: number; moves: MoveDraft[]; cash: CashDraft }
  | { ok: false; error: ReturnError };

/**
 * Retour de lignes choisies (`kind: 'return'`) ou annulation de TOUT ce qui reste (`kind: 'cancel'`, `picks` ignoré).
 * Un retour ne dépasse jamais le « reste retournable » de la ligne : une ligne déjà retournée ne l'est pas deux fois.
 * Écritures : un mouvement `in` par ligne + une sortie d'argent « Retour client » du montant rendu (prix du jour de la vente).
 */
/** Raison d'un retour : texte court, espaces nettoyés, 120 caractères au plus (même règle que le serveur). */
export const cleanReason = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 120) : '');
/** Note d'une sortie « produit abîmé » : n'est PAS une note de vente (parseSaleNote la ignore), donc elle compte comme perte dans « Bénéfice et pertes ». Même texte que la base (`df_return_sale`). */
const lossNote = (no: string, reason: string): string => `Perte retour ${no}${reason ? ` · ${reason}` : ''}`;
export function buildReturn(i: ReturnInput): ReturnResult {
  if (!isRealDate(i.date)) return { ok: false, error: 'date' };
  const lines = i.sale.lines;
  const picks: CartLine[] = i.kind === 'cancel' ? lines.filter(l => l.remaining > 0).map(l => ({ product_id: l.product_id, qty: l.remaining })) : i.picks.filter(p => p.qty > 0);
  if (i.kind === 'cancel' && !picks.length) return { ok: false, error: 'already' };
  if (!picks.length) return { ok: false, error: 'empty' };
  const seen = new Set<string>();
  const reason = cleanReason(i.reason);
  let lineCount = 0;
  let amount = 0, grossAfter = 0; // grossAfter = ce qui sera rendu en tout (prix du catalogue) après ce retour
  const moves: MoveDraft[] = [];
  for (const p of picks) {
    const l = lines.find(x => x.product_id === p.product_id);
    if (!l || seen.has(p.product_id)) return { ok: false, error: 'sale' };
    seen.add(p.product_id);
    const q = round2(Number(p.qty));
    if (!Number.isFinite(q) || q <= 0) return { ok: false, error: 'qty' };
    if (l.remaining <= 0) return { ok: false, error: 'already' };
    if (q > l.remaining) return { ok: false, error: 'qty' };
    amount += lineTotal(q, l.price);
    grossAfter += lineTotal(round2(l.returned + q), l.price);
    moves.push({ product_id: p.product_id, type: 'in', qty: q, date: i.date, note: lineNote(i.kind, i.sale.no, l.price) });
    if (i.restock === false) moves.push({ product_id: p.product_id, type: 'out', qty: q, date: i.date, note: lossNote(i.sale.no, reason) }); // produit abîmé : le stock ne remonte pas ; la sortie « Perte retour » le dit (elle compte comme perte)
    lineCount++;
  }
  const pickedIds = new Set(picks.map(p => p.product_id));
  const grossBefore = lines.reduce((t, l) => t + lineTotal(l.returned, l.price), 0);
  const grossRest = lines.filter(l => !pickedIds.has(l.product_id)).reduce((t, l) => t + lineTotal(l.returned, l.price), 0);
  const grossAfterAll = grossAfter + grossRest; // tout ce qui aura été rendu (prix du catalogue) après ce retour
  let returnedAfter = i.sale.discount > 0 ? netShare(i.sale.gross, i.sale.discount, grossAfterAll) : grossAfterAll;
  if (isItemSale(lines)) { // prix par article : chaque pièce rendue = son prix payé exact ; tout annuler = rendre exactement le reste du payé
    const before = lines.reduce((t, l) => t + lineTotal(l.returned, l.paid!), 0);
    const after = lines.reduce((t, l) => { const pk = picks.find(p => p.product_id === l.product_id); return t + lineTotal(round2(l.returned + (pk ? round2(Number(pk.qty)) : 0)), l.paid!); }, 0);
    returnedAfter = i.kind === 'cancel' ? i.sale.total : after;
    amount = returnedAfter - before;
  } else if (i.sale.discount > 0) amount = returnedAfter - netShare(i.sale.gross, i.sale.discount, grossBefore); // vente avec remise : on rend au prorata de ce qui a été payé (les retours successifs totalisent exactement le payé)
  if (amount < 1) return { ok: false, error: 'qty' };
  // `value` = la valeur des articles qui reviennent (ce que la dette baisse pour une vente à crédit) ; `refund` = l'argent réellement rendu
  let refund = amount;
  if (i.sale.credit) { // vente à crédit : la dette baisse d'abord ; on ne rend de l'argent que si le client a déjà payé plus que ce qu'il garde (jamais deux fois)
    const paid = i.credit?.paid ?? 0, back = i.credit?.refunded ?? 0;
    refund = Math.max(0, Math.max(0, paid - (i.sale.total - returnedAfter)) - back);
  }
  const cash: CashDraft = { kind: 'out', category: RETURN_CATEGORY, amount: refund, date: i.date, note: headNote(i.kind, i.sale.no, `${lineCount} ligne${lineCount > 1 ? 's' : ''}${reason ? ` · ${reason}` : ''}`), ...(i.method ? { payment_method: i.method } : {}) };
  return { ok: true, no: i.sale.no, amount: refund, value: amount, moves, cash }; // pour une vente à crédit `amount` peut être 0 : alors aucune ligne d'argent n'est écrite
}

// ---------- 8) Clôture du jour ----------

export interface DayClosing { date: string; sales: number; total: number; returns: number; net: number; expectedCash: number }

/** Clôture d'un jour, à partir de l'argent : ventes (entrées « Ventes ») et retours (sorties « Retour client ») écrits CE jour-là. Les espèces attendues = le net. */
export function dayClosing(cash: CashEntry[], date: string): DayClosing {
  const nos = new Set<string>();
  let total = 0, returns = 0;
  for (const e of cash) {
    if (e.date !== date) continue;
    const n = parseSaleNote(e.note);
    if (!n) continue;
    if (e.kind === 'in' && e.category === SALES_CATEGORY && n.kind === 'sale') { total += e.amount_ar; nos.add(n.no); }
    else if (e.kind === 'out' && e.category === RETURN_CATEGORY && n.kind !== 'sale') returns += e.amount_ar;
  }
  return { date, sales: nos.size, total, returns, net: total - returns, expectedCash: total - returns };
}

// ---------- 9) Protection contre le double toucher ----------

/** Verrou : tant qu'une vente part, un deuxième toucher sur « Valider » ne fait rien. `take()` renvoie true une seule fois ; `release()` le rend. */
export function createSaleLock(): { take: () => boolean; release: () => void; busy: () => boolean } {
  let busy = false;
  return { take: () => { if (busy) return false; busy = true; return true; }, release: () => { busy = false; }, busy: () => busy };
}

// ---------- 10) Calculatrice de la Caisse ----------
// Petite calculatrice « de poche » : chaque opération s'exécute dès qu'on appuie sur la suivante (2 + 3 × 4 = 20).
// Aucun lien avec le stock ni l'argent : elle ne sert qu'à calculer sans quitter le site. Contrôlée par `npm run check:pos`.
export type CalcOp = '+' | '-' | '×' | '÷';
export type CalcKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | ',' | '+' | '-' | '×' | '÷' | '%' | '=' | 'C' | '⌫';
export interface CalcState { display: string; acc: number | null; op: CalcOp | null; fresh: boolean; error: boolean }
export const CALC_ERROR = 'Erreur';
export const CALC_MAX_DIGITS = 15;
export const calcInitial = (): CalcState => ({ display: '0', acc: null, op: null, fresh: true, error: false });

const calcParse = (display: string): number => Number(display.replace(',', '.'));
/** Résultat arrondi à 12 chiffres (0,1 + 0,2 = 0,3), écrit avec la virgule, sans zéros inutiles. null = trop grand ou pas un nombre. */
export function calcFormat(n: number): string | null {
  if (!Number.isFinite(n)) return null;
  const r = parseFloat(n.toPrecision(12));
  if (Math.abs(r) >= 1e15) return null;
  if (r === 0) return '0';
  return r.toFixed(10).replace(/\.?0+$/, '').replace('.', ',');
}
const calcFail = (): CalcState => ({ display: CALC_ERROR, acc: null, op: null, fresh: true, error: true });
function calcApply(a: number, op: CalcOp, b: number): number | null {
  if (op === '+') return a + b;
  if (op === '-') return a - b;
  if (op === '×') return a * b;
  return b === 0 ? null : a / b; // division par zéro : erreur claire, jamais Infinity ni NaN
}

/** Appui sur une touche : renvoie le nouvel état (l'ancien n'est jamais modifié). Après une erreur, toute touche repart de zéro. */
export function calcPress(prev: CalcState, key: CalcKey): CalcState {
  const st: CalcState = prev.error ? calcInitial() : prev;
  if (key === 'C') return calcInitial();
  if (/^[0-9]$/.test(key)) {
    if (st.fresh) return { ...st, display: key, fresh: false, error: false };
    if (st.display.replace(/[-,]/g, '').length >= CALC_MAX_DIGITS) return st;
    return { ...st, display: st.display === '0' ? key : st.display === '-0' ? `-${key}` : st.display + key };
  }
  if (key === ',') {
    if (st.fresh) return { ...st, display: '0,', fresh: false };
    return st.display.includes(',') || st.display.replace(/-/g, '').length >= CALC_MAX_DIGITS ? st : { ...st, display: st.display + ',' };
  }
  if (key === '⌫') {
    if (st.fresh) return st; // on n'efface pas un résultat : « C » le fait
    const d = st.display.slice(0, -1);
    return { ...st, display: d === '' || d === '-' ? '0' : d, fresh: d === '' || d === '-' ? true : false };
  }
  const cur = calcParse(st.display);
  if (key === '%') {
    const v = st.op && st.acc !== null && (st.op === '+' || st.op === '-') ? st.acc * cur / 100 : cur / 100; // 200 + 10 % = 220 ; 50 % = 0,5
    const f = calcFormat(v);
    return f === null ? calcFail() : { ...st, display: f, fresh: false };
  }
  if (key === '=') {
    if (!st.op || st.acc === null) return st;
    const r = calcApply(st.acc, st.op, cur);
    const f = r === null ? null : calcFormat(r);
    return f === null ? calcFail() : { display: f, acc: null, op: null, fresh: true, error: false };
  }
  // + − × ÷
  const op = key as CalcOp;
  if (st.op && st.acc !== null && st.fresh) return { ...st, op }; // on change d'avis : « 5 + × 3 » = 5 × 3
  if (st.op && st.acc !== null) {
    const r = calcApply(st.acc, st.op, cur);
    const f = r === null ? null : calcFormat(r);
    return f === null ? calcFail() : { display: f, acc: calcParse(f), op, fresh: true, error: false };
  }
  return { ...st, acc: cur, op, fresh: true };
}

/** Le résultat affiché comme montant en Ar entier (pour « Reçu »). null = erreur ou nombre négatif. */
export function calcToAmount(st: CalcState): string | null {
  if (st.error) return null;
  const v = calcParse(st.display);
  return Number.isFinite(v) && v >= 0 ? String(Math.round(v)) : null;
}
