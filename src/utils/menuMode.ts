// Menu fusionné (module 22, M22.6) : réglage de CET appareil (« Menu simplifié » ou « Ancien menu ») + dernier onglet retenu par entrée.
// Menu simplifié pour tout le monde (BTK, 2026-12-04) : l'ancien menu n'est plus proposé ; un vieux choix « classic » resté sur un appareil est ignoré et effacé.

export type MenuMode = 'merged' | 'classic';
const MODE_KEY = 'df_menu_mode', LAST_KEY = 'df_menu_last';
export const getMenuMode = (): MenuMode => 'merged';
/** Efface l'ancien choix « Ancien menu » resté sur l'appareil. */
export const clearOldMenuMode = (): void => { try { localStorage.removeItem(MODE_KEY); } catch { /* stockage indisponible */ } };
clearOldMenuMode(); // dès le chargement du site
export const useMenuMode = (): MenuMode => {
  return getMenuMode();
};
/** Le menu simplifié ne concerne que le responsable, le Comptable et le Chef d'équipe (l'opérateur garde sa vue simple). */
export const mergedFor = (role: unknown, mode: MenuMode): boolean => mode === 'merged' && (role === 'admin' || role === 'accountant' || role === 'team_lead');

export const getLastTabs = (): Record<string, string> => { try { const o = JSON.parse(localStorage.getItem(LAST_KEY) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };
export const rememberTab = (group: string, tab: string): void => {
  if (!/^[a-z-]{1,30}$/.test(group) || !/^[a-z-]{1,30}$/.test(tab)) return;
  try { const o = getLastTabs(); if (o[group] === tab) return; o[group] = tab; localStorage.setItem(LAST_KEY, JSON.stringify(o)); } catch { /* ignore */ }
};
