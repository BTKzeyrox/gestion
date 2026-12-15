// Magasin de données : Stock : produits, mouvements, stockages, catégories (admin).
// Ces méthodes sont ajoutées à la classe AppStore (db/store.ts) ; `this` est le magasin.
// Utilisé par : db/store.ts. Pour modifier : changer ici ; une nouvelle méthode s'ajoute dans ce fichier, rien d'autre à toucher.
import { cleanShopPhoto } from '../../utils/shopPhoto';
import type { AppStore } from '../store';
import { defineMethods } from './define';
import { categoryKey, categoryOptions, checkMoveDraft, checkProductDraft, codeTaken, cleanCategoryList, cleanCategoryName, cleanSpaceList, DEFAULT_STOCK_CATEGORIES, DEFAULT_STOCK_SPACES, newSpaceId, productStorage, purchaseAmount, quantities, STOCK_SPACE_MAX, weightedBuyPrice, type MoveDraft, type ProductDraft, type StockSpace } from '../../utils/stock';
import { isMoneyRole } from '../../utils/roles';
import { workStockMove, findWorkTypeById } from '../../utils/workStock';
import { allowsDecimal, buildReturn, buildSale, cartTotal, listSales, nextSaleNumber, type Cart, type CartLine } from '../../utils/pos';
import { computeDiscount, DEFAULT_MAX_PCT, DEFAULT_UP_PCT, totalCap, type DiscountInput } from '../../utils/posDiscount';
import { cleanSellerProducts, cleanSpaceNames, cleanSellerSales, sellerSaleBody, type SellerProduct, type SellerSale, cleanSpacePhotos } from '../../utils/posSeller';
import { cleanReturnRule, exchangeBody, returnBody, type ReturnRule } from '../../utils/posSellerReturn';
import { refundMethodFor } from '../../utils/posClosing';
import { cleanGrid, cleanOrder, cleanVersion, cleanZoneId, defaultGrid, type ZoneGrid } from '../../utils/zonePlan';
import type { PayMethod, PayParts, SalePay } from '../../utils/posPay';
import { buildClientPayment, buildPayment, clientDebts, creditSales, paymentsOf, refundsOf, type ClientDebt, type CreditSale } from '../../utils/posCredit';
import { todayMada } from '../../utils/stats';
import { Product, StockMove } from '../../types';
import { canUsePosData } from '../../utils/gestionMode';
import { newTransferId, sameNameKey, transferNote } from '../../utils/stockTransfer';

