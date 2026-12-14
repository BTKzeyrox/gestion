// Page « Analyse » de l'application plein écran du gestionnaire : la routine de chaque produit (à racheter, stars, en retard, vend rarement), avec son PROPRE rythme de vente.
// Utilisé par : views/GestionApp.tsx (responsable et chef-gestionnaire). Calcul : utils/productRoutine.ts. « Ne plus alerter » (produit saisonnier ou vente rare voulue) est gardé sur l'appareil. Contrôlé par : npm run check:routine, check:gestion-app.
import React, { useEffect, useMemo, useState } from 'react';
import { BellOff, Bell } from 'lucide-react';
import { db } from '../db/store';
import { useApp } from '../context/AppContext';
import { todayMada } from '../utils/stats';
import { formatCurrencyAr } from '../utils/formatUtils';
import { productRoutine, readMuted, toggleMuted, type RoutineRow } from '../utils/productRoutine';

const num = (n: number): string => String(Math.round(n * 100) / 100).replace('.', ',');

export const GestionAnalyse: React.FC = () => {
  const { lang } = useApp();
  const l = lang === 'en' ? 'en' : 'fr';
  const t = (fr: string, en: string) => (l === 'en' ? en : fr);
  const [, force] = useState(0);
  useEffect(() => db.subscribe(() => force(n => n + 1)), []);
  const [muted, setMuted] = useState<Set<string>>(readMuted);
  const today = todayMada();
  const rows = useMemo(() => productRoutine(db.getProducts(), db.getStockMoves(), today), [db.getProducts(), db.getStockMoves(), today]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = rows.filter(r => !muted.has(r.product.id));
  const restock = live.filter(r => r.restock).sort((a, b) => (a.stockDays ?? -1) - (b.stockDays ?? -1));
  const stars = live.filter(r => r.cls === 'star' && !r.restock);
  const late = live.filter(r => r.cls === 'late').sort((a, b) => b.qty * b.product.buy_price_ar - a.qty * a.product.buy_price_ar);
  const rare = live.filter(r => r.cls === 'rare');
  const watch = live.filter(r => r.cls === 'new' || r.cls === 'watch');
  const ignored = rows.filter(r => muted.has(r.product.id));
  const Row: React.FC<{ r: RoutineRow; info: string }> = ({ r, info }) => (
    <li className="flex items-center gap-2 px-3 py-2.5" data-routine-row>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-white truncate">{r.product.name}</div>
        <div className="text-xs text-slate-400">{info}</div>
      </div>
      <div className="text-right shrink-0"><div className="text-sm font-bold text-white tabular-nums">{num(r.qty)} {r.product.unit}</div><div className="text-[11px] text-slate-400">{t('en stock', 'in stock')}</div></div>
      <button type="button" onClick={() => setMuted(toggleMuted(r.product.id))} aria-label={muted.has(r.product.id) ? t('Alerter de nouveau', 'Alert again') : t('Ne plus alerter', 'Stop alerting')} data-routine-mute className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-700 text-slate-300 flex items-center justify-center shrink-0">{muted.has(r.product.id) ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}</button>
    </li>
  );
  const since = (r: RoutineRow) => (r.since === null ? t('jamais vendu', 'never sold') : t(`dernière vente il y a ${r.since} j`, `last sale ${r.since} d ago`));
  const rhythm = (r: RoutineRow) => (r.rhythm ? t(`se vend tous les ~${r.rhythm} j`, `sells every ~${r.rhythm} d`) : t('rythme pas encore connu', 'rhythm not known yet'));
  const Section: React.FC<{ id: string; title: string; help: string; list: RoutineRow[]; info: (r: RoutineRow) => string; tone: string }> = ({ id, title, help, list, info, tone }) => (
    <section className="bg-[#0f1722] border rounded-xl border-slate-700 overflow-hidden" data-routine-section={id}>
      <div className="px-3 py-2 border-b border-slate-700 bg-slate-900/50 flex items-center gap-2">
        <h2 className={`text-sm font-bold ${tone} flex-1`} data-notranslate="">{title}</h2>
        <span className="text-xs font-bold text-white bg-slate-700 rounded-full px-2 py-0.5" data-routine-count>{list.length}</span>
      </div>
      <p className="px-3 pt-2 text-xs text-slate-400">{help}</p>
      {list.length === 0 ? <div className="px-3 py-3 text-sm text-slate-400">{t('Aucun produit.', 'No products.')}</div> : <ul className="divide-y divide-slate-800">{list.slice(0, 30).map(r => <Row key={r.product.id} r={r} info={info(r)} />)}</ul>}
    </section>
  );
  return (
    <div className="max-w-3xl mx-auto px-2 sm:px-3 py-3 space-y-3" data-gestion-analyse>
      <p className="text-xs text-slate-400 px-1">{t('Chaque produit est jugé selon son propre rythme : un produit vendu tous les 2 ou 4 mois n\'est pas « en retard » tant qu\'il reste dans son rythme.', 'Each product is judged by its own pace: a product sold every 2 or 4 months is not “late” while it stays within its pace.')}</p>
      <Section id="restock" tone="text-amber-300" title={t('À racheter', 'To restock')} help={t('Se vend bien et il reste moins de 7 jours de stock (ou épuisé).', 'Sells well and less than 7 days of stock left (or sold out).')} list={restock} info={r => `${rhythm(r)}${r.stockDays !== null ? ` · ${t(`${num(r.stockDays)} j de stock`, `${num(r.stockDays)} d of stock`)}` : ''}`} />
      <Section id="late" tone="text-red-300" title={t('En retard (ne se vend plus)', 'Late (stopped selling)')} help={t('Pas de vente depuis plus de 2 fois son rythme habituel (au moins 30 jours), avec du stock.', 'No sale for over 2× its usual pace (at least 30 days), with stock.')} list={late} info={r => `${since(r)} · ${r.rhythm ? rhythm(r) : t('jamais de rythme', 'no pace')} · ${t('argent bloqué', 'tied up')} ${formatCurrencyAr(Math.max(0, r.qty) * r.product.buy_price_ar)}`} />
      <Section id="stars" tone="text-emerald-300" title={t('Stars (se vendent vite)', 'Stars (sell fast)')} help={t('Une vente au moins toutes les semaines.', 'At least one sale every week.')} list={stars} info={r => `${rhythm(r)} · ${since(r)}`} />
      <Section id="rare" tone="text-sky-300" title={t('Vendent rarement (normal)', 'Sell rarely (normal)')} help={t('Une vente tous les mois ou plus, dans leur rythme : pas d\'alerte.', 'A sale every month or more, within their pace: no alert.')} list={rare} info={r => `${rhythm(r)} · ${since(r)}`} />
      <Section id="watch" tone="text-slate-200" title={t('Nouveaux / à surveiller', 'New / to watch')} help={t('Pas assez de ventes pour juger. Aucune alerte avant 4 mois sans vente.', 'Not enough sales to judge. No alert before 4 months without a sale.')} list={watch} info={r => since(r)} />
      {ignored.length > 0 && <Section id="ignored" tone="text-slate-400" title={t('Alertes coupées', 'Alerts off')} help={t('Touche la cloche pour réactiver.', 'Tap the bell to turn back on.')} list={ignored} info={r => since(r)} />}
    </div>
  );
};
