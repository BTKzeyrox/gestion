import { softReload, isPickingFile } from './utils/softReload';
// Coque de l'application : choisit l'écran à afficher selon le rôle (responsable, comptable, chef d'équipe, employé) et la page active.
// Utilisé par : main.tsx.
// Pour modifier : les pages sont chargées à la demande (lazy) en haut du fichier ; ajouter une page = un lazy() puis une branche dans le bloc de pages de son rôle.
import { useBackClose } from './utils/useBackClose';
import { lazyRetry } from './utils/lazyRetry';
import { clearAllDrafts } from './utils/drafts';
import { installEnterNext } from './utils/enterNext';
import { readResume, noteResume, clearResume, setBootChat } from './utils/resumeState';
import { saveFeedScroll } from './utils/feedScroll';
import { clearImageCache } from './utils/imageCache';
import { preloadView } from './utils/pagePreload';
import { chatCanBack, chatBack } from './utils/chatBack';
import { bubbleMove, bubbleConfirm, bubbleCancel, bubbleHide } from './utils/backBubble';
import { backTarget, stepOf, parseStep, swipeAxis, dragOffset, isBackSwipe, swipeBlocked, SWIPE_MS, SWIPE_SETTLE_MS, SWIPE_PREPARE_MAX_MS, type SwipeBack } from './utils/pageSwipe';
import { isKnownView } from './utils/health/menu';
import { useViewportWidth } from './utils/viewportWidth';
import { closeDigestNotifications } from './utils/pushDigest';
import { bindPushDevice, unbindPushDevice } from './utils/push';
import { installPrefsSync, syncPrefsFromAccount } from './utils/prefsSync';
import { WORK_SETTINGS_LIVE } from './utils/workTypes';
import { TeamValidations } from './views/TeamValidations';
import React, {useState, useEffect, useRef, Suspense} from 'react';
import { PullToRefresh } from './components/PullToRefresh';
import { User, PostSession, AttendanceRow } from './types';
import { db } from './db/store';
import { Sidebar } from './components/Sidebar';
import { BottomNav } from './components/BottomNav';
import { useNavMode } from './utils/navMode';
import { TopBar } from './components/TopBar';
import { isKeyboardOpen } from './utils/keyboard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConnectionBanner } from './components/ConnectionBanner';
import { UnsentRecovery } from './components/UnsentRecovery';
import { clearAllCopies } from './utils/unsentCopy';
import { OperatorsTabs } from './components/OperatorsTabs';
import { MenuTabs, MENU_TABS_H } from './components/MenuTabs';
import { menuFor, locate } from './utils/menuGroups';
import { mergedFor, useMenuMode, rememberTab } from './utils/menuMode';
import { goToTab } from './utils/menuNav';
import { getStatsTab, setStatsTab } from './utils/statsNav';
import { OfflineCenter } from './components/OfflineCenter';
import { OfflineUnlockView } from './components/OfflineUnlockView';
import { ReportProblemModal } from './components/ReportProblemModal';
import { setCurrentPage } from './utils/errorReport';
import { isViewHidden } from './utils/moduleSwitch';
import { isSeller, sellerViews } from './utils/posSeller';
import { canManagePos, managerViews } from './utils/gestionMode';
import { OpenGestion } from './components/OpenGestion';
import { readCompany } from './utils/companyRules';
import { countPending } from './utils/pendingCount';
import { hideSplash } from './utils/splash';
import { LoadingBar } from './components/LoadingBar';
import { PageSkeleton } from './components/PageSkeleton';
import { prefetchViews } from './utils/prefetch';
import { useLockBodyScroll } from './utils/useLockBodyScroll';
import { WelcomeAnimation } from './components/WelcomeAnimation';
import { TourGuide } from './components/TourGuide';
import { OPEN_VIEW_EVENT } from './components/WorksheetShortcut';
import { ToastHost } from './components/ToastHost';
import { BadgeCongrats } from './components/BadgeCongrats';
import { LoginView } from './views/LoginView';
import { LightboxModal } from './components/LightboxModal';
import { ProfilePhotoGate } from './components/ProfilePhotoGate';
import { releaseOrphanBodyLock } from './utils/useLockBodyScroll';
import { ScrollButtons } from './components/ScrollButtons';
import { DiagPanel } from './components/DiagPanel';
import { ConfirmHost, askConfirm } from './components/ConfirmModal';
import { ReasonHost } from './components/ReasonModal';
import { NAV_TARGET_EVENT, peekNavTarget, flashNav, setChatThread } from './utils/navTarget';
import { applyDeepLink, captureDeepLink, deepLinkAllowed, parseDeepLinkUrl, takeDeepLink, type DeepLink } from './utils/deepLink';
import { OPEN_GRAPHS_EVENT } from './utils/graphsNav';
import { useApp } from './context/AppContext';
import { LogoutTransition } from './components/LogoutTransition';

let enLoaded = false; // le module anglais a déjà été chargé (pour pouvoir revenir au français)