export const stockMethods = defineMethods({
  getProducts(): Product[] { return [...this.products]; },
  getStockSpaces(): StockSpace[] { return cleanSpaceList(this.getSettings().stock_spaces) ?? DEFAULT_STOCK_SPACES.map(s => ({ ...s })); },
  addStockSpace(name: string): { success: boolean; error?: string; id?: string } {
    if (!this.currentUser || !isMoneyRole(this.currentUser.role)) return { success: false, error: 'admin' };
    const list = this.getStockSpaces();
    const clean = cleanCategoryName(name);
    if (!clean) return { success: false, error: 'space_name' };
    if (list.some(s => categoryKey(s.name) === categoryKey(clean))) return { success: false, error: 'space_exists' };
    if (list.length >= STOCK_SPACE_MAX) return { success: false, error: 'space_max' };
    const id = newSpaceId(list);
    this.updateSettings({ stock_spaces: [...list, { id, name: clean }] });
    return { success: true, id };
  },
  renameStockSpace(id: string, name: string): { success: boolean; error?: string } {
    if (!this.currentUser || !isMoneyRole(this.currentUser.role)) return { success: false, error: 'admin' };
    const list = this.getStockSpaces();
    if (!list.some(s => s.id === id)) return { success: false, error: 'missing' };
    const clean = cleanCategoryName(name);
    if (!clean) return { success: false, error: 'space_name' };
    if (list.some(s => s.id !== id && categoryKey(s.name) === categoryKey(clean))) return { success: false, error: 'space_exists' };
    this.updateSettings({ stock_spaces: list.map(s => (s.id === id ? { ...s, name: clean } : s)) });
    return { success: true };
  },
  /** Photo de la boutique (un stockage) : « » l'enlève. Le serveur la revérifie ; le vendeur la reçoit avec ses produits. */
  setStockSpacePhoto(id: string, photo: string): { success: boolean; error?: string } {
    if (!this.currentUser || !isMoneyRole(this.currentUser.role)) return { success: false, error: 'admin' };
    const list = this.getStockSpaces();
    if (!list.some(s => s.id === id)) return { success: false, error: 'missing' };
    const clean = photo === '' ? '' : cleanShopPhoto(photo);
    if (photo !== '' && !clean) return { success: false, error: 'space_photo' };
    // Enlevée = « photo_url: '' » ENVOYÉ (le serveur garde la photo enregistrée quand l'envoi n'en parle pas : un ancien écran ne l'efface jamais par oubli).
    this.updateSettings({ stock_spaces: list.map(s => (s.id !== id ? s : clean ? { ...s, photo_url: clean } : { id: s.id, name: s.name, photo_url: '' })) });
    return { success: true };
  },
  /** Supprime un stockage VIDE seulement (il en reste toujours au moins un) : jamais de produit perdu ni déplacé en cachette. */
  deleteStockSpace(id: string): { success: boolean; error?: string } {
    if (!this.currentUser || !isMoneyRole(this.currentUser.role)) return { success: false, error: 'admin' };
    const list = this.getStockSpaces();
    if (!list.some(s => s.id === id)) return { success: false, error: 'missing' };
    if (list.length <= 1) return { success: false, error: 'space_last' };
    if (this.products.some(p => productStorage(p) === id)) return { success: false, error: 'space_not_empty' };
    this.updateSettings({ stock_spaces: list.filter(s => s.id !== id) });
    return { success: true };
  },
  /** Supprime un stockage MÊME avec des produits (admin seulement). Le SERVEUR vérifie le nom écrit ET le mot de passe de l'admin, fait une sauvegarde avant, supprime les produits jamais vendus et archive les autres. Ensuite on relit tout. */
  async deleteStockSpaceForced(id: string, name: string, password: string): Promise<{ ok: boolean; status: number; code?: string; error?: string; retryAfter?: number; deleted: number; archived: number; backupId?: number }> {
    if (!this.currentUser || this.currentUser.role !== 'admin') return { ok: false, status: 403, code: 'admin', deleted: 0, archived: 0 };
    const r = await this.api('stock-space-delete', { method: 'POST', body: JSON.stringify({ space_id: id, name, password }) });
    const d = r.data || {};
    if (!r.ok) return { ok: false, status: r.status, code: typeof d.code === 'string' ? d.code : undefined, error: typeof d.error === 'string' ? d.error : undefined, retryAfter: Number.isFinite(d.retry_after) ? d.retry_after : undefined, deleted: Number(d.deleted) || 0, archived: Number(d.archived) || 0, backupId: Number.isInteger(d.backup_id) ? d.backup_id : undefined };
    try { await this.refreshNow(); } catch { /* l'écran se remettra à jour à la prochaine synchro */ }
    return { ok: true, status: r.status, deleted: Number(d.deleted) || 0, archived: Number(d.archived) || 0, backupId: Number.isInteger(d.backup_id) ? d.backup_id : undefined };
  },
  getStockCategories(): string[] { return cleanCategoryList(this.getSettings().stock_categories) ?? [...DEFAULT_STOCK_CATEGORIES]; },
  setStockCategories(list: string[]): { success: boolean; error?: string } {
    if (!this.currentUser || !isMoneyRole(this.currentUser.role)) return { success: false, error: 'admin' };
    const c = cleanCategoryList(list);
    if (!c) return { success: false, error: 'category' };
    this.updateSettings({ stock_categories: c });
    return { success: true };
  },
  /** Renomme une catégorie : la liste ET tous les produits qui la portent. Refuse un nom déjà pris. */
  renameStockCategory(from: string, to: string): { success: boolean; error?: string } {
    if (!this.currentUser || !isMoneyRole(this.currentUser.role)) return { success: false, error: 'admin' };
    const name = cleanCategoryName(to);
    if (!name) return { success: false, error: 'category' };
    const options = categoryOptions(this.getStockCategories(), this.products);
    if (categoryKey(name) !== categoryKey(from) && options.some(c => categoryKey(c) === categoryKey(name))) return { success: false, error: 'category_exists' };
    const list = this.getStockCategories();
    const next = list.some(c => categoryKey(c) === categoryKey(from)) ? list.map(c => (categoryKey(c) === categoryKey(from) ? name : c)) : [...list, name];
    const now = new Date().toISOString();
    this.products = this.products.map(p => (categoryKey(p.category) === categoryKey(from) ? { ...p, category: name, updated_at: now } : p));
    this.updateSettings({ stock_categories: cleanCategoryList(next) ?? [] });
    return { success: true };
  },
  /** Supprime une catégorie de la liste ; les produits qui la portaient restent, sans catégorie. */
  deleteStockCategory(name: string): { success: boolean; error?: string } {
    if (!this.currentUser || !isMoneyRole(this.currentUser.role)) return { success: false, error: 'admin' };
    const now = new Date().toISOString();
    this.products = this.products.map(p => (categoryKey(p.category) === categoryKey(name) ? { ...p, category: '', updated_at: now } : p));
    this.updateSettings({ stock_categories: this.getStockCategories().filter(c => categoryKey(c) !== categoryKey(name)) });
    return { success: true };
  },
  getStockMoves(): StockMove[] { return [...this.stockMoves]; },

  addProduct(d: ProductDraft): { success: boolean; error?: string; id?: string } {
    if (!canUsePosData(this.currentUser)) return { success: false, error: 'admin' };
    const v = checkProductDraft(d);
    if (!v.ok) return { success: false, error: v.error };
    if (codeTaken(this.products, v.clean.code)) return { success: false, error: 'code_exists' };
    const now = new Date().toISOString();
    const id = `prod-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const spaces = this.getStockSpaces();
    const storage_id = spaces.some(s => s.id === d.storage_id) ? (d.storage_id as string) : spaces[0].id; // un stockage inconnu = le premier
    const zone = cleanZoneId(d.zone_id); // zone du plan de zones (vide = « Accueil »)
    const zoneOrder = cleanOrder(d.zone_order); // numéro dans la zone (0 = aucun)
    this.products = [{ id, ...v.clean, storage_id, ...(zone ? { zone_id: zone } : {}), ...(zoneOrder ? { zone_order: zoneOrder } : {}), created_by: this.currentUser.id, created_at: now, updated_at: now }, ...this.products];
    this.notify();
    return { success: true, id };
  },

  /**
   * Transfert (dépôt → stockage qui vend, ou l'inverse) : pour chaque produit, une SORTIE dans son stockage et une ENTRÉE dans la destination (note « Transfert T… »).
   * Le même produit (même nom) est cherché dans la destination ; sinon il y est créé (mêmes nom, catégorie, unité, prix, photo ; sans code, un code est unique). Le prix d'achat de la destination devient la moyenne pondérée.
   * Tout ou rien : si une ligne est refusée, tout est annulé. Refus : 'admin' | 'space' | 'empty' | 'product' | 'same' | 'qty' | 'stock' | autre erreur du produit.
   */
  transferStock(items: { product_id: string; qty: number }[], toSpace: string, opts: { zone_id?: string } = {}): { success: boolean; error?: string; moved?: number; created?: number; id?: string; name?: string } {
    if (!canUsePosData(this.currentUser)) return { success: false, error: 'admin' };
    const spaces = this.getStockSpaces();
    const dest = spaces.find(s => s.id === toSpace);
    if (!dest) return { success: false, error: 'space' };
    if (!Array.isArray(items) || items.length === 0 || items.length > 100) return { success: false, error: 'empty' };
    const savedP = this.products, savedM = this.stockMoves;
    const undo = (error: string, name?: string) => { this.products = savedP; this.stockMoves = savedM; this.notify(); return { success: false, error, ...(name ? { name } : {}) }; };
    const tid = newTransferId(), date = todayMada();
    let created = 0;
    const seen = new Set<string>();
    for (const it of items) {
      const p = this.products.find(x => x.id === it.product_id);
      if (!p || seen.has(p.id)) return undo('product');
      seen.add(p.id);
      if (productStorage(p) === toSpace) return undo('same', p.name);
      const qty = Math.round(Number(it.qty) * 100) / 100;
      if (!Number.isFinite(qty) || qty <= 0 || (!allowsDecimal(p.unit) && !Number.isInteger(qty))) return undo('qty', p.name);
      const have = quantities([p], this.stockMoves).get(p.id) || 0;
      if (qty > have) return undo('stock', p.name);
      let target = this.products.find(x => productStorage(x) === toSpace && sameNameKey(x.name) === sameNameKey(p.name));
      if (!target) {
        const r = this.addProduct({ name: p.name, category: p.category, unit: p.unit, buy_price: p.buy_price_ar, sell_price: p.sell_price_ar, alert_threshold: p.alert_threshold, photo_url: p.photo_url, storage_id: toSpace, ...(opts.zone_id ? { zone_id: opts.zone_id } : {}) });
        if (!r.success || !r.id) return undo(r.error || 'error', p.name);
        created++;
        target = this.products.find(x => x.id === r.id);
        if (!target) return undo('error', p.name);
      }
      const srcName = spaces.find(s => s.id === productStorage(p))?.name || '';
      const out = this.addStockMove({ product_id: p.id, type: 'out', qty, date, note: transferNote(tid, 'out', dest.name) });
      if (!out.success) return undo(out.error || 'error', p.name);
      const inn = this.addStockMove({ product_id: target.id, type: 'in', qty, date, note: transferNote(tid, 'in', srcName), unit_cost: p.buy_price_ar }, { avgPrice: true });
      if (!inn.success) return undo(inn.error || 'error', p.name);
    }
    return { success: true, moved: items.length, created, id: tid };
  },

  updateProduct(id: string, d: ProductDraft): { success: boolean; error?: string } {
    if (!canUsePosData(this.currentUser)) return { success: false, error: 'admin' };
    if (!this.products.some(x => x.id === id)) return { success: false, error: 'missing' };
    const v = checkProductDraft(d);
    if (!v.ok) return { success: false, error: v.error };
    if (codeTaken(this.products, v.clean.code, id)) return { success: false, error: 'code_exists' };
    // Favori (C13 / P4) : un brouillon qui n'en parle pas (ancien écran, import…) ne le remet jamais à zéro.
    // Zone : un brouillon qui n'en parle pas garde celle du produit ; vide = retour dans « Accueil » (la clé est enlevée).
    // Zone / numéro EFFACÉS (retour dans « Accueil », numéro vidé) : on garde un marqueur vide (zone_id: '' / zone_order: 0) jusqu'à la prochaine synchro. Le site envoie le produit ENTIER et le serveur GARDE la zone et le numéro enregistrés quand l'envoi n'en parle pas (cleanProduct) : sans ce marqueur, l'effacement ne partirait jamais et l'ancienne zone ou l'ancien numéro reviendrait.
    const cleared = (old: unknown): boolean => old !== undefined && old !== '' && old !== 0;
    this.products = this.products.map(x => { if (x.id !== id) return x; const { zone_id: oldZone, zone_order: oldOrder, ...rest } = x; const zone = d.zone_id === undefined ? (oldZone ?? '') : cleanZoneId(d.zone_id); const zoneOrder = d.zone_order === undefined ? cleanOrder(oldOrder) : cleanOrder(d.zone_order); return { ...rest, ...v.clean, ...(zone ? { zone_id: zone } : cleared(oldZone) ? { zone_id: '' } : {}), ...(zoneOrder ? { zone_order: zoneOrder } : cleared(oldOrder) ? { zone_order: 0 } : {}), favorite: d.favorite === undefined ? x.favorite === true : v.clean.favorite, updated_at: new Date().toISOString() }; });
    this.notify();
    return { success: true };
  },

  /** Renomme un produit (fenêtre d'appui long de la Caisse). Le nouveau nom est valable pour tout le monde. Responsable ou chef-gestionnaire seulement. */
  renameProduct(id: string, name: string): { success: boolean; error?: string } {
    if (!canUsePosData(this.currentUser)) return { success: false, error: 'admin' };
    const clean = String(name || '').trim().slice(0, 80);
    if (!clean) return { success: false, error: 'name' };
    if (!this.products.some(x => x.id === id)) return { success: false, error: 'missing' };
    this.products = this.products.map(x => x.id === id ? { ...x, name: clean, updated_at: new Date().toISOString() } : x);
    this.notify();
    return { success: true };
  },

  /** Marque ou démarque un produit favori de la Caisse (C13 / P4). Partagé : tout le monde voit le même favori. Responsable seulement. */
  setProductFavorite(id: string, favorite: boolean): { success: boolean; error?: string } {
    if (!canUsePosData(this.currentUser)) return { success: false, error: 'admin' };
    if (!this.products.some(x => x.id === id)) return { success: false, error: 'missing' };
    this.products = this.products.map(x => x.id === id ? { ...x, favorite: favorite === true, updated_at: new Date().toISOString() } : x);
    this.notify();
    return { success: true };
  },

  /** Marque un favori puis force son envoi immédiat ; hors ligne, la file durable prend le relais. */
  async saveProductFavorite(id: string, favorite: boolean): Promise<{ success: boolean; error?: string }> {
    const local = this.setProductFavorite(id, favorite);
    if (!local.success) return local;
    if (this.demo || !this.token) return local;
    if (this.syncTimer) { clearTimeout(this.syncTimer); this.syncTimer = null; }
    const sent = await this.flush();
    return sent ? local : { success: false, error: 'sync' };
  },

  /** Supprime le produit ET tous ses mouvements (le serveur fait pareil). */
  deleteProduct(id: string): { success: boolean; error?: string } {
    if (!canUsePosData(this.currentUser)) return { success: false, error: 'admin' };
    if (!this.products.some(x => x.id === id)) return { success: false, error: 'missing' };
    if (this.purchases.some(o => (o.status === 'draft' || o.status === 'ordered') && o.lines.some(l => l.product_id === id))) return { success: false, error: 'in_use' };
    this.products = this.products.filter(x => x.id !== id);
    this.stockMoves = this.stockMoves.filter(m => m.product_id !== id);
    this.notify();
    return { success: true };
  },

  /**
   * Entrée, sortie ou ajustement. Une sortie qui dépasse le stock est refusée ('stock') ; un ajustement ne peut pas rendre le stock négatif.
   * `withExpense` (entrée avec un prix payé) : crée aussi une dépense « Achats » du même montant, liée à l'entrée (S3.3).
   */
  addStockMove(d: MoveDraft, opts: { withExpense?: boolean; expenseAmount?: number; avgPrice?: boolean } = {}): { success: boolean; error?: string; id?: string; cashId?: string } {
    if (!canUsePosData(this.currentUser)) return { success: false, error: 'admin' };
    const v = checkMoveDraft(d);
    if (!v.ok) return { success: false, error: v.error };
    const p = this.products.find(x => x.id === v.clean.product_id);
    if (!p) return { success: false, error: 'product' };
    if (v.clean.supplier_id && !this.suppliers.some(s => s.id === v.clean.supplier_id)) return { success: false, error: 'supplier' };
    const have = quantities([p], this.stockMoves).get(p.id) || 0;
    if (v.clean.type !== 'in' && have + (v.clean.type === 'out' ? -v.clean.qty : v.clean.qty) < 0) return { success: false, error: 'stock' };
    const now = new Date().toISOString();
    const id = `mv-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    let cashId: string | undefined;
    if (opts.withExpense && v.clean.type === 'in') {
      const amount = opts.expenseAmount && opts.expenseAmount >= 1 ? Math.round(opts.expenseAmount) : purchaseAmount(v.clean.qty, v.clean.unit_cost_ar);
      if (amount < 1) return { success: false, error: 'cost' }; // pas de prix : pas de dépense à créer
      const c = this.addCash({ kind: 'out', category: 'Achats', amount, date: v.clean.date, note: `Stock : ${p.name} (${v.clean.qty} ${p.unit})`, ...(v.clean.supplier_id ? { supplier_id: v.clean.supplier_id } : {}) });
      if (!c.success) return { success: false, error: c.error };
      cashId = c.id;
    }
    this.stockMoves = [{ id, ...v.clean, ...(cashId ? { cash_id: cashId } : {}), created_by: this.currentUser.id, created_at: now, updated_at: now }, ...this.stockMoves];
    // Réapprovisionnement : le prix d'achat du produit devient la moyenne pondérée (ancien stock × ancien prix + arrivage × nouveau prix)
    if (opts.avgPrice && v.clean.type === 'in' && (v.clean.unit_cost_ar || 0) > 0) {
      const np = weightedBuyPrice(have, p.buy_price_ar, v.clean.qty, v.clean.unit_cost_ar as number);
      if (np !== p.buy_price_ar) this.products = this.products.map(x => x.id === p.id ? { ...x, buy_price_ar: np, updated_at: now } : x);
    }
    this.notify();
    return { success: true, id, cashId };
  },

  /**
   * Caisse (C2) : vend le panier en espèces. Les règles sont dans utils/pos.ts (`buildSale`) ; ici on les applique d'un seul geste :
   * un mouvement « sortie » par ligne + UNE entrée d'argent « Ventes ». Tout est écrit dans la même synchronisation, ou RIEN (retour en arrière si une écriture est refusée).
   * Refus : code d'erreur de `buildSale` ('empty' | 'price' | 'product' | 'stock' | 'received' | 'short' | 'date' | 'total'), `ids` = produits en cause ; 'admin' si ce n'est pas le responsable.
   */
  sellCart(cart: Cart, received: string | number, pay?: SalePay, discount?: DiscountInput, credit?: { client_id: string }): { success: boolean; error?: string; ids?: string[]; sale?: { no: string; total: number; gross: number; discount: number; received: number; change: number; count: number; pay: PayParts; credit?: string } } {
    if (!canUsePosData(this.currentUser)) return { success: false, error: 'admin' };
    const date = todayMada();
    const ps = this.getPosSettings(); // C9 : remises (plafond réglable, 20 % si non réglé) et arrondi à 50 Ar, éteints au départ
    const maxPct = ps.discount_free === true ? 100 : (ps.discount_max_pct ?? DEFAULT_MAX_PCT), gross = cartTotal(cart, this.products);
    const dr = computeDiscount(gross, discount, { enabled: ps.discounts === true, maxPct, round50: ps.round_50 === true });
    if (!dr.ok) return { success: false, error: 'discount' };
    // C9-crédit : vente à crédit (réglage « Vente à crédit (client lié) ») : un client actif de la liste, sinon refus ; rien n'est encaissé maintenant
    if (credit && (ps.client_link !== true || !this.getClients().some(c => c.id === credit.client_id && c.active !== false))) return { success: false, error: 'client' };
    const built = buildSale({ cart, products: this.products, qty: quantities(this.products, this.stockMoves), date, no: nextSaleNumber(date, this.stockMoves, this.cash), received, allowBelowZero: this.getPosSettings().below_zero === true, ...(pay && ps.payments === true ? { pay } : {}), ...(discount?.paid ? { paid: discount.paid, discountCap: totalCap(gross, maxPct, false), ...(ps.price_up === true ? { maxUpPct: ps.price_up_max_pct ?? DEFAULT_UP_PCT } : {}) } : dr.discount > 0 ? { discount: dr.discount, discountCap: totalCap(gross, maxPct, ps.round_50 === true) } : {}), ...(credit ? { credit: { client_id: credit.client_id } } : {}) }); // C6 : réglage « Vendre sous zéro », éteint au départ
    if (!built.ok) return { success: false, error: built.error, ...(built.ids ? { ids: built.ids } : {}) };
    const savedMoves = this.stockMoves, savedCash = this.cash;
    const undo = (error: string) => { this.stockMoves = savedMoves; this.cash = savedCash; this.notify(); return { success: false, error }; };
    for (const m of built.moves) {
      const r = this.addStockMove(m);
      if (!r.success) return undo(r.error || 'error');
    }
    if (!built.credit) { // une vente à crédit n'écrit AUCUNE ligne d'argent (rien n'est encaissé) : seuls les mouvements de stock disent qui doit combien
      const c = this.addCash(built.cash);
      if (!c.success) return undo(c.error || 'error');
    }
    return { success: true, sale: { no: built.no, total: built.total, gross: built.gross, discount: built.discount, received: built.received, change: built.change, count: built.count, pay: built.pay, ...(built.credit ? { credit: built.credit } : {}) } };
  },

  /**
   * Caisse (C4) : retour de lignes choisies (`kind: 'return'`, `picks` = produit + quantité rendue) ou annulation de TOUT ce qui reste d'une vente (`kind: 'cancel'`).
   * Règles dans utils/pos.ts (`buildReturn`) : jamais plus que le « reste retournable » d'une ligne, jamais deux fois. Écritures : un mouvement « entrée » par ligne (le stock remonte) + UNE sortie d'argent « Retour client » du montant rendu ; rien n'est supprimé.
   * Tout est écrit dans la même synchronisation, ou RIEN (retour en arrière si une écriture est refusée). Refus : 'admin' | 'sale' (vente inconnue) | 'empty' | 'qty' | 'date' | 'already' | 'error'.
   */
  returnSale(no: string, picks: CartLine[], kind: 'return' | 'cancel', opts: { reason?: string; restock?: boolean } = {}): { success: boolean; error?: string; amount?: number; value?: number; no?: string } {
    if (!canUsePosData(this.currentUser)) return { success: false, error: 'admin' };
    const sale = listSales(this.stockMoves).find(x => x.no === no);
    if (!sale) return { success: false, error: 'sale' };
    for (const p of picks) { // une unité entière (boîte, pièce) ne se rend jamais en morceaux
      const pr = this.products.find(x => x.id === p.product_id);
      if (pr && !allowsDecimal(pr.unit) && !Number.isInteger(Number(p.qty))) return { success: false, error: 'qty' };
    }
    const refundMethod = this.getPosSettings().payments === true ? refundMethodFor(no, this.cash) : undefined; // C9 : un retour d'une vente payée par mobile money ou carte est rendu de la même façon (ne sort pas du tiroir)
    const credit = sale.credit ? { paid: paymentsOf(no, this.cash), refunded: refundsOf(no, this.cash) } : undefined; // C9-crédit : vente à crédit : la dette baisse d'abord, on ne rend de l'argent que s'il a déjà été payé en trop
    const built = buildReturn({ sale, picks, date: todayMada(), kind, ...(refundMethod ? { method: refundMethod } : {}), ...(credit ? { credit } : {}), ...(opts.reason ? { reason: opts.reason } : {}), ...(opts.restock === false ? { restock: false } : {}) });
    if (!built.ok) return { success: false, error: built.error };
    const savedMoves = this.stockMoves, savedCash = this.cash;
    const undo = (error: string) => { this.stockMoves = savedMoves; this.cash = savedCash; this.notify(); return { success: false, error }; };
    for (const m of built.moves) {
      const r = this.addStockMove(m);
      if (!r.success) return undo(r.error || 'error');
    }
    if (built.amount >= 1) { // une vente à crédit peut ne rien rendre en argent (la dette baisse seulement)
      const c = this.addCash(built.cash);
      if (!c.success) return undo(c.error || 'error');
    }
    return { success: true, amount: built.amount, value: built.value, no: built.no };
  },

  /**
   * Échange (responsable) : le retour de lignes choisies PUIS la nouvelle vente, tout ou rien. La valeur rendue est déduite du nouveau prix : `paid` = ce que le client ajoute.
   * La nouvelle vente est essayée à blanc d'abord (stock APRÈS le retour, montant reçu = payé + rendu) : rien n'est écrit si elle serait refusée. Vente à crédit : pas d'échange (retour d'abord). Refus : 'admin' | 'sale' | 'credit' | 'received' | + ceux de returnSale et sellCart.
   */
  exchangeSale(no: string, picks: CartLine[], cart: Cart, paid: string | number, opts: { reason?: string; restock?: boolean } = {}): { success: boolean; error?: string; ids?: string[]; refund?: number; sale?: { no: string; total: number } } {
    if (!canUsePosData(this.currentUser)) return { success: false, error: 'admin' };
    const sale = listSales(this.stockMoves).find(x => x.no === no);
    if (!sale) return { success: false, error: 'sale' };
    if (sale.credit) return { success: false, error: 'credit' };
    const date = todayMada();
    const built = buildReturn({ sale, picks, date, kind: 'return', ...(opts.reason ? { reason: opts.reason } : {}), ...(opts.restock === false ? { restock: false } : {}) });
    if (!built.ok) return { success: false, error: built.error };
    const paidN = Math.round(Number(String(paid).trim().replace(/\s/g, '').replace(',', '.')));
    if (!Number.isFinite(paidN) || paidN < 0) return { success: false, error: 'received' };
    const after = quantities(this.products, [...this.stockMoves, ...built.moves] as any);
    const dry = buildSale({ cart, products: this.products, qty: after, date, no: nextSaleNumber(date, this.stockMoves, this.cash), received: paidN + built.amount, allowBelowZero: this.getPosSettings().below_zero === true });
    if (!dry.ok) return { success: false, error: dry.error, ...(dry.ids ? { ids: dry.ids } : {}) };
    const savedMoves = this.stockMoves, savedCash = this.cash;
    const r = this.returnSale(no, picks, 'return', opts);
    if (!r.success) return { success: false, error: r.error };
    const s = this.sellCart(cart, paidN + (r.amount ?? 0));
    if (!s.success) { this.stockMoves = savedMoves; this.cash = savedCash; this.notify(); return { success: false, error: s.error, ...(s.ids ? { ids: s.ids } : {}) }; }
    return { success: true, refund: r.amount, ...(s.sale ? { sale: { no: s.sale.no, total: s.sale.total } } : {}) };
  },

  // ---------- Caisse C9-crédit : ventes à crédit (hors ligne : tout est lu et écrit dans les mouvements de stock et l'argent déjà synchronisés) ----------
  /** Les ventes à crédit avec ce qui reste à payer. */
  getCreditSales(): CreditSale[] { return creditSales(listSales(this.stockMoves), this.cash); },
  /** Ce que chaque client doit (seulement ceux qui doivent encore de l'argent). */
  getClientDebts(): ClientDebt[] { return clientDebts(this.getCreditSales(), this.getClients()); },

  /** Le client paie (en entier ou en partie) UNE vente à crédit. Jamais plus que ce qui reste à payer. Responsable seulement. */
  receiveCreditPayment(no: string, amount: string | number, method: PayMethod = 'cash', ref = ''): { success: boolean; error?: string; balanceAfter?: number } {
    if (!canUsePosData(this.currentUser)) return { success: false, error: 'admin' };
    const ps = this.getPosSettings();
    if (ps.client_link !== true) return { success: false, error: 'off' };
    const credit = this.getCreditSales().find(c => c.no === no);
    if (!credit) return { success: false, error: 'sale' };
    const r = buildPayment({ credit, amount, method: ps.payments === true ? method : 'cash', ref, date: todayMada(), clientName: this.getClients().find(c => c.id === credit.client_id)?.name || '' });
    if (!r.ok) return { success: false, error: r.error };
    const saved = this.cash;
    const c = this.addCash(r.cash);
    if (!c.success) { this.cash = saved; this.notify(); return { success: false, error: c.error || 'error' }; }
    return { success: true, balanceAfter: r.balanceAfter };
  },

  /** Un client verse un montant : réparti sur ses ventes ouvertes, les plus anciennes d'abord. Tout est écrit ou rien. Responsable seulement. */
  receiveClientPayment(clientId: string, amount: string | number, method: PayMethod = 'cash', ref = ''): { success: boolean; error?: string; balanceAfter?: number; count?: number } {
    if (!canUsePosData(this.currentUser)) return { success: false, error: 'admin' };
    const ps = this.getPosSettings();
    if (ps.client_link !== true) return { success: false, error: 'off' };
    const debt = this.getClientDebts().find(d => d.client_id === clientId);
    if (!debt) return { success: false, error: 'settled' };
    const r = buildClientPayment({ debt, amount, method: ps.payments === true ? method : 'cash', ref, date: todayMada() });
    if (!r.ok) return { success: false, error: r.error };
    const saved = this.cash;
    for (const p of r.payments) {
      const c = this.addCash(p.cash);
      if (!c.success) { this.cash = saved; this.notify(); return { success: false, error: c.error || 'error' }; }
    }
    return { success: true, balanceAfter: r.balanceAfter, count: r.payments.length };
  },

  // ---------- Caisse du vendeur (C8, côté site) : produits, vente et ventes du jour passent par le SERVEUR (routes pos-*), jamais par la copie locale ----------
  /** Produits vendables avec leur stock, sans prix d'achat (le vendeur ne reçoit jamais la collection « products »). */
  async posSellerProducts(): Promise<{ ok: boolean; status: number; products: SellerProduct[]; discount?: { on: boolean; max_pct: number; up_max_pct?: number }; spaces?: Record<string, string>; spacePhotos?: Record<string, string>; mySpace?: string | null; spaceRequest?: { to: string; at: string } | null; canAdd?: boolean; returns?: ReturnRule; error?: string }> {
    const r = await this.api('pos-products');
    const dc = r.data?.discount;
    return r.ok ? { ok: true, status: r.status, products: cleanSellerProducts(r.data?.products), spaces: cleanSpaceNames(r.data?.spaces), spacePhotos: cleanSpacePhotos(r.data?.spaces), mySpace: typeof r.data?.my_space === 'string' && r.data.my_space ? r.data.my_space : null, canAdd: r.data?.can_add === true, spaceRequest: r.data?.space_request && typeof r.data.space_request.to === 'string' ? { to: r.data.space_request.to, at: String(r.data.space_request.at || '') } : null, returns: cleanReturnRule(r.data?.returns), discount: { on: dc?.on === true, max_pct: typeof dc?.max_pct === 'number' && dc.max_pct >= 1 && dc.max_pct <= 100 ? dc.max_pct : 20, ...(typeof dc?.up_max_pct === 'number' && dc.up_max_pct >= 1 && dc.up_max_pct <= 500 ? { up_max_pct: dc.up_max_pct } : {}) } } : { ok: false, status: r.status, products: [], error: typeof r.data?.error === 'string' ? r.data.error : 'Erreur.' };
  },
  /** Le vendeur autorisé ajoute un produit (nom, prix de vente, quantité de départ, photo) ; le serveur le met dans SON stockage. */
  async posProductAdd(b: { product_id: string; name: string; sell_price_ar: number; qty: number; photo_url: string; zone_id?: string; zone_order?: number }): Promise<{ ok: boolean; status: number; error?: string; duplicate?: boolean }> {
    const r = await this.api('pos-product-add', { method: 'POST', body: JSON.stringify(b) });
    return r.ok ? { ok: true, status: r.status, duplicate: r.data?.duplicate === true } : { ok: false, status: r.status, error: typeof r.data?.error === 'string' ? r.data.error : undefined };
  },
  /** Photo d'un produit ajouté par le vendeur (image seulement). */
  async posUpload(dataUrl: string): Promise<{ ok: boolean; url?: string; error?: string }> {
    const r = await this.api('pos-upload', { method: 'POST', body: JSON.stringify({ dataUrl }) });
    return r.ok && typeof r.data?.url === 'string' ? { ok: true, url: r.data.url } : { ok: false, error: r.status === 0 ? 'Pas de réseau.' : (typeof r.data?.error === 'string' ? r.data.error : undefined) };
  },
  /** Le vendeur DEMANDE un autre stockage : rien ne change tant que le responsable n'a pas accepté. */
  async posSpaceRequest(to: string): Promise<{ ok: boolean; status: number; error?: string; request?: { to: string; at: string } }> {
    const r = await this.api('pos-space-request', { method: 'POST', body: JSON.stringify({ to }) });
    return r.ok ? { ok: true, status: r.status, request: { to: String(r.data?.request?.to || to), at: String(r.data?.request?.at || '') } } : { ok: false, status: r.status, error: typeof r.data?.error === 'string' ? r.data.error : 'Demande impossible.' };
  },
  /** Le responsable accepte ou refuse la demande de stockage d'un vendeur ; la fiche locale est rechargée ensuite. */
  async posSpaceDecision(userId: string, accept: boolean): Promise<{ success: boolean; error?: string }> {
    const r = await this.api('pos-space-decision', { method: 'POST', body: JSON.stringify({ user_id: userId, accept }) });
    if (r.ok) await this.pull(true);
    return r.ok ? { success: true } : { success: false, error: typeof r.data?.error === 'string' ? r.data.error : 'Action impossible.' };
  },
  /** Vend le ticket par le serveur. `saleId` identifie la vente : renvoyée après une coupure, elle ne s'écrit qu'une fois. Rien n'est écrit sur l'appareil ICI : une vente que le réseau n'a pas laissé passer est gardée par la page (utils/useSellerOffline.ts, C14), pas par cette méthode. */
  async posSellerSale(saleId: string, cart: Cart, products: Product[], received: string | number, discount = 0, paid?: Record<string, number>, upPct?: number): Promise<{ ok: boolean; status: number; code?: string; ids?: string[]; error?: string; duplicate?: boolean; sale?: SellerSale; change?: number }> {
    const b = sellerSaleBody(saleId, cart, products, received, undefined, discount, paid, upPct);
    if (!b.ok) return { ok: false, status: 400, code: b.error };
    return this.posSellerSendBody(b.body);
  },
  /** Envoie une vente DÉJÀ prête au serveur (`pos-sale`) : celle d'un ticket validé en ligne, ou une vente gardée sans réseau et renvoyée (avec `sold_at`, l'heure de l'appareil). Même identifiant = jamais écrite deux fois. */
  async posSellerSendBody(body: { sale_id: string; lines: { product_id: string; qty: number; paid?: number }[]; received: number; sold_at?: string; discount?: number }): Promise<{ ok: boolean; status: number; code?: string; ids?: string[]; error?: string; duplicate?: boolean; sale?: SellerSale; change?: number }> {
    const r = await this.api('pos-sale', { method: 'POST', body: JSON.stringify(body) });
    if (!r.ok) return { ok: false, status: r.status, code: typeof r.data?.code === 'string' ? r.data.code : undefined, ids: typeof r.data?.id === 'string' ? [r.data.id] : undefined, error: typeof r.data?.error === 'string' ? r.data.error : undefined };
    const sale = cleanSellerSales([r.data?.sale])[0];
    if (!sale) return { ok: false, status: 502, code: 'bad_answer' };
    return { ok: true, status: r.status, duplicate: r.data?.duplicate === true, sale, change: sale.change };
  },
  /** Grille de zones d'un stockage (plan de zones), lue par le SERVEUR (route pos-plan). Pas de grille enregistrée = la grille de départ (« Accueil » seule). Une réponse qui n'a pas la forme d'un plan est refusée. */
  async posSellerZones(storageId: string): Promise<{ ok: boolean; status: number; grid: ZoneGrid; version: number }> {
    const r = await this.api(`pos-plan?storage=${encodeURIComponent(storageId)}`);
    if (!r.ok) return { ok: false, status: r.status, grid: defaultGrid(), version: 0 };
    if (!r.data || !r.data.plan || typeof r.data.plan !== 'object') return { ok: false, status: 502, grid: defaultGrid(), version: 0 };
    return { ok: true, status: r.status, grid: cleanGrid(r.data.plan.grid), version: cleanVersion(r.data.version) };
  },
  /** Déplace des produits dans une zone et/ou leur donne un numéro dans la zone (1 à 50 produits à la fois). Le serveur ne change QUE la zone et le numéro, jamais un prix, un stock ou un nom. Tout ou rien : une erreur = rien n'est changé. */
  async posZoneAssign(storageId: string, items: { product_id: string; zone_id?: string | null; order?: number | null }[]): Promise<{ ok: boolean; status: number; count: number; code?: string; error?: string }> {
    const r = await this.api('pos-zone-assign', { method: 'POST', body: JSON.stringify({ storage_id: storageId, items }) });
    if (!r.ok) return { ok: false, status: r.status, count: 0, code: typeof r.data?.code === 'string' ? r.data.code : undefined, error: typeof r.data?.error === 'string' ? r.data.error : undefined };
    return { ok: true, status: r.status, count: Number.isInteger(r.data?.count) ? r.data.count : 0 };
  },
  /** Enregistre la grille de zones en disant de quelle version on part (la base exige encore la clé `floors` : toujours vide). `conflict: true` = quelqu'un avait enregistré entre-temps : RIEN n'a été écrit, `grid` et `version` sont ceux du serveur. */
  async posSellerZonesSave(storageId: string, grid: ZoneGrid, baseVersion: number): Promise<{ ok: boolean; status: number; conflict: boolean; grid: ZoneGrid; version: number; code?: string }> {
    const r = await this.api('pos-plan-save', { method: 'POST', body: JSON.stringify({ storage_id: storageId, plan: { floors: [], grid }, base_version: baseVersion }) });
    if (!r.ok) return { ok: false, status: r.status, conflict: false, grid, version: baseVersion, code: typeof r.data?.code === 'string' ? r.data.code : undefined };
    if (!r.data || !r.data.plan || typeof r.data.plan !== 'object') return { ok: false, status: 502, conflict: false, grid, version: baseVersion, code: 'bad_answer' };
    return { ok: true, status: r.status, conflict: r.data.conflict === true, grid: cleanGrid(r.data.plan.grid), version: cleanVersion(r.data.version) };
  },
  /** Retour de lignes choisies d'UNE vente du vendeur (route `pos-return`). `returnId` identifie le retour : renvoyé après une coupure, il ne s'écrit qu'une fois. Le serveur refuse hors limites (réglage, sa vente, raison, plafond, durée). */
  async posSellerReturn(returnId: string, saleId: string, picks: { product_id: string; qty: number }[], reason: string, restock: boolean): Promise<{ ok: boolean; status: number; code?: string; error?: string; duplicate?: boolean; amount?: number }> {
    const r = await this.api('pos-return', { method: 'POST', body: JSON.stringify(returnBody(returnId, saleId, picks, reason, restock)) });
    if (!r.ok) return { ok: false, status: r.status, code: typeof r.data?.code === 'string' ? r.data.code : undefined, error: typeof r.data?.error === 'string' ? r.data.error : undefined };
    return { ok: true, status: r.status, duplicate: r.data?.duplicate === true, amount: typeof r.data?.amount === 'number' ? r.data.amount : undefined };
  },
  /** Échange (route `pos-exchange`) : le retour de lignes choisies ET la nouvelle vente en UNE opération (tout ou rien). `paid` = ce que le client ajoute (la valeur rendue est ajoutée par la base). */
  async posSellerExchange(exchangeId: string, saleId: string, picks: { product_id: string; qty: number }[], newSaleId: string, lines: { product_id: string; qty: number }[], paid: number, reason: string, restock: boolean): Promise<{ ok: boolean; status: number; code?: string; error?: string; ids?: string[]; duplicate?: boolean; refund?: number; sale?: SellerSale }> {
    const r = await this.api('pos-exchange', { method: 'POST', body: JSON.stringify(exchangeBody(exchangeId, saleId, picks, newSaleId, lines, paid, reason, restock)) });
    if (!r.ok) return { ok: false, status: r.status, code: typeof r.data?.code === 'string' ? r.data.code : undefined, error: typeof r.data?.error === 'string' ? r.data.error : undefined, ids: typeof r.data?.id === 'string' ? [r.data.id] : undefined };
    return { ok: true, status: r.status, duplicate: r.data?.duplicate === true, refund: typeof r.data?.refund === 'number' ? r.data.refund : undefined, sale: cleanSellerSales([r.data?.sale])[0] };
  },
  /** Ventes d'aujourd'hui du vendeur (le serveur ne donne que les siennes et que ce jour-là). */
  async posSellerSales(): Promise<{ ok: boolean; status: number; sales: SellerSale[]; date?: string }> {
    const r = await this.api('pos-sales');
    return r.ok ? { ok: true, status: r.status, sales: cleanSellerSales(r.data?.sales), date: typeof r.data?.date === 'string' ? r.data.date : undefined } : { ok: false, status: r.status, sales: [] };
  },

  /**
   * E8 : à la validation d'une ligne de travail, applique le lien FACULTATIF de son type avec le stock (règles : utils/workStock.ts).
   * Réservé à l'admin (le stock lui appartient). JAMAIS bloquant : la ligne est déjà validée ; on dit seulement pourquoi rien n'a été fait.
   * JAMAIS en double : le mouvement garde l'identifiant de la ligne. Un avertissement (produit supprimé, stock insuffisant) s'affiche en notification.
   */
  applyWorkStock(postId: string): { done: boolean; skip?: string; error?: string } {
    try {
      if (!canUsePosData(this.currentUser)) return { done: false, skip: 'role' };
      const post = this.posts.find(p => p.id === postId);
      const r = workStockMove(post, findWorkTypeById(post?.work_type, this.getCustomWorkTypes()), new Set<string>(this.products.map(p => p.id)), this.stockMoves);
      if (!('move' in r)) {
        if (r.skip === 'product') this.workStockNotice(postId, 'product');
        return { done: false, skip: r.skip };
      }
      const a = this.addStockMove(r.move);
      if (!a.success) { this.workStockNotice(postId, a.error || 'error'); return { done: false, error: a.error }; }
      return { done: true };
    } catch { return { done: false, error: 'error' }; }
  },

  /** Après l'envoi d'une feuille par l'admin : applique le lien aux lignes NOUVELLES (absentes de la liste d'avant l'envoi) et déjà validées. */
  applyWorkStockToNew(knownIds: Set<string>): number {
    let n = 0;
    for (const p of this.posts) if (!knownIds.has(p.id) && p.work_type && p.status === 'completed' && this.applyWorkStock(p.id).done) n++;
    return n;
  },

  /** Une ligne de travail annulée retire son mouvement de stock (s'il y en a un). Refusé en silence si cela rendrait le stock négatif : l'admin corrige alors à la main. */
  undoWorkStock(postId: string): boolean {
    try {
      const m = this.stockMoves.find(x => x.work_post_id === postId);
      if (!m || !canUsePosData(this.currentUser)) return false;
      const r = this.deleteStockMove(m.id);
      if (!r.success) this.workStockNotice(postId, r.error || 'error');
      return r.success;
    } catch { return false; }
  },

  /** Avertissement non bloquant : la ligne reste validée, le stock n'a pas bougé. Affiché par ToastHost (événement `df:toast`). */
  workStockNotice(_postId: string, reason: string): void {
    const why = reason === 'product' ? 'le produit lié à ce type de travail n\'existe plus' : reason === 'stock' ? 'il n\'y en a pas assez en stock' : 'le mouvement n\'a pas pu être fait';
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') window.dispatchEvent(new CustomEvent('df:toast', { detail: { message: `Ligne validée, mais le stock n'a pas bougé : ${why}.`, type: 'error' } }));
  },

  /** Supprime un mouvement (la quantité se recalcule). Refusé si cela rendrait le stock négatif. La dépense liée, s'il y en a une, reste : elle se supprime dans Finances. */
  deleteStockMove(id: string): { success: boolean; error?: string } {
    if (!canUsePosData(this.currentUser)) return { success: false, error: 'admin' };
    const m = this.stockMoves.find(x => x.id === id);
    if (!m) return { success: false, error: 'missing' };
    const rest = this.stockMoves.filter(x => x.id !== id);
    const p = this.products.find(x => x.id === m.product_id);
    if (p && (quantities([p], rest).get(p.id) || 0) < 0 && (quantities([p], this.stockMoves).get(p.id) || 0) >= 0) return { success: false, error: 'stock' };
    this.stockMoves = rest;
    this.notify();
    return { success: true };
  },
});

export type StockMethods = typeof stockMethods;
