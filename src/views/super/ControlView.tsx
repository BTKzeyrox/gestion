// Page « Contrôle » du Maître de contrôle (compte unique, rôle `superadmin`). Plein écran, séparée de la Caisse : aucune vente, aucun stock, aucune donnée de la Caisse.
// Quatre onglets : Comptes (identifiant, mot de passe provisoire, bloquer), Sauvegardes, Bugs & activité, Santé. Tout passe par les routes « super-* » du serveur (refusées à tout autre compte).
// Utilisé par : Root.tsx (rôle superadmin). Contrôlé par : npm run check:super.
import React, { useCallback, useEffect, useState } from 'react';
import { db } from '../../db/store';
import { showToast } from '../../components/ToastHost';
import { askConfirm } from '../../components/ConfirmModal';
import { ToastHost } from '../../components/ToastHost';
import { ConfirmHost } from '../../components/ConfirmModal';
import { hideSplash } from '../../utils/splash';
import { ROLE_NAMES, isRole } from '../../utils/roles';

type Tab = 'accounts' | 'access' | 'backups' | 'bugs' | 'health';
type Acc = { id: string; name: string; username: string; role: string; status: 'active' | 'blocked'; entry_only: boolean };

const card = 'rounded-xl border border-slate-500/30 p-3';
const btn = 'min-h-[40px] px-3 rounded-lg text-sm font-semibold border border-slate-500/40';
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const roleName = (r: string) => (isRole(r) ? ROLE_NAMES[r][0] : r);

const Accounts: React.FC = () => {
  const [rows, setRows] = useState<Acc[] | null>(null);
  const [temp, setTemp] = useState<{ name: string; pw: string } | null>(null);
  const [edit, setEdit] = useState<{ id: string; v: string } | null>(null);
  const load = useCallback(async () => { const r = await db.api('super-accounts'); if (r.ok) setRows(r.data.rows || []); else showToast(r.data?.error || 'Erreur.', 'error'); }, []);
  useEffect(() => { void load(); }, [load]);
  const save = async (id: string, body: Record<string, unknown>) => { const r = await db.api('super-account-save', { method: 'POST', body: JSON.stringify({ id, ...body }) }); if (r.ok) { showToast('Fait.', 'success'); setEdit(null); void load(); } else showToast(r.data?.error || 'Erreur.', 'error'); };
  const resetPw = (a: Acc) => askConfirm({ title: `Mot de passe provisoire pour ${a.name || a.username} ?`, message: 'L\'ancien mot de passe ne marchera plus. Le nouveau s\'affiche une seule fois.', confirmLabel: 'Créer', danger: true, onConfirm: async () => { const r = await db.api('super-password', { method: 'POST', body: JSON.stringify({ id: a.id }) }); if (r.ok) setTemp({ name: a.name || a.username, pw: String(r.data.password) }); else showToast(r.data?.error || 'Erreur.', 'error'); } });
  if (!rows) return <p className="text-sm opacity-70">Chargement…</p>;
  return (
    <div className="space-y-2" data-super-accounts>
      {temp && (
        <div className={`${card} border-amber-500/60`} data-super-temp>
          <p className="text-sm font-semibold">Mot de passe provisoire de {temp.name}</p>
          <p className="text-2xl font-mono tracking-wider my-2 select-all" data-super-temp-pw>{temp.pw}</p>
          <p className="text-xs opacity-80">Note-le maintenant : il ne sera plus montré. La personne doit le changer à sa première connexion.</p>
          <button className={`${btn} mt-2`} onClick={() => setTemp(null)}>J'ai noté</button>
        </div>
      )}
      {rows.map(a => (
        <div key={a.id} className={card} data-super-account={a.id}>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0"><p className="font-semibold truncate">{a.name || '—'}</p><p className="text-xs opacity-70 truncate">{roleName(a.role)} · {a.entry_only ? 'sans connexion' : a.username}</p></div>
            {a.status === 'blocked' && <span className="text-xs font-bold text-red-500">BLOQUÉ</span>}
          </div>
          {edit?.id === a.id ? (
            <div className="flex gap-2 mt-2">
              <input className="flex-1 min-h-[40px] px-2 rounded-lg border border-slate-500/40 bg-transparent" value={edit.v} onChange={e => setEdit({ id: a.id, v: e.target.value })} autoCapitalize="none" autoCorrect="off" data-super-rename />
              <button className={btn} onClick={() => void save(a.id, { username: edit.v })}>Enregistrer</button>
              <button className={btn} onClick={() => setEdit(null)}>Annuler</button>
            </div>
          ) : !a.entry_only && (
            <div className="flex flex-wrap gap-2 mt-2">
              <button className={btn} onClick={() => setEdit({ id: a.id, v: a.username })}>Changer l'identifiant</button>
              <button className={btn} onClick={() => resetPw(a)} data-super-pw>Mot de passe provisoire</button>
              <button className={btn} onClick={() => void save(a.id, { status: a.status === 'blocked' ? 'active' : 'blocked' })}>{a.status === 'blocked' ? 'Débloquer' : 'Bloquer'}</button>
            </div>
          )}
        </div>
      ))}
      {rows.length === 0 && <p className="text-sm opacity-70">Aucun compte.</p>}
    </div>
  );
};

