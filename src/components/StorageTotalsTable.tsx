// Tableau « Par stockage » : nombre de produits, valeur au prix d'achat, valeur au prix de vente et bénéfice possible de chaque stockage, avec le total général.
// Utilisé par : views/admin/graphs/GraphsStock.tsx (carte « Par stockage ») et views/admin/StockDashboard.tsx (choix « Tous les stockages »). Lecture seule ; chiffres : utils/posStats.ts (storageTotals).
import React from 'react';
import { formatCurrencyAr } from '../utils/formatUtils';
import type { StorageTotal } from '../utils/posStats';

export const StorageTotalsTable: React.FC<{ totals: StorageTotal[]; lang: 'fr' | 'en' }> = ({ totals, lang }) => {
  const t = (fr: string, en: string) => (lang === 'en' ? en : fr);
  const sum = (f: (x: StorageTotal) => number) => totals.reduce((a, x) => a + f(x), 0);
  const all = { products: sum(x => x.products), buy: sum(x => x.buyValue), sell: sum(x => x.sellValue) };
  const row = (key: string, name: string, products: number, buy: number, sell: number, bold = false) => (
    <tr key={key} className={bold ? 'border-t border-slate-600 font-bold text-white' : 'border-t border-slate-800 text-slate-200'}>
      <td className="py-1.5 pr-2 whitespace-nowrap">{name}</td><td className="py-1.5 px-1 text-right">{products}</td>
      <td className="py-1.5 px-1 text-right whitespace-nowrap">{formatCurrencyAr(buy)}</td><td className="py-1.5 px-1 text-right whitespace-nowrap">{formatCurrencyAr(sell)}</td>
      <td className={`py-1.5 pl-1 text-right whitespace-nowrap ${sell - buy < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>{formatCurrencyAr(sell - buy)}</td>
    </tr>
  );
  return (
    <div className="overflow-x-auto" data-storage-totals>
      <table className="w-full text-xs sm:text-sm">
        <thead><tr className="text-[11px] text-slate-400 text-left"><th className="font-normal pr-2">{t('Stockage', 'Storage')}</th><th className="font-normal px-1 text-right">{t('Produits', 'Products')}</th><th className="font-normal px-1 text-right">{t('Achat', 'Purchase')}</th><th className="font-normal px-1 text-right">{t('Vente', 'Sale')}</th><th className="font-normal pl-1 text-right">{t('Bénéfice possible', 'Possible profit')}</th></tr></thead>
        <tbody>
          {totals.map(x => row(x.id, x.name, x.products, x.buyValue, x.sellValue))}
          {totals.length > 1 && row('__total__', t('Total', 'Total'), all.products, all.buy, all.sell, true)}
        </tbody>
      </table>
    </div>
  );
};
