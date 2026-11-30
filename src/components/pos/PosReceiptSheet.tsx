// Caisse C9 : fenêtre « Ticket » d'une vente (aperçu en texte, Imprimer 58 mm, Imprimer A6, Partager ou copier). Visible seulement si le réglage « Ticket » est allumé.
// Utilisé par : views/admin/PosPage.tsx, components/pos/PosSales.tsx. Règles du ticket : utils/posReceipt.ts ; impression : utils/posPrint.ts (rien n'est envoyé nulle part).
import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Printer, Share2, X } from 'lucide-react';
import { RECEIPT_WIDTH, receiptHtml, receiptText, type Receipt, type ReceiptSize } from '../../utils/posReceipt';
import { printHtml, shareText } from '../../utils/posPrint';
import { showToast } from '../ToastHost';
import { useLockBodyScroll } from '../../utils/useLockBodyScroll';

interface Props { receipt: Receipt; lang: 'fr' | 'en'; onClose: () => void; t: (fr: string, en: string) => string }

export const PosReceiptSheet: React.FC<Props> = ({ receipt, lang, onClose, t }) => {
  useLockBodyScroll(true);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const lines = receiptText(receipt, lang, RECEIPT_WIDTH['58mm']);
  const print = (size: ReceiptSize) => { if (!printHtml(receiptHtml(receipt, size, lang))) showToast(t('Impression impossible ici.', 'Printing is not possible here.'), 'error'); };
  const share = async () => {
    const r = await shareText(`${t('Vente', 'Sale')} ${receipt.no}`, receiptText(receipt, lang, RECEIPT_WIDTH['58mm']).join('\n'));
    if (r === 'copied') showToast(t('Ticket copié', 'Receipt copied'), 'success');
    else if (r === 'failed') showToast(t('Partage impossible.', 'Sharing failed.'), 'error');
  };
  const btn = 'min-h-[48px] px-4 rounded-xl border border-slate-600 text-slate-100 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer';
  return createPortal(
    <div className="fixed inset-0 z-[100] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={t('Ticket de vente', 'Sales receipt')} onClick={onClose} data-pos-receipt>
      <div className="w-full sm:max-w-md bg-[#0f1722] border border-slate-700 rounded-t-2xl sm:rounded-2xl p-4 space-y-3 max-h-[92dvh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-white">{t('Ticket', 'Receipt')} {receipt.no}</h2>
          <button type="button" onClick={onClose} aria-label={t('Fermer', 'Close')} className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-300 cursor-pointer"><X className="w-5 h-5" /></button>
        </div>
        <pre className="bg-white text-black rounded-lg p-3 text-[11px] leading-snug overflow-x-auto font-mono whitespace-pre" data-pos-receipt-preview>{lines.join('\n')}</pre>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => print('58mm')} className={btn} data-pos-print="58mm"><Printer className="w-4 h-4" aria-hidden="true" />{t('Imprimer 58 mm', 'Print 58 mm')}</button>
          <button type="button" onClick={() => print('a6')} className={btn} data-pos-print="a6"><Printer className="w-4 h-4" aria-hidden="true" />{t('Imprimer A6', 'Print A6')}</button>
        </div>
        <button type="button" onClick={share} className={`${btn} w-full`} data-pos-share><Share2 className="w-4 h-4" aria-hidden="true" />{t('Partager ou copier le texte', 'Share or copy the text')}</button>
      </div>
    </div>,
    document.body,
  );
};
