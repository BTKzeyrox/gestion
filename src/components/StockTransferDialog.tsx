// Fenêtre « Transférer » : on choisit DE quel stockage, VERS lequel, puis la quantité de chaque produit (ou « Tout »). Un seul bouton fait tout (voir db.transferStock).
// Utilisé par : views/admin/StockTab.tsx (bouton « Transférer » du Stockage et bouton de chaque produit). Même placement que la fiche produit : en haut, au-dessus du clavier, boutons fixes.
import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ArrowRight } from 'lucide-react';
import { db } from '../db/store';
import { productStorage, quantities } from '../utils/stock';
import { useVisualViewportBox } from '../utils/useVisualViewport';
import { useZoneGrid } from '../utils/useZoneGrid';
import { ZonePicker } from './ZonePicker';
import { sameNameKey } from '../utils/stockTransfer';
import { zonesInOrder } from '../utils/zonePlan';

const field = 'w-full min-h-[44px] rounded-lg border border-slate-700 bg-slate-900/60 px-3 text-sm text-white';
const num = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

export const StockTransferDialog: React.FC<{ t: (fr: string, en: string) => string; from: string; productId?: string; onClose: () => void }> = ({ t, from: from0, productId, onClose }) => {
  const spaces = db.getStockSpaces();
  const box = useVisualViewportBox();
  const [from, setFrom] = useState(from0);
  const [to, setTo] = useState(() => (spaces.find(s => s.id !== from0) || spaces[0]).id);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [zone, setZone] = useState('');
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const grid = useZoneGrid(to);
  const have = useMemo(() => quantities(db.getProducts(), db.getStockMoves()), [db.getProducts(), db.getStockMoves()]);
  const list = db.getProducts().filter(p => productStorage(p) === from && (have.get(p.id) || 0) > 0 && (!q.trim() || sameNameKey(p.name).includes(sameNameKey(q)))).sort((a, b) => (a.id === productId ? -1 : b.id === productId ? 1 : a.name.localeCompare(b.name)));
  const chosen = Object.entries(qty).map(([id, v]) => ({ product_id: id, qty: Number(String(v).replace(',', '.')) })).filter(x => Number.isFinite(x.qty) && x.qty > 0 && list.some(p => p.id === x.product_id));
  const destNames = new Set(db.getProducts().filter(p => productStorage(p) === to).map(p => sameNameKey(p.name)));
  const willCreate = chosen.filter(x => { const p = db.getProducts().find(y => y.id === x.product_id); return p && !destNames.has(sameNameKey(p.name)); }).length;
  const swap = () => { setFrom(to); setTo(from); setQty({}); setError(''); setDone(''); };
  const msg = (e?: string, name?: string): string => {
    const n = name ? ` (${name})` : '';
    if (e === 'stock') return t(`Pas assez de stock${n}.`, `Not enough stock${n}.`);
    if (e === 'qty') return t(`Quantité non valide${n} : une pièce entière ne se coupe pas.`, `Invalid quantity${n}.`);
    if (e === 'same') return t('Choisis deux stockages différents.', 'Pick two different storages.');
    if (e === 'admin') return t('Réservé au responsable et au Gestionnaire de Caisse.', 'Managers only.');
    return t(`Refusé${n}. Rien n'a été changé.`, `Refused${n}. Nothing was changed.`);
  };
  const go = () => {
    if (from === to) { setError(msg('same')); return; }
    if (chosen.length === 0) { setError(t('Tape une quantité pour au moins un produit.', 'Enter a quantity for at least one product.')); return; }
    const r = db.transferStock(chosen, to, willCreate > 0 && zone ? { zone_id: zone } : {});
    if (!r.success) { setError(msg(r.error, r.name)); return; }
    setError(''); setQty({});
    setDone(t(`${r.moved} produit(s) transféré(s)${r.created ? `, dont ${r.created} créé(s) dans ${spaces.find(s => s.id === to)?.name}` : ''}.`, `${r.moved} product(s) transferred.`));
  };
  const showZone = willCreate > 0 && zonesInOrder(grid).length > 1;
  return createPortal(
    <div className="fixed left-0 right-0 z-[100] box-border bg-black/60 flex items-start sm:items-center justify-center sm:p-4" style={{ top: box.top, height: box.height, paddingTop: 'env(safe-area-inset-top, 0px)' }} role="dialog" aria-modal="true" onClick={onClose} data-transfer-sheet>
      <div className="w-full sm:max-w-md max-h-full min-h-0 flex flex-col rounded-b-2xl sm:rounded-2xl bg-[#0f1722] border border-slate-700" onClick={e => e.stopPropagation()}>
        <div className="shrink-0 flex items-center justify-between px-4 pt-1">
          <h2 className="text-base font-bold text-white">{t('Transférer', 'Transfer')}</h2>
          <button type="button" onClick={onClose} aria-label={t('Fermer', 'Close')} className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-300"><X className="w-5 h-5" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2 space-y-3">
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
            <label className="block text-xs text-slate-400">{t('De', 'From')}<select value={from} onChange={e => { setFrom(e.target.value); setQty({}); setDone(''); }} className={`${field} mt-1`} data-transfer-from>{spaces.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <button type="button" onClick={swap} aria-label={t('Inverser', 'Swap')} className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-600 text-slate-200 flex items-center justify-center"><ArrowRight className="w-5 h-5" /></button>
            <label className="block text-xs text-slate-400">{t('Vers', 'To')}<select value={to} onChange={e => { setTo(e.target.value); setZone(''); setDone(''); }} className={`${field} mt-1`} data-transfer-to>{spaces.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          </div>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={t('Chercher un produit', 'Search a product')} aria-label={t('Chercher un produit', 'Search a product')} className={field} />
          {list.length === 0 ? <p className="text-sm text-slate-400 py-4 text-center">{t('Aucun produit en stock dans ce stockage.', 'No product in stock here.')}</p> : (
            <ul className="space-y-2" data-transfer-list>
              {list.map(p => { const h = have.get(p.id) || 0; return (
                <li key={p.id} className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900/40 p-2">
                  <div className="min-w-0 flex-1"><div className="text-sm text-white truncate">{p.name}</div><div className="text-[11px] text-slate-400">{t('En stock', 'In stock')} : {num(h)} {p.unit}</div></div>
                  <input inputMode="decimal" value={qty[p.id] ?? ''} onChange={e => { setQty({ ...qty, [p.id]: e.target.value.replace(/[^\d.,]/g, '') }); setDone(''); }} placeholder="0" aria-label={`${t('Quantité à transférer', 'Quantity to transfer')} : ${p.name}`} data-transfer-qty className="w-20 min-h-[44px] rounded-lg border border-slate-600 bg-slate-900/70 text-white text-center" />
                  <button type="button" onClick={() => { setQty({ ...qty, [p.id]: String(h).replace('.', ',') }); setDone(''); }} className="min-h-[44px] px-2 rounded-lg border border-slate-600 text-slate-200 text-xs">{t('Tout', 'All')}</button>
                </li>); })}
            </ul>
          )}
          {showZone && <ZonePicker grid={grid} value={zone} onChange={setZone} t={t} />}
          {willCreate > 0 && <p className="text-[11px] text-slate-400">{t(`${willCreate} produit(s) n'existent pas encore dans ${spaces.find(s => s.id === to)?.name} : ils y seront créés avec le même nom, les mêmes prix et la même photo.`, `${willCreate} product(s) will be created in the destination.`)}</p>}
          {error && <div role="alert" className="text-sm text-rose-300">{error}</div>}
          {done && <div role="status" className="text-sm text-emerald-300">{done}</div>}
        </div>
        <div className="shrink-0 border-t border-slate-700 bg-[#0f1722] rounded-b-2xl" style={{ padding: '8px 12px calc(8px + env(safe-area-inset-bottom, 0px))' }} data-pf-actions>
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button type="button" onClick={onClose} className="min-h-[44px] px-4 rounded-lg border border-slate-500 bg-slate-800 text-white text-sm font-semibold">{t('Fermer', 'Close')}</button>
            <button type="button" onClick={go} disabled={chosen.length === 0} data-transfer-go className="min-h-[44px] rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-sm font-semibold">{t('Transférer', 'Transfer')}{chosen.length ? ` (${chosen.length})` : ''}</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
