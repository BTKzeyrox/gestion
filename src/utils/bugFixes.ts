// Bugs corrigés automatiquement : compare une erreur du journal à la liste src/data/bugFixes.ts.
import type { BugFix } from '../data/bugFixes';

export interface ErrorLike { message?: string; stack?: string; detail?: string | null; last_seen: string; status: 'open' | 'resolved' }
export type FixState = { state: 'none' } | { state: 'fixed'; fix: BugFix } | { state: 'returned'; fix: BugFix };

const hit = (f: BugFix, r: ErrorLike): boolean => {
  try { return new RegExp(f.match, 'i').test(`${r.message || ''}\n${r.detail || ''}\n${r.stack || ''}`); } catch { return false; }
};

/** Corrigée = elle correspond à un correctif et sa dernière apparition est AVANT l'heure du correctif. Revenue = vue de nouveau après. */
export function fixState(r: ErrorLike, fixes: readonly BugFix[]): FixState {
  const f = fixes.filter(x => hit(x, r)).sort((a, b) => b.fixedAt.localeCompare(a.fixedAt))[0];
  if (!f) return { state: 'none' };
  return Date.parse(r.last_seen) < Date.parse(f.fixedAt) ? { state: 'fixed', fix: f } : { state: 'returned', fix: f };
}

/** Statut affiché : résolue à la main OU corrigée automatiquement = « resolved ». */
export const shownStatus = (r: ErrorLike, fixes: readonly BugFix[]): 'open' | 'resolved' =>
  r.status === 'resolved' || fixState(r, fixes).state === 'fixed' ? 'resolved' : 'open';
