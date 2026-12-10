// Caisse C9-crédit : onglet « Crédits » : ce que chaque client doit, et l'encaissement (total ou partiel) d'une vente ou d'un montant réparti sur ses ventes, les plus anciennes d'abord.
// HORS LIGNE : tout se lit et s'écrit dans les mouvements de stock et l'argent déjà synchronisés ; aucune facture, aucun appel serveur. Règles : utils/posCredit.ts ; écritures : db.receiveCreditPayment / db.receiveClientPayment.
// Visible seulement si le réglage « Vente à crédit (client lié) » est allumé. Responsable seulement.
import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { db } from '../../db/store';
import { formatCurrencyAr, groupDigits, ungroupDigits } from '../../utils/formatUtils';
import { creditOutstanding } from '../../utils/posCredit';
import { PAY_LABEL, PAY_REF_MAX, type PayMethod } from '../../utils/posPay';
import { fmtDay } from '../../utils/posSales';
import { showToast } from '../ToastHost';

interface Props { t: (fr: string, en: string) => string }

export const PosCredits: React.FC<Props> = ({ t }) => {
  const [, force] = useState(0);
  const [openId, setOpenId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PayMethod>('cash');
  const [ref, setRef] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const methodsOn = db.getPosSettings().payments === true;
  const debts = db.getClientDebts();
  const outstanding = creditOutstanding(db.getCreditSales());
  const errorText = (e: string): string => ({
    amount: t('Montant illisible ou nul.', 'Unreadable or zero amount.'),
    over: t('Plus que ce que le client doit.', 'More than the client owes.'),
    ref: t('Référence : lettres, chiffres, espace . _ / - seulement.', 'Reference: letters, digits, space . _ / - only.'),
    method: t('Moyen de paiement inconnu.', 'Unknown payment method.'),
    settled: t('Déjà soldé.', 'Already settled.'),
    admin: t('Réservé au responsable.', 'Manager only.'),
    off: t('Réglage « Vente à crédit » éteint.', '"Credit sale" setting is off.'),
    sale: t('Vente introuvable.', 'Sale not found.'),
  } as Record<string, string>)[e] || t('Refusé.', 'Refused.');
  const done = (okText: string) => { setMsg({ ok: true, text: okText }); showToast(okText, 'success'); setAmount(''); setRef(''); force(n => n + 1); };
  const payClient = (clientId: string, owed: number) => {
    const a = amount.trim() === '' ? owed : amount;
    const r = db.receiveClientPayment(clientId, a, methodsOn ? method : 'cash', ref);
    if (!r.success) { setMsg({ ok: false, text: errorText(r.error || '') }); return; }
    done(t(`Encaissé · reste ${formatCurrencyAr(r.balanceAfter || 0)}`, `Collected · ${formatCurrencyAr(r.balanceAfter || 0)} left`));
  };
  const paySale = (no: string, balance: number) => {
    const r = db.receiveCreditPayment(no, balance, methodsOn ? method : 'cash', ref);
    if (!r.success) { setMsg({ ok: false, text: errorText(r.error || '') }); return; }
    done(t(`Vente ${no} soldée`, `Sale ${no} settled`));
  };
  const box = 'bg-[#0f1722] border border-slate-700 rounded-xl';
  const field = 'w-full min-h-[48px] rounded-xl bg-white/5 border border-slate-600 px-3 text-base text-white';
  return (
    <div className="space-y-3" data-pos-credits>
      <div className={`${box} p-3 flex items-center justify-between gap-2`}>
        <div className="text-sm text-slate-300">{t('Reste à encaisser', 'Left to collect')}</div>
        <div className="text-xl font-extrabold text-white" data-pos-credits-total>{formatCurrencyAr(outstanding)}</div>
      </div>
      {msg && <div role={msg.ok ? 'status' : 'alert'} className={`text-sm rounded-lg px-3 py-2 ${msg.ok ? 'bg-emerald-900/40 text-emerald-100' : 'bg-red-900/40 text-red-200'}`}>{msg.text}</div>}
      {debts.length === 0 ? (
        <div className={`${box} p-4 text-sm text-slate-300 text-center`} data-pos-credits-empty>{t('Aucun client ne doit d\'argent.', 'No client owes money.')}</div>
      ) : debts.map(d => {
        const open = openId === d.client_id;
        return (
          <div key={d.client_id} className={box} data-pos-debt={d.client_id}>
            <button type="button" aria-expanded={open} onClick={() => { setOpenId(open ? '' : d.client_id); setAmount(''); setRef(''); setMsg(null); }} className="w-full min-h-[56px] px-3 flex items-center gap-2 text-left cursor-pointer">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-white truncate">{d.name}</div>
                <div className="text-[11px] text-slate-400">{d.open} {d.open > 1 ? t('ventes', 'sales') : t('vente', 'sale')} · {t('depuis le', 'since')} {fmtDay(d.oldest)}</div>
              </div>
              <div className="text-base font-extrabold text-white">{formatCurrencyAr(d.owed)}</div>
              {open ? <ChevronUp className="w-5 h-5 text-slate-300" aria-hidden="true" /> : <ChevronDown className="w-5 h-5 text-slate-300" aria-hidden="true" />}
            </button>
            {open && (
              <div className="border-t border-slate-700 p-3 space-y-3">
                <ul className="space-y-2">
                  {d.sales.map(c => (
                    <li key={c.no} className="flex items-center gap-2" data-pos-debt-sale={c.no}>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm text-white truncate">{c.no} · {fmtDay(c.date)}</div>
                        <div className="text-[11px] text-slate-400">{t('Total', 'Total')} {formatCurrencyAr(c.kept)}{c.paid - c.refunded > 0 ? ` · ${t('déjà payé', 'already paid')} ${formatCurrencyAr(c.paid - c.refunded)}` : ''}</div>
                      </div>
                      <div className="text-sm font-bold text-white">{formatCurrencyAr(c.balance)}</div>
                      <button type="button" onClick={() => paySale(c.no, c.balance)} data-pos-pay-sale className="min-h-[44px] px-3 rounded-lg border border-emerald-500 text-emerald-100 text-xs font-bold cursor-pointer">{t('Solder', 'Settle')}</button>
                    </li>
                  ))}
                </ul>
                <div className="space-y-2">
                  <label className="block"><span className="text-xs text-slate-300">{t('Montant versé (vide = tout)', 'Amount paid (empty = all)')}</span>
                    <input value={groupDigits(amount)} onChange={e => setAmount(ungroupDigits(e.target.value))} inputMode="numeric" placeholder={groupDigits(String(d.owed))} data-pos-debt-amount className={field} /></label>
                  {methodsOn && (
                    <div role="group" aria-label={t('Moyen de paiement', 'Payment method')} className="grid grid-cols-3 gap-1">
                      {(['cash', 'mobile', 'card'] as PayMethod[]).map(m => (
                        <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)} data-pos-debt-method={m}
                          className={`min-h-[44px] rounded-lg border text-xs font-bold cursor-pointer ${method === m ? 'bg-emerald-600 border-emerald-500 text-white' : 'border-slate-600 text-slate-200'}`}>{t(PAY_LABEL[m].fr, PAY_LABEL[m].en)}</button>
                      ))}
                    </div>
                  )}
                  {methodsOn && method !== 'cash' && (
                    <input value={ref} maxLength={PAY_REF_MAX} onChange={e => setRef(e.target.value)} placeholder={t('Référence (facultatif)', 'Reference (optional)')} aria-label={t('Référence', 'Reference')} data-pos-debt-ref className={field} />
                  )}
                  <button type="button" onClick={() => payClient(d.client_id, d.owed)} data-pos-pay-client className="w-full min-h-[48px] rounded-xl bg-emerald-600 text-white text-sm font-bold cursor-pointer">{t('Encaisser', 'Collect')}</button>
                  <p className="text-[11px] text-slate-400">{t('Un montant partiel solde d\'abord la vente la plus ancienne.', 'A partial amount settles the oldest sale first.')}</p>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
