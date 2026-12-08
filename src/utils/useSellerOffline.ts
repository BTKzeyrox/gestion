// Caisse du vendeur HORS LIGNE (C14) : branche la file des ventes (règles : utils/posSellerOffline.ts) sur la page. Garde la file sur l'appareil par utils/posSellerDevice.ts (la page ne touche JAMAIS le stockage local).
// Utilisé par : views/PosSellerPage.tsx. Contrôlé par : npm run check:pos-offline (règles) et check:pos-seller (branchement).
// Envoi : au retour du réseau (événement `online`), au retour sur l'écran, au chargement, à la demande (« Envoyer maintenant »), et un nouvel essai 30 s après un échec TANT QU'il reste des ventes en attente.
// Jamais deux envois en même temps. Jamais de lecture répétée quand il n'y a rien à envoyer (aucun minuteur sans vente en attente).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SellerProduct } from './posSeller';
import { dropReview, enqueue, expireOld, flushPending, retryReview, withProducts, type DiscountCfg, type FlushStats, type OfflineBox, type PendingSale, type SendResult } from './posSellerOffline';
import { loadBox, saveBox } from './posSellerDevice';

const RETRY_MS = 30_000;
export type QueueResult = 'ok' | 'full' | 'storage';

export function useSellerOffline(ownerId: string, send: (s: PendingSale) => Promise<SendResult>, onFlushed: (st: FlushStats) => void) {
  const boxRef = useRef<OfflineBox>(loadBox(ownerId));
  const [box, setBox] = useState<OfflineBox>(boxRef.current);
  const [flushing, setFlushing] = useState(false);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const sendRef = useRef(send), doneRef = useRef(onFlushed);
  sendRef.current = send; doneRef.current = onFlushed;

  /** Garde la nouvelle file (appareil d'abord). `must` : si l'appareil refuse d'écrire, on ne fait PAS comme si c'était gardé. */
  const commit = useCallback((next: OfflineBox, must: boolean): boolean => {
    if (next === boxRef.current) return true;
    const saved = saveBox(next);
    if (!saved && must) return false;
    boxRef.current = next;
    if (alive.current) setBox(next);
    return true;
  }, []);

  const clearTimer = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  const flushNow = useCallback(async (): Promise<void> => {
    if (busy.current || !ownerId) return;
    commit(expireOld(boxRef.current, Date.now()), false);
    if (!boxRef.current.pending.length) return;
    busy.current = true; clearTimer(); if (alive.current) setFlushing(true);
    let st: FlushStats = { sent: 0, review: 0, stopped: false };
    try { st = await flushPending(() => boxRef.current, f => { commit(f(boxRef.current), false); }, s => sendRef.current(s)); }
    finally { busy.current = false; if (alive.current) setFlushing(false); }
    if (st.sent > 0 || st.review > 0) doneRef.current(st);
    if (boxRef.current.pending.length > 0 && st.stopped && alive.current) timer.current = setTimeout(() => { timer.current = null; void flushNow(); }, RETRY_MS); // un seul minuteur, seulement s'il reste des ventes
  }, [ownerId, commit]);

  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimer(); }; }, []);
  useEffect(() => { // au chargement, au retour du réseau, au retour sur l'écran
    void flushNow();
    const go = () => { void flushNow(); };
    const vis = () => { if (typeof document !== 'undefined' && !document.hidden) go(); };
    window.addEventListener('online', go); document.addEventListener('visibilitychange', vis);
    return () => { window.removeEventListener('online', go); document.removeEventListener('visibilitychange', vis); };
  }, [flushNow]);

  /** Garde la vente sur l'appareil. 'full' = file pleine, 'storage' = l'appareil refuse d'écrire : dans les deux cas la vente n'est PAS gardée et la personne le voit. */
  const queueSale = useCallback((sale: PendingSale): QueueResult => {
    if (!ownerId) return 'storage';
    const e = enqueue(boxRef.current, sale);
    if (!e.ok) return 'full';
    if (e.duplicate) return 'ok';
    if (!commit(e.box, true)) return 'storage';
    if (!timer.current && !busy.current) timer.current = setTimeout(() => { timer.current = null; void flushNow(); }, RETRY_MS);
    return 'ok';
  }, [ownerId, commit, flushNow]);

  const cacheProducts = useCallback((list: SellerProduct[], discount?: DiscountCfg, spaces?: Record<string, string>, mySpace?: string | null) => { if (ownerId) commit(withProducts(boxRef.current, list, new Date().toISOString(), discount, spaces, mySpace), false); }, [ownerId, commit]);
  /** Dernière liste de produits lue au serveur (fonction stable : lire la liste ne redessine ni ne relance rien). */
  const cachedProducts = useCallback(() => boxRef.current.products, []);
  const retryReviewSale = useCallback((id: string) => { commit(retryReview(boxRef.current, id), false); void flushNow(); }, [commit, flushNow]);
  const dropReviewSale = useCallback((id: string) => { commit(dropReview(boxRef.current, id), false); }, [commit]);

  return { box, flushing, flushNow, queueSale, cacheProducts, cachedProducts, retryReviewSale, dropReviewSale };
}
