// Page Caisse (point de vente) : le responsable cherche un produit, le touche, encaisse en espèces ; le stock et l'argent suivent tout seuls.
// Utilisé par : App.tsx (entrée « Caisse » du groupe Stock). Plan : TODO_CAISSE.md (C2). Contrôlé par : npm run check:pos et npm run check:pos-page.
// Pour modifier : les règles (recherche, panier, total, monnaie, stock, écritures) sont dans utils/pos.ts ; la vente s'écrit avec db.sellCart (db/parts/stock.ts).
// Un seul stockage vend à la fois (choix en haut, gardé sur l'appareil, bloqué tant que le ticket n'est pas vide). Responsable seulement ; textes FR/EN avec t(fr, en).
import { useBackClose } from '../../utils/useBackClose';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, CheckCircle2, Search, X } from 'lucide-react';
import { db } from '../../db/store';
import { useApp } from '../../context/AppContext';
import { askConfirm } from '../../components/ConfirmModal';
import { showToast } from '../../components/ToastHost';
import { PosProductCard } from '../../components/pos/PosProductCard';
import { PosHoldQuantity } from '../../components/pos/PosHoldQuantity';
import { PosSettingsButton, PosTopBar } from '../../components/pos/PosTopBar';
import { finePointer } from '../../utils/finePointer';
import { PosTicket } from '../../components/pos/PosTicket';
import { PosPaySheet } from '../../components/pos/PosPaySheet';
import { PosCalculator } from '../../components/pos/PosCalculator';
import { PosFloatingPanel } from '../../components/pos/PosFloatingPanel';
import { PosCalcHistory } from '../../components/pos/PosCalcHistory';
import { PosUndoLast } from '../../components/pos/PosUndoLast';
import { calcSession } from '../../utils/posCalcSession';
import { PosSales } from '../../components/pos/PosSales';
import { PosCredits } from '../../components/pos/PosCredits';
import { PosReceiptSheet } from '../../components/pos/PosReceiptSheet';
import { buildReceipt } from '../../utils/posReceipt';
import { rebuildCart, repeatChangeNames } from '../../utils/posRepeat';
import type { PayParts, SalePay } from '../../utils/posPay';
import { DEFAULT_MAX_PCT, DEFAULT_UP_PCT, type DiscountInput } from '../../utils/posDiscount';
import { readCompany } from '../../utils/companyRules';
import { setPosSound } from '../../utils/posSound';
import { posSaleFail, posSaleOk } from '../../utils/posFeedback';
import { PosFlash } from '../../components/pos/PosFlash';
import { readPosSort, writePosSort, type PosSort } from '../../utils/posSort';
import { densityOf, gridClass, readPosCols, writePosCols, type PosCols } from '../../utils/posCols';
import { bestKind, bestSellers } from '../../utils/posBest';
import { todayMada } from '../../utils/stats';
import { cartAdd, cartCount, cartRemove, cartSetQty, cartStep, cartTotal, createSaleLock, listSales, searchProducts, stockProblems, type Cart } from '../../utils/pos';
import { inSpace, quantities } from '../../utils/stock';
import { formatCurrencyAr } from '../../utils/formatUtils';
import { tap } from '../../utils/haptic';
import { useZoneGrid } from '../../utils/useZoneGrid';
import { PosZonePlanEditor } from '../../components/pos/PosZonePlanEditor';
import { useSwipe } from '../../utils/useSwipe';
import { usePinchPlan } from '../../utils/usePinchPlan';
import { ShopBanner } from '../../components/pos/ShopBanner';
import { shopBanner } from '../../utils/shopBanner';
import { useShop } from '../../components/pos/ShopBadge';
import { FAV_VIEW, gridStep, isBlockedProduct, productsInView, resolveView, showZoneBar, zoneNameOf } from '../../utils/zoneView';
import { HOME_ID, zoneById } from '../../utils/zonePlan';

const SPACE_KEY = 'df_pos_space'; // le stockage qui vend, gardé sur l'appareil
const num = (n: number): string => String(Math.round(n * 100) / 100).replace('.', ',');
interface Done { no: string; at: number; total: number; discount: number; received: number; change: number; count: number; pay?: PayParts; credit?: string }