const Access: React.FC = () => {
  const [a, setA] = useState<{ site: boolean; gestion: boolean; seller: boolean } | null>(null);
  useEffect(() => { void db.api('super-access').then(r => { if (r.ok) setA(r.data.access); }); }, []);
  const set = async (k: 'site' | 'gestion' | 'seller', v: boolean) => {
    const r = await db.api('super-access-save', { method: 'POST', body: JSON.stringify({ [k]: v }) });
    if (r.ok) { setA(r.data.access); showToast(v ? 'Page ouverte.' : 'Page fermée.', 'success'); } else showToast(r.data?.error || 'Erreur.', 'error');
  };
  if (!a) return <p className="text-sm opacity-70">Chargement…</p>;
  const rows: ['site' | 'gestion' | 'seller', string, string][] = [['gestion', 'Caisse', 'Gestionnaire de caisse et responsable'], ['site', 'Site', 'Opérateurs, comptables, chefs d\'équipe'], ['seller', 'Page vendeur', 'Les vendeurs']];
  return (
    <div className="space-y-2" data-super-access>
      <p className="text-xs opacity-70">Une page fermée affiche « Page fermée par le contrôle ». Toi, tu entres toujours partout.</p>
      {rows.map(([k, l, d]) => (
        <div key={k} className={`${card} flex items-center justify-between gap-2`}>
          <div><p className="font-semibold">{l}</p><p className="text-xs opacity-70">{d}</p></div>
          <button className={`${btn} ${a[k] ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-red-700 text-white border-red-700'}`} data-super-access-toggle={k} onClick={() => void set(k, !a[k])}>{a[k] ? 'Ouverte' : 'Fermée'}</button>
        </div>
      ))}
    </div>
  );
};

