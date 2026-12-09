// Caisse : page « Réglages » (bouton engrenage). Elle reçoit tout ce qui ne sert pas à chaque vente : thème, stockage, plan du stock, tri et colonnes, actualiser, déconnexion, aide.
// Utilisé par : PosTopBar.tsx (PosSettingsButton), donc par views/admin/PosPage.tsx et views/PosSellerPage.tsx. Le ticket en cours reste intact : cette page se pose PAR-DESSUS la caisse.
// Pour modifier : ajoute une <PosSettingsSection> dans « extra » de la page de caisse ; le tri/colonnes viennent de PosSortBar et PosColsPicker.
import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Moon, Sun } from 'lucide-react';
import { PosSortBar } from './PosSortBar';
import { PosColsPicker } from './PosColsPicker';
import type { PosSort, PosSortKey } from '../../utils/posSort';
import type { PosCols } from '../../utils/posCols';
import { useLockBodyScroll } from '../../utils/useLockBodyScroll';

export type PosView = { sort: PosSort; onSort: (s: PosSort) => void; cols: PosCols; onCols: (c: PosCols) => void; hide?: PosSortKey[] };

export const PosSettingsSection: React.FC<{ title: string; children: React.ReactNode; data?: string }> = ({ title, children, data }) => (
  <section className="rounded-2xl border border-slate-700 bg-[#0f1722] p-3 space-y-2" {...(data ? { [data]: '' } : {})}>
    <h2 className="text-sm font-bold text-white">{title}</h2>
    {children}
  </section>
);

/** Gros bouton d'action d'une section (≥ 48 px). */
export const PosSettingsAction: React.FC<{ onClick: () => void; children: React.ReactNode; disabled?: boolean; data?: string; tone?: 'normal' | 'danger' }> = ({ onClick, children, disabled, data, tone = 'normal' }) => (
  <button type="button" onClick={onClick} disabled={disabled} {...(data ? { [data]: '' } : {})}
    className={`w-full min-h-[52px] px-4 rounded-xl border text-sm font-semibold flex items-center gap-2 text-left disabled:opacity-50 ${tone === 'danger' ? 'border-red-500/60 text-red-300' : 'border-slate-600 text-slate-100 bg-slate-900/60'}`}>{children}</button>
);

interface Props {
  t: (fr: string, en: string) => string;
  onClose: () => void;
  theme: 'dark' | 'light'; onToggleTheme: () => void;
  view?: PosView;
  help?: string;
  who?: string;                         // nom du vendeur connecté, affiché dans le titre
  extra?: React.ReactNode;
}

export const PosSettingsPage: React.FC<Props> = ({ t, onClose, theme, onToggleTheme, view, help, who, extra }) => {
  useLockBodyScroll(true);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={t('Réglages de la Caisse', 'Cash register settings')} data-pos-settings-page className="fixed inset-0 z-[95] bg-[#0b1220] text-slate-100 overflow-y-auto">
      <div className="sticky top-0 z-10 bg-[#0b1220] border-b border-slate-700 px-3 py-2 flex items-center gap-3">
        <button type="button" onClick={onClose} data-pos-settings-back className="min-h-[52px] px-4 rounded-xl bg-emerald-600 text-white font-bold flex items-center gap-2"><ArrowLeft className="w-5 h-5" aria-hidden="true" />{t('Retour à la vente', 'Back to sale')}</button>
        <h1 className="text-base font-bold">{t('Réglages de la Caisse', 'Cash register settings')}{who ? <span className="block text-xs font-normal text-slate-400">{who}</span> : null}</h1>
      </div>
      <div className="max-w-xl mx-auto p-3 space-y-3 pb-10">
        <PosSettingsSection title={t('Apparence', 'Appearance')}>
          <button type="button" onClick={onToggleTheme} aria-pressed={theme === 'light'} data-pos-theme-toggle className="w-full min-h-[52px] px-4 rounded-xl border border-slate-600 bg-slate-900/60 text-sm font-semibold flex items-center gap-2 cursor-pointer">
            {theme === 'light' ? <Sun className="w-5 h-5" aria-hidden="true" /> : <Moon className="w-5 h-5" aria-hidden="true" />}{t('Thème', 'Theme')} : {theme === 'light' ? t('Clair', 'Light') : t('Sombre', 'Dark')}
          </button>
        </PosSettingsSection>
        {extra}
        {view && (
          <PosSettingsSection title={t('Affichage des produits', 'Product display')} data="data-pos-settings-view">
            <PosSortBar sort={view.sort} onChange={view.onSort} t={t} hide={view.hide} variant="list" />
            <PosColsPicker cols={view.cols} onChange={view.onCols} t={t} />
          </PosSettingsSection>
        )}
        {help && <PosSettingsSection title={t('Aide', 'Help')}><p className="text-sm text-slate-300">{help}</p></PosSettingsSection>}
      </div>
    </div>, document.body);
};
