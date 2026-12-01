// Caisse : historique de la calculatrice, EFFACÉ AUTOMATIQUEMENT après 1 heure (même si le site est fermé : l'heure de chaque calcul est retenue, et le vieux est retiré à l'ouverture, toutes les 30 s et au retour sur l'onglet).
// Utilisé par : components/pos/PosCalculator.tsx. Contrôlé par : npm run check:pos-calc (règles + magasin avec horloge simulée) et l'essai manuel scripts/manual/pos-calc-dom.tsx.
// Pour modifier : `HISTORY_TTL_MS` (durée de vie), `HISTORY_MAX` (nombre de lignes). Le stockage est sur CET appareil seulement (localStorage, toujours en try/catch) : rien ne part sur le serveur.
export const HISTORY_TTL_MS = 60 * 60 * 1000;
export const HISTORY_MAX = 30;
export const HISTORY_KEY = 'delta_pos_calc_history';
export const HISTORY_TICK_MS = 30_000;
const FUTURE_SKEW_MS = 60_000; // une horloge réglée en avance : on tolère une minute, pas plus

export interface HistoryEntry { id: string; expr: string; result: string; at: number }
const RESULT_RE = /^-?\d+(,\d+)?$/;
const EMPTY: HistoryEntry[] = [];

/** Retire ce qui a 1 h ou plus (à 59 min 59 s la ligne reste, à 60 min pile elle part), les heures fausses ou dans le futur ; plus récent d'abord ; 30 lignes au plus. */
export function pruneHistory(list: HistoryEntry[], now: number): HistoryEntry[] {
  return list
    .filter(e => e && Number.isFinite(e.at) && e.at <= now + FUTURE_SKEW_MS && now - e.at < HISTORY_TTL_MS)
    .sort((a, b) => b.at - a.at)
    .slice(0, HISTORY_MAX);
}

/** Ajoute un calcul en tête. Refuse un résultat qui n'est pas un nombre, coupe une expression trop longue, ignore un doublon à moins de 2 s (double toucher sur « = »). */
export function addEntry(list: HistoryEntry[], draft: { expr: string; result: string }, now: number, id?: string): HistoryEntry[] {
  const expr = String(draft?.expr ?? '').trim().slice(-80), result = String(draft?.result ?? '');
  if (!expr || !RESULT_RE.test(result)) return pruneHistory(list, now);
  const top = list[0];
  if (top && top.expr === expr && top.result === result && now - top.at < 2000) return pruneHistory(list, now);
  return pruneHistory([{ id: id || `${now}-${list.length}`, expr, result, at: now }, ...list], now);
}

/** Relit le texte enregistré : ignore tout ce qui est cassé ou pas du bon type, retire le périmé. Ne plante jamais. */
export function parseHistory(raw: unknown, now: number): HistoryEntry[] {
  if (typeof raw !== 'string' || !raw) return EMPTY;
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return EMPTY;
    const ok = v.filter((e): e is HistoryEntry => !!e && typeof e === 'object' && typeof e.id === 'string' && typeof e.expr === 'string' && e.expr.length > 0 && e.expr.length <= 80 && typeof e.result === 'string' && RESULT_RE.test(e.result) && typeof e.at === 'number');
    return pruneHistory(ok, now);
  } catch { return EMPTY; }
}
export const serializeHistory = (list: HistoryEntry[]): string => JSON.stringify(list);
/** Minutes restantes avant l'effacement d'une ligne (au moins 1 tant qu'elle existe). */
export const minutesLeft = (e: HistoryEntry, now: number): number => Math.max(0, Math.ceil((e.at + HISTORY_TTL_MS - now) / 60000));

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
interface StoreOpts {
  storage?: () => StorageLike | null; now?: () => number; key?: string; tickMs?: number;
  setIntervalFn?: (fn: () => void, ms: number) => unknown; clearIntervalFn?: (h: unknown) => void;
  onVisible?: (fn: () => void) => () => void; // appelé quand l'onglet redevient visible
}
/** Le magasin d'historique (un seul pour tout le site : le panneau et la fenêtre « Encaisser » voient la même liste). Compatible useSyncExternalStore. */
export function createHistoryStore(opts: StoreOpts = {}) {
  const getStorage = opts.storage || (() => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } });
  const now = opts.now || (() => Date.now());
  const key = opts.key || HISTORY_KEY;
  const tickMs = opts.tickMs ?? HISTORY_TICK_MS;
  const setI = opts.setIntervalFn || ((fn, ms) => setInterval(fn, ms));
  const clearI = opts.clearIntervalFn || ((h) => clearInterval(h as ReturnType<typeof setInterval>));
  const subs = new Set<() => void>();
  let list: HistoryEntry[] | null = null;
  let timer: unknown = null, offVisible: (() => void) | null = null, counter = 0;

  const persist = () => { try { const s = getStorage(); if (!s) return; if (list && list.length) s.setItem(key, serializeHistory(list)); else s.removeItem(key); } catch { /* stockage refusé : l'historique vit seulement dans la page */ } };
  const load = (): HistoryEntry[] => {
    if (list) return list;
    let raw: string | null = null;
    try { raw = getStorage()?.getItem(key) ?? null; } catch { raw = null; }
    const parsed = parseHistory(raw, now());
    list = parsed.length ? parsed : EMPTY;
    if (raw !== null && JSON.stringify(parsed) !== raw) persist(); // le périmé est vraiment retiré du stockage
    return list;
  };
  const emit = () => subs.forEach(fn => fn());
  const prune = () => { const cur = load(); const next = pruneHistory(cur, now()); if (next.length !== cur.length) { list = next.length ? next : EMPTY; persist(); emit(); } };
  const store = {
    getSnapshot: (): HistoryEntry[] => load(),
    getServerSnapshot: (): HistoryEntry[] => EMPTY,
    subscribe(fn: () => void): () => void {
      subs.add(fn);
      if (subs.size === 1) {
        prune(); // au retour sur l'écran : le périmé part tout de suite
        timer = setI(prune, tickMs);
        offVisible = opts.onVisible ? opts.onVisible(prune) : (typeof document !== 'undefined' && typeof document.addEventListener === 'function' ? (() => { const h = () => { if (!document.hidden) prune(); }; document.addEventListener('visibilitychange', h); return () => document.removeEventListener('visibilitychange', h); })() : null);
      }
      return () => { subs.delete(fn); if (subs.size === 0) { if (timer !== null) clearI(timer); timer = null; if (offVisible) offVisible(); offVisible = null; } };
    },
    add(draft: { expr: string; result: string }): void {
      const cur = load();
      const next = addEntry(cur, draft, now(), `${now()}-${counter++}`);
      if (JSON.stringify(next) === JSON.stringify(cur)) return; // refusé ou doublon : rien ne change
      list = next; persist(); emit();
    },
    clear(): void { if (load().length === 0) return; list = EMPTY; persist(); emit(); },
    prune,
    /** Pour les essais : nombre d'abonnés et minuterie active. */
    _debug: () => ({ subs: subs.size, timer: timer !== null }),
  };
  return store;
}
export const calcHistory = createHistoryStore();
