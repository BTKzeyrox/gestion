// Réglages > Conditions > « Caisse » (C6, TODO_CAISSE.md) : des interrupteurs, TOUS éteints au départ ; enregistrés tout de suite. Éteint = la Caisse reste comme la version 1.
// Règles et liste : utils/posSettings.ts (le serveur garde une copie exacte du nettoyage). Stockage : db.getPosSettings / db.setPosFlag (responsable seulement).
// Utilisé par : views/admin/SettingsView.tsx. Textes FR/EN avec t(fr, en).
import React, { useState } from 'react';
import { ShoppingCart } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { db } from '../db/store';
import { POS_FLAGS_SHOWN, type PosFlag } from '../utils/posSettings';
import { DEFAULT_MAX_PCT, DEFAULT_UP_PCT } from '../utils/posDiscount';
import { DEFAULT_RETURN_RULE } from '../utils/posSellerReturn';
import { MoneyInput } from './MoneyInput';

export const PosSettingsSection: React.FC = () => {
  const { lang } = useApp();
  const t = (fr: string, en: string) => (lang === 'en' ? en : fr);
  const [, force] = useState(0);
  const [err, setErr] = useState('');
  const [cap, setCap] = useState('');
  const [capSaved, setCapSaved] = useState(false);
  const [upCap, setUpCap] = useState('');
  const [upSaved, setUpSaved] = useState(false);
  const [retMax, setRetMax] = useState('');
  const [retHours, setRetHours] = useState('');
  const [retSaved, setRetSaved] = useState(false);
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
      {on.seller_returns && (
        <div className="rounded-lg border border-slate-700 p-3 space-y-2" data-pos-return-limits>
          <div className="text-sm font-bold text-white">{t('Limites des retours du vendeur', 'Seller return limits')}</div>
          <span className="block text-[11px] text-slate-300">{t(`Au-dessus du plafond ou après la durée, le vendeur doit demander au responsable. ${DEFAULT_RETURN_RULE.max_ar} Ar et ${DEFAULT_RETURN_RULE.hours} h tant que rien n'est réglé.`, `Above the cap or after the time, the seller must ask the manager. ${DEFAULT_RETURN_RULE.max_ar} Ar and ${DEFAULT_RETURN_RULE.hours} h until set.`)}</span>
          <label className="block"><span className="text-xs text-slate-300">{t('Plafond par retour ou échange (Ar)', 'Cap per return or exchange (Ar)')}</span>
            <MoneyInput value={retMax} onChange={e => { setRetMax(e.target.value); setRetSaved(false); }} inputMode="numeric" placeholder={String(on.seller_return_max_ar ?? DEFAULT_RETURN_RULE.max_ar)} aria-label={t('Plafond en Ar', 'Cap in Ar')} data-pos-return-max className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-600 bg-slate-900 px-3 text-white" /></label>
          <label className="block"><span className="text-xs text-slate-300">{t('Durée maximale après la vente (heures)', 'Maximum time after the sale (hours)')}</span>
            <input value={retHours} onChange={e => { setRetHours(e.target.value); setRetSaved(false); }} inputMode="numeric" placeholder={String(on.seller_return_hours ?? DEFAULT_RETURN_RULE.hours)} aria-label={t('Durée en heures', 'Time in hours')} data-pos-return-hours className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-600 bg-slate-900 px-3 text-white" /></label>
          <button type="button" data-pos-return-save onClick={() => { const m = retMax.trim() === '' ? (on.seller_return_max_ar ?? DEFAULT_RETURN_RULE.max_ar) : Number(retMax.replace(/\s/g, '')); const h = retHours.trim() === '' ? (on.seller_return_hours ?? DEFAULT_RETURN_RULE.hours) : Number(retHours.replace(/\s/g, '')); const r = db.setSellerReturnLimits(m, h); if (!r.success) { setErr(r.error || t('Refusé.', 'Refused.')); return; } setErr(''); setRetSaved(true); setRetMax(''); setRetHours(''); force(x => x + 1); }} className="min-h-[44px] px-4 rounded-lg border border-emerald-500 text-emerald-100 text-sm font-bold">{retSaved ? t('Enregistré', 'Saved') : t('Enregistrer', 'Save')}</button>
        </div>
      )}
      {on.discounts && !on.discount_free && (
        <div className="rounded-lg border border-slate-700 p-3 space-y-2" data-pos-cap>
          <label className="block"><span className="text-sm font-bold text-white">{t('Remise maximale (% de la vente)', 'Maximum discount (% of the sale)')}</span>
            <span className="block text-[11px] text-slate-300">{t(`Une remise plus grande est refusée à la Caisse. ${DEFAULT_MAX_PCT} % tant que rien n'est réglé.`, `A larger discount is refused at the register. ${DEFAULT_MAX_PCT} % until set.`)}</span>
            <input value={cap} onChange={e => { setCap(e.target.value); setCapSaved(false); }} inputMode="numeric" placeholder={String(on.discount_max_pct ?? DEFAULT_MAX_PCT)} aria-label={t('Remise maximale en pourcentage', 'Maximum discount in percent')} data-pos-cap-input className="mt-1 w-full min-h-[44px] rounded-lg bg-white/5 border border-slate-600 px-3 text-white" /></label>
          <button type="button" data-pos-cap-save onClick={() => { const n = Number(cap.trim()); const r = db.setDiscountCap(n); if (!r.success) { setErr(r.error || t('Refusé.', 'Refused.')); return; } setErr(''); setCapSaved(true); setCap(''); force(x => x + 1); }} className="min-h-[44px] px-4 rounded-lg border border-slate-600 text-slate-100 text-sm font-bold cursor-pointer">{t('Enregistrer le plafond', 'Save the ceiling')}</button>
          {capSaved && <span role="status" className="ml-2 text-xs text-emerald-300">{t('Enregistré', 'Saved')}</span>}
        </div>
      )}
      {on.price_up && (
        <div className="rounded-lg border border-slate-700 p-3 space-y-2" data-pos-up-cap>
          <label className="block"><span className="text-sm font-bold text-white">{t('Hausse maximale (% du prix normal)', 'Maximum increase (% of the normal price)')}</span>
            <span className="block text-[11px] text-slate-300">{t(`Un prix plus haut que cela est refusé à la Caisse (5 000 Ar → 7 500 Ar au plus pour 50 %). ${DEFAULT_UP_PCT} % tant que rien n'est réglé.`, `A higher price is refused at the register (5,000 Ar → 7,500 Ar at most for 50 %). ${DEFAULT_UP_PCT} % until set.`)}</span>
            <input value={upCap} onChange={e => { setUpCap(e.target.value); setUpSaved(false); }} inputMode="numeric" placeholder={String(on.price_up_max_pct ?? DEFAULT_UP_PCT)} aria-label={t('Hausse maximale en pourcentage', 'Maximum increase in percent')} data-pos-up-input className="mt-1 w-full min-h-[44px] rounded-lg bg-white/5 border border-slate-600 px-3 text-base text-white" /></label>
          <button type="button" data-pos-up-save onClick={() => { const n = Number(upCap.trim()); const r = db.setPriceUpCap(n); if (!r.success) { setErr(r.error || t('Refusé.', 'Refused.')); return; } setErr(''); setUpSaved(true); setUpCap(''); force(x => x + 1); }} className="min-h-[44px] px-4 rounded-lg border border-slate-600 text-white text-sm font-semibold">{t('Enregistrer', 'Save')}</button>
          {upSaved && <span role="status" className="ml-2 text-xs text-emerald-300">{t('Enregistré', 'Saved')}</span>}
        </div>
      )}
      {err && <div role="alert" className="text-rose-300 text-xs">{err}</div>}
    </section>
  );
};
