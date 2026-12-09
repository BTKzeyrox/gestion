// Réglages (admin) : carte « Changer de compte » : un clic sur un compte (vendeur, opérateur, chef d'équipe, comptable) = on y est, sans se déconnecter ni mot de passe ; « Revenir à mon compte admin » ramène.
// Utilisé par : views/admin/SettingsView.tsx (onglet Général, pas dans « réglages de l'appareil »). Règles : utils/switchAccount.ts ; serveur : route `switch-account` (admin seulement, journal d'audit). Contrôlé par : npm run check:switch-account.
import React, { useEffect, useMemo, useState } from 'react';
import { UserCog } from 'lucide-react';
import { db } from '../db/store';
import { useApp } from '../context/AppContext';
import { switchableUsers, switchErrorText } from '../utils/switchAccount';
import { askConfirm } from './ConfirmModal';

const roleName = (r: string, en: boolean): string => ({ seller: en ? 'Seller' : 'Vendeur', employee: en ? 'Operator' : 'Opérateur', team_lead: en ? 'Team lead' : "Chef d'équipe", accountant: en ? 'Accountant' : 'Comptable' } as Record<string, string>)[r] || r;

export const SwitchAccountCard: React.FC = () => {
  const { lang } = useApp();
  const en = lang === 'en';
  const t = (fr: string, e: string) => (en ? e : fr);
  const [, force] = useState(0);
  useEffect(() => db.subscribe(() => force(n => n + 1)), []);
  const me = db.getCurrentUser();
  const [q, setQ] = useState('');
  const [busyId, setBusyId] = useState('');
  const [err, setErr] = useState('');
  const all = switchableUsers(db.getUsers(), me);
  const list = useMemo(() => { const k = q.trim().toLowerCase(); return k ? all.filter(u => `${u.name} ${u.username}`.toLowerCase().includes(k)) : all; }, [all, q]);
  if (!me || me.role !== 'admin' || db.getActing()) return null;
  const go = (id: string, name: string) => askConfirm({
    title: t(`Passer sur le compte de ${name} ?`, `Switch to ${name}'s account?`),
    message: t('Vous agirez vraiment au nom de ce compte (une vente faite ici est enregistrée à son nom). Le passage est écrit dans le journal d\'audit. Vous reviendrez à votre compte admin d\'un clic.', 'You will really act as this account (a sale made here is recorded under its name). The switch is written in the audit log. You can go back to your admin account in one click.'),
    confirmLabel: t('Passer sur ce compte', 'Switch'),
    onConfirm: () => { setErr(''); setBusyId(id); void db.switchAccount(id).then(r => { if (!r.ok) setErr(r.code === 'storage' ? t('L\'appareil ne peut pas garder votre retour : le passage est annulé.', 'The device cannot keep your way back: the switch is cancelled.') : switchErrorText(r.code, r.status, r.error, t)); }).finally(() => setBusyId('')); },
  });
  return (
    <section data-switch-account className="bg-[#0f1722] border border-slate-700 p-4 space-y-3 rounded-2xl">
      <h3 className="text-white font-bold flex items-center gap-2"><UserCog className="w-5 h-5 text-amber-400" aria-hidden="true" />{t('Changer de compte', 'Switch account')}</h3>
      <p className="text-xs text-slate-400">{t('Un clic et vous êtes sur ce compte, sans vous déconnecter ni mot de passe. Un bouton « Revenir à mon compte admin » reste visible. Le passage se ferme tout seul après 12 h.', 'One click and you are on that account, with no logout or password. A "Back to my admin account" button stays visible. The switch closes by itself after 12 h.')}</p>
      {all.length > 8 && <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('Chercher un compte…', 'Search an account…')} aria-label={t('Chercher un compte', 'Search an account')} className="w-full min-h-[44px] bg-[#141e2a] border border-slate-600 rounded-lg px-3 text-white text-sm focus:border-emerald-500 focus:outline-none" />}
      {err && <p role="alert" className="text-sm text-red-300" data-switch-error>{err}</p>}
      {all.length === 0 && <p className="text-sm text-slate-400">{t('Aucun compte disponible (les autres administrateurs, les comptes bloqués et ceux suivis par saisie sont exclus).', 'No account available (other administrators, blocked accounts and entry-tracked accounts are excluded).')}</p>}
      <ul className="space-y-2">
        {list.map(u => (
          <li key={u.id} className="flex items-center gap-2 bg-[#141e2a] border border-slate-700 rounded-xl px-3 py-2" data-switch-user={u.id}>
            <div className="flex-1 min-w-0"><div className="text-sm text-white font-semibold truncate">{u.name || u.username}</div><div className="text-xs text-slate-400">{roleName(u.role, en)} · @{u.username}</div></div>
            <button type="button" disabled={!!busyId} onClick={() => go(u.id, u.name || u.username)} className="shrink-0 min-h-[44px] px-3 rounded-lg border border-amber-500 text-amber-100 text-sm font-bold disabled:opacity-50">{busyId === u.id ? t('Passage…', 'Switching…') : t('Passer sur ce compte', 'Switch')}</button>
          </li>
        ))}
      </ul>
    </section>
  );
};
