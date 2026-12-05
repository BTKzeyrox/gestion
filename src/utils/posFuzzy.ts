// Recherche qui ressemble (C11.4) : règles pures, sans écran ni réseau. « sukre » trouve « Sucre », « lait concantré » trouve « Lait concentré », et « sez » trouve « chaisse » (même prononciation).
// Utilisé par : utils/pos.ts (searchProducts, partagée par la Caisse du responsable et celle du vendeur). Contrôlé par : npm run check:pos-fuzzy. Plan : TODO_CAISSE.md (C11.4).
//
// DEUX façons de ressembler, sur TOUS les mots de TOUS les noms (aucune liste de mots : les noms de produits sont libres) :
//  1) la FAUTE DE FRAPPE : un mot tapé de 4 lettres ou plus peut différer d'UNE faute d'un mot du nom (DEUX fautes à partir de 7 lettres). Une faute = une lettre en trop, en moins, changée, ou deux lettres voisines échangées (Damerau-Levenshtein, forme « OSA »).
//  2) la PRONONCIATION (S1) : chaque mot est transformé en « clé de prononciation » française (ch = s, ai = e, c/k/q = k, z = s, lettres doubles = une, e muet final enlevé…). Deux mots qui se prononcent pareil ont la même clé : « sez » = « chaise » = « chaisse ». Un mot tapé de 3 lettres peut ainsi trouver un nom, mais SEULEMENT par la même prononciation (jamais par une faute).
// Pendant la frappe on compare aussi au DÉBUT du mot du nom (« sukr » ≈ « sucr » de « sucre »). Un mot de 1 ou 2 lettres ne sert qu'à départager : une recherche n'est jamais floue sans au moins un mot de 3 lettres.
// Ces résultats passent toujours APRÈS les résultats exacts (c'est searchProducts qui les range au rang 4, du plus proche au moins proche grâce au « coût ») et ne sont cherchés que sur le NOM du produit.
// Coût borné pour une tablette de 2 Go : produits × mots du nom × mots tapés, avec un plafond de comparaisons par recherche (FUZZY_MAX_COMPARES) et un petit cache des clés de prononciation.

export const FUZZY_MIN_LEN = 4; // faute de frappe permise à partir de là ; en dessous : exact ou même prononciation seulement
export const FUZZY_MIN_TOKEN = 3; // une recherche n'est floue que s'il y a au moins un mot de cette longueur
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

// ---------- prononciation ----------
const KEYS = new Map<string, string>(); // petit cache : une même chaîne n'est transformée qu'une fois (la tablette fait beaucoup de recherches)
const KEYS_MAX = 20000;

/**
 * Clé de prononciation française d'un mot (déjà sans accents ni majuscules ; tout autre caractère que a-z et 0-9 est ignoré). Deux mots qui se prononcent pareil ont la même clé.
 * Simple et prévisible par choix : ce n'est pas un dictionnaire, juste des règles de sons. Les accents ne sont plus là (searchProducts les retire avant) : « lé » = « lait » = « le ».
 */
export function phoneticKey(raw: string): string {
  const hit = KEYS.get(raw);
  if (hit !== undefined) return hit;
  let s = String(raw).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''); // aussi sûr si on lui donne « Lé » : les accents sautent
  const rules: [RegExp, string][] = [
    [/(.)\1+/g, '$1'], // lettres doubles d'abord : « savonn » = « savon », « chaisse » = « chaise »
    [/sch|ch|sh/g, 's'], [/ph/g, 'f'], [/th/g, 't'], [/gn/g, 'n'],
    [/qu|ck|q|k/g, 'k'],
    [/c(?=[eiy])/g, 's'], [/c/g, 'k'],
    [/gu(?=[eiy])/g, 'G'], [/g(?=[eiy])/g, 'j'], [/G/g, 'g'],
    [/eau|au/g, 'o'], [/ou/g, 'u'], [/oi|oy/g, 'wa'], [/oeu|eu/g, 'e'],
    [/(?:ain|aim|ein|eim|in|im|yn|ym|un|um)(?![aeiouy])/g, 'I'], // « pain » = « pin »
    [/ai|ei/g, 'e'],
    [/[ae][nm](?![aeiouyI])/g, 'A'], [/o[nm](?![aeiouy])/g, 'O'], // voyelles nasales : « an », « en », « on »
    [/y/g, 'i'], [/w/g, 'v'], [/x/g, 'ks'], [/z/g, 's'], [/h/g, ''],
    [/(.)\1+/g, '$1'], // lettres doubles : « chaisse » → « chaise »
  ];
  for (const [re, to] of rules) s = s.replace(re, to);
  s = s.replace(/I/g, 'i').replace(/A/g, 'a').replace(/O/g, 'o');
  if (s.length > 2 && s.endsWith('e')) s = s.slice(0, -1); // e muet final (sauf mot très court : « le », « the »)
  if (s.length > 2 && /[tdsp]$/.test(s)) s = s.slice(0, -1); // consonne finale muette : « lait » = « lé », « riz » = « ri », « chocolat » = « chokola »
  if (KEYS.size >= KEYS_MAX) KEYS.clear();
  KEYS.set(raw, s);
  return s;
}

