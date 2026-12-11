// Dans le site, « Caisse » et « Stockage » ne s'affichent plus ici : elles ouvrent l'application plein écran du gestionnaire (views/GestionApp.tsx), pour ne pas mélanger avec le reste du site.
// Utilisé par : App.tsx (activeView « pos » ou « storage » pour un responsable ou un chef d'équipe autorisé). Un bouton reste affiché au cas où l'ouverture automatique serait refusée.
import React, { useEffect } from 'react';
import { ShoppingCart } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { openGestionAt, type GestionPage } from '../utils/gestionMode';

export const OpenGestion: React.FC<{ page: GestionPage }> = ({ page }) => {
  const { lang } = useApp();
  const t = (fr: string, en: string) => (lang === 'en' ? en : fr);
  useEffect(() => { openGestionAt(page); }, [page]);
  return (
    <div className="p-6 flex flex-col items-center gap-3" data-open-gestion>
      <p className="text-sm text-slate-300">{t('Ouverture de la Caisse en plein écran…', 'Opening the register in full screen…')}</p>
      <button type="button" onClick={() => openGestionAt(page)} className="min-h-[52px] px-5 rounded-xl bg-emerald-600 text-white font-bold flex items-center gap-2"><ShoppingCart className="w-5 h-5" aria-hidden="true" />{t('Ouvrir la Caisse', 'Open the register')}</button>
    </div>
  );
};
