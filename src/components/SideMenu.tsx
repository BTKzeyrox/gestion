// (11/12) Publié sur Vercel : relancé par un 2e commit car le premier n'avait pas déclenché de déploiement.
// Menu latéral des appli plein écran (gestionnaire et vendeur) : un bouton « trois barres » ouvre un panneau à gauche ; on touche une rubrique, le panneau se ferme et la page de cette rubrique s'ouvre. « Déconnexion » est tout en bas du panneau.
// Utilisé par : views/GestionApp.tsx et views/PosSellerPage.tsx (mode plein écran). Pour modifier : ajouter une rubrique = une entrée dans `items`. Contrôlé par : npm run check:gestion-app.
import { useBackClose } from '../utils/useBackClose';
import React, { useEffect } from 'react';
import { LogOut, Menu, X } from 'lucide-react';

export interface SideItem { id: string; label: string; icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>; on?: boolean; badge?: number; onClick: () => void }

export const SideMenuButton: React.FC<{ onClick: () => void; label: string; open: boolean }> = ({ onClick, label, open }) => (
  <button type="button" onClick={onClick} aria-label={label} aria-expanded={open} aria-haspopup="dialog" data-side-menu-button
    className="shrink-0 min-h-[44px] min-w-[44px] rounded-xl border border-slate-600 flex items-center justify-center text-slate-100 active:scale-95"><Menu className="w-6 h-6" aria-hidden={true} /></button>
);

export const SideMenu: React.FC<{ open: boolean; onClose: () => void; title: string; items: SideItem[]; closeLabel: string; logoutLabel: string; onLogout: () => void; top?: React.ReactNode }> = ({ open, onClose, title, items, closeLabel, logoutLabel, onLogout, top }) => {
  useBackClose(open, onClose);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[95] flex" role="dialog" aria-modal="true" aria-label={title} data-side-menu>
      <aside className="w-72 max-w-[85vw] h-full flex flex-col bg-[#0b1220] border-r border-slate-700 text-slate-100" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="flex items-center gap-2 px-3 min-h-[52px] border-b border-slate-700">
          <h2 className="flex-1 min-w-0 truncate text-base font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label={closeLabel} data-side-menu-close className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300"><X className="w-5 h-5" aria-hidden={true} /></button>
        </div>
        {top}
        <nav className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1" data-side-menu-list>
          {items.map(x => {
            const Icon = x.icon;
            return (
              <button key={x.id} type="button" aria-current={x.on ? 'page' : undefined} data-side-menu-item={x.id} onClick={() => { onClose(); x.onClick(); }}
                className={`relative w-full min-h-[52px] px-3 rounded-xl flex items-center gap-3 text-sm font-semibold text-left ${x.on ? 'bg-emerald-700 text-white' : 'text-slate-200 hover:bg-slate-800'}`}>
                <Icon className="w-5 h-5 shrink-0" aria-hidden={true} /><span className="truncate">{x.label}</span>
                {x.badge ? <span className="ml-auto min-w-[20px] h-5 rounded-full bg-orange-500 text-white text-[11px] leading-5 text-center px-1" data-side-menu-badge>{x.badge}</span> : null}
              </button>
            );
          })}
        </nav>
        <div className="p-2 border-t border-slate-700">
          <button type="button" onClick={() => { onClose(); onLogout(); }} data-side-menu-logout className="w-full min-h-[52px] px-3 rounded-xl border border-red-500/60 text-red-300 text-sm font-semibold flex items-center gap-3"><LogOut className="w-5 h-5" aria-hidden={true} />{logoutLabel}</button>
        </div>
      </aside>
      <button type="button" aria-label={closeLabel} onClick={onClose} className="flex-1 bg-black/60 cursor-default" tabIndex={-1} data-side-menu-backdrop />
    </div>
  );
};
