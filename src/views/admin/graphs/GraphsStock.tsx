// Cartes « Stock » de la page Graphiques : valeur du stock dans le temps, produits les plus sortis, valeur par catégorie, fournisseurs, achats les plus chers, et (Caisse C5) ventes par jour, produits les plus vendus, produits qui ne se vendent pas, marge des ventes.
// Mêmes calculs que Stockage > Tableau de bord et Analyses (src/utils/stock.ts, purchasing.ts) ; les cartes de ventes lisent la Caisse (utils/posStats.ts, lecture seule, rien n'est écrit) ; la période est celle de toute la page. Un seul stockage à la fois (jamais mélangés). Responsable seulement.
import React, { useMemo, useState } from 'react';
import { db } from '../../../db/store';
import { formatCurrencyAr } from '../../../utils/formatUtils';
import { supplierRanking, topPurchased } from '../../../utils/purchasing';
import { mergedScope } from '../../../utils/stockLink';
import { ALL_SPACES, categoryKey, inSpace, stockRows, topUsed, valueByMonth } from '../../../utils/stock';
import { BarChart, LineChart, RankBars, compactNumber } from '../../../components/charts/Charts';
import { monthTitle } from '../../../utils/chartData';
import { GraphCard, GraphToggle } from './GraphCard';
import { listSales } from '../../../utils/pos';
import { fmtDay } from '../../../utils/posSales';
import { upGain, lossSummary, marginSummary, productResults, profitSummary, salesPerDay, soldProducts, storageTotals, sumDays, topMargin, topSold, unsoldProducts } from '../../../utils/posStats';
import { StorageTotalsTable } from '../../../components/StorageTotalsTable';

const num = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
interface Props { range: { start: string; end: string }; today: string; lang: 'fr' | 'en'; spaceId: string; /** Stockages reliés (liste à cocher) : un seul résultat, produits de même nom fusionnés. Absent = `spaceId`. */ spaceIds?: string[] | null; show: (id: string) => boolean }

