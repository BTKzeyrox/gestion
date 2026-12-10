// Caisse : petit « événement » qui dit à l'animation (components/pos/PosFlash.tsx) quoi montrer : vente validée ou refusée. Aucun rendu de la page entière.
// Utilisé par : views/admin/PosPage.tsx, views/PosSellerPage.tsx (envoi) ; PosFlash.tsx (écoute). Le son est joué ici aussi (suit le réglage « Son »).
import { playFail, playOk } from './posSound';

export type FlashKind = 'ok' | 'fail';
export interface FlashEvent { kind: FlashKind; n: number }
let ev: FlashEvent | null = null;
let n = 0;
const subs = new Set<() => void>();
export const posFlash = {
  get: (): FlashEvent | null => ev,
  subscribe(fn: () => void): () => void { subs.add(fn); return () => { subs.delete(fn); }; },
  clear(): void { if (ev) { ev = null; subs.forEach(f => f()); } },
};
function send(kind: FlashKind): void { ev = { kind, n: ++n }; subs.forEach(f => f()); }
export const posSaleOk = (): void => { playOk(); send('ok'); };
export const posSaleFail = (): void => { playFail(); send('fail'); };
