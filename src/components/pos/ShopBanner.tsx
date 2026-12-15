// Bandeau de la boutique en haut de la Caisse : la photo du stockage avec son nom par-dessus (la Caisse a l'air d'une boutique). Rien du tout si le responsable n'a pas mis de photo.
// La photo se règle dans la fenêtre « Stockages » (views/admin/StockSpacesDialog.tsx) ; règle de la photo : utils/shopPhoto.ts. Utilisé par : views/PosSellerPage.tsx, views/admin/PosPage.tsx.
import React from 'react';

export const ShopBanner: React.FC<{ name?: string; photo?: string }> = ({ name, photo }) => {
  if (!photo) return null;
  return (
    <div className="relative h-24 sm:h-32 rounded-2xl overflow-hidden border border-slate-700 bg-slate-900" data-pos-shop-banner>
      <img src={photo} alt="" className="absolute inset-0 w-full h-full object-cover" decoding="async" draggable={false} />
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" aria-hidden="true" />
      {name && <p className="absolute left-3 right-3 bottom-2 text-lg font-bold text-white drop-shadow truncate">{name}</p>}
    </div>
  );
};
