// Caisse : pastille d'un produit SANS photo (première lettre + une couleur stable), à la place de l'icône « image barrée » qui ressemblait à une image cassée.
// Utilisé par : components/pos/PosProductCard.tsx. Contrôlé par : npm run check:pos-layout.
// Pour modifier : la couleur ne dépend que du nom (le même produit a toujours la même couleur) ; `TILE_TONES` doit rester une liste de classes Tailwind écrites en entier (sinon elles ne sont pas fabriquées).
export const TILE_TONES = [
  'bg-emerald-900/50 text-emerald-200', 'bg-sky-900/50 text-sky-200', 'bg-violet-900/50 text-violet-200',
  'bg-amber-900/40 text-amber-200', 'bg-rose-900/40 text-rose-200', 'bg-teal-900/50 text-teal-200',
] as const;

/** Lettre et couleur de la pastille d'un produit. Nom vide ou sans lettre : « ? ». Gère les lettres accentuées et « Œ ». */
export function tileOf(name: unknown): { letter: string; tone: string } {
  const s = String(name ?? '').trim();
  const first = Array.from(s)[0] || '';
  const letter = /[\p{L}\p{N}]/u.test(first) ? first.toLocaleUpperCase('fr') : '?';
  let h = 0;
  for (const ch of s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) % 100003;
  return { letter, tone: TILE_TONES[h % TILE_TONES.length] };
}
