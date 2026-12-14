// Caisse du vendeur : fenêtre « Retour » et « Échange » d'UNE vente. Le vendeur choisit les lignes à rendre, dit pourquoi, dit si le produit peut être remis en stock (produit abîmé = non),
// et pour un échange choisit le nouveau produit. L'écran dit tout de suite « Le client paie X » ou « À rendre au client Y ». Rien n'est écrit sur l'appareil : le serveur et la base décident (limites : réglage, sa vente, raison, plafond, durée).
// Le serveur garde le même identifiant si la demande est renvoyée après une coupure : une seule écriture. Sans réseau : on le dit, rien n'est envoyé.
// Le responsable la réutilise pour « Échanger » (components/pos/PosSales.tsx) avec `exec` + `local` : même écran, mais l'écriture se fait dans la copie locale (db.exchangeSale), sans plafond ni réseau.
// Utilisé par : views/PosSellerPage.tsx, components/pos/PosSales.tsx. Règles pures : utils/posSellerReturn.ts. Contrôlé par : npm run check:pos-seller. FR/EN avec t(fr, en).
import React, { useMemo, useRef, useState } from 'react';
import { Minus, Plus, Search, X } from 'lucide-react';
import { db } from '../../db/store';
import { SafeImage } from '../SafeImage';
import { allowsDecimal } from '../../utils/pos';
import { formatCurrencyAr } from '../../utils/formatUtils';
import { sellerErrorText, type SellerProduct, type SellerSale } from '../../utils/posSeller';
import { RETURN_REASONS, createOpIdKeeper, exchangeBalance, leftOf, reasonText, refundValue, returnableLines, type ReturnReasonId, type ReturnRule } from '../../utils/posSellerReturn';
import { MoneyInput } from '../MoneyInput';

type T = (fr: string, en: string) => string;
const num = (n: number): string => String(Math.round(n * 100) / 100).replace('.', ',');
const step = (unit: string): number => (allowsDecimal(unit) ? 0.5 : 1);
const round2 = (n: number): number => Math.round(n * 100) / 100;

