// Supprimer un stockage QUI CONTIENT DES PRODUITS : fenêtre rouge à DEUX validations (le nom du stockage, puis le mot de passe de l'admin). Le serveur vérifie les deux, fait une sauvegarde avant, supprime les produits
// jamais vendus (avec leurs mouvements) et archive les autres (leur historique reste). Réservé à l'admin. Utilisé par : views/admin/StockSpacesDialog.tsx. Contrôlé par : npm run check:space-delete.
import React, { useState } from 'react';
import { db } from '../../db/store';
import { sameSpaceName } from '../../utils/stock';

interface Props { lang: 'fr' | 'en'; space: { id: string; name: string }; productCount: number; onCancel: () => void; onDone: () => void }
const field = 'w-full min-h-[44px] rounded-lg border border-rose-900 bg-slate-900/60 px-3 text-sm text-white';

export const StockSpaceDangerDelete: React.FC<Props> = ({ lang, space, productCount, onCancel, onDone }) => {
  const t = (fr: string, en: string) => (lang === 'en' ? en : fr);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ deleted: number; archived: number; backupId?: number } | null>(null);
  const nameOk = sameSpaceName(name, space.name);
  const can = nameOk && password.length > 0 && !busy;

  const run = async () => {
    if (!can) return;
    setBusy(true); setError('');
    let r: Awaited<ReturnType<typeof db.deleteStockSpaceForced>>;
    try { r = await db.deleteStockSpaceForced(space.id, name, password); } catch { r = { ok: false, status: 0, deleted: 0, archived: 0 }; }
    setBusy(false); setPassword('');
    if (!r.ok) { setError(r.error || t('Pas de réseau ou refusé : rien n\'a été supprimé.', 'No network or refused: nothing was deleted.')); return; }
    setDone({ deleted: r.deleted, archived: r.archived, backupId: r.backupId });
  };

  if (done) {
    return (
      <div className="space-y-2" data-space-delete-done role="status">
        <p className="text-sm text-emerald-300">{t(`Stockage « ${space.name} » supprimé : ${done.deleted} produit(s) supprimé(s), ${done.archived} archivé(s).`, `Storage “${space.name}” deleted: ${done.deleted} product(s) deleted, ${done.archived} archived.`)}</p>
        {done.backupId !== undefined && <p className="text-xs text-slate-400">{t(`Sauvegarde faite juste avant : n° ${done.backupId}.`, `Backup taken just before: no. ${done.backupId}.`)}</p>}
        <button type="button" onClick={onDone} className="min-h-[44px] px-3 rounded-lg border border-slate-700 text-slate-200 text-sm">{t('Fermer', 'Close')}</button>
      </div>
    );
  }
  return (
    <div className="space-y-3 rounded-xl border border-rose-800 bg-rose-950/30 p-3" data-space-delete-danger>
      <p className="text-sm font-semibold text-rose-200">{t(`Supprimer « ${space.name} » avec ses ${productCount} produit${productCount > 1 ? 's' : ''} ?`, `Delete “${space.name}” with its ${productCount} product${productCount > 1 ? 's' : ''}?`)}</p>
      <p className="text-xs text-rose-100/80">{t('C\'est définitif. Une sauvegarde est faite juste avant. Les produits jamais vendus sont supprimés avec leurs mouvements de stock ; ceux déjà vendus (ou dans un bon d\'achat en cours) sont archivés : leurs ventes et leurs retours restent lisibles.', 'This is final. A backup is taken just before. Products never sold are deleted with their stock movements; those already sold (or in an open purchase order) are archived: their sales and returns stay readable.')}</p>
      <label className="block text-xs text-slate-300">{t(`1. Écris le nom du stockage : ${space.name}`, `1. Type the storage name: ${space.name}`)}
        <input value={name} onChange={e => setName(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} data-space-delete-name className={`${field} mt-1 ${nameOk ? '!border-emerald-600' : ''}`} />
      </label>
      <label className={`block text-xs ${nameOk ? 'text-slate-300' : 'text-slate-500'}`}>{t('2. Ton mot de passe admin', '2. Your admin password')}
        <input type="password" value={password} onChange={e => setPassword(e.target.value)} disabled={!nameOk} autoComplete="current-password" data-space-delete-password className={`${field} mt-1 disabled:opacity-40`} />
      </label>
      {error && <div role="alert" className="text-sm text-rose-300" data-space-delete-error>{error}</div>}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} disabled={busy} className="min-h-[44px] px-3 rounded-lg border border-slate-700 text-slate-200 text-sm">{t('Garder le stockage', 'Keep the storage')}</button>
        <button type="button" onClick={() => void run()} disabled={!can} data-space-delete-go className="flex-1 min-h-[44px] px-3 rounded-lg bg-rose-700 disabled:opacity-40 text-white text-sm font-semibold">{busy ? t('Suppression…', 'Deleting…') : t('Supprimer définitivement', 'Delete permanently')}</button>
      </div>
    </div>
  );
};
