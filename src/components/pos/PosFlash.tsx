// Caisse : petite animation au milieu de l'écran quand une vente est validée (coche verte qui grossit) ou refusée (croix rouge qui tremble). Dure moins d'une seconde, ne bloque jamais les touches.
// Utilisé par : views/admin/PosPage.tsx, views/PosSellerPage.tsx. Événements : utils/posFeedback.ts. Styles : index.css (pos-flash-*). « Réduire les animations » : l'image reste fixe, sans mouvement.
import React, { useEffect, useSyncExternalStore } from 'react';
import { Check, X } from 'lucide-react';
import { posFlash } from '../../utils/posFeedback';

export const PosFlash: React.FC<{ t: (fr: string, en: string) => string }> = ({ t }) => {
  const ev = useSyncExternalStore(posFlash.subscribe, posFlash.get, () => null);
  useEffect(() => {
    if (!ev) return;
    const id = setTimeout(() => posFlash.clear(), ev.kind === 'ok' ? 950 : 1100);
    return () => clearTimeout(id);
  }, [ev]);
  if (!ev) return null;
  const ok = ev.kind === 'ok';
  return (
    <div key={ev.n} className="fixed inset-0 z-[95] flex items-center justify-center pointer-events-none" aria-hidden="true" data-pos-flash={ev.kind}>
      <div className={ok ? 'pos-flash-ok' : 'pos-flash-fail'} style={{ width: 132, height: 132, borderRadius: 9999, background: ok ? '#16a34a' : '#dc2626', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: ok ? '0 0 0 14px rgba(22,163,74,.25)' : '0 0 0 14px rgba(220,38,38,.25)', color: '#fff' }}>
        {ok ? <Check style={{ width: 78, height: 78 }} strokeWidth={4} /> : <X style={{ width: 78, height: 78 }} strokeWidth={4} />}
      </div>
      <span className="sr-only">{ok ? t('Vente validée', 'Sale confirmed') : t('Vente refusée', 'Sale refused')}</span>
    </div>
  );
};
