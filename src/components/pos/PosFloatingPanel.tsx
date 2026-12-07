// Caisse : panneau flottant qu'on DÉPLACE comme on veut (la calculatrice). On le saisit par toute sa barre du haut (doigt ou souris) ; au clavier : flèches (Maj = plus loin). Il reste toujours entièrement visible, sous la barre du site.
// Utilisé par : views/admin/PosPage.tsx. Contrôlé par : npm run check:pos-float. Règles de position : utils/posFloat.ts.
// PERFORMANCE (petites tablettes) : pendant le glissement, AUCUN rendu React et AUCUNE mesure de la page : tout est mesuré UNE fois au début, la position est appliquée avec `transform` (pas de mise en page), au plus UNE fois par image (requestAnimationFrame). La position (left/top) n'est écrite qu'au relâchement.
// Pour modifier : l'affichage et les gestes seulement. La position est retenue sur CET appareil (localStorage, avec try/catch) ; sans position retenue, le panneau est au coin en bas à droite (en bas sur téléphone), comme avant.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { GripHorizontal, RotateCcw, X } from 'lucide-react';
import { clampPos, dragPos, FLOAT_KEY_STEP, FLOAT_KEY_STEP_BIG, parsePos, serializePos, stepPos, type Box, type Pos } from '../../utils/posFloat';

export const FLOAT_STORAGE_KEY = 'delta_pos_calc_pos';
interface Props {
  title: string; icon?: React.ReactNode;
  onClose: () => void; closeLabel: string; moveLabel: string; resetLabel: string;
  storageKey?: string;
  extra?: Record<string, string | boolean>; // attributs data-* de test (ex. data-pos-calc-panel)
  children: React.ReactNode;
}

const cssPx = (name: string, fallback: number): number => {
  try { const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)); return Number.isFinite(v) ? v : fallback; } catch { return fallback; }
};

