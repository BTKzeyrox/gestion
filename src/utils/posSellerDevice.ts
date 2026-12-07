// Caisse du vendeur HORS LIGNE (C14) : garde SUR L'APPAREIL la file des ventes en attente, la dernière liste de produits et l'identité du vendeur. L'unique porte vers le stockage local pour ces données.
// Pourquoi un fichier à part : la page (views/PosSellerPage.tsx) ne touche JAMAIS le stockage local elle-même ; tout passe ici, et ici seulement (contrôlé par check:pos-seller et check:pos-offline).
// Une file PAR PERSONNE (clé `df_pos_seller_box:<id>`) : la file de quelqu'un d'autre n'est jamais lue ni envoyée. Pas de code de verrouillage (limite connue, TODO_CAISSE.md C14).
// Ne passent ici ni prix d'achat, ni argent de la caisse, ni données des autres rôles : seulement ce que le vendeur voit déjà dans sa Caisse.
import { cleanBox, emptyBox, type OfflineBox } from './posSellerOffline';

const BOX_KEY = 'df_pos_seller_box';
const ME_KEY = 'df_pos_seller_me';
const store = (): Storage | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };
const boxKey = (owner: string): string => `${BOX_KEY}:${owner}`;

export function loadBox(owner: string): OfflineBox {
  if (!owner) return emptyBox('');
  try { const raw = store()?.getItem(boxKey(owner)); return raw ? cleanBox(JSON.parse(raw), owner) : emptyBox(owner); } catch { return emptyBox(owner); }
}
/** Écrit la file. Faux si l'appareil refuse (mémoire pleine, navigation privée) : l'appelant le dit à la personne, il ne fait jamais comme si c'était gardé. */
export function saveBox(box: OfflineBox): boolean {
  if (!box.owner) return false;
  try { const s = store(); if (!s) return false; s.setItem(boxKey(box.owner), JSON.stringify(box)); return true; } catch { return false; }
}
/** Combien de ventes attendent sur cet appareil pour cette personne (sans rien charger d'autre). */
export const pendingCount = (owner: string): number => loadBox(owner).pending.length;

/** Identité du Vendeur (sa propre fiche, déjà donnée par le serveur) gardée pour rouvrir la Caisse SANS réseau. Seulement le rôle « seller » ; sans jeton de connexion, elle ne sert à rien. */
export function saveSellerMe(user: unknown): void {
  try { const u = user as { id?: unknown; role?: unknown } | null; if (!u || u.role !== 'seller' || typeof u.id !== 'string') return; store()?.setItem(ME_KEY, JSON.stringify(user)); } catch { /* stockage indisponible */ }
}
export function loadSellerMe(): { id: string; role: 'seller'; name?: string; [k: string]: unknown } | null {
  try { const raw = store()?.getItem(ME_KEY); const u = raw ? JSON.parse(raw) : null; return u && typeof u === 'object' && u.role === 'seller' && typeof u.id === 'string' ? u : null; } catch { return null; }
}
export function clearSellerMe(): void { try { store()?.removeItem(ME_KEY); } catch { /* ignore */ } }