const Backups: React.FC = () => {
  const [rows, setRows] = useState<{ id: number; taken_at: string; tables: number; bytes: number }[] | null>(null);
  const load = useCallback(async () => { const r = await db.api('super-backups'); if (r.ok) setRows(r.data.rows || []); }, []);
  useEffect(() => { void load(); }, [load]);
  const take = async () => { const r = await db.api('super-backup-now', { method: 'POST', body: '{}' }); if (r.ok) { showToast('Sauvegarde faite.', 'success'); void load(); } else showToast(r.data?.error || 'Erreur.', 'error'); };
  const get = async (id: number) => {
    const r = await db.api(`super-backup-get?id=${id}`);
    if (!r.ok) { showToast(r.data?.error || 'Erreur.', 'error'); return; }
    const url = URL.createObjectURL(new Blob([JSON.stringify(r.data.backup)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `sauvegarde-${id}.json`; a.click(); URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-2" data-super-backups>
      <button className={`${btn} w-full`} onClick={() => void take()} data-super-backup-now>Faire une sauvegarde maintenant</button>
      {(rows || []).map(b => (
        <div key={b.id} className={`${card} flex items-center justify-between gap-2`}>
          <div><p className="font-semibold">{when(b.taken_at)}</p><p className="text-xs opacity-70">{b.tables} tables · {Math.round(b.bytes / 1024)} Ko</p></div>
          <button className={btn} onClick={() => void get(b.id)}>Télécharger</button>
        </div>
      ))}
      {rows && rows.length === 0 && <p className="text-sm opacity-70">Aucune sauvegarde.</p>}
      <p className="text-xs opacity-70">Pour remettre une sauvegarde dans la Caisse, le responsable utilise « Restaurer » dans ses réglages avec le fichier téléchargé ici.</p>
    </div>
  );
};

const Bugs: React.FC = () => {
  const [errs, setErrs] = useState<any[] | null>(null);
  const [log, setLog] = useState<any[] | null>(null);
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([db.api('super-errors?status=open'), db.api('super-audit?limit=100')]);
    setErrs(a.ok ? a.data.rows || [] : []); setLog(b.ok ? b.data.rows || [] : []);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const close = async (id: string) => { await db.api('super-error-update', { method: 'POST', body: JSON.stringify({ id, status: 'resolved' }) }); void load(); };
  return (
    <div className="space-y-3" data-super-bugs>
      <h3 className="font-bold">Bugs ouverts</h3>
      {(errs || []).map(e => (
        <div key={e.id} className={card}>
          <p className="text-sm font-semibold break-words">{String(e.message || '').slice(0, 200)}</p>
          <p className="text-xs opacity-70">Dernière fois : {when(e.last_seen)}</p>
          <button className={`${btn} mt-2`} onClick={() => void close(e.id)}>Marquer réglé</button>
        </div>
      ))}
      {errs && errs.length === 0 && <p className="text-sm opacity-70">Aucun bug ouvert.</p>}
      <h3 className="font-bold pt-2">Activité récente</h3>
      {(log || []).map((l, i) => (
        <div key={l.id || i} className="text-sm border-b border-slate-500/20 pb-1">
          <span className="opacity-70">{when(l.at)}</span> · <b>{l.by_name || '—'}</b> · {l.action}{l.target_label ? ` · ${l.target_label}` : ''}{l.detail ? ` — ${l.detail}` : ''}
        </div>
      ))}
      {log && log.length === 0 && <p className="text-sm opacity-70">Rien pour l'instant.</p>}
    </div>
  );
};

const Health: React.FC = () => {
  const [h, setH] = useState<any>(null);
  useEffect(() => { void db.api('super-health').then(r => setH(r.ok ? r.data : { error: r.data?.error || 'Serveur injoignable.' })); }, []);
  if (!h) return <p className="text-sm opacity-70">Chargement…</p>;
  if (h.error) return <p className="text-sm text-red-500">{h.error}</p>;
  const item = (l: string, v: React.ReactNode) => <div className={`${card} flex justify-between`}><span>{l}</span><b>{v}</b></div>;
  return (
    <div className="space-y-2" data-super-health>
      {item('Serveur', 'Répond ✓')}
      {item('Comptes', h.users)}{item('Produits', h.products)}{item('Mouvements de stock', h.moves)}
      {item('Bugs ouverts', h.errors_open)}{item('Dernière sauvegarde', when(h.last_backup))}{item('Dernière activité du stock', when(h.last_activity))}
    </div>
  );
};

const MustChange: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [cur, setCur] = useState(''); const [pw, setPw] = useState('');
  const go = async () => {
    if (pw.length < 8) { showToast('8 caractères minimum.', 'error'); return; }
    const r = await db.api('set-password', { method: 'POST', body: JSON.stringify({ password: pw, currentPassword: cur }) });
    if (r.ok) { showToast('Mot de passe changé.', 'success'); void db.pull(true); onDone(); } else showToast(r.data?.error || 'Erreur.', 'error');
  };
  const inp = 'w-full min-h-[44px] px-3 rounded-lg border border-slate-500/40 bg-transparent';
  return (
    <div className={`${card} space-y-2 border-amber-500/60`} data-super-must-change>
      <p className="font-semibold">Choisis ton mot de passe</p>
      <p className="text-xs opacity-80">Le mot de passe provisoire doit être remplacé avant de continuer.</p>
      <input className={inp} type="password" placeholder="Mot de passe provisoire" value={cur} onChange={e => setCur(e.target.value)} autoComplete="current-password" />
      <input className={inp} type="password" placeholder="Nouveau mot de passe (8 signes min.)" value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" />
      <button className={`${btn} w-full`} onClick={() => void go()}>Enregistrer</button>
    </div>
  );
};

export const ControlView: React.FC = () => {
  const [tab, setTab] = useState<Tab>('accounts');
  const [must, setMust] = useState<boolean>(() => !!(db.getCurrentUser() as any)?.must_change);
  useEffect(() => { hideSplash(); }, []);
  const tabs: [Tab, string][] = [['accounts', 'Comptes'], ['access', 'Accès'], ['backups', 'Sauvegardes'], ['bugs', 'Bugs & activité'], ['health', 'Santé']];
  return (
    <div data-super-app className="df-bg-app min-h-screen font-sans">
      <main className="w-full max-w-2xl mx-auto px-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-[calc(env(safe-area-inset-bottom)+1rem)] space-y-3">
        <header className="flex items-center justify-between">
          <h1 className="text-lg font-extrabold">Contrôle</h1>
          <button className={btn} onClick={() => db.logout()} data-super-logout>Déconnexion</button>
        </header>
        {must ? <MustChange onDone={() => setMust(false)} /> : (
          <>
            <nav className="flex gap-1 overflow-x-auto" role="tablist">
              {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} data-super-tab={k} onClick={() => setTab(k)} className={`${btn} whitespace-nowrap ${tab === k ? 'bg-emerald-600 text-white border-emerald-600' : ''}`}>{l}</button>)}
            </nav>
            {tab === 'accounts' && <Accounts />}{tab === 'access' && <Access />}{tab === 'backups' && <Backups />}{tab === 'bugs' && <Bugs />}{tab === 'health' && <Health />}
          </>
        )}
      </main>
      <ConfirmHost /><ToastHost />
    </div>
  );
};
