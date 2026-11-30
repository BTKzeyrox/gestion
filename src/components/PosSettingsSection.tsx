// Réglages > Conditions > « Caisse » (C6, TODO_CAISSE.md) : des interrupteurs, TOUS éteints au départ ; enregistrés tout de suite. Éteint = la Caisse reste comme la version 1.
// Règles et liste : utils/posSettings.ts (le serveur garde une copie exacte du nettoyage). Stockage : db.getPosSettings / db.setPosFlag (responsable seulement).
// Utilisé par : views/admin/SettingsView.tsx. Textes FR/EN avec t(fr, en).
import React, { useState } from 'react';
import { ShoppingCart } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { db } from '../db/store';
import { POS_FLAGS_SHOWN, type PosFlag } from '../utils/posSettings';

export const PosSettingsSection: React.FC = () => {
  const { lang } = useApp();
  const t = (fr: string, en: string) => (lang === 'en' ? en : fr);
  const [, force] = useState(0);
  const [err, setErr] = useState('');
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
      {err && <div role="alert" className="text-rose-300 text-xs">{err}</div>}
    </section>
  );
};
