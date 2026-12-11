// Glissement horizontal d'un doigt (ou d'une souris) sur un élément : gauche ou droite. Le défilement vertical reste celui du navigateur (mettre `touch-pan-y` sur l'élément).
// Un glissement doit être net : au moins 60 px, plus horizontal que vertical, et rapide. Un champ de saisie ou un bouton touché au départ ne glisse pas.
// Utilisé par : views/PosSellerPage.tsx (passer d'une zone à l'autre).
import { useRef } from 'react';
import type React from 'react';

export const swipeOf = (dx: number, dy: number, ms: number): 'left' | 'right' | null => (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && ms <= 700 ? (dx < 0 ? 'left' : 'right') : null);

export function useSwipe(onSwipe: (dir: 'left' | 'right') => void): { onPointerDown: (e: React.PointerEvent) => void; onPointerUp: (e: React.PointerEvent) => void; onPointerCancel: () => void } {
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  return {
    onPointerDown: e => { start.current = (e.target as HTMLElement)?.closest?.('input,textarea,select') ? null : { x: e.clientX, y: e.clientY, t: Date.now() }; },
    onPointerUp: e => { const s = start.current; start.current = null; if (!s) return; const d = swipeOf(e.clientX - s.x, e.clientY - s.y, Date.now() - s.t); if (d) onSwipe(d); },
    onPointerCancel: () => { start.current = null; },
  };
}
