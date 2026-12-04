// Pages chargées à la demande : si le fichier de la page arrive vide ou échoue (réseau lent, iPhone, site mis à jour),
// on réessaie une fois ; sinon on lève une « erreur de fichier » que le site sait traiter (rechargement unique, pas de boucle).
import { lazy, type ComponentType } from 'react';

export const hasDefault = (m: unknown): boolean => !!m && typeof m === 'object' && (m as { default?: unknown }).default != null;

export async function loadWithRetry<T>(load: () => Promise<{ default: T }>, wait: number = 600): Promise<{ default: T }> {
  try { const m = await load(); if (hasDefault(m)) return m; } catch { /* on réessaie */ }
  await new Promise(r => setTimeout(r, wait));
  const m = await load();
  if (!hasDefault(m)) throw new Error('Failed to fetch dynamically imported module (page vide)');
  return m;
}

export const lazyRetry = <T extends ComponentType<any>>(load: () => Promise<{ default: T }>) => lazy(() => loadWithRetry(load)); // eslint-disable-line @typescript-eslint/no-explicit-any
