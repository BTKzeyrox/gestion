import { softReload } from './softReload';
// Mise à jour du site : le site lit /version.json (toutes les 2 minutes, au retour sur la page, au retour du réseau).
// Quand une nouvelle version existe, il ne recharge JAMAIS la page en cours d'utilisation : un bouton « Mettre à jour » apparaît dans l'en-tête (UpdateChip) et la personne l'appuie quand elle veut.
// Seule exception : à l'ouverture du site (les 15 premières secondes, rien écrit, aucune fenêtre ouverte) la nouvelle version est appliquée toute seule.
// Utilisé par : main.tsx, components/UpdateChip.tsx, components/PullToRefresh.tsx. Contrôlé par scripts/check-update-wait.ts et scripts/check-update-manual.ts.
// Pour modifier : une seule tentative automatique par version (sessionStorage) évite la boucle ; inactif en développement.
import { APP_VERSION } from './errorReport';
import { isPageBusy, canAutoApplyAtLoad } from './updateBusy';

const CHECK_EVERY_MS = 2 * 60 * 1000; // relecture toutes les 2 minutes
const GUARD_KEY = 'df_update_reload_for';
let lastTypedAt = 0;

let pending: string | null = null;
let banner: HTMLDivElement | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => { try { l(); } catch { /* ignore */ } });

/** Une nouvelle version du site est-elle prête ? (pour le bouton de l'en-tête) */
export function hasUpdatePending(): boolean { return pending !== null; }
/** Prévient quand l'état change ; renvoie la fonction qui arrête d'écouter. */
export function onUpdateAvailable(cb: () => void): () => void { listeners.add(cb); return () => { listeners.delete(cb); }; }

function showBanner(text: string) {
  if (!banner) {
    banner = document.createElement('div');
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    banner.style.cssText =
      'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(76px + env(safe-area-inset-bottom,0px));z-index:10000;pointer-events:none;' +
      'max-width:calc(100% - 32px);padding:8px 14px;background:rgba(15,23,34,.92);color:#e2e8f0;border:1px solid rgba(59,130,246,.55);border-radius:999px;' +
      'font:600 12px/1.3 system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.35);text-align:center;';
    document.body.appendChild(banner);
  }
  banner.textContent = text;
}

function tried(v: string): boolean { try { return sessionStorage.getItem(GUARD_KEY) === v; } catch { return false; } }
function markTried(v: string) { try { sessionStorage.setItem(GUARD_KEY, v); } catch { /* stockage bloqué : on continue */ } }

/** Bouton « Mettre à jour » : la personne l'a demandé, on recharge tout de suite. */
export function applyUpdate(): void {
  if (pending) markTried(pending);
  softReload({ text: 'Mise à jour du site…' });
}

async function check(atLoad = false) {
  try {
    const r = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (!(j && typeof j.v === 'string' && j.v && j.v !== APP_VERSION)) return;
    const isNew = j.v !== pending;
    pending = j.v;
    // À l'ouverture du site seulement : personne n'a encore commencé, on applique la nouvelle version toute seule (une seule tentative par version).
    if (atLoad && canAutoApplyAtLoad(performance.now(), isPageBusy(document, 0, lastTypedAt), tried(j.v))) {
      markTried(j.v);
      showBanner('Mise à jour du site… rechargement.');
      softReload({ text: 'Mise à jour du site…', delay: 600 });
      return;
    }
    if (isNew) emit();
  } catch {
    /* hors ligne ou fichier absent : on réessaiera */
  }
}

export function startUpdateWatcher(): void {
  // En développement ou en test local, il n'y a pas de numéro de version stable
  if (APP_VERSION === 'dev' || APP_VERSION.startsWith('local-')) return;
  const typed = () => { lastTypedAt = Date.now(); };
  document.addEventListener('keydown', typed, true);
  document.addEventListener('input', typed, true);
  setInterval(() => { void check(); }, CHECK_EVERY_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check();
  });
  window.addEventListener('online', () => { void check(); });
  void check(true); // dès l'ouverture : si une nouvelle version existe, elle est appliquée avant que la personne commence
}

/** Vérification à la demande (tirer pour actualiser) : vrai si une nouvelle version du site est annoncée ; le bouton « Mettre à jour » de l'en-tête apparaît, la page n'est pas rechargée toute seule. */
export async function checkUpdateNow(): Promise<boolean> {
  if (APP_VERSION === 'dev' || APP_VERSION.startsWith('local-')) return false;
  await check();
  return !!pending;
}
