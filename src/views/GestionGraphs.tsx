// Graphiques de l'application plein écran du gestionnaire : seulement ce qui touche la Caisse et le stock (Argent : ventes, bénéfice, pertes ; Stock : valeur, produits qui sortent). Pas de graphiques des missions.
// Utilisé par : views/GestionApp.tsx. Les cartes elles-mêmes viennent de views/admin/graphs/. Le responsable voit Argent + Stock ; un chef d'équipe autorisé voit SEULEMENT Stock (Argent contient les salaires).
import React, { useEffect, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { db } from '../db/store';
import { useApp } from '../context/AppContext';
import { comparableRanges, periodLabel, shiftAnchor, todayMada, type StatsGranularity } from '../utils/stats';
import { ALL_SPACES, DEFAULT_STORAGE_ID } from '../utils/stock';
import { cleanSpaceChoice } from '../utils/stockLink';
import { visibleCards, type GraphFilter } from '../utils/graphsPage';
import { GraphsMoney } from './admin/graphs/GraphsMoney';
import { GraphsStock } from './admin/graphs/GraphsStock';
import { GraphFoldContext } from './admin/graphs/GraphCard';

const GRANS: StatsGranularity[] = ['week', 'month', 'year'];
const GRAN_LABEL: Record<string, { fr: string; en: string }> = { week: { fr: 'Semaine', en: 'Week' }, month: { fr: 'Mois', en: 'Month' }, year: { fr: 'Année', en: 'Year' } };
const btn = (on: boolean) => `min-h-[44px] rounded-lg text-sm font-semibold border ${on ? 'bg-emerald-700 border-emerald-500 text-white' : 'bg-slate-900/60 border-slate-700 text-slate-200'}`;
const arrow = 'min-h-[44px] min-w-[44px] rounded-lg border border-slate-700 bg-slate-900/60 text-white flex items-center justify-center disabled:opacity-40';
const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* pas gardé */ } };

