// Réglages > Conditions > « Caisse » (C6, TODO_CAISSE.md) : des interrupteurs, TOUS éteints au départ ; enregistrés tout de suite. Éteint = la Caisse reste comme la version 1.
// Règles et liste : utils/posSettings.ts (le serveur garde une copie exacte du nettoyage). Stockage : db.getPosSettings / db.setPosFlag (responsable seulement).
// Utilisé par : views/admin/SettingsView.tsx. Textes FR/EN avec t(fr, en).
import React, { useState } from 'react';
import { ShoppingCart } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { db } from '../db/store';
import { POS_FLAGS_SHOWN, type PosFlag } from '../utils/posSettings';
import { DEFAULT_MAX_PCT } from '../utils/posDiscount';

export const PosSettingsSection: React.FC = () => {
  const { lang } = useApp();
  const t = (fr: string, en: string) => (lang === 'en' ? en : fr);
  const [, force] = useState(0);
  const [err, setErr] = useState('');
  const [cap, setCap] = useState('');
  const [capSaved, setCapSaved] = useState(false);
  const on = db.getPosSettings();
  const flip = (id: PosFlag) => {
    const r = db.setPosFlag(id, !on[id]);
    if (!r.success) { setErr(r.error || t('Refusé.', 'Refused.')); return; }
    setErr(''); force(n => n + 1);
  };
  return (
    <section data-pos-settings className="bg-[#0f1722] border border-slate-700 p-4 space-y-3 rounded-2xl">
      <h3 className="font-tactical font-bold text-white flex items-center gap-2"><ShoppingCart className="w-4 h-4 text-emerald-400" />{t('Caisse', 'Cash register')}</h3>
      <p className="text-[11px] text-slate-400">{t('Tout est éteint au départ : la Caisse marche alors comme la première version. Enregistré tout de suite.', 'Everything is off by default: the cash register then works like the first version. Saved right away.')}</p>
      <ul className="space-y-2">
        {POS_FLAGS_SHOWN.map(f => (
          <li key={f.id} className="rounded-lg border border-slate-700 p-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-bold text-white">{t(f.fr, f.en)}</div>
              <div className="text-[11px] text-slate-300">{t(f.hintFr, f.hintEn)}</div>
            </div>
            <button type="button" role="switch" aria-checked={!!on[f.id]} aria-label={t(f.fr, f.en)} data-pos-flag={f.id} onClick={() => flip(f.id)}
              className={`shrink-0 min-w-[56px] min-h-[44px] px-3 rounded-lg border text-sm font-bold cursor-pointer ${on[f.id] ? 'bg-emerald-600 border-emerald-500 text-white' : 'bg-transparent border-slate-600 text-slate-300'}`}>
              {on[f.id] ? t('Oui', 'On') : t('Non', 'Off')}
            </button>
          </li>
        ))}
      </ul>
      {on.discounts && (
        <div className="rounded-lg border border-slate-700 p-3 space-y-2" data-pos-cap>
          <label className="block"><span className="text-sm font-bold text-white">{t('Remise maximale (% de la vente)', 'Maximum discount (% of the sale)')}</span>
            <span className="block text-[11px] text-slate-300">{t(`Une remise plus grande est refusée à la Caisse. ${DEFAULT_MAX_PCT} % tant que rien n'est réglé.`, `A larger discount is refused at the register. ${DEFAULT_MAX_PCT} % until set.`)}</span>
            <input value={cap} onChange={e => { setCap(e.target.value); setCapSaved(false); }} inputMode="numeric" placeholder={String(on.discount_max_pct ?? DEFAULT_MAX_PCT)} aria-label={t('Remise maximale en pourcentage', 'Maximum discount in percent')} data-pos-cap-input className="mt-1 w-full min-h-[44px] rounded-lg bg-white/5 border border-slate-600 px-3 text-white" /></label>
          <button type="button" data-pos-cap-save onClick={() => { const n = Number(cap.trim()); const r = db.setDiscountCap(n); if (!r.success) { setErr(r.error || t('Refusé.', 'Refused.')); return; } setErr(''); setCapSaved(true); setCap(''); force(x => x + 1); }} className="min-h-[44px] px-4 rounded-lg border border-slate-600 text-slate-100 text-sm font-bold cursor-pointer">{t('Enregistrer le plafond', 'Save the ceiling')}</button>
          {capSaved && <span role="status" className="ml-2 text-xs text-emerald-300">{t('Enregistré', 'Saved')}</span>}
        </div>
      )}
      {err && <div role="alert" className="text-rose-300 text-xs">{err}</div>}
    </section>
  );
};
