// Réglages de la Caisse gardés SUR L'APPAREIL (tri, colonnes de la grille) : l'unique porte d'accès au stockage local pour la Caisse du vendeur.
// Pourquoi un fichier à part : la page du vendeur (views/PosSellerPage.tsx) ne doit JAMAIS toucher au stockage local (garantie « aucune vente n'est gardée sur l'appareil », contrôlée par check:pos-seller).
// Ici ne passent que deux réglages d'affichage, jamais une vente, un panier ni un montant : clés `df_pos_sort` et `df_pos_cols` (utils/posSort.ts, utils/posCols.ts).
import { readPosCols, writePosCols, type PosCols } from './posCols';
import { readPosSort, writePosSort, type PosSort } from './posSort';

const store = (): Storage | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

export const loadPosSort = (): PosSort => readPosSort(store());
export const savePosSort = (s: PosSort): void => writePosSort(store(), s);
// Stockage choisi, gardé sur l'appareil (réglage d'affichage seulement).
const SPACE_KEY = 'df_pos_seller_space';
export const loadPosSpace = (): string => { try { return store()?.getItem(SPACE_KEY) || ''; } catch { return ''; } };
export const savePosSpace = (id: string): void => { try { store()?.setItem(SPACE_KEY, id); } catch { /* stockage indisponible */ } };
export const loadPosCols = (): PosCols => readPosCols(store());
export const savePosCols = (c: PosCols): void => writePosCols(store(), c);
