// Modifier le lien avec le stock d'un type de travail déjà créé (E8, TODO_SUIVI_PAIE.md). Règle PURE : aucun réseau, aucune donnée, aucune horloge.
// Seul le lien avec le stock change : le nom, la mesure, le mode de paie, l'unité et « qui saisit » restent tels quels (les jours déjà saisis gardent leur sens). Le contrôle est celui de `cwValidate` (même règle que le serveur).
// Ne touche PAS à utils/customWorkTypes.ts (copie exacte dans le serveur, contrôlée par check:custom-work-types).
// Utilisé par : db/parts/settings.ts (setCustomWorkTypeStock) et components/CustomWorkTypes.tsx. Contrôle : npm run check:work-type-edit
import { cwValidate } from './customWorkTypes';
import type { WorkStock } from './workTypes';

export type StockEditResult = { ok: true; list: any[]; type: any } | { ok: false; error: string };

/** La liste des types avec le nouveau lien (ou sans lien si `stock` est absent) pour le type `id`. Les autres types ne bougent pas. */
export function withStockLink(list: any[], id: string, stock: WorkStock | undefined): StockEditResult {
  const cur = list.find(t => t && t.id === id);
  if (!cur) return { ok: false, error: 'missing' };
  const { stock: _old, ...rest } = cur;
  void _old;
  const v = cwValidate(stock ? { ...rest, stock } : rest);
  if (!v.ok) return { ok: false, error: v.error };
  return { ok: true, list: list.map(t => (t && t.id === id ? v.value : t)), type: v.value };
}