// ---------- ressemblance d'un mot ----------
/**
 * « Coût » de ressemblance entre un mot tapé et un mot du nom (déjà sans accents ni majuscules) : -1 = ne ressemble pas ; 0 = début de mot exact ou même prononciation ; 1 ou 2 = nombre de fautes.
 * searchProducts range les résultats approximatifs du plus petit coût au plus grand.
 */
export function wordCost(token: string, word: string): number {
  if (word.startsWith(token)) return 0;
  if (token.length < 2) return -1;
  const kt = phoneticKey(token), kw = phoneticKey(word);
  if (kt.length >= 2) {
    if (kt === kw) return 0; // même prononciation, même pour un mot très court
    if (token.length >= FUZZY_MIN_TOKEN && kt.length >= FUZZY_MIN_TOKEN && kw.startsWith(kt)) return 0; // frappe en cours, à l'oreille : « kafé » ≈ début de « kafetier »
  }
  let best = -1;
  const keep = (d: number, k: number) => { if (d <= k && (best < 0 || d < best)) best = d; };
  const k = maxFaults(token.length);
  if (k > 0) { // faute de frappe sur les lettres
    keep(osaDistance(token, word, k), k);
    if (word.length > token.length) keep(osaDistance(token, word.slice(0, token.length), k), k); // frappe en cours : « sukr » ≈ « sucr(e) »
  }
  const k2 = kt.length >= FUZZY_MIN_LEN ? maxFaults(kt.length) : 0;
  if (k2 > 0) { // faute sur la prononciation : « chokolat » ≈ « chocolat », « sokolat » ≈ « sokola »
    keep(osaDistance(kt, kw, k2), k2);
    if (kw.length > kt.length) keep(osaDistance(kt, kw.slice(0, kt.length), k2), k2);
  }
  return best;
}

/** Ce mot tapé ressemble-t-il à ce mot du nom ? (même règle que wordCost) */
export const wordMatches = (token: string, word: string): boolean => wordCost(token, word) >= 0;

/** Compteur partagé par toute une recherche : quand `left` tombe à 0, le flou s'arrête. */
export interface FuzzyBudget { left: number }
export const newBudget = (): FuzzyBudget => ({ left: FUZZY_MAX_COMPARES });

/**
 * Coût total d'un nom pour une recherche : somme des coûts de chaque mot tapé (le meilleur mot du nom pour chacun). -1 = ce nom ne ressemble pas.
 * -1 aussi s'il n'y a aucun mot de 3 lettres ou plus (pas de flou sur de trop courts mots) ou si le plafond de comparaisons est atteint.
 */
export function fuzzyNameCost(tokens: string[], words: string[], budget: FuzzyBudget): number {
  if (!tokens.some(t => t.length >= FUZZY_MIN_TOKEN)) return -1;
  let total = 0;
  for (const t of tokens) {
    let best = -1;
    for (const w of words) {
      if (budget.left <= 0) return -1;
      budget.left--;
      const c = wordCost(t, w);
      if (c >= 0 && (best < 0 || c < best)) { best = c; if (c === 0) break; }
    }
    if (best < 0) return -1;
    total += best;
  }
  return total;
}

/** Tous les mots tapés se retrouvent-ils à la ressemblance près parmi les mots du nom ? */
export const fuzzyNameMatches = (tokens: string[], words: string[], budget: FuzzyBudget): boolean => fuzzyNameCost(tokens, words, budget) >= 0;
