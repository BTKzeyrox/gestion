// Caisse C11.1 : « Annuler cette vente » EN UN TOUCHER juste après l'encaissement. Règle pure : quand le bouton est proposé. Plan : TODO_CAISSE.md (C11.1).
// Utilisé par : components/pos/PosUndoLast.tsx (bannière verte de la page du responsable). Contrôlé par : npm run check:pos-undo.
// Pour modifier : `UNDO_WINDOW_MS` (décision D1 de BTK : 10 minutes). Le vendeur n'a PAS ce bouton : le serveur réserve le retour et l'annulation au responsable. Une vente à crédit s'annule par « Ventes du jour » (aperçu de la dette).
export const UNDO_WINDOW_MS = 10 * 60 * 1000;
export const UNDO_CLOCK_SKEW_MS = 60 * 1000; // une horloge réglée un peu en retard : on tolère une minute, pas plus

export type UndoReason = 'none' | 'unknown' | 'used' | 'credit' | 'old' | 'clock';
export type UndoCheck = { ok: true; msLeft: number } | { ok: false; reason: UndoReason };

/** Le bouton est proposé seulement si : une vente vient d'être faite sur cet appareil, elle existe encore et n'a été NI annulée NI retournée (même en partie), ce n'est pas une vente à crédit, et il s'est écoulé moins de `windowMs` (10 min pile = trop tard). Horloge fausse (la vente semble dater du futur de plus d'une minute, ou l'heure est illisible) : refusé. */
export function canUndoLast(
  done: { no: string; at: number; credit?: string } | null | undefined,
  sales: ReadonlyArray<{ no: string; state: string; credit?: string }>,
  now: number,
  windowMs: number = UNDO_WINDOW_MS,
): UndoCheck {
  if (!done) return { ok: false, reason: 'none' };
  if (!Number.isFinite(done.at) || !Number.isFinite(now)) return { ok: false, reason: 'clock' };
  const sale = sales.find(s => s.no === done.no);
  if (!sale) return { ok: false, reason: 'unknown' };
  if (done.credit || sale.credit) return { ok: false, reason: 'credit' };
  if (sale.state !== 'ok') return { ok: false, reason: 'used' };
  if (now < done.at - UNDO_CLOCK_SKEW_MS) return { ok: false, reason: 'clock' };
  const msLeft = done.at + windowMs - now;
  return msLeft > 0 ? { ok: true, msLeft } : { ok: false, reason: 'old' };
}
