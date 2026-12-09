// Caisse : pavé de chiffres de l'écran « Encaisser » (à droite). Il remplit le champ choisi ; le clavier du téléphone ne s'ouvre pas.
// Utilisé par : PosPaySheet. Les touches gardent le focus où il est (onMouseDown/onPointerDown annulés) : jamais de clavier qui monte.
import React from 'react';
import { Delete } from 'lucide-react';

interface Props { onKey: (k: string) => void; t: (fr: string, en: string) => string }
const KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '00'];

export const PosNumPad: React.FC<Props> = ({ onKey, t }) => (
  <div role="group" aria-label={t('Pavé de chiffres', 'Number pad')} data-pos-pad className="grid grid-cols-3 gap-2 select-none">
    {KEYS.map(k => (
      <button key={k} type="button" data-pos-pad-key={k} onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => onKey(k)}
        className="min-h-[56px] rounded-xl border border-slate-600 bg-slate-800/60 text-xl font-bold text-white active:scale-95">{k}</button>
    ))}
    <button type="button" data-pos-pad-key="back" aria-label={t('Effacer le dernier chiffre', 'Delete last digit')} onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => onKey('back')}
      className="min-h-[56px] rounded-xl border border-slate-600 bg-slate-800/60 text-white flex items-center justify-center active:scale-95"><Delete className="w-6 h-6" aria-hidden="true" /></button>
    <button type="button" data-pos-pad-key="clear" onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()} onClick={() => onKey('clear')}
      className="col-span-3 min-h-[48px] rounded-xl border border-slate-600 text-sm font-semibold text-slate-200 active:scale-95">{t('Tout effacer', 'Clear all')}</button>
  </div>
);
