// Page Stockage (admin) : produits ajoutés par un vendeur depuis la Caisse, pour les vérifier après coup. Bouton fermé avec recherche et filtre par vendeur.
// Utilisé par : views/admin/StoragePage.tsx. Un produit ajouté par un vendeur est déjà en vente tout de suite (décision de BTK : « A ») ; ici on le contrôle et on le corrige dans l'onglet Produits.
// Pour modifier : la liste vient des produits dont created_by est un compte qui n'est pas admin ; la quantité vient des mouvements de stock.
import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { db } from '../db/store';
import { stockRows } from '../utils/stock';
import { formatCurrencyAr } from '../utils/formatUtils';
import { agoText } from './SpaceRequestsCard';

const SHOWN = 40; // les plus récents seulement

export const SellerAddedProducts: React.FC = () => {
  const [, force] = useState(0);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [who, setWho] = useState('all');
  useEffect(() => db.subscribe(() => force(n => n + 1)), []);
  const users = db.getUsers();
  const isSeller = (id?: string) => { const u = users.find(x => x.id === id); return !!u && u.role !== 'admin'; };
  const products = db.getProducts().filter(p => isSeller(p.created_by)).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  if (products.length === 0) return null;
  const spaces = db.getStockSpaces();
  const qty = new Map(stockRows(db.getProducts(), db.getStockMoves()).map(r => [r.product.id, r.qty]));
  const sellers = [...new Set(products.map(p => p.created_by as string))];
  const nameOf = (id?: string) => users.find(u => u.id === id)?.name || '—';
  const list = products.filter(p => (who === 'all' || p.created_by === who) && (q.trim() === '' || p.name.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <div data-seller-added className="rounded-xl border border-sky-500/40 bg-sky-500/10 p-2 space-y-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)} data-seller-added-toggle className="w-full min-h-[48px] px-3 rounded-lg flex items-center gap-2 text-left text-sm font-semibold text-sky-200">
        <span className="min-w-[1.75rem] h-7 px-2 rounded-full bg-sky-500 text-black text-sm font-extrabold flex items-center justify-center">{products.length}</span>
        <span className="flex-1">Produits ajoutés par un vendeur</span>
        {open ? <ChevronUp className="w-5 h-5" aria-hidden="true" /> : <ChevronDown className="w-5 h-5" aria-hidden="true" />}
      </button>
      {open && (
        <div className="space-y-2 px-1 pb-1" data-seller-added-list>
          <p className="text-[11px] text-slate-300">Ils sont déjà en vente. Pour corriger un nom, un prix ou une photo, ouvre l'onglet Produits.</p>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Chercher un produit" aria-label="Chercher un produit" data-seller-added-search className="w-full min-h-[44px] rounded-lg bg-white/5 border border-slate-600 px-3 text-sm text-white" />
          {sellers.length > 1 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrer par vendeur">
              {['all', ...sellers].map(s => (
                <button key={s} type="button" aria-pressed={who === s} onClick={() => setWho(s)} data-seller-added-filter={s} className={`min-h-[40px] px-3 rounded-full border text-xs font-semibold ${who === s ? 'bg-sky-500 border-sky-400 text-black' : 'border-slate-600 text-slate-200'}`}>{s === 'all' ? `Tous (${products.length})` : nameOf(s)}</button>
              ))}
            </div>
          )}
          {list.length === 0 && <p className="text-xs text-slate-300">Aucun produit ne correspond.</p>}
          {list.slice(0, SHOWN).map(p => (
            <div key={p.id} data-seller-added-row className="rounded-lg border border-slate-700 bg-slate-900/40 p-2 flex items-center gap-2">
              {p.photo_url ? <img src={p.photo_url} alt="" className="w-12 h-12 rounded-lg object-cover shrink-0" loading="lazy" /> : <div className="w-12 h-12 rounded-lg bg-slate-800 shrink-0" aria-hidden="true" />}
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-white truncate">{p.name}</div>
                <div className="text-xs text-slate-300">{formatCurrencyAr(p.sell_price_ar)} · {qty.get(p.id) ?? 0} en stock{spaces.length > 1 ? ` · ${spaces.find(s => s.id === (p.storage_id || spaces[0]?.id))?.name || ''}` : ''}</div>
                <div className="text-[11px] text-slate-400">Ajouté par {nameOf(p.created_by)}{agoText(p.created_at) ? ` · ${agoText(p.created_at)}` : ''}</div>
              </div>
            </div>
          ))}
          {list.length > SHOWN && <p className="text-[11px] text-slate-400">Les {SHOWN} plus récents sur {list.length}.</p>}
        </div>
      )}
    </div>
  );
};
