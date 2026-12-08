// Barre fixe du haut de la Caisse (solution B de BTK) : rangée 1 = recherche + calculatrice ; rangée 2 (défile à l'horizontale) = stockage, Favoris, Trier, onglets.
// Utilisé par : views/admin/PosPage.tsx et views/PosSellerPage.tsx. Les boutons rares (Actualiser, Déconnexion) restent dans le bandeau de la page, qui défile.
// Pour modifier : le tri garde la règle de utils/posSort.ts ; la feuille « Trier » affiche PosSortBar en liste et le choix des colonnes.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpDown, Calculator, Moon, Settings, Star, Sun, X } from 'lucide-react';
import { PosSortBar } from './PosSortBar';
import { PosColsPicker } from './PosColsPicker';
import { toggleSortKey, type PosSort, type PosSortKey } from '../../utils/posSort';
import type { PosCols } from '../../utils/posCols';

export interface PosBarTab { id: string; label: string }
interface Props {
  t: (fr: string, en: string) => string;
  stickyClass: string;                 // position collante (dépend de l'en-tête de l'appareil)
  search?: React.ReactNode;            // rangée 1 : le champ de recherche (absent hors de l'onglet Vente)
  calcOpen: boolean; onCalc: () => void;
  chips?: React.ReactNode;             // stockages (responsable, s'il y en a plusieurs)
  view?: { sort: PosSort; onSort: (s: PosSort) => void; cols: PosCols; onCols: (c: PosCols) => void; hide?: PosSortKey[] };
  tabs: PosBarTab[]; tab: string; onTab: (id: string) => void; tabsExtra?: Record<string, string>;
}

const btn = 'shrink-0 min-h-[40px] px-3 rounded-xl border text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer';
const on = 'bg-emerald-600 border-emerald-500 text-white';
const off = 'bg-[#0f1722] border-slate-700 text-slate-200';

export const PosSettingsButton: React.FC<{ t: (fr: string, en: string) => string; theme: 'dark' | 'light'; onToggleTheme: () => void; extra?: React.ReactNode }> = ({ t, theme, onToggleTheme, extra }) => {
  const [settings, setSettings] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!settings) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setSettings(false); };
    const away = (e: Event) => { const n = e.target as Node | null; if (box.current && n && !box.current.contains(n)) setSettings(false); }; // toucher en dehors du panneau le ferme
    window.addEventListener('keydown', k);
    document.addEventListener('pointerdown', away, true);
    return () => { window.removeEventListener('keydown', k); document.removeEventListener('pointerdown', away, true); };
  }, [settings]);
  return <div ref={box} className="relative shrink-0">
    <button type="button" aria-expanded={settings} aria-haspopup="dialog" aria-label={t('Réglages de la Caisse', 'Cash register settings')} title={t('Réglages', 'Settings')} onClick={() => setSettings(v => !v)} data-pos-settings-toggle className="shrink-0 min-h-[44px] min-w-[44px] rounded-xl border border-slate-700 bg-slate-900/60 text-slate-300 flex items-center justify-center cursor-pointer"><Settings className="w-4 h-4" aria-hidden="true" /></button>
    {settings && <div role="dialog" aria-label={t('Réglages de la Caisse', 'Cash register settings')} data-pos-settings-menu className="absolute right-0 top-full mt-1 z-30 w-64 rounded-2xl border border-slate-700 bg-[#0b1220] p-3 shadow-2xl text-slate-100">
      <p className="text-sm font-bold mb-2">{t('Réglages rapides', 'Quick settings')}</p>
      <div className="flex items-center gap-2"><span className="flex-1 text-xs text-slate-300">{t('Thème', 'Theme')}</span><button type="button" onClick={onToggleTheme} aria-pressed={theme === 'light'} data-pos-theme-toggle className="min-h-[44px] px-3 rounded-xl border border-slate-600 bg-slate-900/70 text-sm font-semibold flex items-center gap-1.5 cursor-pointer">{theme === 'light' ? <Sun className="w-4 h-4 text-amber-300" aria-hidden="true" /> : <Moon className="w-4 h-4 text-sky-300" aria-hidden="true" />}{theme === 'light' ? t('Clair', 'Light') : t('Sombre', 'Dark')}</button></div>
      {extra}
    </div>}
  </div>;
};

