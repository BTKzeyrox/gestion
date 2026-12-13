// Barre des noms de zones de la Caisse du vendeur : « Favoris », puis chaque zone (ordre du plan). Un toucher ouvre la zone. Une zone bloquée est marquée d'un cadenas.
// N'est plus affichée (BTK, 2026-12-13) : elle doublait le bouton « Favoris » du header et montrait les numéros de zones. On navigue en glissant, en pinçant, ou avec « Vue plan » (header). Gardée au cas où. Règles : utils/zoneView.ts. Contrôlé par : npm run check:zone-plan.
import React from 'react';
import { Lock, Star } from 'lucide-react';
import type { ViewItem } from '../../utils/zoneView';

const base = 'shrink-0 min-h-[44px] px-3 rounded-xl border text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer';
const on = 'bg-emerald-600 border-emerald-500 text-white';
const off = 'bg-[#0f1722] border-slate-700 text-slate-200';

export const PosZoneBar: React.FC<{ items: ViewItem[]; value: string; onChange: (id: string) => void; t: (fr: string, en: string) => string }> = ({ items, value, onChange, t }) => (
  <nav aria-label={t('Zones', 'Zones')} data-pos-zone-bar className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
    {items.map(i => (
      <button key={i.id} type="button" aria-pressed={i.id === value} onClick={() => onChange(i.id)} data-pos-zone={i.id} className={`${base} ${i.id === value ? on : off} ${i.blocked ? 'opacity-70' : ''}`}>
        {i.kind === 'fav' && <Star className="w-4 h-4" aria-hidden="true" />}
        <span className="max-w-[10rem] truncate">{i.name}</span>
        {i.blocked && <Lock className="w-3.5 h-3.5" aria-label={t('bloquée', 'blocked')} />}
      </button>
    ))}
  </nav>
);
