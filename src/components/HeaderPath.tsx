// Chemin cliquable à gauche de l'en-tête (grand écran seulement, BTK 2026-11-29) : icône menu + « Gestion Pro › Entrée › Onglet ».
// Utilisé par : TopBar.tsx. Les noms viennent du menu (utils/menuGroups.ts) : jamais de texte écrit en double.
// Pour modifier : segments dans pathOf() ; l'icône menu replie / ouvre la barre latérale (onToggleSidebar, venu d'App.tsx).
import React from 'react';
import { ClipboardCheck, Menu, Home, Newspaper, Users, Building2, Wallet, Package, LayoutGrid, MessageSquare, Calendar, ShieldCheck, Settings } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { db } from '../db/store';
import { readCompany } from '../utils/companyRules';
import { pathOf } from '../utils/headerPath';
import { locate, menuFor } from '../utils/menuGroups';
import { goToTab } from '../utils/menuNav';
import { getStatsTab } from '../utils/statsNav';

const ICON: Record<string, React.ElementType> = { home: Home, feed: Newspaper, missions: ClipboardCheck, team: Users, clients: Building2, money: Wallet, stock: Package, charts: LayoutGrid, messages: MessageSquare, calendar: Calendar, control: ShieldCheck, settings: Settings };
// Ces groupes ont plusieurs destinations utiles à portée de main dans le header.
// Actualités et Équipe gardent un libellé simple, sans dupliquer le menu latéral.
const HEADER_SUBMENU_GROUPS = new Set(['missions', 'clients', 'money', 'stock']);
export const HeaderPath: React.FC<{ role: unknown; activeView?: string; onNavigate: (v: string) => void; onToggleSidebar?: () => void }> = ({ role, activeView, onNavigate, onToggleSidebar }) => {
  const { theme, lang } = useApp();
  const L = theme === 'light';
  const hidden = readCompany(db.getSettings().company).modules.hidden;
  const parts = pathOf(role, activeView || 'feed', hidden, getStatsTab(), lang === 'en' ? 'en' : 'fr', onNavigate);
  const hit = locate(role, activeView || 'feed', hidden, getStatsTab());
  const group = hit ? menuFor(role, hidden).find(g => g.id === hit.group) : undefined;
  const tabs = group && HEADER_SUBMENU_GROUPS.has(group.id) && group.tabs.length > 1 ? group.tabs : [];
  const statsTab = getStatsTab();
  const groupLabel = group ? (lang === 'en' ? group.en : group.fr) : '';
  const txt = L ? 'text-slate-600 hover:text-slate-900' : 'text-slate-300 hover:text-white';
  return (
    <div className="hidden xl:flex items-center gap-1 min-w-0 flex-1 max-w-[calc(39%-1rem)] min-[1400px]:max-w-[calc(36%-1.5rem)]" data-header-path>
      {onToggleSidebar && <button type="button" onClick={onToggleSidebar} title={lang === 'en' ? 'Menu' : 'Menu'} aria-label={lang === 'en' ? 'Open or close the side menu' : 'Ouvrir ou fermer le menu de côté'} data-header-menu-toggle className={`shrink-0 w-10 h-10 flex items-center justify-center rounded-full border cursor-pointer ${L ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100' : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'}`}><Menu className="w-5 h-5" /></button>}
      {tabs.length > 0 ? (
        <nav aria-label={lang === 'en' ? `${groupLabel} submenu` : `Sous-menu ${groupLabel}`} className="flex items-center gap-1 min-w-0 overflow-x-auto ml-1 text-sm font-semibold [scrollbar-width:none]" data-header-submenu>
          <span className={`shrink-0 px-1.5 text-xs uppercase tracking-wide ${L ? 'text-slate-500' : 'text-slate-400'}`} data-header-submenu-group>{groupLabel}</span>
          {tabs.map(tb => {
            const selected = tb.view === activeView && (tb.view !== 'stats' || (tb.statsTab === 'finance') === (statsTab === 'finance'));
            return <button key={tb.id} type="button" onClick={() => goToTab(tb, onNavigate)} aria-current={selected ? 'page' : undefined} data-header-submenu-item={tb.id}
              className={`min-h-[36px] px-2.5 rounded-lg whitespace-nowrap shrink-0 transition-colors ${selected ? (L ? 'bg-emerald-50 text-emerald-700' : 'bg-emerald-950/50 text-emerald-300') : `${txt} hover:bg-black/5`}`}>
              {lang === 'en' ? tb.en : tb.fr}
            </button>;
          })}
        </nav>
      ) : (
        <div className={`flex items-center gap-1.5 min-w-0 overflow-hidden ml-1 text-sm font-semibold ${L ? 'text-slate-900' : 'text-white'}`} data-header-current>
          {(() => { const p = parts[parts.length - 1]; const Ic = p?.group ? ICON[p.group] || Settings : undefined; return <><span className="shrink-0">{Ic && <Ic className="w-4 h-4" />}</span><span className="truncate">{p?.label || ''}</span></>; })()}
        </div>
      )}
    </div>
  );
};
