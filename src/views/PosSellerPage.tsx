// Caisse du VENDEUR (C8, côté site) : un opérateur ou chef d'équipe que le responsable a autorisé (« Peut vendre ») cherche un produit, le touche, encaisse en espèces.
// Utilisé par : App.tsx (page « pos » du vendeur). Plan : TODO_CAISSE.md (C8). Contrôlé par : npm run check:pos-seller.
// Différences avec la Caisse du responsable (views/admin/PosPage.tsx) : le vendeur ne reçoit JAMAIS la copie locale des produits, du stock ni de l'argent.
// Les produits (sans prix d'achat) et leur stock viennent du serveur (`pos-products`), la vente part au serveur (`pos-sale`, qui recalcule prix, total, monnaie, date et numéro),
// et « Mes ventes » liste ses ventes d'aujourd'hui (`pos-sales`). SANS RÉSEAU (C14) : la vente est gardée sur l'appareil (file, utils/useSellerOffline.ts) avec son identifiant et l'heure, puis part toute seule au retour du réseau ;
// le serveur ne l'écrit qu'UNE fois. La liste des produits vient alors de l'appareil, le stock affiché = dernier stock connu − ventes en attente. Ce que le serveur refuse va dans « À revoir ». La page ne touche jamais le stockage local.
// Les règles sont dans utils/posSeller.ts et utils/pos.ts ; les composants (carte produit, ticket, paiement, calculatrice) sont ceux de la Caisse du responsable. FR/EN avec t(fr, en).
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Calculator, LayoutGrid, LogOut, Plus, Receipt, RefreshCw, Search, Settings, ShoppingCart, X } from 'lucide-react';
import { SideMenu, SideMenuButton, type SideItem } from '../components/SideMenu';
import { db } from '../db/store';
import { applyUpdate, hasUpdatePending, onUpdateAvailable } from '../utils/updateWatcher';
import { useApp } from '../context/AppContext';
import { askConfirm } from '../components/ConfirmModal';
import { showToast } from '../components/ToastHost';
import { PosProductCard } from '../components/pos/PosProductCard';
import { PosHoldQuantity } from '../components/pos/PosHoldQuantity';
import { PosSettingsButton, PosTopBar } from '../components/pos/PosTopBar';
import { PosSettingsAction, PosSettingsPage, PosSettingsSection, type PosSettingsTab } from '../components/pos/PosSettingsPage';
import { type PosSort, type PosSortKey } from '../utils/posSort';
import { densityOf, gridClass, type PosCols } from '../utils/posCols';
import { loadPosCols, loadPosSort, loadPosSpace, savePosCols, savePosSort, savePosSpace } from '../utils/posDevice'; // réglages d'affichage seulement ; jamais de stockage local dans cette page
import { PosTicket } from '../components/pos/PosTicket';
import { PosPaySheet } from '../components/pos/PosPaySheet';
import { computeDiscount, type DiscountInput } from '../utils/posDiscount';
import { PosCalculator } from '../components/pos/PosCalculator';
import { calcSession } from '../utils/posCalcSession';
import { PosSellerSales } from '../components/pos/PosSellerSales';
import { PosSellerReturnSheet } from '../components/pos/PosSellerReturnSheet';
import { PosSellerAddProduct } from '../components/pos/PosSellerAddProduct';
import { DEFAULT_RETURN_RULE, type ReturnRule } from '../utils/posSellerReturn';
import { PosSellerDone } from '../components/pos/PosSellerDone';
import { PosFloatingPanel } from '../components/pos/PosFloatingPanel';
import { PosCalcHistory } from '../components/pos/PosCalcHistory';
import { PosSoundToggle } from '../components/pos/PosSoundToggle';
import { PosFlash } from '../components/pos/PosFlash';
import { posSaleFail, posSaleOk } from '../utils/posFeedback';
import { StockPlan } from '../components/pos/StockPlan';
import { useZoneGrid } from '../utils/useZoneGrid';
import { PosZoneBar } from '../components/pos/PosZoneBar';
import { PosZonePlanEditor } from '../components/pos/PosZonePlanEditor';
import { useSwipe } from '../utils/useSwipe';
import { FAV_VIEW, isBlockedProduct, productsInView, resolveView, showZoneBar, stepView, viewItems, zoneNameOf } from '../utils/zoneView';
import { HOME_ID, zoneById } from '../utils/zonePlan';
import { useStockPlan } from '../utils/useStockPlan'; // le plan du stock est partagé par le serveur ; ce hook en garde une copie sur l'appareil (la page ne touche jamais le stockage local)
import { locate, placeText } from '../utils/stockPlan';
import { cartAdd, cartCount, cartRemove, cartSetQty, cartStep, cartTotal, createSaleLock, searchProducts, stockProblems, type Cart } from '../utils/pos';
import { cleanSellerProducts, createSaleIdKeeper, sellerAsProducts, sellerErrorText, sellerReceiptText, sellerInSpace, sellerQty, sellerSpaces, type SellerProduct, type SellerSale } from '../utils/posSeller';
import { rebuildCart, repeatChangeNames } from '../utils/posRepeat';
import { daysLeft, madaDate, makePending, pendingAsSales, pendingBody, stockAfterPending, type PendingSale } from '../utils/posSellerOffline';
import { useSellerOffline } from '../utils/useSellerOffline'; // la file des ventes sans réseau (gardée sur l'appareil par ce hook)
import { PosSellerOfflineBar } from '../components/pos/PosSellerOfflineBar';
import { formatCurrencyAr } from '../utils/formatUtils';
import { tap } from '../utils/haptic';

