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

/** Choix du NUMÉRO du produit dans sa zone (liste à choisir : le clavier ne s'ouvre pas). « À la fin » = sans numéro. Les numéros vont de 1 à (nombre de produits de la zone + 1), ou plus haut si un produit a déjà un numéro plus grand (200 au plus ici).
 *  Un numéro déjà pris montre son produit (« 2 · Riz local ») : on peut le choisir quand même, à numéro égal le classement se fait par nom ; aucun autre produit n'est changé. */
export const ZoneOrderSelect: React.FC<{ grid: ZoneGrid; zone: string; products: { name?: string; zone_id?: string; zone_order?: number }[]; value: string; onChange: (v: string) => void; t: (fr: string, en: string) => string; className?: string }> = ({ grid, zone, products, value, onChange, t, className }) => {
  if (zonesByNumber(grid).length < 2) return null;
  const here = products.filter(p => zoneFor(grid, p.zone_id) === zoneFor(grid, zone));
  const taken = new Map<number, string[]>();
  for (const p of here) { const n = p.zone_order; if (typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= ORDER_MAX) taken.set(n, [...(taken.get(n) || []), String(p.name || '')]); }
  const top = Math.min(200, Math.max(here.length + 1, ...Array.from(taken.keys())));
  const nums = Array.from({ length: top }, (_, i) => i + 1);
  return (
    <label className="block text-xs text-slate-400" data-zone-order-select>
      {t('N° dans la zone', 'No. in the zone')}
      <select value={value} onChange={e => onChange(e.target.value)} className={className || 'w-full min-h-[44px] rounded-lg border border-slate-700 bg-slate-900/60 px-3 text-sm text-white mt-1'}>
        <option value="">{t('À la fin', 'At the end')}</option>
        {nums.map(n => { const who = taken.get(n); return <option key={n} value={String(n)}>{who ? `${n} · ${who[0]}${who.length > 1 ? ` +${who.length - 1}` : ''}` : n}</option>; })}
      </select>
    </label>
  );
};
