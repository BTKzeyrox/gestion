// Tri de la grille de la Caisse (C10, étape P1) : règles pures, sans écran ni réseau.
// Utilisé par : utils/pos.ts (searchProducts), components/pos/PosSortBar.tsx (les puces), views/admin/PosPage.tsx (réglage gardé sur l'appareil).
// Contrôlé par : npm run check:pos-sort. Plan : TODO_CAISSE.md (C10).
//
// « Tous » = aucun critère choisi = l'ordre habituel (épuisés en dernier, puis par nom).
// On peut choisir 1 ou 2 critères : le 1er trie, le 2e départage les égalités. Un appui sur un critère déjà choisi change son sens (↑ puis ↓), un 3e appui le retire.
// Le tri ne s'applique que quand la recherche est vide : quand on tape, l'ordre reste celui de la pertinence (le scanner et « Entrée » ne changent pas).
// P4 : « Favoris » (clé `favorite`) met les favoris de la Caisse en premier (utils/posBest.ts n'y est pour rien : c'est le champ `favorite` du produit, partagé).
// P3 : « Plus vendus 7 j » et « Plus vendus 30 j » (clés `week` et `month`) classent par argent net vendu (utils/posBest.ts) ; leur 1er appui met les plus vendus EN PREMIER (↓), puis ↑, puis retiré.

export const POS_SORT_KEYS = ['favorite', 'name', 'price', 'qty', 'week', 'month'] as const;
export type PosSortKey = (typeof POS_SORT_KEYS)[number];
export interface PosSortItem { key: PosSortKey; desc: boolean }
export type PosSort = PosSortItem[];
export const MAX_SORT = 2;
export const POS_SORT_STORAGE = 'df_pos_sort'; // gardé sur l'appareil (localStorage), pas sur le serveur

/** Ce que le tri lit d'un résultat de recherche (PosHit en est un). */
export interface SortableHit { product: { name: string; sell_price_ar: number }; qty: number; soldWeek?: number; soldMonth?: number; favorite?: boolean }

/** « Favoris » et « plus vendus » commencent par les favoris / les plus vendus (décroissant) ; les autres par le plus petit. */
export const startsDesc = (key: PosSortKey): boolean => key === 'favorite' || key === 'week' || key === 'month';

const isKey = (k: unknown): k is PosSortKey => typeof k === 'string' && (POS_SORT_KEYS as readonly string[]).includes(k);

/** Valeur lue (stockage, ou n'importe quoi) → liste sûre : critères connus, sans doublon, 2 au plus. Tout le reste = [] (« Tous »). */
export function cleanPosSort(raw: unknown): PosSort {
  if (!Array.isArray(raw)) return [];
  const out: PosSort = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    if (!isKey(o.key) || out.some(x => x.key === o.key)) continue;
    out.push({ key: o.key, desc: o.desc === true });
    if (out.length >= MAX_SORT) break;
  }
  return out;
}

/** Appui sur une puce : absente → ajoutée (↑, ou ↓ pour « plus vendus »), la plus ancienne sort s'il y en a déjà 2 ; 2e appui : sens inverse ; 3e appui : retirée. */
export function toggleSortKey(sort: PosSort, key: PosSortKey): PosSort {
  const cur = cleanPosSort(sort);
  const at = cur.findIndex(x => x.key === key);
  if (at < 0) return [...cur, { key, desc: startsDesc(key) }].slice(-MAX_SORT);
  if (cur[at].desc === startsDesc(key)) return cur.map((x, i) => (i === at ? { key, desc: !startsDesc(key) } : x));
  return cur.filter((_, i) => i !== at);
}

const norm = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Compare deux résultats sur un critère, dans le sens « croissant ». Un produit sans prix de vente passe toujours après (dans les 2 sens). */
function cmp(a: SortableHit, b: SortableHit, item: PosSortItem): number {
  let d = 0;
  if (item.key === 'name') d = norm(a.product.name).localeCompare(norm(b.product.name));
  else if (item.key === 'qty') d = a.qty - b.qty;
  else if (item.key === 'favorite') d = Number(a.favorite === true) - Number(b.favorite === true);
  else if (item.key === 'week') d = (a.soldWeek ?? 0) - (b.soldWeek ?? 0);
  else if (item.key === 'month') d = (a.soldMonth ?? 0) - (b.soldMonth ?? 0);
  else {
    const pa = a.product.sell_price_ar > 0, pb = b.product.sell_price_ar > 0;
    if (pa !== pb) return pa ? -1 : 1;
    d = a.product.sell_price_ar - b.product.sell_price_ar;
  }
  return item.desc ? -d : d;
}

/** Trie une copie. Égalité sur tous les critères = l'ordre d'avant est gardé (tri stable). Aucun critère = la liste telle quelle. */
export function sortHits<T extends SortableHit>(hits: T[], sort: PosSort): T[] {
  const s = cleanPosSort(sort);
  if (!s.length) return hits;
  return hits.map((h, i) => ({ h, i })).sort((x, y) => {
    for (const it of s) { const c = cmp(x.h, y.h, it); if (c) return c; }
    return x.i - y.i;
  }).map(x => x.h);
}

/** Lecture du réglage gardé sur l'appareil. Stockage indisponible ou valeur fausse = « Tous ». */
export function readPosSort(storage: Pick<Storage, 'getItem'> | null | undefined): PosSort {
  try { return cleanPosSort(JSON.parse(storage?.getItem(POS_SORT_STORAGE) || '[]')); } catch { return []; }
}
export function writePosSort(storage: Pick<Storage, 'setItem'> | null | undefined, sort: PosSort): void {
  try { storage?.setItem(POS_SORT_STORAGE, JSON.stringify(cleanPosSort(sort))); } catch { /* stockage indisponible : le tri marche quand même jusqu'au rechargement */ }
}
