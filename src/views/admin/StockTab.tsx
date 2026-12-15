// Onglet Produits du Stockage : produits, quantités calculées, entrées, sorties, ajustements, photos, import et voyant sous le seuil.
// Utilisé par : StockDashboard.tsx et StoragePage.tsx. Contrôlé par : npm run check:import-page et npm run check:stock.
// Pour modifier : la quantité n'est JAMAIS saisie : on ajoute une entrée, une sortie ou un ajustement et le total se recalcule (src/utils/stock.ts). Un seul stockage à la fois (prop spaceId). Responsable seulement ; textes FR/EN avec t(fr, en).
import { FilterBar } from '../../components/FilterBar';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVisualViewportBox } from '../../utils/useVisualViewport';
import { createPortal } from 'react-dom';
import { AlertTriangle, ArrowLeftRight, FileSpreadsheet, History, Pencil, Plus, Search, Tag, Trash2, X } from 'lucide-react';
import { ImportDialog } from '../../components/ImportDialog';
import { db } from '../../db/store';
import { useLockBodyScroll } from '../../utils/useLockBodyScroll';
import { formatCurrencyAr } from '../../utils/formatUtils';
import { todayMada } from '../../utils/stats';
import { compressImageKeepRatio } from '../../utils/imageUtils';
import { ALL_SPACES, sellValueOf, stockSellValue, withoutBuyPrice, categoryKey, categoryOptions, checkMoveDraft, cleanCategoryName, DEFAULT_STORAGE_ID, inSpace, productStorage, purchaseAmount, lotCost, lossNote, LOSS_REASONS, LOSS_REASONS_EN, type LossReason, runOutSoon, stockRows, stockValue } from '../../utils/stock';
import { StockCategoriesDialog } from './StockCategoriesDialog';
import { productNavId, STORAGE_FLASH_MS } from '../../utils/storageNav';
import type { Product, StockMoveType } from '../../types';
import { SafeImage } from '../../components/SafeImage';
import { fb } from '../../utils/actionFeedback';
import { productRoutine, readMuted, type RoutineClass } from '../../utils/productRoutine';
import { useZoneGrid } from '../../utils/useZoneGrid';
import { ZoneOrderSelect, ZonePicker } from '../../components/ZonePicker';
import { cleanOrder, zonesInOrder } from '../../utils/zonePlan';
import { MoneyInput } from '../../components/MoneyInput';
import { StockTransferDialog } from '../../components/StockTransferDialog';

// Onglet « Stock » (responsable seulement) : produits, quantités calculées avec les mouvements, voyant rouge sous le seuil.
// La quantité n'est JAMAIS saisie : on ajoute une entrée, une sortie ou un ajustement, et le total se recalcule.
interface Props { lang: 'fr' | 'en'; initialFilter?: StockFilter; spaceId?: string }
interface ProductEditor { id?: string; name: string; category: string; unit: string; buy: string; sell: string; threshold: string; qty: string; photo: string; code: string; favorite: boolean; space: string; zone: string; order: string }
export type StockFilter = 'all' | 'low' | 'empty' | 'restock' | 'late' | 'star';
const NEW_CAT = '__new__';
const NONE_CAT = '__none__';
const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
interface MoveEditor { product: Product; type: StockMoveType; qty: string; date: string; cost: string; note: string; expense: boolean; supplier: string; lot: boolean; cartons: string; per: string; cartonPrice: string; transport: string; broken: string; reason: LossReason }

const field = 'w-full min-h-[44px] rounded-lg border border-slate-700 bg-slate-900/60 px-3 text-sm text-white';
const card = 'bg-[#0f1722] border rounded-xl border-slate-700 p-3 sm:p-4 space-y-3';
const fmtDate = (d: string) => d.split('-').reverse().join('/');
const num = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