export const PosSellerReturnSheet: React.FC<{ sale: SellerSale; mode: 'return' | 'exchange'; products: SellerProduct[]; rule: ReturnRule; onDone: (message: string) => void; onClose: () => void; t: T; local?: boolean; exec?: { ret: (picks: { product_id: string; qty: number }[], reason: string, restock: boolean) => Promise<{ ok: boolean; status: number; code?: string; amount?: number }>; exch: (picks: { product_id: string; qty: number }[], lines: { product_id: string; qty: number }[], paid: number, reason: string, restock: boolean) => Promise<{ ok: boolean; status: number; code?: string }> } }> = ({ sale, mode, products, rule, onDone, onClose, t, local, exec }) => {
  const lines = useMemo(() => returnableLines(sale), [sale]);
  const unitOf = (id: string): string => products.find(p => p.id === id)?.unit ?? 'unité';
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [reasonId, setReasonId] = useState<ReturnReasonId | ''>('');
  const [other, setOther] = useState('');
  const [restock, setRestock] = useState(true);
  const [query, setQuery] = useState('');
  const [fresh, setFresh] = useState<Record<string, number>>({}); // nouveaux produits (échange)
  const [paidText, setPaidText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const idKeeper = useRef(createOpIdKeeper()), saleKeeper = useRef(createOpIdKeeper());

  const pickList = Object.entries(picks).filter(([, q]) => q > 0).map(([product_id, qty]) => ({ product_id, qty }));
  const newList = Object.entries(fresh).filter(([, q]) => q > 0).map(([product_id, qty]) => ({ product_id, qty }));
  const refund = refundValue(sale, pickList);
  const newTotal = newList.reduce((s, l) => s + Math.round(l.qty * (products.find(p => p.id === l.product_id)?.sell_price_ar ?? 0)), 0);
  const bal = exchangeBalance(refund, newTotal);
  const paid = paidText.trim() === '' ? bal.pay : Math.round(Number(paidText.replace(/\s/g, '').replace(',', '.')));
  const paidOk = Number.isFinite(paid) && paid >= bal.pay;
  const reason = reasonText(reasonId, other);
  const over = refund > rule.max_ar;
  const online = local === true || typeof navigator === 'undefined' || navigator.onLine !== false; // le responsable écrit dans sa copie locale : pas besoin de réseau
  const exchange = mode === 'exchange';
  const ready = pickList.length > 0 && refund > 0 && reason.length >= 3 && !over && (!exchange || (newList.length > 0 && paidOk)) && online && !busy;

  const setPick = (id: string, q: number, max: number) => setPicks(p => ({ ...p, [id]: Math.max(0, Math.min(max, round2(q))) }));
  const setFreshQty = (id: string, q: number, max: number) => setFresh(p => ({ ...p, [id]: Math.max(0, Math.min(max, round2(q))) }));
  const chooseReason = (id: ReturnReasonId) => { setReasonId(id); setRestock(RETURN_REASONS.find(r => r.id === id)?.restock ?? true); };
  const found = useMemo(() => { const q = query.trim().toLowerCase(); return q ? products.filter(p => p.qty > 0 && p.name.toLowerCase().includes(q)).slice(0, 6) : []; }, [query, products]);

  const run = async () => {
    if (!ready) return;
    setBusy(true); setErr('');
    const sig = JSON.stringify([sale.id, mode, pickList, reason, restock, newList, paid]);
    const opId = idKeeper.current.idFor(sig), newId = saleKeeper.current.idFor(sig);
    let r: { ok: boolean; status: number; code?: string }, amount = refund;
    if (exchange) r = exec ? await exec.exch(pickList, newList, paid, reason, restock) : await db.posSellerExchange(opId, sale.id, pickList, newId, newList, paid, reason, restock);
    else { const x = exec ? await exec.ret(pickList, reason, restock) : await db.posSellerReturn(opId, sale.id, pickList, reason, restock); r = x; if (x.amount !== undefined) amount = x.amount; }
    setBusy(false);
    if (!r.ok) { setErr(sellerErrorText(r.code, r.status, [], t)); return; }
    idKeeper.current.clear(); saleKeeper.current.clear();
    onDone(exchange
      ? (bal.back > 0 ? t(`Échange enregistré · À rendre au client ${formatCurrencyAr(bal.back)}`, `Exchange saved · Give back ${formatCurrencyAr(bal.back)}`) : t(`Échange enregistré · Le client paie ${formatCurrencyAr(bal.pay)}`, `Exchange saved · Customer pays ${formatCurrencyAr(bal.pay)}`))
      : t(`Retour enregistré · À rendre au client ${formatCurrencyAr(amount)}`, `Return saved · Give back ${formatCurrencyAr(amount)}`));
  };

  const stepper = (value: number, st: number, max: number, set: (q: number) => void, label: string) => (
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => set(value - st)} disabled={value <= 0} aria-label={t(`Moins : ${label}`, `Less: ${label}`)} className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-600 text-white flex items-center justify-center disabled:opacity-40"><Minus className="w-4 h-4" /></button>
      <span className="min-w-[2.5rem] text-center text-base font-bold text-white">{num(value)}</span>
      <button type="button" onClick={() => set(value + st)} disabled={value >= max} aria-label={t(`Plus : ${label}`, `More: ${label}`)} className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-600 text-white flex items-center justify-center disabled:opacity-40"><Plus className="w-4 h-4" /></button>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[120] bg-black/70 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={exchange ? t('Échange', 'Exchange') : t('Retour', 'Return')} data-pos-return-sheet onClick={onClose}>
      <div className="w-full sm:max-w-xl max-h-[94dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-slate-700 bg-[#0b1220] p-4 text-slate-100 shadow-2xl space-y-3" onClick={e => e.stopPropagation()}>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1"><h2 className="text-lg font-bold">{exchange ? t('Échange', 'Exchange') : t('Retour', 'Return')} · {sale.no}</h2><p className="text-xs text-slate-400">{t('1. Ce que le client rend', '1. What the customer gives back')}</p></div>
          <button type="button" onClick={onClose} aria-label={t('Fermer', 'Close')} className="min-h-[44px] min-w-[44px] -mt-1 -mr-1 flex items-center justify-center text-slate-300"><X className="w-5 h-5" /></button>
        </div>

        <ul className="space-y-2" data-pos-return-lines>
          {lines.map(l => {
            const left = leftOf(l), st = Math.min(step(unitOf(l.product_id)), left);
            return (
              <li key={l.product_id} className="rounded-xl border border-slate-700 bg-slate-900/60 p-2 flex items-center gap-2">
                <div className="min-w-0 flex-1"><div className="text-sm font-semibold text-white truncate">{l.name}</div><div className="text-[11px] text-slate-400">{formatCurrencyAr(l.price)} · {t('reste à rendre', 'left to return')} {num(left)}</div></div>
                {stepper(picks[l.product_id] ?? 0, st, left, q => setPick(l.product_id, q, left), l.name)}
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={() => setPicks(Object.fromEntries(lines.map(l => [l.product_id, leftOf(l)])))} className="min-h-[44px] w-full rounded-lg border border-slate-600 text-slate-200 text-sm font-semibold" data-pos-return-all>{t('Tout rendre', 'Return everything')}</button>

        <div>
          <p className="text-xs text-slate-400 mb-1">{t('2. Pourquoi ?', '2. Why?')}</p>
          <div className="flex flex-wrap gap-2" data-pos-return-reasons>
            {RETURN_REASONS.map(r => <button key={r.id} type="button" aria-pressed={reasonId === r.id} onClick={() => chooseReason(r.id)} className={`min-h-[44px] px-3 rounded-lg border text-sm font-semibold ${reasonId === r.id ? 'bg-sky-700 border-sky-500 text-white' : 'bg-slate-900/60 border-slate-700 text-slate-300'}`}>{t(r.fr, r.en)}</button>)}
          </div>
          {reasonId === 'other' && <input value={other} onChange={e => setOther(e.target.value)} maxLength={120} placeholder={t('Écrivez la raison', 'Write the reason')} aria-label={t('Raison', 'Reason')} className="mt-2 w-full min-h-[44px] rounded-lg border border-slate-600 bg-slate-900 px-3 text-sm text-white" />}
        </div>

        <label className="flex items-center gap-3 min-h-[44px] rounded-lg border border-slate-700 bg-slate-900/60 px-3 text-sm">
          <input type="checkbox" checked={restock} onChange={e => setRestock(e.target.checked)} className="w-5 h-5" data-pos-return-restock />
          <span className="flex-1">{t('Remettre en stock', 'Put back in stock')}<span className="block text-[11px] text-slate-400">{restock ? t('Le produit est bon : le stock remonte.', 'The product is fine: stock goes up.') : t('Produit abîmé : le stock ne remonte pas, il compte comme perte.', 'Damaged: stock does not go up, it counts as a loss.')}</span></span>
        </label>

        {exchange && (
          <div className="space-y-2" data-pos-exchange-new>
            <p className="text-xs text-slate-400">{t('3. Le nouveau produit', '3. The new product')}</p>
            <div className="relative"><Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" /><input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Chercher un produit', 'Search a product')} aria-label={t('Chercher un produit', 'Search a product')} className="w-full min-h-[44px] rounded-lg border border-slate-600 bg-slate-900 pl-9 pr-3 text-sm text-white" /></div>
            {found.length > 0 && <ul className="space-y-1">{found.map(p => <li key={p.id}><button type="button" onClick={() => { setFreshQty(p.id, (fresh[p.id] ?? 0) + step(p.unit), p.qty); setQuery(''); }} className="w-full min-h-[44px] rounded-lg border border-slate-700 bg-slate-900/60 px-2 flex items-center gap-2 text-left">
              <span className="w-9 h-9 rounded-md overflow-hidden bg-slate-800 shrink-0 flex items-center justify-center">{p.photo_url ? <SafeImage src={p.photo_url} alt="" className="w-full h-full object-cover" loading="lazy" /> : null}</span>
              <span className="flex-1 min-w-0 truncate text-sm text-white">{p.name}</span><span className="text-xs text-slate-300">{formatCurrencyAr(p.sell_price_ar)}</span></button></li>)}</ul>}
            <ul className="space-y-2">{newList.map(l => { const p = products.find(x => x.id === l.product_id); if (!p) return null; return (
              <li key={l.product_id} className="rounded-xl border border-emerald-700/60 bg-emerald-950/30 p-2 flex items-center gap-2"><div className="min-w-0 flex-1"><div className="text-sm font-semibold text-white truncate">{p.name}</div><div className="text-[11px] text-slate-400">{formatCurrencyAr(p.sell_price_ar)} · {t('stock', 'stock')} {num(p.qty)}</div></div>{stepper(l.qty, step(p.unit), p.qty, q => setFreshQty(p.id, q, p.qty), p.name)}</li>); })}</ul>
          </div>
        )}

        <div className="rounded-xl border border-slate-700 bg-slate-900/70 p-3 space-y-1 text-sm" data-pos-return-summary>
          <div className="flex justify-between"><span className="text-slate-300">{t('Valeur rendue', 'Value returned')}</span><b>{formatCurrencyAr(refund)}</b></div>
          {exchange && <div className="flex justify-between"><span className="text-slate-300">{t('Nouveau produit', 'New product')}</span><b>{formatCurrencyAr(newTotal)}</b></div>}
          {exchange
            ? (bal.back > 0
              ? <div className="flex justify-between text-amber-300 text-base"><span>{t('À rendre au client', 'Give back to customer')}</span><b data-pos-return-result>{formatCurrencyAr(bal.back)}</b></div>
              : <div className="flex justify-between text-emerald-300 text-base"><span>{t('Le client paie', 'Customer pays')}</span><b data-pos-return-result>{formatCurrencyAr(bal.pay)}</b></div>)
            : <div className="flex justify-between text-amber-300 text-base"><span>{t('À rendre au client', 'Give back to customer')}</span><b data-pos-return-result>{formatCurrencyAr(refund)}</b></div>}
          {exchange && bal.pay > 0 && <label className="flex items-center gap-2 pt-1"><span className="text-slate-300 text-xs flex-1">{t('Le client donne', 'Customer hands over')}</span><MoneyInput value={paidText} onChange={e => setPaidText(e.target.value)} placeholder={String(bal.pay)} aria-label={t('Montant donné par le client', 'Amount handed by the customer')} className="w-32 min-h-[44px] rounded-lg border border-slate-600 bg-slate-900 px-2 text-right text-white" /></label>}
          {exchange && bal.pay > 0 && paidOk && paid > bal.pay && <div className="flex justify-between text-xs text-slate-300"><span>{t('Monnaie à rendre', 'Change to give')}</span><b>{formatCurrencyAr(paid - bal.pay)}</b></div>}
        </div>

        {over && <p role="alert" className="text-sm text-rose-300" data-pos-return-over>{t(`Plus de ${formatCurrencyAr(rule.max_ar)} : demandez au responsable.`, `More than ${formatCurrencyAr(rule.max_ar)}: ask the manager.`)}</p>}
        {!online && <p role="alert" className="text-sm text-amber-300">{t('Pas de réseau : un retour ou un échange se fait en ligne seulement.', 'No network: a return or exchange needs a connection.')}</p>}
        {err && <p role="alert" className="text-sm text-rose-300" data-pos-return-error>{err}</p>}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={onClose} className="min-h-[48px] rounded-xl border border-slate-600 text-slate-200 font-semibold">{t('Annuler', 'Cancel')}</button>
          <button type="button" onClick={() => void run()} disabled={!ready} data-pos-return-confirm className="min-h-[48px] rounded-xl bg-emerald-600 text-white font-bold disabled:bg-slate-700 disabled:text-slate-400">{busy ? t('Envoi…', 'Sending…') : exchange ? t('Valider l\'échange', 'Confirm exchange') : t('Valider le retour', 'Confirm return')}</button>
        </div>
      </div>
    </div>
  );
};
