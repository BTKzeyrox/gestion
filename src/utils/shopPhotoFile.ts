// Choisir une photo de boutique : on la réduit (bandeau large) jusqu'à ce qu'elle tienne dans SHOP_PHOTO_MAX. Utilisé par : views/admin/StockSpacesDialog.tsx.
import { compressImageKeepRatio } from './imageUtils';
import { cleanShopPhoto } from './shopPhoto';

/** La photo réduite (data:), ou « » si elle ne peut pas tenir même très réduite. */
export async function shopPhotoFromFile(file: File): Promise<string> {
  for (const [side, quality] of [[960, 0.72], [800, 0.62], [640, 0.55], [480, 0.5]] as const) {
    const url = cleanShopPhoto(await compressImageKeepRatio(file, side, quality));
    if (url) return url;
  }
  return '';
}