export const GraphsStock: React.FC<Props> = ({ range, today, lang, spaceId, spaceIds, show }) => {
  const t = (fr: string, en: string) => (lang === 'en' ? en : fr);
  const linked = spaceIds !== undefined; // liste à cocher : produits de même nom fusionnés (pas de doublon)
  const scoped = linked ? mergedScope(db.getProducts(), db.getStockMoves(), spaceIds) : { ...inSpace(db.getProducts(), db.getStockMoves(), spaceId), merged: new Set<string>() };
  const { products, moves, merged } = scoped;
  const many = linked ? (spaceIds === null || spaceIds.length > 1) : spaceId === ALL_SPACES;
  const end = range.end > today ? today : range.end; // pas de futur : les jours qui ne sont pas arrivés n'ont rien
  const months = useMemo(() => valueByMonth(products, moves, today, 12), [products, moves, today]);
  const used = useMemo(() => topUsed(products, moves, range.start, end, 5), [products, moves, range.start, end]);
  const suppliers = useMemo(() => supplierRanking(db.getSuppliers(), db.getPurchases(), moves, range.start, end, today).slice(0, 5), [moves, range.start, end, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const bought = useMemo(() => topPurchased(products, moves, range.start, end, 5), [products, moves, range.start, end]);
  const byCategory = useMemo(() => {
    const map = new Map<string, { name: string; value: number; n: number }>();
    for (const r of stockRows(products, moves)) {
      const key = categoryKey(r.product.category) || '__none__';
      const cur = map.get(key) || { name: r.product.category.trim() || t('Sans catégorie', 'No category'), value: 0, n: 0 };
      cur.value += r.value; cur.n += 1; map.set(key, cur);
    }
    return [...map.entries()].map(([key, v]) => ({ key, ...v })).filter(x => x.value > 0).sort((a, b) => b.value - a.value).slice(0, 8);
  }, [products, moves]); // eslint-disable-line react-hooks/exhaustive-deps
  const ar = (n: number) => formatCurrencyAr(n);
  // Caisse C5 : ventes (lecture seule). Par jour = l'argent de la caisse ; par produit = les ventes reconstruites ; les deux donnent le même total (check:pos-stats).
  const [salesSpan, setSalesSpan] = useState<'7' | '30'>('7');
  const days = useMemo(() => salesPerDay(db.getCashNet(), today, salesSpan === '7' ? 7 : 30), [today, salesSpan, moves]); // eslint-disable-line react-hooks/exhaustive-deps
  const daysTotal = sumDays(days);
  const sold = useMemo(() => soldProducts(listSales(linked ? moves : db.getStockMoves()), products, range.start, end), [products, moves, range.start, end]); // eslint-disable-line react-hooks/exhaustive-deps
  const topSellers = topSold(sold, 5);
  const unsold = useMemo(() => unsoldProducts(stockRows(products, moves), sold, 5), [products, moves, sold]);
  const margin = marginSummary(sold);
  const bestMargin = topMargin(sold, 5);
  // Bénéfice et pertes (lecture seule) : pertes = ajustements négatifs + sorties qui ne sont pas des ventes, au prix d'achat actuel ; net = marge − pertes.
  const loss = useMemo(() => lossSummary(moves, products, range.start, end), [moves, products, range.start, end]);
  const profit = profitSummary(margin, loss);
  const upSum = useMemo(() => upGain(listSales(db.getStockMoves()), range.start, end), [moves, range.start, end]); // eslint-disable-line react-hooks/exhaustive-deps
  const results = useMemo(() => productResults(sold, loss, stockRows(products, moves)), [sold, loss, products, moves]);
  const spaces = db.getStockSpaces();
  const spaceName = (id: string) => spaces.find(sp => sp.id === id)?.name ?? '';
  const totals = storageTotals(db.getProducts(), db.getStockMoves(), spaces); // « Par stockage » montre toujours tous les stockages, quel que soit le choix du haut
  const scope = linked ? (spaceIds === null ? t('Tous les stockages ensemble, sans doublon.', 'All storages together, no duplicates.') : t('Stockages choisis ensemble, sans doublon.', 'Chosen storages together, no duplicates.')) : spaceId === ALL_SPACES ? t('Tous les stockages ensemble.', 'All storages together.') : t('Stockage choisi seulement.', 'Chosen storage only.');
  const salesNone = t('Aucune vente sur cette période.', 'No sales in this period.');
  const none = (fr: string, en: string) => <div className="text-sm text-slate-400">{t(fr, en)}</div>;
  return (
    <>
      {show('stockvalue') && (
        <GraphCard id="stockvalue" title={t('Valeur du stock dans le temps', 'Stock value over time')} note={`${t('Les 12 derniers mois, avec les prix d\'achat actuels.', 'The last 12 months, using current purchase prices.')} ${scope}`}>
          <LineChart values={months.values} labels={months.labels} fullLabels={months.keys.map(k => monthTitle(k, lang))} format={v => ar(v)} ariaLabel={t('Valeur du stock à la fin de chaque mois', 'Stock value at the end of each month')} emptyText={t('Pas encore de stock.', 'No stock yet.')} lang={lang} />
        </GraphCard>
      )}
      {show('stockused') && (
        <GraphCard id="stockused" title={t('Produits les plus sortis', 'Most used products')}>
          {used.length === 0 ? none('Aucune sortie sur cette période.', 'No exits in this period.') : (
            <RankBars lang={lang} ariaLabel={t('Produits les plus utilisés', 'Most used products')} barClass="bg-sky-500" items={used.map(u => ({ key: u.product.id, label: u.product.name, value: u.used, valueText: `${num(u.used)} ${u.product.unit}` }))} />
          )}
        </GraphCard>
      )}
      {show('stockcat') && (
        <GraphCard id="stockcat" title={t('Valeur du stock par catégorie', 'Stock value by category')} note={`${t('Aujourd\'hui : quantité × prix d\'achat, par catégorie.', 'Today: quantity × purchase price, by category.')} ${scope}`}>
          {byCategory.length === 0 ? none('Pas encore de stock en valeur.', 'No stock value yet.') : (
            <RankBars lang={lang} ariaLabel={t('Valeur du stock par catégorie', 'Stock value by category')} barClass="bg-emerald-500"
              items={byCategory.map(x => ({ key: x.key, label: x.name, value: x.value, valueText: `${compactNumber(x.value)} Ar · ${t(`${x.n} produit${x.n > 1 ? 's' : ''}`, `${x.n} product${x.n > 1 ? 's' : ''}`)}` }))} />
          )}
        </GraphCard>
      )}
      {show('suppliers') && (
        <GraphCard id="suppliers" title={t('Fournisseurs', 'Suppliers')} note={t('Valeur reçue des bons (quantité reçue × prix convenu), du plus gros fournisseur au plus petit.', 'Value received from orders (received quantity × agreed price), biggest supplier first.')}>
          {suppliers.length === 0 ? none('Aucun bon de commande commandé sur cette période.', 'No purchase order placed in this period.') : (
            <RankBars lang={lang} ariaLabel={t('Fournisseurs classés par valeur reçue', 'Suppliers ranked by value received')} barClass="bg-amber-500"
              items={suppliers.map(x => ({ key: x.supplier.id, label: x.supplier.name, value: x.spentAr, valueText: `${compactNumber(x.spentAr)} Ar · ${t(`${x.orders} bon${x.orders > 1 ? 's' : ''}`, `${x.orders} order${x.orders > 1 ? 's' : ''}`)}${x.late > 0 ? ` · ${t(`${x.late} en retard`, `${x.late} late`)}` : ''}` }))} />
          )}
        </GraphCard>
      )}
      {show('bought') && (
        <GraphCard id="bought" title={t('Produits achetés le plus cher', 'Most expensive purchases')} note={t('Dépense totale par produit (entrées avec un prix), prix moyen et dernier prix payé par unité.', 'Total spent per product (entries with a price), average and last price paid per unit.')}>
          {bought.length === 0 ? none('Aucune entrée avec un prix payé sur cette période.', 'No stock entry with a price paid in this period.') : (
            <RankBars lang={lang} ariaLabel={t('Produits achetés le plus cher', 'Most expensive purchases')} barClass="bg-rose-500"
              items={bought.map(x => ({ key: x.product.id, label: x.product.name, value: x.spentAr, valueText: `${compactNumber(x.spentAr)} Ar · ${t('moy.', 'avg')} ${compactNumber(x.avgUnitCost)} · ${t('dernier', 'last')} ${compactNumber(x.lastUnitCost)}` }))} />
          )}
        </GraphCard>
      )}
      {show('salesperday') && (
        <GraphCard id="salesperday" title={t('Ventes par jour', 'Sales per day')} right={<GraphToggle label={t('Nombre de jours', 'Number of days')} value={salesSpan} onChange={v => setSalesSpan(v === '30' ? '30' : '7')} options={[['7', t('7 jours', '7 days')], ['30', t('30 jours', '30 days')]]} />}
          note={t('Argent des ventes moins argent rendu, jour par jour, jusqu\'à aujourd\'hui (comme la clôture du jour). Tous les stockages.', 'Money from sales minus money given back, day by day, up to today (like the daily closing). All storages.')}>
          {daysTotal.sales === 0 && daysTotal.returns === 0 ? none('Aucune vente sur ces jours.', 'No sales in these days.') : (
            <>
              <BarChart values={days.map(d => d.net)} labels={days.map(d => d.date.slice(8))} fullLabels={days.map(d => fmtDay(d.date))} format={v => ar(v)} lang={lang} ariaLabel={t('Ventes nettes de chaque jour', 'Net sales of each day')} />
              <div className="text-xs text-slate-400">{t(`${daysTotal.sales} vente${daysTotal.sales > 1 ? 's' : ''} · ${ar(daysTotal.total)} reçu · ${ar(daysTotal.returns)} rendu`, `${daysTotal.sales} sale${daysTotal.sales > 1 ? 's' : ''} · ${ar(daysTotal.total)} received · ${ar(daysTotal.returns)} given back`)}</div>
            </>
          )}
        </GraphCard>
      )}
      {show('topsold') && (
        <GraphCard id="topsold" title={t('Produits les plus vendus', 'Best-selling products')} note={`${t('Argent net vendu par produit sur la période de la page, retours déduits.', 'Net money sold per product in the page period, returns removed.')} ${scope}`}>
          {topSellers.length === 0 ? none('Aucune vente sur cette période.', 'No sales in this period.') : (
            <RankBars lang={lang} ariaLabel={t('Produits les plus vendus', 'Best-selling products')} barClass="bg-emerald-500" items={topSellers.map(x => ({ key: x.product.id, label: x.product.name, value: x.amount, valueText: `${compactNumber(x.amount)} Ar · ${num(x.qty)} ${x.product.unit}` }))} />
          )}
        </GraphCard>
      )}
      {show('unsold') && (
        <GraphCard id="unsold" title={t('Produits qui ne se vendent pas', 'Products that do not sell')} note={`${t('En stock mais aucune vente sur la période de la page ; les plus chers en stock d\'abord (argent immobilisé).', 'In stock but no sale in the page period; the most expensive in stock first (money tied up).')} ${scope}`}>
          {sold.length === 0 ? none('Aucune vente sur cette période.', 'No sales in this period.') : unsold.length === 0 ? none('Tout ce qui est en stock s\'est vendu sur cette période.', 'Everything in stock has sold in this period.') : (
            <RankBars lang={lang} ariaLabel={t('Produits en stock sans vente', 'Products in stock with no sale')} barClass="bg-amber-500" items={unsold.map(x => ({ key: x.product.id, label: x.product.name, value: x.value, valueText: `${compactNumber(x.value)} Ar · ${num(x.qty)} ${x.product.unit}` }))} />
          )}
        </GraphCard>
      )}
      {show('salesmargin') && (
        <GraphCard id="salesmargin" title={t('Marge des ventes', 'Sales margin')}
          note={`${[t('Vente − achat sur les produits vendus (prix d\'achat actuel), retours déduits.', 'Sale − purchase on the products sold (current purchase price), returns removed.'), margin.withoutCost > 0 ? t(`${margin.withoutCost} produit${margin.withoutCost > 1 ? 's' : ''} sans prix d'achat non compté${margin.withoutCost > 1 ? 's' : ''} (${ar(margin.withoutCostAmount)} vendus).`, `${margin.withoutCost} product${margin.withoutCost > 1 ? 's' : ''} without purchase price not counted (${ar(margin.withoutCostAmount)} sold).`) : ''].filter(Boolean).join(' ')} ${scope}`}>
          {sold.length === 0 ? none('Aucune vente sur cette période.', 'No sales in this period.') : bestMargin.length === 0 ? none('Aucun produit vendu n\'a de prix d\'achat : la marge ne peut pas être calculée.', 'No product sold has a purchase price: the margin cannot be computed.') : (
            <>
              <div className="grid grid-cols-3 gap-2 text-center">
                {([[t('Vendu', 'Sold'), ar(margin.amount)], [t('Achat', 'Purchase'), ar(margin.cost)], [t('Marge', 'Margin'), `${ar(margin.margin)}${margin.pct !== null ? ` · ${String(margin.pct).replace('.', ',')} %` : ''}`]] as [string, string][]).map(([k, v]) => (
                  <div key={k} className="rounded-lg border border-slate-700 bg-slate-900/60 p-2 min-w-0"><div className="text-[11px] text-slate-400">{k}</div><div className="text-xs sm:text-sm font-bold text-white break-words">{v}</div></div>
                ))}
              </div>
              <RankBars lang={lang} ariaLabel={t('Meilleures marges par produit', 'Best margins by product')} barClass="bg-sky-500" items={bestMargin.map(x => ({ key: x.product.id, label: x.product.name, value: x.margin as number, valueText: `${compactNumber(x.margin as number)} Ar` }))} />
            </>
          )}
        </GraphCard>
      )}
      {show('storagevalue') && (
        <GraphCard id="storagevalue" title={t('Valeur par stockage', 'Value by storage')} note={t('Aujourd\'hui, tous les stockages : valeur au prix d\'achat, au prix de vente, et bénéfice possible si tout se vend.', 'Today, all storages: value at purchase price, at sale price, and the possible profit if everything sells.')}>
          {totals.every(x => x.products === 0) ? none('Pas encore de produit.', 'No products yet.') : <StorageTotalsTable totals={totals} lang={lang} />}
        </GraphCard>
      )}
      {show('profitloss') && (
        <GraphCard id="profitloss" title={t('Bénéfice et pertes', 'Profit and losses')}
          note={`${t('Marge des ventes moins pertes (ajustements négatifs et sorties qui ne sont pas des ventes), au prix d\'achat actuel. Les sorties du travail ne sont pas des pertes. Les achats (argent dépensé) ne sont PAS soustraits ici : seul le coût des pièces vendues compte, donc rien n\'est compté deux fois. La casse à l\'arrivée est déjà dans le prix par pièce.', 'Sales margin minus losses (negative adjustments and exits that are not sales), at current purchase price. Work exits are not losses.')} ${scope}`}>
          {sold.length === 0 && loss.rows.length === 0 ? none('Aucune vente ni perte sur cette période.', 'No sales or losses in this period.') : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                {([[t('Vendu', 'Sold'), ar(profit.sold), ''], [t('Coût des pièces vendues', 'Cost of pieces sold'), ar(profit.cost), ''], [t('Marge', 'Margin'), ar(profit.margin), ''], [t('Pertes', 'Losses'), ar(profit.loss), profit.loss > 0 ? 'text-rose-300' : ''], [t('Bénéfice net', 'Net profit'), ar(profit.net), profit.net < 0 ? 'text-rose-300' : 'text-emerald-300']] as [string, string, string][]).map(([k, v, tone]) => (
                  <div key={k} className="rounded-lg border border-slate-700 bg-slate-900/60 p-2 min-w-0"><div className="text-[11px] text-slate-400">{k}</div><div className={`text-xs sm:text-sm font-bold break-words ${tone || 'text-white'}`}>{v}</div></div>
                ))}
              </div>
              {upSum > 0 && <div className="text-[12px] text-sky-300">{t(`Gain des hausses : ${ar(upSum)} (payé en plus du prix normal, déjà compté dans Vendu et Marge).`, `Gain from raised prices: ${ar(upSum)} (paid above the normal price, already in Sold and Margin).`)}</div>}
              {profit.withoutCost > 0 && <div className="text-[11px] text-amber-300">{t(`${profit.withoutCost} produit${profit.withoutCost > 1 ? 's' : ''} sans prix d'achat : pas compté${profit.withoutCost > 1 ? 's' : ''} dans le coût.`, `${profit.withoutCost} product${profit.withoutCost > 1 ? 's' : ''} without a purchase price: not counted in the cost.`)}</div>}
              {loss.byReason.length > 0 && <div className="text-[12px] text-slate-300">{t('Pertes par raison', 'Losses by reason')} : {loss.byReason.map(x => `${x.reason} ${ar(x.cost)}`).join(' · ')}</div>}
              {loss.rows.some(r => r.cost !== null) ? (
                <RankBars lang={lang} ariaLabel={t('Pertes par produit', 'Losses by product')} barClass="bg-rose-500" items={loss.rows.filter(r => r.cost !== null).slice(0, 5).map(x => ({ key: x.product.id, label: x.product.name, value: x.cost as number, valueText: `${compactNumber(x.cost as number)} Ar · ${num(x.qty)} ${x.product.unit}` }))} />
              ) : none('Aucune perte sur cette période.', 'No losses in this period.')}
            </>
          )}
        </GraphCard>
      )}
      {show('productresults') && (
        <GraphCard id="productresults" title={t('Résultat par produit', 'Result by product')} note={`${t('Net = marge − pertes, les 10 meilleurs d\'abord. Vendu, perdu et stock restant de chaque produit.', 'Net = margin − losses, the 10 best first. Sold, lost and stock left for each product.')} ${scope}`}>
          {results.length === 0 ? none('Aucune vente ni perte sur cette période.', 'No sales or losses in this period.') : (
            <ul className="space-y-1.5">
              {results.slice(0, 10).map(x => (
                <li key={x.product.id} className="rounded-lg border border-slate-700 bg-slate-900/60 p-2 text-xs" data-product-result>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-white truncate min-w-0 flex-1">{x.product.name}{many && spaces.length > 1 && !merged.has(x.product.id) ? <span className="text-slate-500"> · {spaceName(x.storage)}</span> : null}</span>
                    <span className={`font-bold whitespace-nowrap ${x.net === null ? 'text-slate-400' : x.net < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>{x.net === null ? t('sans prix d\'achat', 'no purchase price') : ar(x.net)}</span>
                  </div>
                  <div className="text-slate-400">{t('vendu', 'sold')} {num(x.qtySold)} {x.product.unit} · {ar(x.amount)} · {t('perdu', 'lost')} {num(x.lossQty)} · {t('reste', 'left')} {num(x.stockQty)}</div>
                </li>
              ))}
            </ul>
          )}
        </GraphCard>
      )}
    </>
  );
};
