# Plan : emplacements du stock (étages, boîtes, cubes) — page vendeur

> État : **Partie A faite** (sans base de données, plan gardé sur l'appareil). **Partie B pas commencée** (script SQL pour Supabase). Pas encore essayé sur un vrai téléphone ou une vraie tablette : voir « À essayer par BTK » en bas.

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
- [x] Plan validé par BTK (GO)
- [x] A1 écran plan du stock (bouton « Plan du stock » dans la Caisse du vendeur)
- [x] A2 déplacer, forme, taille, couleur
- [x] A3 recherche et cube qui s'allume (+ emplacement écrit sur la carte du produit)
- [x] A4 données locales prêtes à brancher (seul fichier à changer en partie B : `src/utils/stockPlanDevice.ts`)
- [ ] B1 script SQL écrit
- [ ] B2 script lancé par BTK dans Supabase
- [ ] B3 écran branché sur la base
- [x] `GUIDE_SITE.md` mis à jour

## À essayer par BTK (seul BTK peut le faire)
- Ouvrir la Caisse du vendeur sur un vrai téléphone et une tablette : bouton « Plan du stock », créer un étage, un cube, le glisser avec le doigt.
- Vérifier que la page ne défile pas pendant qu'on glisse un cube, et que le plan est assez grand sur téléphone en portrait.
- Chercher un produit rangé : son cube doit s'allumer.

## Ce qui a été vérifié (honnêtement)
- `npm run build` passe ; `npm run check:stock-plan` 61/61 ; essai de glissement dans un faux navigateur (jsdom) `npm run test:dom:stock-plan` 33/33. Les deux échouent bien quand on casse volontairement la règle « pas de chevauchement ».
- Les contrôles `check:pos-seller`, `check:pos-layout`, `check:pos-topbar`… passent toujours. Déjà en échec AVANT ce travail (pas touchés) : `check:seller-role` (3), `check:pos-settings` (1), `check:pos-repeat` (1), `check:guide` (fichier `supabase/setup-complete.sql` cité mais introuvable).
- PAS essayé sur un vrai appareil.
