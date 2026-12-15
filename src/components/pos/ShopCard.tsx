// Carte « Ma boutique » (Réglages de la Caisse) : photo ronde + nom. Le responsable change ; les autres voient. Rien du site : ces deux valeurs sont dans les réglages de la Caisse.
import React, { useState } from 'react';
import { db } from '../../db/store';
import { compressImageKeepRatio } from '../../utils/imageUtils';
import { PosSettingsSection as Card } from './PosSettingsPage';
import { ShopBadge, useShop } from './ShopBadge';

export const ShopCard: React.FC<{ t: (fr: string, en: string) => string; force: () => void }> = ({ t, force }) => {
  const shop = useShop();
  const admin = db.getCurrentUser()?.role === 'admin';
  const [name, setName] = useState(shop.name);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = (n: string, photo: string) => { const r = db.setShop(n, photo); if (!r.success) setErr(r.error || t('Refusé.', 'Refused.')); else { setErr(''); force(); } };
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setErr('');
    try {
      const url = await db.uploadFile(await compressImageKeepRatio(file, 600));
      if (!url) { setErr(t('Photo non envoyée. Vérifie la connexion et réessaie.', 'Photo not sent. Check the connection and try again.')); return; }
      save(name, url);
    } catch { setErr(t('Image illisible.', 'Unreadable image.')); } finally { setBusy(false); }
  };
  return (
    <Card title={t('Ma boutique', 'My shop')}>
      <div className="flex items-center gap-3" data-shop-card>
        <label className={`relative shrink-0 w-[72px] h-[72px] rounded-full border border-dashed border-slate-500 bg-slate-900/60 flex items-center justify-center overflow-hidden ${admin ? 'cursor-pointer' : ''}`} aria-label={t('Photo de la boutique', 'Shop photo')} data-shop-photo>
          {shop.photo ? <img src={shop.photo} alt="" className="w-full h-full object-cover" /> : <span className={`text-2xl ${busy ? 'animate-pulse' : ''}`} aria-hidden="true">📷</span>}
          {admin && <input type="file" accept="image/*" className="absolute inset-0 opacity-0 cursor-pointer" disabled={busy} onChange={e => { void pick(e.target.files?.[0]); e.target.value = ''; }} />}
        </label>
        <div className="flex-1 min-w-0 space-y-1">
          {admin ? (
            <input value={name} maxLength={60} onChange={e => setName(e.target.value)} onBlur={() => { if (name.trim() !== shop.name) save(name, shop.photo); }} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} placeholder={t('Nom de la boutique', 'Shop name')} aria-label={t('Nom de la boutique', 'Shop name')} enterKeyHint="done" data-shop-name className="w-full min-h-[44px] rounded-lg border border-slate-600 bg-slate-900/70 px-3 text-white" />
          ) : <p className="text-base font-bold text-white truncate" data-shop-name-view>{shop.name || '—'}</p>}
          {admin && shop.photo && <button type="button" onClick={() => save(name, '')} className="min-h-[36px] text-xs text-slate-300 underline" data-shop-photo-remove>{t('Retirer la photo', 'Remove the photo')}</button>}
        </div>
      </div>
      {err && <p role="alert" className="text-sm text-rose-300">{err}</p>}
    </Card>
  );
};
