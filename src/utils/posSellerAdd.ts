// Caisse du vendeur : règles pures de « Nouveau produit » (nom, prix de vente, quantité de départ). Le serveur refait les mêmes vérifications (df-api : pos-product-add).
// Utilisé par : components/pos/PosSellerAddProduct.tsx. Contrôlé par : npm run check:pos-seller.
// Pour modifier : garder les mêmes limites que le serveur (nom 80 signes, prix entier de 1 à 1 000 000 000 Ar, quantité entière de 0 à 1 000 000).

export type AddProductError = 'name' | 'price' | 'qty';
export type AddProductResult =
  | { ok: true; clean: { name: string; sell_price_ar: number; qty: number } }
  | { ok: false; error: AddProductError };

const digits = (s: string): string => String(s ?? '').replace(/[\s  ]/g, '');

export function checkAddDraft(d: { name: string; price: string; qty: string }): AddProductResult {
  const name = String(d.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) return { ok: false, error: 'name' };
  const p = digits(d.price);
  if (!/^\d{1,10}$/.test(p) || Number(p) < 1 || Number(p) > 1_000_000_000) return { ok: false, error: 'price' };
  const q = digits(d.qty);
  if (q !== '' && (!/^\d{1,7}$/.test(q) || Number(q) > 1_000_000)) return { ok: false, error: 'qty' };
  return { ok: true, clean: { name, sell_price_ar: Number(p), qty: q === '' ? 0 : Number(q) } };
}

/** Identifiant du produit, gardé tant que l'enregistrement n'a pas réussi : si la demande est renvoyée après une coupure, le serveur ne crée pas un deuxième produit. */
export const newProductId = (): string => `pv-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
