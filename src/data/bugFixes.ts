// Liste des bugs corrigés. À CHAQUE correction d'un bug du Journal des erreurs, ajouter une ligne ici (la plus récente en haut).
// - match : morceau de texte (expression régulière, sans casse) à retrouver dans le message ou le détail technique de l'erreur ;
// - fixedAt : heure (UTC) où la correction est en ligne ; une erreur vue AVANT passe toute seule en « Corrigée » ;
//   la même erreur vue APRÈS reste « Ouverte » avec la mention « Revenue après correction » ;
// - version : numéro court du commit du correctif ; note : une phrase simple.
export interface BugFix { match: string; fixedAt: string; version: string; note: string }

export const BUG_FIXES: BugFix[] = [
  // (liste de Gestion : vide au départ ; ajouter ici chaque bug corrigé, le plus récent en haut)
];
