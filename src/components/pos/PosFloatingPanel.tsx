// Caisse : panneau flottant qu'on DÉPLACE comme on veut (la calculatrice). On le saisit par toute sa barre du haut (doigt ou souris) ; au clavier : flèches (Maj = plus loin). Il reste toujours entièrement visible, sous la barre du site.
// Utilisé par : views/admin/PosPage.tsx. Contrôlé par : npm run check:pos-float. Règles de position : utils/posFloat.ts.
// Pour modifier : l'affichage et les gestes seulement. La position est retenue sur CET appareil (localStorage, avec try/catch) ; sans position retenue, le panneau est au coin en bas à droite (en bas sur téléphone), comme avant.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GripHorizontal, RotateCcw, X } from 'lucide-react';
import { clampPos, dragPos, FLOAT_KEY_STEP, FLOAT_KEY_STEP_BIG, parsePos, serializePos, stepPos, type Pos } from '../../utils/posFloat';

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
  const drag = useRef<{ id: number; start: Pos; from: Pos } | null>(null);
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
  const end = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    try { (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId); } catch { /* déjà relâché */ }
    save(posRef.current);
  };

  const panelCls = `fixed z-[60] rounded-2xl border border-slate-600 bg-[#0f1722] p-3 shadow-2xl max-h-[80vh] overflow-y-auto ${moved ? '' : 'left-2 right-2 sm:left-auto sm:w-80 sm:right-4 bottom-[calc(var(--bnh,0px)+0.5rem)]'}`;
  return (
    <div ref={ref} className={panelCls} style={moved ? { left: pos!.x, top: pos!.y, width: 'min(20rem, calc(100vw - 1rem))' } : undefined} data-pos-float {...(moved ? { 'data-pos-float-moved': true } : {})} {...extra}>
      <div
        className="sticky top-0 z-10 bg-[#0f1722] -mx-3 -mt-3 px-3 pt-3 pb-2 flex items-center gap-1 touch-none select-none cursor-grab active:cursor-grabbing"
        data-pos-float-header
        onPointerDown={e => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          if ((e.target as Element).closest('[data-pos-float-reset],[data-pos-float-close]')) return; // ↺ et ✕ sont de vrais boutons, pas la poignée
          const start = currentPos();
          drag.current = { id: e.pointerId, start, from: { x: e.clientX, y: e.clientY } };
          try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* sans capture le glissement marche quand même */ }
          setPos(place(start));
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (!d || e.pointerId !== d.id) return;
          setPos(place(dragPos(d.start, d.from, { x: e.clientX, y: e.clientY })));
        }}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <button
          type="button"
          aria-label={moveLabel}
          title={moveLabel}
          data-pos-float-handle
          className="flex-1 min-h-[44px] flex items-center gap-2 rounded-lg text-left text-sm font-bold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
          onKeyDown={e => {
            const next = stepPos(currentPos(), e.key, e.shiftKey ? FLOAT_KEY_STEP_BIG : FLOAT_KEY_STEP);
            if (!next) return;
            e.preventDefault();
            const p = place(next);
            setPos(p); save(p);
          }}
        >
          <GripHorizontal className="w-5 h-5 text-slate-400 shrink-0" aria-hidden="true" />
          {icon}{title}
        </button>
        {moved && (
          <button type="button" onClick={() => { setPos(null); save(null); }} aria-label={resetLabel} title={resetLabel} data-pos-float-reset className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-300"><RotateCcw className="w-4 h-4" /></button>
        )}
        <button type="button" onClick={onClose} aria-label={closeLabel} data-pos-float-close className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-slate-300"><X className="w-5 h-5" /></button>
      </div>
      {children}
    </div>
  );
};
