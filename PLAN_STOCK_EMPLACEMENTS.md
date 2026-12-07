# Plan : emplacements du stock (étages, boîtes, cubes) — page vendeur

> État : **PLAN seulement. Aucun code n'est écrit.** On code seulement après le « GO » de BTK.

## Le besoin (mots de BTK)
- Il y a des **étages** pour placer le stockage.
- Il y a des **boîtes** ou des **cubes** pour faciliter l'emplacement d'un produit.
- Le **vendeur configure tout lui-même** : il crée, renomme, supprime.
- Le vendeur peut **déplacer** chaque cube ou boîte, et **changer la forme**.

## Ce que le vendeur peut faire
1. Créer, renommer et supprimer des étages.
2. Créer, renommer et supprimer des boîtes et des cubes dans un étage.
3. Déplacer un cube ou une boîte sur le plan (glisser-déposer, souris ou doigt).
4. Changer la forme (carré, rectangle, grande boîte, petit cube), la taille et la couleur.
5. Placer un produit dans un cube.
6. Chercher un produit : son cube s'allume sur le plan et l'emplacement est écrit.

## Fichiers concernés (déjà dans le dépôt)
- `src/views/SellerApp.tsx` : appli vendeur.
- `src/views/PosSellerPage.tsx` : page de vente en caisse.

## Le travail est coupé en deux parties

### Partie A : sans base de données (Claude peut la faire seul)
- A1. Écran « plan du stock » : étages, cubes, boîtes.
- A2. Déplacer, changer forme / taille / couleur.
- A3. Recherche d'un produit avec son cube qui s'allume.
- A4. Données gardées dans le navigateur ou en données de test, prêtes à brancher sur la base.

### Partie B : avec la base (BTK colle et lance le script dans Supabase)
- B1. Claude écrit un script SQL **qui ajoute seulement, ne supprime rien** : tables des étages, des cubes (position, forme, taille, couleur) et lien produit → cube.
- B2. BTK colle le script dans l'éditeur SQL de Supabase, le lance, et dit si ça a marché.
- B3. Claude branche l'écran sur ces tables.
- Avant B1 : lire comment les produits et le stock sont enregistrés aujourd'hui, pour que les nouvelles tables s'accrochent bien (lecture seule).

## Règles à garder
- Pas de code sans « GO ». « GO A » = partie A. « GO B1 » = le script SQL. « GO » = tout, dans l'ordre.
- Une étape finie = un commit + `npm run build` qui passe + `GUIDE_SITE.md` mis à jour.
- Le script SQL ne supprime aucune donnée. Toute action qui efface demande d'abord l'accord précis de BTK.
- Aucun mot de passe, clé ou token dans le dépôt.

## Cases à cocher
- [ ] Plan validé par BTK (GO)
- [ ] A1 écran plan du stock
- [ ] A2 déplacer, forme, taille, couleur
- [ ] A3 recherche et cube qui s'allume
- [ ] A4 données locales prêtes à brancher
- [ ] B1 script SQL écrit
- [ ] B2 script lancé par BTK dans Supabase
- [ ] B3 écran branché sur la base
- [ ] `GUIDE_SITE.md` mis à jour
