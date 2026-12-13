// Bouton « Retour » du téléphone (et du navigateur) : il FERME la fenêtre / le menu / la page ouverts au lieu de quitter le site ou l'application.
// Principe : quand une fenêtre s'ouvre on ajoute une entrée dans l'historique ; « Retour » retire cette entrée et appelle `onClose`. Si la fenêtre se ferme par un bouton, on retire l'entrée nous-mêmes.
// Utilisé par : SideMenu, PosHoldQuantity, PosPaySheet, tiroir du ticket, pages ouvertes de la Caisse, GestionApp. Contrôlé par : npm run check:back.
import { useEffect, useRef } from 'react';

interface Entry { close: () => void }
const stack: Entry[] = [];
let ignore = 0; // nombre de « retours » faits par nous (fermeture par un bouton) : leur événement popstate ne ferme rien
const deferred: Entry[] = []; // entrées dont l'ajout à l'historique attend la fin d'un « retour » en cours (sinon les deux se croisent)
let installed = false;
const pushEntry = () => { try { window.history.pushState({ dfBack: true }, ''); } catch { /* historique indisponible */ } };

const install = () => {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('popstate', () => {
    if (ignore > 0) {
      ignore--;
      if (ignore === 0) while (deferred.length) { deferred.shift(); pushEntry(); }
      return;
    }
    const top = stack.pop(); // la plus récente fenêtre ouverte
    if (top) top.close();
  });
};

/** `open` vrai = une entrée d'historique existe ; « Retour » appelle `onClose`. Si `key` change, une entrée neuve est ajoutée (utile quand « Retour » doit pouvoir se répéter : page après page). */
export function useBackClose(open: boolean, onClose: () => void, key: string | number = ''): void {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    install();
    const entry: Entry = { close: () => ref.current() };
    stack.push(entry);
    if (ignore > 0) deferred.push(entry); else pushEntry();
    return () => {
      const i = stack.indexOf(entry);
      if (i < 0) return; // déjà retirée par « Retour »
      stack.splice(i, 1); // fermée par un bouton : on retire l'entrée d'historique
      const d = deferred.indexOf(entry);
      if (d >= 0) { deferred.splice(d, 1); return; } // jamais ajoutée à l'historique
      ignore++;
      try { window.history.back(); } catch { ignore--; }
    };
  }, [open, key]); // `key` change (ex. la page affichée change) : l'entrée est renouvelée
}
