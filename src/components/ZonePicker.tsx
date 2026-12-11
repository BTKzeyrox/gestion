// Choix de la zone d'un produit (plan de zones). Caché quand il n'y a qu'« Accueil » : rien à choisir. Valeur vide = « Accueil ».
// Utilisé par : views/admin/StockTab.tsx et components/pos/PosSellerAddProduct.tsx. Contrôlé par : npm run check:zone-plan.
import React from 'react';
import { HOME_ID, zoneFor, zonesInOrder, type ZoneGrid } from '../utils/zonePlan';

export const ZonePicker: React.FC<{ grid: ZoneGrid; value: string; onChange: (zoneId: string) => void; t: (fr: string, en: string) => string; className?: string }> = ({ grid, value, onChange, t, className }) => {
  const zones = zonesInOrder(grid);
  if (zones.length < 2) return null;
  const current = zoneFor(grid, value);
  return (
    <label className="block text-xs text-slate-400" data-zone-picker>
      {t('Zone', 'Zone')}
      <select value={current} onChange={e => onChange(e.target.value === HOME_ID ? '' : e.target.value)} className={className || 'w-full min-h-[44px] rounded-lg border border-slate-700 bg-slate-900/60 px-3 text-sm text-white mt-1'}>
        {zones.map(z => <option key={z.id} value={z.id}>{z.name}{z.status === 'blocked' ? ` (${t('bloquée', 'blocked')})` : ''}</option>)}
      </select>
    </label>
  );
};
