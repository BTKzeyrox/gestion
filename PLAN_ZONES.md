# Plan de zones de la Caisse (remplace l'ancien « plan du stock »)

Décidé avec BTK le 11/12/2026. L'ancien plan (étages, cubes, boîtes) est retiré (phase 5).

## En deux mots
- Un **plan par stockage** : une grille de zones (6 colonnes × 6 lignes au plus, 36 zones au plus). Chaque zone a un nom, une couleur, une place, et peut être **bloquée**.
- Chaque produit est dans **une zone** : champ `zone_id` sur le produit. Un produit **sans zone** (ou dont la zone n'existe plus) est dans **« Accueil »**.
- **« Accueil »** existe toujours : elle ne se supprime pas et ne se bloque pas.
- Le plan ne contient **jamais** un produit, un prix, un stock ni un montant : seulement la grille.

## Où c'est
| Quoi | Fichier |
|---|---|
| Règles (grille, zones, lignes, colonnes, bloquer, supprimer) | `src/utils/zonePlan.ts` |
| Vue de la Caisse (zone affichée, Favoris, glisser, zone bloquée) | `src/utils/zoneView.ts`, `src/utils/useSwipe.ts` |
| Lire la grille + copie sur l'appareil | `src/utils/useZoneGrid.ts` |
| Barre des noms de zones (page de vente) | `src/components/pos/PosZoneBar.tsx` |
| Réglages → Zones : vue plan et modification | `src/components/pos/PosZonePlanEditor.tsx` |
| Champ « Zone » d'un produit | `src/components/ZonePicker.tsx` (fiche produit du site, « Nouveau produit » de la Caisse) |
| Serveur : routes `pos-plan` et `pos-plan-save`, `gridClean`, `cleanProduct` (zone_id) | `supabase/functions/df-api/index.ts` (bloc STOCKPLAN) |
| Base : table `df_stock_plans` (clé `grid` dans le plan) et ses deux fonctions | `supabase/migrations/20261207_create_df_stock_plans.sql` (rien à changer : la base garde la clé `grid` telle quelle) |

## Règles à connaître
- **Enregistrement** : chaque changement part tout de suite au serveur avec la version de départ. Si quelqu'un a enregistré entre-temps : `conflict`, rien n'est écrit, le site montre la version du serveur.
- **Sans réseau** : la dernière grille connue (copie sur l'appareil) sert pour la Caisse ; on ne peut modifier le plan qu'avec le réseau.
- **Zone bloquée** : grisée, cadenas, ses produits ne s'ajoutent pas au ticket. Ce blocage est contrôlé sur l'écran de la Caisse (pas par le serveur).
- **Supprimer une zone** : ses produits reviennent dans « Accueil » (rien n'est effacé, rien n'est écrit sur eux).
- **Lignes et colonnes** : on n'enlève que la dernière ligne ou colonne, et seulement si elle est vide.
- La base exige encore la clé `floors` (tableau) dans le plan : le site et le serveur l'écrivent toujours vide.

## Contrôles
`npm run check:zone-plan` (règles, vue de la Caisse, enregistrement par le site), `npm run check:stock-plan-server` (routes, nettoyage identique au site, SQL), `npm run check:stock-plan-sql`. Essai en faux navigateur : `npm run test:dom:zone-plan`.

## Glissement en grille et pincement (page de vente du vendeur)
- Glisser à gauche ou à droite suit la **grille** : la zone voisine dans le sens du doigt, comme sur le plan (`gridStep` dans `src/utils/zoneView.ts`). Au bord, vers une case vide ou une zone bloquée : on reste. « Favoris » reste avant la première zone.
- Le glissement vers le haut ou le bas n'est pas pris : il serait confondu avec le défilement de la liste des produits. Pour aller en haut ou en bas du plan : la barre des zones, ou le plan.
- **Pincer à deux doigts** (ou pincement du pavé tactile = molette + Ctrl) ouvre le plan des zones (Réglages → Zones) ; toucher une zone l'ouvre (`src/utils/usePinchPlan.ts`). Actif seulement sur la page du Vendeur et seulement quand le stockage a au moins deux zones.
- Contrôlé par : `npm run check:zone-plan`.

## Caisse du responsable (admin)
- La Caisse du responsable (`views/admin/PosPage.tsx`) a les mêmes zones que celle du Vendeur, pour le stockage qui vend : barre des zones, glissement en grille, pincement (ou pincement du pavé tactile), et un bouton « Plan » qui ouvre le plan en plein écran (le même éditeur que Réglages → Zones du Vendeur : le responsable peut y créer, déplacer, bloquer ou supprimer des zones).
- « Accueil » seule (aucune autre zone) = la Caisse reste comme avant. Une zone bloquée : ses produits ne se vendent pas. En recherche : tous les produits, toutes zones.
- Contrôlé par : `npm run check:zone-plan`.

## Pincement sur mobile : événements tactiles
- Le pincement lit les événements **tactiles** (`touchstart`/`touchmove`), pas les événements « pointeur ». Sur mobile, dès que deux doigts bougent un peu en vertical, le navigateur croit à un défilement et envoie `pointercancel` : le geste était perdu avant d'être détecté. Les événements tactiles, eux, continuent d'arriver.
- Contrôlé par : `npm run test:dom:pinch-plan` (essai manuel, jsdom) et `npm run check:zone-plan`.

## Header : « Vue plan » à la place de la barre des zones (2026-12-13)
- La barre « Favoris · 1 · 2 … » est retirée des deux Caisses : elle doublait le bouton « Favoris » du header et montrait les numéros de zones. On passe d'une zone à l'autre en glissant ou en pinçant ; le header (`PosTopBar`, prop `onPlan`) a un bouton « Vue plan » entre la calculatrice et l'engrenage, visible seulement s'il y a au moins deux zones.
- Vendeur : « Vue plan » ouvre Réglages → Zones. Responsable : le plan en plein écran. Toucher une zone l'ouvre.
- À gauche de la première zone on reste (plus de « Favoris » avant elle). `PosZoneBar` est gardé mais n'est plus affiché.

## Numéros et déplacement des produits (phase A, 2026-12-13)
- **Numéro d'une zone** (`order`, 1 à 9999, facultatif, écrit sur la zone dans le plan) : sert aux **listes** de zones (`zonesByNumber` : les numérotées d'abord, puis l'ordre du plan). Le glissement entre zones suit toujours la **grille** (la place), pas le numéro.
- **Numéro d'un produit dans sa zone** (`zone_order`, 1 à 9999, facultatif, écrit sur le produit) : le 1 s'affiche en premier (`sortInZone` : les numérotés d'abord, puis par nom). Déplacer un produit garde son numéro.
- **Route `pos-zone-assign`** (POST, vendeur, responsable, opérateur autorisé) : `{ storage_id, items: [{ product_id, zone_id?, order? }] }`, 1 à 50 produits, **tout ou rien**. `zone_id` vide, `null` ou `home` = enlever la zone ; `order` `null` ou `0` = enlever le numéro ; clé absente = ne pas toucher. Le serveur ne change que `zone_id` et `zone_order` (jamais un prix, un stock ou un nom), refuse une zone qui n'est pas dans le plan du stockage, un produit archivé ou inconnu, un produit d'un autre stockage (un vendeur est limité au sien). Nettoyage de la demande : `cleanAssign` (site) = `posAssignClean` (serveur), comparés au hasard.
- Rien d'écrit dans le plan lors d'un déplacement de produit : seulement sur les produits. Pas de ligne dans le journal (audit).
- Les écrans (Réglages → Zones : liste des produits, numéros, sélection multiple ; champ « Ordre » du site) viennent aux phases B et C.

## Phase B : « Produits de la zone » (2026-12-13)
- Réglages → Zones → **Modifier** → choisir une zone → **« Produits de la zone »** (`ZoneProductsPanel` dans `PosZonePlanEditor`) : la liste des produits de la zone, avec une case à cocher, un **numéro dans la zone** (1 à 9999, facultatif) et un choix de **zone** pour déplacer le produit tout de suite ; plusieurs produits cochés se déplacent **d'un coup** (50 au plus). Tout passe par `db.posZoneAssign` (route `pos-zone-assign`, tout ou rien) ; sans réseau ou refusé : rien ne change, un message le dit. Après un changement, la page vendeur recharge ses produits (`loadProducts`) et la Caisse du responsable se resynchronise (`db.refreshNow`).
- **Ordre sur les pages de vente** : `productsInView` range les produits d'une zone avec `sortInZone` (numérotés d'abord, puis par nom). En recherche : tous les produits, sans ce tri. Le tri choisi dans la Caisse (Favoris, plus vendus…) passe avant.
- Contrôlé par : `npm run check:zone-plan` et `npm run test:dom:zone-products` (essai manuel, jsdom).

## Correctif : effacer la zone ou le numéro d'un produit (2026-12-14)
- Défaut trouvé : dans la fiche produit, remettre un produit dans « Accueil » ou effacer son numéro n'envoyait RIEN au serveur pour ces champs (la clé était enlevée), et le serveur GARDE la zone et le numéro enregistrés quand l'envoi n'en parle pas (`cleanProduct`) : l'ancienne zone ou l'ancien numéro revenait à la prochaine synchronisation.
- Correction (`updateProduct`, `src/db/parts/stock.ts`) : un effacement laisse un marqueur vide sur le produit (`zone_id: ''`, `zone_order: 0`) jusqu'à la prochaine synchro. Le serveur lit « vide ou 0 » comme « plus de zone / plus de numéro ». Plus aucun marqueur quand il n'y avait déjà plus rien.
- Contrôlé par : `npm run check:zone-plan` (simule le site ET le vrai `cleanProduct` du serveur ; il échoue sans la correction).
- Aide du site (`siteKnowledge.ts`) et `GUIDE_SITE.md` : « Vue plan », glissement dans la grille, pincement, « Ordre dans la zone », « Produits de la zone ».

## Photo de la boutique : bandeau de la Caisse (2026-12-15)
- La Caisse du vendeur et celle du responsable ont un **bandeau** (`ShopBanner`) en haut : la photo et le nom, pour que la Caisse ressemble à une boutique. Sans photo nulle part : rien.
- **Quelle photo** (`src/utils/shopBanner.ts`) : la photo **propre au stockage** si elle existe (fenêtre « Stockages » → « Photo de ce stockage » / « Changer la photo du stockage » / « Retirer », avec le nom du stockage), sinon celle de **« Ma boutique »** (Réglages ; `shop_photo` / `shop_name` du réglage `pos`, avec le nom de la boutique), sinon aucun bandeau.
- Règle de la photo d'un stockage (`src/utils/shopPhoto.ts`, identique sur le serveur, bloc STOCK_SPACES de `df-api`) : JPEG, PNG ou WebP en `data:` de 120 000 caractères au plus, ou adresse `https` de 500 caractères au plus ; tout le reste = pas de photo. Le site réduit la photo choisie (960 px puis moins) jusqu'à ce qu'elle tienne. Le serveur GARDE la photo enregistrée quand un envoi n'en parle pas (ancien écran, simple renommage) ; seul `photo_url: ''` l'enlève.
- Le vendeur reçoit la photo avec `pos-products` (champ `spaces`) : **seulement celle de son stockage** quand le sien est fixé (elles pèsent), la garde sur l'appareil (`df-shop-photo-<id>`) et l'affiche sans réseau ; elle disparaît si le responsable l'enlève.
- Contrôlé par : `npm run check:shop-photo`, `npm run check:stock-spaces`, `npm run check:pos-server`.
