// Réglages de la Caisse (C6, TODO_CAISSE.md) : des interrupteurs, TOUS éteints au départ. Éteint = la Caisse reste comme la version 1.
// Règle PURE : aucun réseau, aucune donnée. Le serveur garde une COPIE EXACTE de `cleanPosSettings` (bloc POSSETTINGS de supabase/functions/df-api/index.ts), contrôlée par `npm run check:pos-settings`.
// Le serveur reconnaît déjà toutes les clés (y compris celles des étapes C7 et C9) : ajouter un réglage plus tard ne demande pas de redéploiement. L'écran n'affiche que ceux qui sont réellement disponibles (POS_FLAGS_SHOWN).
// Utilisé par : db/parts/settings.ts, components/PosSettingsSection.tsx, views/admin/PosPage.tsx.
export const POS_KEYS = ["below_zero", "sound", "server_sales", "scanner", "payments", "discounts", "receipt", "client_link", "round_50", "seller_returns", "price_up", "discount_free"] as const;
export type PosFlag = (typeof POS_KEYS)[number];
export type PosSettings = Partial<Record<PosFlag, boolean>> & { discount_max_pct?: number; price_up_max_pct?: number; seller_return_max_ar?: number; seller_return_hours?: number; shop_name?: string; shop_photo?: string };