// Pages chargées seulement quand on les ouvre (le premier affichage télécharge moins de code)
captureDeepLink(); // lien exact d'une notification externe : lu dès l'ouverture, appliqué une fois connecté
const WorksheetView = lazyRetry(() => import('./views/WorksheetView').then(m => ({ default: m.WorksheetView })));
const FeedView = lazyRetry(() => import('./views/FeedView').then(m => ({ default: m.FeedView })));
const AdminDashboard = lazyRetry(() => import('./views/admin/AdminDashboard').then(m => ({ default: m.AdminDashboard })));
const EmployeesManagement = lazyRetry(() => import('./views/admin/EmployeesManagement').then(m => ({ default: m.EmployeesManagement })));
const OperatorPage = lazyRetry(() => import('./views/admin/OperatorPage').then(m => ({ default: m.OperatorPage })));
const AccountingPage = lazyRetry(() => import('./views/admin/AccountingPage').then(m => ({ default: m.AccountingPage })));
const DirectionPage = lazyRetry(() => import('./views/admin/DirectionPage').then(m => ({ default: m.DirectionPage })));
const HrPage = lazyRetry(() => import('./views/hr/HrPage').then(m => ({ default: m.HrPage })));
const HistoryPage = lazyRetry(() => import('./views/admin/HistoryPage').then(m => ({ default: m.HistoryPage })));
const MySheets = lazyRetry(() => import('./components/MySheets').then(m => ({ default: m.MySheets })));
const MyPerformance = lazyRetry(() => import('./components/MyPerformance').then(m => ({ default: m.MyPerformance })));
const PerformancePage = lazyRetry(() => import('./views/admin/PerformancePage').then(m => ({ default: m.PerformancePage })));
const InvoicesView = lazyRetry(() => import('./views/admin/InvoicesView').then(m => ({ default: m.InvoicesView })));
const PurchasingPage = lazyRetry(() => import('./views/admin/PurchasingPage').then(m => ({ default: m.PurchasingPage })));
const PosPage = lazyRetry(() => import('./views/admin/PosPage').then(m => ({ default: m.PosPage })));
const PosSellerPage = lazyRetry(() => import('./views/PosSellerPage').then(m => ({ default: m.PosSellerPage }))); // Caisse du vendeur autorisé (C8) : lit et vend par le serveur
const StoragePage = lazyRetry(() => import('./views/admin/StoragePage').then(m => ({ default: m.StoragePage })));
const ClientsPage = lazyRetry(() => import('./views/admin/ClientsPage').then(m => ({ default: m.ClientsPage })));
const StatsPage = lazyRetry(() => import('./views/admin/StatsPage').then(m => ({ default: m.StatsPage })));
const GraphsPage = lazyRetry(() => import('./views/admin/GraphsPage').then(m => ({ default: m.GraphsPage })));
const HealthPage = lazyRetry(() => import('./views/admin/HealthPage').then(m => ({ default: m.HealthPage })));
import type { ViewAs } from './utils/roles';
import { AccessBanner } from './components/AccessBanner';
import { ShortcutsHelp } from './components/ShortcutsHelp';
import { isTypingElement, resolveShortcut } from './utils/shortcuts';
import { FOCUS_SEARCH_EVENT } from './utils/shortcutEvents';
const TreasuryPage = lazyRetry(() => import('./views/admin/TreasuryPage').then(m => ({ default: m.TreasuryPage })));
const ErrorsLog = lazyRetry(() => import('./views/admin/ErrorsLog').then(m => ({ default: m.ErrorsLog })));
const SettingsView = lazyRetry(() => import('./views/admin/SettingsView').then(m => ({ default: m.SettingsView })));
const EmployeeDashboard = lazyRetry(() => import('./views/employee/EmployeeDashboard').then(m => ({ default: m.EmployeeDashboard })));
const CalendarView = lazyRetry(() => import('./views/CalendarView').then(m => ({ default: m.CalendarView })));
const ChatView = lazyRetry(() => import('./components/ChatView').then(m => ({ default: m.ChatView })));
const CVViewerModal = lazyRetry(() => import('./components/CVViewerModal').then(m => ({ default: m.CVViewerModal })));
const DayDetailsModal = lazyRetry(() => import('./components/DayDetailsModal').then(m => ({ default: m.DayDetailsModal })));
const NotificationsPage = lazyRetry(() => import('./views/NotificationsPage').then(m => ({ default: m.NotificationsPage })));