export const GestionGraphs: React.FC = () => {
  const { lang } = useApp();
  const l = lang === 'en' ? 'en' : 'fr';
  const t = (fr: string, en: string) => (l === 'en' ? en : fr);
  const [, force] = useState(0);
  useEffect(() => db.subscribe(() => force(n => n + 1)), []);
  const isAdmin = db.getCurrentUser()?.role === 'admin';
  const today = todayMada();
  const [group, setGroup] = useState<'all' | 'money' | 'stock'>(() => { const v = read('df_gestion_graph_group'); return v === 'money' || v === 'stock' || v === 'all' ? v : 'all'; });
  const [g, setG] = useState<StatsGranularity>(() => { const v = read('df_gestion_graph_gran'); return v === 'week' || v === 'year' || v === 'month' ? v : 'month'; });
  const [anchor, setAnchor] = useState(today);
  const spaces = db.getStockSpaces();
  const [picked, setPicked] = useState<string[] | null>(() => { try { return cleanSpaceChoice(JSON.parse(localStorage.getItem('df_gestion_graph_spaces') || 'null'), db.getStockSpaces().map(s => s.id)); } catch { return null; } }); // stockages reliés (null = tous)
  const grp: 'all' | 'money' | 'stock' = isAdmin ? group : 'stock'; // un chef d'équipe : Stock seulement
  const spaceIds = spaces.length > 1 ? cleanSpaceChoice(picked, spaces.map(s => s.id)) : null;
  const spaceId = spaces.length > 1 ? (spaceIds && spaceIds.length === 1 ? spaceIds[0] : ALL_SPACES) : spaces[0]?.id || DEFAULT_STORAGE_ID;
  const choose = (next: string[] | null) => { const c = cleanSpaceChoice(next, spaces.map(s => s.id)); setPicked(c); write('df_gestion_graph_spaces', JSON.stringify(c)); };
  const isOn = (id: string) => spaceIds === null || spaceIds.includes(id);
  const toggle = (id: string) => { const cur = spaceIds === null ? spaces.map(s => s.id) : spaceIds; const next = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]; if (next.length === 0) return; choose(next); }; // au moins un stockage reste coché
  const ranges = comparableRanges(g, anchor, today), range = ranges.cur;
  const atPresent = today >= range.start && today <= range.end || ranges.isFuture;
  const filters: GraphFilter[] = grp === 'all' ? ['money', 'stock'] : [grp];
  const ids = new Set(filters.flatMap(f => visibleCards(f).map(c => c.id))), show = (id: string) => ids.has(id);
  // Cartes pliables : au départ seules les 3 plus utiles sont ouvertes (argent reçu et dépensé, ventes par jour, bénéfice et pertes) ; le choix est gardé sur l'appareil
  const DEFAULT_OPEN = ['flow', 'salesperday', 'profitloss'];
  const [openIds, setOpenIds] = useState<string[]>(() => { try { const v = JSON.parse(localStorage.getItem('df_gestion_graph_open') || 'null'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : DEFAULT_OPEN; } catch { return DEFAULT_OPEN; } });
  const saveOpen = (next: string[]) => { setOpenIds(next); write('df_gestion_graph_open', JSON.stringify(next)); };
  const allIds = [...ids];
  const fold = { open: (id: string) => openIds.includes(id), toggle: (id: string) => saveOpen(openIds.includes(id) ? openIds.filter(x => x !== id) : [...openIds, id]) };
  const allOpen = allIds.length > 0 && allIds.every(id => openIds.includes(id));
  const chip = (on: boolean) => `min-h-[40px] px-3 rounded-lg border text-sm font-semibold ${on ? 'bg-sky-700 border-sky-600 text-white' : 'bg-slate-900/60 border-slate-600 text-slate-200'}`;
  const GROUPS: { id: 'all' | 'money' | 'stock'; fr: string; en: string }[] = [{ id: 'all', fr: 'Tout', en: 'All' }, { id: 'money', fr: 'Argent', en: 'Money' }, { id: 'stock', fr: 'Stock', en: 'Stock' }];
  return (
    <div className="max-w-7xl mx-auto px-2 sm:px-3 py-3 space-y-3" data-gestion-graphs>
      <div className="bg-[#0f1722] border rounded-xl border-slate-700 p-3 sm:p-4 space-y-3">
        {isAdmin && (
          <div className="grid grid-cols-3 gap-1.5" role="tablist" aria-label={t('Groupe de graphiques', 'Chart group')}>
            {GROUPS.map(x => <button key={x.id} type="button" role="tab" aria-selected={grp === x.id} onClick={() => { setGroup(x.id); write('df_gestion_graph_group', x.id); }} className={btn(grp === x.id)}>{l === 'en' ? x.en : x.fr}</button>)}
          </div>
        )}
        <div className="grid grid-cols-3 gap-1.5" role="tablist" aria-label={t('Période', 'Period')}>
          {GRANS.map(id => <button key={id} type="button" role="tab" aria-selected={g === id} onClick={() => { setG(id); write('df_gestion_graph_gran', id); }} className={btn(g === id)}>{GRAN_LABEL[id][l]}</button>)}
        </div>
        <div className="flex items-center justify-between gap-2">
          <button type="button" aria-label={t('Période précédente', 'Previous period')} onClick={() => setAnchor(shiftAnchor(g, anchor, -1))} className={arrow}><ChevronLeft className="w-5 h-5" /></button>
          <div data-notranslate="" className="text-base sm:text-lg font-bold text-white truncate text-center min-w-0">{periodLabel(g, anchor, l)}</div>
          <button type="button" aria-label={t('Période suivante', 'Next period')} disabled={atPresent} onClick={() => setAnchor(shiftAnchor(g, anchor, 1))} className={arrow}><ChevronRight className="w-5 h-5" /></button>
        </div>
        <button type="button" onClick={() => setAnchor(today)} disabled={range.start <= today && today <= range.end} className="w-full min-h-[40px] rounded-lg border border-slate-700 bg-slate-900/60 text-slate-200 text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-40"><CalendarDays className="w-4 h-4" /> {t('Aujourd\'hui', 'Today')}</button>
        {spaces.length > 1 && (
          <div className="space-y-1.5" role="group" aria-label={t('Stockages reliés', 'Linked storages')} data-graph-spaces>
            <div className="text-sm text-slate-300">{t('Stockages réunis dans les graphiques', 'Storages combined in the charts')}</div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => choose(null)} aria-pressed={spaceIds === null} data-graph-space-all className={chip(spaceIds === null)}>{t('Tous', 'All')}</button>
              {spaces.map(s => <button key={s.id} type="button" onClick={() => toggle(s.id)} aria-pressed={isOn(s.id)} data-graph-space={s.id} className={chip(isOn(s.id))}>{isOn(s.id) ? '✓ ' : ''}{s.name}</button>)}
            </div>
            <p className="text-[11px] text-slate-500">{t('Un produit qui porte le même nom dans deux stockages compte une seule fois.', 'A product with the same name in two storages counts once.')}</p>
          </div>
        )}
      </div>
      <div className="flex justify-end">
        <button type="button" onClick={() => saveOpen(allOpen ? [] : allIds)} data-graph-fold-all className="min-h-[40px] px-3 rounded-lg border border-slate-700 bg-slate-900/60 text-slate-200 text-sm font-semibold">{allOpen ? t('Tout fermer', 'Close all') : t('Tout ouvrir', 'Open all')}</button>
      </div>
      <GraphFoldContext.Provider value={fold}>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
        {isAdmin && <GraphsMoney g={g} range={range} anchor={anchor} today={today} lang={l} show={show} />}
        <GraphsStock range={range} today={today} lang={l} spaceId={spaceId} spaceIds={spaces.length > 1 ? spaceIds : undefined} show={show} />
      </div>
      </GraphFoldContext.Provider>
    </div>
  );
};
