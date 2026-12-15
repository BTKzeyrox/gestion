// Stockages RELIÉS pour les Graphiques : on coche un ou plusieurs stockages et on obtient UN seul résultat, sans doublons.
// Un même produit (même nom, sans majuscules ni accents) présent dans plusieurs stockages devient UNE ligne : ses mouvements sont ramenés sur un seul produit,
// donc quantités, valeurs, ventes et classements s'additionnent. Un transfert (sortie + entrée) s'annule de lui-même dans l'ensemble. RÈGLE PURE : aucun réseau.
// Utilisé par : views/admin/graphs/GraphsStock.tsx, views/GestionGraphs.tsx (liste à cocher). Contrôlé par : npm run check:stock-link.
import { ALL_SPACES, productStorage } from './stock';
import { sameNameKey } from './stockTransfer';

export interface LinkedScope<P, M> { products: P[]; moves: M[]; /** produits qui en rassemblent plusieurs */ merged: Set<string> }

/** Produits et mouvements des stockages choisis (`ids` vide ou absent = tous), les produits de même nom fusionnés. */
export function mergedScope<P extends { id: string; name: string; storage_id?: string }, M extends { product_id: string }>(products: P[], moves: M[], ids?: string[] | null): LinkedScope<P, M> {
  const want = ids && ids.length > 0 && !ids.includes(ALL_SPACES) ? new Set(ids) : null;
  const picked = want ? products.filter(p => want.has(productStorage(p))) : products.slice();
  const rep = new Map<string, P>(); // nom → produit gardé
  const remap = new Map<string, string>(); // produit fusionné → produit gardé
  const merged = new Set<string>();
  const kept: P[] = [];
  for (const p of picked) {
    const k = sameNameKey(p.name);
    const first = k ? rep.get(k) : undefined;
    if (!first) { if (k) rep.set(k, p); kept.push(p); continue; }
    remap.set(p.id, first.id); merged.add(first.id);
  }
  const have = new Set(picked.map(p => p.id));
  const out = moves.filter(m => have.has(m.product_id)).map(m => (remap.has(m.product_id) ? { ...m, product_id: remap.get(m.product_id) as string } : m));
  return { products: kept, moves: out, merged };
}

/** Le choix gardé sur l'appareil : la liste des stockages qui existent encore ; tous cochés (ou aucun) = « tous » (null). */
export function cleanSpaceChoice(raw: unknown, existing: string[]): string[] | null {
  if (!Array.isArray(raw)) return null;
  const ids = raw.filter((x): x is string => typeof x === 'string' && existing.includes(x));
  const uniq = [...new Set(ids)];
  return uniq.length === 0 || uniq.length === existing.length ? null : uniq;
}