export default function App() {
  const { theme, t, startLogoutAnimation, lang } = useApp();
  const isLight = theme === 'light';

  const [isReady, setIsReady] = useState(false);
  const [offlineLocked, setOfflineLocked] = useState(false); // appli ouverte sans réseau, copie protégée par un code : écran de code au lieu de la connexion

  // Langue anglaise : traduit les textes affichés
  // Le dictionnaire n'est téléchargé que si l'anglais est choisi
  useEffect(() => {
    let off = false;
    if (lang === 'en' || enLoaded) {
      import('./utils/enTranslate').then(m => { enLoaded = true; if (!off) m.setEnglishMode(lang === 'en'); });
    } else {
      document.documentElement.lang = 'fr';
    }
    return () => { off = true; };
  }, [lang]);
  const [currentUser, setCurrentUser] = useState<User | null>(db.getCurrentUser());
  const resumeRef = useRef(readResume(db.getCurrentUser()?.id)); // reprise après rechargement (moins de 30 min) : même page, même position
  const [activeView, setActiveView] = useState<string>(() => { const r = resumeRef.current; setBootChat(r && r.view === 'chat' ? r.chat : ''); return r && (isKnownView(r.view) || r.view === 'feed' || r.view === 'grid' || r.view === 'chat') && !((r.view === 'pos' || r.view === 'storage') && canManagePos(db.currentUser)) ? r.view : 'feed'; }); // Caisse/Stockage d'un gestionnaire = appli plein écran : au retour au site on arrive sur l'accueil, sinon elle se rouvre toute seule
  const mobileSwipe = useRef<{ x: number; y: number; axis: 'x' | 'y' | null; prepared?: boolean } | null>(null);
  const mobileSwipeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipeBusy = useRef(false);
  const swipeBackFn = useRef<() => SwipeBack>(() => ({ kind: 'none' })); // remplie à chaque affichage (voir plus bas) : où mène « Retour »
  const swipeDo = useRef<(t: SwipeBack) => void>(() => {});
  const swipePreload = useRef<(t: SwipeBack) => Promise<void>>(() => Promise.resolve()); // prépare la page d'arrivée (voir utils/pagePreload.ts)
  const swipePrepared = useRef<Promise<void>>(Promise.resolve());
  const viewHistory = useRef<string[]>([]);
  // Bouton « Retour » du téléphone : mène à la page d'avant (même chemin que le glissement), puis seulement à la fin quitte le site
  useBackClose(isReady && !!currentUser, () => { const t = swipeBackFn.current(); if (t.kind === 'none') { try { window.history.back(); } catch { /* rien */ } } else swipeDo.current(t); }, activeView);
  const previousView = useRef(activeView);
  const skipViewHistory = useRef(false);
  useEffect(() => {
    if (previousView.current !== activeView) {
      if (!skipViewHistory.current) viewHistory.current = [...viewHistory.current.slice(-19), stepOf(previousView.current, getStatsTab())];
      skipViewHistory.current = false;
      previousView.current = activeView;
    }
  }, [activeView]);
  useEffect(() => installEnterNext(), []); // ordinateur : Entrée = champ suivant / envoyer
  // Glissement « Retour » (téléphone) : la page ne bouge pas, une bulle à flèche sort du bord gauche (utils/backBubble.ts) ; règles dans utils/pageSwipe.ts
  useEffect(() => {
    const onStart = (e: TouchEvent) => {
      if (swipeBusy.current || window.innerWidth >= 768 || e.touches.length !== 1) return;
      if (e.target instanceof Element && swipeBlocked(e.target)) return;
      const t = e.touches[0];
      mobileSwipe.current = { x: t.clientX, y: t.clientY, axis: null };
    };
    const onMove = (e: TouchEvent) => {
      const s = mobileSwipe.current; if (!s) return;
      if (e.touches.length !== 1) { mobileSwipe.current = null; bubbleHide(); return; }
      const t = e.touches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
      if (!s.axis) s.axis = swipeAxis(dx, dy);
      if (s.axis === 'y') { mobileSwipe.current = null; bubbleHide(); return; }
      if (s.axis !== 'x') return;
      const tg = swipeBackFn.current();
      if (!s.prepared) { s.prepared = true; if (tg.kind !== 'none') swipePrepared.current = swipePreload.current(tg); } // dès que le doigt glisse : la page d'arrivée se prépare en secret
      bubbleMove(dx, tg.kind !== 'none', t.clientY);
    };
    const onEnd = (e: TouchEvent) => {
      const s = mobileSwipe.current; mobileSwipe.current = null;
      if (!s || s.axis !== 'x') { bubbleHide(); return; }
      const target = swipeBackFn.current();
      const t = e.changedTouches[0];
      const dx = t ? t.clientX - s.x : 0;
      if (e.type === 'touchcancel' || !isBackSwipe(dx, target.kind !== 'none')) { bubbleCancel(); return; }
      swipeBusy.current = true;
      bubbleConfirm();
      // la page d'arrivée est préparée AVANT d'y aller (au plus 1,5 s : si c'est lent, on y va quand même) ; elle entre avec le fondu habituel des pages
      void Promise.race([swipePrepared.current, new Promise<void>(r => setTimeout(r, SWIPE_PREPARE_MAX_MS))]).then(() => {
        swipeDo.current(target);
        mobileSwipeTimer.current = setTimeout(() => { swipeBusy.current = false; }, SWIPE_SETTLE_MS + SWIPE_MS);
      });
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      window.removeEventListener('touchstart', onStart); window.removeEventListener('touchmove', onMove); window.removeEventListener('touchend', onEnd); window.removeEventListener('touchcancel', onEnd);
      bubbleHide();
    };
  }, [activeView]);
  const [focusOperatorId, setFocusOperatorId] = useState<string | null>(null); // opérateur ouvert depuis la recherche
  const menuMode = useMenuMode(); // menu simplifié (12 entrées + onglets) ou ancien menu, réglage de cet appareil
  const [, setStatsTick] = useState(0);
  useEffect(() => { const on = () => setStatsTick(n => n + 1); window.addEventListener('df-stats-tab', on); return () => window.removeEventListener('df-stats-tab', on); }, []); // l'onglet de Statistiques change : la rangée d'onglets se remet à jour
  useEffect(() => { const open = () => setActiveView('charts'); window.addEventListener(OPEN_GRAPHS_EVENT, open); return () => window.removeEventListener(OPEN_GRAPHS_EVENT, open); }, []); // « Voir les graphiques » des anciennes pages
  const [showReport, setShowReport] = useState(false); // fenêtre « Signaler un problème »
  // Page cachée par le responsable (Réglages > Pages du menu) : on revient aux Actualités
  const hiddenPages = readCompany(db.getSettings().company).modules.hidden;
  // Le raccourci Dashboard du header reste toujours ouvrable, même si sa tuile a été masquée du menu latéral.
  useEffect(() => { if (activeView !== 'dashboard' && isViewHidden(hiddenPages, activeView)) setActiveView('feed'); }, [hiddenPages, activeView]);
  useEffect(() => { const open = (e: Event) => { const v = (e as CustomEvent).detail; if (typeof v === 'string' && v) { setFocusOperatorId(null); setActiveView(v); } }; window.addEventListener(OPEN_VIEW_EVENT, open); return () => window.removeEventListener(OPEN_VIEW_EVENT, open); }, []); // raccourcis (Feuille du jour…)
  useEffect(() => { setCurrentPage(activeView); }, [activeView]); // la page est jointe aux rapports d'erreur
  // Clic sur une notification externe : le bon endroit s'ouvre (au démarrage, ou tout de suite si l'appli est déjà ouverte)
  useEffect(() => {
    if (!currentUser) return;
    const role = currentUser.role;
    const open = (l: DeepLink | null) => { if (l && deepLinkAllowed(role, l.go)) applyDeepLink(l, view => { setFocusOperatorId(null); setActiveView(view); }); };
    open(takeDeepLink());
    const onMessage = (ev: MessageEvent) => { if (ev.data && ev.data.type === 'open-link' && typeof ev.data.url === 'string') open(parseDeepLinkUrl(ev.data.url)); };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, [currentUser?.id, currentUser?.role]); // eslint-disable-line react-hooks/exhaustive-deps
  // Chaque page s'ouvre en haut, juste sous la barre du haut (sauf si on arrive d'une recherche vers un élément précis)
  // Reprise : on note la page et la position ; au rechargement on revient au même endroit (rétablissement du défilement : quelques essais, le temps que le contenu arrive)
  useEffect(() => {
    const uid = currentUser?.id; if (!uid) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const save = () => { t = null; noteResume(uid, { scroll: window.scrollY }); };
    const onScroll = () => { if (!t) t = setTimeout(save, 600); };
    const onHide = () => { if (document.visibilityState === 'hidden') save(); };
    window.addEventListener('scroll', onScroll, { passive: true }); document.addEventListener('visibilitychange', onHide); window.addEventListener('pagehide', save);
    return () => { window.removeEventListener('scroll', onScroll); document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', save); if (t) clearTimeout(t); };
  }, [currentUser?.id]);
  useEffect(() => {
    const uid = currentUser?.id; if (!uid) return;
    const r = resumeRef.current;
    if (r && r.view === activeView) { // première page après un rechargement : on garde la position retrouvée
      resumeRef.current = null;
      if (r.scroll > 0 && activeView !== 'chat') {
        if (activeView === 'feed') saveFeedScroll(uid, r.scroll); // le fil rétablit lui-même sa position
        let n = 0; const go = () => { window.scrollTo(0, r.scroll); if (++n < 14 && Math.abs(window.scrollY - r.scroll) > 4) setTimeout(go, 150); }; setTimeout(go, 60);
      }
      return;
    }
    resumeRef.current = null;
    noteResume(uid, { view: activeView, scroll: 0 });
  }, [activeView, currentUser?.id]);
  useEffect(() => { releaseOrphanBodyLock(); if (activeView !== 'chat' && activeView !== 'feed' && !peekNavTarget()) window.scrollTo(0, 0); }, [activeView]); // Actualités : le fil rétablit lui-même sa position (utils/feedScroll.ts)
  // Appli ouverte et visible : les notifications externes en attente sont retirées (la cloche les montre)
  useEffect(() => {
    closeDigestNotifications();
    const on = () => { if (document.visibilityState === 'visible') closeDigestNotifications(); };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  // Cet appareil appartient au compte ouvert : les notifications de l'ancien compte n'y arrivent plus
  // L'abonnement est aussi revérifié à chaque retour sur l'appli et quand le téléphone le change (message « push-resync » du service worker)
  useEffect(() => {
    if (!currentUser?.id) return;
    void bindPushDevice();
    const again = () => { if (document.visibilityState === 'visible') void bindPushDevice(); };
    const onSw = (ev: MessageEvent) => { if (ev.data && ev.data.type === 'push-resync') void bindPushDevice(); };
    document.addEventListener('visibilitychange', again);
    navigator.serviceWorker?.addEventListener('message', onSw);
    return () => { document.removeEventListener('visibilitychange', again); navigator.serviceWorker?.removeEventListener('message', onSw); };
  }, [currentUser?.id]);
  // Réglages du compte (thème, langue, texte, son…) : les mêmes sur tous les appareils et navigateurs. Premier chargement d'un nouvel appareil : on recharge une fois pour les appliquer.
  useEffect(() => {
    installPrefsSync();
    const uid = currentUser?.id;
    if (!uid) return;
    void syncPrefsFromAccount().then(changed => {
      if (!changed) return;
      let done = false; try { done = sessionStorage.getItem('df_prefs_reload') === uid; sessionStorage.setItem('df_prefs_reload', uid); } catch { /* ignore */ }
      if (!done && !isPickingFile()) softReload({ text: 'Application des réglages…' });
    });
    // Retour au premier plan : reprend ce qui a changé ailleurs (sauf pendant qu'on écrit)
    let last = Date.now();
    const onVis = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 30000) return;
      last = Date.now();
      void syncPrefsFromAccount().then(changed => { const a = document.activeElement as HTMLElement | null; if (changed && !isPickingFile() && !(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA'))) softReload({ text: 'Application des réglages…' }); });
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [currentUser?.id]);
  useEffect(() => { if (isReady) hideSplash(); }, [isReady]); // retire l'écran de démarrage une fois les données prêtes
  useLockBodyScroll(activeView === 'chat'); // Messagerie : la page ne défile pas, seules les listes défilent
  // Sur TOUS les écrans (téléphone, tablette, ordinateur) : la page elle-même ne défile ni ne rebondit tant que la messagerie est ouverte (les barres restent bloquées)
  useEffect(() => {
    if (activeView !== 'chat') return;
    const h = document.documentElement;
    h.classList.add('df-chat-open');
    return () => h.classList.remove('df-chat-open');
  }, [activeView]);
  // Raccourcis clavier de l'ordinateur (BTK, 2026-11-08) : jamais pendant l'écriture dans un champ (sauf Ctrl+K) ; voir utils/shortcuts.ts
  const [helpOpen, setHelpOpen] = useState(false);
  const kbRef = useRef({ admin: false, g: 0 });
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return; // téléphone, tablette : pas de clavier physique
    const onKey = (e: KeyboardEvent) => {
      const typing = isTypingElement(e.target);
      const afterG = Date.now() - kbRef.current.g < 1500;
      const a = resolveShortcut(e, typing, afterG, kbRef.current.admin);
      if (a.kind === 'none') { if (afterG && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) kbRef.current.g = 0; return; }
      const dialogOpen = !!document.querySelector('dialog[open], [role="dialog"], [aria-modal="true"]');
      if (a.kind === 'prefix') { if (!dialogOpen) kbRef.current.g = Date.now(); return; }
      kbRef.current.g = 0;
      if (a.kind === 'help') { e.preventDefault(); setHelpOpen(true); return; }
      if (dialogOpen) return; // une fenêtre est ouverte : elle garde la main
      e.preventDefault();
      if (a.kind === 'search') { window.dispatchEvent(new Event(FOCUS_SEARCH_EVENT)); return; }
      setFocusOperatorId(null); setActiveView(a.view as typeof activeView);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // iPhone : le clavier déplace la vue ; on suit la vue visible pour garder la barre du haut et la messagerie en place
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const sync = () => {
      // On suit la vue visible seulement si le clavier est ouvert (la vue rétrécit de plus de 100 px).
      // Sans clavier (ou en zoom), la barre reste fixe en haut : l'effet élastique de l'iPhone ne la déplace plus.
      const keyboardOpen = isKeyboardOpen(vv);
      // Clavier ouvert : la barre du bas est cachée tout de suite pour la mise en page (--bnh = 0), sans attendre sa propre détection : la page ne saute pas sous le doigt
      if (keyboardOpen) root.setAttribute('data-kb', '1'); else root.removeAttribute('data-kb');
      if (vv.scale > 1.01 || !keyboardOpen) {
        root.style.removeProperty('--vvh');
        root.style.removeProperty('--vvt');
        return;
      }
      root.style.setProperty('--vvh', `${vv.height}px`);
      root.style.setProperty('--vvt', `${vv.offsetTop}px`);
    };
    sync();
    // Le clavier met un instant à s'ouvrir ou se fermer : on resynchronise après le focus
    const onFocus = () => { sync(); setTimeout(sync, 120); setTimeout(sync, 400); };
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', onFocus);
    // Le champ touché dans une fenêtre se place au milieu de la partie visible, jamais sous le clavier
    let revealT: ReturnType<typeof setTimeout> | undefined;
    const reveal = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || !el.closest('[role="dialog"]')) return;
      clearTimeout(revealT);
      revealT = setTimeout(() => { if (document.activeElement === el) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 350);
    };
    document.addEventListener('focusin', reveal);
    return () => {
      clearTimeout(revealT);
      document.removeEventListener('focusin', reveal);
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', onFocus);
      root.style.removeProperty('--vvh');
      root.style.removeProperty('--vvt');
      root.removeAttribute('data-kb');
    };
  }, []);
  // Recherche ou notification : défiler jusqu'à l'élément exact et le faire clignoter
  useEffect(() => {
    const on = () => { const t = peekNavTarget(); if (t) flashNav(t); };
    window.addEventListener(NAV_TARGET_EVENT, on);
    return () => window.removeEventListener(NAV_TARGET_EVENT, on);
  }, []);
  const [isWelcomeAnimating, setIsWelcomeAnimating] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  // Menu de gauche : téléphone = tiroir ; tablette = bande d'icônes qui s'ouvre au clic ; grand écran = menu complet ou bande d'icônes (choix gardé)
  const wide = useViewportWidth(); // fiable après une rotation (voir viewportWidth.ts)
  const navMode = useNavMode();
  const [sbCollapsed, setSbCollapsed] = useState(() => { try { return localStorage.getItem('df_sb_collapsed') === '1'; } catch { return false; } });
  const toggleSbCollapsed = () => setSbCollapsed(v => { const n = !v; try { localStorage.setItem('df_sb_collapsed', n ? '1' : '0'); } catch { /* ignore */ } return n; });
  const sbPhone = wide < 768;
  const sbTablet = wide >= 768 && wide < 1024;
  const sbCompact = sbTablet ? !isMobileSidebarOpen : !sbPhone && sbCollapsed;
  const sbWidth = sbPhone ? '0px' : sbTablet || sbCollapsed ? '5.5rem' : '19rem'; // largeur du menu + marge autour
  useEffect(() => {
    document.documentElement.style.setProperty('--sbw', sbWidth);
  }, [sbWidth]);
  // Admin : peut jouer son propre rôle de opérateur, puis revenir en admin
  // « Voir comme » (responsable seulement) : affichage d'un autre type de compte, sans changer aucun droit (le serveur reste juge)
  const [viewAs, setViewAs] = useState<ViewAs>('admin');
  const [sellerPreview, setSellerPreview] = useState(false); // « Voir comme » Vendeur : montre l'écran de la Caisse du vendeur autorisé (affichage seulement ; le serveur reste juge)
  const operatorMode = viewAs !== 'admin';

  // Modals state
  const [lightboxParams, setLightboxParams] = useState<{
    isOpen: boolean;
    imageUrl: string;
    gallery?: string[];
    title: string;
    subtitle?: string;
    score?: number;
    clientTag?: string;
    operatorName?: string;
    timestamp?: string;
  }>({
    isOpen: false,
    imageUrl: '',
    title: '',
  });

  const [cvModalUser, setCvModalUser] = useState<User | null>(null);

  const [dayDetailsState, setDayDetailsState] = useState<{
    isOpen: boolean;
    dateStr: string | null;
    shifts: PostSession[];
    attendance: AttendanceRow[];
  }>({
    isOpen: false,
    dateStr: null,
    shifts: [],
    attendance: [],
  });
  // « Retour » du téléphone ferme d'abord la fenêtre ouverte (menu, aide, signalement, fiche employé, photo, détail du jour)
  useBackClose(isMobileSidebarOpen, () => setIsMobileSidebarOpen(false));
  useBackClose(helpOpen, () => setHelpOpen(false));
  useBackClose(showReport, () => setShowReport(false));
  useBackClose(cvModalUser !== null, () => setCvModalUser(null));
  useBackClose(lightboxParams.isOpen, () => setLightboxParams(p => ({ ...p, isOpen: false })));
  useBackClose(dayDetailsState.isOpen, () => setDayDetailsState(p => ({ ...p, isOpen: false })));


  useEffect(() => {
    db.whenReady().then(() => {
      setCurrentUser(db.getCurrentUser());
      setOfflineLocked(db.getOfflineStatus().locked);
      setIsReady(true);
    });
  }, []);

  // Sync state with db store
  // La base modifie l'utilisateur « sur place » : on compare avec la dernière version affichée (pas avec l'objet lui-même,
  // sinon un changement comme la photo de profil n'était jamais vu et la fenêtre restait affichée)
  // Préchargement des pages une fois connecté (au repos) : les clics s'ouvrent sans attente
  const roleForPrefetch = currentUser?.role;
  useEffect(() => {
    if (isReady && roleForPrefetch) prefetchViews(roleForPrefetch === 'admin' ? 'admin' : 'employee');
  }, [isReady, roleForPrefetch]);

  // Fondu à chaque changement de page (sans recréer la page : on alterne deux animations identiques)
  const viewSeq = useRef({ view: activeView, n: 0 });
  if (viewSeq.current.view !== activeView) viewSeq.current = { view: activeView, n: viewSeq.current.n + 1 };
  const fadeClass = viewSeq.current.n % 2 ? 'df-fade-a' : 'df-fade-b';

  const lastUserJson = useRef('');
  useEffect(() => {
    const unsubscribe = db.subscribe(() => {
      setOfflineLocked(db.getOfflineStatus().locked);
      const user = db.getCurrentUser();
      if (!user) { lastUserJson.current = ''; setCurrentUser(null); return; }
      const json = JSON.stringify(user);
      if (json !== lastUserJson.current) { lastUserJson.current = json; setCurrentUser({ ...user }); }
    });
    return unsubscribe;
  }, []);

  // Update view upon login with Welcome animation
  const handleLoginSuccess = (user: User) => {
    setCurrentUser(user);
    setIsWelcomeAnimating(true);
    // Accueil d'abord : admin = vue générale, opérateur = grille des missions. Menu fermé.
    setActiveView('feed');
    setIsMobileSidebarOpen(false);
  };

  const handleLogout = async () => {
    setViewAs('admin');
    setSellerPreview(false);
    try { await Promise.race([unbindPushDevice(), new Promise(r => setTimeout(r, 1500))]); } catch { /* ignore */ } // l'appareil quitte ce compte AVANT de couper la connexion
    void clearImageCache(); // les photos gardées pour le hors ligne ne restent pas sur l'appareil après la déconnexion
    clearResume(); clearAllDrafts(); clearAllCopies();
    db.logout();
    setCurrentUser(null);
    setIsWelcomeAnimating(false);
    setActiveView('login');
  };

  // Déconnexion avec confirmation
  const requestLogout = () => {
    askConfirm({
      title: 'Se déconnecter ?',
      message: 'Vous devrez vous reconnecter avec votre pseudo et votre mot de passe.',
      confirmLabel: 'Se déconnecter',
      onConfirm: () => startLogoutAnimation(handleLogout),
    });
  };

  // Open Lightbox
  const handleOpenProofLightbox = (params: {
    imageUrl: string;
    gallery?: string[];
    title: string;
    subtitle?: string;
    score?: number;
    clientTag?: string;
    operatorName?: string;
    timestamp?: string;
  }) => {
    setLightboxParams({
      isOpen: true,
      imageUrl: params.imageUrl,
      gallery: params.gallery,
      title: params.title,
      subtitle: params.subtitle,
      score: params.score,
      clientTag: params.clientTag,
      operatorName: params.operatorName,
      timestamp: params.timestamp,
    });
  };

  // Open CV
  const handleOpenEmployeeCV = (employee: User) => {
    setCvModalUser(employee);
  };

  // Open Calendar Day Modal
  const handleSelectDay = (dateStr: string, shifts: PostSession[]) => {
    setDayDetailsState({
      isOpen: true,
      dateStr,
      shifts,
      attendance: [],
    });
    // Arrivées du jour : chargées après l'ouverture (la fenêtre ne attend pas)
    db.fetchAttendance(dateStr).then(rows => {
      setDayDetailsState(prev => (prev.dateStr === dateStr ? { ...prev, attendance: rows } : prev));
    });
  };

  // 1. NOT LOGGED IN -> SHOW ONLY LOGIN PAGE (SIMPLE, MODERN & INTUITIVE)
  if (!isReady) {
    return null; // l'écran de démarrage « BTK » (index.html) reste affiché
  }

  if (!currentUser) {
    return (
      <div className={`df-bg-login min-h-screen flex flex-col font-sans transition-colors duration-200 ${
        isLight
          ? 'text-slate-900 selection:bg-emerald-500/20 selection:text-emerald-800'
          : 'text-slate-100 selection:bg-emerald-500/30 selection:text-emerald-300'
      }`}>
        <ToastHost />
        {offlineLocked ? <OfflineUnlockView /> : (
        <LoginView
          onLoginSuccess={handleLoginSuccess}
        />
        )}
        <LightboxModal
          isOpen={lightboxParams.isOpen}
          onClose={() => setLightboxParams(prev => ({ ...prev, isOpen: false }))}
          imageUrl={lightboxParams.imageUrl}
          gallery={lightboxParams.gallery}
          title={lightboxParams.title}
          subtitle={lightboxParams.subtitle}
          score={lightboxParams.score}
          clientTag={lightboxParams.clientTag}
          operatorName={lightboxParams.operatorName}
          timestamp={lightboxParams.timestamp}
        />
        <LogoutTransition />
      </div>
    );
  }

  // 2. WELCOME ANIMATION (UPON LOGIN)
  if (isWelcomeAnimating) {
    return (
      <>
        <ToastHost />
        <WelcomeAnimation
          user={currentUser}
          onComplete={() => setIsWelcomeAnimating(false)}
        />
      </>
    );
  }

  // Utilisateur « vu » par l'interface : en mode opérateur, l'admin est traité comme un opérateur
  const realIsAdmin = currentUser.role === 'admin';
  kbRef.current.admin = realIsAdmin && !operatorMode;
  const viewUser: User = realIsAdmin && operatorMode ? { ...currentUser, role: viewAs, ...(sellerPreview && viewAs === 'employee' ? { can_sell: true } : {}) } : currentUser;
  const changeViewAs = (r: ViewAs, seller = false) => {
    const asSeller = seller && r === 'employee';
    setViewAs(r);
    setSellerPreview(asSeller);
    setActiveView(asSeller ? 'pos' : 'feed'); // en choisissant « Vendeur », on arrive directement sur la Caisse du vendeur
  };

  // Menu simplifié : où est la page ouverte (entrée + onglet) et la rangée d'onglets de cette entrée
  const merged = mergedFor(viewUser.role, menuMode);
  const hiddenCsv = readCompany(db.getSettings().company).modules.hidden;
  const sellerExtra = [...sellerViews(viewUser), ...managerViews(viewUser)];
  const loc = merged ? locate(viewUser.role, activeView, hiddenCsv, getStatsTab(), sellerExtra) : null;
  const grp = loc ? menuFor(viewUser.role, hiddenCsv, sellerExtra).find(g => g.id === loc.group) : undefined;
  const showTabs = !!grp && grp.tabs.length > 1;
  if (loc) rememberTab(loc.group, loc.tab);
  const tabBadges: Record<string, number> = viewUser.role === 'admin' ? { validations: countPending().total } : {};
  const tabsRow = showTabs && grp && loc ? <MenuTabs group={grp} activeTab={loc.tab} badges={tabBadges} fixed={activeView === 'chat'} onPick={id => { const tb = grp.tabs.find(x => x.id === id); if (tb) { setFocusOperatorId(null); goToTab(tb, view => setActiveView(view)); } }} /> : null;
  // « Retour » par glissement : où il mène depuis la page ouverte (onglet d'avant, sinon page d'avant), et comment y aller
  swipeBackFn.current = () => backTarget(viewHistory.current, activeView === 'chat' && chatCanBack());
  swipePreload.current = t => preloadView(t.kind === 'page' ? t.view : '', viewUser.role);
  swipeDo.current = t => {
    // un retour ne s'ajoute jamais à la mémoire des pages (sinon le prochain retour reviendrait ici) ; seulement si la page change vraiment
    if (t.kind === 'chat') chatBack();
    else if (t.kind === 'page') { if (t.view !== previousView.current) skipViewHistory.current = true; viewHistory.current.pop(); if (t.statsTab) setStatsTab(t.statsTab); setFocusOperatorId(null); setActiveView(t.view); }
  };
  // 3. LOGGED IN -> MODERN SIDEBAR LAYOUT
  return (
    <div className={`df-bg-app min-h-screen flex flex-col font-sans transition-colors duration-200 ${
      isLight
        ? 'text-slate-900 selection:bg-emerald-500/20 selection:text-emerald-800'
        : 'text-slate-100 selection:bg-emerald-500/30 selection:text-emerald-300'
    }`}>
      
      {/* Visite guidée (M16.2) : première connexion sur cet appareil, par rôle ; se revoit dans Réglages */}
      <TourGuide userId={realIsAdmin && operatorMode ? `${currentUser.id}~${viewAs}` : currentUser.id} role={realIsAdmin && operatorMode ? viewAs : currentUser.role} onNavigate={view => { setFocusOperatorId(null); setActiveView(view); }} />

      {/* Modern Tactical Sidebar */}
      <Sidebar
        currentUser={viewUser}
        activeView={activeView}
        onNavigate={view => {
          if (view === 'profile') {
            setCvModalUser(currentUser);
            return;
          }
          setFocusOperatorId(null);
          setActiveView(view);
        }}
        onLogout={requestLogout}
        onReportProblem={() => setShowReport(true)}
        onOpenEmployeeCV={handleOpenEmployeeCV}
        isOpenMobile={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        compact={sbCompact}
        onToggleCompact={() => (sbTablet ? setIsMobileSidebarOpen(v => !v) : toggleSbCollapsed())}
      />

      {/* Main Container with Sidebar offset */}
      <div style={{ paddingLeft: 'var(--sbw, 0px)' }} className="flex-1 flex flex-col min-h-screen">
        
        <LoadingBar pageKey={activeView} />
        <ConnectionBanner />
        {currentUser && <UnsentRecovery uid={currentUser.id} />}
        <OfflineCenter />

        <PullToRefresh disabled={activeView === 'chat'} />
        <ScrollButtons hidden={activeView === 'chat'} />
        {/* Barre du haut fixe : recherche globale + cloche */}
        <TopBar
          onOpenMenu={() => setIsMobileSidebarOpen(true)}
          onToggleSidebar={toggleSbCollapsed}
          currentUser={viewUser}
          onOpenProfile={() => setCvModalUser(currentUser)}
          operatorMode={operatorMode}
          activeView={activeView}
          onNavigate={view => { setFocusOperatorId(null); setActiveView(view); }}
          onOpenOperator={id => { setFocusOperatorId(id); setActiveView('operator'); }}
        />

        {/* Barre du bas (téléphone seulement) : Accueil, Tableau de bord, Messages, Calendrier, Menu */}
        {navMode === 'bottom' && <BottomNav currentUser={viewUser} activeView={activeView} onNavigate={view => { setFocusOperatorId(null); setActiveView(view); }} onOpenMenu={() => setIsMobileSidebarOpen(true)} />}

        {currentUser && currentUser.role !== 'admin' && <AccessBanner user={currentUser} />}

        {/* Dynamic Page Content Based on activeView */}
        {showTabs && activeView === 'chat' && tabsRow}
        <main data-main-view={activeView === 'chat' ? 'chat' : undefined} style={{ ...(activeView === 'chat' ? { '--mtabs': showTabs ? `${MENU_TABS_H}px` : '0px', top: 'calc(var(--hdr, 65px) + var(--mtabs) + var(--vvt, 0px))', height: 'calc(var(--vvh, 100dvh) - var(--hdr, 65px) - var(--mtabs) - var(--bnh, 0px))', left: 'var(--sbw, 0px)' } as React.CSSProperties : {}) }} className={activeView === 'chat' ? 'fixed left-0 right-0 z-20 min-h-0 overflow-hidden p-0 sm:p-2' : 'flex-1 p-2 pt-3 sm:p-3 sm:pt-4 lg:p-4 lg:pt-5 max-w-none w-full mx-auto'}>
          {showTabs && activeView !== 'chat' && tabsRow}
          <Suspense fallback={<PageSkeleton />}>
          <ErrorBoundary scope="page" key={activeView + (activeView === 'stats' ? getStatsTab() : '')}>
          <div className={`h-full min-h-0 ${fadeClass}`}>
          {activeView === 'notifications' ? (
            <NotificationsPage currentUser={viewUser} onNavigate={view => { setFocusOperatorId(null); setActiveView(view); }} />
          ) : activeView === 'feed' ? (
            <FeedView key={viewUser.role} currentUser={viewUser} onOpenProfile={handleOpenEmployeeCV} />
          ) : viewUser.role === 'team_lead' ? (
            /* ================= CHEF D'ÉQUIPE : validations de son équipe, messages, réglages personnels (toute autre page -> Validations) ================= */
            activeView === 'chat' ? <ChatView currentUser={viewUser} onOpenProfile={handleOpenEmployeeCV} onNavigate={view => setActiveView(view)} />
              : activeView === 'settings' ? <SettingsView personalOnly />
              : activeView === 'worksheet' && WORK_SETTINGS_LIVE ? <WorksheetView currentUser={viewUser} />
              : (activeView === 'pos' || activeView === 'storage') && canManagePos(viewUser) ? <OpenGestion page={activeView === 'storage' ? 'produits' : 'caisse'} />
              : activeView === 'pos' && isSeller(viewUser) && !isViewHidden(readCompany(db.getSettings().company).modules.hidden, 'pos') ? <PosSellerPage />
              : <TeamValidations currentUser={viewUser} onOpenProofLightbox={handleOpenProofLightbox} />
          ) : viewUser.role === 'accountant' ? (
            /* ================= COMPTABLE : factures, clients, achats, messages (toute autre page -> Facturation) ================= */
            activeView === 'clients' ? <ClientsPage />
              : activeView === 'accounting' ? <AccountingPage />
              : activeView === 'treasury' ? <TreasuryPage />
              : activeView === 'purchasing' ? <PurchasingPage />
              : activeView === 'chat' ? <ChatView currentUser={viewUser} onOpenProfile={handleOpenEmployeeCV} onNavigate={view => setActiveView(view)} />
              : activeView === 'settings' ? <SettingsView personalOnly />
              : <InvoicesView />
          ) : viewUser.role === 'admin' ? (
            /* ================= ADMIN SEPARATED PAGES ================= */
            <>
              {activeView === 'settings' ? (
                <SettingsView />
              ) : activeView === 'health' ? (
                <HealthPage onNavigate={view => setActiveView(view)} />
              ) : activeView === 'treasury' ? (
                <TreasuryPage />
              ) : activeView === 'charts' ? (
                <GraphsPage onOpenEmployee={handleOpenEmployeeCV} />
              ) : activeView === 'errors' ? (
                <ErrorsLog />
              ) : activeView === 'employees' ? (
                <>
                  {!merged && <OperatorsTabs active="operators" onChange={view => setActiveView(view)} />}
                  <EmployeesManagement onOpenEmployeeCV={handleOpenEmployeeCV} onNavigate={view => setActiveView(view)} onOpenOperator={(id, view) => { setFocusOperatorId(id); setActiveView(view); }} />
                </>
              ) : activeView === 'sheets' ? (
                <MySheets />
              ) : activeView === 'accounting' ? (
                <AccountingPage />
              ) : activeView === 'direction' ? (
                <DirectionPage onNavigate={view => setActiveView(view)} />
              ) : activeView === 'hr' ? (
                <HrPage currentUser={viewUser} />
              ) : activeView === 'advances' ? (
                <EmployeesManagement section="advances" onOpenEmployeeCV={handleOpenEmployeeCV} />
              ) : activeView === 'performance' ? (
                <PerformancePage />
              ) : activeView === 'clients' ? (
                <ClientsPage />
              ) : activeView === 'purchasing' ? (
                <PurchasingPage />
              ) : activeView === 'pos' ? (
                <OpenGestion page="caisse" />
              ) : activeView === 'storage' ? (
                <OpenGestion page="produits" />
              ) : activeView === 'invoices' ? (
                <InvoicesView />
              ) : activeView === 'stats' ? (
                <StatsPage onNavigate={view => setActiveView(view)} onOpenEmployee={handleOpenEmployeeCV} />
              ) : activeView === 'history' ? (
                <HistoryPage initialOperatorId={focusOperatorId || undefined} />
              ) : activeView === 'operator' && focusOperatorId ? (
                <OperatorPage
                  userId={focusOperatorId}
                  onBack={() => { setFocusOperatorId(null); setActiveView('dashboard'); }}
                  onGo={view => setActiveView(view)}
                  onOpenCV={handleOpenEmployeeCV}
                />
              ) : activeView === 'worksheet' && WORK_SETTINGS_LIVE ? (
                <WorksheetView currentUser={viewUser} />
              ) : activeView === 'calendar' ? (
                <CalendarView
                  currentUser={viewUser}
                  onSelectDay={handleSelectDay}
                  initialUserId={focusOperatorId || undefined}
                />
              ) : activeView === 'chat' ? (
                <ChatView currentUser={viewUser} initialThreadId={focusOperatorId || undefined} onOpenProfile={handleOpenEmployeeCV} onNavigate={view => setActiveView(view)} />
              ) : (
                /* Default Admin Views: 'grid' (missions), 'active-post' (sessions), 'dashboard', 'security' */
                <>
                {!merged && (activeView === 'active-post' || activeView === 'sessions') && <OperatorsTabs active="sessions" onChange={view => setActiveView(view)} />}
                <AdminDashboard
                  currentUser={viewUser}
                  onOpenProofLightbox={handleOpenProofLightbox}
                  onOpenEmployeeCV={handleOpenEmployeeCV}
                  onNavigateToEmployees={() => setActiveView('employees')}
                  onNavigateToCalendar={() => setActiveView('calendar')}
                  activeSubTab={
                    activeView === 'grid'
                      ? 'grid'
                      : activeView === 'active-post' || activeView === 'sessions'
                      ? 'sessions'
                      : activeView === 'security'
                      ? 'security'
                      : activeView === 'validations'
                      ? 'validations'
                      : 'dashboard'
                  }
                  onNavigateTab={tab => setActiveView(tab)}
                />
                </>
              )}
            </>
          ) : (
            /* ================= EMPLOYEE SEPARATED PAGES ================= */
            <>
              {activeView === 'calendar' ? (
                <CalendarView
                  currentUser={viewUser}
                  onSelectDay={handleSelectDay}
                />
              ) : activeView === 'hr' ? (
                <HrPage currentUser={viewUser} />
              ) : activeView === 'chat' ? (
                <ChatView currentUser={viewUser} onOpenProfile={handleOpenEmployeeCV} onNavigate={view => setActiveView(view)} />
              ) : activeView === 'settings' ? (
                <SettingsView personalOnly />
              ) : activeView === 'sheets' ? (
                <MySheets />
              ) : activeView === 'my-performance' ? (
                <MyPerformance />
              ) : activeView === 'pos' && isSeller(viewUser) && !isViewHidden(readCompany(db.getSettings().company).modules.hidden, 'pos') ? (
                <PosSellerPage />
              ) : (
                /* Employee Dashboard managing sub-pages: 'grid' (missions), 'active-post', 'advances', 'chat' */
                <EmployeeDashboard
                  currentUser={viewUser}
                  onOpenProofLightbox={handleOpenProofLightbox}
                  activeSubTab={
                    activeView === 'advances' || activeView === 'chat' || activeView === 'active-post'
                      ? (activeView as any)
                      : 'grid'
                  }
                  onNavigateTab={tab => setActiveView(tab)}
                />
              )}
            </>
          )}
          </div>
          </ErrorBoundary>
          </Suspense>
        </main>

      </div>

      {/* PHOTO DE PROFIL OBLIGATOIRE POUR LES EMPLOYÉS */}
      {currentUser && currentUser.role === 'employee' && !currentUser.avatar_url && (
        <ProfilePhotoGate
          user={currentUser}
          onDone={() => {
            const u = db.getCurrentUser();
            if (u) setCurrentUser({ ...u });
            setFocusOperatorId(null);
            setActiveView('grid'); // photo enregistrée : on arrive sur l'accueil du opérateur
          }}
          onLogout={handleLogout}
        />
      )}

      {/* CONFIRMATIONS */}
      <ConfirmHost />
      <ReasonHost />
      {showReport && <ReportProblemModal onClose={() => setShowReport(false)} />}

      {/* PROFILE MODAL */}
      {helpOpen && <ShortcutsHelp isAdmin={realIsAdmin && !operatorMode} onClose={() => setHelpOpen(false)} />}
      {cvModalUser !== null && (
        <Suspense fallback={null}>
          <CVViewerModal
            isOpen={cvModalUser !== null}
            onClose={() => setCvModalUser(null)}
            user={cvModalUser}
            canSwitchMode={realIsAdmin}
            viewAs={viewAs}
            sellerPreview={sellerPreview}
            onViewAs={(r, seller) => { setCvModalUser(null); changeViewAs(r, seller === true); }}
            onMessage={u => { setCvModalUser(null); setChatThread(u.id); setActiveView('chat'); }}
          />
        </Suspense>
      )}

      {/* DETAILED DAY MODAL (Pop-up on Calendar Click) */}
      {dayDetailsState.isOpen && (
        <Suspense fallback={null}>
          <DayDetailsModal
            isOpen={dayDetailsState.isOpen}
            dateStr={dayDetailsState.dateStr}
            onClose={() => setDayDetailsState(prev => ({ ...prev, isOpen: false }))}
            onBack={() => setDayDetailsState(prev => ({ ...prev, isOpen: false }))}
            shifts={dayDetailsState.shifts}
            attendance={dayDetailsState.attendance}
            onOpenProofLightbox={handleOpenProofLightbox}
          />
        </Suspense>
      )}


      {/* LIGHTBOX MODAL - AT THE VERY BOTTOM SO IT OVERLAYS ALL OTHER MODALS WITHOUT CONFLICT */}
      <LightboxModal
        isOpen={lightboxParams.isOpen}
        onClose={() => setLightboxParams(prev => ({ ...prev, isOpen: false }))}
        imageUrl={lightboxParams.imageUrl}
          gallery={lightboxParams.gallery}
        title={lightboxParams.title}
        subtitle={lightboxParams.subtitle}
        score={lightboxParams.score}
        clientTag={lightboxParams.clientTag}
        operatorName={lightboxParams.operatorName}
        timestamp={lightboxParams.timestamp}
      />

      <ToastHost />
      {currentUser.role === 'employee' && <BadgeCongrats />}
      {typeof location !== 'undefined' && /[?&]diag=1/.test(location.search) && <DiagPanel />}
      {/* SMOOTH ANIMATED LOGOUT TRANSITION */}
      <LogoutTransition />
    </div>
  );
}
