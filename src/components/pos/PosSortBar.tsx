// Puces de tri de la grille de la Caisse (C13 / P1) : « Tous » puis Nom, Prix, Quantité ; 1 ou 2 critères au choix.
// Utilisé par : views/admin/PosPage.tsx. Règles (choix, sens, 2 au plus) : utils/posSort.ts. Contrôlé par : npm run check:pos-sort et npm run check:pos-page.
import React from 'react';
import { ArrowDown, ArrowUp, Check } from 'lucide-react';
import { startsDesc, toggleSortKey, type PosSort, type PosSortKey } from '../../utils/posSort';

interface Props { sort: PosSort; onChange: (s: PosSort) => void; t: (fr: string, en: string) => string; hide?: PosSortKey[]; variant?: 'chips' | 'list' } // `hide` : critères non proposés (le vendeur n'a pas les chiffres de vente)

const CHIPS: { key: PosSortKey; fr: string; en: string }[] = [
  { key: 'favorite', fr: 'Favoris', en: 'Favorites' },
  { key: 'name', fr: 'Nom', en: 'Name' },
  { key: 'price', fr: 'Prix', en: 'Price' },
  { key: 'qty', fr: 'Stock', en: 'Stock' },
  { key: 'week', fr: 'Plus vendus 7 j', en: 'Best sellers 7 d' },
  { key: 'month', fr: 'Plus vendus 30 j', en: 'Best sellers 30 d' },
];
const base = 'min-h-[44px] px-3 rounded-xl border text-sm font-bold inline-flex items-center gap-1 cursor-pointer';
const on = 'bg-emerald-600 border-emerald-500 text-white';
const off = 'bg-[#0f1722] border-slate-700 text-slate-200';

const rowBase = 'w-full min-h-[48px] px-3 rounded-2xl border text-sm font-bold flex items-center gap-2 text-left cursor-pointer';

/** Liste claire (feuille « Trier » de la barre du haut) : une ligne par critère, même règle d'appui que les puces. */
const SortList: React.FC<Props> = ({ sort, onChange, t, hide = [] }) => (
  <div role="group" aria-label={t('Trier les produits', 'Sort products')} className="space-y-1.5" data-pos-sort>
    <button type="button" aria-pressed={sort.length === 0} onClick={() => onChange([])} data-pos-sort-all className={`${rowBase} ${sort.length === 0 ? on : off}`}><span className="flex-1">{t('Défaut', 'Default')}</span>{sort.length === 0 && <Check className="w-5 h-5" aria-hidden="true" />}</button>
    {CHIPS.filter(c => !hide.includes(c.key)).map(c => {
      const at = sort.findIndex(x => x.key === c.key);
      const item = at >= 0 ? sort[at] : null;
      return (
        <button key={c.key} type="button" aria-pressed={!!item} onClick={() => onChange(toggleSortKey(sort, c.key))} data-pos-sort-key={c.key} className={`${rowBase} ${item ? on : off}`}>
          <span className="flex-1">{t(c.fr, c.en)}</span>
          {item && sort.length > 1 && <span className="text-[11px] font-extrabold opacity-80" aria-hidden="true">{at + 1}</span>}
          {item && (item.desc ? <ArrowDown className="w-5 h-5" aria-hidden="true" /> : <ArrowUp className="w-5 h-5" aria-hidden="true" />)}
        </button>
      );
    })}
  </div>
);

export const PosSortBar: React.FC<Props> = props => props.variant === 'list' ? <SortList {...props} /> : <SortChips {...props} />;

const SortChips: React.FC<Props> = ({ sort, onChange, t, hide = [] }) => (
  <div role="group" aria-label={t('Trier les produits', 'Sort products')} className="flex flex-wrap items-center gap-2" data-pos-sort>
    <span className="text-xs text-slate-400">{t('Trier', 'Sort')}</span>
    <button type="button" aria-pressed={sort.length === 0} onClick={() => onChange([])} data-pos-sort-all className={`${base} ${sort.length === 0 ? on : off}`}>{t('Tous', 'All')}</button>
    {CHIPS.filter(c => !hide.includes(c.key)).map(c => {
      const at = sort.findIndex(x => x.key === c.key);
      const item = at >= 0 ? sort[at] : null;
      const label = t(c.fr, c.en);
      const dir = item ? (item.desc ? t('décroissant', 'descending') : t('croissant', 'ascending')) : '';
      return (
        <button key={c.key} type="button" aria-pressed={!!item} onClick={() => onChange(toggleSortKey(sort, c.key))} data-pos-sort-key={c.key}
          title={item ? t(`${label} (${dir}) : appuyer pour changer le sens, puis pour retirer`, `${label} (${dir}): press to reverse, then to remove`) : c.key === 'favorite' ? t('Favoris : les produits marqués d\'une étoile d\'abord', 'Favorites: starred products first') : startsDesc(c.key) ? t(`${label} : les plus vendus d\'abord (argent net vendu, retours déduits)`, `${label}: best sellers first (net money sold, returns deducted)`) : t(`Trier par ${label.toLowerCase()}`, `Sort by ${label.toLowerCase()}`)}
          className={`${base} ${item ? on : off}`}>
          {label}
          {item && (item.desc ? <ArrowDown className="w-4 h-4" aria-hidden="true" /> : <ArrowUp className="w-4 h-4" aria-hidden="true" />)}
          {item && sort.length > 1 && <span className="text-[11px] font-extrabold opacity-80" aria-hidden="true">{at + 1}</span>}
        </button>
      );
    })}
  </div>
);