/** `forceTab` : l'application plein écran du gestionnaire demande l'onglet « Ventes » ou « Crédits » depuis son menu (n change à chaque demande). */
export const PosPage: React.FC<{ forceTab?: { tab: 'sell' | 'sales' | 'credits'; n: number }; menu?: React.ReactNode }> = ({ forceTab, menu }) => { // `menu` : dans l'appli plein écran, le bouton « trois barres » est sur la même ligne que la recherche et la calculatrice (comme la Caisse du vendeur)
  const { lang, theme, toggleTheme } = useApp();
  const l = lang === 'en' ? 'en' : 'fr';
  const t = (fr: string, en: string) => (l === 'en' ? en : fr);
  const [, force] = useState(0);
  useEffect(() => db.subscribe(() => force(n => n + 1)), []);
  const [query, setQuery] = useState('');
  const [sort, setSortState] = useState<PosSort>(() => readPosSort(typeof localStorage === 'undefined' ? null : localStorage)); // tri de la grille (C13 / P1), gardé sur l'appareil
  const setSort = (s: PosSort) => { setSortState(s); writePosSort(typeof localStorage === 'undefined' ? null : localStorage, s); };
  const [cols, setColsState] = useState<PosCols>(() => readPosCols(typeof localStorage === 'undefined' ? null : localStorage)); // colonnes de la grille (C13 / P2), gardées sur l'appareil
  const setCols = (c: PosCols) => { setColsState(c); writePosCols(typeof localStorage === 'undefined' ? null : localStorage, c); };
  const [cart, setCart] = useState<Cart>([]);
  const [spaceId, setSpaceId] = useState(() => { try { return localStorage.getItem(SPACE_KEY) || ''; } catch { return ''; } });
  const [paying, setPaying] = useState(false);
  const [drawer, setDrawer] = useState(false); // téléphone : le ticket complet s'ouvre depuis la barre du bas
  const [busy, setBusy] = useState(false);
  const [favoriteSaving, setFavoriteSaving] = useState<string | null>(null);
  const [payError, setPayError] = useState('');
  useEffect(() => { if (payError) posSaleFail(); }, [payError]); // vente refusée : tremblement rouge + son grave
  const [msg, setMsg] = useState(''); // refus d'un ajout (stock, quantité)
  const [done, setDone] = useState<Done | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false); // fenêtre « Ticket » de la vente qu'on vient de faire (réglage « Ticket », C9)
  const [tab, setTab] = useState<'sell' | 'sales' | 'credits'>(forceTab?.tab ?? 'sell'); // « Vente » (ticket) ou « Ventes du jour » (retours, annulations, clôture) ; le ticket reste en place quand on change d'onglet
  useEffect(() => { if (forceTab) setTab(forceTab.tab); }, [forceTab?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // Réglages du gestionnaire (tri, colonnes) : la Caisse relit les choix gardés sur l'appareil
    const again = () => { const st = typeof localStorage === 'undefined' ? null : localStorage; setSortState(readPosSort(st)); setColsState(readPosCols(st)); };
    window.addEventListener('df-pos-view', again);
    return () => window.removeEventListener('df-pos-view', again);
  }, []);
  const [calcOpen, setCalcOpen] = useState(false); // la calculatrice se masque / s'affiche ; son état reste quand on la masque
  const [holdId, setHoldId] = useState<string | null>(null);
  useBackClose(drawer, () => setDrawer(false)); // « Retour » du téléphone : chaque fenêtre ouverte se ferme avant de quitter le site
  useBackClose(receiptOpen, () => setReceiptOpen(false));
  useEffect(() => () => calcSession.reset(), []); // quitter la Caisse remet la calculatrice à 0 (comme avant) ; son état vit hors de la page (utils/posCalcSession.ts)
  const searchRef = useRef<HTMLInputElement>(null);
  const lock = useMemo(() => createSaleLock(), []);

  const spaces = db.getStockSpaces();
  const posSet = db.getPosSettings(); // C6 : réglages de la Caisse (tous éteints au départ)
  useEffect(() => { setPosSound(posSet.sound === true); }, [posSet.sound]);
  const belowZero = posSet.below_zero === true;
  const current = spaces.find(s => s.id === spaceId) ?? spaces[0]; // un stockage supprimé ou inconnu = le premier
  const { products, moves } = inSpace(db.getProducts(), db.getStockMoves(), current.id);
  const qty = useMemo(() => quantities(products, moves), [products, moves]);
  const best = useMemo(() => bestSellers(listSales(moves), products, todayMada()), [products, moves]); // « plus vendu » de la semaine et du mois (C13 / P3), du stockage qui vend, retours déduits
  // Zones du stockage qui vend (plan : Réglages → Zones du vendeur, ou le bouton « Plan ») : « Accueil » seule = la Caisse reste comme avant.
  const banner = shopBanner({ name: current.name, photo: current.photo_url }, useShop()); // la photo du stockage, sinon celle de « Ma boutique »
  const grid = useZoneGrid(current.id);
  const [zoneView, setZoneView] = useState<string>(HOME_ID); // zone affichée (ou « Favoris »)
  const [planOpen, setPlanOpen] = useState(false); // le plan des zones, en plein écran
  useBackClose(planOpen, () => setPlanOpen(false));
  const view = resolveView(grid, zoneView);
  const zoneBarOn = showZoneBar(grid);
  const searching = query.trim() !== '';
  const zoneProducts = useMemo(() => (zoneBarOn ? productsInView(grid, view, products, searching) : products), [zoneBarOn, grid, view, products, searching]); // en recherche : tous les produits, toutes zones
  const hits = useMemo(() => searchProducts(zoneProducts, qty, query, 60, sort, { week: best.weekAmount, month: best.monthAmount }), [zoneProducts, qty, query, sort, best]);
  const blockedView = zoneBarOn && !searching && view !== FAV_VIEW && zoneById(grid, view)?.status === 'blocked';
  const pinch = usePinchPlan(() => { if (zoneBarOn) setPlanOpen(true); }); // pincer = le plan des zones
  const swipeOnly = useSwipe(dir => { if (!pinch.recent()) setZoneView(gridStep(grid, view, dir === 'left' ? 'r' : 'l')); }); // glisser = la zone voisine du plan
  const swipe = { ...swipeOnly, ...pinch.bind };
  const total = cartTotal(cart, products);
  const count = cartCount(cart);
  const inCart = (id: string): number => cart.find(x => x.product_id === id)?.qty ?? 0;
  const focusSearch = () => { if (!finePointer()) return; try { searchRef.current?.focus(); } catch { /* ignore */ } }; // tablette / téléphone : le clavier ne s'ouvre jamais tout seul

  const pickSpace = (id: string) => {
    if (cart.length || id === current.id) return;
    const next = spaces.find(s => s.id === id);
    if (!next) return;
    askConfirm({
      title: t('Changer de stockage ?', 'Change storage?'),
      message: t(`La Caisse va afficher les produits de « ${next.name} ». Le ticket doit être vide.`, `The register will show products from “${next.name}”. The ticket must be empty.`),
      confirmLabel: t('Changer de stockage', 'Change storage'),
      onConfirm: () => { setSpaceId(id); try { localStorage.setItem(SPACE_KEY, id); } catch { /* stockage indisponible */ } setQuery(''); setZoneView(HOME_ID); },
    });
  };

  /** Applique un changement de panier seulement si la quantité est valable ET que le stock suffit. Sinon : message, panier inchangé. */
  const apply = (r: ReturnType<typeof cartAdd>, name: string): boolean => {
    if (!r.ok) { setMsg(t(`Quantité refusée pour « ${name} ».`, `Quantity refused for “${name}”.`)); return false; }
    const bad = stockProblems(r.cart, qty, belowZero)[0];
    if (bad) { setMsg(t(`« ${name} » : il n'en reste que ${num(bad.have)}.`, `“${name}”: only ${num(bad.have)} left.`)); return false; }
    setMsg(''); setCart(r.cart); setDone(null); return true;
  };
  const add = (id: string) => {
    const p = products.find(x => x.id === id); if (!p) return;
    if (isBlockedProduct(grid, p)) { setMsg(t(`« ${p.name} » est dans une zone bloquée : il ne se vend pas.`, `“${p.name}” is in a blocked zone: it cannot be sold.`)); return; }
    if ((qty.get(id) ?? 0) <= 0) { setMsg(t(`« ${p.name} » est épuisé.`, `“${p.name}” is out of stock.`)); return; }
    if (apply(cartAdd(cart, p, 1), p.name)) tap('light');
  };
  const addHeldQuantity = (id: string, value: string): boolean => {
    const p = products.find(x => x.id === id);
    return p && !isBlockedProduct(grid, p) ? apply(cartAdd(cart, p, value), p.name) : false;
  };
  const step = (id: string, d: 1 | -1) => { const p = products.find(x => x.id === id); if (p) apply(cartStep(cart, p, d), p.name); };
  const setQty = (id: string, v: string): boolean => { const p = products.find(x => x.id === id); return p ? apply(cartSetQty(cart, p, v), p.name) : false; };
  const remove = (id: string) => { const r = cartRemove(cart, id); if (r.ok) { setCart(r.cart); setMsg(''); } };

  const toggleFavorite = async (id: string, next: boolean) => {
    if (favoriteSaving) return;
    setFavoriteSaving(id);
    const r = await db.saveProductFavorite(id, next);
    setFavoriteSaving(null);
    if (!r.success) showToast(t('Favori non enregistré : il sera réessayé dès que la connexion revient.', 'Favorite not saved: it will be retried when the connection returns.'), 'error');
    else showToast(t(next ? 'Favori enregistré et partagé.' : 'Favori retiré et enregistré.', next ? 'Favorite saved and shared.' : 'Favorite removed and saved.'), 'success');
  };

  const errorText = (code: string, ids?: string[]): string => {
    const names = (ids || []).map(id => products.find(p => p.id === id)?.name || '').filter(Boolean).join(', ');
    switch (code) {
      case 'stock': return t(`Stock insuffisant : ${names}.`, `Not enough stock: ${names}.`);
      case 'price': return t(`Prix de vente manquant : ${names}. Ajoutez-le dans Stockage.`, `Selling price missing: ${names}. Add it in Storage.`);
      case 'product': return t('Un produit du ticket n\'existe plus.', 'A product on the ticket no longer exists.');
      case 'short': return t('Le montant reçu est plus petit que le total.', 'The amount received is smaller than the total.');
      case 'discount': return t('Remise refusée (trop grande ou illisible).', 'Discount refused (too large or unreadable).');
      case 'received': return t('Montant reçu illisible.', 'Amount received is not readable.');
      case 'empty': return t('Le ticket est vide.', 'The ticket is empty.');
      case 'admin': return t('Seul le responsable peut vendre.', 'Only the manager can sell.');
      default: return t('La vente n\'a pas pu être enregistrée. Rien n\'a été écrit.', 'The sale could not be saved. Nothing was written.');
    }
  };

  const confirmSale = (received: string, pay?: SalePay, discount?: DiscountInput, credit?: { client_id: string }) => {
    if (!lock.take()) return; // double toucher : une seule vente
    setBusy(true); setPayError('');
    try {
      const r = db.sellCart(cart, received, pay, discount, credit);
      if (r.success && r.sale) {
        tap('success'); posSaleOk();
        setDone({ no: r.sale.no, at: Date.now(), total: r.sale.total, discount: r.sale.discount, received: r.sale.received, change: r.sale.change, count: r.sale.count, pay: r.sale.pay, ...(r.sale.credit ? { credit: r.sale.credit } : {}) });
        showToast(t(`Vente ${r.sale.no} enregistrée · À rendre ${formatCurrencyAr(r.sale.change)}`, `Sale ${r.sale.no} saved · Change ${formatCurrencyAr(r.sale.change)}`), 'success');
        setCart([]); setPaying(false); setDrawer(false); setQuery(''); setMsg('');
        setTimeout(focusSearch, 50);
      } else setPayError(errorText(r.error || 'error', r.ids));
    } finally { lock.release(); setBusy(false); }
  };

  const cancelSale = () => askConfirm({
    title: t('Annuler la vente en cours ?', 'Cancel the current sale?'),
    message: t('Le ticket sera vidé. Rien n\'est écrit dans le stock ni dans l\'argent.', 'The ticket will be emptied. Nothing is written to stock or money.'),
    confirmLabel: t('Vider le ticket', 'Empty the ticket'), danger: true,
    onConfirm: () => { setCart([]); setDrawer(false); setMsg(''); focusSearch(); },
  });

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') e.preventDefault();
    if (e.key === 'Enter') {
      if (!query.trim()) return; // recherche vide : « Entrée » n'ajoute rien (avec un tri choisi, le « premier » produit serait arbitraire)
      // Scanner (C7) : un code exact désigne UN produit. S'il est épuisé, on le dit : on n'ajoute jamais un autre produit à sa place.
      const scanned = hits[0]?.byCode ? hits[0] : null;
      if (scanned && scanned.empty && !belowZero) { setMsg(t(`« ${scanned.product.name} » est épuisé.`, `“${scanned.product.name}” is out of stock.`)); setQuery(''); return; }
      // « Entrée » n'ajoute JAMAIS un résultat approximatif (faute de frappe) : à la caisse, un mauvais produit ajouté en silence coûte cher. On le propose, la personne touche la carte.
      const first = scanned || hits.find(h => (!h.empty || belowZero) && !h.fuzzy);
      if (first) { add(first.product.id); setQuery(''); }
      else if (hits.some(h => h.fuzzy && (!h.empty || belowZero))) setMsg(t('Pas de produit exact : touchez le produit proposé.', 'No exact product: tap the suggested one.'));
      else if (query.trim()) setMsg(t('Aucun produit disponible pour cette recherche.', 'No available product for this search.')); }
    else if (e.key === 'Escape') setQuery('');
  };

  const ticket = <PosTicket heightClass="lg:min-h-0" cart={cart} products={products} total={total} count={count} busy={busy} onStep={step} onSetQty={setQty} onRemove={remove} onPay={() => { setPayError(''); setPaying(true); }} onCancel={cancelSale} t={t} />;

  const repeatSale = (sale: { lines: { product_id: string; qty: number }[] }) => {
    const applyRepeat = () => {
      const result = rebuildCart(sale, products, qty, belowZero);
      setCart(result.cart); setDone(null); setReceiptOpen(false); setTab('sell'); setDrawer(false); setMsg('');
      const names = repeatChangeNames(result.changes, products);
      const adjusted = names.adjusted.length ? t(`Ajustés : ${names.adjusted.join(', ')}.`, `Adjusted: ${names.adjusted.join(', ')}.`) : '';
      const removed = names.removed.length ? t(`Retirés : ${names.removed.join(', ')}.`, `Removed: ${names.removed.join(', ')}.`) : '';
      const text = result.cart.length
        ? t('Panier repris. Vérifiez-le avant d’encaisser.', 'Cart restored. Check it before charging.')
        : t('Aucun article n’a pu être repris : les produits ont changé ou sont épuisés.', 'No item could be restored: products changed or are out of stock.');
      showToast([text, adjusted, removed].filter(Boolean).join(' '), result.cart.length ? 'success' : 'error');
    };
    if (!cart.length) { applyRepeat(); return; }
    askConfirm({
      title: t('Remplacer le ticket en cours ?', 'Replace the current ticket?'),
      message: t('Le ticket actuel sera remplacé par cette vente. Rien ne sera encaissé automatiquement.', 'The current ticket will be replaced by this sale. Nothing will be charged automatically.'),
      confirmLabel: t('Remplacer le ticket', 'Replace ticket'),
      onConfirm: applyRepeat,
    });
  };

  const searchBox = (
          <div className="relative flex-1 min-w-0" data-pos-search>
            <Search className="w-5 h-5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input ref={searchRef} autoFocus={finePointer()} value={query} onChange={e => { setQuery(e.target.value); setMsg(''); }} onKeyDown={onSearchKey} placeholder={t('Nom ou code du produit…', 'Product name or code…')} aria-label={t('Chercher un produit par nom ou par code', 'Search a product by name or code')} autoComplete="off" className="w-full min-h-[48px] rounded-xl border border-slate-600 bg-slate-900/60 pl-11 pr-11 text-lg text-white" />
            {query && <button type="button" onClick={() => { setQuery(''); focusSearch(); }} aria-label={t('Vider la recherche', 'Clear search')} className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-300"><X className="w-5 h-5" /></button>}
          </div>
  );
  const topBar = (withSearch: boolean) => (
    <PosTopBar t={t} stickyClass="sticky top-0" menu={menu} settings={menu ? undefined : <PosSettingsButton t={t} theme={theme} onToggleTheme={toggleTheme} view={products.length > 1 ? { sort, onSort: setSort, cols, onCols: setCols } : undefined} help={t('Tapez le nom du produit, touchez-le, encaissez en espèces. Le stock et l\'argent se mettent à jour tout seuls.', 'Type the product name, tap it, take cash. Stock and money update by themselves.')} />} calcOpen={calcOpen} onCalc={() => { setCalcOpen(v => (tab === 'sell' ? !v : true)); setTab('sell'); }}
      search={withSearch ? searchBox : undefined}
      onPlan={zoneBarOn ? () => setPlanOpen(true) : undefined}
      chips={spaces.length > 1 ? <div className="shrink-0 flex items-center gap-1.5" role="group" aria-label={t('Stockage qui vend', 'Selling storage')}>{spaces.map(s => <button key={s.id} type="button" aria-pressed={current.id === s.id} disabled={cart.length > 0 && current.id !== s.id} title={cart.length > 0 ? t('Videz le ticket pour changer de stockage', 'Empty the ticket to change storage') : undefined} onClick={() => pickSpace(s.id)} className={`min-h-[40px] px-3 shrink-0 rounded-xl text-sm font-semibold border disabled:opacity-40 ${current.id === s.id ? 'bg-sky-700 border-sky-500 text-white' : 'bg-slate-900/60 border-slate-700 text-slate-300'}`}>{s.name}</button>)}</div> : undefined}
      view={withSearch && products.length > 1 ? { sort, onSort: setSort, cols, onCols: setCols } : undefined}
      tabs={[{ id: 'sell', label: `${t('Vente', 'Sale')}${cart.length > 0 ? ` (${num(count)})` : ''}` }, { id: 'sales', label: t('Ventes', 'Sales') }, ...(posSet.client_link === true ? [{ id: 'credits', label: t('Crédits', 'Credits') }] : [])]}
      tab={tab} onTab={id => setTab(id as typeof tab)} tabsExtra={{ 'data-pos-tabs-3': posSet.client_link === true ? 'yes' : 'no' }} />
  );

  return (
    <div className="space-y-3 max-w-3xl lg:max-w-none lg:px-4 mx-auto pb-24 lg:pb-4" {...(l === 'en' ? { 'data-notranslate': '' } : {})} data-pos-page>
      <h1 className="sr-only">{t('Caisse', 'Cash register')}</h1>
      {tab !== 'sell' && topBar(false)}
      {tab === 'credits' && posSet.client_link === true ? <PosCredits t={t} /> : tab === 'sales' ? <PosSales t={t} lang={l} onRepeat={repeatSale} /> : (
      <>
      {done && (
        <div role="status" className="bg-emerald-900/30 border border-emerald-500 rounded-xl p-3 flex items-start gap-2" data-pos-done>
          <CheckCircle2 className="w-6 h-6 text-emerald-300 shrink-0" aria-hidden="true" />
          <div className="flex-1 text-sm text-white"><b>{t('Vente', 'Sale')} {done.no}</b> {t('enregistrée', 'saved')} · {formatCurrencyAr(done.total)}{done.discount > 0 ? ` (${t('remise', 'discount')} −${formatCurrencyAr(done.discount)})` : ''} · {done.credit ? <b data-pos-done-credit>{t('À crédit', 'On credit')} · {db.getClients().find(c => c.id === done.credit)?.name || t('Client supprimé', 'Deleted client')}</b> : <b>{t('À rendre', 'Change')} {formatCurrencyAr(done.change)}</b>}<PosUndoLast done={done} t={t} /><button type="button" onClick={() => repeatSale(listSales(db.getStockMoves()).find(s => s.no === done.no) || { lines: [] })} data-pos-repeat className="mt-2 min-h-[44px] px-3 rounded-lg border border-sky-400 text-sky-100 text-sm font-bold inline-flex items-center">{t('Refaire la même vente', 'Repeat this sale')}</button></div>
          {posSet.receipt && <button type="button" onClick={() => setReceiptOpen(true)} data-pos-receipt-open className="min-h-[44px] px-3 rounded-lg border border-emerald-400 text-emerald-100 text-sm font-bold cursor-pointer">{t('Ticket', 'Receipt')}</button>}
          <button type="button" onClick={() => { setDone(null); setReceiptOpen(false); }} aria-label={t('Fermer', 'Close')} className="min-h-[44px] min-w-[44px] -mt-2 -mr-2 flex items-center justify-center text-slate-300"><X className="w-5 h-5" /></button>
        </div>
      )}

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-4 lg:items-stretch lg:overflow-hidden lg:h-[calc(100svh-3rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))]" data-pos-split>
        <section className="space-y-3 min-w-0 lg:h-full lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain">
          {topBar(true)}
          <ShopBanner name={banner.name} photo={banner.photo} />
          {blockedView && <p role="status" className="text-sm text-amber-300" data-pos-zone-blocked>{t('Zone bloquée : ses produits ne se vendent pas.', 'Blocked zone: its products cannot be sold.')}</p>}
          {msg && <p role="alert" className="text-sm text-amber-300">{msg}</p>}
          <div className="touch-pan-y min-h-[40vh]" data-pos-zone-area {...(zoneBarOn && !searching ? swipe : {})}>
          {products.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">{t('Aucun produit dans ce stockage. Ajoutez-en dans Stockage > Produits.', 'No product in this storage. Add some in Storage > Products.')}</p>
          ) : hits.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">{t('Aucun produit ne correspond.', 'No product matches.')}</p>
          ) : (
            <>
              {hits.every(h => h.fuzzy) && <p role="status" className="text-xs text-amber-300 pb-2" data-pos-fuzzy-note>{t('Résultats proches de votre recherche (faute de frappe ?). Touchez le bon produit.', 'Results close to your search (typo?). Tap the right product.')}</p>}
            <div className={`${gridClass(cols)}${blockedView ? ' opacity-60' : ''}`} data-pos-grid>
              {/* Ancienne forme conservée dans le contrôle de compatibilité : onToggleFavorite={() => db.setProductFavorite(h.product.id, h.product.favorite !== true)} */}
              {hits.map(h => <PosProductCard key={h.product.id} dense={densityOf(cols)} product={h.product} qty={h.qty} inCart={inCart(h.product.id)} onAdd={() => add(h.product.id)} onHold={() => { if (!isBlockedProduct(grid, h.product)) setHoldId(h.product.id); }} place={zoneBarOn && (searching || view === FAV_VIEW) ? zoneNameOf(grid, h.product) : undefined} t={t} belowZero={belowZero} best={bestKind(best, h.product.id)} onToggleFavorite={() => { if (favoriteSaving !== h.product.id) void toggleFavorite(h.product.id, h.product.favorite !== true); }} />)}
            </div>
            </>
          )}
          </div>
        </section>
        <aside className="hidden lg:flex lg:flex-col lg:min-h-0" data-pos-aside>{ticket}</aside>
      </div>

      {/* Téléphone : total toujours visible et gros bouton « Encaisser » ; toucher la barre ouvre le ticket complet */}
      {cart.length > 0 && (
        <div className="lg:hidden fixed left-0 right-0 z-20 bottom-[var(--bnh,0px)] bg-[#0f1e3a] border-t border-slate-600 p-2 flex items-center gap-2" style={{ paddingBottom: 'calc(0.5rem + env(safe-area-inset-bottom))' }} data-pos-bar>
          <button type="button" onClick={() => setDrawer(true)} className="flex-1 min-w-0 min-h-[60px] portrait:min-h-[68px] text-left px-2 rounded-lg" aria-label={t('Ouvrir le ticket', 'Open the ticket')}>
            <div className="text-[11px] text-slate-300">{num(count)} {count > 1 ? t('articles', 'items') : t('article', 'item')} · {t('voir le ticket', 'view ticket')}</div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-300">{t('Total à payer', 'Total to pay')}</div>
            <div className="text-xl portrait:text-3xl leading-none font-extrabold text-white whitespace-nowrap">{formatCurrencyAr(total)}</div>
          </button>
          <button type="button" disabled={busy} onClick={() => { setPayError(''); setPaying(true); }} className="min-h-[52px] px-5 rounded-xl bg-emerald-600 text-white text-base font-bold active:scale-95">{t('Encaisser', 'Charge')}</button>
        </div>
      )}
      {drawer && (
        <div className="lg:hidden fixed inset-0 z-[90] bg-black/70 flex items-end" role="dialog" aria-modal="true" aria-label={t('Ticket', 'Ticket')} onClick={() => setDrawer(false)}>
          <div className="w-full max-h-[92svh] overflow-hidden rounded-t-2xl bg-[#0b1220] px-2 pt-2 pb-0" onClick={e => e.stopPropagation()}>
            <button type="button" onClick={() => setDrawer(false)} className="w-full min-h-[44px] shrink-0 text-sm text-slate-300">{t('Fermer le ticket', 'Close ticket')}</button>
            <div>{React.cloneElement(ticket, { compact: true })}</div>
          </div>
        </div>
      )}
      {calcOpen && !paying && (
        <PosFloatingPanel
          title={t('Calculatrice', 'Calculator')} icon={<Calculator className="w-4 h-4" aria-hidden="true" />}
          onClose={() => setCalcOpen(false)} closeLabel={t('Masquer la calculatrice', 'Hide calculator')}
          moveLabel={t('Déplacer la calculatrice (glisser avec le doigt ou la souris, ou flèches du clavier)', 'Move the calculator (drag with finger or mouse, or keyboard arrows)')}
          resetLabel={t('Remettre la calculatrice à sa place', 'Put the calculator back in place')}
          actions={<PosCalcHistory t={t} />} extra={{ 'data-pos-calc-panel': true }}
        >
          <PosCalculator t={t} history={false} />
        </PosFloatingPanel>
      )}
      {receiptOpen && done && (() => {
        const sale = listSales(db.getStockMoves()).find(x => x.no === done.no);
        if (!sale) return null;
        const id = readCompany(db.getSettings().company).identity;
        const shop = { name: id.name, address: id.address, phone: id.phone, tax_id: readCompany(db.getSettings().company).legal.tax_id };
        return <PosReceiptSheet receipt={buildReceipt(sale, db.getProducts(), shop, t('Produit supprimé', 'Deleted product'), done.credit ? undefined : { received: done.received, change: done.change }, done.pay, done.credit ? { client: db.getClients().find(c => c.id === done.credit)?.name || '', balance: db.getCreditSales().find(c => c.no === done.no)?.balance ?? done.total } : undefined)} lang={l} onClose={() => setReceiptOpen(false)} t={t} />;
      })()}
      {holdId && products.find(p => p.id === holdId) && <PosHoldQuantity product={products.find(p => p.id === holdId)!} stock={qty.get(holdId) ?? 0} inCart={inCart(holdId)} onStep={d => step(holdId, d)} onSetQty={v => setQty(holdId, v)} onRemove={() => remove(holdId)} onRename={name => db.renameProduct(holdId, name).success} onClose={() => setHoldId(null)} t={t} />}
      <PosFlash t={t} />
      {planOpen && <div className="fixed inset-0 z-50 bg-slate-950 overflow-y-auto p-4" role="dialog" aria-label={t('Plan des zones', 'Zone plan')} data-pos-zone-plan-sheet>
        <div className="max-w-3xl mx-auto space-y-3">
          <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-bold text-white">{t('Plan des zones', 'Zone plan')}</h2><button type="button" onClick={() => setPlanOpen(false)} className="min-h-[44px] px-4 rounded-xl border border-slate-600 text-slate-100 font-semibold">{t('Fermer', 'Close')}</button></div>
          <PosZonePlanEditor storageId={current.id} storageName={current.name} products={products} t={t} onOpenZone={id => { setPlanOpen(false); setQuery(''); setZoneView(id); }} onAssigned={() => { void db.refreshNow(); }} />
        </div>
      </div>}
      {paying && <PosPaySheet upPct={posSet.price_up === true ? (posSet.price_up_max_pct ?? DEFAULT_UP_PCT) : undefined} lines={cart.flatMap(l => { const pr = products.find(x => x.id === l.product_id); return pr ? [{ product_id: l.product_id, name: pr.name, qty: l.qty, price: pr.sell_price_ar }] : []; })} methods={posSet.payments === true} creditOn={posSet.client_link === true} clients={db.getClients().filter(c => c.active !== false).sort((a, b) => a.name.localeCompare(b.name))} discountOn={posSet.discounts === true} maxPct={posSet.discount_free === true ? 100 : (posSet.discount_max_pct ?? DEFAULT_MAX_PCT)} round50={posSet.round_50 === true} total={total} busy={busy} error={payError} onClose={() => setPaying(false)} onConfirm={confirmSale} t={t} />}
      </>
      )}
    </div>
  );
};
