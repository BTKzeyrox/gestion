// Photo de la boutique, en rond comme une photo de profil (ou la première lettre du nom si pas de photo). Utilisé par : views/GestionApp.tsx (en-tête et menu), views/GestionSettings.tsx (carte « Ma boutique »).
import React from 'react';
import { db } from '../../db/store';

export const useShop = (): { name: string; photo: string } => { const p = db.getPosSettings(); return { name: p.shop_name || '', photo: p.shop_photo || '' }; };

export const ShopBadge: React.FC<{ size?: number; name?: string; photo?: string }> = ({ size = 32, name, photo }) => {
  const s = useShop();
  const n = name ?? s.name, ph = photo ?? s.photo;
  if (!ph && !n) return null;
  return (
    <span data-shop-badge className="shrink-0 inline-flex items-center justify-center rounded-full overflow-hidden border border-slate-500 bg-slate-800 text-white font-bold" style={{ width: size, height: size, fontSize: Math.round(size * 0.45) }} aria-hidden="true">
      {ph ? <img src={ph} alt="" className="w-full h-full object-cover" /> : (n.trim()[0] || '').toUpperCase()}
    </span>
  );
};
