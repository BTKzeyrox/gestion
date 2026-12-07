// Plan du stock du vendeur gardé SUR L'APPAREIL (copie du plan partagé) : l'unique porte d'accès au stockage local pour ce plan (clé `df_stock_plan`, un élément par stockage).
// Pourquoi un fichier à part : la page du vendeur (views/PosSellerPage.tsx) ne doit JAMAIS toucher au stockage local (garantie « aucune vente n'est gardée sur l'appareil », contrôlée par check:pos-seller).
// Ici ne passent que des étages, des cubes (place, forme, couleur, nom), des identifiants de produits, un numéro de version et « changements pas encore envoyés » : jamais une vente, un panier, un prix ni un montant.
// Depuis B3 le plan est PARTAGÉ par le serveur (table df_stock_plans) : cette copie sert à ouvrir le plan sans réseau et à ne rien perdre d'un changement fait hors ligne. Règles : utils/stockPlanSync.ts.
import { parseEntries, serializeEntries, type PlanEntry } from './stockPlanSync';

const KEY = 'df_stock_plan';
const store = (): Storage | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

export const loadEntries = (): Record<string, PlanEntry> => { try { return parseEntries(store()?.getItem(KEY)); } catch { return {}; } };
export const saveEntries = (entries: Record<string, PlanEntry>): void => { try { store()?.setItem(KEY, serializeEntries(entries)); } catch { /* stockage plein ou refusé : le plan reste à l'écran et au serveur, la copie n'est juste pas retenue */ } };
