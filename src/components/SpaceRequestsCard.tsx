// Demandes de changement de stockage des vendeurs, à accepter ou refuser par le responsable. Ne s'affiche pas s'il n'y en a aucune.
// Utilisé par : views/admin/AdminDashboard.tsx (Validations) et views/admin/EmployeesManagement.tsx (haut de la page Équipe).
// Pour modifier : la décision passe par db.posSpaceDecision (serveur : route pos-space-decision) ; le vendeur ne change JAMAIS de stockage sans cette décision.
import React, { useEffect, useState } from 'react';
import { db } from '../db/store';
import { fb } from '../utils/actionFeedback';
import type { User } from '../types';

export const SpaceRequestsCard: React.FC = () => {
  const [users, setUsers] = useState<User[]>(db.getUsers());
  const [msg, setMsg] = useState('');
  useEffect(() => db.subscribe(() => setUsers(db.getUsers())), []);
  const list = users.filter(u => u.space_request);
  if (list.length === 0 && !msg) return null;
  const spaces = db.getStockSpaces();
  const nameOf = (id?: string) => spaces.find(s => s.id === id)?.name || (id ? id : '—');
  const decide = async (u: User, accept: boolean) => {
    setMsg('');
    const to = u.space_request?.to;
    const r = await db.posSpaceDecision(u.id, accept);
    setMsg(r.success ? (accept ? `${u.name} vend maintenant sur « ${nameOf(to)} ».` : `Demande de ${u.name} refusée.`) : (r.error || 'Action impossible.'));
  };
  return (
    <div data-space-requests className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
      <p className="text-sm font-semibold text-amber-200">Demandes de changement de stockage</p>
      {list.map(u => (
        <div key={u.id} className="flex flex-wrap items-center gap-2" data-space-request>
          <span className="text-sm text-slate-100 flex-1 min-w-[12rem]"><strong>{u.name}</strong> veut vendre sur « {nameOf(u.space_request?.to)} » (aujourd'hui : {nameOf(u.sell_space || 'main')}).</span>
          <button type="button" onClick={fb('save', () => decide(u, true))} className="min-h-[44px] px-4 rounded-lg bg-emerald-700 text-white text-sm font-semibold" data-space-accept>Accepter</button>
          <button type="button" onClick={fb('refuse', () => decide(u, false))} className="min-h-[44px] px-4 rounded-lg border border-slate-600 text-slate-200 text-sm font-semibold" data-space-refuse>Refuser</button>
        </div>
      ))}
      {msg && <p className="text-xs text-amber-100" role="status">{msg}</p>}
    </div>
  );
};
