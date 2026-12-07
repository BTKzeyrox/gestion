// Plan du stock du vendeur gardé SUR L'APPAREIL : l'unique porte d'accès au stockage local pour ce plan (clé `df_stock_plan`, un plan par stockage).
// Pourquoi un fichier à part : la page du vendeur (views/PosSellerPage.tsx) ne doit JAMAIS toucher au stockage local (garantie « aucune vente n'est gardée sur l'appareil », contrôlée par check:pos-seller).
// Ici ne passent que des étages, des cubes (place, forme, couleur, nom) et des identifiants de produits : jamais une vente, un panier, un prix ni un montant. Règles : utils/stockPlan.ts.
// Plus tard (partie B) ce plan sera gardé dans la base ; seul ce fichier changera.
import { parsePlans, serializePlans, type Plan } from './stockPlan';

const KEY = 'df_stock_plan';
const store = (): Storage | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

export const loadPlans = (): Record<string, Plan> => { try { return parsePlans(store()?.getItem(KEY)); } catch { return {}; } };
export const savePlans = (plans: Record<string, Plan>): void => { try { store()?.setItem(KEY, serializePlans(plans)); } catch { /* stockage plein ou refusé : le plan reste à l'écran, il n'est juste pas retenu */ } };
