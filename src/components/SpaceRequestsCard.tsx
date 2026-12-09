// Demandes de changement de stockage des vendeurs, à accepter ou refuser par le responsable : un bouton fermé (avec le nombre), qui s'ouvre sur une liste avec recherche et filtre par stockage.
// Utilisé par : views/admin/AdminDashboard.tsx (Validations) et views/admin/EmployeesManagement.tsx (haut de la page Équipe). Ne s'affiche pas s'il n'y a aucune demande.
// Pour modifier : la décision passe par db.posSpaceDecision (serveur : route pos-space-decision) ; le vendeur ne change JAMAIS de stockage sans cette décision.
import React, { useEffect, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import { db } from '../db/store';
import { fb } from '../utils/actionFeedback';
import type { User } from '../types';

/** « il y a 5 min », « il y a 2 h », « il y a 3 j » (vide si la date est illisible). */
export const agoText = (iso: string | undefined, now = Date.now()): string => {
  const ms = now - Date.parse(iso || '');
  if (!Number.isFinite(ms) || ms < 0) return '';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `il y a ${h} h` : `il y a ${Math.floor(h / 24)} j`;
};

export const SpaceRequestsCard: React.FC = () => {
  const [users, setUsers] = useState<User[]>(db.getUsers());
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [dest, setDest] = useState('all');
  const [busy, setBusy] = useState(false);
  useEffect(() => db.subscribe(() => setUsers(db.getUsers())), []);
  const list = users.filter(u => u.space_request);
  if (list.length === 0 && !msg) return null;
  const spaces = db.getStockSpaces();
  const nameOf = (id?: string) => spaces.find(s => s.id === id)?.name || (id ? id : '—');
  const dests = [...new Set(list.map(u => u.space_request!.to))];
  const shown = list.filter(u => (dest === 'all' || u.space_request!.to === dest) && (q.trim() === '' || u.name.toLowerCase().includes(q.trim().toLowerCase())));
  const decide = async (u: User, accept: boolean): Promise<boolean> => {
    const to = u.space_request?.to;
    const r = await db.posSpaceDecision(u.id, accept);
    setMsg(r.success ? (accept ? `${u.name} vend maintenant sur « ${nameOf(to)} ».` : `Demande de ${u.name} refusée.`) : (r.error || 'Action impossible.'));
    return !!r.success;
  };
  const acceptAll = async () => {
    setBusy(true); setMsg('');
    let n = 0;
    for (const u of shown) { if (await decide(u, true)) n++; else break; } // on s'arrête à la première erreur
    if (n > 0) setMsg(`${n} demande${n > 1 ? 's' : ''} acceptée${n > 1 ? 's' : ''}.`);
    setBusy(false);
  };
  return (
    <div data-space-requests className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2 space-y-2">
      {list.length > 0 && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)} data-space-toggle
          className="w-full min-h-[48px] px-3 rounded-lg flex items-center gap-2 text-left text-sm font-semibold text-amber-200">
          <span className="min-w-[1.75rem] h-7 px-2 rounded-full bg-amber-500 text-black text-sm font-extrabold flex items-center justify-center" data-space-count>{list.length}</span>
          <span className="flex-1">Demandes de changement de stockage</span>
          {open ? <ChevronUp className="w-5 h-5" aria-hidden="true" /> : <ChevronDown className="w-5 h-5" aria-hidden="true" />}
        </button>
      )}
      {open && list.length > 0 && (
        <div className="space-y-2 px-1 pb-1" data-space-list>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Chercher un vendeur" aria-label="Chercher un vendeur" data-space-search
            className="w-full min-h-[44px] rounded-lg bg-white/5 border border-slate-600 px-3 text-sm text-white" />
          {dests.length > 1 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrer par stockage demandé">
              {['all', ...dests].map(d => (
                <button key={d} type="button" aria-pressed={dest === d} onClick={() => setDest(d)} data-space-filter={d}
                  className={`min-h-[40px] px-3 rounded-full border text-xs font-semibold ${dest === d ? 'bg-amber-500 border-amber-400 text-black' : 'border-slate-600 text-slate-200'}`}>{d === 'all' ? `Tous (${list.length})` : nameOf(d)}</button>
              ))}
            </div>
          )}
          {shown.length === 0 && <p className="text-xs text-slate-300">Aucune demande ne correspond.</p>}
          {shown.map(u => (
            <div key={u.id} className="rounded-lg border border-slate-700 bg-slate-900/40 p-2 flex flex-wrap items-center gap-2" data-space-request>
              <div className="flex-1 min-w-[12rem]">
                <div className="text-sm font-bold text-white">{u.name}</div>
                <div className="text-sm text-slate-200 flex items-center gap-1.5 flex-wrap">{nameOf(u.sell_space || 'main')} <ArrowRight className="w-4 h-4 text-amber-300" aria-hidden="true" /> <strong className="text-amber-200">{nameOf(u.space_request?.to)}</strong></div>
                {agoText(u.space_request?.at) && <div className="text-[11px] text-slate-400">{agoText(u.space_request?.at)}</div>}
              </div>
              <button type="button" disabled={busy} onClick={fb('save', () => decide(u, true))} className="min-h-[44px] px-4 rounded-lg bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50" data-space-accept>Accepter</button>
              <button type="button" disabled={busy} onClick={fb('refuse', () => decide(u, false))} className="min-h-[44px] px-4 rounded-lg border border-slate-600 text-slate-200 text-sm font-semibold disabled:opacity-50" data-space-refuse>Refuser</button>
            </div>
          ))}
          {shown.length > 1 && <button type="button" disabled={busy} onClick={fb('save', acceptAll)} data-space-accept-all className="w-full min-h-[44px] rounded-lg bg-emerald-700 text-white text-sm font-bold disabled:opacity-50">Tout accepter ({shown.length})</button>}
        </div>
      )}
      {msg && <p className="text-xs text-amber-100 px-2" role="status">{msg}</p>}
    </div>
  );
};
