// Carte commune de la page Graphiques : titre, outil de choix (facultatif), contenu, note. Même style que les anciennes pages (fond, bordure, couleurs).
// Utilisé par : GraphsMissions, GraphsMoney, GraphsStock. Une carte = un carré sur grand écran (2 × 2), une colonne sur téléphone.
import React, { createContext, useContext } from 'react';
import { ChevronDown } from 'lucide-react';
import { graphNav } from '../../../utils/graphsPage';

export const graphBox = 'bg-[#0f1722] border rounded-xl border-slate-700 p-3 sm:p-4 space-y-3';
/** Application du gestionnaire : les cartes se plient (titre seul) pour une page plus légère. Absent = comme avant (toutes ouvertes). */
export interface GraphFold { open: (id: string) => boolean; toggle: (id: string) => void }
export const GraphFoldContext = createContext<GraphFold | null>(null);
export const GraphCard: React.FC<{ id: string; title: string; right?: React.ReactNode; note?: React.ReactNode; children: React.ReactNode }> = ({ id, title, right, note, children }) => {
  const fold = useContext(GraphFoldContext);
  const isOpen = fold ? fold.open(id) : true;
  return (
    <section data-graph={id} data-nav={graphNav(id)} data-graph-open={fold ? String(isOpen) : undefined} className={`${graphBox} min-w-0 ${isOpen ? 'lg:min-h-[340px]' : ''} flex flex-col`}>
      <div className="flex items-start justify-between gap-2 flex-wrap">
        {fold ? (
          <button type="button" aria-expanded={isOpen} onClick={() => fold.toggle(id)} data-graph-fold className="flex items-center gap-2 min-w-0 w-full min-h-[40px] text-left">
            <h2 data-notranslate="" className="text-sm sm:text-base font-bold text-white min-w-0 flex-1">{title}</h2>
            <ChevronDown className={`w-5 h-5 shrink-0 text-slate-300 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        ) : <h2 data-notranslate="" className="text-sm sm:text-base font-bold text-white min-w-0">{title}</h2>}
        {isOpen && right}
      </div>
      {isOpen && <div className="space-y-3 flex-1 min-w-0">{children}</div>}
      {isOpen && note && <p data-notranslate="" className="text-[11px] text-slate-500">{note}</p>}
    </section>
  );
};
/** Petit choix à deux boutons dans l'en-tête d'une carte (ex. « Avec salaires » / « Caisse »). */
export const GraphToggle: React.FC<{ value: string; onChange: (v: string) => void; options: [string, string][]; label: string }> = ({ value, onChange, options, label }) => (
  <div className="flex gap-1" role="group" aria-label={label}>
    {options.map(([id, text]) => (
      <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
        className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold border ${value === id ? 'bg-emerald-700 border-emerald-500 text-white' : 'bg-slate-900/60 border-slate-700 text-slate-300 hover:bg-slate-800'}`}>{text}</button>
    ))}
  </div>
);
