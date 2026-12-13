// Caisse : fenêtre de paiement en espèces (total, « Reçu » au clavier numérique, montants ronds, « À rendre » en gros, gros bouton vert « Valider la vente »).
// Utilisé par : views/admin/PosPage.tsx. Plan : TODO_CAISSE.md (C2). Pour modifier : l'affichage seulement ; la monnaie et les montants ronds viennent de utils/pos.ts.
import { useBackClose } from '../../utils/useBackClose';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Calculator } from 'lucide-react';
import { changeDue, lineTotal, type CalcState } from '../../utils/pos';
import { cashStatus, quickCashAmounts } from '../../utils/posCash';
import { parseAmount } from '../../utils/finance';
import { cleanRef, PAY_LABEL, PAY_REF_MAX, splitPay, type PayMethod, type SalePay } from '../../utils/posPay';
import { computeDiscount, manualCap, type DiscountInput } from '../../utils/posDiscount';
import { PosNumPad } from './PosNumPad';
import { isPhone } from '../../utils/isPhone';
import { PosCalculator } from './PosCalculator';
import { finePointer } from '../../utils/finePointer';
import { formatCurrencyAr, groupDigits, ungroupDigits } from '../../utils/formatUtils';
import { useLockBodyScroll } from '../../utils/useLockBodyScroll';

/** Une ligne du ticket, pour le prix payé article par article. */
export interface PayLine { product_id: string; name: string; qty: number; price: number }
interface Props { upPct?: number; lines?: PayLine[]; total: number; busy: boolean; error: string; calc?: CalcState; onCalc?: (next: CalcState) => void; onClose: () => void; onConfirm: (received: string, pay?: SalePay, discount?: DiscountInput, credit?: { client_id: string }) => void; methods?: boolean; creditOn?: boolean; clients?: { id: string; name: string }[]; discountOn?: boolean; maxPct?: number; round50?: boolean; t: (fr: string, en: string) => string }

