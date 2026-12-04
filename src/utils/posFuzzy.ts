// Recherche qui pardonne les fautes (C11.4) : règles pures, sans écran ni réseau. « sukre » trouve « Sucre », « lait concantré » trouve « Lait concentré ».
// Utilisé par : utils/pos.ts (searchProducts, partagée par la Caisse du responsable et celle du vendeur). Contrôlé par : npm run check:pos-fuzzy. Plan : TODO_CAISSE.md (C11.4).
//
// Règle : un mot tapé de 4 lettres ou plus peut différer d'UNE faute d'un mot du nom (DEUX fautes à partir de 7 lettres). Une faute = une lettre en trop, en moins, changée, ou deux lettres voisines échangées (distance de Damerau-Levenshtein, forme « OSA »).
// Un mot de moins de 4 lettres reste EXACT (« sel » ne trouve pas « sol »). Pendant la frappe on compare aussi au DÉBUT du mot du nom (« sukr » ≈ « sucr » de « sucre »).
// Ces résultats passent toujours APRÈS les résultats exacts (c'est searchProducts qui les range au rang 4) et ne sont cherchés que sur le NOM du produit.
// Coût borné pour une tablette de 2 Go : nombre de produits × mots du nom × mots tapés, avec un plafond de comparaisons par recherche (FUZZY_MAX_COMPARES) ; jamais de flou sans au moins un mot de 4 lettres.

export const FUZZY_MIN_LEN = 4; // en dessous : exact seulement
export const FUZZY_LONG_LEN = 7; // à partir de là : 2 fautes permises
export const FUZZY_MAX_COMPARES = 60000; // plafond de comparaisons mot tapé / mot du nom pour UNE recherche ; au-delà on s'arrête (les résultats exacts restent complets)

/** Nombre de fautes permises pour un mot tapé de cette longueur. */
export const maxFaults = (len: number): number => (len < FUZZY_MIN_LEN ? 0 : len >= FUZZY_LONG_LEN ? 2 : 1);

/** Distance de Damerau-Levenshtein (OSA) entre deux mots, arrêtée dès qu'elle dépasse `max` (rend alors max + 1). */
export function osaDistance(a: string, b: string, max: number): number {
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  if (a === b) return 0;
  let prev2: number[] = [];
  let prev: number[] = Array.from({ length: lb + 1 }, (_, j) => j);
  for (let i = 1; i <= la; i++) {
    const cur: number[] = [i];
    let rowMin = i;
    for (let j = 1; j <= lb; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a.charCodeAt(i - 1) === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) v = Math.min(v, prev2[j - 2] + 1); // deux lettres voisines échangées
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[lb] > max ? max + 1 : prev[lb];
}

/** Ce mot tapé (déjà sans accents ni majuscules) ressemble-t-il à ce mot du nom ? Exact (début de mot) ou à `maxFaults` fautes près, du mot entier ou de son début de même longueur. */
export function wordMatches(token: string, word: string): boolean {
  if (word.startsWith(token)) return true;
  const k = maxFaults(token.length);
  if (k === 0) return false;
  if (osaDistance(token, word, k) <= k) return true;
  return word.length > token.length && osaDistance(token, word.slice(0, token.length), k) <= k; // frappe en cours : « sukr » ≈ « sucr(e) »
}

/** Compteur partagé par toute une recherche : quand `left` tombe à 0, le flou s'arrête. */
export interface FuzzyBudget { left: number }
export const newBudget = (): FuzzyBudget => ({ left: FUZZY_MAX_COMPARES });

/**
 * Tous les mots tapés se retrouvent-ils (à la faute près) parmi les mots du nom ?
 * Faux s'il n'y a aucun mot de 4 lettres ou plus (pas de flou sur de trop courts mots), ou si le plafond de comparaisons est atteint.
 */
export function fuzzyNameMatches(tokens: string[], words: string[], budget: FuzzyBudget): boolean {
  if (!tokens.some(t => t.length >= FUZZY_MIN_LEN)) return false;
  for (const t of tokens) {
    let found = false;
    for (const w of words) {
      if (budget.left <= 0) return false;
      budget.left--;
      if (wordMatches(t, w)) { found = true; break; }
    }
    if (!found) return false;
  }
  return true;
}
