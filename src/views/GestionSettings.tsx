// Réglages de l'application plein écran du gestionnaire : un sous-menu (Affichage, Conditions, Compte, Aide), chaque sous-menu sur SA page. Séparé des Réglages du site.
// Utilisé par : views/GestionApp.tsx. « Conditions » (remises, hausse, retours, sons…) = le réglage de la Caisse déjà existant (components/PosSettingsSection) ; seulement le responsable.
// Affichage : thème, tri et colonnes de la grille de la Caisse (gardés sur l'appareil ; la Caisse les relit tout de suite grâce à l'événement df-pos-view).
import React, { useState } from 'react';
import { LogOut, Moon, Sun, ArrowLeft } from 'lucide-react';
import { db } from '../db/store';
import { useApp } from '../context/AppContext';
import { askConfirm } from '../components/ConfirmModal';
import { PosSettingsSection as Card } from '../components/pos/PosSettingsPage';
import { PosSettingsSection } from '../components/PosSettingsSection';
import { PosSortBar } from '../components/pos/PosSortBar';
import { PosColsPicker } from '../components/pos/PosColsPicker';
import { readPosSort, writePosSort } from '../utils/posSort';
import { readPosCols, writePosCols } from '../utils/posCols';
import { readSettingPage, settingPagesFor, setGestionOn, writeSettingPage, type SettingPage } from '../utils/gestionMode';

export const POS_VIEW_EVENT = 'df-pos-view';
const LABEL: Record<SettingPage, [string, string]> = { affichage: ['Affichage', 'Display'], conditions: ['Conditions de la Caisse', 'Register rules'], compte: ['Compte', 'Account'], aide: ['Aide', 'Help'] };

const Display: React.FC<{ t: (fr: string, en: string) => string }> = ({ t }) => {
  const { theme, toggleTheme } = useApp();
  const store = typeof localStorage === 'undefined' ? null : localStorage;
  const [sort, setSort] = useState(() => readPosSort(store));
  const [cols, setCols] = useState(() => readPosCols(store));
  const changed = () => { try { window.dispatchEvent(new Event(POS_VIEW_EVENT)); } catch { /* pas de fenêtre */ } };
  return (<>
    <Card title={t('Apparence', 'Appearance')}>
      <button type="button" onClick={toggleTheme} aria-pressed={theme === 'light'} data-gestion-theme className="w-full min-h-[52px] px-4 rounded-xl border border-slate-600 bg-slate-900/60 text-sm font-semibold flex items-center gap-2">
        {theme === 'light' ? <Sun className="w-5 h-5" aria-hidden="true" /> : <Moon className="w-5 h-5" aria-hidden="true" />}{t('Thème', 'Theme')} : {theme === 'light' ? t('Clair', 'Light') : t('Sombre', 'Dark')}
      </button>
    </Card>
    <Card title={t('Affichage des produits dans la Caisse', 'Product display in the register')}>
      <PosSortBar sort={sort} onChange={s => { setSort(s); writePosSort(store, s); changed(); }} t={t} variant="list" />
      <PosColsPicker cols={cols} onChange={c => { setCols(c); writePosCols(store, c); changed(); }} t={t} />
    </Card>
  </>);
};

export const GestionSettings: React.FC = () => {
  const { lang } = useApp();
  const l = lang === 'en' ? 'en' : 'fr';
  const t = (fr: string, en: string) => (l === 'en' ? en : fr);
  const user = db.getCurrentUser();
  const pages = settingPagesFor(user);
  const [sel, setSel] = useState<SettingPage>(readSettingPage);
  const cur: SettingPage = pages.includes(sel) ? sel : pages[0];
  const pick = (p: SettingPage) => { setSel(p); writeSettingPage(p); };
  const logout = () => askConfirm({
    title: t('Se déconnecter ?', 'Log out?'), message: t('Vous devrez vous reconnecter avec votre pseudo et votre mot de passe.', 'You will need to sign in again.'),
    confirmLabel: t('Se déconnecter', 'Log out'), onConfirm: () => { setGestionOn(false); db.logout(); },
  });
  const body: Record<SettingPage, React.ReactNode> = {
    affichage: <Display t={t} />,
    conditions: <div data-gestion-conditions><PosSettingsSection /></div>,
    compte: (<>
      <Card title={t('Compte', 'Account')}>
        <p className="text-sm text-slate-300">{user?.name || '—'} · {user?.role === 'admin' ? t('Responsable', 'Manager') : t('Chef d\'équipe (gestionnaire de Caisse)', 'Team lead (register manager)')}</p>
        <button type="button" data-gestion-back-site onClick={() => setGestionOn(false)} className="w-full min-h-[52px] px-4 rounded-xl border border-slate-600 text-sm font-semibold flex items-center gap-2"><ArrowLeft className="w-5 h-5" aria-hidden="true" />{t('Retour au site', 'Back to the site')}</button>
        <button type="button" data-gestion-logout onClick={logout} className="w-full min-h-[52px] px-4 rounded-xl border border-red-500/60 text-red-300 text-sm font-semibold flex items-center gap-2"><LogOut className="w-5 h-5" aria-hidden="true" />{t('Se déconnecter', 'Log out')}</button>
      </Card>
    </>),
    aide: (<Card title={t('Aide', 'Help')}>
      <p className="text-sm text-slate-300">{t('Caisse : vendre et encaisser. Ventes : retours, annulations, clôture. Produits : stock, mouvements, stockages, demandes des vendeurs. Graphiques : ventes, bénéfice, pertes, stock. Réglages : affichage, conditions, compte.', 'Register: sell and take payment. Sales: returns, cancellations, closing. Products: stock, movements, storages, seller requests. Charts: sales, profit, losses, stock. Settings: display, rules, account.')}</p>
      <p className="text-sm text-slate-300">{t('Cette appli est séparée du site : « Retour au site » (Compte) ramène à l\'équipe, la finance, les clients…', 'This app is separate from the site: “Back to the site” (Account) goes to team, finance, clients…')}</p>
    </Card>),
  };
  return (
    <div className="max-w-4xl mx-auto px-2 sm:px-3 py-3 md:flex md:gap-4" data-gestion-settings>
      <div role="tablist" aria-label={t('Rubriques des réglages', 'Settings sections')} data-gestion-settings-menu className="flex md:flex-col gap-2 overflow-x-auto md:overflow-visible md:w-56 shrink-0 pb-2 md:pb-0">
        {pages.map(p => (
          <button key={p} type="button" role="tab" aria-selected={cur === p} data-gestion-sub={p} onClick={() => pick(p)}
            style={cur === p ? { background: '#0369a1', borderColor: '#0369a1', color: '#ffffff' } : { background: '#1e293b', borderColor: '#475569', color: '#e2e8f0' }}
            className="shrink-0 min-h-[48px] px-4 rounded-xl border text-sm font-semibold text-left">{LABEL[p][l === 'en' ? 1 : 0]}</button>
        ))}
      </div>
      <div className="flex-1 min-w-0 space-y-3" role="tabpanel" data-gestion-settings-page={cur}>{body[cur]}</div>
    </div>
  );
};
