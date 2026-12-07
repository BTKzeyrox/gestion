// Plan du stock du vendeur, partie B3 : règles PURES de la synchronisation entre l'appareil et le serveur (sans écran, sans réseau, sans stockage).
// Utilisé par : utils/useStockPlan.ts (le hook), utils/stockPlanDevice.ts (copie gardée sur l'appareil). Contrôlé par : npm run check:stock-plan.
// Le SERVEUR est la référence : le plan est partagé entre tous les appareils (une ligne par stockage dans la base, avec un numéro de version). L'appareil garde une COPIE :
//   { plan, version (celle du serveur dont on est parti), dirty (des changements pas encore envoyés) }, pour ouvrir le plan sans réseau et ne rien perdre d'un changement fait hors ligne.
// Ancien format (avant B3) : l'appareil gardait seulement le plan. Il est lu comme « version 0, à envoyer » : le plan déjà fait n'est donc pas perdu, il part au serveur UNE fois.
import { cleanPlan, emptyPlan, type Plan } from './stockPlan';

export interface PlanEntry { plan: Plan; version: number; dirty: boolean }
export type SyncState = 'loading' | 'saving' | 'saved' | 'offline' | 'error';
/** '' = rien à dire ; 'conflict' = quelqu'un avait enregistré en même temps (on affiche son plan) ; 'lost' = un plan partagé existait déjà, il remplace celui de l'appareil ; 'rejected' = le serveur a refusé le plan. */
export type PlanNotice = '' | 'conflict' | 'lost' | 'rejected';

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
export const cleanVersion = (v: unknown): number => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1_000_000_000 ? (v as number) : 0);
const canon = (v: unknown): unknown => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map(k => [k, canon((v as Record<string, unknown>)[k])])) : v);
/** Deux plans ont-ils le même contenu ? (l'ordre des clés ne compte pas) */
export const samePlan = (a: Plan, b: Plan): boolean => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
export const isEmptyPlan = (p: Plan): boolean => p.floors.length === 0;
export const emptyEntry = (): PlanEntry => ({ plan: emptyPlan(), version: 0, dirty: false });

/** Copie gardée sur l'appareil (texte JSON) : un élément par stockage. Texte cassé = rien. Ancien format (le plan seul) = « version 0, à envoyer ». Ne plante jamais. */
export function parseEntries(raw: unknown): Record<string, PlanEntry> {
  if (typeof raw !== 'string' || !raw) return {};
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Record<string, PlanEntry> = {};
    for (const [k, e] of Object.entries(v as Record<string, unknown>)) {
      if (k.length > 80 || !e || typeof e !== 'object') continue;
      const o = e as Record<string, unknown>;
      if (Array.isArray(o.floors)) { const plan = cleanPlan(o); out[k] = { plan, version: 0, dirty: !isEmptyPlan(plan) }; } // ancien format
      else if (o.plan && typeof o.plan === 'object') out[k] = { plan: cleanPlan(o.plan), version: cleanVersion(o.version), dirty: o.dirty === true };
    }
    return out;
  } catch { return {}; }
}
export const serializeEntries = (e: Record<string, PlanEntry>): string => JSON.stringify(e);

export type LoadAction =
  | { kind: 'use-server' }                    // on prend le plan et la version du serveur
  | { kind: 'push-local'; base: number }      // des changements de l'appareil partent au serveur, en partant de cette version
  | { kind: 'lost' };                         // le serveur a un plan plus récent : il gagne, ce qui était seulement sur l'appareil est remplacé
/** Que faire quand le serveur répond ? `local` = la copie de l'appareil (null = aucune). Le serveur gagne toujours, SAUF quand l'appareil a des changements pas encore envoyés ET est parti de la même version. */
export function decideLoad(local: PlanEntry | null, server: { plan: Plan; version: number }): LoadAction {
  if (!local || !local.dirty) return { kind: 'use-server' };
  if (samePlan(local.plan, server.plan)) return { kind: 'use-server' };   // rien de neuf à envoyer
  if (local.version === server.version) return { kind: 'push-local', base: server.version };
  return isEmptyPlan(local.plan) ? { kind: 'use-server' } : { kind: 'lost' };
}
export const isTransient = (status: number): boolean => status === 0 || status >= 500; // pas de réseau ou serveur en panne : on garde les changements et on réessaie
