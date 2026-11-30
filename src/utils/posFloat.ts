// Caisse : règles pures d'un panneau flottant qu'on DÉPLACE comme on veut (la calculatrice) : garder le panneau visible, coin par défaut, position retenue sur l'appareil, flèches du clavier, glisser.
// Utilisé par : components/pos/PosFloatingPanel.tsx. Contrôlé par : npm run check:pos-float.
// Pour modifier : toutes les positions sont en pixels écran (x = gauche, y = haut) ; `top` est la place prise en haut par la barre du site (--hdr), pour que le panneau ne passe jamais dessous.
export interface Pos { x: number; y: number }
export interface Box { w: number; h: number }
export const FLOAT_MARGIN = 8;
export const FLOAT_KEY_STEP = 16;
export const FLOAT_KEY_STEP_BIG = 64;

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Garde le panneau ENTIÈREMENT visible : x entre la marge et (largeur écran − largeur panneau − marge), y entre `top` et (hauteur écran − hauteur panneau − marge). Plus grand que la place : collé en haut à gauche, jamais négatif. Une valeur fausse (NaN…) = le coin en bas à droite. */
export function clampPos(pos: Pos, size: Box, view: Box, top: number = FLOAT_MARGIN, margin: number = FLOAT_MARGIN): Pos {
  const maxX = Math.max(margin, view.w - size.w - margin);
  const maxY = Math.max(top, view.h - size.h - margin);
  const x = fin(pos?.x) ? pos.x : maxX, y = fin(pos?.y) ? pos.y : maxY;
  return { x: Math.round(Math.min(Math.max(x, margin), maxX)), y: Math.round(Math.min(Math.max(y, top), maxY)) };
}

/** Nouvelle position pendant un glissement : départ du panneau + déplacement du doigt ou de la souris (de `from` à `to`). */
export const dragPos = (start: Pos, from: Pos, to: Pos): Pos => ({ x: start.x + (to.x - from.x), y: start.y + (to.y - from.y) });

/** Flèches du clavier : décale de `step` pixels ; une autre touche : null (rien à faire). */
export function stepPos(pos: Pos, key: string, step: number = FLOAT_KEY_STEP): Pos | null {
  switch (key) {
    case 'ArrowLeft': return { x: pos.x - step, y: pos.y };
    case 'ArrowRight': return { x: pos.x + step, y: pos.y };
    case 'ArrowUp': return { x: pos.x, y: pos.y - step };
    case 'ArrowDown': return { x: pos.x, y: pos.y + step };
    default: return null;
  }
}

/** Position retenue sur l'appareil (texte JSON) : null si absente, cassée, ou pas faite de deux nombres raisonnables. Ne plante jamais. */
export function parsePos(raw: unknown): Pos | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object' || !fin(v.x) || !fin(v.y) || Math.abs(v.x) > 100000 || Math.abs(v.y) > 100000) return null;
    return { x: Math.round(v.x), y: Math.round(v.y) };
  } catch { return null; }
}
export const serializePos = (pos: Pos): string => JSON.stringify({ x: Math.round(pos.x), y: Math.round(pos.y) });
