// Pincer à deux doigts (ou pincement du pavé tactile = molette + Ctrl) sur la page de vente : ouvre le PLAN des zones (Réglages → Zones), où un toucher sur une zone l'ouvre.
// Règle : les deux doigts se rapprochent d'au moins 25 % (distance finale ≤ 75 % de la distance de départ). Un pincement ne compte jamais comme un glissement (`recent` reste vrai un instant).
// Utilisé par : views/PosSellerPage.tsx. Contrôlé par : npm run check:zone-plan.
import { useRef } from 'react';
import type React from 'react';

export const pinchIn = (d0: number, d1: number): boolean => d0 > 0 && d1 / d0 <= 0.75;
const RECENT_MS = 800;

export function usePinchPlan(onPinch: () => void): {
  bind: { onPointerDownCapture: (e: React.PointerEvent) => void; onPointerMoveCapture: (e: React.PointerEvent) => void; onPointerUpCapture: (e: React.PointerEvent) => void; onPointerCancelCapture: (e: React.PointerEvent) => void; onWheel: (e: React.WheelEvent) => void };
  recent: () => boolean;
} {
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const d0 = useRef(0);
  const done = useRef(false);
  const touchedAt = useRef(0);
  const wheelAt = useRef(0);
  const dist = (): number => { const a = [...pts.current.values()]; return a.length >= 2 ? Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) : 0; };
  const drop = (e: React.PointerEvent) => { pts.current.delete(e.pointerId); };
  return {
    bind: {
      onPointerDownCapture: e => {
        pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.current.size >= 2) { d0.current = dist(); done.current = false; touchedAt.current = Date.now(); }
      },
      onPointerMoveCapture: e => {
        if (!pts.current.has(e.pointerId)) return;
        pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.current.size >= 2) {
          touchedAt.current = Date.now();
          if (!done.current && pinchIn(d0.current, dist())) { done.current = true; onPinch(); }
        }
      },
      onPointerUpCapture: drop,
      onPointerCancelCapture: drop,
      onWheel: e => { if (e.ctrlKey && e.deltaY > 0 && Date.now() - wheelAt.current > RECENT_MS) { wheelAt.current = Date.now(); onPinch(); } },
    },
    recent: () => pts.current.size > 1 || Date.now() - touchedAt.current < RECENT_MS,
  };
}
