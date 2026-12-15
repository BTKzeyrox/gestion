// Photo de la boutique (un stockage) : facultative, une par stockage, réglée par le responsable dans la fenêtre « Stockages ». Le vendeur la voit en bandeau en haut de sa Caisse.
// Règle (la même que le serveur, bloc STOCK_SPACES de df-api ; contrôlée par scripts/check-stock-spaces.ts) : une image JPEG, PNG ou WebP en « data: » de 120 000 caractères au plus, ou une adresse https de 500 caractères au plus. Tout le reste = pas de photo.
// Utilisé par : utils/stock.ts, db/parts/stock.ts, utils/posSeller.ts, components/pos/ShopBanner.tsx. Pas de réseau ici.
export const SHOP_PHOTO_MAX = 120_000;

/** La photo si elle est valable, sinon « » (pas de photo). */
export function cleanShopPhoto(v: unknown): string {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  if (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) return s.length <= SHOP_PHOTO_MAX ? s : '';
  return /^https:\/\/[^\s"'<>]{1,490}$/.test(s) ? s : '';
}

/** Mémoire de l'appareil : la photo du stockage reste affichée sans réseau. Jamais d'erreur si la mémoire est pleine ou interdite. */
const KEY = (id: string) => `df-shop-photo-${id}`;
export function readCachedShopPhoto(id: string | undefined): string {
  if (!id) return '';
  try { return cleanShopPhoto(localStorage.getItem(KEY(id))); } catch { return ''; }
}
export function writeCachedShopPhoto(id: string, photo: string): void {
  try { if (photo) localStorage.setItem(KEY(id), photo); else localStorage.removeItem(KEY(id)); } catch { /* mémoire pleine ou interdite : la photo se recharge avec les produits */ }
}
