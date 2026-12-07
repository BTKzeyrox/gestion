// Plan du stock du vendeur : garde le plan du stockage choisi, le PARTAGE par le serveur (routes pos-plan et pos-plan-save, table df_stock_plans) et en garde une copie sur l'appareil (par stockPlanDevice, seule porte vers le stockage local).
// Utilisé par : views/PosSellerPage.tsx. Règles pures : utils/stockPlan.ts (le plan) et utils/stockPlanSync.ts (appareil ↔ serveur). Contrôlé par : npm run check:stock-plan ; essai avec deux appareils : npm run test:dom:stock-plan-sync.
// Déroulement : à l'ouverture on montre tout de suite la copie de l'appareil, puis on lit le serveur (le serveur gagne). Chaque changement est écrit tout de suite sur l'appareil et part au serveur 0,7 s après le dernier (un seul envoi à la fois).
// Sans réseau : les changements restent sur l'appareil (« dirty ») et repartent au retour du réseau. Conflit (un autre appareil a enregistré entre-temps) : RIEN n'est écrasé, on affiche le plan du serveur et on le dit.
import { useCallback, useEffect, useRef, useState } from 'react';
import { db } from '../db/store';
import { emptyPlan, type Plan } from './stockPlan';
import { loadEntries, saveEntries } from './stockPlanDevice';
import { decideLoad, emptyEntry, isTransient, samePlan, type PlanEntry, type PlanNotice, type SyncState } from './stockPlanSync';

export interface StockPlanApi { plan: Plan; setPlan: (next: Plan) => void; sync: SyncState; notice: PlanNotice; retry: () => void; dismissNotice: () => void }
const SAVE_DELAY_MS = 700, RETRY_MS = 8000, REFRESH_MS = 30000;

