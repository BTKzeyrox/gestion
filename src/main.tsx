// Point d'entrée du site : installe suivi d'erreurs, mises à jour, défilement de secours et mode hors ligne, puis affiche l'appli.
// Utilisé par : (aucun import direct trouvé : chargé à la demande ou point d'entrée).
import {createRoot} from 'react-dom/client';
import { Root } from './Root';
import './index.css';
import { applyFontSize } from './utils/fontSize';
applyFontSize();
import { AppProvider } from './context/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { installGlobalErrorHandlers } from './utils/errorReport';
import { startUpdateWatcher } from './utils/updateWatcher';
import { installPickGuard } from './utils/softReload';
import { installScrollRescue } from './utils/scrollRescue';
import { installOfflineShell } from './utils/offlineShell';
import { installPageZoomLock } from './utils/pageZoomLock';

// Erreurs hors écran (réseau, échec de chargement après mise à jour) : enregistrées dans le journal
installGlobalErrorHandlers();
// Rechargement automatique quand une nouvelle version du site est publiée (sans casser ce que la personne écrit)
startUpdateWatcher();
installPickGuard();
// Filet de sécurité : si un geste de défilement (molette, pavé tactile, clavier, doigt) ne fait pas bouger la page alors qu'elle peut défiler, on la fait défiler
installScrollRescue();
// L'appli s'ouvre sans réseau : le service worker garde les fichiers de la dernière version (module 13)
installOfflineShell();
// Sur ordinateur, la page ne se zoome plus (pincement, Ctrl + molette, Ctrl +/−/0) ; le zoom des photos reste
installPageZoomLock();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary scope="app">
    <AppProvider>
      <Root />
    </AppProvider>
  </ErrorBoundary>
);
