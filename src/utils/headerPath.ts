// Chemin de l'en-tête (« Gestion Pro › Missions › À valider ») : règles pures, sans écran. Contrôlé par scripts/check-form-wide.ts.
// Utilisé par : components/HeaderPath.tsx. Les noms viennent du menu (menuGroups.ts), jamais de texte écrit en double.
import { menuFor, locate, type MenuGroup, type MenuTab } from './menuGroups';
import { goToEntry, goToTab } from './menuNav';

const EXTRA: Record<string, [string, string]> = { notifications: ['Notifications', 'Notifications'], operator: ['Opérateur', 'Operator'], profile: ['Profil', 'Profile'] };
export interface PathPart { key: string; label: string; group?: string; go?: () => void }

/** Les morceaux du chemin : Gestion Pro › Entrée › Onglet (l'onglet n'est ajouté que si l'entrée en a plusieurs). */
export function pathOf(role: unknown, view: string, hiddenCsv: unknown, statsTab: string, lang: 'fr' | 'en', navigate: (v: string) => void): PathPart[] {
  const parts: PathPart[] = [{ key: 'root', label: 'Gestion Pro', go: () => navigate('feed') }];
  const hit = locate(role, view, hiddenCsv, statsTab);
  if (!hit) { const x = EXTRA[view]; if (x) parts.push({ key: view, label: lang === 'en' ? x[1] : x[0] }); return parts; }
  const g: MenuGroup | undefined = menuFor(role, hiddenCsv).find(m => m.id === hit.group);
  if (!g) return parts;
  const tb: MenuTab | undefined = g.tabs.find(x => x.id === hit.tab);
  const gl = lang === 'en' ? g.en : g.fr, tl = tb ? (lang === 'en' ? tb.en : tb.fr) : '';
  parts.push({ key: g.id, label: gl, group: g.id, go: () => goToEntry(g, hit.tab, navigate) });
  if (tb && g.tabs.length > 1 && tl !== gl) parts.push({ key: `${g.id}/${tb.id}`, label: tl, go: () => goToTab(tb, navigate) });
  return parts;
}