/** `spaceId` vide = pas encore de stockage : plan vide, rien n'est lu ni écrit. `active` = le plan est ouvert à l'écran : il se rafraîchit alors (à l'ouverture, au retour sur l'onglet, toutes les 30 s s'il n'y a rien à envoyer). */
export function useStockPlan(spaceId: string, active = true): StockPlanApi {
  const [entries, setEntries] = useState<Record<string, PlanEntry>>(() => loadEntries());
  const ref = useRef(entries); ref.current = entries;
  const [sync, setSync] = useState<SyncState>('loading');
  const [notice, setNotice] = useState<PlanNotice>('');
  const space = useRef(spaceId); space.current = spaceId;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = useRef(false);
  const alive = useRef(true);
  const loadedFor = useRef(''); // le stockage dont le serveur a déjà répondu : tant que ce n'est pas fait, on ne renvoie rien (on LIT d'abord, puis on décide)

  const commit = useCallback((id: string, e: PlanEntry) => {
    const merged = { ...ref.current, [id]: e };
    ref.current = merged; setEntries(merged); saveEntries(merged);
  }, []);
  const clearTimers = () => { if (timer.current) clearTimeout(timer.current); if (retryTimer.current) clearTimeout(retryTimer.current); timer.current = null; retryTimer.current = null; };

  const flush = useCallback(async (id: string): Promise<void> => {
    if (!id || busy.current) return;
    const e = ref.current[id];
    if (!e || !e.dirty) return;
    busy.current = true; if (space.current === id && alive.current) setSync('saving');
    let r: Awaited<ReturnType<typeof db.posSellerPlanSave>>;
    try { r = await db.posSellerPlanSave(id, e.plan, e.version); } catch { r = { ok: false, status: 0, conflict: false, plan: e.plan, version: e.version }; }
    busy.current = false;
    const here = space.current === id && alive.current;
    if (r.ok && r.conflict) { commit(id, { plan: r.plan, version: r.version, dirty: false }); if (here) { setNotice('conflict'); setSync('saved'); } return; }
    if (r.ok) {
      const cur = ref.current[id] ?? e;
      if (samePlan(cur.plan, e.plan)) { commit(id, { plan: samePlan(r.plan, e.plan) ? e.plan : r.plan, version: r.version, dirty: false }); if (here) setSync('saved'); }
      else { commit(id, { plan: cur.plan, version: r.version, dirty: true }); if (here) timer.current = setTimeout(() => void flush(id), 0); } // le vendeur a encore changé pendant l'envoi : on renvoie, en partant de la nouvelle version
      return;
    }
    if (isTransient(r.status)) { if (here) { setSync('offline'); retryTimer.current = setTimeout(() => void flush(id), RETRY_MS); } return; }
    if (here) { setSync('error'); setNotice('rejected'); }
  }, [commit]);

  const load = useCallback(async (id: string): Promise<void> => {
    if (!id) return;
    let r: Awaited<ReturnType<typeof db.posSellerPlan>>;
    try { r = await db.posSellerPlan(id); } catch { r = { ok: false, status: 0, plan: emptyPlan(), version: 0 }; }
    if (space.current !== id || !alive.current) return;
    if (!r.ok) { if (isTransient(r.status)) { setSync('offline'); if (ref.current[id]?.dirty) retryTimer.current = setTimeout(() => void flush(id), RETRY_MS); } else setSync('error'); return; }
    loadedFor.current = id;
    const local = ref.current[id] ?? null;
    const act = decideLoad(local, { plan: r.plan, version: r.version });
    if (act.kind === 'push-local' && local) { commit(id, { ...local, version: act.base, dirty: true }); setSync('saving'); void flush(id); return; }
    if (act.kind === 'lost') setNotice('lost');
    if (!local || local.dirty || local.version !== r.version || !samePlan(local.plan, r.plan)) commit(id, { plan: r.plan, version: r.version, dirty: false });
    setSync('saved');
  }, [commit, flush]);

  // changement de stockage : on repart de zéro pour ce stockage
  useEffect(() => {
    alive.current = true; clearTimers(); setNotice('');
    if (!spaceId) { setSync('saved'); return; }
    setSync('loading'); void load(spaceId);
    return () => { alive.current = false; if (timer.current) { clearTimeout(timer.current); timer.current = null; void flush(spaceId); } clearTimers(); }; // un changement en attente part avant de fermer
  }, [spaceId, load, flush]);

  // plan ouvert à l'écran : il se rafraîchit ; réseau de retour : on envoie ou on relit
  useEffect(() => {
    if (!spaceId) return;
    const refresh = () => { if (loadedFor.current !== spaceId) { if (!busy.current) void load(spaceId); return; } const e = ref.current[spaceId]; if (e?.dirty) void flush(spaceId); else if (active && !busy.current) void load(spaceId); };
    if (active && loadedFor.current === spaceId) refresh(); // à l'ouverture du stockage, le premier chargement (ci-dessus) décide ; ici on ne fait que les rafraîchissements suivants
    const iv = active ? setInterval(() => { const e = ref.current[spaceId]; if (!e?.dirty && !busy.current) void load(spaceId); }, REFRESH_MS) : null;
    const vis = () => { if (typeof document !== 'undefined' && !document.hidden) refresh(); };
    window.addEventListener('online', refresh); document.addEventListener('visibilitychange', vis);
    return () => { if (iv) clearInterval(iv); window.removeEventListener('online', refresh); document.removeEventListener('visibilitychange', vis); };
  }, [spaceId, active, load, flush]);

  const setPlan = useCallback((next: Plan) => {
    const id = space.current; if (!id) return;
    const cur = ref.current[id] ?? emptyEntry();
    if (samePlan(cur.plan, next)) return;
    commit(id, { plan: next, version: cur.version, dirty: true });
    setSync('saving'); setNotice(n => (n === 'rejected' ? '' : n));
    if (timer.current) clearTimeout(timer.current);
    if (retryTimer.current) { clearTimeout(retryTimer.current); retryTimer.current = null; }
    timer.current = setTimeout(() => { timer.current = null; void flush(id); }, SAVE_DELAY_MS);
  }, [commit, flush]);
  const retry = useCallback(() => { const id = space.current; if (!id) return; if (ref.current[id]?.dirty) void flush(id); else { setSync('loading'); void load(id); } }, [flush, load]);
  const dismissNotice = useCallback(() => setNotice(''), []);
  return { plan: (spaceId ? entries[spaceId]?.plan : undefined) ?? emptyPlan(), setPlan, sync, notice, retry, dismissNotice };
}
