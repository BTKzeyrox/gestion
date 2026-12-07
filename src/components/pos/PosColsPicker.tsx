// Choix du nombre de colonnes de la grille de la Caisse (C13 / P2) : « Auto » puis 2 à 20, dans une liste (20 boutons ne tiendraient pas sur une ligne).
// Utilisé par : views/admin/PosPage.tsx, views/PosSellerPage.tsx. Règles et stockage (sur l'appareil) : utils/posCols.ts. Contrôlé par : npm run check:pos-cols.
import React from 'react';
import { POS_COLS_CHOICES, cleanPosCols, type PosCols } from '../../utils/posCols';

interface Props { cols: PosCols; onChange: (c: PosCols) => void; t: (fr: string, en: string) => string }

export const PosColsPicker: React.FC<Props> = ({ cols, onChange, t }) => (
  <label className="flex items-center gap-2" data-pos-cols>
    <span className="text-xs text-slate-400">{t('Colonnes', 'Columns')}</span>
    <select value={String(cols)} onChange={e => onChange(cleanPosCols(e.target.value))} data-pos-cols-select aria-label={t('Nombre de colonnes de la grille', 'Number of grid columns')}
      title={t('Auto : 2 colonnes sur téléphone, 3 sur tablette, 4 sur grand écran. Un nombre : exactement ce nombre, sur tous les écrans (jusqu\'à 20).', 'Auto: 2 columns on a phone, 3 on a tablet, 4 on a large screen. A number: exactly that many on every screen (up to 20).')}
      className="min-h-[44px] rounded-xl border border-slate-600 bg-[#0f1722] text-white text-sm font-bold px-3 cursor-pointer">
      {POS_COLS_CHOICES.map(c => <option key={String(c)} value={String(c)}>{c === 'auto' ? 'Auto' : c}</option>)}
    </select>
  </label>
);
