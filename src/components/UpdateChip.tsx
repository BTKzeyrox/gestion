// Bouton « Mettre à jour » dans l'en-tête : apparaît seulement quand une nouvelle version du site est prête ; la personne l'appuie quand elle veut (la page n'est jamais rechargée toute seule en cours d'utilisation).
// Utilisé par : components/TopBar.tsx. Contrôlé par `npm run check:update-manual`.
// Pour modifier : les textes ci-dessous ; la logique est dans utils/updateWatcher.ts.
import React, { useSyncExternalStore } from 'react';
import { RefreshCw } from 'lucide-react';
import { applyUpdate, hasUpdatePending, onUpdateAvailable } from '../utils/updateWatcher';
import { useLang } from '../context/AppContext';

export const UpdateChip: React.FC = () => {
  const ready = useSyncExternalStore(onUpdateAvailable, hasUpdatePending, () => false);
  const en = useLang() === 'en';
  if (!ready) return null;
  const label = en ? 'Update' : 'Mettre à jour';
  const hint = en ? 'A new version is ready. Tap to apply it whenever you like.' : 'Une nouvelle version est prête. Touche ici pour l\'appliquer quand tu veux.';
  return (
    <button type="button" data-update-chip onClick={applyUpdate} title={hint} aria-label={hint}
      className="shrink-0 h-9 px-2.5 sm:px-3 rounded-full border border-blue-400 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
      <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span className="hidden min-[380px]:inline whitespace-nowrap">{label}</span>
    </button>
  );
};
