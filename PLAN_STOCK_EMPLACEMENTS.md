# Plan : emplacements du stock (étages, boîtes, cubes) — page vendeur

> État : **A faite. B1 faite. B3 écrite et testée (code poussé), PAS encore déployée** (serveur `df-api` à redéployer par BTK). B2 : BTK a lancé le script SQL, la vérification (`select public.df_get_stock_plan('main');`) reste à confirmer. Pas essayé sur un vrai téléphone.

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
- [x] B1 script SQL écrit : `supabase/migrations/20261207_create_df_stock_plans.sql` (une table `df_stock_plans` + 2 fonctions ; AJOUTE seulement, ne touche à aucune table existante)
- [x] B2 script lancé par BTK dans Supabase (BTK a dit « done » ; réponse de la vérification à confirmer)
- [x] B3 écran branché sur la base (code) : routes `pos-plan` et `pos-plan-save` dans `df-api`, hook `useStockPlan` partagé, copie sur l'appareil, conflit, hors ligne
- [ ] B3 déployée : redéployer `df-api` (voir « B3 — déploiement » ci-dessous)
- [x] `GUIDE_SITE.md` mis à jour

## B2 — mode d'emploi pour BTK (lancer le script dans Supabase)
1. Supabase, projet **`blvuwirzmtmlehafnvew`** (vérifier l'adresse dans le navigateur) → **SQL Editor** → New query. Lancer  `select public.df_take_backup();`  (c'est la sauvegarde ; elle répond un numéro : le noter).
2. Ouvrir le fichier `supabase/migrations/20261207_create_df_stock_plans.sql` (sur GitHub, bouton « Copy raw file »), tout copier, coller dans une nouvelle requête, **Run**. Réponse attendue : « Success. No rows returned ».
3. Vérifier, une requête à la fois :
   - `select public.df_get_stock_plan('main');`  → attendu : `{"plan": {"floors": []}, "version": 0}`
   - `select count(*) from public.df_stock_plans;`  → attendu : `0`
   - `select proname from pg_proc where proname in ('df_get_stock_plan','df_save_stock_plan') order by 1;`  → attendu : 2 lignes
4. Dire à Claude « B2 fait » (ou coller le message d'erreur s'il y en a un). Le script peut être relancé sans dégât. Retour en arrière : voir les 3 lignes `drop` en haut du fichier.
Rien ne change à l'écran tant que B3 (routes du serveur + branchement de l'écran) n'est pas fait : le plan reste sur l'appareil.

## B3 — déploiement (BTK)
**Projet Supabase de `gestion` : `blvuwirzmtmlehafnvew`** (https://supabase.com/dashboard/project/blvuwirzmtmlehafnvew). Ne JAMAIS viser `fvkusbdhetxleimtdzqm` : c'est le projet de l'autre site (Nprojet). Le SQL (B2) et le serveur vont dans CE projet-là.
`df-api` est en PLUSIEURS fichiers (`index.ts`, `totp.ts`, `accounting.ts`, `site-config.ts`) : coller seulement `index.ts` dans le tableau de bord ne suffit pas. On envoie tout le dossier avec `npm run deploy:server`.
Le site (GitHub/Vercel) appelle déjà `pos-plan` et `pos-plan-save` ; tant que `df-api` n'est pas redéployé, le plan marche sur l'appareil mais affiche « Le plan n'a pas pu être enregistré » (rien n'est perdu : les changements restent « à envoyer »).
1. Vérifier le SQL (B2), dans le projet `blvuwirzmtmlehafnvew` : `select public.df_get_stock_plan('main');` → `{"plan": {"floors": []}, "version": 0}`. Si « function does not exist » : le script B2 a été lancé dans un autre projet ; le relancer dans le bon (et dans l'autre projet, retirer la table vide avec les lignes `drop` du fichier SQL).
2. Sauvegarde : `select public.df_take_backup();` (noter le numéro).
3. Remise vendeur (déjà dans le serveur) : `select count(*) from pg_proc where proname = 'df_make_sale' and pronargs = 8;` → `1` = migration `20261207_sale_discount.sql` déjà lancée ; `0` = la lancer AVANT de redéployer le serveur (sinon les ventes échouent : le serveur appelle `df_make_sale` avec la remise).
4. Envoyer le serveur, sur un ordinateur avec Node 20+ et git : `git clone https://github.com/BTKzeyrox/gestion.git` (ou `git pull`), `cd gestion`, `npm ci`, puis `SUPABASE_ACCESS_TOKEN=sbp_... npm run deploy:server -- --confirm-ref blvuwirzmtmlehafnvew` (sous Windows PowerShell : `$env:SUPABASE_ACCESS_TOKEN="sbp_..."` puis `npm run deploy:server -- --confirm-ref blvuwirzmtmlehafnvew`). Le token se crée dans Supabase → Account → Access Tokens ; le révoquer ensuite. `--dry-run` montre ce qui serait envoyé sans rien envoyer. Le script finit par un test de santé : « Serveur en ligne ».
5. Essayer : Caisse vendeur → « Plan du stock » → créer un étage et un cube → la ligne d'état dit « ✓ Plan enregistré, partagé avec les autres appareils » ; sur un 2e appareil, le même plan apparaît.
6. Retour en arrière du serveur : renvoyer la version précédente du dossier (`git checkout <commit précédent> -- supabase/functions/df-api` puis `npm run deploy:server`). La table et les fonctions SQL peuvent rester.

## À essayer par BTK (seul BTK peut le faire)
- Ouvrir la Caisse du vendeur sur un vrai téléphone et une tablette : bouton « Plan du stock », créer un étage, un cube, le glisser avec le doigt.
- Vérifier que la page ne défile pas pendant qu'on glisse un cube, et que le plan est assez grand sur téléphone en portrait.
- Chercher un produit rangé : son cube doit s'allumer.

## Ce qui a été vérifié (honnêtement)
- `npm run build` passe ; `npm run check:stock-plan` 61/61 ; essai de glissement dans un faux navigateur (jsdom) `npm run test:dom:stock-plan` 33/33. Les deux échouent bien quand on casse volontairement la règle « pas de chevauchement ».
- Les contrôles `check:pos-seller`, `check:pos-layout`, `check:pos-topbar`… passent toujours. Déjà en échec AVANT ce travail (pas touchés) : `check:seller-role` (3), `check:pos-settings` (1), `check:pos-repeat` (1), `check:guide` (fichier `supabase/setup-complete.sql` cité mais introuvable).
- PAS essayé sur un vrai appareil.
- B1 : `npm run check:stock-plan-sql` 30/30 (lit le fichier : ajout seulement, droits, mêmes limites que le site). `npm run test:sql:stock-plan` 64/64 dans un VRAI Postgres (PGlite) : migration lancée deux fois, versions, conflit (rien d'écrit), refus, droits d'`anon` / `authenticated` refusés avec les droits par défaut de Supabase, sauvegarde et restauration au format de `df_take_backup` / `df_restore_backup`, produits et ventes intacts. Les deux échouent bien quand on casse volontairement le SQL.
- PAS essayé dans la vraie base Supabase du site (je n'y ai pas accès) : c'est le but de B2.
