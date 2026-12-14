// Application plein écran du GESTIONNAIRE (Caisse, ventes, produits et stock, graphiques, réglages) : règles pures, sans écran ni réseau.
// Utilisé par : Root.tsx (choix de l'écran), App.tsx (les entrées « Caisse » et « Stockage » du site ouvrent cette appli), views/GestionApp.tsx. Contrôlé par : npm run check:gestion-app.
// Qui entre : le responsable (admin), et UN chef d'équipe seulement si le responsable le lui a autorisé (`can_manage_pos`). Aucun autre rôle. `canManagePos` est la copie exacte de `posCanManage` du serveur (bloc POS de df-api).
import type { User } from '../types';
export interface ManagerUser { role?: unknown; can_manage_pos?: unknown; entry_only?: unknown }

export const canManagePos = (u: ManagerUser | null | undefined): boolean => !!u && u.entry_only !== true && (u.role === 'admin' || u.role === 'cashier' || (u.role === 'team_lead' && u.can_manage_pos === true));
/** Vrai rôle « Gestionnaire de Caisse » : il arrive TOUJOURS dans l'appli plein écran et n'a ni le site ni « Retour au site ». */
export const isCashierRole = (u: ManagerUser | null | undefined): boolean => !!u && u.role === 'cashier';

export const GESTION_PAGES = ['caisse', 'ventes', 'produits', 'analyse', 'depenses', 'graphiques', 'reglages'] as const; // « depenses » : liste détaillée de l'argent, responsable seulement
export type GestionPage = typeof GESTION_PAGES[number];
export const isGestionPage = (v: unknown): v is GestionPage => typeof v === 'string' && (GESTION_PAGES as readonly string[]).includes(v);

/** Sous-menus des Réglages : « Conditions » (remises, hausse, retours…) change les règles de la Caisse, donc seulement le responsable. */
export const SETTING_PAGES = ['affichage', 'conditions', 'compte', 'aide'] as const;
export type SettingPage = typeof SETTING_PAGES[number];
export const settingPagesFor = (u: ManagerUser | null | undefined): SettingPage[] => (u && u.role === 'admin' ? [...SETTING_PAGES] : SETTING_PAGES.filter(p => p !== 'conditions'));
export const isSettingPage = (v: unknown): v is SettingPage => typeof v === 'string' && (SETTING_PAGES as readonly string[]).includes(v);

const MODE_KEY = 'df_gestion_mode', PAGE_KEY = 'df_gestion_page', SUB_KEY = 'df_gestion_sub';
export const GESTION_EVENT = 'df-gestion-mode';
const get = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string | null): void => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* mémoire refusée : le choix n'est pas gardé */ } };

/** Ouvre l'application plein écran sur une page (bouton « Caisse » ou « Stockage » du site). */
export const openGestionAt = (p: GestionPage): void => { writeGestionPage(p); setGestionOn(true); };
/** Pages du site que le gestionnaire autorisé (chef d'équipe) reçoit en plus : elles ne font qu'OUVRIR l'application plein écran. */
export const managerViews = (u: ManagerUser | null | undefined): string[] => (u && u.role !== 'admin' && u.role !== 'cashier' && canManagePos(u) ? ['pos', 'storage'] : []);

/** L'appareil est-il en mode « plein écran gestionnaire » ? (gardé sur l'appareil, pas sur le compte) */
export const isGestionOn = (): boolean => get(MODE_KEY) === '1';
export const setGestionOn = (on: boolean): void => { put(MODE_KEY, on ? '1' : null); try { window.dispatchEvent(new Event(GESTION_EVENT)); } catch { /* pas de fenêtre (test) */ } };
export const readGestionPage = (): GestionPage => { const v = get(PAGE_KEY); return isGestionPage(v) ? v : 'caisse'; };
export const writeGestionPage = (p: GestionPage): void => put(PAGE_KEY, p);
export const readSettingPage = (): SettingPage => { const v = get(SUB_KEY); return isSettingPage(v) ? v : 'affichage'; };
export const writeSettingPage = (p: SettingPage): void => put(SUB_KEY, p);

/** Données de Caisse et de produits (produits, stock, caisse, clients) : le responsable, le Comptable, ou un chef d'équipe autorisé « Gestionnaire de Caisse ». Le serveur applique la même règle (POS_COLS / posCanManage dans df-api). */
export const canUsePosData = (u: User | null | undefined): u is User => !!u && (u.role === 'admin' || u.role === 'accountant' || canManagePos(u));
