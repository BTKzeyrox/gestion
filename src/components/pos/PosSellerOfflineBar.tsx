// Bandeau de la Caisse du vendeur HORS LIGNE (C14) : « Hors ligne », « N ventes en attente » (bouton « Envoyer maintenant ») et « À revoir » (ventes que le serveur a refusées : renvoyer, copier le reçu, supprimer).
// Utilisé par : views/PosSellerPage.tsx. Règles : utils/posSellerOffline.ts. Contrôlé par : npm run check:pos-seller. FR/EN avec t(fr, en). N'affiche RIEN quand tout va bien (en ligne, rien en attente, rien à revoir).
import React from 'react';
import { AlertTriangle, CloudOff, RefreshCw } from 'lucide-react';
import { formatCurrencyAr } from '../../utils/formatUtils';
import { madaDate, madaTime, reviewReason, type PendingSale, type ReviewSale } from '../../utils/posSellerOffline';

type T = (fr: string, en: string) => string;
const stamp = (at: string, _t: T): string => { const d = madaDate(at).split('-'); return `${d[2]}/${d[1]} ${madaTime(at)}`; };

export interface PosSellerOfflineBarProps {
  down: boolean; // réseau coupé (ou serveur injoignable)
  cachedAt: string; // « liste des produits du … » quand la liste vient de l'appareil ('' sinon)
  pending: PendingSale[]; review: ReviewSale[]; flushing: boolean; days: (s: PendingSale) => number;
  names: (s: PendingSale) => string[];
  onSend: () => void; onRetry: (id: string) => void; onDrop: (id: string) => void; onShare: (s: PendingSale) => void;
  t: T;
}

export const PosSellerOfflineBar: React.FC<PosSellerOfflineBarProps> = ({ down, cachedAt, pending, review, flushing, days, names, onSend, onRetry, onDrop, onShare, t }) => {
  if (!down && !pending.length && !review.length) return null;
  const sum = pending.reduce((a, s) => a + s.total, 0);
  const old = pending.filter(s => days(s) <= 1).length;
  return (
    <section className="space-y-2" data-pos-offline-bar>
      {(down || pending.length > 0) && (
        <div role="status" className="bg-amber-900/25 border border-amber-500/60 rounded-xl p-3 text-sm text-amber-100 space-y-2" data-pos-offline-status>
          <div className="flex items-start gap-2">
            <CloudOff className="w-5 h-5 shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
            <div className="flex-1 min-w-0">
              {down && <p><b>{t('Hors ligne.', 'Offline.')}</b> {t('Continuez à vendre : les ventes sont gardées sur cet appareil et partent toutes seules au retour du réseau.', 'Keep selling: sales are kept on this device and sent automatically when the network is back.')}</p>}
              {down && cachedAt && <p className="text-xs text-amber-200/80">{t(`Liste des produits et stock du ${stamp(cachedAt, t)} (estimation).`, `Product list and stock from ${stamp(cachedAt, t)} (estimate).`)}</p>}
              {pending.length > 0 && <p data-pos-offline-count><b>{pending.length}</b> {pending.length > 1 ? t('ventes en attente d\'envoi', 'sales waiting to be sent') : t('vente en attente d\'envoi', 'sale waiting to be sent')} · {formatCurrencyAr(sum)}</p>}
              {old > 0 && <p className="text-xs text-red-200">{t('Attention : une vente passera dans « À revoir » dans moins de 2 jours si elle n\'est pas envoyée (7 jours au plus).', 'Warning: a sale will move to “To review” in under 2 days if it is not sent (7 days at most).')}</p>}
            </div>
            {pending.length > 0 && <button type="button" onClick={onSend} disabled={flushing} data-pos-offline-send className="shrink-0 min-h-[44px] px-3 rounded-lg border border-amber-400 text-amber-50 text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-50"><RefreshCw className={`w-4 h-4 ${flushing ? 'animate-spin' : ''}`} aria-hidden="true" />{flushing ? t('Envoi…', 'Sending…') : t('Envoyer maintenant', 'Send now')}</button>}
          </div>
        </div>
      )}
      {review.length > 0 && (
        <div role="alert" className="bg-red-900/25 border border-red-500/70 rounded-xl p-3 space-y-2" data-pos-review>
          <p className="text-sm text-red-100 flex items-center gap-2"><AlertTriangle className="w-5 h-5 shrink-0 text-red-300" aria-hidden="true" /><b>{review.length}</b> {review.length > 1 ? t('ventes à revoir', 'sales to review') : t('vente à revoir', 'sale to review')} <span className="text-xs text-red-200/80">{t('(non enregistrées par le serveur : rien n\'est supprimé)', '(not saved by the server: nothing is deleted)')}</span></p>
          <ul className="space-y-2">
            {review.map(r => (
              <li key={r.sale_id} className="bg-black/20 border border-red-500/40 rounded-lg p-2" data-pos-review-item={r.no}>
                <div className="flex items-center gap-2 text-sm text-white"><b>{r.no}</b><span className="text-xs text-slate-300">{stamp(r.at, t)}</span><span className="ml-auto font-bold">{formatCurrencyAr(r.total)}</span></div>
                <div className="text-[11px] text-slate-300 mt-0.5">{r.lines.map(x => `${Math.round(x.qty * 100) / 100} × ${x.name}`).join(' · ')}</div>
                <p className="text-xs text-red-200 mt-1">{reviewReason(r, names(r), t)}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {r.code !== 'old' && r.code !== 'bad_id' && <button type="button" onClick={() => onRetry(r.sale_id)} data-pos-review-retry className="min-h-[44px] px-3 rounded-lg border border-sky-400 text-sky-100 text-sm font-bold">{t('Renvoyer', 'Send again')}</button>}
                  <button type="button" onClick={() => onShare(r)} data-pos-review-copy className="min-h-[44px] px-3 rounded-lg border border-slate-500 text-slate-100 text-sm font-bold">{t('Copier le reçu', 'Copy receipt')}</button>
                  <button type="button" onClick={() => onDrop(r.sale_id)} data-pos-review-drop className="min-h-[44px] px-3 rounded-lg border border-red-400 text-red-100 text-sm font-bold">{t('Supprimer', 'Delete')}</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};