/** Seules les clés connues, seulement des vrais/faux. Jamais d'erreur : ce qui est faux est ignoré ; vrai est gardé, le reste = éteint. */
export function cleanPosSettings(v: unknown): PosSettings {
  const out: PosSettings = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const k of POS_KEYS) if (Object.prototype.hasOwnProperty.call(v, k) && (v as Record<string, unknown>)[k] === true) out[k] = true;
  const pct = Object.prototype.hasOwnProperty.call(v, "discount_max_pct") ? (v as Record<string, unknown>).discount_max_pct : undefined;
  if (typeof pct === "number" && Number.isInteger(pct) && pct >= 1 && pct <= 100) out.discount_max_pct = pct; // plafond des remises, en % de la vente
  const up = Object.prototype.hasOwnProperty.call(v, "price_up_max_pct") ? (v as Record<string, unknown>).price_up_max_pct : undefined;
  if (typeof up === "number" && Number.isInteger(up) && up >= 1 && up <= 500) out.price_up_max_pct = up; // hausse maximale d'un prix par rapport au prix normal, en %
  const maxAr = Object.prototype.hasOwnProperty.call(v, "seller_return_max_ar") ? (v as Record<string, unknown>).seller_return_max_ar : undefined;
  if (typeof maxAr === "number" && Number.isInteger(maxAr) && maxAr >= 1 && maxAr <= 10000000) out.seller_return_max_ar = maxAr; // plafond d'un retour ou échange fait par un vendeur, en Ar
  const hrs = Object.prototype.hasOwnProperty.call(v, "seller_return_hours") ? (v as Record<string, unknown>).seller_return_hours : undefined;
  if (typeof hrs === "number" && Number.isInteger(hrs) && hrs >= 1 && hrs <= 720) out.seller_return_hours = hrs; // durée maximale après la vente, en heures
  const shopName = Object.prototype.hasOwnProperty.call(v, "shop_name") ? (v as Record<string, unknown>).shop_name : undefined;
  if (typeof shopName === "string" && shopName.trim() && shopName.trim().length <= 60) out.shop_name = shopName.trim(); // nom de la boutique, affiché dans la gestion de la Caisse
  const shopPhoto = Object.prototype.hasOwnProperty.call(v, "shop_photo") ? (v as Record<string, unknown>).shop_photo : undefined;
  if (typeof shopPhoto === "string" && /^https:\/\/[^\s"'<>]{1,500}$/.test(shopPhoto)) out.shop_photo = shopPhoto; // photo de la boutique (lien https d'une image envoyée), comme une photo de profil
  return out;
}

export interface PosFlagDef { id: PosFlag; fr: string; en: string; hintFr: string; hintEn: string }
/** Les réglages disponibles aujourd'hui (les autres arrivent avec leur étape : scanner = C7 ; moyens de paiement, remises, ticket, client, arrondi = C9). */
export const POS_FLAGS_SHOWN: PosFlagDef[] = [
  { id: 'below_zero', fr: 'Vendre sous zéro', en: 'Sell below zero', hintFr: 'Accepte une vente même si le stock du produit est insuffisant (le stock devient négatif). Éteint : la vente est refusée.', hintEn: 'Accepts a sale even when the product stock is too low (stock goes negative). Off: the sale is refused.' },
  { id: 'sound', fr: 'Son de validation', en: 'Confirmation sound', hintFr: 'Un petit bip quand une vente est enregistrée.', hintEn: 'A short beep when a sale is saved.' },
  { id: 'payments', fr: 'Moyens de paiement', en: 'Payment methods', hintFr: 'Au paiement : Espèces, Mobile money, Carte ou Mixte (une référence facultative). La clôture sépare les espèces du tiroir de ce qui est payé autrement ; un retour d\'une vente mobile money ou carte est rendu de la même façon. Ne marche pas avec « Ventes par le serveur ».', hintEn: 'At payment: Cash, Mobile money, Card or Mixed (an optional reference). The closing separates drawer cash from other payments; a refund of a mobile money or card sale is given back the same way. Does not work with "Sales through the server".' },
  { id: 'discounts', fr: 'Remises', en: 'Discounts', hintFr: 'Au paiement, une remise sur toute la vente, en Ar ou en %, jusqu\'au plafond « Remise maximale ». Elle est écrite dans la vente ; un retour est rendu au prorata de ce qui a été payé. Ne marche pas avec « Ventes par le serveur ».', hintEn: 'At payment, a discount on the whole sale, in Ar or %, up to the "Maximum discount" ceiling. It is written in the sale; a return is refunded in proportion to what was paid. Does not work with "Sales through the server".' },
  { id: 'discount_free', fr: 'Baisser le prix sans limite', en: 'Lower prices with no limit', hintFr: 'Quand « Remises » est allumé : plus de plafond « Remise maximale ». On peut vendre très bas (même sous le prix d\'achat) quand le produit ne peut plus être gardé. Le minimum reste 1 Ar à payer. La perte se voit dans le bénéfice.', hintEn: 'When “Discounts” is on: no “Maximum discount” cap. A product can be sold very low (even below its purchase price) when it can no longer be kept. At least 1 Ar must still be paid. The loss shows in the profit.' },
  { id: 'price_up', fr: 'Prix plus haut que le prix normal', en: 'Price above the normal price', hintFr: 'À la Caisse, dans « Par article », le prix payé d\'un article peut être PLUS HAUT que son prix normal (jusqu\'à la « Hausse maximale »). Le surplus entre dans la caisse et dans le bénéfice. Éteint : un prix plus haut est refusé.', hintEn: 'At the register, in "Per item", the price paid for an item can be HIGHER than its normal price (up to the "Maximum increase"). The extra goes into the cash and the profit. Off: a higher price is refused.' },
  { id: 'round_50', fr: 'Arrondi à 50 Ar', en: 'Round to 50 Ar', hintFr: 'Le total à payer est arrondi vers le BAS au multiple de 50 Ar (jusqu\'à 49 Ar de moins). L\'arrondi est écrit comme une remise. Ne marche pas avec « Ventes par le serveur ».', hintEn: 'The total to pay is rounded DOWN to a multiple of 50 Ar (up to 49 Ar less). The rounding is written as a discount. Does not work with "Sales through the server".' },
  { id: 'client_link', fr: 'Vente à crédit (client lié)', en: 'Credit sale (linked client)', hintFr: 'Au paiement : « À crédit » pour un client de la liste ; rien n\'est encaissé tout de suite, la dette est suivie dans l\'onglet « Crédits », et le client paie (en partie ou en entier) plus tard. Marche HORS LIGNE (aucune facture émise). Ne marche pas avec « Ventes par le serveur ».', hintEn: 'At payment: "On credit" for a client from the list; nothing is collected now, the debt is tracked in the "Credits" tab, and the client pays (partly or fully) later. Works OFFLINE (no invoice issued). Does not work with "Sales through the server".' },
  { id: 'receipt', fr: 'Ticket imprimable', en: 'Printable receipt', hintFr: 'Après une vente, et dans « Ventes du jour », un bouton « Ticket » : aperçu, impression 58 mm ou A6, partage ou copie du texte.', hintEn: 'After a sale, and in "Sales of the day", a "Receipt" button: preview, 58 mm or A6 printing, sharing or copying the text.' },
  { id: 'server_sales', fr: 'Ventes par le serveur', en: 'Sales through the server', hintFr: 'La vente est calculée et écrite d\'un seul coup par le serveur (prix relus, stock recontrôlé, tout ou rien). À allumer seulement après la mise à jour du serveur.', hintEn: 'The sale is computed and written in one go by the server (prices re-read, stock re-checked, all or nothing). Turn on only after the server has been updated.' },
  { id: 'seller_returns', fr: 'Retours et échanges par le vendeur', en: 'Returns and exchanges by the seller', hintFr: 'Le vendeur peut rendre ou échanger SES ventes (raison obligatoire), sous le plafond et dans la durée réglés ci-dessous. Chaque opération garde le nom du vendeur. Éteint : seul le responsable rend.', hintEn: 'The seller can return or exchange HIS OWN sales (reason required), within the cap and time set below. Each operation keeps the seller\'s name. Off: only the manager returns.' },
];

export const posOn = (s: unknown, k: PosFlag): boolean => cleanPosSettings(s)[k] === true;
