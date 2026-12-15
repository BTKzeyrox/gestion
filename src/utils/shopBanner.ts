// Quelle photo et quel nom pour le bandeau de la Caisse ? La photo propre à un stockage (fenêtre « Stockages ») passe d'abord ; sinon celle de « Ma boutique » (Réglages) ; sinon aucun bandeau.
// Le nom suit la photo : photo du stockage → nom du stockage ; photo de « Ma boutique » → nom de la boutique (ou, à défaut, celui du stockage).
// Utilisé par : views/PosSellerPage.tsx, views/admin/PosPage.tsx. Contrôlé par : npm run check:shop-photo.
export function shopBanner(space: { name?: string; photo?: string }, shop: { name?: string; photo?: string }): { name: string; photo: string } {
  if (space.photo) return { name: space.name || shop.name || '', photo: space.photo };
  return { name: shop.name || space.name || '', photo: shop.photo || '' };
}
