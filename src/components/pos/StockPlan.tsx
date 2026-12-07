// Plan du stock du vendeur, DANS la page vendeur (Caisse) : étages, cubes et boîtes que le vendeur crée, déplace (doigt ou souris, flèches du clavier), dont il change la forme, la taille et la couleur, et où il range ses produits.
// Utilisé par : views/PosSellerPage.tsx (bouton « Plan du stock »). Règles : utils/stockPlan.ts. Le plan est partagé et gardé par utils/useStockPlan.ts (ce fichier ne touche JAMAIS le stockage ni le réseau). Contrôlé par : npm run check:stock-plan. FR/EN avec t(fr, en).
// PERFORMANCE : pendant le glissement, AUCUN rendu React : tout est mesuré une fois au début, le cube suit avec `transform`, le plan n'est écrit qu'au relâchement.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { tap } from '../../utils/haptic';
import { Minus, Plus, Trash2, X } from 'lucide-react';
import { askConfirm } from '../ConfirmModal';
import type { PlanNotice, SyncState } from '../../utils/stockPlanSync';
import {
  COLORS, MAX_CUBES, MAX_FLOORS, MAX_NAME, PLAN_COLS, PLAN_ROWS, SHAPES, SHAPE_ORDER,
  addCube, addFloor, assignProduct, clampXY, fits, litUp, locate, moveCube, norm, placeText, removeCube, removeFloor, renameCube, renameFloor, resizeCube, setColor, setShape, unassignProduct, unplacedCount,
  type Cube, type CubeShape, type Plan,
} from '../../utils/stockPlan';

type T = (fr: string, en: string) => string;
interface Props {
  plan: Plan; onChange: (p: Plan) => void;
  products: { id: string; name: string }[];   // les produits du stockage choisi
  query: string; litIds: ReadonlySet<string>; // recherche en cours : les cubes qui contiennent un produit trouvé s'allument
  onClose: () => void; t: T;
  startCubeId?: string; // cube déjà choisi à l'ouverture (sert aux contrôles) ; absent = aucun
  chipsHost?: HTMLElement | null; // si donné, la liste des produits à déposer s'affiche LÀ (à la place du ticket) au lieu de sous le plan
  sync?: SyncState; notice?: PlanNotice; onRetry?: () => void; onDismissNotice?: () => void; // état du partage avec le serveur (utils/useStockPlan.ts) ; absents = rien d'affiché
}
const HOLD_MS = 450, HOLD_SLOP = 8; // appui long (doigt) avant de pouvoir déplacer ; avant ça, un mouvement = la page défile
interface Drag { armed: boolean; timer: ReturnType<typeof setTimeout> | null; pid: number; el: HTMLElement; cube: Cube; x0: number; y0: number; cw: number; ch: number; moved: boolean; to: { x: number; y: number } }

const btn = 'min-h-[40px] px-3 rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40';
const off = 'bg-slate-900/60 border-slate-700 text-slate-200';
const on = 'bg-emerald-600 border-emerald-500 text-white';