export const PosTopBar: React.FC<Props> = ({ t, stickyClass, search, calcOpen, onCalc, chips, view, tabs, tab, onTab, tabsExtra }) => {
  const [sheet, setSheet] = useState(false);
  useEffect(() => {
    if (!sheet) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setSheet(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [sheet]);
  const fav = !!view && view.sort.some(x => x.key === 'favorite');
  const sorted = !!view && view.sort.filter(x => x.key !== 'favorite').length > 0;
  const calc = (
    <button type="button" aria-pressed={calcOpen} aria-label={t('Calculatrice', 'Calculator')} onClick={onCalc} data-pos-calc-toggle
      // Couleurs FIXES (style en ligne) : le thème de l'application ne doit pas les ternir ; jaune vif + contour noir = repérable d'un coup d'œil.
      style={{ background: calcOpen ? '#fb923c' : '#facc15', color: '#111827', border: '3px solid #111827', boxShadow: calcOpen ? '0 0 0 3px #ffffff' : '0 0 0 3px rgba(250,204,21,0.55), 0 2px 10px rgba(250,204,21,0.6)' }}
      className="shrink-0 min-h-[56px] min-w-[56px] rounded-xl flex items-center justify-center cursor-pointer active:scale-95">
      <Calculator className="w-[30px] h-[30px]" strokeWidth={2.75} aria-hidden="true" /></button>
  );
  return (
    <div className={`${stickyClass} z-10 -mx-1 px-1 py-1.5 space-y-1.5 bg-[#0b1220]`} data-pos-topbar>
      <div className="relative flex items-center gap-2">
        {search && <div className="flex items-center gap-2 flex-1 min-w-0">{search}{calc}</div>}
        {!search && calc}
      </div>
      <div className="flex items-center gap-2 overflow-x-auto flex-nowrap pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-pos-topbar-row2>
        {chips}
        {view && (
          <>
            <button type="button" aria-pressed={fav} onClick={() => view.onSort(toggleSortKey(view.sort, 'favorite'))} data-pos-fav-toggle className={`${btn} ${fav ? on : off}`}><Star className="w-4 h-4" aria-hidden="true" />{t('Favoris', 'Favorites')}</button>
            <button type="button" aria-haspopup="dialog" aria-expanded={sheet} onClick={() => setSheet(true)} data-pos-sort-open className={`${btn} ${sorted ? on : off}`}><ArrowUpDown className="w-4 h-4" aria-hidden="true" />{t('Trier', 'Sort')}</button>
          </>
        )}
        <div role="tablist" aria-label={t('Caisse', 'Cash register')} className="shrink-0 inline-flex rounded-xl border border-slate-700 overflow-hidden" data-pos-tabs {...(tabsExtra || {})}>
          {tabs.map(x => <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} onClick={() => onTab(x.id)} data-pos-tab={x.id} className={`min-h-[40px] px-3 text-sm font-bold cursor-pointer ${tab === x.id ? on : off}`}>{x.label}</button>)}
        </div>
      </div>
      {sheet && view && createPortal(
        <div className="fixed inset-0 z-[90] bg-black/60 flex items-end sm:items-center justify-center sm:p-4" onClick={() => setSheet(false)} data-pos-sort-sheet>
          <div role="dialog" aria-label={t('Trier les produits', 'Sort products')} onClick={e => e.stopPropagation()} className="w-full sm:max-w-sm max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-slate-700 bg-[#0b1220] text-slate-100 shadow-2xl overflow-hidden">
            <div className="flex items-center gap-2 px-4 pt-3 pb-2 shrink-0">
              <p className="flex-1 font-bold text-base">{t('Trier', 'Sort')}</p>
              <button type="button" aria-label={t('Fermer', 'Close')} onClick={() => setSheet(false)} className="w-11 h-11 rounded-full flex items-center justify-center hover:bg-white/10 cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-4 space-y-4">
              <PosSortBar sort={view.sort} onChange={view.onSort} t={t} hide={view.hide} variant="list" />
              <PosColsPicker cols={view.cols} onChange={view.onCols} t={t} />
            </div>
          </div>
        </div>, document.body)}
    </div>
  );
};