export const StockTab: React.FC<Props> = ({ lang, initialFilter, spaceId = DEFAULT_STORAGE_ID }) => {
  const t = (fr: string, en: string) => (lang === 'en' ? en : fr);
  const [pEdit, setPEdit] = useState<ProductEditor | null>(null);
  const zoneGrid = useZoneGrid(pEdit ? pEdit.space : null); // les zones du stockage du produit (« Accueil » seule = pas de choix)
  const nameRef = useRef<HTMLInputElement>(null);
  const relayRef = useRef<HTMLInputElement | null>(null); // iPhone : le clavier ne s'ouvre que si le focus part DANS le toucher ; ce champ-relais le prend, puis « Nom » le reçoit
  const box = useVisualViewportBox(); // zone visible au-dessus du clavier : la fenêtre s'y place, en haut
  const creating = !!pEdit && !pEdit.id;
  useEffect(() => { if (creating) nameRef.current?.focus(); const r = relayRef.current; if (r) { relayRef.current = null; setTimeout(() => r.remove(), 300); } }, [creating]);
  const goNext = (sel: string) => (e: React.KeyboardEvent) => { if (e.key !== 'Enter') return; e.preventDefault(); (document.querySelector(sel) as HTMLElement | null)?.focus(); };
  const [importing, setImporting] = useState(false);
  const [transfer, setTransfer] = useState<{ productId?: string } | null>(null); // fenêtre « Transférer » (dépôt → stockage qui vend)
  const [mEdit, setMEdit] = useState<MoveEditor | null>(null);
  const [error, setError] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null); // produit à supprimer
  const [confirmMove, setConfirmMove] = useState<string | null>(null);
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StockFilter>(initialFilter ?? 'all');
  const [sortBy, setSortBy] = useState<'name' | 'qty'>('name');
  const [added, setAdded] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [catFilter, setCatFilter] = useState('');
  const [catOpen, setCatOpen] = useState(false);
  const [catMode, setCatMode] = useState<'list' | 'new'>('list');
  const [zoom, setZoom] = useState<{ url: string; name: string } | null>(null);
  useLockBodyScroll(!!pEdit || !!mEdit);

  const { products, moves } = inSpace(db.getProducts(), db.getStockMoves(), spaceId); // un seul stockage à la fois : jamais mélangés (sauf « Tous les stockages » : lecture et suivi)
  const all = spaceId === ALL_SPACES; // « Tous » : on ne crée ni n'importe de produit, et un produit modifié reste dans son stockage
  const spaceLabel = (p: Product): string => db.getStockSpaces().find(sp => sp.id === productStorage(p))?.name ?? '';
  const today = todayMada();
  const rows = useMemo(() => stockRows(products, moves), [products, moves]);
  const routine = useMemo(() => new Map(productRoutine(products, moves, today).map(x => [x.product.id, x])), [products, moves, today]); // rythme de vente de chaque produit (utils/productRoutine.ts)
  const muted = readMuted();
  const rcount = (k: 'restock' | 'late' | 'star') => rows.filter(r => { const x = routine.get(r.product.id); return !!x && !muted.has(r.product.id) && (k === 'restock' ? x.restock : k === 'late' ? x.cls === 'late' : x.cls === 'star'); }).length;
  const total = stockValue(rows);
  const sellTotal = stockSellValue(rows), noBuy = withoutBuyPrice(rows);
  const red = rows.filter(r => r.low).length;
  const emptyCount = rows.filter(r => r.empty).length;
  const lowCount = rows.filter(r => r.low && !r.empty).length;
  const spacesList = db.getStockSpaces();
  const catOptions = categoryOptions(db.getStockCategories(), products); // la liste de l'admin + les catégories déjà utilisées
  const catValue = pEdit ? (catOptions.find(c => categoryKey(c) === categoryKey(pEdit.category)) ?? '') : '';
  const shown = useMemo(() => {
    const k = norm(query);
    const list = rows.filter(r => (filter === 'all' || (filter === 'empty' ? r.empty : filter === 'low' ? r.low && !r.empty : filter === 'restock' ? !!routine.get(r.product.id)?.restock : filter === 'late' ? routine.get(r.product.id)?.cls === 'late' : routine.get(r.product.id)?.cls === 'star')) && (!catFilter || (catFilter === NONE_CAT ? !r.product.category.trim() : categoryKey(r.product.category) === categoryKey(catFilter))) && (!k || norm(r.product.name).includes(k) || norm(r.product.category).includes(k) || norm(r.product.code || '').includes(k)));
    return sortBy === 'qty' ? [...list].sort((a, b) => a.qty - b.qty || a.product.name.localeCompare(b.product.name)) : list;
  }, [rows, query, filter, sortBy, catFilter, routine]);
  const soon = useMemo(() => runOutSoon(rows, moves, today), [rows, moves, today]);
  const ar = (n: number) => formatCurrencyAr(n);

  const errors: Record<string, [string, string]> = {
    name: ['Écris le nom du produit.', 'Enter the product name.'], buy: ['Prix d\'achat invalide.', 'Invalid purchase price.'], sell: ['Prix de vente invalide.', 'Invalid selling price.'],
    category: ['Écris un nom de catégorie.', 'Enter a category name.'], category_exists: ['Cette catégorie existe déjà.', 'This category already exists.'],
    photo: ['Photo refusée : renvoie-la.', 'Photo rejected: send it again.'], code: ['Code invalide : 32 caractères au plus, sans espace.', 'Invalid code: 32 characters at most, no spaces.'], code_exists: ['Ce code est déjà utilisé par un autre produit.', 'This code is already used by another product.'], threshold: ['Seuil d\'alerte invalide.', 'Invalid alert threshold.'], type: ['Type inconnu.', 'Unknown type.'],
    qty: ['Entre une quantité (pas 0 ; une entrée et une sortie sont positives).', 'Enter a quantity (not 0; entries and exits are positive).'],
    date: ['Choisis une date valide.', 'Choose a valid date.'], cost: ['Prix payé invalide, ou à remplir pour créer la dépense.', 'Invalid price paid, or fill it in to create the expense.'],
    product: ['Ce produit n\'existe plus.', 'This product no longer exists.'], stock: ['Il n\'y a pas assez en stock pour cela.', 'There is not enough in stock for that.'],
    supplier: ['Ce fournisseur n\'existe plus.', 'This supplier no longer exists.'], in_use: ['Ce produit est dans un bon de commande en cours (brouillon ou commandé) : termine ou annule le bon avant.', 'This product is in an open purchase order (draft or ordered): finish or cancel the order first.'], admin: ['Réservé au responsable.', 'Admins only.'], missing: ['Cette ligne n\'existe plus.', 'This line no longer exists.'],
  };
  const say = (code?: string) => { const m = errors[code || ''] || ['Impossible d\'enregistrer.', 'Could not save.']; return t(m[0], m[1]); };

  const newProduct = () => { try { const r = document.createElement('input'); r.setAttribute('aria-hidden', 'true'); r.tabIndex = -1; r.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none'; document.body.appendChild(r); r.focus(); relayRef.current = r; } catch { /* sans relais : autoFocus seul */ } setError(''); setAdded(''); setCatMode('list'); setPEdit({ name: '', category: '', unit: '', buy: '', sell: '', threshold: '', qty: '', photo: '', code: '', favorite: false, space: all ? DEFAULT_STORAGE_ID : spaceId, zone: '', order: '' }); };
  const editProduct = (p: Product) => { setError(''); setCatMode('list'); setConfirmId(null); setPEdit({ id: p.id, name: p.name, category: p.category, unit: p.unit, buy: p.buy_price_ar ? String(p.buy_price_ar) : '', sell: p.sell_price_ar ? String(p.sell_price_ar) : '', threshold: p.alert_threshold ? String(p.alert_threshold) : '', qty: '', photo: p.photo_url || '', code: p.code || '', favorite: p.favorite === true, space: productStorage(p), zone: p.zone_id || '', order: p.zone_order ? String(p.zone_order) : '' }); };
  const rememberCategory = (raw: string) => { const name = cleanCategoryName(raw); const list = db.getStockCategories(); if (name && list.length < 30 && !list.some(c => categoryKey(c) === categoryKey(name))) db.setStockCategories([...list, name]); };
  const saveProduct = (another = false) => {
    if (!pEdit) return;
    const showZone = zonesInOrder(zoneGrid).length > 1; // le choix de zone et l'ordre ne sont envoyés que s'ils étaient visibles : sinon ceux du produit restent
    const ordTxt = pEdit.order.trim();
    if (showZone && ordTxt !== '' && !cleanOrder(Number(ordTxt))) { setError(t('Ordre : un nombre entier de 1 à 9999 (ou vide).', 'Order: a whole number from 1 to 9999 (or empty).')); return; }
    const draft = { name: pEdit.name, category: pEdit.category, unit: pEdit.unit, buy_price: pEdit.buy, sell_price: pEdit.sell, alert_threshold: pEdit.threshold, photo_url: pEdit.photo, code: pEdit.code, favorite: pEdit.favorite, storage_id: pEdit.id ? (all ? productStorage(products.find(x => x.id === pEdit.id) ?? {}) : spaceId) : pEdit.space, zone_id: showZone ? pEdit.zone : undefined, zone_order: showZone ? (ordTxt === '' ? 0 : Number(ordTxt)) : undefined };
    if (pEdit.id) {
      const r = db.updateProduct(pEdit.id, draft);
      if (!r.success) { setError(say(r.error)); return; }
      rememberCategory(pEdit.category);
      setPEdit(null);
      return;
    }
    // Nouveau produit : la quantité de départ est vérifiée AVANT de créer le produit, puis ajoutée comme une entrée « Stock de départ ».
    let startQty = 0;
    if (pEdit.qty.trim() !== '') {
      const mv = checkMoveDraft({ product_id: 'x', type: 'in', qty: pEdit.qty, date: today });
      if (!mv.ok) { setError(say(mv.error)); return; }
      startQty = mv.clean.qty;
    }
    const r = db.addProduct(draft);
    if (!r.success || !r.id) { setError(say(r.error)); return; }
    rememberCategory(pEdit.category);
    if (startQty > 0) {
      const m = db.addStockMove({ product_id: r.id, type: 'in', qty: startQty, date: today, note: t('Stock de départ', 'Starting stock') });
      if (!m.success) { setPEdit(null); setError(t('Produit créé, mais la quantité n\'a pas été ajoutée : utilise « Entrée ».', 'Product created, but the quantity was not added: use “Entry”.')); return; }
    }
    if (another) {
      const sp = db.getStockSpaces().find(x => x.id === pEdit.space);
      setAdded(pEdit.name.trim() + (pEdit.space !== spaceId && sp ? ` (${t('dans', 'in')} ${sp.name})` : '')); setError('');
      setPEdit({ name: '', category: pEdit.category, unit: pEdit.unit, buy: '', sell: '', threshold: '', qty: '', photo: '', code: '', favorite: false, space: pEdit.space, zone: pEdit.zone, order: '' }); // le stockage, la catégorie et la zone restent : on enchaîne (l'ordre est vidé : un numéro est propre à un produit)
      setTimeout(() => nameRef.current?.focus(), 0);
      return;
    }
    setPEdit(null);
  };
  const pickPhoto = async (file: File | undefined) => {
    if (!file || !pEdit) return;
    setError(''); setPhotoBusy(true);
    try {
      const small = await compressImageKeepRatio(file, 900);
      const url = await db.uploadFile(small);
      if (!url) { setError(t('Photo non envoyée. Vérifie la connexion et réessaie.', 'Photo not sent. Check the connection and try again.')); return; }
      setPEdit(cur => cur ? { ...cur, photo: url } : cur);
    } catch { setError(t('Image illisible.', 'Unreadable image.')); } finally { setPhotoBusy(false); }
  };
  const quickMove = (p: Product, type: 'in' | 'out') => { setError(''); const r = db.addStockMove({ product_id: p.id, type, qty: 1, date: today, note: '' }); if (!r.success) setError(say(r.error)); };
  const removeProduct = (id: string) => { const r = db.deleteProduct(id); setConfirmId(null); if (!r.success) setError(say(r.error)); };

  const newMove = (p: Product, type: StockMoveType) => { setError(''); setMEdit({ product: p, type, qty: '', date: today, cost: type === 'in' && p.buy_price_ar ? String(p.buy_price_ar) : '', note: '', expense: false, supplier: '', lot: false, cartons: '', per: '', cartonPrice: '', transport: '', broken: '', reason: 'Casse' }); };
  const costNum = mEdit ? Number(String(mEdit.cost).replace(/[\s\u00a0]/g, '').replace(',', '.')) : 0;
  const qtyNum = mEdit ? Number(String(mEdit.qty).replace(/[\s\u00a0]/g, '').replace(',', '.')) : 0;
  const lotRes = mEdit && mEdit.type === 'in' && mEdit.lot ? lotCost({ cartons: mEdit.cartons, perCarton: mEdit.per, cartonPrice: mEdit.cartonPrice, transport: mEdit.transport, broken: mEdit.broken }) : null;
  const lotOk = lotRes && lotRes.ok ? lotRes : null;
  const expenseAmount = lotOk ? lotOk.total : mEdit && mEdit.type === 'in' && Number.isFinite(costNum) && Number.isFinite(qtyNum) ? purchaseAmount(qtyNum, costNum) : 0;
  const saveMove = () => {
    if (!mEdit) return;
    if (mEdit.type === 'in' && mEdit.lot && !lotOk) { setError(t('Complète le lot : cartons, pièces par carton et prix du carton (casse inférieure au nombre de pièces).', 'Complete the lot: cartons, pieces per carton and carton price (breakage below the piece count).')); return; }
    const lotNote = lotOk ? `Lot : ${mEdit.cartons} × ${mEdit.per} = ${lotOk.pieces} pièces${Number(mEdit.broken) > 0 ? `, ${mEdit.broken} cassées à l'arrivée` : ''}, total payé ${lotOk.total} Ar${mEdit.note ? ` — ${mEdit.note}` : ''}`.slice(0, 300) : mEdit.note;
    const note = mEdit.type === 'out' ? lossNote(mEdit.reason, mEdit.note) : lotNote;
    const r = db.addStockMove({ product_id: mEdit.product.id, type: mEdit.type, qty: lotOk ? lotOk.sellable : mEdit.qty, date: mEdit.date, note, unit_cost: mEdit.type === 'in' ? (lotOk ? lotOk.unit : mEdit.cost) : undefined, supplier_id: mEdit.type === 'in' ? mEdit.supplier : undefined }, { withExpense: mEdit.type === 'in' && mEdit.expense, avgPrice: mEdit.type === 'in', ...(lotOk ? { expenseAmount: lotOk.total } : {}) });
    if (!r.success) { setError(say(r.error)); return; }
    setMEdit(null);
  };
  const removeMove = (id: string) => { const r = db.deleteStockMove(id); setConfirmMove(null); if (!r.success) setError(say(r.error)); };

  const tile = (label: string, value: string, tone: string) => (
    <div className="rounded-lg border border-slate-700 bg-slate-900/60 p-3 min-w-0">
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className={`text-base font-bold truncate ${tone}`}>{value}</div>
    </div>
  );
  const typeLabel = (x: StockMoveType) => (x === 'in' ? t('Entrée', 'Entry') : x === 'out' ? t('Sortie', 'Exit') : t('Ajustement', 'Adjustment'));

  return (
    <div className="space-y-3" {...(lang === 'en' ? { 'data-notranslate': '' } : {})}>
      <div className={card}>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {tile(t('Valeur du stock', 'Stock value'), ar(total), 'text-sky-300')}
          {tile(t('Valeur de vente', 'Sale value'), ar(sellTotal), 'text-emerald-300')}
          {tile(t('Produits', 'Products'), String(products.length), 'text-white')}
          {tile(t('Sous le seuil', 'Below threshold'), String(red), red > 0 ? 'text-rose-400' : 'text-emerald-400')}
          {tile(t('Épuisés', 'Out of stock'), String(emptyCount), emptyCount > 0 ? 'text-rose-400' : 'text-emerald-400')}
        </div>
        {noBuy > 0 && <p role="status" className="text-[11px] text-amber-300" data-no-buy-price>{t(`${noBuy} produit${noBuy > 1 ? 's' : ''} en stock sans prix d'achat : leur valeur d'achat et leur bénéfice ne sont pas calculés (la valeur de vente l'est).`, `${noBuy} product${noBuy > 1 ? 's' : ''} in stock without a purchase price: purchase value and profit are not computed (sale value is).`)}</p>}
        <p className="text-[11px] text-slate-500">{t('Valeur = quantité × prix d\'achat. La quantité se calcule avec les entrées, sorties et ajustements : on ne la saisit jamais.', 'Value = quantity × purchase price. The quantity is calculated from entries, exits and adjustments: it is never typed in.')}</p>
        <div className="flex flex-col sm:flex-row gap-2">
          {!all && <button type="button" onClick={newProduct} className="w-full min-h-[44px] rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold flex items-center justify-center gap-1.5"><Plus className="w-4 h-4" />{t('Nouveau produit', 'New product')}</button>}
          {!all && <button type="button" onClick={() => setImporting(true)} className="w-full sm:w-auto sm:px-4 min-h-[44px] rounded-lg border border-slate-700 text-slate-200 text-sm flex items-center justify-center gap-1.5 whitespace-nowrap"><FileSpreadsheet className="w-4 h-4" />{t('Importer (Excel, CSV)', 'Import (Excel, CSV)')}</button>}
          {db.getStockSpaces().length > 1 && <button type="button" onClick={() => setTransfer({})} data-transfer-open className="w-full sm:w-auto sm:px-4 min-h-[44px] rounded-lg border border-slate-700 text-slate-200 text-sm flex items-center justify-center gap-1.5 whitespace-nowrap"><ArrowLeftRight className="w-4 h-4" />{t('Transférer', 'Transfer')}</button>}
          <button type="button" onClick={() => setCatOpen(true)} className="w-full sm:w-auto sm:px-4 min-h-[44px] rounded-lg border border-slate-700 text-slate-200 text-sm flex items-center justify-center gap-1.5 whitespace-nowrap"><Tag className="w-4 h-4" />{t('Catégories', 'Categories')}</button>
        </div>
      </div>

      {error && !pEdit && !mEdit && <div role="alert" className="text-sm text-rose-300">{error}</div>}

      {rows.length > 0 && (
        <div className={card}>
          {(emptyCount > 0 || lowCount > 0) && (
            <div className="flex flex-wrap gap-2" role="status">
              {emptyCount > 0 && <button type="button" onClick={() => setFilter('empty')} className="min-h-[44px] px-3 rounded-lg bg-rose-900/40 border border-rose-700 text-rose-200 text-sm font-semibold flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" />{t(`${emptyCount} épuisé${emptyCount > 1 ? 's' : ''}`, `${emptyCount} out of stock`)}</button>}
              {lowCount > 0 && <button type="button" onClick={() => setFilter('low')} className="min-h-[44px] px-3 rounded-lg bg-amber-900/40 border border-amber-700 text-amber-200 text-sm font-semibold flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" />{t(`${lowCount} stock bas`, `${lowCount} low stock`)}</button>}
            </div>
          )}
          <div className="relative">
            <Search aria-hidden="true" className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Rechercher un produit, une catégorie ou un code', 'Search a product, category or code')} aria-label={t('Rechercher un produit', 'Search a product')} className={`${field} pl-9`} />
          </div>
          <select value={catFilter} onChange={e => setCatFilter(e.target.value)} aria-label={t('Catégorie', 'Category')} className={field}>
            <option value="">{t('Toutes les catégories', 'All categories')}</option>
            <option value={NONE_CAT}>{t('Sans catégorie', 'No category')}</option>
            {catOptions.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <div className="flex flex-wrap items-center gap-1.5">
            <FilterBar label={t('Filtrer', 'Filter')} active={filter} onChange={setFilter} filters={([['all', t('Tous', 'All'), rows.length], ['low', t('Stock bas', 'Low'), lowCount], ['empty', t('Épuisés', 'Out'), emptyCount], ['restock', t('À racheter', 'To restock'), rcount('restock')], ['late', t('En retard', 'Late'), rcount('late')], ['star', t('Stars', 'Stars'), rcount('star')]] as [StockFilter, string, number][]).map(([id, label, count]) => ({ id, label, count }))} />
            <button type="button" aria-pressed={sortBy === 'qty'} onClick={() => setSortBy(sortBy === 'name' ? 'qty' : 'name')} className="min-h-[44px] px-3 rounded-lg border border-slate-700 text-slate-300 text-sm ml-auto">{sortBy === 'name' ? t('Tri : nom', 'Sort: name') : t('Tri : moins en stock', 'Sort: lowest first')}</button>
          </div>
        </div>
      )}

      <div className={card}>
        {rows.length === 0 ? (
          <div className="text-sm text-slate-400 py-3 text-center">{t('Aucun produit pour l\'instant. Ajoute le premier avec « Nouveau produit ».', 'No products yet. Add the first one with “New product”.')}</div>
        ) : shown.length === 0 ? (
          <div className="text-sm text-slate-400 py-3 text-center">{t('Aucun produit ne correspond.', 'No matching product.')}</div>
        ) : (
          <ul>
            {shown.map(r => {
              const p = r.product;
              const hist = moves.filter(m => m.product_id === p.id).slice(0, 8);
              return (
                <li key={p.id} data-nav={productNavId(p.id)} data-nav-flash={STORAGE_FLASH_MS} className="py-2 border-t border-slate-800 first:border-t-0 space-y-2">
                  <div className="flex items-center gap-2">
                    <span aria-hidden="true" className={`w-3 h-3 rounded-full flex-shrink-0 ${r.low ? 'bg-rose-500' : 'bg-emerald-500'}`} />
                    {p.photo_url && <button type="button" onClick={() => setZoom({ url: p.photo_url || '', name: p.name })} aria-label={t(`Agrandir la photo de ${p.name}`, `Enlarge photo of ${p.name}`)} className="flex-shrink-0"><SafeImage src={p.photo_url} alt="" loading="lazy" className="w-12 h-12 rounded-lg object-cover border border-slate-700" /></button>}
                    <div className="min-w-0 flex-1">
                      <div className="text-sm text-white truncate">{p.name}{p.category ? <span className="text-slate-500"> · {p.category}</span> : null}{p.code ? <span className="text-slate-500"> · #{p.code}</span> : null}{p.favorite ? <span className="text-amber-400" title={t('Favori de la Caisse', 'Cash register favorite')}> ★</span> : null}</div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {p.buy_price_ar > 0 ? `${t('Valeur', 'Value')} ${ar(r.value)}` : `${t('Valeur de vente', 'Sale value')} ${ar(sellValueOf(r))}`}{all ? ` · ${spaceLabel(p)}` : ''}{p.alert_threshold > 0 ? ` · ${t('seuil', 'threshold')} ${num(p.alert_threshold)}` : ''}
                        {r.low && <span className="text-rose-400 font-semibold"> · {r.empty ? t('en rupture', 'out of stock') : t('stock bas', 'low stock')}</span>}
                        {(() => { const x = routine.get(p.id); if (!x) return null; const lab: Partial<Record<RoutineClass, [string, string, string]>> = { star: ['Star', 'Star', 'text-emerald-300'], late: ['En retard', 'Late', 'text-red-300'], rare: ['Vend rarement', 'Sells rarely', 'text-sky-300'], new: ['Nouveau', 'New', 'text-slate-300'] }; const c = x.restock ? ['À racheter', 'To restock', 'text-amber-300'] : lab[x.cls]; return c ? <span className={`${c[2]} font-semibold`} data-routine-pill> · {t(c[0], c[1])}</span> : null; })()}
                      </div>
                    </div>
                    <div className={`text-sm font-bold whitespace-nowrap ${r.low ? 'text-rose-400' : 'text-white'}`}>{num(r.qty)} <span className="text-[11px] font-normal text-slate-400">{p.unit}</span></div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button type="button" aria-label={t(`Retirer 1 ${p.unit}`, `Remove 1 ${p.unit}`)} onClick={fb('remove', () => quickMove(p, 'out'))} className="min-h-[44px] min-w-[44px] rounded-lg border border-rose-700 text-rose-300 text-base font-bold flex items-center justify-center">−1</button>
                    <button type="button" aria-label={t(`Ajouter 1 ${p.unit}`, `Add 1 ${p.unit}`)} onClick={fb('add', () => quickMove(p, 'in'))} className="min-h-[44px] min-w-[44px] rounded-lg border border-emerald-600 text-emerald-300 text-base font-bold flex items-center justify-center">+1</button>
                    <button type="button" onClick={() => newMove(p, 'in')} className="min-h-[44px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold flex items-center gap-1"><Plus className="w-4 h-4" />{t('Entrée', 'Entry')}</button>
                    {db.getStockSpaces().length > 1 && <button type="button" onClick={() => setTransfer({ productId: p.id })} aria-label={t('Transférer ce produit', 'Transfer this product')} data-transfer-product className="min-h-[44px] min-w-[44px] px-3 rounded-lg border border-slate-600 text-slate-200 flex items-center justify-center"><ArrowLeftRight className="w-4 h-4" /></button>}
                    <button type="button" onClick={() => newMove(p, 'out')} className="min-h-[44px] px-3 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-sm font-semibold flex items-center gap-1"><Plus className="w-4 h-4" />{t('Sortie', 'Exit')}</button>
                    <button type="button" aria-label={t('Historique', 'History')} aria-pressed={openHistory === p.id} onClick={() => setOpenHistory(openHistory === p.id ? null : p.id)} className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-700 text-slate-300 flex items-center justify-center"><History className="w-4 h-4" /></button>
                    <button type="button" aria-label={t('Modifier', 'Edit')} onClick={() => editProduct(p)} className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-700 text-slate-300 flex items-center justify-center"><Pencil className="w-4 h-4" /></button>
                    {confirmId === p.id ? (
                      <>
                        <button type="button" onClick={fb('delete', () => removeProduct(p.id))} className="min-h-[44px] px-3 rounded-lg bg-rose-700 text-white text-sm font-semibold">{t('Supprimer (archivé s\'il a déjà été vendu)', 'Delete (archived if already sold)')}</button>
                        <button type="button" onClick={() => setConfirmId(null)} className="min-h-[44px] px-3 rounded-lg border border-slate-700 text-slate-200 text-sm">{t('Non', 'No')}</button>
                      </>
                    ) : (
                      <button type="button" aria-label={t('Supprimer', 'Delete')} onClick={() => setConfirmId(p.id)} className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-700 text-slate-300 hover:text-rose-300 flex items-center justify-center"><Trash2 className="w-4 h-4" /></button>
                    )}
                  </div>
                  {openHistory === p.id && (
                    <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-2 space-y-1">
                      {hist.length === 0 ? <div className="text-[11px] text-slate-400">{t('Aucun mouvement.', 'No movements.')}</div> : hist.map(m => (
                        <div key={m.id} className="flex items-center gap-2 text-[12px]">
                          <div className="min-w-0 flex-1 text-slate-300 truncate">{fmtDate(m.date)} · {typeLabel(m.type)}{m.note ? ` · ${m.note}` : ''}{m.cash_id ? ` · ${t('dépense liée', 'linked expense')}` : ''}</div>
                          <div className={`font-semibold whitespace-nowrap ${m.type === 'out' || m.qty < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>{m.type === 'out' ? '−' : m.qty < 0 ? '−' : '+'}{num(Math.abs(m.qty))}</div>
                          {confirmMove === m.id ? (
                            <span className="flex gap-1">
                              <button type="button" onClick={fb('delete', () => removeMove(m.id))} className="min-h-[44px] px-2 rounded-lg bg-rose-700 text-white text-xs font-semibold">{t('Supprimer', 'Delete')}</button>
                              <button type="button" onClick={() => setConfirmMove(null)} className="min-h-[44px] px-2 rounded-lg border border-slate-700 text-slate-200 text-xs">{t('Non', 'No')}</button>
                            </span>
                          ) : (
                            <button type="button" aria-label={t('Supprimer ce mouvement', 'Delete this movement')} onClick={() => setConfirmMove(m.id)} className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-rose-300"><Trash2 className="w-3.5 h-3.5" /></button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {products.length > 0 && (
        <div className={card}>
          <h3 className="text-sm font-bold text-white">{t('Bientôt en rupture', 'Running out soon')}</h3>
          {soon.length === 0 ? <div className="text-sm text-slate-400">{t('Rien d\'urgent : aucun produit ne sera vide dans les 14 prochains jours (selon les sorties des 30 derniers jours).', 'Nothing urgent: no product will run out in the next 14 days (based on exits in the last 30 days).')}</div> : (
            <ul>
              {soon.map(x => (
                <li key={x.product.id} className="flex items-center justify-between py-1.5 border-t border-slate-800 first:border-t-0 text-sm">
                  <span className="text-white truncate pr-2">{x.product.name}</span>
                  <span className="text-rose-300 whitespace-nowrap">{x.daysLeft === 0 ? t('vide', 'empty') : t(`~${x.daysLeft} j`, `~${x.daysLeft} d`)} · {num(x.qty)} {x.product.unit}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {importing && <ImportDialog kind="products" storageId={all ? DEFAULT_STORAGE_ID : spaceId} onClose={() => setImporting(false)} />}
      {catOpen && <StockCategoriesDialog lang={lang} onClose={() => setCatOpen(false)} />}

      {pEdit && createPortal(
        <div className="fixed left-0 right-0 z-[100] box-border bg-black/60 flex items-start sm:items-center justify-center sm:p-4" style={{ top: box.top, height: box.height, paddingTop: 'env(safe-area-inset-top, 0px)' }} role="dialog" aria-modal="true" onClick={() => setPEdit(null)} data-pf-sheet {...(lang === 'en' ? { 'data-notranslate': '' } : {})}>
          <div className="w-full sm:max-w-md max-h-full min-h-0 flex flex-col rounded-b-2xl sm:rounded-2xl bg-[#0f1722] border border-slate-700" onClick={e => e.stopPropagation()}>
            <div className="shrink-0 flex items-center justify-between px-4 pt-1" data-pf-head>
              <h2 className="text-base font-bold text-white">{pEdit.id ? t('Modifier le produit', 'Edit product') : t('Nouveau produit', 'New product')}{!pEdit.id && spacesList.length > 1 && <span className="text-xs font-normal text-slate-400" data-pf-space-name> · {spacesList.find(sp => sp.id === pEdit.space)?.name || ''}</span>}</h2>
              <button type="button" aria-label={t('Fermer', 'Close')} onClick={() => setPEdit(null)} className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-300"><X className="w-5 h-5" /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2 space-y-3" data-pf-scroll onFocusCapture={e => { const el = e.target as HTMLElement; setTimeout(() => el.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 250); }}>
            {added && !pEdit.id && <div role="status" className="text-sm text-emerald-300">{t(`✓ « ${added} » ajouté. Suivant :`, `✓ “${added}” added. Next:`)}</div>}
            <div className="flex items-end gap-3" data-pf-namerow>
              <label className="relative shrink-0 w-[72px] h-[72px] rounded-xl border border-dashed border-slate-500 bg-slate-900/60 flex items-center justify-center overflow-hidden cursor-pointer" data-pf-photo aria-label={t('Photo du produit', 'Product photo')}>
                {pEdit.photo ? <SafeImage src={pEdit.photo} alt="" className="w-full h-full object-cover" /> : <span className={`text-2xl ${photoBusy ? 'animate-pulse' : ''}`} aria-hidden="true">📷</span>}
                <input type="file" accept="image/*" className="absolute inset-0 opacity-0 cursor-pointer" disabled={photoBusy} onChange={e => { void pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              <label className="block min-w-0 flex-1 text-xs text-slate-400">{t('Nom', 'Name')}
              <input ref={nameRef} autoFocus autoComplete="off" autoCorrect="off" name="df-product-name" enterKeyHint="next" value={pEdit.name} maxLength={80} onChange={e => setPEdit({ ...pEdit, name: e.target.value })} onKeyDown={goNext('[data-pf-sell]')} className={`${field} mt-1`} data-pf-name />
              </label>
            </div>
            {pEdit.photo && <button type="button" onClick={() => setPEdit({ ...pEdit, photo: '' })} className="min-h-[36px] -mt-1 text-xs text-slate-300 underline" data-pf-photo-remove>{t('Retirer la photo', 'Remove the photo')}</button>}
            <div className={`grid gap-2 ${pEdit.id ? 'grid-cols-1' : 'grid-cols-2'}`}>
              <label className="block text-xs text-slate-400">{t('Prix de vente (Ar)', 'Selling price (Ar)')}
                <MoneyInput autoComplete="off" name="df-product-price" enterKeyHint={pEdit.id ? 'done' : 'next'} value={pEdit.sell} onChange={e => setPEdit({ ...pEdit, sell: e.target.value })} onKeyDown={pEdit.id ? undefined : goNext('[data-pf-qty]')} className={`${field} mt-1 text-lg font-bold`} data-pf-sell />
              </label>
              {!pEdit.id && (
                <label className="block text-xs text-slate-400">{t('Quantité en stock', 'Quantity in stock')}
                  <input inputMode="decimal" autoComplete="off" name="df-product-qty" enterKeyHint="done" value={pEdit.qty} onChange={e => setPEdit({ ...pEdit, qty: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); saveProduct(true); } }} className={`${field} mt-1 text-lg font-bold`} placeholder="0" data-pf-qty />
                </label>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2" data-pf-zone-row>
              <ZonePicker grid={zoneGrid} value={pEdit.zone} onChange={zone => setPEdit({ ...pEdit, zone, order: '' })} t={t} />
              <ZoneOrderSelect grid={zoneGrid} zone={pEdit.zone} products={db.getProducts().filter(x => productStorage(x) === pEdit.space && x.id !== pEdit.id)} value={pEdit.order} onChange={order => setPEdit({ ...pEdit, order })} t={t} />
            </div>
            <details open={!!pEdit.id} className="rounded-lg border border-slate-800 p-2">
              <summary className="min-h-[44px] flex flex-wrap items-center gap-x-2 text-sm text-slate-300 cursor-pointer">{t('Plus de détails (catégorie, unité, prix d\'achat, alerte)', 'More details (category, unit, purchase price, alert)')}<span className="text-xs text-slate-500" data-pf-summary>{pEdit.category ? `${pEdit.category} · ` : ''}{pEdit.unit || t('unité', 'unit')} · {t('alerte', 'alert')} {pEdit.threshold || 0}</span></summary>
              <div className="space-y-3 pt-2">
                {catOptions.length > 0 && <div className="flex flex-wrap gap-1.5" data-pf-cats>{catOptions.slice(0, 5).map(c => <button key={c} type="button" onClick={() => { setCatMode('list'); setPEdit({ ...pEdit, category: c }); }} aria-pressed={categoryKey(pEdit.category) === categoryKey(c)} className={`min-h-[40px] px-3 rounded-full border text-xs font-semibold ${categoryKey(pEdit.category) === categoryKey(c) ? 'bg-sky-700 border-sky-400 text-white' : 'border-slate-600 text-slate-300'}`}>{c}</button>)}</div>}
                <div className="grid grid-cols-2 gap-2">
                  <div className="block text-xs text-slate-400">
                    <label>{t('Catégorie (facultatif)', 'Category (optional)')}
                      {catMode === 'list' ? (
                        <select value={catValue} onChange={e => { if (e.target.value === NEW_CAT) { setCatMode('new'); setPEdit({ ...pEdit, category: '' }); } else setPEdit({ ...pEdit, category: e.target.value }); }} className={`${field} mt-1`}>
                          <option value="">{t('Aucune', 'None')}</option>
                          {catOptions.map(c => <option key={c} value={c}>{c}</option>)}
                          <option value={NEW_CAT}>{t('+ Nouvelle catégorie…', '+ New category…')}</option>
                        </select>
                      ) : (
                        <input autoFocus value={pEdit.category} maxLength={40} placeholder={t('Nom de la catégorie', 'Category name')} onChange={e => setPEdit({ ...pEdit, category: e.target.value })} className={`${field} mt-1`} />
                      )}
                    </label>
                    {catMode === 'new' && <button type="button" onClick={() => setCatMode('list')} className="min-h-[44px] text-sky-300 underline">{t('Choisir dans la liste', 'Pick from the list')}</button>}
                  </div>
                  <label className="block text-xs text-slate-400">{t('Unité', 'Unit')}
                    <input value={pEdit.unit} maxLength={16} placeholder={t('unité', 'unit')} onChange={e => setPEdit({ ...pEdit, unit: e.target.value })} className={`${field} mt-1`} />
                  </label>
                </div>
                <label className="flex items-center gap-2 min-h-[44px] text-sm text-slate-200 cursor-pointer" data-stock-fav>
                  <input type="checkbox" checked={pEdit.favorite} onChange={e => setPEdit({ ...pEdit, favorite: e.target.checked })} className="w-5 h-5 accent-amber-400" />
                  <span>★ {t('Favori de la Caisse (partagé avec tous)', 'Cash register favorite (shared with everyone)')}</span>
                </label>
                <label className="block text-xs text-slate-400">{t('Code produit (facultatif : code-barres ou référence)', 'Product code (optional: barcode or reference)')}
                  <input value={pEdit.code} maxLength={32} autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder={t('Un scanner peut l\'écrire ici', 'A scanner can type it here')} onChange={e => setPEdit({ ...pEdit, code: e.target.value })} className={`${field} mt-1`} />
                </label>
                <label className="block text-xs text-slate-400">{t('Prix d\'achat (Ar)', 'Purchase price (Ar)')}
                  <MoneyInput value={pEdit.buy} onChange={e => setPEdit({ ...pEdit, buy: e.target.value })} className={`${field} mt-1`} />
                </label>
                <label className="block text-xs text-slate-400">{t('Seuil d\'alerte (voyant rouge à cette quantité ou moins)', 'Alert threshold (red light at this quantity or less)')}
                  <input inputMode="decimal" value={pEdit.threshold} onChange={e => setPEdit({ ...pEdit, threshold: e.target.value })} className={`${field} mt-1`} placeholder="0" />
                </label>
              </div>
            </details>
            {error && <div role="alert" className="text-sm text-rose-300">{error}</div>}
            </div>
            <div className="shrink-0 border-t border-slate-700 bg-[#0f1722] rounded-b-2xl" style={{ padding: "8px 12px calc(8px + env(safe-area-inset-bottom, 0px))" }} data-pf-actions>
              <div className={`grid gap-2 ${pEdit.id ? 'grid-cols-2' : 'grid-cols-[auto_1fr_1fr]'}`}>
                <button type="button" onClick={() => setPEdit(null)} className="min-h-[44px] px-3 rounded-lg border border-slate-500 bg-slate-800 text-white text-sm font-semibold" data-pf-cancel>{t('Annuler', 'Cancel')}</button>
                <button type="button" onClick={fb('save', () => saveProduct(false))} className="min-h-[44px] rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold">{t('Enregistrer', 'Save')}</button>
                {!pEdit.id && <button type="button" onClick={fb('save', () => saveProduct(true))} title={t('Enregistrer et ajouter un autre', 'Save and add another')} className="min-h-[44px] rounded-lg border border-emerald-600 text-emerald-300 text-sm font-semibold leading-tight" data-pf-another>{t('Enreg. + autre', 'Save + next')}</button>}
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {transfer && <StockTransferDialog t={t} from={(transfer.productId && db.getProducts().find(x => x.id === transfer.productId) ? productStorage(db.getProducts().find(x => x.id === transfer.productId) as Product) : (spaceId === ALL_SPACES ? db.getStockSpaces()[0].id : spaceId))} productId={transfer.productId} onClose={() => setTransfer(null)} />}

      {mEdit && createPortal(
        <div className="fixed inset-0 z-[100] bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" onClick={() => setMEdit(null)} {...(lang === 'en' ? { 'data-notranslate': '' } : {})}>
          <div className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#0f1722] border border-slate-700 p-4 space-y-3" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">{mEdit.product.name}</h2>
              <button type="button" aria-label={t('Fermer', 'Close')} onClick={() => setMEdit(null)} className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-300"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-3 gap-1.5" role="tablist" aria-label={t('Type de mouvement', 'Movement type')}>
              {(['in', 'out', 'adjust'] as StockMoveType[]).map(x => (
                <button key={x} type="button" role="tab" aria-selected={mEdit.type === x} onClick={() => setMEdit({ ...mEdit, type: x, expense: x === 'in' ? mEdit.expense : false })}
                  className={`min-h-[44px] rounded-lg text-sm font-semibold border ${mEdit.type === x ? 'bg-emerald-700 border-emerald-500 text-white' : 'bg-slate-900/60 border-slate-700 text-slate-300'}`}>{typeLabel(x)}</button>
              ))}
            </div>
            {!(mEdit.type === 'in' && mEdit.lot) && <label className="block text-xs text-slate-400">{mEdit.type === 'adjust' ? t('Quantité à ajouter ou retirer (ex. −3 après un comptage)', 'Quantity to add or remove (e.g. −3 after a count)') : t(`Quantité (${mEdit.product.unit})`, `Quantity (${mEdit.product.unit})`)}
              <input autoFocus inputMode="decimal" value={mEdit.qty} onChange={e => setMEdit({ ...mEdit, qty: e.target.value })} className={`${field} mt-1`} />
            </label>}
            {mEdit.type === 'out' && (
              <div className="space-y-1" role="group" aria-label={t('Raison de la perte', 'Loss reason')}>
                <div className="text-xs text-slate-400">{t('Pourquoi sort-il ? (compté comme perte, pas comme vente)', 'Why is it leaving? (counted as a loss, not a sale)')}</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {LOSS_REASONS.map(x => (
                    <button key={x} type="button" aria-pressed={mEdit.reason === x} onClick={() => setMEdit({ ...mEdit, reason: x })}
                      className={`min-h-[44px] rounded-lg text-xs font-semibold border ${mEdit.reason === x ? 'bg-rose-700 border-rose-500 text-white' : 'bg-slate-900/60 border-slate-700 text-slate-300'}`}>{lang === 'en' ? LOSS_REASONS_EN[x] : x}</button>
                  ))}
                </div>
              </div>
            )}
            <label className="block text-xs text-slate-400">{t('Date', 'Date')}
              <input type="date" value={mEdit.date} onChange={e => setMEdit({ ...mEdit, date: e.target.value })} className={`${field} mt-1`} />
            </label>
            {mEdit.type === 'in' && (
              <>
                <label className="flex items-start gap-2 text-sm text-slate-200 min-h-[44px]">
                  <input type="checkbox" checked={mEdit.lot} onChange={e => setMEdit({ ...mEdit, lot: e.target.checked })} className="mt-1 w-5 h-5" />
                  <span>{t('J\'ai le prix du lot (carton) : calculer le prix par pièce', 'I have the lot (carton) price: compute the price per piece')}</span>
                </label>
                {mEdit.lot && (
                  <div className="grid grid-cols-2 gap-2">
                    {([['cartons', t('Nombre de cartons', 'Cartons')], ['per', t('Pièces par carton', 'Pieces per carton')], ['cartonPrice', t('Prix d\'un carton (Ar)', 'Carton price (Ar)')], ['transport', t('Transport (Ar, facultatif)', 'Transport (Ar, optional)')], ['broken', t('Cassées à l\'arrivée', 'Broken on arrival')]] as [keyof MoveEditor, string][]).map(([k, label]) => (
                      <label key={k} className="block text-xs text-slate-400">{label}
                        <input inputMode="numeric" value={String(mEdit[k])} onChange={e => setMEdit({ ...mEdit, [k]: e.target.value })} className={`${field} mt-1`} />
                      </label>
                    ))}
                    <div className="col-span-2 text-[12px] text-slate-300">{lotOk
                      ? <>{t('Total payé', 'Total paid')} <b>{ar(lotOk.total)}</b> · {lotOk.sellable} {t('pièces vendables', 'sellable pieces')} → <b className="text-emerald-300">{t('coût par pièce', 'cost per piece')} {ar(lotOk.unit)}</b></>
                      : t('Remplis les champs pour voir le prix par pièce.', 'Fill in the fields to see the price per piece.')}</div>
                  </div>
                )}
                <label className="block text-xs text-slate-400">{t('Fournisseur (facultatif)', 'Supplier (optional)')}
                  <select value={mEdit.supplier} onChange={e => setMEdit({ ...mEdit, supplier: e.target.value })} className={`${field} mt-1`}>
                    <option value="">{t('— Aucun —', '— None —')}</option>
                    {db.getSuppliers().filter(s => s.active !== false).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
                {!mEdit.lot && <label className="block text-xs text-slate-400">{t('Prix payé par unité (Ar, facultatif)', 'Price paid per unit (Ar, optional)')}
                  <MoneyInput value={mEdit.cost} onChange={e => setMEdit({ ...mEdit, cost: e.target.value })} className={`${field} mt-1`} />
                </label>}
                <div className="text-[11px] text-slate-400">{t('Le prix d\'achat du produit devient la moyenne entre l\'ancien stock et cet arrivage.', 'The product buy price becomes the average of the old stock and this delivery.')}</div>
                <label className="flex items-start gap-2 text-sm text-slate-200 min-h-[44px]">
                  <input type="checkbox" checked={mEdit.expense} onChange={e => setMEdit({ ...mEdit, expense: e.target.checked })} className="mt-1 w-5 h-5" />
                  <span>{t('Créer aussi la dépense « Achats » dans les Finances', 'Also create the “Achats” expense in Finances')}{expenseAmount > 0 ? <b className="text-amber-300"> — {ar(expenseAmount)}</b> : null}</span>
                </label>
                {mEdit.expense && expenseAmount < 1 && <div className="text-[12px] text-amber-300">{t('Entre le prix payé par unité pour calculer le montant de la dépense.', 'Enter the price paid per unit to calculate the expense amount.')}</div>}
                {mEdit.expense && expenseAmount > 0 && <div className="text-[12px] text-slate-400">{t(`Une dépense de ${ar(expenseAmount)} sera ajoutée aux Finances à la date du ${fmtDate(mEdit.date)}. Tu pourras la supprimer là-bas.`, `An expense of ${ar(expenseAmount)} will be added to Finances on ${fmtDate(mEdit.date)}. You can delete it there.`)}</div>}
              </>
            )}
            <label className="block text-xs text-slate-400">{t('Note (facultatif)', 'Note (optional)')}
              <textarea value={mEdit.note} maxLength={300} rows={2} onChange={e => setMEdit({ ...mEdit, note: e.target.value })} className={`${field} mt-1 py-2`} />
            </label>
            {error && <div role="alert" className="text-sm text-rose-300">{error}</div>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setMEdit(null)} className="min-h-[44px] rounded-lg border border-slate-700 text-slate-200 text-sm font-semibold">{t('Annuler', 'Cancel')}</button>
              <button type="button" onClick={fb('save', saveMove)} className="min-h-[44px] rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold">{t('Enregistrer', 'Save')}</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
      {zoom && (
        <div role="dialog" aria-modal="true" aria-label={zoom.name} onClick={() => setZoom(null)} className="fixed inset-0 z-50 bg-black/80 flex flex-col items-center justify-center p-4 gap-3">
          <SafeImage src={zoom.url} alt={zoom.name} className="max-w-full max-h-[75vh] rounded-lg" />
          <div className="text-white text-sm">{zoom.name}</div>
          <button type="button" onClick={() => setZoom(null)} className="min-h-[44px] px-4 rounded-lg bg-slate-800 text-white text-sm font-semibold">{t('Fermer', 'Close')}</button>
        </div>
      )}
    </div>
  );
};