export const PosPaySheet: React.FC<Props> = ({ upPct, lines = [], total, busy, error, calc, onCalc, onClose, onConfirm, methods = false, creditOn = false, clients = [], discountOn = false, maxPct = 20, round50 = false, t }) => {
  const [received, setReceived] = useState('');
  const [showCalc, setShowCalc] = useState(false);
  const [target, setTarget] = useState<string>('received'); // 'price' | 'received' | 'mobile' | 'card' | 'item:<produit>' // champ rempli par le pavé de chiffres
  const ref = useRef<HTMLInputElement>(null);
  useLockBodyScroll(true);
  useBackClose(true, () => { if (!busy) onClose(); }); // « Retour » du téléphone = retour au ticket
  const phone = isPhone();
  useEffect(() => { if (finePointer()) ref.current?.focus(); }, []); // tablette : pas de clavier tout seul (les montants ronds suffisent) ; ordinateur : le curseur se place seul
  // C9 : moyens de paiement (réglage « Moyens de paiement », éteint au départ : seule la case Espèces existe alors, comme avant)
  const [method, setMethod] = useState<PayMethod | 'credit'>('cash'); // « credit » = vente à crédit (réglage « Vente à crédit (client lié) », C9-crédit) : rien n'est encaissé maintenant
  const [creditClient, setCreditClient] = useState('');
  const [mobile, setMobile] = useState(''); const [card, setCard] = useState(''); const [payRef, setPayRef] = useState('');
  const pay: SalePay | undefined = method === 'cash' || method === 'credit' ? undefined : { method, mobile: parseAmount(mobile.trim() === '' ? '0' : mobile), card: parseAmount(card.trim() === '' ? '0' : card), ref: payRef };
  // C9 : remise sur toute la vente (réglage « Remises ») et arrondi à 50 Ar (réglage « Arrondi à 50 Ar ») : `total` reçu = prix du catalogue ; `net` = ce que le client paie
  // Le vendeur tape DIRECT le prix que le client accepte (ex. 7 000 → 5 500) ; la remise (Ar et %) est calculée et affichée. Vide = prix normal.
  const [dVal, setDVal] = useState('');
  // Prix par article : chaque produit peut baisser d'un montant différent (assiette 3000 → 2500, fourchette 2000 → 1500), les autres restent au prix normal
  const itemsOk = (discountOn || !!upPct) && lines.length > 0; // « Par article » : baisser (réglage Remises) et/ou monter (réglage Prix plus haut que le prix normal)
  const [dMode, setDMode] = useState<'items' | 'total'>(lines.length > 0 && (lines.length > 1 || !!upPct || !discountOn) ? 'items' : 'total');
  const [pv, setPv] = useState<Record<string, string>>({});
  const mode = itemsOk ? (discountOn ? dMode : 'items') : 'total';
  const upMax = (l: PayLine) => (upPct ? Math.floor(l.price * (1 + Math.min(500, upPct) / 100)) : l.price); // prix payé le plus haut permis pour ce produit
  const paidMap: Record<string, number> = {}; let itemBad = false;
  if (mode === 'items') for (const l of lines) {
    const raw = (pv[l.product_id] ?? '').trim(); if (raw === '') continue;
    const n = parseAmount(raw);
    if (!Number.isFinite(n) || Math.round(n) < 1 || Math.round(n) > upMax(l) || (Math.round(n) < l.price && !discountOn)) { itemBad = true; continue; } // jamais 0 ; plus haut que le prix normal seulement jusqu'à la hausse maximale ; plus bas seulement si « Remises » est allumé
    if (Math.round(n) !== l.price) paidMap[l.product_id] = Math.round(n);
  }
  const itemDisc = lines.reduce((acc, l) => (paidMap[l.product_id] !== undefined ? acc + Math.max(0, lineTotal(l.qty, l.price) - lineTotal(l.qty, paidMap[l.product_id])) : acc), 0);
  const itemUp = lines.reduce((acc, l) => (paidMap[l.product_id] !== undefined ? acc + Math.max(0, lineTotal(l.qty, paidMap[l.product_id]) - lineTotal(l.qty, l.price)) : acc), 0);
  const dInput: DiscountInput | undefined = mode === 'items' ? (itemDisc > 0 || itemUp > 0 ? { kind: 'ar', value: itemDisc > 0 ? String(itemDisc) : '', paid: paidMap, up: itemUp } : undefined) : !discountOn ? undefined : (dVal.trim() !== '' ? { kind: 'final', value: dVal } : undefined);
  const dr = computeDiscount(total, dInput, { enabled: discountOn, maxPct, round50 });
  const net = (dr.ok ? dr.total : total) + (dr.ok && mode === 'items' ? itemUp : 0); // prix par article : + les hausses
  const sp = splitPay(net, pay);
  const cashDue = sp.ok ? sp.parts.cash : 0; // ce qui se paie en espèces (tout le total pour « Espèces »)
  const showCash = method === 'cash' || (method === 'mixed' && sp.ok && cashDue > 0);
  const quickAmounts = showCash ? quickCashAmounts(cashDue) : [];
  const r = showCash && received.trim() !== '' ? changeDue(cashDue, received) : null;
  const cs = showCash ? cashStatus(cashDue, received) : ({ kind: 'empty' } as const); // reçu / pas assez / à rendre
  const canValidate = !busy && dr.ok && !itemBad && (method === 'credit' ? creditClient !== '' : method === 'cash' ? !!r && r.ok : sp.ok && (cashDue === 0 || (!!r && r.ok)));
  const confirm = () => { if (!canValidate) return; if (method === 'credit') onConfirm('0', undefined, dInput, { client_id: creditClient }); else if (method === 'cash') onConfirm(received, undefined, dInput); else onConfirm(cashDue === 0 ? String(net) : received, pay, dInput); };
  const pick = (m: PayMethod | 'credit') => { setMethod(m); setReceived(''); setTarget(m === 'mobile' || m === 'card' ? 'received' : m === 'mixed' ? 'mobile' : 'received'); };
  const fields: Record<string, readonly [string, (v: string) => void]> = { price: [dVal, setDVal], received: [received, setReceived], mobile: [mobile, setMobile], card: [card, setCard] };
  const itemField = (id: string): readonly [string, (v: string) => void] => [pv[id] ?? '', (v: string) => setPv(o => ({ ...o, [id]: v }))];
  const padKey = (k: string) => {
    const [cur, set] = target.startsWith('item:') ? itemField(target.slice(5)) : (fields[target] ?? fields.received);
    if (k === 'clear') { set(''); return; }
    if (k === 'back') { set(cur.slice(0, -1)); return; }
    const base = cur === '0' ? '' : cur;
    if (base === '' && k === '00') return; // pas de « 00 » au début
    if ((base + k).length > 12) return;
    set(base + k);
  };
  const padOn = (showCash || method === 'mixed' || discountOn) && !phone; // téléphone : pas de clavier à l'écran, le clavier chiffres du téléphone
  const ring = (f: string) => (padOn && target === f ? 'ring-2 ring-emerald-500' : '');
  // Couleurs en style direct (le thème de l'application remplace les couleurs Tailwind) : orange = prix du client, vert = reçu, vert plein = exact
  const box = (c: string, bg: string, on: boolean): React.CSSProperties => ({ border: `${phone ? 2 : 3}px solid ${c}`, background: bg, borderRadius: 16, padding: phone ? '3px 10px' : '8px 12px', boxShadow: on ? `0 0 0 4px ${c}80` : 'none' });
  const bigInput = (h: number, fs: number, color: string): React.CSSProperties => ({ width: '100%', minHeight: h, background: 'transparent', border: 'none', outline: 'none', textAlign: 'right', fontWeight: 800, fontSize: fs, color });
  const pct = dr.ok && dr.manual > 0 && total > 0 ? Math.round((dr.manual / total) * 1000) / 10 : 0;
  const tabs: (PayMethod | 'credit')[] = [...(methods ? ['cash', 'mobile', 'card', 'mixed'] as PayMethod[] : ['cash' as PayMethod]), ...(creditOn ? ['credit' as const] : [])];
  return createPortal(
    <div className="fixed inset-0 z-[100] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={t('Paiement en espèces', 'Cash payment')} onClick={() => { if (!busy) onClose(); }}>
      <div className={`w-full sm:max-w-[min(96vw,66rem)] bg-[#0f1722] border border-slate-700 rounded-t-2xl sm:rounded-2xl flex flex-col ${phone ? 'p-2 gap-1.5 h-[100svh] !rounded-none' : 'p-3 gap-2 max-h-[100dvh]'} overflow-hidden`} onClick={e => e.stopPropagation()} data-pos-pay data-pos-pay-phone={phone ? '' : undefined}>
        <div className="text-center shrink-0 border-b border-slate-700 pb-1" data-pos-pay-head>
          <div className="text-xs text-slate-400">{t('Total à payer', 'Total to pay')}</div>
          <div className={`${phone ? 'text-3xl' : 'text-4xl'} font-extrabold text-white leading-tight`} data-pos-pay-total>{formatCurrencyAr(net)}</div>
          {dr.ok && (dr.discount > 0 || (mode === 'items' && itemUp > 0)) && <div className="text-xs text-slate-400" data-pos-pay-discount>{t('Prix', 'Price')} {formatCurrencyAr(total)}{dr.manual > 0 ? ` · ${t('remise', 'discount')} −${formatCurrencyAr(dr.manual)} (${String(pct).replace('.', ',')} %)` : ''}{dr.rounding > 0 ? ` · ${t('arrondi', 'rounding')} −${formatCurrencyAr(dr.rounding)}` : ''}{mode === 'items' && itemUp > 0 ? ` · ${t('hausse', 'increase')} +${formatCurrencyAr(itemUp)}` : ''}</div>}
        </div>
        <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_14rem] ${phone ? 'gap-1.5' : 'gap-3'} items-start`}>
        <div className={`${phone ? 'space-y-1.5' : 'space-y-3'} min-w-0`}>
        {discountOn && (
          <div className="space-y-1" data-pos-discount>
            {itemsOk && discountOn && (
              <div role="tablist" aria-label={t('Façon de baisser le prix', 'How to lower the price')} className="grid grid-cols-2 gap-1" data-pos-dmode>
                {(['items', 'total'] as const).map(m => (
                  <button key={m} type="button" role="tab" aria-selected={mode === m} data-pos-dmode-btn={m} onClick={() => { setDMode(m); if (m === 'items') setDVal(''); else setPv({}); setTarget(m === 'items' ? (lines[0] ? `item:${lines[0].product_id}` : 'received') : 'price'); }}
                    style={mode === m ? { background: '#b45309', borderColor: '#b45309', color: '#fff' } : { background: '#fff7e6', borderColor: '#f59e0b', color: '#7c4a03' }} className={`${phone ? 'min-h-[38px]' : 'min-h-[44px]'} rounded-lg border-2 text-sm font-bold cursor-pointer`}>{m === 'items' ? t('Par article', 'Per item') : t('Prix total', 'Total price')}</button>
                ))}
              </div>
            )}
            {mode === 'items' ? (
              <div className={`space-y-1.5 ${phone ? 'max-h-[30svh]' : 'max-h-[38dvh]'} overflow-y-auto pr-0.5`} data-pos-items>
                <p className={`text-xs text-slate-300 ${phone ? 'hidden' : ''}`}>{upPct && discountOn ? t('Tapez le prix payé seulement pour les articles dont le prix change (plus bas ou plus haut). Les autres restent au prix normal.', 'Type the price paid only for items whose price changes (lower or higher). The others stay at the normal price.') : upPct ? t('Tapez le prix payé seulement pour les articles dont le prix monte. Les autres restent au prix normal.', 'Type the price paid only for items whose price goes up. The others stay at the normal price.') : t('Tapez le prix payé seulement pour les articles qui baissent. Les autres restent au prix normal.', 'Type the price paid only for items that go down. The others stay at the normal price.')}</p>
                {lines.map(l => {
                  const id = `item:${l.product_id}`, pdv = paidMap[l.product_id], low = pdv !== undefined && pdv < l.price, high = pdv !== undefined && pdv > l.price, raw = (pv[l.product_id] ?? '').trim(), bad = raw !== '' && pdv === undefined && Math.round(parseAmount(raw)) !== l.price, on = padOn && target === id;
                  return (
                    <div key={l.product_id} data-pos-item={l.product_id} className="flex items-center gap-2" style={{ border: `3px solid ${bad ? '#dc2626' : high ? '#2563eb' : low ? '#f59e0b' : '#94a3b8'}`, background: high ? '#dbeafe' : low ? '#fff1cc' : '#f1f5f9', borderRadius: 14, padding: phone ? '3px 8px' : '6px 10px', boxShadow: on ? `0 0 0 4px ${high ? '#2563eb' : low ? '#f59e0b' : '#64748b'}80` : 'none' }}>
                      <div className="min-w-0 flex-1">
                        <div className="truncate" style={{ color: '#0f172a', fontWeight: 800, fontSize: 15 }}>{l.name}{l.qty !== 1 ? ` ×${l.qty}` : ''}</div>
                        <div style={{ color: '#475569', fontSize: 12 }}>{t('Prix normal', 'Normal price')} {formatCurrencyAr(l.price)}{low ? ` · −${formatCurrencyAr(lineTotal(l.qty, l.price) - lineTotal(l.qty, pdv!))}` : ''}{high ? ` · +${formatCurrencyAr(lineTotal(l.qty, pdv!) - lineTotal(l.qty, l.price))}` : ''}{bad && upPct ? ` · ${t('max', 'max')} ${formatCurrencyAr(upMax(l))}` : ''}</div>
                      </div>
                      <input value={groupDigits(pv[l.product_id] ?? '')} onChange={e => setPv(o => ({ ...o, [l.product_id]: ungroupDigits(e.target.value) }))} onFocus={() => setTarget(id)} inputMode={phone ? 'numeric' : 'none'} placeholder={groupDigits(String(l.price))} aria-label={`${t('Prix payé', 'Price paid')} : ${l.name}`} data-pos-item-input
                        className={`!border-0 !shadow-none !bg-transparent !ring-0 !p-0 !leading-tight !font-extrabold !text-right ${phone ? '!text-[22px]' : '!text-[28px]'}`} style={{ width: phone ? '7rem' : '8.5rem', color: high ? '#1d4ed8' : low ? '#9a5b00' : '#0f172a' }} />
                    </div>
                  );
                })}
              </div>
            ) : (
            <label className="block" style={box('#f59e0b', '#fff1cc', padOn && target === 'price')}><span style={{ color: '#9a5b00', fontWeight: 800, fontSize: 13 }}>{t('PRIX PAYÉ PAR LE CLIENT (si on discute)', 'PRICE PAID BY THE CUSTOMER (if haggling)')}</span>
              <input value={groupDigits(dVal)} onChange={e => setDVal(ungroupDigits(e.target.value))} onFocus={() => setTarget('price')} inputMode={phone ? 'numeric' : 'none'} placeholder={groupDigits(String(total))} aria-label={t('Prix payé par le client', 'Price paid by the customer')} data-pos-discount-input className={`!border-0 !shadow-none !bg-transparent !ring-0 !p-0 ${phone ? '!text-[26px]' : '!text-[36px]'} !leading-tight !font-extrabold`} style={bigInput(phone ? 40 : 64, phone ? 26 : 34, '#7a3e00')} />
            </label>
            )}
            {!dr.ok && <p role="alert" className="text-xs text-red-300" data-pos-discount-error>{dr.error === 'cap' ? t(`Prix trop bas : au moins ${formatCurrencyAr(total - manualCap(total, maxPct))} (remise max ${maxPct} %).`, `Price too low: at least ${formatCurrencyAr(total - manualCap(total, maxPct))} (max discount ${maxPct} %).`) : dr.error === 'total' ? t('Il doit rester quelque chose à payer.', 'Something must be left to pay.') : t(`Entre un prix au plus égal à ${formatCurrencyAr(total)}.`, `Enter a price of at most ${formatCurrencyAr(total)}.`)}</p>}
          </div>
        )}
        {(methods || creditOn) && (
          <div role="tablist" aria-label={t('Moyen de paiement', 'Payment method')} className="grid gap-1" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }} data-pos-methods>
            {tabs.map(m => (
              <button key={m} type="button" role="tab" aria-selected={method === m} onClick={() => pick(m)} data-pos-method={m}
                className={`min-h-[44px] rounded-lg border text-xs font-bold cursor-pointer ${method === m ? 'bg-emerald-600 border-emerald-500 text-white' : 'border-slate-600 text-slate-200'}`}>{m === 'credit' ? t('À crédit', 'On credit') : t(PAY_LABEL[m].fr, PAY_LABEL[m].en)}</button>
            ))}
          </div>
        )}
        {method === 'credit' && (
          <div className="space-y-2" data-pos-credit>
            <label className="block"><span className="text-xs text-slate-300">{t('Client qui doit cette somme', 'Client who owes this amount')}</span>
              <select value={creditClient} onChange={e => setCreditClient(e.target.value)} data-pos-credit-client className="mt-1 w-full min-h-[48px] rounded-xl bg-[#0f1722] border border-slate-600 px-3 text-base text-white">
                <option value="">{clients.length ? t('— choisir un client —', '— choose a client —') : t('Aucun client : crée-en un dans Clients', 'No client: create one in Clients')}</option>
                {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></label>
            <p className="text-xs text-slate-300" role="status">{t(`Rien n'est encaissé maintenant : ${creditClient ? 'le client' : 'le client choisi'} doit ${formatCurrencyAr(net)}. Le paiement se fait plus tard, dans l'onglet « Crédits ». Marche sans réseau.`, `Nothing is collected now: ${creditClient ? 'the client' : 'the chosen client'} owes ${formatCurrencyAr(net)}. Payment is made later, in the "Credits" tab. Works offline.`)}</p>
          </div>
        )}
        {method === 'mixed' && (
          <div className="space-y-2" data-pos-mixed>
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="text-xs text-slate-300">{t('Mobile money (Ar)', 'Mobile money (Ar)')}</span><input value={groupDigits(mobile)} onChange={e => setMobile(ungroupDigits(e.target.value))} onFocus={() => setTarget('mobile')} inputMode={phone ? 'numeric' : 'none'} placeholder="0" data-pos-mixed-mobile className={`mt-1 w-full min-h-[48px] ${ring('mobile')} rounded-xl bg-white/5 border border-slate-600 px-3 text-lg font-bold text-white`} /></label>
              <label className="block"><span className="text-xs text-slate-300">{t('Carte (Ar)', 'Card (Ar)')}</span><input value={groupDigits(card)} onChange={e => setCard(ungroupDigits(e.target.value))} onFocus={() => setTarget('card')} inputMode={phone ? 'numeric' : 'none'} placeholder="0" data-pos-mixed-card className={`mt-1 w-full min-h-[48px] ${ring('card')} rounded-xl bg-white/5 border border-slate-600 px-3 text-lg font-bold text-white`} /></label>
            </div>
            <div className={`text-sm text-center ${sp.ok ? 'text-slate-300' : 'text-red-300'}`} role="status" data-pos-mixed-rest>{sp.ok ? `${t('Reste en espèces', 'Remaining in cash')} : ${formatCurrencyAr(cashDue)}` : t('Mobile money + carte dépassent le total.', 'Mobile money + card exceed the total.')}</div>
          </div>
        )}
        {method !== 'cash' && method !== 'credit' && (
          <label className="block" data-pos-pay-ref-wrap><span className="text-xs text-slate-300">{t('Référence (facultatif)', 'Reference (optional)')}</span>
            <input value={payRef} maxLength={PAY_REF_MAX} onChange={e => setPayRef(e.target.value)} placeholder={t('N° de transaction', 'Transaction no.')} data-pos-pay-ref className="mt-1 w-full min-h-[48px] rounded-xl bg-white/5 border border-slate-600 px-3 text-base text-white" />
            {cleanRef(payRef) === null && <span role="alert" className="text-xs text-red-300">{t('Lettres, chiffres, espace . _ / - seulement (30 signes au plus).', 'Letters, digits, space . _ / - only (30 characters at most).')}</span>}
          </label>
        )}
        {showCash && (<>
        <label className="block" style={box('#16a34a', '#d9f7e3', padOn && target === 'received')}>
          <span style={{ color: '#0f6b35', fontWeight: 800, fontSize: 15 }}>{t('REÇU (ESPÈCES)', 'RECEIVED (CASH)')}</span>
          <input ref={ref} value={groupDigits(received)} onChange={e => setReceived(ungroupDigits(e.target.value))} onFocus={() => setTarget('received')} inputMode={phone ? 'numeric' : 'none'} placeholder="0" className={`!border-0 !shadow-none !bg-transparent !ring-0 !p-0 ${phone ? '!text-[30px]' : '!text-[48px]'} !leading-tight !font-extrabold`} aria-label={t('Montant reçu', 'Amount received')} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); confirm(); } }} style={bigInput(phone ? 36 : 76, phone ? 30 : 46, '#0b3d1e')} />
        </label>
        {quickAmounts.includes(cashDue) && (
          <button type="button" onClick={() => setReceived(String(cashDue))} aria-label={`${t('Montant exact', 'Exact amount')} ${cashDue.toLocaleString('fr-FR')} Ar`} data-pos-exact
            style={{ width: '100%', minHeight: phone ? 46 : 64, marginBottom: phone ? 0 : 8, borderRadius: 16, border: '3px solid #86efac', background: '#16a34a', color: '#fff', fontWeight: 800, fontSize: phone ? 18 : 22, letterSpacing: 0.5 }} className="active:scale-95">{t('EXACT', 'EXACT')} · {cashDue.toLocaleString('fr-FR')} Ar</button>
        )}
        </>)}
        </div>
        <div className={`${phone ? 'space-y-1.5' : 'space-y-3'} min-w-0 empty:hidden`}>
        {showCash && (<>
        <div role="group" aria-label={t('Montants rapides reçus du client', 'Quick total amounts received from the customer')} data-pos-notes>
          <p className={`text-xs text-slate-400 mb-1 ${phone ? 'hidden' : ''}`}>{t('Touchez le montant total que le client donne, pas chaque billet.', 'Tap the total amount the customer gives, not each note.')}</p>
          <div className={`grid ${phone ? 'grid-cols-3 gap-1.5' : 'grid-cols-2 gap-2'}`}>
            {quickAmounts.filter(a => a !== cashDue).map(amount => (
              <button key={amount} type="button" onClick={() => setReceived(String(amount))} aria-label={`${t('Montant reçu', 'Amount received')} ${amount.toLocaleString('fr-FR')} Ar`} data-pos-quick-amount={amount} className={`${phone ? 'min-h-[40px] px-1' : 'min-h-[44px]'} rounded-lg border border-slate-600 text-white text-sm font-semibold active:scale-95`}>{phone ? `${amount.toLocaleString('fr-FR')} Ar` : <>{t('Recevoir', 'Receive')} ({amount.toLocaleString('fr-FR')} Ar)</>}</button>
            ))}
            <button type="button" onClick={() => setReceived('')} data-pos-clear className={`${phone ? 'min-h-[40px]' : 'min-h-[44px]'} rounded-lg border border-slate-600 text-slate-200 text-sm font-semibold active:scale-95`}>{t('Effacer', 'Clear')}</button>
          </div>
        </div>
        <button type="button" aria-pressed={showCalc} onClick={() => setShowCalc(v => !v)} className={`w-full ${phone ? 'min-h-[38px]' : 'min-h-[44px]'} rounded-lg border border-slate-600 text-slate-200 text-sm flex items-center justify-center gap-2`}><Calculator className="w-4 h-4" aria-hidden="true" />{showCalc ? t('Masquer la calculatrice', 'Hide calculator') : t('Calculatrice', 'Calculator')}</button>
        {showCalc && <PosCalculator state={calc} onChange={onCalc} onUse={a => { setReceived(a); setShowCalc(false); }} useLabel={t('Utiliser comme montant reçu', 'Use as amount received')} t={t} />}
        <div className={`rounded-xl border ${phone ? 'p-1.5 flex items-center justify-between gap-2 text-left' : 'p-3 text-center'} ${cs.kind === 'ok' ? 'border-emerald-500 bg-emerald-900/20' : cs.kind === 'short' || cs.kind === 'invalid' ? 'border-red-500/60 bg-red-900/20' : 'border-slate-700'}`} aria-live="polite" data-pos-cash-box>
          <div className="text-xs text-slate-300">{cs.kind === 'short' ? t('Pas assez', 'Not enough') : t('À rendre', 'Change to give')}</div>
          {cs.kind === 'short'
            ? <div className={`${phone ? 'text-2xl' : 'text-3xl'} font-extrabold text-white`} data-pos-missing>{t('Il manque', 'Missing')} {formatCurrencyAr(cs.missing)}</div>
            : <div className={`${phone ? 'text-2xl' : 'text-3xl'} font-extrabold text-white`} data-pos-change>{cs.kind === 'ok' ? formatCurrencyAr(cs.change) : cs.kind === 'invalid' ? t('Montant invalide', 'Invalid amount') : '—'}</div>}
        </div>
        </>)}
        </div>
        {padOn && <div><PosNumPad onKey={padKey} t={t} /></div>}
        </div>
        {error && <p role="alert" className="shrink-0 text-sm text-red-300 text-center">{error}</p>}
        <div className={`shrink-0 grid ${phone ? 'grid-cols-[2fr_1fr]' : ''} md:grid-cols-[2fr_1fr] gap-2 border-t border-slate-700 pt-2`} style={{ paddingBottom: 'env(safe-area-inset-bottom)' }} data-pos-pay-foot>
        <button type="button" disabled={!canValidate} onClick={confirm} className={`w-full ${phone ? 'min-h-[52px]' : 'min-h-[60px]'} md:min-h-[64px] rounded-xl bg-emerald-600 disabled:bg-slate-700 disabled:text-slate-400 text-white text-lg font-bold active:scale-[0.99]`}>{busy ? t('Enregistrement…', 'Saving…') : t('Valider la vente', 'Confirm sale')}</button>
        <button type="button" disabled={busy} onClick={onClose} style={{ borderColor: '#d97706', color: '#7c4a03', borderWidth: 2, background: '#fff7e6' }} className="w-full min-h-[44px] rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1 active:scale-95" data-pos-back><ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />{t('Retour au ticket', 'Back to ticket')}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
