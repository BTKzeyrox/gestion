// Caisse du vendeur : petit bouton haut-parleur pour couper ou remettre les sons (touches, vente validée, vente refusée) sur CET appareil. Allumé au départ ; retenu dans localStorage (avec try/catch).
// Utilisé par : views/PosSellerPage.tsx (barre de la calculatrice). Le son lui-même : utils/posSound.ts. L'admin, lui, suit le réglage « Son de validation ».
import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { setPosSound } from '../../utils/posSound';

const KEY = 'delta_pos_sound_local';
export const readLocalSound = (): boolean => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } };

export const PosSoundToggle: React.FC<{ t: (fr: string, en: string) => string }> = ({ t }) => {
  const [on, setOn] = useState<boolean>(readLocalSound);
  useEffect(() => { setPosSound(on); }, [on]);
  const flip = () => { const n = !on; setOn(n); try { localStorage.setItem(KEY, n ? '1' : '0'); } catch { /* pas retenu */ } };
  return (
    <button type="button" onClick={flip} aria-pressed={on} aria-label={on ? t('Couper les sons', 'Mute sounds') : t('Remettre les sons', 'Turn sounds on')} title={on ? t('Sons allumés', 'Sounds on') : t('Sons coupés', 'Sounds off')} data-pos-sound-toggle
      className="min-h-[48px] min-w-[48px] rounded-lg bg-slate-700 text-white flex items-center justify-center active:scale-95">
      {on ? <Volume2 className="w-6 h-6" aria-hidden="true" /> : <VolumeX className="w-6 h-6" aria-hidden="true" />}
    </button>
  );
};
