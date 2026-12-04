// Navigation au clavier dans une liste de suggestions (recherche de l'en-tête).
// -1 = aucune ligne choisie. ↓ descend, ↑ monte (↑ sur la 1re ligne revient au champ), on tourne en boucle.
export const nextIndex = (cur: number, len: number, key: string): number => {
  if (len <= 0) return -1;
  if (key === 'ArrowDown') return cur < 0 || cur >= len - 1 ? 0 : cur + 1;
  if (key === 'ArrowUp') return cur <= 0 ? len - 1 : cur - 1;
  if (key === 'Home') return 0;
  if (key === 'End') return len - 1;
  return cur;
};
