// Caisse du vendeur : quelle zone est affichée, quels produits elle montre, et comment on passe d'une zone à l'autre. Règles pures, sans écran ni réseau.
// La barre des noms de zones (« Favoris », puis chaque zone) n'apparaît que s'il y a au moins DEUX zones : avec « Accueil » seule, la page de vente reste comme avant.
// Pendant une recherche, tous les produits sont cherchés (toutes zones) : on ne reste pas bloqué dans une zone. Utilisé par : views/PosSellerPage.tsx. Contrôlé par : npm run check:zone-plan.
import { HOME_ID, cleanOrder, neighbor, sellableIn, zoneById, zoneFor, zonesInOrder, type ZoneDir, type ZoneGrid } from './zonePlan';

export const FAV_VIEW = 'fav'; // « zone » spéciale : les produits favoris, de toutes les zones
export interface ViewItem { id: string; kind: 'fav' | 'zone'; name: string; blocked: boolean }
export interface ZoneProduct { id: string; zone_id?: string; favorite?: boolean; zone_order?: number; name?: string }

/** La barre des zones se montre seulement avec au moins deux zones. */
export const showZoneBar = (g: ZoneGrid): boolean => zonesInOrder(g).length > 1;

/** Les choix de la barre, dans l'ordre : « Favoris » d'abord, puis les zones (ordre de lecture du plan). */
export function viewItems(g: ZoneGrid, favName: string): ViewItem[] {
  return [{ id: FAV_VIEW, kind: 'fav', name: favName, blocked: false }, ...zonesInOrder(g).map(z => ({ id: z.id, kind: 'zone' as const, name: z.name, blocked: z.status === 'blocked' }))];
}

/** Une vue qui n'existe plus (zone supprimée, autre stockage) revient dans « Accueil ». */
export const resolveView = (g: ZoneGrid, view: string): string => (view === FAV_VIEW ? FAV_VIEW : zoneById(g, view) ? view : HOME_ID);

/** Ce produit est-il montré dans cette vue ? Favoris = les favoris ; une zone = ses produits (sans zone ou zone inconnue = « Accueil »). */
export const inView = (g: ZoneGrid, view: string, p: ZoneProduct): boolean => (resolveView(g, view) === FAV_VIEW ? p.favorite === true : zoneFor(g, p.zone_id) === resolveView(g, view));

/** Vue voisine en glissant : +1 = la suivante, -1 = la précédente ; pas de boucle (au bout, on reste). */
export function stepView(g: ZoneGrid, view: string, d: 1 | -1): string {
  const ids = viewItems(g, '').map(i => i.id);
  const at = ids.indexOf(resolveView(g, view));
  return ids[Math.min(Math.max(at + d, 0), ids.length - 1)];
}

/** Le produit est-il dans une zone bloquée (donc pas vendable) ? */
export const isBlockedProduct = (g: ZoneGrid, p: ZoneProduct | undefined): boolean => !!p && !sellableIn(g, p.zone_id);

/** Nom de la zone d'un produit (pour l'écrire sur sa carte pendant une recherche). */
export const zoneNameOf = (g: ZoneGrid, p: ZoneProduct): string => zoneById(g, zoneFor(g, p.zone_id))?.name ?? '';

/** Produits à chercher : pendant une recherche, tous ; sinon ceux de la vue. */
export const productsInView = <P extends ZoneProduct>(g: ZoneGrid, view: string, products: P[], searching: boolean): P[] => (searching ? products : sortInZone(products.filter(p => inView(g, view, p)))); // dans l'ordre de la zone ; le tri choisi dans la Caisse passe avant

/** Glissement dans la grille : on va vers la zone voisine dans le sens demandé (l = gauche, r = droite, u = haut, d = bas du PLAN). Au bord, vers une case vide ou une zone bloquée : on reste.
 *  « Favoris » n'est plus dans la barre (le header de la Caisse a déjà son bouton Favoris) : à gauche de la première zone, on reste. */
export function gridStep(g: ZoneGrid, view: string, dir: ZoneDir): string {
  const v = resolveView(g, view);
  const first = zonesInOrder(g)[0]?.id;
  if (v === FAV_VIEW) return dir === 'r' && first ? first : v;
  const next = neighbor(g, v, dir);
  if (next) return next;
  return v;
}

/** Ordre des produits d'une zone : les numérotés d'abord (1, 2, 3…), puis les autres par nom ; à numéro égal, par nom. */
export const compareInZone = (a: ZoneProduct, b: ZoneProduct): number =>
  (cleanOrder(a.zone_order) || 1e9) - (cleanOrder(b.zone_order) || 1e9) || String(a.name ?? '').localeCompare(String(b.name ?? ''), 'fr');
export const sortInZone = <P extends ZoneProduct>(products: P[]): P[] => [...products].sort(compareInZone);