export const PosFloatingPanel: React.FC<Props> = ({ title, icon, onClose, closeLabel, moveLabel, resetLabel, storageKey = FLOAT_STORAGE_KEY, extra, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  // Glissement en cours : tout est mesuré une seule fois au début (taille du panneau, de l'écran, barre du haut) ; `last` = dernier point du doigt, `cur` = dernière position appliquée.
  const drag = useRef<{ id: number; start: Pos; from: Pos; size: Box; view: Box; top: number; last: Pos; cur: Pos; raf: number | null } | null>(null);
  const [pos, setPos] = useState<Pos | null>(null); // null = place par défaut (coin), sinon position choisie en pixels
  const posRef = useRef<Pos | null>(null);
  posRef.current = pos;

  const place = useCallback((p: Pos): Pos => {
    const r = ref.current?.getBoundingClientRect();
    return clampPos(p, { w: r?.width || 320, h: r?.height || 400 }, { w: window.innerWidth, h: window.innerHeight }, cssPx('--hdr', 65) + 4);
  }, []);
  const save = (p: Pos | null) => { try { if (p) localStorage.setItem(storageKey, serializePos(p)); else localStorage.removeItem(storageKey); } catch { /* stockage refusé : la position n'est juste pas retenue */ } };

  // Position retenue : appliquée avant le premier affichage (pas de saut visible)
  useLayoutEffect(() => {
    let raw: string | null = null;
    try { raw = localStorage.getItem(storageKey); } catch { raw = null; }
    const saved = parsePos(raw);
    if (saved) setPos(place(saved));
  }, [place, storageKey]);

  // Écran qui change de taille (rotation, fenêtre redimensionnée) : le panneau reste visible
  const moved = pos !== null;
  useEffect(() => {
    if (!moved) return;
    const fix = () => setPos(p => (p ? place(p) : p));
    window.addEventListener('resize', fix);
    window.visualViewport?.addEventListener('resize', fix);
    return () => { window.removeEventListener('resize', fix); window.visualViewport?.removeEventListener('resize', fix); };
  }, [moved, place]);

  const currentPos = (): Pos => {
    if (posRef.current) return posRef.current;
    const r = ref.current?.getBoundingClientRect();
    return { x: r?.left ?? 0, y: r?.top ?? 0 };
  };
  // Applique la position courante du glissement avec `transform` : le navigateur déplace le panneau sans refaire la mise en page ni repeindre.
  const applyDrag = (d: NonNullable<typeof drag.current>) => {
    d.raf = null;
    d.cur = clampPos(dragPos(d.start, d.from, d.last), d.size, d.view, d.top);
    const el = ref.current;
    if (el) el.style.transform = `translate3d(${d.cur.x - d.start.x}px, ${d.cur.y - d.start.y}px, 0)`;
  };
  const end = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (d.raf !== null) cancelAnimationFrame(d.raf);
    try { (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId); } catch { /* déjà relâché */ }
    applyDrag(d); // le dernier point du doigt compte, même si l'image n'était pas encore dessinée
    const el = ref.current;
    const movedNow = d.cur.x !== d.start.x || d.cur.y !== d.start.y;
    if (movedNow) {
      flushSync(() => setPos(d.cur)); // UNE seule écriture de left/top, tout de suite : pas de saut visible quand on retire le transform
      save(d.cur);
    }
    if (el) { el.style.transform = ''; el.style.willChange = ''; }
  };
  useEffect(() => () => { const d = drag.current; if (d && d.raf !== null) cancelAnimationFrame(d.raf); }, []); // panneau fermé en plein glissement

  const panelCls = `fixed z-[60] rounded-2xl border border-slate-600 bg-[#0f1722] p-3 shadow-2xl max-h-[80vh] overflow-y-auto ${moved ? '' : 'left-2 right-2 sm:left-auto sm:w-80 sm:right-4 bottom-[calc(var(--bnh,0px)+0.5rem)]'}`;
  return (
    <div ref={ref} className={panelCls} style={moved ? { left: pos!.x, top: pos!.y, width: 'min(20rem, calc(100vw - 1rem))' } : undefined} data-pos-float {...(moved ? { 'data-pos-float-moved': true } : {})} {...extra}>
      <div
        className="sticky top-0 z-10 bg-[#0f1722] -mx-3 -mt-3 px-3 pt-3 pb-2 flex items-center gap-1 touch-none select-none cursor-grab active:cursor-grabbing"
        data-pos-float-header
        onPointerDown={e => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          if ((e.target as Element).closest('[data-pos-float-reset],[data-pos-float-close]')) return; // ↺ et ✕ sont de vrais boutons, pas la poignée
          const el = ref.current;
          if (!el) return;
          const r = el.getBoundingClientRect(); // les seules mesures du glissement : une fois, ici
          const start = { x: r.left, y: r.top };
          drag.current = { id: e.pointerId, start, from: { x: e.clientX, y: e.clientY }, size: { w: r.width || 320, h: r.height || 400 }, view: { w: window.innerWidth, h: window.innerHeight }, top: cssPx('--hdr', 65) + 4, last: { x: e.clientX, y: e.clientY }, cur: start, raf: null };
          el.style.willChange = 'transform'; // le panneau passe sur sa propre couche seulement pendant le glissement (pas de mémoire gardée ensuite)
          try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* sans capture le glissement marche quand même */ }
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (!d || e.pointerId !== d.id) return;
          d.last = { x: e.clientX, y: e.clientY }; // on retient seulement le dernier point ; le dessin se fait au plus une fois par image
          if (d.raf === null) d.raf = requestAnimationFrame(() => applyDrag(d));
        }}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <button
          type="button"
          aria-label={moveLabel}
          title={moveLabel}
          data-pos-float-handle
          className="flex-1 min-h-[48px] flex items-center justify-center gap-2 rounded-lg border-2 border-dashed border-amber-400/70 bg-amber-400/10 text-sm font-bold text-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
          onKeyDown={e => {
            const next = stepPos(currentPos(), e.key, e.shiftKey ? FLOAT_KEY_STEP_BIG : FLOAT_KEY_STEP);
            if (!next) return;
            e.preventDefault();
            const p = place(next);
            setPos(p); save(p);
          }}
        >
          <GripHorizontal className="w-8 h-8 text-amber-300 shrink-0" strokeWidth={3} aria-hidden="true" data-pos-float-grip />
          <span className="sr-only">{icon}{title}</span>
        </button>
        {moved && (
          <button type="button" onClick={() => { setPos(null); save(null); }} aria-label={resetLabel} title={resetLabel} data-pos-float-reset className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-300"><RotateCcw className="w-4 h-4" /></button>
        )}
        <button type="button" onClick={onClose} aria-label={closeLabel} title={closeLabel} data-pos-float-close className="min-h-[48px] min-w-[56px] ml-1 rounded-lg bg-red-600 hover:bg-red-500 active:scale-95 text-white flex items-center justify-center shadow"><X className="w-7 h-7" strokeWidth={3} /></button>
      </div>
      {children}
    </div>
  );
};
