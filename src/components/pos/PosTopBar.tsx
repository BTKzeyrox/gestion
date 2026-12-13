// Barre fixe du haut de la Caisse : rangée 1 = recherche + calculatrice ; rangée 2 (défile à l'horizontale) = Favoris, onglets (et stockage du responsable). Le reste (tri, colonnes, thème…) est dans la page Réglages (PosSettingsPage).
// Utilisé par : views/admin/PosPage.tsx et views/PosSellerPage.tsx. Les boutons rares (Actualiser, Déconnexion, Zones…) sont dans la page Réglages.
// Pour modifier : le tri garde la règle de utils/posSort.ts ; le tri en liste et le choix des colonnes sont dans la page Réglages.
import React, { useState } from 'react';
import { Calculator, LayoutGrid, Settings, Star } from 'lucide-react';
import { PosSettingsPage, type PosView, type PosSettingsTab } from './PosSettingsPage';
import { toggleSortKey } from '../../utils/posSort';

export interface PosBarTab { id: string; label: string }
interface Props {
  t: (fr: string, en: string) => string;
  stickyClass: string;                 // position collante (dépend de l'en-tête de l'appareil)
  search?: React.ReactNode;            // rangée 1 : le champ de recherche (absent hors de l'onglet Vente)
  calcOpen: boolean; onCalc: () => void;
  menu?: React.ReactNode;              // plein écran : le bouton « trois barres » (menu latéral), tout à gauche de la rangée 1
  settings?: React.ReactNode;          // l'engrenage (page Réglages), à côté de la recherche et de la calculatrice
  onPlan?: () => void;                 // « Vue plan » : le plan des zones (seulement s'il y a au moins deux zones), entre la calculatrice et l'engrenage
  chips?: React.ReactNode;             // stockages (responsable, s'il y en a plusieurs)
  view?: PosView;
  tabs: PosBarTab[]; tab: string; onTab: (id: string) => void; tabsExtra?: Record<string, string>;
}

const btn = 'shrink-0 min-h-[40px] px-3 rounded-xl border text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer';
const on = 'bg-emerald-600 border-emerald-500 text-white';
const off = 'bg-[#0f1722] border-slate-700 text-slate-200';

export const PosSettingsButton: React.FC<{ t: (fr: string, en: string) => string; theme: 'dark' | 'light'; onToggleTheme: () => void; view?: PosView; help?: string; who?: string; tabs?: PosSettingsTab[] | ((close: () => void) => PosSettingsTab[]) }> = ({ t, theme, onToggleTheme, view, help, who, tabs }) => {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return <div className="shrink-0">
    <button type="button" aria-expanded={open} aria-haspopup="dialog" aria-label={t('Réglages de la Caisse', 'Cash register settings')} title={t('Réglages', 'Settings')} onClick={() => setOpen(true)} data-pos-settings-toggle className="shrink-0 min-h-[44px] min-w-[44px] rounded-xl border border-slate-700 bg-slate-900/60 text-slate-300 flex items-center justify-center cursor-pointer"><Settings className="w-5 h-5" aria-hidden="true" /></button>
    {open && <PosSettingsPage t={t} onClose={close} theme={theme} onToggleTheme={onToggleTheme} view={view} help={help} who={who} tabs={typeof tabs === 'function' ? tabs(close) : tabs} />}
  </div>;
};

export const PosTopBar: React.FC<Props> = ({ t, stickyClass, search, calcOpen, onCalc, menu, settings, onPlan, chips, view, tabs, tab, onTab, tabsExtra }) => {
  const fav = !!view && view.sort.some(x => x.key === 'favorite');
  const calc = (
    <button type="button" aria-pressed={calcOpen} aria-label={t('Calculatrice', 'Calculator')} onClick={onCalc} data-pos-calc-toggle
      // Couleurs FIXES (style en ligne) : le thème de l'application ne doit pas les ternir ; jaune vif + contour noir = repérable d'un coup d'œil.
      style={{ background: calcOpen ? '#fb923c' : '#facc15', color: '#111827', border: '3px solid #111827', boxShadow: calcOpen ? '0 0 0 3px #ffffff' : '0 0 0 3px rgba(250,204,21,0.55), 0 2px 10px rgba(250,204,21,0.6)' }}
      className="shrink-0 min-h-[56px] min-w-[56px] rounded-xl flex items-center justify-center cursor-pointer active:scale-95">
      <Calculator className="w-[30px] h-[30px]" strokeWidth={2.75} aria-hidden="true" /></button>
  );
  const planBtn = onPlan && (
    <button type="button" onClick={onPlan} aria-label={t('Vue plan', 'Plan view')} title={t('Vue plan', 'Plan view')} data-pos-plan-view
      className="shrink-0 min-h-[44px] px-3 rounded-xl border border-slate-600 bg-[#0f1722] text-slate-100 text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer">
      <LayoutGrid className="w-5 h-5" aria-hidden="true" /><span className="hidden min-[420px]:inline">{t('Vue plan', 'Plan view')}</span></button>
  );
  return (
    <div className={`${stickyClass} z-20 -mx-1 px-1 py-1.5 lg:mx-0 lg:px-3 lg:py-2 lg:rounded-xl space-y-1.5 bg-[#0b1220]`} data-pos-topbar>
      <div className="relative flex items-center gap-2">
        {menu}
        {search && <div className="flex items-center gap-2 flex-1 min-w-0">{search}{calc}{planBtn}{settings}</div>}
        {!search && <>{calc}{planBtn}{settings}</>}
      </div>
      <div className="flex items-center gap-2 overflow-x-auto flex-nowrap pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-pos-topbar-row2>
        {chips}
        {view && (
          <>
            <button type="button" aria-pressed={fav} onClick={() => view.onSort(toggleSortKey(view.sort, 'favorite'))} data-pos-fav-toggle className={`${btn} ${fav ? on : off}`}><Star className="w-4 h-4" aria-hidden="true" />{t('Favoris', 'Favorites')}</button>
          </>
        )}
        {tabs.length > 0 && <div role="tablist" aria-label={t('Caisse', 'Cash register')} className="shrink-0 inline-flex rounded-xl border border-slate-700 overflow-hidden" data-pos-tabs {...(tabsExtra || {})}>
          {tabs.map(x => <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} onClick={() => onTab(x.id)} data-pos-tab={x.id} className={`min-h-[40px] px-3 text-sm font-bold cursor-pointer ${tab === x.id ? on : off}`}>{x.label}</button>)}
        </div>}
      </div>
    </div>
  );
};
