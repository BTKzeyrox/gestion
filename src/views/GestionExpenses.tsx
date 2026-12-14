// Page « Dépenses » de l'application plein écran du gestionnaire : la liste DÉTAILLÉE de l'argent qui sort (et de celui qui rentre), avec l'heure, la catégorie, la note et le montant, jour par jour.
// Utilisé par : views/GestionApp.tsx (responsable seulement : les chiffres d'argent restent au responsable). Lecture seule : on ajoute / corrige une dépense dans les Finances du site. Règles de lecture : db.getCashNet() (sans les paires paiement + correction).
// Pour modifier : l'affichage seulement ; les montants passent par formatCurrencyAr (utils/formatUtils.ts), les périodes par utils/stats.ts. Textes FR/EN avec t(fr, en). Contrôlé par : npm run check:gestion-app.
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { db } from '../db/store';
import { useApp } from '../context/AppContext';
import { periodLabel, periodRange, shiftAnchor, todayMada, type StatsGranularity } from '../utils/stats';
import { formatCurrencyAr } from '../utils/formatUtils';
import type { CashEntry } from '../types';

const GRANS: StatsGranularity[] = ['day', 'week', 'month'];
const GRAN_LABEL: Record<string, { fr: string; en: string }> = { day: { fr: 'Jour', en: 'Day' }, week: { fr: 'Semaine', en: 'Week' }, month: { fr: 'Mois', en: 'Month' } };
const btn = (on: boolean) => `min-h-[44px] rounded-lg text-sm font-semibold border ${on ? 'bg-emerald-700 border-emerald-500 text-white' : 'bg-slate-900/60 border-slate-700 text-slate-200'}`;
const arrow = 'min-h-[44px] min-w-[44px] rounded-lg border border-slate-700 bg-slate-900/60 text-white flex items-center justify-center disabled:opacity-40';
const timeOf = (iso?: string): string => { if (!iso) return ''; try { return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Indian/Antananarivo' }); } catch { return ''; } };
const dayTitle = (d: string, l: 'fr' | 'en'): string => { try { return new Date(`${d}T12:00:00Z`).toLocaleDateString(l === 'en' ? 'en-GB' : 'fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }); } catch { return d; } };

export const GestionExpenses: React.FC = () => {
  const { lang } = useApp();
  const l = lang === 'en' ? 'en' : 'fr';
  const t = (fr: string, en: string) => (l === 'en' ? en : fr);
  const [, force] = useState(0);
  useEffect(() => db.subscribe(() => force(n => n + 1)), []);
  const isAdmin = db.getCurrentUser()?.role === 'admin';
  const today = todayMada();
  const [g, setG] = useState<StatsGranularity>('day');
  const [anchor, setAnchor] = useState(today);
  const [kind, setKind] = useState<'out' | 'in' | 'all'>('out');
  const [cat, setCat] = useState('');
  const range = periodRange(g, anchor);
  const atPresent = today >= range.start && today <= range.end;
  const all: CashEntry[] = isAdmin ? db.getCashNet().filter(c => c.date >= range.start && c.date <= range.end) : [];
  const out = all.filter(c => c.kind === 'out'), inn = all.filter(c => c.kind === 'in');
  const sum = (a: CashEntry[]) => a.reduce((n, c) => n + (Number(c.amount_ar) || 0), 0);
  const cats = useMemo(() => [...new Set((kind === 'in' ? inn : kind === 'out' ? out : all).map(c => c.category).filter(Boolean))].sort(), [kind, anchor, g, all.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = all.filter(c => (kind === 'all' || c.kind === kind) && (!cat || c.category === cat)).sort((a, b) => (b.date + (b.created_at || '')).localeCompare(a.date + (a.created_at || '')));
  const days = [...new Set(shown.map(c => c.date))];
  if (!isAdmin) return <div className="p-6 text-sm text-slate-300" data-gestion-expenses>{t('Cette page est réservée au responsable.', 'This page is for the manager only.')}</div>;
  return (
    <div className="max-w-3xl mx-auto px-2 sm:px-3 py-3 space-y-3" data-gestion-expenses>
      <div className="bg-[#0f1722] border rounded-xl border-slate-700 p-3 sm:p-4 space-y-3">
        <div className="grid grid-cols-3 gap-1.5" role="tablist" aria-label={t('Période', 'Period')}>
          {GRANS.map(id => <button key={id} type="button" role="tab" aria-selected={g === id} onClick={() => { setG(id); setCat(''); }} className={btn(g === id)}>{GRAN_LABEL[id][l]}</button>)}
        </div>
        <div className="flex items-center justify-between gap-2">
          <button type="button" aria-label={t('Période précédente', 'Previous period')} onClick={() => setAnchor(shiftAnchor(g, anchor, -1))} className={arrow}><ChevronLeft className="w-5 h-5" /></button>
          <div data-notranslate="" className="text-base sm:text-lg font-bold text-white truncate text-center min-w-0">{g === 'day' ? dayTitle(anchor, l) : periodLabel(g, anchor, l)}</div>
          <button type="button" aria-label={t('Période suivante', 'Next period')} disabled={atPresent} onClick={() => setAnchor(shiftAnchor(g, anchor, 1))} className={arrow}><ChevronRight className="w-5 h-5" /></button>
        </div>
        {!atPresent && <button type="button" onClick={() => setAnchor(today)} className="w-full min-h-[40px] rounded-lg border border-slate-700 bg-slate-900/60 text-slate-200 text-sm">{t('Aujourd\'hui', 'Today')}</button>}
        <div className="grid grid-cols-3 gap-2 text-center" data-expenses-totals>
          <div className="rounded-lg border border-slate-700 p-2"><div className="text-[11px] text-slate-400">{t('Argent reçu', 'Money in')}</div><div className="text-sm sm:text-base font-extrabold text-emerald-400" data-expenses-in>{formatCurrencyAr(sum(inn))}</div></div>
          <div className="rounded-lg border border-slate-700 p-2"><div className="text-[11px] text-slate-400">{t('Dépenses', 'Expenses')}</div><div className="text-sm sm:text-base font-extrabold text-red-400" data-expenses-out>{formatCurrencyAr(sum(out))}</div></div>
          <div className="rounded-lg border border-slate-700 p-2"><div className="text-[11px] text-slate-400">{t('Solde', 'Balance')}</div><div className={`text-sm sm:text-base font-extrabold ${sum(inn) - sum(out) < 0 ? 'text-red-400' : 'text-white'}`} data-expenses-net>{formatCurrencyAr(sum(inn) - sum(out))}</div></div>
        </div>
        <div className="grid grid-cols-3 gap-1.5" role="tablist" aria-label={t('Ce que je veux voir', 'What to show')}>
          {([['out', t('Dépenses', 'Expenses')], ['in', t('Reçu', 'Received')], ['all', t('Tout', 'All')]] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={kind === id} onClick={() => { setKind(id); setCat(''); }} className={btn(kind === id)}>{label}</button>)}
        </div>
        {cats.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label={t('Catégorie', 'Category')}>
            <button type="button" aria-pressed={!cat} onClick={() => setCat('')} className={`${btn(!cat)} px-3 shrink-0`}>{t('Toutes', 'All')}</button>
            {cats.map(c => <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(cat === c ? '' : c)} className={`${btn(cat === c)} px-3 shrink-0`}>{c}</button>)}
          </div>
        )}
      </div>
      {days.length === 0 ? (
        <div className="bg-[#0f1722] border rounded-xl border-slate-700 p-6 text-center text-sm text-slate-300" data-expenses-empty>{t('Aucune ligne sur cette période.', 'No entries in this period.')}</div>
      ) : days.map(d => {
        const rows = shown.filter(c => c.date === d);
        return (
          <section key={d} className="bg-[#0f1722] border rounded-xl border-slate-700 overflow-hidden" data-expenses-day={d}>
            <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-700 bg-slate-900/50">
              <h2 data-notranslate="" className="text-sm font-bold text-white capitalize truncate">{dayTitle(d, l)}</h2>
              <span className="text-xs text-slate-300 shrink-0">{rows.length} {t(rows.length > 1 ? 'lignes' : 'ligne', rows.length > 1 ? 'lines' : 'line')}</span>
            </div>
            <ul className="divide-y divide-slate-800">
              {rows.map(c => (
                <li key={c.id} className="flex items-start gap-3 px-3 py-2.5" data-expense-row>
                  <div className="w-12 shrink-0 text-sm font-semibold text-slate-300 tabular-nums pt-0.5" data-expense-time>{timeOf(c.created_at) || '—'}</div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-white truncate">{c.category || t('Sans catégorie', 'No category')}</div>
                    {(c.note || c.client_name) && <div className="text-xs text-slate-400 break-words">{[c.client_name, c.note].filter(Boolean).join(' · ')}</div>}
                  </div>
                  <div className={`shrink-0 text-right text-base font-extrabold tabular-nums ${c.kind === 'out' ? 'text-red-400' : 'text-emerald-400'}`} data-expense-amount>{c.kind === 'out' ? '−' : '+'}{formatCurrencyAr(c.amount_ar)}</div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <p className="text-[11px] text-slate-500 text-center">{t('Pour ajouter ou corriger une dépense : Finances, sur le site.', 'To add or fix an expense: Finance, on the main site.')}</p>
    </div>
  );
};
