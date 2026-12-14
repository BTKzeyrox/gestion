// Choix de la zone d'un produit (plan de zones). Caché quand il n'y a qu'« Accueil » : rien à choisir. Valeur vide = « Accueil ».
// Utilisé par : views/admin/StockTab.tsx et components/pos/PosSellerAddProduct.tsx. Contrôlé par : npm run check:zone-plan.
import React from 'react';
import { HOME_ID, ORDER_MAX, zoneFor, zonesByNumber, type ZoneGrid } from '../utils/zonePlan';

export const ZonePicker: React.FC<{ grid: ZoneGrid; value: string; onChange: (zoneId: string) => void; t: (fr: string, en: string) => string; className?: string }> = ({ grid, value, onChange, t, className }) => {
  const zones = zonesByNumber(grid); // par numéro de zone (les numérotées d'abord), puis l'ordre du plan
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

/** Numéro du produit DANS sa zone : 1 = en premier, 2 = en deuxième… Vide = après les produits numérotés (par nom). Caché comme le choix de zone : seulement s'il y a au moins deux zones. Le texte est vérifié à l'enregistrement. */
export const ZoneOrderField: React.FC<{ grid: ZoneGrid; value: string; onChange: (v: string) => void; t: (fr: string, en: string) => string; className?: string }> = ({ grid, value, onChange, t, className }) => {
  if (zonesByNumber(grid).length < 2) return null;
  return (
    <label className="block text-xs text-slate-400" data-zone-order>
      {t('Ordre dans la zone', 'Order in the zone')}
      <input type="number" inputMode="numeric" min={1} max={ORDER_MAX} step={1} value={value} onChange={e => onChange(e.target.value)} placeholder={t('1 = en premier (vide = après)', '1 = first (empty = after)')}
        className={className || 'w-full min-h-[44px] rounded-lg border border-slate-700 bg-slate-900/60 px-3 text-sm text-white mt-1'} />
    </label>
  );
};