const num = (n: number): string => String(Math.round(n * 100) / 100).replace('.', ',');
/** Pointeur fin (souris, trackpad) : seulement là on met le curseur dans la recherche ; sur tablette ou téléphone le clavier à l'écran cacherait les produits. */
/** Écran large (tablette en paysage, ordinateur) : la colonne de droite existe. */
const useWide = (): boolean => useSyncExternalStore(cb => { try { const m = window.matchMedia('(min-width: 1024px)'); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); } catch { return () => {}; } }, () => { try { return window.matchMedia('(min-width: 1024px)').matches; } catch { return false; } }, () => false);
const finePointer = (): boolean => { try { return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(pointer: fine)').matches; } catch { return false; } };
interface Done { no: string; total: number; change: number; count: number; lines: { product_id: string; name: string; qty: number; price: number }[]; pending?: boolean }

/** `fullscreen` : page du rôle Vendeur (views/SellerApp.tsx) : le nom de la personne et un bouton « Déconnexion » sont dans la page elle-même (il n'y a ni en-tête ni menu). */
export const PosSellerPage: React.FC<{ fullscreen?: boolean; userName?: string; onLogout?: () => void }> = ({ fullscreen = false, userName = '', onLogout }) => {
  const { lang, theme, toggleTheme } = useApp();
  const l = lang === 'en' ? 'en' : 'fr';
  const t = (fr: string, en: string) => (l === 'en' ? en : fr);
  const [serverList, setList] = useState<SellerProduct[]>(() => cleanSellerProducts([]));
  const [netDown, setNetDown] = useState(false); // le dernier appel au serveur n'a pas abouti (pas de réseau, serveur en panne)
  const [cachedAt, setCachedAt] = useState(''); // la liste des produits vient de l'appareil (date de sa dernière lecture au serveur)
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  // Tri et colonnes de la grille (C13 / P1, P2, P5) : mêmes règles et même réglage sur l'appareil que la Caisse du responsable. Le vendeur n'a PAS les chiffres de vente : pas de « Plus vendus ».
  const noSold = (s: PosSort): PosSort => s.filter(x => x.key !== 'week' && x.key !== 'month');
  const [sort, setSortState] = useState<PosSort>(() => noSold(loadPosSort()));
  const setSort = (s: PosSort) => { const c = noSold(s); setSortState(c); savePosSort(c); };
  const [cols, setColsState] = useState<PosCols>(() => loadPosCols());
  const setCols = (c: PosCols) => { setColsState(c); savePosCols(c); };
  const [cart, setCart] = useState<Cart>([]);
  const [paying, setPaying] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false); // plein écran : menu latéral (bouton trois barres)
  const [settingsOpen, setSettingsOpen] = useState(false); // plein écran : page Réglages ouverte depuis le menu
  const [busy, setBusy] = useState(false);
  const [payError, setPayError] = useState('');
  useEffect(() => { if (payError) posSaleFail(); }, [payError]); // vente refusée : tremblement rouge + son grave
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState<Done | null>(null);
  const [tab, setTab] = useState<'sell' | 'sales'>('sell');
  const [sales, setSales] = useState<SellerSale[]>([]);
  const [salesState, setSalesState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [calcOpen, setCalcOpen] = useState(false);
  const [discountCfg, setDiscountCfg] = useState<{ on: boolean; max_pct: number; up_max_pct?: number }>({ on: false, max_pct: 20 }); // donné par le serveur avec la liste des produits : remise permise ou non, et plafond en %
  const [holdId, setHoldId] = useState<string | null>(null);
  const wide = useWide();
  const [chipsHost, setChipsHost] = useState<HTMLElement | null>(null); // colonne de droite : quand le plan est ouvert, les produits à ranger y remplacent le ticket
  const [returnRule, setReturnRule] = useState<ReturnRule>(DEFAULT_RETURN_RULE); // donné par le serveur avec la liste des produits : retours et échanges permis ou non, plafond en Ar, durée en heures
  const [retSheet, setRetSheet] = useState<{ sale: SellerSale; mode: 'return' | 'exchange' } | null>(null);
  const [planOpen, setPlanOpen] = useState(false); // plan du stock (étages, cubes) ouvert au-dessus des produits
  const updateReady = useSyncExternalStore(onUpdateAvailable, hasUpdatePending, () => false); // le vendeur n'a pas d'en-tête : le bouton « Mettre à jour » est dans la page
  useEffect(() => () => calcSession.reset(), []); // quitter la Caisse remet la calculatrice à 0 ; son état vit hors de la page (utils/posCalcSession.ts) : appuyer sur une touche ne redessine plus la page
  const searchRef = useRef<HTMLInputElement>(null);
  const lock = useMemo(() => createSaleLock(), []);
  const keeper = useMemo(() => createSaleIdKeeper(), []);
  // Sans réseau (C14) : file des ventes gardée sur l'appareil ; envoi tout seul au retour du réseau.
  const afterFlush = useRef<() => void>(() => undefined);
  const sendPending = useCallback((s: PendingSale) => db.posSellerSendBody(pendingBody(s)), []);
  const off = useSellerOffline(db.getCurrentUser()?.id ?? '', sendPending, () => afterFlush.current());
  const list = useMemo(() => stockAfterPending(serverList, off.box.pending), [serverList, off.box.pending]); // stock affiché = dernier stock connu − ventes en attente

  // Un seul stockage vend à la fois (comme la Caisse du responsable) : liste, recherche, stock et ticket ne montrent que ce stockage.
  const [spaceId, setSpaceId] = useState<string>(() => loadPosSpace());
  const [spaceNames, setSpaceNames] = useState<Record<string, string>>({}); // vrais noms des stockages, donnés par le serveur avec la liste des produits
  const [mySpace, setMySpace] = useState<string | null>(null); // stockage fixé par le responsable : le vendeur ne le change pas seul, il peut le DEMANDER
  const [spaceReq, setSpaceReq] = useState<{ to: string; at: string } | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const [askMsg, setAskMsg] = useState('');
  const [askBusy, setAskBusy] = useState(false);
  const [canAdd, setCanAdd] = useState(false); // le responsable autorise ce vendeur à ajouter des produits
  const [addOpen, setAddOpen] = useState(false);
  const spaces = useMemo(() => sellerSpaces(list, spaceNames), [list, spaceNames]);
  const current = spaces.find(s => s.id === (mySpace ?? spaceId)) ?? spaces[0]; // inconnu ou disparu = le premier
  const shown = useMemo(() => (current ? sellerInSpace(list, current.id) : list), [list, current]);
  const pickSpace = (id: string) => { if (cart.length > 0 || !current || id === current.id) return; setSpaceId(id); savePosSpace(id); setQuery(''); setZoneView(HOME_ID); };
  const products = useMemo(() => sellerAsProducts(shown), [shown]);
  const qty = useMemo(() => sellerQty(shown), [shown]);
  const grid = useZoneGrid(current?.id); // zones du stockage (copie gardée sur l'appareil) ; « Accueil » seule = la page reste comme avant
  const [zoneView, setZoneView] = useState<string>(HOME_ID); // zone affichée (ou « Favoris »)
  const view = resolveView(grid, zoneView);
  const zoneBarOn = showZoneBar(grid);
  const searching = query.trim() !== '';
  const zoneProducts = useMemo(() => (zoneBarOn ? productsInView(grid, view, products, searching) : products), [zoneBarOn, grid, view, products, searching]); // en recherche : tous les produits, toutes zones
  const hits = useMemo(() => searchProducts(zoneProducts, qty, query, 60, sort), [zoneProducts, qty, query, sort]);
  const swipe = useSwipe(dir => setZoneView(stepView(grid, view, dir === 'left' ? 1 : -1))); // glisser à gauche = zone suivante, à droite = précédente
  const blockedView = zoneBarOn && !searching && view !== FAV_VIEW && zoneById(grid, view)?.status === 'blocked';
  const sp = useStockPlan(current?.id ?? '', planOpen); const plan = sp.plan; // plan partagé par le serveur ; copie sur l'appareil par le hook
  const planProducts = useMemo(() => products.map(p => ({ id: p.id, name: p.name })), [products]);
  const litIds = useMemo(() => new Set(query.trim() ? hits.filter(h => !h.fuzzy).map(h => h.product.id) : []), [hits, query]); // les cubes des produits trouvés s'allument
  const total = cartTotal(cart, products);
  const count = cartCount(cart);
  const inCart = (id: string): number => cart.find(x => x.product_id === id)?.qty ?? 0;
  const focusSearch = () => { if (!finePointer()) return; try { searchRef.current?.focus(); } catch { /* ignore */ } };

  const loadProducts = useCallback(async () => {
    setLoading(true);
    const r = await db.posSellerProducts();
    if (r.ok) { setList(r.products); setLoadError(''); setNetDown(false); setCachedAt(''); if (r.discount) setDiscountCfg(r.discount); if (r.returns) setReturnRule(r.returns); if (r.spaces) setSpaceNames(r.spaces); setMySpace(r.mySpace ?? null); setSpaceReq(r.spaceRequest ?? null); setCanAdd(r.canAdd === true); off.cacheProducts(r.products, r.discount, r.spaces, r.mySpace); }
    else if ((r.status === 0 || r.status >= 500) && off.cachedProducts()?.list.length) { const c = off.cachedProducts()!; setNetDown(true); setList(c.list); if (c.discount) setDiscountCfg(c.discount); if (c.spaces) setSpaceNames(c.spaces); setMySpace(c.my_space ?? null); setCachedAt(c.at); setLoadError(''); } // sans réseau : la dernière liste connue, avec le réglage des remises connu (C14)
    else setLoadError(r.status === 0 ? t('Pas de réseau : la liste des produits n\'a pas pu être chargée. Connectez-vous une fois pour la garder sur cet appareil.', 'No network: the product list could not be loaded. Connect once to keep it on this device.') : r.status === 403 ? t('Vous n\'avez pas (ou plus) le droit de vendre. Prévenez le responsable.', 'You are not (or no longer) allowed to sell. Tell the manager.') : t('La liste des produits n\'a pas pu être chargée.', 'The product list could not be loaded.'));
    setLoading(false);
  }, [l, off.cacheProducts, off.cachedProducts]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadSales = useCallback(async () => {
    setSalesState('loading');
    const r = await db.posSellerSales();
    if (r.ok) { setSales(r.sales); setSalesState('idle'); setNetDown(false); } else { setSalesState('error'); if (r.status === 0) setNetDown(true); }
  }, []);
  afterFlush.current = () => { void loadProducts(); void loadSales(); }; // des ventes en attente viennent de partir : le stock et « Mes ventes » changent
  const allSales = useMemo(() => [...pendingAsSales(off.box.pending, madaDate(new Date().toISOString())), ...sales], [off.box.pending, sales]); // « Mes ventes » : celles en attente d'abord
  useEffect(() => { void loadProducts(); }, [loadProducts]);
  useEffect(() => { if (tab === 'sales') void loadSales(); }, [tab, loadSales]);

  /** Applique un changement de panier seulement si la quantité est valable ET que le stock suffit. Sinon : message, panier inchangé. */
  const apply = (r: ReturnType<typeof cartAdd>, name: string): boolean => {
    if (!r.ok) { setMsg(t(`Quantité refusée pour « ${name} ».`, `Quantity refused for “${name}”.`)); return false; }
    const bad = stockProblems(r.cart, qty)[0];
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

  const confirmSale = async (received: string, dIn?: DiscountInput) => {
    if (!lock.take()) return; // double toucher : une seule vente
    setBusy(true); setPayError('');
    try {
      const dr = computeDiscount(total, dIn, { enabled: discountCfg.on, maxPct: discountCfg.max_pct, round50: false }); // remise du vendeur : seulement vers le bas, avec le plafond ; le serveur revérifie
      if (!dr.ok) { setPayError(sellerErrorText('discount', 400, [], t)); return; }
      const id = keeper.idFor(cart, received, dr.discount, dIn?.paid); // même ticket + même montant = même identifiant : une vente renvoyée après une coupure ne s'écrit qu'une fois
      const r = typeof navigator !== 'undefined' && navigator.onLine === false ? { ok: false, status: 0 } as Awaited<ReturnType<typeof db.posSellerSale>> : await db.posSellerSale(id, cart, products, received, dr.discount, dIn?.paid, discountCfg.up_max_pct); // appareil sans réseau : on ne perd pas de temps à essayer
      if (r.ok && r.sale) {
        setNetDown(false);
        keeper.clear();
        tap('success'); posSaleOk();
        setDone({ no: r.sale.no, total: r.sale.total, change: r.sale.change, count: r.sale.count, lines: r.sale.lines });
        showToast(t(`Vente ${r.sale.no} enregistrée · À rendre ${formatCurrencyAr(r.sale.change)}`, `Sale ${r.sale.no} saved · Change ${formatCurrencyAr(r.sale.change)}`), 'success');
        setCart([]); setPaying(false); setDrawer(false); setQuery(''); setMsg('');
        void loadProducts(); // le stock a changé
        setTimeout(focusSearch, 50);
      } else if (r.status === 0 || r.status >= 500 || r.status === 401) {
        // Pas de réseau, serveur en panne ou session expirée (C14) : la vente est GARDÉE sur l'appareil avec son identifiant, elle partira toute seule ; envoyée deux fois, elle ne s'écrit qu'une fois.
        setNetDown(true);
        const mk = makePending(id, cart, products, received, new Date().toISOString(), dr.discount, dIn?.paid, discountCfg.up_max_pct);
        const q = mk.ok ? off.queueSale(mk.sale) : null;
        if (mk.ok && q === 'ok') {
          keeper.clear(); tap('success'); posSaleOk();
          setDone({ no: mk.sale.no, total: mk.sale.total, change: mk.sale.change, count: mk.sale.count, lines: mk.sale.lines, pending: true });
          showToast(t(`Vente ${mk.sale.no} gardée sur l'appareil · À rendre ${formatCurrencyAr(mk.sale.change)}`, `Sale ${mk.sale.no} kept on this device · Change ${formatCurrencyAr(mk.sale.change)}`), 'success');
          setCart([]); setPaying(false); setDrawer(false); setQuery(''); setMsg('');
          setTimeout(focusSearch, 50);
        } else if (q === 'full') setPayError(t('La file des ventes sans réseau est pleine : la vente n\'est PAS gardée. Attendez le retour du réseau.', 'The offline sales queue is full: the sale is NOT kept. Wait for the network to come back.'));
        else if (q === 'storage') setPayError(t('Pas de réseau et la mémoire de l\'appareil refuse de garder la vente : elle n\'est PAS gardée. Notez-la et réessayez au retour du réseau.', 'No network and the device memory refuses to keep the sale: it is NOT kept. Write it down and retry when the network is back.'));
        else setPayError(sellerErrorText(mk.ok ? r.code : (mk as { error: string }).error, mk.ok ? r.status : 400, [], t));
      } else {
        const names = (r.ids || []).map(pid => products.find(p => p.id === pid)?.name || '');
        setPayError(sellerErrorText(r.code, r.status, names, t));
        if (r.code === 'stock' || r.code === 'product_missing' || r.code === 'price_missing') void loadProducts(); // la liste n'est plus à jour : on la recharge, le ticket reste
      }
    } finally { lock.release(); setBusy(false); }
  };

  const cancelSale = () => askConfirm({
    title: t('Annuler la vente en cours ?', 'Cancel the current sale?'),
    message: t('Le ticket sera vidé. Rien n\'est enregistré.', 'The ticket will be emptied. Nothing is saved.'),
    confirmLabel: t('Vider le ticket', 'Empty the ticket'), danger: true,
    onConfirm: () => { setCart([]); setDrawer(false); setMsg(''); keeper.clear(); focusSearch(); },
  });

  const requestUpdate = () => {
    if (!cart.length) { applyUpdate(); return; }
    askConfirm({
      title: t('Mettre à jour le site ?', 'Update the site?'),
      message: t('Le ticket en cours sera perdu : rien n\'est enregistré.', 'The current ticket will be lost: nothing is saved.'),
      confirmLabel: t('Mettre à jour', 'Update'), danger: true, onConfirm: () => applyUpdate(),
    });
  };

  const requestLogout = () => askConfirm({
    title: t('Se déconnecter ?', 'Log out?'),
    message: [cart.length ? t('Le ticket en cours sera perdu : rien n\'est enregistré.', 'The current ticket will be lost: nothing is saved.') : t('Vous devrez vous reconnecter avec votre pseudo et votre mot de passe (il faut du réseau).', 'You will need to sign in again with your username and password (a network is needed).'),
      off.box.pending.length ? t(`${off.box.pending.length} vente(s) pas encore envoyée(s) restent sur cet appareil : elles partiront quand vous vous reconnecterez avec le même compte.`, `${off.box.pending.length} sale(s) not yet sent stay on this device: they will be sent when you sign in again with the same account.`) : ''].filter(Boolean).join(' '),
    confirmLabel: t('Se déconnecter', 'Log out'), danger: cart.length > 0 || off.box.pending.length > 0,
    onConfirm: () => { onLogout?.(); },
  });

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { if (!query.trim()) return; /* recherche vide : rien n'est ajouté (avec un tri choisi, le « premier » produit serait arbitraire) */ /* « Entrée » n'ajoute JAMAIS un résultat approximatif (faute de frappe) : on le propose, la personne touche la carte */ const first = hits.find(h => !h.empty && !h.fuzzy); if (first) { add(first.product.id); setQuery(''); } else if (hits.some(h => h.fuzzy && !h.empty)) setMsg(t('Pas de produit exact : touchez le produit proposé.', 'No exact product: tap the suggested one.')); else if (query.trim()) setMsg(t('Aucun produit disponible pour cette recherche.', 'No available product for this search.')); }
    else if (e.key === 'Escape') setQuery('');
  };

  const ticket = <PosTicket heightClass={fullscreen ? 'lg:min-h-0' : 'lg:h-[calc(100svh-var(--hdr,65px)-0.5rem)]'} cart={cart} products={products} total={total} count={count} busy={busy} onStep={step} onSetQty={setQty} onRemove={remove} onPay={() => { setPayError(''); setPaying(true); }} onCancel={cancelSale} t={t} />;
  const repeatSale = (sale: { lines: { product_id: string; qty: number }[] }) => {
    const applyRepeat = () => {
      const result = rebuildCart(sale, products, qty, false);
      setCart(result.cart); setDone(null); setTab('sell'); setDrawer(false); setMsg('');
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
  /** Reçu en texte : feuille de partage du téléphone si elle existe, sinon copie dans le presse-papiers. Rien n'est écrit ailleurs. */
  const shareReceipt = async (sale: { no: string; total: number; change: number; lines: { product_id: string; name: string; qty: number; price: number }[] }) => {
    const text = sellerReceiptText(sale, userName, t, formatCurrencyAr);
    try {
      const nav = navigator as Navigator & { share?: (d: { text: string }) => Promise<void> };
      if (typeof nav.share === 'function') { await nav.share({ text }); return; }
      await navigator.clipboard.writeText(text);
      showToast(t('Reçu copié. Collez-le dans un message.', 'Receipt copied. Paste it in a message.'), 'success');
    } catch (e) {
      if ((e as { name?: string } | null)?.name === 'AbortError') return; // la personne a fermé la feuille de partage
      showToast(t('Le reçu n\'a pas pu être partagé.', 'The receipt could not be shared.'), 'error');
    }
  };
  const searchBox = (
    <div className="relative flex-1 min-w-0" data-pos-search>
                    <Search className="w-5 h-5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input ref={searchRef} autoFocus={finePointer()} value={query} onChange={e => { setQuery(e.target.value); setMsg(''); }} onKeyDown={onSearchKey} placeholder={t('Nom du produit…', 'Product name…')} aria-label={t('Chercher un produit', 'Search a product')} autoComplete="off" className="w-full min-h-[48px] rounded-xl border border-slate-600 bg-slate-900/60 pl-11 pr-11 text-lg text-white" />
                    {query && <button type="button" onClick={() => { setQuery(''); focusSearch(); }} aria-label={t('Vider la recherche', 'Clear search')} className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-300"><X className="w-5 h-5" /></button>}
                  </div>
  );
  const topBar = (withSearch: boolean) => (
    <PosTopBar t={t} stickyClass={fullscreen ? 'sticky top-0' : 'sticky top-[calc(var(--hdr,65px)+0.5rem)]'} calcOpen={calcOpen} onCalc={() => setCalcOpen(v => !v)} menu={fullscreen ? <SideMenuButton onClick={() => setMenuOpen(true)} open={menuOpen} label={t('Ouvrir le menu', 'Open the menu')} /> : undefined}
      settings={fullscreen ? undefined : <>{canAdd && <button type="button" onClick={() => setAddOpen(true)} data-pos-add-top className="shrink-0 min-h-[44px] px-3 rounded-xl bg-emerald-600 text-white text-sm font-bold flex items-center gap-1"><Plus className="w-5 h-5" aria-hidden="true" />{t('Produit', 'Product')}</button>}<PosSettingsButton t={t} theme={theme} onToggleTheme={toggleTheme} view={settingsView} help={helpText} who={fullscreen ? userName : undefined} tabs={settingsTabs} /></>}
      search={withSearch ? searchBox : undefined}
      view={withSearch && shown.length > 1 ? { sort, onSort: setSort, cols, onCols: setCols, hide: ['week', 'month'] } : undefined}
      tabs={fullscreen ? [] : [{ id: 'sell', label: t('Vente', 'Sale') }, { id: 'sales', label: t('Mes ventes', 'My sales') }]} tab={tab} onTab={id => setTab(id as typeof tab)} />
  );

  // Page « Réglages » (engrenage) : tout ce qui ne sert pas à chaque vente
  const settingsView = shown.length > 1 ? { sort, onSort: setSort, cols, onCols: setCols, hide: ['week', 'month'] as PosSortKey[] } : undefined;
  const helpText = t('Tapez le nom du produit, touchez-le, encaissez en espèces. Sans réseau, vous pouvez continuer : les ventes partent toutes seules au retour de la connexion.', 'Type the product name, tap it, take cash. Without a network you can keep going: sales are sent automatically when the connection is back.');
  const settingsTabs = (close: () => void): PosSettingsTab[] => [
    ...((Object.keys(spaceNames).length > 1 || spaces.length > 1) ? [{ id: 'storage', label: t('Stockage', 'Storage'), badge: !!spaceReq, node: (<>
    <PosSettingsSection title={t('Stockage qui vend', 'Selling storage')} data="data-pos-settings-space"><div>
            {mySpace && Object.keys(spaceNames).length > 1 && <div className="mt-1.5 space-y-1.5" data-pos-space-fixed>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-slate-400">{t('Vend sur :', 'Selling from:')}</span>
                <span className="px-3 min-h-[36px] inline-flex items-center rounded-full text-sm font-semibold border bg-sky-700 border-sky-500 text-white max-w-[12rem] truncate" data-pos-space-name>{spaceNames[mySpace] || current?.name || ''}</span>
                {spaceReq ? <span className="text-[11px] text-amber-300" data-pos-space-pending>{t(`Demande envoyée : ${spaceNames[spaceReq.to] || ''} (en attente du responsable)`, `Request sent: ${spaceNames[spaceReq.to] || ''} (waiting for the manager)`)}</span>
                  : <button type="button" onClick={() => { setAskMsg(''); setAskOpen(v => !v); }} aria-expanded={askOpen} className="min-h-[36px] px-3 rounded-full text-xs font-semibold border border-slate-600 text-slate-200" data-pos-space-ask>{t('Demander à changer', 'Ask to change')}</button>}
              </div>
              {askOpen && !spaceReq && <div className="rounded-lg border border-slate-700 bg-slate-900/60 p-2 space-y-1.5" data-pos-space-ask-box>
                <p className="text-[11px] text-slate-300">{t('Choisissez le stockage voulu. Le responsable doit accepter avant que vous puissiez y vendre.', 'Choose the storage you want. The manager must accept before you can sell from it.')}</p>
                {cart.length > 0 && <p className="text-[11px] text-amber-300">{t('Videz le ticket avant de demander.', 'Empty the ticket before asking.')}</p>}
                <div className="flex flex-wrap gap-1.5">{Object.entries(spaceNames).filter(([id]) => id !== mySpace).map(([id, name]) => <button key={id} type="button" disabled={cart.length > 0 || askBusy} onClick={async () => { setAskBusy(true); setAskMsg(''); const r = await db.posSpaceRequest(id); setAskBusy(false); if (r.ok && r.request) { setSpaceReq(r.request); setAskOpen(false); } else setAskMsg(r.status === 0 ? t('Pas de réseau : la demande n\'est pas partie.', 'No network: the request was not sent.') : (r.error || t('Demande impossible.', 'Request failed.'))); }} className="min-h-[40px] px-3 rounded-lg border border-sky-500 text-sky-100 text-sm font-semibold disabled:opacity-40" data-pos-space-ask-opt>{name}</button>)}</div>
                {askMsg && <p className="text-[11px] text-red-300" role="alert">{askMsg}</p>}
              </div>}
            </div>}
            {!mySpace && spaces.length > 1 && <div className="mt-1.5 flex flex-wrap items-center gap-1.5" role="group" aria-label={t('Stockage qui vend', 'Selling storage')} data-pos-space-chips>
              <span className="text-[11px] text-slate-400">{t('Vend sur :', 'Selling from:')}</span>
              {spaces.map(s => <button key={s.id} type="button" aria-pressed={current?.id === s.id} disabled={cart.length > 0 && current?.id !== s.id} onClick={() => pickSpace(s.id)} title={cart.length > 0 && current?.id !== s.id ? t('Videz le ticket pour changer de stockage.', 'Empty the ticket to change storage.') : undefined} className={`min-h-[36px] max-w-[11rem] px-3 rounded-full text-sm font-semibold border truncate disabled:opacity-40 ${current?.id === s.id ? 'bg-sky-700 border-sky-500 text-white' : 'bg-slate-900/60 border-slate-700 text-slate-300'}`} data-pos-space-chip>{s.name}</button>)}
            </div>}
    </div></PosSettingsSection>
    </>) }] : []),
    { id: 'zones', label: t('Zones', 'Zones'), node: <PosZonePlanEditor storageId={current?.id ?? null} storageName={current ? spaceNames[current.id] : undefined} products={products} t={t}
      onOpenZone={id => { close(); setTab('sell'); setPlanOpen(false); setQuery(''); setZoneView(id); }} /> },
    { id: 'products', label: t('Produits', 'Products'), node: (<>
    <PosSettingsSection title={t('Produits et stock', 'Products and stock')}>
      {canAdd && <PosSettingsAction data="data-pos-add-open" onClick={() => { close(); setAddOpen(true); }}><Plus className="w-5 h-5" aria-hidden="true" />{t('Nouveau produit', 'New product')}</PosSettingsAction>}
      <PosSettingsAction data="data-pos-plan-toggle" onClick={() => { close(); setTab('sell'); setPlanOpen(v => !v); }}><LayoutGrid className="w-5 h-5" aria-hidden="true" />{planOpen ? t('Fermer le plan du stock', 'Close the stock plan') : t('Plan du stock', 'Stock plan')}</PosSettingsAction>
      <PosSettingsAction data="data-pos-refresh" disabled={loading || salesState === 'loading'} onClick={() => { void (tab === 'sales' ? loadSales() : loadProducts()); if (tab !== 'sales') sp.retry(); }}><RefreshCw className={`w-5 h-5 ${(loading || salesState === 'loading') ? 'animate-spin' : ''}`} aria-hidden="true" />{t('Actualiser les données', 'Refresh data')}</PosSettingsAction>
    </PosSettingsSection>
    </>) },
  ];

  return (
    <div className="space-y-3 max-w-3xl lg:max-w-none mx-auto pb-24 lg:pb-4" {...(l === 'en' ? { 'data-notranslate': '' } : {})} data-pos-seller-page {...(fullscreen ? { 'data-pos-fullscreen': '' } : {})}>
      <h1 className="sr-only">{t('Caisse', 'Cash register')}</h1>
      {fullscreen && (<>
        <SideMenu open={menuOpen} onClose={() => setMenuOpen(false)} title={userName || t('Caisse', 'Cash register')} closeLabel={t('Fermer le menu', 'Close the menu')} logoutLabel={t('Déconnexion', 'Log out')} onLogout={requestLogout}
          items={[
            { id: 'sell', label: t('Vente', 'Sale'), icon: ShoppingCart, on: tab === 'sell' && !planOpen, onClick: () => { setTab('sell'); setPlanOpen(false); } },
            { id: 'sales', label: t('Mes ventes', 'My sales'), icon: Receipt, on: tab === 'sales', onClick: () => { setTab('sales'); setPlanOpen(false); } },
            { id: 'plan', label: t('Plan du stock', 'Stock plan'), icon: LayoutGrid, on: tab === 'sell' && planOpen, onClick: () => { setTab('sell'); setPlanOpen(true); } },
            ...(canAdd ? [{ id: 'add', label: t('Nouveau produit', 'New product'), icon: Plus, onClick: () => setAddOpen(true) } as SideItem] : []),
            { id: 'settings', label: t('Réglages', 'Settings'), icon: Settings, onClick: () => setSettingsOpen(true) },
          ]} />
        {settingsOpen && <PosSettingsPage t={t} onClose={() => setSettingsOpen(false)} theme={theme} onToggleTheme={toggleTheme} view={settingsView} help={helpText} who={userName} tabs={settingsTabs(() => setSettingsOpen(false))} />}
      </>)}
      {fullscreen && updateReady && <button type="button" onClick={requestUpdate} data-pos-seller-update title={t('Une nouvelle version est prête', 'A new version is ready')} className="w-full min-h-[44px] px-3 rounded-lg border border-blue-400 justify-center bg-blue-600 text-white text-sm font-semibold flex items-center gap-1.5"><RefreshCw className="w-4 h-4" aria-hidden="true" /><span className="hidden sm:inline">{t('Mettre à jour', 'Update')}</span><span className="sm:hidden">{t('Mise à jour', 'Update')}</span></button>}

      <PosSellerOfflineBar down={netDown} cachedAt={cachedAt} pending={off.box.pending} review={off.box.review} flushing={off.flushing} days={s => daysLeft(s, Date.now())} names={s => s.lines.map(x => x.name)}
        onSend={() => void off.flushNow()} onRetry={id => off.retryReviewSale(id)} onShare={s => void shareReceipt(s)} t={t}
        onDrop={id => askConfirm({ title: t('Supprimer cette vente ?', 'Delete this sale?'), message: t('Le serveur ne l\'a pas enregistrée. Une fois supprimée, il n\'en reste plus aucune trace sur cet appareil : copiez le reçu avant si besoin.', 'The server did not save it. Once deleted, no trace remains on this device: copy the receipt first if needed.'), confirmLabel: t('Supprimer', 'Delete'), danger: true, onConfirm: () => off.dropReviewSale(id) })} />

      <PosFlash t={t} />
      {done && tab === 'sell' && <PosSellerDone done={done} onRepeat={() => repeatSale(done)} onShare={() => void shareReceipt(done)} onClose={() => setDone(null)} t={t} />}

      {tab === 'sales' ? (
        <PosSellerSales topBar={topBar(false)} sales={allSales} state={salesState} onReload={() => void loadSales()} onRepeat={repeatSale} onShare={s => void shareReceipt(s)} rule={returnRule} onReturn={(sale, mode) => setRetSheet({ sale, mode })} t={t} />
      ) : (
        <div className={`lg:grid lg:grid-cols-[minmax(0,1fr)_clamp(300px,22vw,360px)] lg:gap-5 ${fullscreen ? 'lg:items-stretch lg:overflow-hidden lg:h-[calc(100svh-3rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))]' : 'items-start'}`} data-pos-seller-split>
          <section className={`space-y-3 min-w-0 ${fullscreen ? 'lg:h-full lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain' : ''}`}>
            {topBar(true)}
            {planOpen && <StockPlan plan={plan} onChange={sp.setPlan} products={planProducts} query={query} litIds={litIds} chipsHost={wide ? chipsHost : null} onClose={() => setPlanOpen(false)} sync={sp.sync} notice={sp.notice} onRetry={sp.retry} onDismissNotice={sp.dismissNotice} t={t} />}
            {!planOpen && (<>
            {zoneBarOn && <PosZoneBar items={viewItems(grid, t('Favoris', 'Favorites'))} value={searching ? '' : view} onChange={id => { setZoneView(id); setQuery(''); }} t={t} />}
            {blockedView && <p role="status" className="text-sm text-amber-300" data-pos-zone-blocked>{t('Zone bloquée : ses produits ne se vendent pas.', 'Blocked zone: its products cannot be sold.')}</p>}
            {msg && <p role="alert" className="text-sm text-amber-300">{msg}</p>}
            {loadError && <p role="alert" className="text-sm text-amber-300" data-pos-seller-error>{loadError}</p>}
            <div className="touch-pan-y min-h-[40vh]" data-pos-zone-area {...(zoneBarOn && !searching ? swipe : {})}>
            {loading && list.length === 0 && !loadError ? (
              <p className="text-sm text-slate-400 py-8 text-center">{t('Chargement des produits…', 'Loading products…')}</p>
            ) : list.length === 0 ? (
              !loadError && <p className="text-sm text-slate-400 py-8 text-center">{t('Aucun produit à vendre pour le moment (il faut un prix de vente). Prévenez le responsable.', 'No product to sell for now (a selling price is needed). Tell the manager.')}</p>
            ) : hits.length === 0 ? (
              <p className="text-sm text-slate-400 py-8 text-center">{zoneBarOn && !searching ? (view === FAV_VIEW ? t('Aucun produit favori.', 'No favorite product.') : t('Cette zone est vide.', 'This zone is empty.')) : t('Aucun produit ne correspond.', 'No product matches.')}</p>
            ) : (
              <>
                {hits.every(h => h.fuzzy) && <p role="status" className="text-xs text-amber-300 pb-2" data-pos-fuzzy-note>{t('Résultats proches de votre recherche (faute de frappe ?). Touchez le bon produit.', 'Results close to your search (typo?). Tap the right product.')}</p>}
              <div className={`${gridClass(cols)}${blockedView ? ' opacity-60' : ''}`} data-pos-grid>
                {hits.map(h => <PosProductCard key={h.product.id} dense={densityOf(cols)} product={h.product} qty={h.qty} inCart={inCart(h.product.id)} onAdd={() => add(h.product.id)} onHold={() => { if (!isBlockedProduct(grid, h.product)) setHoldId(h.product.id); }} place={zoneBarOn && (searching || view === FAV_VIEW) ? zoneNameOf(grid, h.product) : placeText(locate(plan, h.product.id))} t={t} />)}
              </div>
              </>
            )}
            </div>
            </>)}
          </section>
          {planOpen ? <aside ref={setChipsHost} className={`hidden lg:block ${fullscreen ? 'lg:min-h-0 lg:overflow-y-auto' : 'lg:sticky lg:top-2'}`} data-pos-plan-side /> : <aside className={`hidden lg:flex lg:flex-col ${fullscreen ? 'lg:min-h-0' : 'lg:block lg:sticky lg:top-2'}`} data-pos-aside>{ticket}</aside>}
        </div>
      )}

      {cart.length > 0 && tab === 'sell' && !planOpen && (
        <div className="lg:hidden fixed left-0 right-0 z-20 bottom-[var(--bnh,0px)] bg-[#0f1e3a] border-t border-slate-600 p-2 flex items-center gap-2" style={{ paddingBottom: 'calc(0.5rem + env(safe-area-inset-bottom))' }} data-pos-bar>
          <button type="button" onClick={() => setDrawer(true)} className="flex-1 min-w-0 min-h-[60px] portrait:min-h-[68px] text-left px-2 rounded-lg" aria-label={t('Ouvrir le ticket', 'Open the ticket')}>
            <div className="text-[11px] text-slate-300">{num(count)} {count > 1 ? t('articles', 'items') : t('article', 'item')} · {t('voir le ticket', 'view ticket')}</div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-300">{t('Total à payer', 'Total to pay')}</div>
            <div className="text-xl portrait:text-3xl leading-none font-extrabold text-white whitespace-nowrap">{formatCurrencyAr(total)}</div>
          </button>
          <button type="button" disabled={busy} onClick={() => { setPayError(''); setPaying(true); }} className="min-h-[52px] px-5 rounded-xl bg-emerald-600 text-white text-base font-bold active:scale-95">{t('Encaisser', 'Charge')}</button>
        </div>
      )}
      {drawer && tab === 'sell' && !planOpen && (
        <div className="lg:hidden fixed inset-0 z-[90] bg-black/70 flex items-end" role="dialog" aria-modal="true" aria-label={t('Ticket', 'Ticket')} onClick={() => setDrawer(false)}>
          <div className="w-full h-[64svh] max-h-[560px] overflow-hidden flex flex-col rounded-t-2xl bg-[#0b1220] px-2 pt-2 pb-0" onClick={e => e.stopPropagation()}>
            <button type="button" onClick={() => setDrawer(false)} className="w-full min-h-[44px] shrink-0 text-sm text-slate-300">{t('Fermer le ticket', 'Close ticket')}</button>
            <div className="min-h-0 flex-1 flex flex-col">{ticket}</div>
          </div>
        </div>
      )}
      {calcOpen && !paying && (
        <PosFloatingPanel
          title={t('Calculatrice', 'Calculator')} icon={<Calculator className="w-4 h-4" aria-hidden="true" />}
          onClose={() => setCalcOpen(false)} closeLabel={t('Masquer la calculatrice', 'Hide calculator')}
          moveLabel={t('Déplacer la calculatrice (glisser avec le doigt ou la souris, ou flèches du clavier)', 'Move the calculator (drag with finger or mouse, or keyboard arrows)')}
          resetLabel={t('Remettre la calculatrice à sa place', 'Put the calculator back in place')}
          actions={<div className="flex items-center gap-1"><PosSoundToggle t={t} /><PosCalcHistory t={t} /></div>} extra={{ 'data-pos-calc-panel': true }}
        >
          <PosCalculator t={t} history={false} />
        </PosFloatingPanel>
      )}
      {holdId && products.find(p => p.id === holdId) && <PosHoldQuantity product={products.find(p => p.id === holdId)!} stock={qty.get(holdId) ?? 0} inCart={inCart(holdId)} onAdd={value => addHeldQuantity(holdId, value)} onClose={() => setHoldId(null)} t={t} />}
      {paying && <PosPaySheet upPct={discountCfg.up_max_pct} lines={cart.flatMap(l => { const pr = products.find(x => x.id === l.product_id); return pr ? [{ product_id: l.product_id, name: pr.name, qty: l.qty, price: pr.sell_price_ar }] : []; })} total={total} busy={busy} error={payError} onClose={() => setPaying(false)} discountOn={discountCfg.on} maxPct={discountCfg.max_pct} onConfirm={(r, _pay, d) => { void confirmSale(r, d); }} t={t} />}
      {addOpen && canAdd && <PosSellerAddProduct spaceName={mySpace ? spaceNames[mySpace] : undefined} storageId={mySpace} onAdded={() => { void loadProducts(); }} onClose={() => setAddOpen(false)} t={t} />}
      {retSheet && <PosSellerReturnSheet sale={retSheet.sale} mode={retSheet.mode} products={list} rule={returnRule} onClose={() => setRetSheet(null)} onDone={msg => { setRetSheet(null); showToast(msg, 'success'); void loadSales(); void loadProducts(); }} t={t} />}
    </div>
  );
};
