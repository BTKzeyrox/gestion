// Caisse C4 : onglet « Ventes du jour » : clôture du jour (à copier), liste des ventes, retour de quelques lignes, annulation d'une vente entière.
// Utilisé par : views/admin/PosPage.tsx. Plan : TODO_CAISSE.md (C4). Contrôlé par : npm run check:pos-sales.
// Pour modifier : l'affichage seulement ; les règles sont dans utils/pos.ts (listSales, buildReturn, dayClosing) et utils/posSales.ts, l'écriture dans db.returnSale (db/parts/stock.ts).
// Rien n'est supprimé : un retour ou une annulation s'écrit comme de nouvelles lignes (le stock remonte, l'argent rendu sort de la caisse). Textes FR/EN avec t(fr, en).
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ClipboardCopy, Minus, Plus, RotateCcw, Undo2 } from 'lucide-react';
import { db } from '../../db/store';
import { askConfirm } from '../ConfirmModal';
import { showToast } from '../ToastHost';
import { allowsDecimal, buildReturn, createSaleLock, dayClosing, listSales, type CartLine, type SaleView } from '../../utils/pos';
import { quantities } from '../../utils/stock';
import { PosSellerReturnSheet } from './PosSellerReturnSheet';
import { RETURN_REASONS, reasonText, type ReturnReasonId } from '../../utils/posSellerReturn';
import type { SellerProduct, SellerSale } from '../../utils/posSeller';
import { creditSoldOn } from '../../utils/posCredit';
import { PosReceiptSheet } from './PosReceiptSheet';
import { closingByMethod, payOfSale } from '../../utils/posClosing';
import { countDifference, countSummary, expectedCashWithFund, parseCount, purgePosCounts, readPosCount, savePosCount } from '../../utils/posCount';
import { buildReceipt } from '../../utils/posReceipt';
import { readCompany } from '../../utils/companyRules';
import { closingText, fmtDay, pickAmount, picksToLines, saleItems, saleTimes, salesOfDay, shiftDate } from '../../utils/posSales';
import { todayMada } from '../../utils/stats';
import { formatCurrencyAr } from '../../utils/formatUtils';
import { tap } from '../../utils/haptic';

const num = (n: number): string => String(Math.round(n * 100) / 100).replace('.', ',');
interface Props { t: (fr: string, en: string) => string; lang: 'fr' | 'en'; onRepeat?: (sale: SaleView) => void }