export const StockPlan: React.FC<Props> = ({ plan, onChange, products, query, litIds, onClose, t, startCubeId = '', chipsHost = null, sync, notice = '', onRetry, onDismissNotice }) => {
  const [floorId, setFloorId] = useState('');
  const [cubeId, setCubeId] = useState(startCubeId);
  const [filter, setFilter] = useState('');
  const canvas = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const planRef = useRef(plan); planRef.current = plan;
  const floor = plan.floors.find(f => f.id === floorId) ?? plan.floors[0];
  const cube = floor?.cubes.find(c => c.id === cubeId);
  const names = useMemo(() => new Map(products.map(p => [p.id, p.name])), [products]);
  const lit = useMemo(() => litUp(plan, litIds), [plan, litIds]);
  const floorName = (i: number): string => plan.floors[i]?.name.trim() || `${t('Étage', 'Floor')} ${i + 1}`;
  const cubeName = (c: Cube): string => c.label.trim() || t(SHAPES[c.shape].fr, SHAPES[c.shape].en);

  // Une recherche trouve un produit rangé sur un AUTRE étage : on va sur cet étage.
  useEffect(() => {
    if (lit.floors.size === 0 || (floor && lit.floors.has(floor.id))) return;
    const f = plan.floors.find(x => lit.floors.has(x.id)); if (f) { setFloorId(f.id); setCubeId(''); }
  }, [lit, plan.floors]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (p: Plan) => { if (p !== planRef.current) onChange(p); };
  const newFloor = () => {
    const r = addFloor(plan, `${t('Étage', 'Floor')} ${plan.floors.length + 1}`);
    if (r) { onChange(r.plan); setFloorId(r.floorId); setCubeId(''); }
  };
  const newCube = (shape: CubeShape, at?: { x: number; y: number }) => {
    if (!floor) return;
    const r = addCube(plan, floor.id, shape, `${t(SHAPES[shape].fr, SHAPES[shape].en)} ${floor.cubes.length + 1}`, COLORS[floor.cubes.length % COLORS.length], undefined, at);
    if (r) { onChange(r.plan); setCubeId(r.cubeId); } else showFull();
  };
  const [full, setFull] = useState(false);
  const showFull = () => { setFull(true); setTimeout(() => setFull(false), 3000); };
  const delFloor = () => floor && askConfirm({
    title: t('Supprimer cet étage ?', 'Delete this floor?'),
    message: t('Ses cubes sont supprimés. Vos produits ne sont pas touchés : ils n\'ont simplement plus d\'emplacement.', 'Its cubes are deleted. Your products are not touched: they just lose their place.'),
    confirmLabel: t('Supprimer l\'étage', 'Delete floor'), danger: true,
    onConfirm: () => { change(removeFloor(planRef.current, floor.id)); setCubeId(''); setFloorId(''); },
  });
  const delCube = () => floor && cube && askConfirm({
    title: t('Supprimer ce cube ?', 'Delete this cube?'),
    message: t('Vos produits ne sont pas touchés : ils n\'ont simplement plus d\'emplacement.', 'Your products are not touched: they just lose their place.'),
    confirmLabel: t('Supprimer', 'Delete'), danger: true,
    onConfirm: () => { change(removeCube(planRef.current, floor.id, cube.id)); setCubeId(''); },
  });

  // ----- tenir un produit ou un bouton « + cube » et le DÉPOSER sur le plan (doigt ou souris) -----
  // Un petit fantôme suit le doigt (déplacé par transform, aucun rendu React) ; la cible sous le doigt s'entoure en jaune ; au relâchement on appelle `drop`. Sans mouvement : `tap` (un simple toucher).
  const suppressClick = useRef(false);
  // Une fois « attrapé » (appui long), le doigt ne doit plus faire défiler la page : un seul écouteur actif (non passif) sur le document, qui n'agit que pendant un geste attrapé.
  const lock = useRef(false);
  useEffect(() => {
    const stop = (ev: TouchEvent) => { if (lock.current && ev.cancelable) ev.preventDefault(); };
    document.addEventListener('touchmove', stop, { passive: false });
    return () => { document.removeEventListener('touchmove', stop); lock.current = false; };
  }, []);
  const cubeAtPoint = (x: number, y: number): HTMLElement | null => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest?.('[data-stock-cube]') as HTMLElement | null;
  const startCarry = (e: React.PointerEvent<HTMLElement>, label: string, drop: (x: number, y: number) => void) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    suppressClick.current = false; // un nouveau geste repart de zéro (après un glissement au doigt, le navigateur n'envoie aucun « clic »)
    const el = e.currentTarget, pid = e.pointerId, sx = e.clientX, sy = e.clientY;
    let ghost: HTMLDivElement | null = null, hl: HTMLElement | null = null, moved = false;
    let armed = e.pointerType === 'mouse', timer: ReturnType<typeof setTimeout> | null = null; // souris : tout de suite ; doigt ou stylet : après l'appui long
    const grab = () => { armed = true; lock.current = true; tap('light'); el.style.outline = '3px solid #fbbf24'; try { el.setPointerCapture?.(pid); } catch { /* sans capture le geste marche quand même */ } };
    if (!armed) timer = setTimeout(grab, HOLD_MS); else try { el.setPointerCapture?.(pid); } catch { /* idem */ }
    const clearHl = () => { if (hl) { hl.style.outline = ''; hl = null; } };
    const stopAll = () => { if (timer) { clearTimeout(timer); timer = null; } el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', cancel); lock.current = false; el.style.outline = ''; try { el.releasePointerCapture?.(pid); } catch { /* déjà relâché */ } };
    const mv = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      if (!armed) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > HOLD_SLOP) stopAll(); return; } // le doigt a bougé avant l'appui long : c'est un défilement, on laisse faire
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
      if (!ghost) { ghost = document.createElement('div'); ghost.textContent = label; ghost.setAttribute('data-stock-ghost', ''); ghost.style.cssText = 'position:fixed;left:0;top:0;z-index:9999;pointer-events:none;padding:6px 10px;border-radius:10px;background:#fbbf24;color:#111827;font:700 13px system-ui;box-shadow:0 4px 14px rgba(0,0,0,.5);max-width:60vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'; document.body.appendChild(ghost); }
      moved = true;
      ghost.style.transform = `translate3d(${ev.clientX + 10}px, ${ev.clientY + 10}px, 0)`;
      const c = cubeAtPoint(ev.clientX, ev.clientY);
      if (c !== hl) { clearHl(); if (c) { c.style.outline = '3px solid #fbbf24'; hl = c; } }
    };
    const done = (ev: PointerEvent, cancelled: boolean) => {
      if (ev.pointerId !== pid) return;
      stopAll();
      ghost?.remove(); clearHl();
      if (moved) { suppressClick.current = true; if (!cancelled) drop(ev.clientX, ev.clientY); }
    };
    const up = (ev: PointerEvent) => done(ev, false), cancel = (ev: PointerEvent) => done(ev, true);
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', cancel);
  };
  const dropCube = (shape: CubeShape) => (x: number, y: number) => {
    const r = canvas.current?.getBoundingClientRect(); if (!r || !r.width || x < r.left || x > r.right || y < r.top || y > r.bottom) return; // lâché hors du plan : rien
    const s = SHAPES[shape], cw = r.width / PLAN_COLS, ch = r.height / PLAN_ROWS;
    newCube(shape, { x: Math.round((x - r.left) / cw - s.w / 2), y: Math.round((y - r.top) / ch - s.h / 2) });
  };
  const dropProduct = (productId: string) => (x: number, y: number) => {
    const id = cubeAtPoint(x, y)?.getAttribute('data-stock-cube'); if (!id || !floor) return; // lâché hors d'un cube : rien
    change(assignProduct(planRef.current, floor.id, id, productId)); setCubeId(id);
  };
  const [pfilter, setPfilter] = useState('');

  // ----- glisser un cube (doigt ou souris) -----
  const reset = (d: Drag) => { d.el.style.transform = ''; d.el.style.outline = ''; d.el.style.zIndex = ''; };
  const down = (e: React.PointerEvent<HTMLDivElement>, c: Cube) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const r = canvas.current?.getBoundingClientRect(); if (!r || !r.width) return; // les seules mesures du glissement : une fois, ici
    const touch = e.pointerType !== 'mouse';
    drag.current = { armed: !touch, timer: null, pid: e.pointerId, el: e.currentTarget, cube: c, x0: e.clientX, y0: e.clientY, cw: r.width / PLAN_COLS, ch: r.height / PLAN_ROWS, moved: false, to: { x: c.x, y: c.y } };
    const d0 = drag.current;
    if (touch) d0.timer = setTimeout(() => { if (drag.current === d0) { d0.armed = true; lock.current = true; tap('light'); d0.el.style.zIndex = '5'; d0.el.style.outline = '3px solid #fbbf24'; try { d0.el.setPointerCapture?.(d0.pid); } catch { /* sans capture le glissement marche quand même */ } } }, HOLD_MS);
    else { e.currentTarget.style.zIndex = '5'; try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* idem */ } }
    setCubeId(c.id);
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current; if (!d || e.pointerId !== d.pid || !floor) return;
    const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
    if (!d.armed) { if (Math.hypot(dx, dy) > HOLD_SLOP) { if (d.timer) clearTimeout(d.timer); drag.current = null; } return; } // bougé avant l'appui long : la page défile
    if (!d.moved && Math.hypot(dx, dy) < 5) return; // un simple toucher n'est pas un déplacement
    d.moved = true;
    d.to = clampXY(d.cube.x + Math.round(dx / d.cw), d.cube.y + Math.round(dy / d.ch), d.cube.w, d.cube.h);
    const tx = Math.min(Math.max(dx, -d.cube.x * d.cw), (PLAN_COLS - d.cube.w - d.cube.x) * d.cw), ty = Math.min(Math.max(dy, -d.cube.y * d.ch), (PLAN_ROWS - d.cube.h - d.cube.y) * d.ch);
    d.el.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
    d.el.style.outline = fits(floor, { ...d.to, w: d.cube.w, h: d.cube.h }, d.cube.id) ? '' : '3px solid #ef4444'; // rouge : cette place est prise, le cube reviendra
  };
  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current; if (!d || e.pointerId !== d.pid) return;
    drag.current = null; if (d.timer) clearTimeout(d.timer); lock.current = false;
    try { d.el.releasePointerCapture?.(e.pointerId); } catch { /* déjà relâché */ }
    if (d.moved && floor) change(moveCube(planRef.current, floor.id, d.cube.id, d.to.x, d.to.y));
    reset(d);
  };
  const cancel = () => { const d = drag.current; drag.current = null; lock.current = false; if (d) { if (d.timer) clearTimeout(d.timer); reset(d); } };
  const key = (e: React.KeyboardEvent<HTMLDivElement>, c: Cube) => {
    if (!floor) return;
    const step = e.shiftKey ? 3 : 1;
    const d = e.key === 'ArrowLeft' ? [-step, 0] : e.key === 'ArrowRight' ? [step, 0] : e.key === 'ArrowUp' ? [0, -step] : e.key === 'ArrowDown' ? [0, step] : null;
    if (d) { e.preventDefault(); change(moveCube(planRef.current, floor.id, c.id, c.x + d[0], c.y + d[1])); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setCubeId(c.id); }
  };

  const inCube = cube ? cube.products.filter(id => names.has(id)) : [];
  const q = norm(filter);
  const picks = cube ? products.filter(p => !cube.products.includes(p.id) && (!q || norm(p.name).includes(q))).slice(0, 8) : [];
  const unplaced = unplacedCount(plan, products.map(p => p.id));
  const found = query.trim() ? plan.floors.flatMap(f => f.cubes.filter(c => lit.cubes.has(c.id)).map(c => `${f.name.trim() || floorName(plan.floors.indexOf(f))} · ${cubeName(c)}`)) : [];

  const chips = (
    <div className="space-y-1.5 rounded-xl border border-slate-700 bg-slate-900/40 p-3" data-stock-carry>
            <p className="text-xs font-bold text-slate-200">{t('Tenez un produit (appui long) puis déposez-le sur un cube', 'Press and hold a product, then drop it on a cube')}</p>
            <input value={pfilter} onChange={e => setPfilter(e.target.value)} placeholder={t('Chercher un produit…', 'Find a product…')} aria-label={t('Chercher un produit à déposer', 'Find a product to drop')} autoComplete="off" data-stock-chip-filter className="w-full min-h-[40px] rounded-xl border border-slate-700 bg-slate-900/60 px-3 text-sm text-white" />
            <div className="flex flex-wrap gap-1.5">
              {[...products].filter(p => !norm(pfilter) || norm(p.name).includes(norm(pfilter))).sort((a, b) => Number(!!locate(plan, a.id)) - Number(!!locate(plan, b.id))).slice(0, 30).map(p => {
                const at = locate(plan, p.id);
                return <div key={p.id} role="button" tabIndex={0} data-stock-chip={p.id} title={at ? placeText(at) : t('Pas encore rangé', 'Not stored yet')} onPointerDown={e => startCarry(e, p.name, dropProduct(p.id))}
                  className={`min-h-[40px] max-w-full px-3 rounded-xl border text-sm font-semibold flex items-center gap-1.5 cursor-grab select-none ${at ? 'border-slate-700 text-slate-400 bg-slate-900/40' : 'border-amber-500 text-amber-100 bg-amber-950/40'}`}><span className="truncate">{p.name}</span>{at && <span aria-hidden="true">✓</span>}</div>;
              })}
            </div>
            <p className="text-[11px] text-slate-400">{t('Jaune = pas encore rangé. ✓ = déjà dans un cube (le déposer ailleurs le déplace).', 'Yellow = not stored yet. ✓ = already in a cube (dropping it elsewhere moves it).')}</p>
          </div>
  );
  return (
    <section className="bg-[#0f1722] border rounded-xl border-slate-700 p-3 sm:p-4 space-y-3" data-stock-plan aria-label={t('Plan du stock', 'Stock plan')}>
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-bold text-white">{t('Plan du stock', 'Stock plan')}</h2>
          <p className="text-[11px] text-slate-400">{t('Créez vos étages et vos cubes, déplacez-les du doigt, rangez vos produits dedans. Cherchez un produit : son cube s\'allume.', 'Create your floors and cubes, drag them, put your products inside. Search a product: its cube lights up.')}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={t('Fermer le plan', 'Close the plan')} data-stock-plan-close className="shrink-0 min-h-[44px] min-w-[44px] rounded-lg border border-slate-700 text-slate-200 flex items-center justify-center"><X className="w-5 h-5" aria-hidden="true" /></button>
      </div>

      {sync && (
        <div className="flex items-center gap-2 flex-wrap text-xs" data-stock-sync={sync} role="status">
          <span className={sync === 'saved' ? 'text-emerald-300' : sync === 'error' ? 'text-red-300' : sync === 'offline' ? 'text-amber-300' : 'text-slate-300'}>
            {sync === 'saved' ? t('✓ Plan enregistré, partagé avec les autres appareils', '✓ Plan saved, shared with the other devices')
              : sync === 'saving' ? t('Enregistrement…', 'Saving…')
              : sync === 'loading' ? t('Chargement du plan…', 'Loading the plan…')
              : sync === 'offline' ? t('Pas de réseau : vos changements sont gardés sur cet appareil et partiront au retour du réseau.', 'No network: your changes are kept on this device and will be sent when the network is back.')
              : t('Le plan n\'a pas pu être enregistré.', 'The plan could not be saved.')}
          </span>
          {(sync === 'offline' || sync === 'error') && onRetry && <button type="button" onClick={onRetry} data-stock-retry className="min-h-[36px] px-3 rounded-lg border border-slate-600 text-slate-200 font-semibold">{t('Réessayer', 'Retry')}</button>}
        </div>
      )}
      {notice && (
        <div role="alert" data-stock-notice={notice} className="flex items-start gap-2 rounded-lg border border-amber-500/60 bg-amber-950/40 p-2 text-xs text-amber-100">
          <span className="flex-1">{notice === 'conflict' ? t('Un autre appareil venait d\'enregistrer le plan : vous voyez maintenant sa version. Refaites votre dernier changement si besoin.', 'Another device had just saved the plan: you now see its version. Redo your last change if needed.')
            : notice === 'lost' ? t('Un plan partagé existait déjà : il remplace celui qui était seulement sur cet appareil.', 'A shared plan already existed: it replaces the one that was only on this device.')
            : t('Le serveur a refusé ce plan. Vérifiez vos étages et vos cubes, puis réessayez.', 'The server refused this plan. Check your floors and cubes, then retry.')}</span>
          {onDismissNotice && <button type="button" onClick={onDismissNotice} aria-label={t('Fermer ce message', 'Close this message')} data-stock-notice-close className="shrink-0 min-h-[32px] min-w-[32px] rounded-md border border-amber-500/60 flex items-center justify-center"><X className="w-4 h-4" aria-hidden="true" /></button>}
        </div>
      )}

      <div className="flex items-center gap-2 overflow-x-auto flex-nowrap pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label={t('Étages', 'Floors')} data-stock-floors>
        {plan.floors.map((f, i) => <button key={f.id} type="button" role="tab" aria-selected={floor?.id === f.id} onClick={() => { setFloorId(f.id); setCubeId(''); }} data-stock-floor={f.id} className={`shrink-0 ${btn} ${floor?.id === f.id ? on : off}`}>{floorName(i)}{lit.floors.has(f.id) && <span className="w-2.5 h-2.5 rounded-full bg-amber-400" aria-label={t('produit trouvé ici', 'product found here')} />}</button>)}
        <button type="button" onClick={newFloor} disabled={plan.floors.length >= MAX_FLOORS} data-stock-add-floor className={`shrink-0 ${btn} border-sky-500 text-sky-100 bg-sky-950/60`}><Plus className="w-4 h-4" aria-hidden="true" />{t('Étage', 'Floor')}</button>
      </div>

      {!floor ? (
        <p className="text-sm text-slate-300 py-6 text-center" data-stock-empty>{t('Aucun étage pour le moment. Touchez « + Étage » pour commencer.', 'No floor yet. Tap “+ Floor” to start.')}</p>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <input value={floor.name} maxLength={MAX_NAME} onChange={e => change(renameFloor(plan, floor.id, e.target.value))} placeholder={floorName(plan.floors.indexOf(floor))} aria-label={t('Nom de l\'étage', 'Floor name')} data-stock-floor-name className="flex-1 min-w-0 min-h-[40px] rounded-xl border border-slate-600 bg-slate-900/60 px-3 text-sm text-white" />
            <button type="button" onClick={delFloor} aria-label={t('Supprimer l\'étage', 'Delete floor')} data-stock-del-floor className="shrink-0 min-h-[40px] min-w-[40px] rounded-xl border border-red-500/60 text-red-300 flex items-center justify-center"><Trash2 className="w-4 h-4" aria-hidden="true" /></button>
          </div>
          <div className="flex flex-wrap gap-1.5" data-stock-add-cubes>
            {SHAPE_ORDER.map(s => <button key={s} type="button" onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } newCube(s); }} onPointerDown={e => startCarry(e, t(SHAPES[s].fr, SHAPES[s].en), dropCube(s))} disabled={floor.cubes.length >= MAX_CUBES} data-stock-add-cube={s} className={`${btn} ${off}`}><Plus className="w-4 h-4" aria-hidden="true" />{t(SHAPES[s].fr, SHAPES[s].en)}</button>)}
          </div>
          {full && <p role="alert" className="text-sm text-amber-300">{t('Plus de place sur cet étage : réduisez ou déplacez un cube, ou ouvrez un autre étage.', 'No room left on this floor: shrink or move a cube, or open another floor.')}</p>}

          <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-4 items-start space-y-3 lg:space-y-0">
            <div ref={canvas} className="relative w-full rounded-xl border border-slate-600 bg-slate-950/70 overflow-hidden select-none" data-stock-canvas
              style={{ aspectRatio: `${PLAN_COLS} / ${PLAN_ROWS}`, backgroundImage: 'linear-gradient(to right, rgba(148,163,184,.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,.16) 1px, transparent 1px)', backgroundSize: `calc(100% / ${PLAN_COLS}) calc(100% / ${PLAN_ROWS})` }}
              onClick={e => { if (e.target === e.currentTarget) setCubeId(''); }}>
              {floor.cubes.map(c => {
                const isLit = lit.cubes.has(c.id), sel = c.id === cube?.id, n = c.products.filter(id => names.has(id)).length;
                return (
                  <div key={c.id} role="button" tabIndex={0} aria-pressed={sel} aria-label={`${cubeName(c)}, ${n} ${n > 1 ? t('produits', 'products') : t('produit', 'product')}${isLit ? `, ${t('produit trouvé ici', 'product found here')}` : ''}. ${t('Glisser pour déplacer, flèches du clavier aussi.', 'Drag to move, arrow keys too.')}`}
                    data-stock-cube={c.id} {...(isLit ? { 'data-stock-lit': '' } : {})}
                    onPointerDown={e => down(e, c)} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onKeyDown={e => key(e, c)}
                    className={`absolute rounded-lg border-2 p-1 overflow-hidden touch-none cursor-grab active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:outline-white ${isLit ? 'ring-4 ring-amber-300 animate-pulse z-[3]' : sel ? 'ring-2 ring-white z-[2]' : ''}`}
                    style={{ left: `${(c.x / PLAN_COLS) * 100}%`, top: `${(c.y / PLAN_ROWS) * 100}%`, width: `${(c.w / PLAN_COLS) * 100}%`, height: `${(c.h / PLAN_ROWS) * 100}%`, background: `${c.color}cc`, borderColor: c.color }}>
                    <span className="block text-[10px] sm:text-xs font-bold text-white leading-tight break-words line-clamp-2 pointer-events-none">{cubeName(c)}</span>
                    {n > 0 && <span className="absolute bottom-0.5 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-black/60 text-white text-[10px] font-bold flex items-center justify-center pointer-events-none">{n}</span>}
                  </div>
                );
              })}
              {floor.cubes.length === 0 && <p className="absolute inset-0 flex items-center justify-center text-xs text-slate-400 text-center px-4 pointer-events-none">{t('Étage vide : ajoutez un cube ou une boîte avec les boutons ci-dessus.', 'Empty floor: add a cube or a box with the buttons above.')}</p>}
            </div>

            <div className="space-y-2 rounded-xl border border-slate-700 bg-slate-900/40 p-3" data-stock-editor>
              {!cube ? (
                <p className="text-sm text-slate-300">{t('Touchez un cube pour le modifier. Glissez-le pour le déplacer.', 'Tap a cube to edit it. Drag it to move it.')}</p>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <input value={cube.label} maxLength={MAX_NAME} onChange={e => change(renameCube(plan, floor.id, cube.id, e.target.value))} placeholder={t(SHAPES[cube.shape].fr, SHAPES[cube.shape].en)} aria-label={t('Nom du cube', 'Cube name')} data-stock-cube-name className="flex-1 min-w-0 min-h-[40px] rounded-xl border border-slate-600 bg-slate-900/60 px-3 text-sm text-white" />
                    <button type="button" onClick={delCube} aria-label={t('Supprimer le cube', 'Delete cube')} data-stock-del-cube className="shrink-0 min-h-[40px] min-w-[40px] rounded-xl border border-red-500/60 text-red-300 flex items-center justify-center"><Trash2 className="w-4 h-4" aria-hidden="true" /></button>
                  </div>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('Forme', 'Shape')} data-stock-shapes>
                    {SHAPE_ORDER.map(s => <button key={s} type="button" aria-pressed={cube.shape === s} onClick={() => change(setShape(plan, floor.id, cube.id, s))} data-stock-shape={s} className={`${btn} ${cube.shape === s ? on : off}`}>{t(SHAPES[s].fr, SHAPES[s].en)}</button>)}
                  </div>
                  <div className="grid grid-cols-2 gap-2" data-stock-size>
                    {([['w', t('Largeur', 'Width'), cube.w], ['h', t('Hauteur', 'Height'), cube.h]] as const).map(([k, label, v]) => (
                      <div key={k} className="flex items-center gap-1.5">
                        <button type="button" aria-label={`${label} −`} onClick={() => change(resizeCube(plan, floor.id, cube.id, k === 'w' ? -1 : 0, k === 'h' ? -1 : 0))} data-stock-size-minus={k} className={`${btn} ${off} px-2`}><Minus className="w-4 h-4" aria-hidden="true" /></button>
                        <span className="flex-1 text-center text-xs text-slate-300">{label} {v}</span>
                        <button type="button" aria-label={`${label} +`} onClick={() => change(resizeCube(plan, floor.id, cube.id, k === 'w' ? 1 : 0, k === 'h' ? 1 : 0))} data-stock-size-plus={k} className={`${btn} ${off} px-2`}><Plus className="w-4 h-4" aria-hidden="true" /></button>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2" role="group" aria-label={t('Couleur', 'Color')} data-stock-colors>
                    {COLORS.map(c => <button key={c} type="button" aria-pressed={cube.color === c} aria-label={`${t('Couleur', 'Color')} ${c}`} onClick={() => change(setColor(plan, floor.id, cube.id, c))} className={`w-9 h-9 rounded-full border-2 ${cube.color === c ? 'border-white' : 'border-transparent'}`} style={{ background: c }} />)}
                  </div>

                  <div className="pt-2 border-t border-slate-700 space-y-1.5" data-stock-products>
                    <p className="text-xs font-bold text-slate-200">{t('Produits dans ce cube', 'Products in this cube')} ({inCube.length})</p>
                    {inCube.length === 0 && <p className="text-xs text-slate-400">{t('Aucun produit. Ajoutez-en ci-dessous.', 'No product. Add some below.')}</p>}
                    <ul className="space-y-1">{inCube.map(id => <li key={id} className="flex items-center gap-2 text-sm text-white"><span className="flex-1 min-w-0 truncate">{names.get(id)}</span><button type="button" onClick={() => change(unassignProduct(plan, id))} aria-label={t(`Retirer ${names.get(id)} du cube`, `Remove ${names.get(id)} from the cube`)} data-stock-unassign={id} className="shrink-0 min-h-[36px] min-w-[36px] rounded-lg border border-slate-600 text-slate-300 flex items-center justify-center"><X className="w-4 h-4" aria-hidden="true" /></button></li>)}</ul>
                    <input value={filter} onChange={e => setFilter(e.target.value)} placeholder={t('Chercher un produit à ranger…', 'Find a product to store…')} aria-label={t('Chercher un produit à ranger', 'Find a product to store')} autoComplete="off" data-stock-filter className="w-full min-h-[40px] rounded-xl border border-slate-600 bg-slate-900/60 px-3 text-sm text-white" />
                    <ul className="space-y-1" data-stock-picks>{picks.map(p => { const at = placeText(locate(plan, p.id)); return <li key={p.id}><button type="button" onClick={() => change(assignProduct(plan, floor.id, cube.id, p.id))} data-stock-assign={p.id} className="w-full min-h-[40px] text-left px-3 rounded-lg border border-slate-700 bg-slate-900/60 text-sm text-white"><span className="font-semibold">{p.name}</span>{at && <span className="block text-[11px] text-amber-300">{t('Déjà : ', 'Now: ')}{at} → {t('sera déplacé ici', 'will be moved here')}</span>}</button></li>; })}</ul>
                    {picks.length === 0 && filter.trim() !== '' && <p className="text-xs text-slate-400">{t('Aucun produit ne correspond.', 'No product matches.')}</p>}
                  </div>
                </>
              )}
            </div>
          </div>
          {chipsHost ? createPortal(chips, chipsHost) : chips}
        </>
      )}

      {query.trim() !== '' && litIds.size > 0 && <p role="status" className="text-sm text-amber-200" data-stock-found>{found.length > 0 ? `${t('Trouvé ici :', 'Found here:')} ${found.slice(0, 4).join(' ; ')}${found.length > 4 ? '…' : ''}` : t('Ce produit n\'a pas encore d\'emplacement : ouvrez un cube et ajoutez-le.', 'This product has no place yet: open a cube and add it.')}</p>}
      {products.length > 0 && <p className="text-[11px] text-slate-400" data-stock-unplaced>{unplaced === 0 ? t('Tous les produits ont un emplacement.', 'Every product has a place.') : `${unplaced} ${unplaced > 1 ? t('produits sans emplacement', 'products without a place') : t('produit sans emplacement', 'product without a place')}`}</p>}
    </section>
  );
};
