// Fenêtre Stockages : créer, renommer ou supprimer un stockage ; chaque stockage a ses propres produits et ne se mélange jamais aux autres.
// Utilisé par : StoragePage.tsx.
// Photo de ce stockage (facultative) : le vendeur la voit en bandeau en haut de sa Caisse, à la place de la photo de « Ma boutique » (Réglages) ; components/pos/ShopBanner.tsx, utils/shopBanner.ts ; règle : utils/shopPhoto.ts.
// Pour modifier : un stockage ne se supprime que s'il est vide et il faut en garder au moins un ; limite STOCK_SPACE_MAX dans src/utils/stock.ts. Écriture par db.addStockSpace, renameStockSpace et deleteStockSpace. Textes FR/EN avec t(fr, en).
import React, { useState } from 'react';
import { ImagePlus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { db } from '../../db/store';
import { inSpace, STOCK_SPACE_MAX } from '../../utils/stock';
import { fb } from '../../utils/actionFeedback';
import { StockSpaceDangerDelete } from './StockSpaceDangerDelete';
import { shopPhotoFromFile } from '../../utils/shopPhotoFile';

// Fenêtre « Stockages » (responsable seulement) : créer, renommer, supprimer (un stockage VIDE seulement). Les stockages ne se mélangent jamais.
interface Props { lang: 'fr' | 'en'; onClose: () => void; onSelect: (id: string) => void }
const field = 'w-full min-h-[44px] rounded-lg border border-slate-700 bg-slate-900/60 px-3 text-sm text-white';

export const StockSpacesDialog: React.FC<Props> = ({ lang, onClose, onSelect }) => {
  const t = (fr: string, en: string) => (lang === 'en' ? en : fr);
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [photoBusy, setPhotoBusy] = useState<string | null>(null);
  const [, bump] = useState(0); // la fenêtre relit les stockages après un changement de photo
  const spaces = db.getStockSpaces();
  const products = db.getProducts();
  const count = (id: string) => inSpace(products, [], id).products.length;
  const errors: Record<string, [string, string]> = {
    space_name: ['Écris un nom de stockage.', 'Enter a storage name.'],
    space_exists: ['Ce nom existe déjà.', 'This name already exists.'],
    space_max: [`${STOCK_SPACE_MAX} stockages au plus.`, `${STOCK_SPACE_MAX} storages at most.`],
    space_last: ['Il faut garder au moins un stockage.', 'Keep at least one storage.'],
    space_photo: ['Cette photo ne peut pas être utilisée. Essaie une autre image.', 'This photo cannot be used. Try another image.'],
    space_not_empty: ['Ce stockage contient des produits : seul l\'admin peut le supprimer avec ses produits (nom du stockage + mot de passe).', 'This storage holds products: only the admin can delete it with its products (storage name + password).'],
  };
  const say = (code?: string) => { const m = errors[code || ''] || ['Impossible d\'enregistrer.', 'Could not save.']; return t(m[0], m[1]); };

  const add = () => {
    setError('');
    const r = db.addStockSpace(newName);
    if (!r.success || !r.id) { setError(say(r.error)); return; }
    setNewName(''); onSelect(r.id);
  };
  const rename = (id: string) => { setError(''); const r = db.renameStockSpace(id, editText); if (!r.success) { setError(say(r.error)); return; } setEditing(null); };
  const pickPhoto = async (id: string, file: File | undefined) => {
    if (!file) return;
    setError(''); setPhotoBusy(id);
    try {
      const url = await shopPhotoFromFile(file);
      const r = url ? db.setStockSpacePhoto(id, url) : { success: false, error: 'space_photo' };
      if (!r.success) setError(say(r.error));
    } catch { setError(say('space_photo')); } finally { setPhotoBusy(null); bump(n => n + 1); }
  };
  const removePhoto = (id: string) => { setError(''); const r = db.setStockSpacePhoto(id, ''); if (!r.success) setError(say(r.error)); bump(n => n + 1); };
  const remove = (id: string) => { setError(''); const r = db.deleteStockSpace(id); setConfirmDel(null); if (!r.success) setError(say(r.error)); };

  return (
    <div className="fixed inset-0 z-[100] bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={t('Stockages', 'Storages')} onClick={onClose} {...(lang === 'en' ? { 'data-notranslate': '' } : {})}>
      <div className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#0f1722] border border-slate-700 p-4 space-y-3" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-white">{t('Stockages', 'Storages')}</h2>
          <button type="button" onClick={onClose} aria-label={t('Fermer', 'Close')} className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-300"><X className="w-5 h-5" /></button>
        </div>
        <p className="text-[11px] text-slate-400">{t('Chaque stockage a ses propres produits, quantités, alertes et graphiques : ils ne se mélangent jamais. Un stockage vide se supprime d\'un toucher ; avec des produits, seul l\'admin peut le supprimer, avec le nom du stockage et son mot de passe.', 'Each storage has its own products, quantities, alerts and charts: they never mix. A storage can only be deleted when empty.')}</p>

        <ul>
          {spaces.map(s => (
            <li key={s.id} className="py-2 border-t border-slate-800 first:border-t-0">
              {editing === s.id ? (
                <div className="flex gap-2">
                  <input autoFocus value={editText} maxLength={40} aria-label={t('Nouveau nom', 'New name')} onChange={e => setEditText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); if (e.key === 'Enter') rename(s.id); }} className={field} />
                  <button type="button" onClick={() => rename(s.id)} className="min-h-[44px] px-3 rounded-lg bg-emerald-700 text-white text-sm font-semibold">{t('OK', 'OK')}</button>
                  <button type="button" onClick={() => setEditing(null)} className="min-h-[44px] px-3 rounded-lg border border-slate-700 text-slate-300 text-sm">{t('Annuler', 'Cancel')}</button>
                </div>
              ) : confirmDel === s.id && count(s.id) > 0 && db.getCurrentUser()?.role === 'admin' && spaces.length > 1 ? (
                <StockSpaceDangerDelete lang={lang} space={{ id: s.id, name: s.name }} productCount={count(s.id)} onCancel={() => setConfirmDel(null)} onDone={() => { setConfirmDel(null); onClose(); }} />
              ) : confirmDel === s.id ? (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-rose-300 flex-1">{t(`Supprimer « ${s.name} » ?`, `Delete “${s.name}”?`)}</span>
                  <button type="button" onClick={fb('delete', () => remove(s.id))} className="min-h-[44px] px-3 rounded-lg bg-rose-700 text-white text-sm font-semibold">{t('Supprimer', 'Delete')}</button>
                  <button type="button" onClick={() => setConfirmDel(null)} className="min-h-[44px] px-3 rounded-lg border border-slate-700 text-slate-300 text-sm">{t('Garder', 'Keep')}</button>
                </div>
              ) : (
                <>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => { onSelect(s.id); onClose(); }} className="flex-1 min-w-0 min-h-[44px] text-left text-sm text-white truncate">{s.name} <span className="text-[11px] text-slate-400">· {t(`${count(s.id)} produit${count(s.id) > 1 ? 's' : ''}`, `${count(s.id)} product${count(s.id) === 1 ? '' : 's'}`)}</span></button>
                  <button type="button" onClick={() => { setError(''); setEditing(s.id); setEditText(s.name); }} aria-label={t(`Renommer ${s.name}`, `Rename ${s.name}`)} className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-700 text-slate-200 flex items-center justify-center"><Pencil className="w-4 h-4" /></button>
                  <button type="button" onClick={() => { setError(''); setConfirmDel(s.id); }} aria-label={t(`Supprimer ${s.name}`, `Delete ${s.name}`)} className="min-h-[44px] min-w-[44px] rounded-lg border border-rose-800 text-rose-300 flex items-center justify-center"><Trash2 className="w-4 h-4" /></button>
                </div>
                <div className="flex items-center gap-2 mt-1" data-space-photo={s.id}>
                  {s.photo_url
                    ? <img src={s.photo_url} alt={t(`Photo de ${s.name}`, `Photo of ${s.name}`)} className="w-16 h-11 rounded-lg object-cover border border-slate-700" />
                    : <span className="w-16 h-11 rounded-lg border border-dashed border-slate-700 flex items-center justify-center text-slate-500"><ImagePlus className="w-4 h-4" aria-hidden="true" /></span>}
                  <label className={`min-h-[44px] px-3 rounded-lg border border-slate-700 text-slate-200 text-sm flex items-center cursor-pointer ${photoBusy === s.id ? 'opacity-60' : ''}`}>
                    {photoBusy === s.id ? t('Envoi…', 'Sending…') : s.photo_url ? t('Changer la photo du stockage', 'Change the storage photo') : t('Photo de ce stockage', 'Photo of this storage')}
                    <input type="file" accept="image/*" className="sr-only" disabled={photoBusy === s.id} data-space-photo-input={s.id} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void pickPhoto(s.id, f); }} />
                  </label>
                  {s.photo_url && <button type="button" onClick={() => removePhoto(s.id)} className="min-h-[44px] px-3 rounded-lg border border-slate-700 text-slate-300 text-sm">{t('Retirer', 'Remove')}</button>}
                </div>
                </>
              )}
            </li>
          ))}
        </ul>

        <div className="flex gap-2">
          <input value={newName} maxLength={40} placeholder={t('Nouveau stockage (ex. Dépôt)', 'New storage (e.g. Warehouse)')} aria-label={t('Nouveau stockage', 'New storage')} onChange={e => setNewName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); if (e.key === 'Enter') add(); }} className={field} />
          <button type="button" onClick={fb('add', add)} className="min-h-[44px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold flex items-center gap-1"><Plus className="w-4 h-4" />{t('Ajouter', 'Add')}</button>
        </div>
        {error && <div role="alert" className="text-sm text-rose-300">{error}</div>}
      </div>
    </div>
  );
};
