// Chemin cliquable à gauche de l'en-tête (grand écran seulement, BTK 2026-11-29) : icône menu + « Gestion Pro › Entrée › Onglet ».
// Utilisé par : TopBar.tsx. Les noms viennent du menu (utils/menuGroups.ts) : jamais de texte écrit en double.
// Pour modifier : segments dans pathOf() ; l'icône menu replie / ouvre la barre latérale (onToggleSidebar, venu d'App.tsx).
import React from 'react';
import { ChevronRight, ClipboardCheck, Menu, Home, Newspaper, Users, Building2, Wallet, Package, LayoutGrid, MessageSquare, Calendar, ShieldCheck, Settings } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { db } from '../db/store';
import { readCompany } from '../utils/companyRules';
import { pathOf } from '../utils/headerPath';
import { getStatsTab } from '../utils/statsNav';

const ICON: Record<string, React.ElementType> = { home: Home, feed: Newspaper, missions: ClipboardCheck, team: Users, clients: Building2, money: Wallet, stock: Package, charts: LayoutGrid, messages: MessageSquare, calendar: Calendar, control: ShieldCheck, settings: Settings };
export const HeaderPath: React.FC<{ role: unknown; activeView?: string; onNavigate: (v: string) => void; onToggleSidebar?: () => void }> = ({ role, activeView, onNavigate, onToggleSidebar }) => {
  const { theme, lang } = useApp();
  const L = theme === 'light';
  const hidden = readCompany(db.getSettings().company).modules.hidden;
  const parts = pathOf(role, activeView || 'feed', hidden, getStatsTab(), lang === 'en' ? 'en' : 'fr', onNavigate);
  const txt = L ? 'text-slate-600 hover:text-slate-900' : 'text-slate-300 hover:text-white';
  return (
    <div className="hidden xl:flex items-center gap-1 min-w-0 flex-1 max-w-[calc(39%-1rem)] min-[1400px]:max-w-[calc(36%-1.5rem)]" data-header-path>
      {onToggleSidebar && <button type="button" onClick={onToggleSidebar} title={lang === 'en' ? 'Menu' : 'Menu'} aria-label={lang === 'en' ? 'Open or close the side menu' : 'Ouvrir ou fermer le menu de côté'} data-header-menu-toggle className={`shrink-0 w-10 h-10 flex items-center justify-center rounded-full border cursor-pointer ${L ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100' : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'}`}><Menu className="w-5 h-5" /></button>}
      <nav aria-label={lang === 'en' ? 'Path' : 'Chemin'} className="flex items-center gap-0.5 min-w-0 overflow-hidden ml-1 text-sm font-semibold" data-header-crumbs>
        {parts.map((p, i) => {
          const last = i === parts.length - 1, Ic = p.group ? ICON[p.group] || Settings : undefined;
          return (
            <React.Fragment key={p.key}>
              {i > 0 && <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-500" aria-hidden="true" />}
              <button type="button" disabled={!p.go} onClick={p.go} aria-current={last ? 'page' : undefined} data-crumb={p.key}
                className={`min-h-[36px] px-2 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 [word-break:normal] [overflow-wrap:normal] ${last ? (L ? 'text-slate-900' : 'text-white') : txt} ${p.go ? 'cursor-pointer hover:bg-black/5' : ''} ${i === 0 ? 'max-2xl:hidden' : ''}`}>
                {Ic && <Ic className="w-4 h-4 shrink-0" />}<span>{p.label}</span>
              </button>
            </React.Fragment>
          );
        })}
      </nav>
    </div>
  );
};
