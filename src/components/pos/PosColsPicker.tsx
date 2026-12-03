// Choix du nombre de colonnes de la grille de la Caisse (C10 / P2) : « Auto » puis 2 à 6.
// Utilisé par : views/admin/PosPage.tsx. Règles et stockage (sur l'appareil) : utils/posCols.ts. Contrôlé par : npm run check:pos-cols.
import React from 'react';
import { POS_COLS_CHOICES, type PosCols } from '../../utils/posCols';

interface Props { cols: PosCols; onChange: (c: PosCols) => void; t: (fr: string, en: string) => string }

const base = 'min-h-[44px] min-w-[44px] px-3 rounded-xl border text-sm font-bold inline-flex items-center justify-center cursor-pointer';
const on = 'bg-emerald-600 border-emerald-500 text-white';
const off = 'bg-[#0f1722] border-slate-700 text-slate-200';

export const PosColsPicker: React.FC<Props> = ({ cols, onChange, t }) => (
  <div role="group" aria-label={t('Nombre de colonnes de la grille', 'Number of grid columns')} className="flex flex-wrap items-center gap-2" data-pos-cols>
    <span className="text-xs text-slate-400">{t('Colonnes', 'Columns')}</span>
    {POS_COLS_CHOICES.map(c => (
      <button key={String(c)} type="button" aria-pressed={cols === c} onClick={() => onChange(c)} data-pos-cols-value={String(c)}
        title={c === 'auto' ? t('Auto : 2 colonnes sur téléphone, 3 sur tablette, 4 sur grand écran', 'Auto: 2 columns on a phone, 3 on a tablet, 4 on a large screen') : t(`${c} colonnes sur tous les écrans`, `${c} columns on every screen`)}
        className={`${base} ${cols === c ? on : off}`}>{c === 'auto' ? 'Auto' : c}</button>
    ))}
  </div>
);
