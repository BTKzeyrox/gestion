// Pincer à deux doigts (ou pincement du pavé tactile = molette + Ctrl) sur la page de vente : ouvre le PLAN des zones (Réglages → Zones, ou le plan de la Caisse du responsable), où un toucher sur une zone l'ouvre.
// Règle : les deux doigts se rapprochent d'au moins 25 % (distance finale ≤ 75 % de la distance de départ). Un pincement ne compte jamais comme un glissement (`recent` reste vrai un instant).
// Sur mobile on lit les événements TACTILES, pas les événements « pointeur » : dès que deux doigts bougent un peu en vertical, le navigateur croit à un défilement et ANNULE les événements pointeur (pointercancel), alors que les événements tactiles continuent d'arriver.
// Utilisé par : views/PosSellerPage.tsx, views/admin/PosPage.tsx. Contrôlé par : npm run check:zone-plan, npm run test:dom:pinch-plan.
import { useRef } from 'react';
import type React from 'react';

export const pinchIn = (d0: number, d1: number): boolean => d0 > 0 && d1 / d0 <= 0.75;
const RECENT_MS = 800;

type Touches = { length: number; [i: number]: { clientX: number; clientY: number } };
export const touchDistance = (t: Touches): number => (t.length >= 2 ? Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) : 0);

export function usePinchPlan(onPinch: () => void): {
  bind: { onTouchStartCapture: (e: React.TouchEvent) => void; onTouchMoveCapture: (e: React.TouchEvent) => void; onTouchEndCapture: (e: React.TouchEvent) => void; onTouchCancelCapture: (e: React.TouchEvent) => void; onWheel: (e: React.WheelEvent) => void };
  recent: () => boolean;
} {
  const d0 = useRef(0);
  const done = useRef(false);
  const fingers = useRef(0);
  const touchedAt = useRef(0);
  const wheelAt = useRef(0);
  const count = (e: React.TouchEvent) => { fingers.current = e.touches.length; };
  return {
    bind: {
      onTouchStartCapture: e => {
        count(e);
        if (e.touches.length >= 2) { d0.current = touchDistance(e.touches); done.current = false; touchedAt.current = Date.now(); }
      },
      onTouchMoveCapture: e => {
        count(e);
        if (e.touches.length >= 2) {
          touchedAt.current = Date.now();
          if (!done.current && pinchIn(d0.current, touchDistance(e.touches))) { done.current = true; onPinch(); }
        }
      },
      onTouchEndCapture: count,
      onTouchCancelCapture: count,
      onWheel: e => { if (e.ctrlKey && e.deltaY > 0 && Date.now() - wheelAt.current > RECENT_MS) { wheelAt.current = Date.now(); onPinch(); } },
    },
    recent: () => fingers.current > 1 || Date.now() - touchedAt.current < RECENT_MS,
  };
}