export const PosSales: React.FC<Props> = ({ t, lang, onRepeat }) => {
  const [, force] = useState(0);
  useEffect(() => db.subscribe(() => force(n => n + 1)), []);
  const today = todayMada();
  const [date, setDate] = useState(today);
  const [openNo, setOpenNo] = useState('');
  const [reasonId, setReasonId] = useState<ReturnReasonId | ''>(''); // raison du retour (facultative pour le responsable) et « remettre en stock ? » (produit abîmé = non)
  const [otherReason, setOtherReason] = useState('');
  const [restock, setRestock] = useState(true);
  const [exchangeNo, setExchangeNo] = useState('');
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [receiptNo, setReceiptNo] = useState(''); // ticket d'une vente de la liste (réglage « Ticket », C9)
  const [countDraft, setCountDraft] = useState<{ fond: string; counted: string }>({ fond: '', counted: '' });
  const lock = useMemo(() => createSaleLock(), []);
  useEffect(() => {
    const storage = typeof localStorage === 'undefined' ? null : localStorage;
    purgePosCounts(storage, today);
    const saved = readPosCount(storage, date);
    setCountDraft({ fond: saved?.fond == null ? '' : String(saved.fond), counted: saved?.counted == null ? '' : String(saved.counted) });
  }, [date, today]);

  const moves = db.getStockMoves(), cash = db.getCashNet(), products = db.getProducts(); // getCashNet = la caisse qui compte (sans les paiements annulés et leurs corrections)
  const all = listSales(moves);
  const sales = salesOfDay(all, date);
  const times = saleTimes(moves);
  const closing = dayClosing(cash, date);
  const byMethod = closingByMethod(cash, date); // C9 : seulement affiché si le réglage « Moyens de paiement » est allumé ET qu'il y a eu un paiement autre qu'en espèces
  const posSet = db.getPosSettings();
  const showMethods = byMethod.nonCash && (posSet.payments === true || posSet.client_link === true); // C9 / C9-crédit : détail par moyen et dettes encaissées
  const credits = new Map(db.getCreditSales().map(c => [c.no, c])); // C9-crédit : ventes à crédit (réglage « Vente à crédit »), avec ce qui reste à payer
  const creditToday = posSet.client_link === true ? creditSoldOn(all, date) : { count: 0, total: 0 };
  const clientName = (id: string): string => db.getClients().find(c => c.id === id)?.name || t('Client supprimé', 'Deleted client');
  const creditPreview = (s: SaleView, pickLines: CartLine[], kind: 'return' | 'cancel') => { const c = credits.get(s.no); const r = buildReturn({ sale: s, picks: pickLines, date: today, kind, credit: { paid: c?.paid ?? 0, refunded: c?.refunded ?? 0 } }); return r.ok ? { value: r.value, refund: r.amount } : { value: 0, refund: 0 }; };
  const baseExpectedCash = showMethods ? byMethod.expectedCash : closing.expectedCash;
  const fond = parseCount(countDraft.fond), counted = parseCount(countDraft.counted);
  const countedExpected = expectedCashWithFund(fond, baseExpectedCash);
  const countedState = countDifference(counted, countedExpected);
  const updateCount = (field: 'fond' | 'counted', value: string) => {
    const next = { ...countDraft, [field]: value };
    setCountDraft(next);
    const storage = typeof localStorage === 'undefined' ? null : localStorage;
    savePosCount(storage, date, { fond: parseCount(next.fond), counted: parseCount(next.counted) }, today);
  };
  const nameOf = (id: string): string => products.find(p => p.id === id)?.name || t('Produit supprimé', 'Deleted product');
  const unitOf = (id: string): string => products.find(p => p.id === id)?.unit || '';

  const stateLabel = (s: SaleView): string => s.state === 'cancelled' ? t('Annulée', 'Cancelled') : s.state === 'returned' ? t('Retournée', 'Returned') : s.state === 'partial' ? t('Retour partiel', 'Partial return') : '';
  const stateCls = (s: SaleView): string => s.state === 'cancelled' ? 'bg-red-900/40 text-red-200 border-red-500' : s.state === 'returned' ? 'bg-slate-700 text-slate-200 border-slate-500' : 'bg-amber-900/30 text-amber-200 border-amber-500';
  const errorText = (code: string): string => {
    switch (code) {
      case 'already': return t('Cette vente est déjà entièrement retournée.', 'This sale is already fully returned.');
      case 'qty': return t('Quantité trop grande : on ne peut pas rendre plus que ce qui reste.', 'Quantity too large: you cannot return more than what is left.');
      case 'empty': return t('Choisissez au moins un article à rendre.', 'Pick at least one item to return.');
      case 'sale': return t('Vente introuvable.', 'Sale not found.');
      case 'admin': return t('Seul le responsable peut faire un retour.', 'Only the manager can make a return.');
      default: return t('Le retour n\'a pas pu être enregistré. Rien n\'a été écrit.', 'The return could not be saved. Nothing was written.');
    }
  };

  const open = (no: string) => { setMsg(null); setPicks({}); setReasonId(''); setOtherReason(''); setRestock(true); setOpenNo(openNo === no ? '' : no); };
  const bump = (s: SaleView, id: string, dir: 1 | -1) => {
    const l = s.lines.find(x => x.product_id === id); if (!l) return;
    const step = allowsDecimal(unitOf(id)) ? 0.5 : 1;
    const next = Math.max(0, Math.min(l.remaining, Math.round(((picks[id] || 0) + dir * step) * 100) / 100));
    setPicks(p => ({ ...p, [id]: next }));
  };
  const run = (no: string, kind: 'return' | 'cancel') => {
    if (!lock.take()) return; // double toucher : un seul retour
    setBusy(true);
    try {
      const r = db.returnSale(no, kind === 'cancel' ? [] : picksToLines(picks), kind, { reason: reasonText(reasonId, otherReason), restock });
      if (r.success) {
        tap('success');
        const isCredit = !!all.find(x => x.no === no)?.credit;
        const text = isCredit
          ? (r.amount || 0) > 0
            ? t(`${kind === 'cancel' ? `Vente ${no} annulée` : 'Retour enregistré'} · La dette baisse de ${formatCurrencyAr(r.value || 0)} · À rendre au client ${formatCurrencyAr(r.amount || 0)}`, `${kind === 'cancel' ? `Sale ${no} cancelled` : 'Return saved'} · Debt goes down by ${formatCurrencyAr(r.value || 0)} · Give back ${formatCurrencyAr(r.amount || 0)}`)
            : t(`${kind === 'cancel' ? `Vente ${no} annulée` : 'Retour enregistré'} · La dette baisse de ${formatCurrencyAr(r.value || 0)} · Aucun argent à rendre`, `${kind === 'cancel' ? `Sale ${no} cancelled` : 'Return saved'} · Debt goes down by ${formatCurrencyAr(r.value || 0)} · Nothing to give back`)
          : kind === 'cancel'
          ? t(`Vente ${no} annulée · À rendre au client ${formatCurrencyAr(r.amount || 0)}`, `Sale ${no} cancelled · Give back ${formatCurrencyAr(r.amount || 0)}`)
          : t(`Retour enregistré · À rendre au client ${formatCurrencyAr(r.amount || 0)}`, `Return saved · Give back ${formatCurrencyAr(r.amount || 0)}`);
        setMsg({ ok: true, text }); showToast(text, 'success'); setPicks({});
      } else setMsg({ ok: false, text: errorText(r.error || 'error') });
    } finally { lock.release(); setBusy(false); }
  };
  const confirmReturn = (s: SaleView) => {
    const amount = pickAmount(s, picks);
    if (amount < 1) { setMsg({ ok: false, text: errorText('empty') }); return; }
    const cp = s.credit ? creditPreview(s, picksToLines(picks), 'return') : null;
    askConfirm({
      title: t('Faire ce retour ?', 'Make this return?'),
      message: cp ? t(`Les articles reviennent en stock. La dette de ${clientName(s.credit!)} baisse de ${formatCurrencyAr(cp.value)}${cp.refund > 0 ? ` et ${formatCurrencyAr(cp.refund)} sont à lui rendre` : ' ; aucun argent à rendre'}. Rien n'est supprimé.`, `The items go back to stock. ${clientName(s.credit!)}'s debt goes down by ${formatCurrencyAr(cp.value)}${cp.refund > 0 ? ` and ${formatCurrencyAr(cp.refund)} must be given back` : '; nothing to give back'}. Nothing is deleted.`) : t(`Les articles reviennent en stock et ${formatCurrencyAr(amount)} sortent de la caisse. Rien n'est supprimé.`, `The items go back to stock and ${formatCurrencyAr(amount)} leaves the drawer. Nothing is deleted.`),
      confirmLabel: t('Rendre', 'Return'), onConfirm: () => run(s.no, 'return'),
    });
  };
  const confirmCancel = (s: SaleView) => {
    const amount = pickAmount(s, Object.fromEntries(s.lines.map(l => [l.product_id, l.remaining])));
    const cc = s.credit ? creditPreview(s, [], 'cancel') : null;
    askConfirm({
      title: t(`Annuler la vente ${s.no} ?`, `Cancel sale ${s.no}?`),
      message: cc ? t(`Tout ce qui reste revient en stock. La dette de ${clientName(s.credit!)} baisse de ${formatCurrencyAr(cc.value)}${cc.refund > 0 ? ` et ${formatCurrencyAr(cc.refund)} sont à lui rendre` : ' ; aucun argent à rendre'}. L'historique garde la vente et son annulation.`, `Everything left goes back to stock. ${clientName(s.credit!)}'s debt goes down by ${formatCurrencyAr(cc.value)}${cc.refund > 0 ? ` and ${formatCurrencyAr(cc.refund)} must be given back` : '; nothing to give back'}. The history keeps the sale and its cancellation.`) : t(`Tout ce qui reste revient en stock et ${formatCurrencyAr(amount)} sortent de la caisse. L'historique garde la vente et son annulation.`, `Everything left goes back to stock and ${formatCurrencyAr(amount)} leaves the drawer. The history keeps the sale and its cancellation.`),
      confirmLabel: t('Annuler la vente', 'Cancel the sale'), danger: true, onConfirm: () => run(s.no, 'cancel'),
    });
  };
  const copy = async () => {
    const text = `${closingText(closing, lang, showMethods ? byMethod : undefined, creditToday)}\n${t('Fond de caisse (matin)', 'Opening cash float')}: ${fond === null ? '—' : formatCurrencyAr(fond)}\n${t('Espèces attendues', 'Cash expected')}: ${countedExpected === null ? '—' : formatCurrencyAr(countedExpected)}\n${t('Espèces comptées (soir)', 'Cash counted (evening)')}: ${counted === null ? '—' : formatCurrencyAr(counted)}\n${countSummary(fond, countedExpected, counted, lang === 'fr')}`;
    try { await navigator.clipboard.writeText(text); showToast(t('Récapitulatif copié', 'Summary copied'), 'success'); }
    catch { showToast(t('Copie impossible sur cet appareil', 'Copy not possible on this device'), 'error'); }
  };

  const box = 'bg-[#0f1722] border border-slate-700 rounded-xl';
  const nav = 'min-h-[44px] min-w-[44px] rounded-lg border border-slate-600 text-slate-200 flex items-center justify-center disabled:opacity-40';
  return (
    <div className="space-y-3" data-pos-sales>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => { setDate(shiftDate(date, -1)); setOpenNo(''); setMsg(null); }} aria-label={t('Jour précédent', 'Previous day')} className={nav}><ChevronLeft className="w-5 h-5" /></button>
        <div className="flex-1 text-center text-white font-bold" data-pos-day>{date === today ? `${t('Aujourd\'hui', 'Today')} · ${fmtDay(date)}` : fmtDay(date)}</div>
        <button type="button" disabled={date >= today} onClick={() => { setDate(shiftDate(date, 1)); setOpenNo(''); setMsg(null); }} aria-label={t('Jour suivant', 'Next day')} className={nav}><ChevronRight className="w-5 h-5" /></button>
        {date !== today && <button type="button" onClick={() => { setDate(today); setOpenNo(''); setMsg(null); }} className="min-h-[44px] px-3 rounded-lg border border-slate-600 text-sm text-slate-200">{t('Aujourd\'hui', 'Today')}</button>}
      </div>

      <section className={`${box} p-3 space-y-2`} data-pos-closing aria-label={t('Clôture du jour', 'Day closing')}>
        <h2 className="text-sm font-bold text-white">{t('Clôture du jour', 'Day closing')}</h2>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-white/5 p-2"><div className="text-[11px] text-slate-400">{t('Ventes', 'Sales')} ({closing.sales})</div><div className="text-sm font-bold text-white">{formatCurrencyAr(closing.total)}</div></div>
          <div className="rounded-lg bg-white/5 p-2"><div className="text-[11px] text-slate-400">{t('Retours rendus', 'Refunds given')}</div><div className="text-sm font-bold text-white">{formatCurrencyAr(closing.returns)}</div></div>
          <div className="rounded-lg bg-emerald-900/30 border border-emerald-600 p-2"><div className="text-[11px] text-emerald-200">{t('Espèces attendues', 'Cash expected')}</div><div className="text-base font-extrabold text-emerald-200" data-pos-expected>{formatCurrencyAr(showMethods ? byMethod.expectedCash : closing.expectedCash)}</div></div>
        </div>
        {showMethods && (
          <div className="grid grid-cols-3 gap-2 text-center" data-pos-closing-methods aria-label={t('Ventes par moyen de paiement', 'Sales by payment method')}>
            <div className="rounded-lg bg-white/5 p-2"><div className="text-[11px] text-slate-400">{t('Espèces', 'Cash')}</div><div className="text-sm font-bold text-white">{formatCurrencyAr(byMethod.cash)}</div></div>
            <div className="rounded-lg bg-white/5 p-2"><div className="text-[11px] text-slate-400">Mobile money</div><div className="text-sm font-bold text-white">{formatCurrencyAr(byMethod.mobile)}</div></div>
            <div className="rounded-lg bg-white/5 p-2"><div className="text-[11px] text-slate-400">{t('Carte', 'Card')}</div><div className="text-sm font-bold text-white">{formatCurrencyAr(byMethod.card)}</div></div>
          </div>
        )}
        {(creditToday.count > 0 || byMethod.debtCash + byMethod.debtMobile + byMethod.debtCard + byMethod.debtOther > 0) && (
          <div className="text-xs text-sky-200 space-y-0.5" data-pos-closing-credit>
            {creditToday.count > 0 && <div>{t('Vendu à crédit (pas encaissé)', 'Sold on credit (not collected)')} : {creditToday.count} · {formatCurrencyAr(creditToday.total)}</div>}
            {byMethod.debtCash + byMethod.debtMobile + byMethod.debtCard + byMethod.debtOther > 0 && <div>{t('Dettes encaissées', 'Debts collected')} : {formatCurrencyAr(byMethod.debtCash + byMethod.debtMobile + byMethod.debtCard + byMethod.debtOther)}</div>}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1" data-pos-cash-count>
          <label className="rounded-lg border border-slate-700 bg-white/5 p-2 text-left"><span className="block text-[11px] text-slate-400">{t('Fond de caisse (matin)', 'Opening cash float')}</span><input inputMode="decimal" value={countDraft.fond} onChange={e => updateCount('fond', e.target.value)} placeholder="0" aria-label={t('Fond de caisse (matin)', 'Opening cash float')} data-pos-count-fond className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-600 bg-slate-900/70 px-3 text-lg font-bold text-white" /></label>
          <label className="rounded-lg border border-slate-700 bg-white/5 p-2 text-left"><span className="block text-[11px] text-slate-400">{t('Espèces comptées (soir)', 'Cash counted (evening)')}</span><input inputMode="decimal" value={countDraft.counted} onChange={e => updateCount('counted', e.target.value)} placeholder="0" aria-label={t('Espèces comptées (soir)', 'Cash counted (evening)')} data-pos-count-counted className="mt-1 w-full min-h-[44px] rounded-lg border border-slate-600 bg-slate-900/70 px-3 text-lg font-bold text-white" /></label>
        </div>
        <div className="rounded-lg border p-2 space-y-1" data-pos-count-result aria-live="polite">
          <div className="flex justify-between gap-2 text-sm"><span className="text-slate-300">{t('Attendu dans le tiroir', 'Expected in drawer')}</span><b className="text-white">{countedExpected === null ? '—' : formatCurrencyAr(countedExpected)}</b></div>
          <div className={`text-sm font-extrabold ${countedState.status === 'exact' ? 'text-emerald-300' : countedState.status === 'short' ? 'text-red-300' : countedState.status === 'over' ? 'text-orange-300' : 'text-slate-400'}`}>{countSummary(fond, countedExpected, counted, lang === 'fr')}{countedState.delta !== null && countedState.status !== 'exact' ? ` · ${formatCurrencyAr(Math.abs(countedState.delta))}` : ''}</div>
          <p className="text-[11px] text-slate-500">{t('Ce comptage reste sur cet appareil et ne modifie ni la base ni la trésorerie.', 'This count stays on this device and changes neither the database nor treasury.')}</p>
        </div>
        <button type="button" onClick={copy} className="w-full min-h-[44px] rounded-lg border border-slate-600 text-sm font-semibold text-slate-100 flex items-center justify-center gap-2"><ClipboardCopy className="w-4 h-4" aria-hidden="true" />{t('Copier le récapitulatif', 'Copy the summary')}</button>
      </section>

      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-sm ${msg.ok ? 'text-emerald-300' : 'text-amber-300'}`} data-pos-sales-msg>{msg.text}</p>}

      {sales.length === 0 ? (
        <p className="text-sm text-slate-400 py-8 text-center" data-pos-sales-empty>{t('Aucune vente ce jour-là.', 'No sale on that day.')}</p>
      ) : (
        <ul className="space-y-2">
          {sales.map(s => {
            const isOpen = openNo === s.no, time = times.get(s.no) || '', label = stateLabel(s), items = saleItems(s);
            const canReturn = s.lines.some(l => l.remaining > 0);
            const amount = pickAmount(s, picks);
            return (
              <li key={s.no} className={box} data-pos-sale={s.no}>
                <button type="button" aria-expanded={isOpen} onClick={() => open(s.no)} className="w-full min-h-[56px] px-3 py-2 flex items-center gap-3 text-left">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-white truncate">{s.no}{time ? ` · ${time}` : ''}</div>
                    <div className="text-[11px] text-slate-400">{num(items)} {items > 1 ? t('articles', 'items') : t('article', 'item')}{s.discount > 0 ? ` · ${t('remise', 'discount')} −${formatCurrencyAr(s.discount)}` : ''}{s.returnedAmount > 0 ? ` · ${t('rendu', 'refunded')} ${formatCurrencyAr(s.returnedAmount)}` : ''}</div>
                  </div>
                  {s.credit && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-lg border border-sky-500 bg-sky-900/30 text-sky-200" data-pos-credit-badge>{t('À crédit', 'On credit')}{(credits.get(s.no)?.balance ?? 0) > 0 ? ` · ${t('reste', 'left')} ${formatCurrencyAr(credits.get(s.no)?.balance ?? 0)}` : ` · ${t('soldé', 'settled')}`}</span>}
                  {label && <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${stateCls(s)}`}>{label}</span>}
                  <div className="text-base font-extrabold text-white">{formatCurrencyAr(s.total)}</div>
                </button>
                {isOpen && (
                  <div className="border-t border-slate-700 p-3 space-y-2" data-pos-sale-detail>
                    {s.credit && (() => { const c = credits.get(s.no); return c ? <div className="text-xs text-sky-200" data-pos-credit-detail>{t('Client', 'Client')} : {clientName(s.credit!)} · {t('payé', 'paid')} {formatCurrencyAr(c.paid - c.refunded)} · {t('reste', 'left')} {formatCurrencyAr(c.balance)}</div> : null; })()}
                    <ul className="space-y-2">
                      {s.lines.map(l => (
                        <li key={l.product_id} className="flex items-center gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-sm text-white truncate">{nameOf(l.product_id)}</div>
                            <div className="text-[11px] text-slate-400">{t('vendu', 'sold')} {num(l.qty)} × {formatCurrencyAr(l.price)}{l.returned > 0 ? ` · ${t('rendu', 'returned')} ${num(l.returned)}` : ''} · {t('reste', 'left')} {num(l.remaining)}</div>
                          </div>
                          {l.remaining > 0 ? (
                            <div className="flex items-center gap-1" role="group" aria-label={`${t('Quantité à rendre', 'Quantity to return')} ${nameOf(l.product_id)}`}>
                              <button type="button" onClick={() => bump(s, l.product_id, -1)} disabled={!(picks[l.product_id] > 0)} aria-label={t('Moins', 'Less')} className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-600 text-slate-100 flex items-center justify-center disabled:opacity-40"><Minus className="w-4 h-4" /></button>
                              <span className="min-w-[2.5rem] text-center text-base font-bold text-white" data-pos-pick>{num(picks[l.product_id] || 0)}</span>
                              <button type="button" onClick={() => bump(s, l.product_id, 1)} disabled={(picks[l.product_id] || 0) >= l.remaining} aria-label={t('Plus', 'More')} className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-600 text-slate-100 flex items-center justify-center disabled:opacity-40"><Plus className="w-4 h-4" /></button>
                            </div>
                          ) : <span className="text-[11px] text-slate-400">{t('tout rendu', 'all returned')}</span>}
                        </li>
                      ))}
                    </ul>
                    {db.getPosSettings().receipt && <button type="button" onClick={() => setReceiptNo(s.no)} data-pos-receipt-open className="w-full min-h-[48px] rounded-xl border border-slate-600 text-slate-100 text-sm font-bold cursor-pointer">{t('Ticket de cette vente', 'Receipt for this sale')}</button>}
                    {onRepeat && <button type="button" onClick={() => onRepeat(s)} data-pos-repeat className="w-full min-h-[48px] rounded-xl border border-sky-500/70 text-sky-100 text-sm font-bold flex items-center justify-center gap-2"><RotateCcw className="w-4 h-4" aria-hidden="true" />{t('Refaire la même vente', 'Repeat this sale')}</button>}
                    {canReturn && (
                      <div className="rounded-lg border border-slate-700 p-2 space-y-2" data-pos-return-reason>
                        <div className="text-[11px] text-slate-400">{t('Pourquoi ? (facultatif, gardé avec le retour)', 'Why? (optional, kept with the return)')}</div>
                        <div className="flex flex-wrap gap-2">{RETURN_REASONS.map(r => <button key={r.id} type="button" aria-pressed={reasonId === r.id} onClick={() => { if (reasonId === r.id) { setReasonId(''); return; } setReasonId(r.id); setRestock(r.restock); }} className={`min-h-[44px] px-3 rounded-lg border text-sm font-semibold ${reasonId === r.id ? 'bg-sky-700 border-sky-500 text-white' : 'bg-slate-900/60 border-slate-700 text-slate-300'}`}>{t(r.fr, r.en)}</button>)}</div>
                        {reasonId === 'other' && <input value={otherReason} onChange={e => setOtherReason(e.target.value)} maxLength={120} placeholder={t('Écrivez la raison', 'Write the reason')} aria-label={t('Raison', 'Reason')} className="w-full min-h-[44px] rounded-lg border border-slate-600 bg-slate-900 px-3 text-sm text-white" />}
                        <label className="flex items-center gap-3 min-h-[44px] text-sm"><input type="checkbox" checked={restock} onChange={e => setRestock(e.target.checked)} className="w-5 h-5" data-pos-return-restock /><span className="flex-1">{t('Remettre en stock', 'Put back in stock')}<span className="block text-[11px] text-slate-400">{restock ? t('Le produit est bon : le stock remonte.', 'The product is fine: stock goes up.') : t('Produit abîmé : le stock ne remonte pas, il compte comme perte.', 'Damaged: stock does not go up, it counts as a loss.')}</span></span></label>
                      </div>
                    )}
                    {canReturn ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        <button type="button" disabled={busy || amount < 1} onClick={() => confirmReturn(s)} className="min-h-[52px] rounded-xl bg-emerald-600 text-white font-bold flex items-center justify-center gap-2 disabled:opacity-40" data-pos-return><Undo2 className="w-5 h-5" aria-hidden="true" />{amount >= 1 ? `${t('Rendre', 'Return')} ${formatCurrencyAr(amount)}` : t('Retour d\'articles', 'Return items')}</button>
                        <button type="button" disabled={busy} onClick={() => confirmCancel(s)} className="min-h-[52px] rounded-xl bg-red-700 text-white font-bold disabled:opacity-40" data-pos-cancel>{t('Annuler toute la vente', 'Cancel the whole sale')}</button>
                        {!s.credit && <button type="button" disabled={busy} onClick={() => setExchangeNo(s.no)} data-pos-exchange className="sm:col-span-2 min-h-[52px] rounded-xl border border-emerald-500/70 text-emerald-100 font-bold disabled:opacity-40">{t('Échanger un produit…', 'Exchange a product…')}</button>}
                      </div>
                    ) : <p className="text-sm text-slate-400">{t('Tout a été rendu : rien d\'autre à faire.', 'Everything was returned: nothing else to do.')}</p>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {exchangeNo && (() => {
        const sale = all.find(x => x.no === exchangeNo);
        if (!sale) return null;
        const stock = quantities(db.getProducts(), db.getStockMoves());
        const asSale: SellerSale = { id: sale.no, no: sale.no, date: sale.date, time: times.get(sale.no) || '', total: sale.total, received: sale.total, change: 0, count: sale.lines.length, by: '', state: sale.state, returned: sale.returnedAmount, discount: sale.discount, at: '', lines: sale.lines.map(l => ({ product_id: l.product_id, name: nameOf(l.product_id), qty: l.qty, price: l.price, returned: l.returned })) };
        const list: SellerProduct[] = db.getProducts().filter(p => p.sell_price_ar > 0).map(p => ({ id: p.id, name: p.name, category: p.category || '', unit: p.unit || 'unité', sell_price_ar: p.sell_price_ar, photo_url: p.photo_url || '', storage_id: p.storage_id || '', alert_threshold: p.alert_threshold || 0, qty: stock.get(p.id) ?? 0, favorite: p.favorite === true }));
        const done = (r: { success: boolean; error?: string }) => ({ ok: r.success, status: r.success ? 200 : 422, code: r.error });
        return <PosSellerReturnSheet sale={asSale} mode="exchange" products={list} rule={{ on: true, max_ar: 1_000_000_000_000, hours: 720 }} local t={t}
          exec={{ ret: async () => ({ ok: false, status: 400, code: 'admin' }), exch: async (picks, lines, paid, reason, rs) => done(db.exchangeSale(sale.no, picksToLines(Object.fromEntries(picks.map(p => [p.product_id, p.qty]))), lines.map(l => ({ product_id: l.product_id, qty: l.qty })), paid, { reason, restock: rs })) }}
          onClose={() => setExchangeNo('')} onDone={text => { setExchangeNo(''); setPicks({}); setMsg({ ok: true, text }); showToast(text, 'success'); }} />;
      })()}
      {receiptNo && (() => {
        const sale = all.find(x => x.no === receiptNo);
        if (!sale) return null;
        const co = readCompany(db.getSettings().company);
        return <PosReceiptSheet receipt={buildReceipt(sale, products, { name: co.identity.name, address: co.identity.address, phone: co.identity.phone, tax_id: co.legal.tax_id }, t('Produit supprimé', 'Deleted product'), undefined, db.getPosSettings().payments === true && !sale.credit ? payOfSale(sale.no, cash) : undefined, sale.credit ? { client: clientName(sale.credit), balance: credits.get(sale.no)?.balance ?? 0 } : undefined)} lang={lang} onClose={() => setReceiptNo('')} t={t} />;
      })()}
    </div>
  );
};
