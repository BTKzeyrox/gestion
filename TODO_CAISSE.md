# TODO : page Caisse (point de vente) et amélioration du stock

Écrit le 29/11/2026 d'après la demande de BTK (comme les caisses de supermarché, mais sans scanner : on tape le nom).
**GO donné par BTK le 29/11 pour C1 à C5 (partie A, sans serveur ni base). Les étapes C6 à C9 (partie B) demandent un changement du serveur Supabase : elles restent à faire sur décision de BTK, avec un déploiement.** Choix pris par défaut (les « conseillés » du §8) : vente sous le stock refusée, retour et annulation réservés au responsable, ticket plus tard. Mis à jour le 29/11 : §5bis (base de données) et C8 détaillée.
Règle : pas de changement de la base Supabase ni du serveur sans décision de BTK, sauvegarde avant, et un déploiement traité à part. Chaque étape = un commit, avec ce fichier, `GUIDE_SITE.md` (via `src/utils/siteKnowledge.ts` puis `npm run guide`) et un contrôle `check:*` à jour.

## 1. Ce que BTK veut (décidé)

1. Une page **Caisse** dans le menu (Sidebar), faite pour **vendre vite**.
2. La cible de départ : **le vendeur ou le responsable**. Il tape le nom du produit, la quantité, le client paie en **espèces**, la caisse **calcule toute seule le stock et les graphiques**. Il peut **annuler** une vente ou faire un **retour**.
3. La recherche de produit et les boutons de vente doivent être **grands, faciles et professionnels**.
4. Les fonctions en plus (**scanner, autres moyens de paiement…**) s'activent **plus tard dans Réglages** : elles sont éteintes au départ.

## 2. Ce qui existe déjà (relu le 29/11, ne pas refaire)

| Besoin | Déjà là | Où |
|---|---|---|
| Produits (nom, catégorie, unité, prix d'achat, prix de vente, seuil, photo, stockage) | oui | `Product` dans `src/types/index.ts` ; règles `src/utils/stock.ts` |
| Mouvements de stock : entrée `in`, sortie `out`, ajustement `adjust` | oui | `StockMove` ; la quantité se **calcule** (entrées − sorties ± ajustements), jamais saisie |
| Argent : entrées et sorties, catégorie libre (40 caractères) | oui | `CashEntry` ; Trésorerie |
| Plusieurs stockages (Stockage 1, 2…) | oui | `df_settings.stock_spaces` |
| Graphiques stock et argent | oui | `src/views/admin/graphs/GraphsStock.tsx`, `GraphsMoney.tsx` |
| Fiches clients, factures, reçus numérotés | oui | `df_clients`, `df_invoices` (le serveur numérote) |
| Modèle d'entreprise « Petite boutique » (« stock, clients et caisse ») | oui, mais **sans caisse** | `src/utils/workTypes.ts` (menu `boutique`) |
| E8 : une ligne de travail validée crée un mouvement de stock | oui | `work_post_id` sur `StockMove` |

**Ce qui manque : la vente.** Aujourd'hui une sortie de stock se fait à la main (−1 / Sortie) et n'enregistre aucun argent.

## 3. Ce que le serveur accepte (relu dans `supabase/functions/df-api/index.ts`) : TRÈS IMPORTANT

- `products`, `stock`, `cash` sont **réservés à l'admin** en lecture et en écriture (`ADMIN_ONLY_READ`, `ADMIN_ONLY_WRITE`). Un employé reçoit une liste vide et ses écritures sont refusées.
- `cleanStockMove` ne garde que : `product_id`, `type`, `qty`, `date`, `note` (300 caractères), `unit_cost_ar`, `reason`, `counted_qty`, `expected_qty`, `supplier_id`, `po_id`. **Tout autre champ est jeté** (donc pas de `sale_id`).
- `cleanCash` ne garde que : `kind`, `category`, `amount_ar`, `date`, `note` (300), `client_name`, `mission_id`, `supplier_id`, `po_id`. **`payment_method` n'y est pas** (il vient de la route des factures).
- Les réglages passent par une **liste blanche** (`SETTINGS_ADMIN_KEYS`) : une clé inconnue comme `pos` est **jetée**. Il faut donc un petit changement du serveur pour garder les interrupteurs de Réglages.

**Conséquence : on coupe en deux.**

| | Étapes | Serveur |
|---|---|---|
| **Partie A : le responsable vend** | C1 à C5 | **Aucun changement, rien à redéployer.** On n'utilise que les champs que le serveur garde déjà. |
| **Partie B : réglages, scanner, vendeur, autres paiements** | C6 à C9 | **Changement du serveur** (`index.ts` à redéployer) : un déploiement traité à part, sur décision de BTK. **La base de données (migration SQL) ne change qu'à C8** : voir §5bis. |

## 4. Comment une vente est écrite (sans rien changer au serveur)

Une vente = un **numéro** `V-AAAAMMJJ-NNN` (compteur du jour, calculé sur les ventes du jour), écrit dans la **note** :
- Pour chaque ligne du panier : un mouvement de stock **`out`**, note `Vente V-20261129-004`.
- Pour la vente : **une** entrée d'argent `in`, catégorie `Ventes`, montant = total, note `Vente V-20261129-004 · 3 articles`.
- **Retour** (un produit, ou plusieurs lignes) : mouvement **`in`**, note `Retour V-20261129-004` ; et une sortie d'argent `out`, catégorie `Retour client`, du montant rendu.
- **Annuler une vente** = retour de toutes les lignes (même règle, note `Annulation V-…`).
- **Rien n'est supprimé** : une correction s'écrit comme une nouvelle ligne (même principe que M23.3).
- La liste « Ventes du jour » se **reconstruit** à partir des mouvements et de l'argent qui portent le même numéro. Une ligne déjà retournée ne peut plus l'être (on calcule le « reste retournable »).
- Le stock est **toujours calculé** : la caisse n'écrit jamais une quantité, seulement des mouvements.

## 5. Les étapes

### Partie A : la caisse du responsable (sans serveur)

- [x] **C1. Règles pures** `src/utils/pos.ts` + contrôle `check:pos` (115 contrôles, dont les vraies fonctions du serveur extraites de `df-api`) — FAIT le 29/11 (sans écran ni réseau, mêmes règles que le serveur). Ajout au plan : le **prix du jour** est écrit dans la note de chaque ligne (`Vente V-… · prix 1500`) pour qu'un retour rende le bon prix même si le prix change ensuite ; la liste des ventes se reconstruit avec `listSales`, les retours avec `buildReturn` :
  - **Recherche** : ignore les majuscules et les accents, trouve au début d'un mot et au milieu, classe « commence par » avant « contient », sans dépendre de l'ordre des mots (« lait conc » trouve « Lait concentré »). Produits épuisés gardés mais marqués.
  - **Panier** : ajouter (même produit = +1), changer la quantité, retirer, vider ; quantité décimale seulement si l'unité s'y prête (kg, litre) ; jamais ≤ 0, jamais NaN, jamais au-delà de `MAX_QTY`.
  - **Total** en Ar entier (arrondi comme `Math.round`, le serveur arrondit les montants).
  - **Espèces** : montant reçu, **à rendre** = reçu − total ; refus si reçu < total.
  - **Stock** : on ne vend pas plus que le stock (une vente qui ferait passer sous zéro est refusée, sauf réglage plus tard).
  - **Numéro de vente** du jour.
  - **Fabrication des écritures** (mouvements `out` + entrée d'argent) et des **retours** (reste retournable par ligne).
  - **Clôture du jour** : nombre de ventes, total, retours, net, espèces attendues.
  - **Protection** : un double toucher sur « Valider » ne vend qu'une fois.
- [x] **C2. La page `PosPage.tsx`** — FAIT le 29/11 (page `src/views/admin/PosPage.tsx`, composants `src/components/pos/`, vente d'un seul geste par `db.sellCart` dans `db/parts/stock.ts`, contrôle `check:pos-page`, 33 contrôles). Pas encore dans le menu : c'est C3. Choix : le stockage qui vend se choisit en haut (gardé sur l'appareil, bloqué tant que le ticket n'est pas vide) ; vente sous le stock refusée ; si une écriture est refusée en cours de vente, tout est annulé (rien à moitié). Reste à voir sur un vrai écran (téléphone et ordinateur) : essai par BTK : (`src/views/admin/PosPage.tsx`, composants dans `src/components/pos/`) :
  - **Téléphone** : la recherche en haut (grande, focus automatique), les résultats en grosses cartes sous elle, le panier dans un tiroir du bas avec le total toujours visible et un grand bouton **« Encaisser »**.
  - **Tablette / ordinateur** : deux colonnes : produits à gauche, **ticket** à droite (lignes, total en très gros, boutons).
  - **Carte produit** : nom, photo, prix de vente, stock restant (rouge si bas, grisée si épuisé) ; un toucher l'ajoute.
  - **Ticket** : chaque ligne a de gros **+ / −** (cibles d'au moins 44 px, déjà la règle du site), la quantité modifiable au clavier numérique, une croix pour retirer.
  - **Paiement espèces** : un écran simple : total, « Reçu » (clavier numérique, avec boutons de montants ronds : exact, 1 000, 5 000, 10 000, 20 000…), **« À rendre » en gros**, un grand bouton vert **« Valider la vente »**.
  - **Annuler la vente en cours** : grand bouton rouge avec confirmation.
  - **Retour de confirmation** : « Vente V-… enregistrée · À rendre 3 000 Ar » puis la caisse se vide et revient à la recherche (pour enchaîner le client suivant).
  - Touches : Entrée = ajouter le premier résultat, Échap = vider la recherche (ordinateur) ; retour tactile (`tap`) comme ailleurs.
  - **Hors ligne** : les produits sont déjà dans le site ; une vente faite sans réseau part avec la file existante (comme les feuilles du jour). À vérifier en vrai.
  - Thème clair et sombre, tout en **français et anglais** (règle du dépôt).
- [x] **Calculatrice (ajout demandé par BTK le 29/11, « go »)** — FAIT : une seule calculatrice que l'on affiche ou masque avec un bouton en haut de la Caisse (masquée au départ, son état reste quand on la masque), et dans « Encaisser » un bouton « Calculatrice » + « Utiliser comme montant reçu » (copie le résultat arrondi à l'Ar dans « Reçu »). Calculs dans `utils/pos.ts` (`calcPress`, `calcToAmount` : 0,1 + 0,2 = 0,3 ; division par zéro = « Erreur » ; 2 + 3 × 4 = 20, façon calculatrice de poche), écran `src/components/pos/PosCalculator.tsx`, contrôles `check:pos` (140) et `check:pos-page` (54). Seulement dans la Caisse (pas ailleurs sur le site). Pas de saisie au clavier de l'ordinateur pour l'instant : touches à l'écran seulement.
- [x] **C3. Entrée « Caisse » dans le menu** — FAIT le 29/11 : groupe Stock = Caisse, Stockage, Achats (`menuGroups.ts`), menu latéral admin, interrupteur de modules (cachable, gardée par « Boutique »), Santé du site, préchargement, fiche du guide + `GUIDE_SITE.md` (`npm run guide`), contrôle `check:pos-page` (44 contrôles). Non fait : mettre le groupe Stock en premier pour le modèle « boutique » (demande une règle d'ordre des groupes par modèle ; à décider). Deux contrôles étaient DÉJÀ en échec avant la Caisse et le restent : `check:menu-links` (22 pages trouvables sur 24 attendues, « security/health/dashboard » sans place) et `check:modules` (« page cachée ouverte = retour aux Actualités ») :
  (rappel du plan d'origine) **C3. Menu** : une entrée **« Caisse »** (icône panier) dans la Sidebar du responsable (`src/components/Sidebar.tsx`), dans le groupe **Stock** de `menuGroups.ts` (juste avant Stockage), et **en premier** pour le modèle d'entreprise « boutique ». Barre du bas du téléphone : pas de nouvelle entrée (elle a déjà 5 places). Une fiche dans `siteKnowledge.ts` (« Caisse », qui, à quoi ça sert, règles). Recherche du menu et plan du site à jour (`check:site-map`, `check:menu-links` : **ces deux contrôles échouaient déjà sur `main` avant ce plan, à ne pas confondre**).
- [x] **C4. Ventes du jour, retour, annulation, clôture** (onglet « Ventes » de la page) : la liste des ventes du jour (heure, numéro, articles, total) ; toucher une vente = le détail avec **« Retour »** (choisir les lignes et les quantités) et **« Annuler la vente »**, avec confirmation et motif facultatif ; **« Clôture du jour »** : total des ventes, retours, espèces attendues, bouton « Imprimer / copier le récapitulatif ».
  - **FAIT le 29/11** : onglet **« Ventes du jour »** dans la page Caisse (`src/components/pos/PosSales.tsx`, aides pures `src/utils/posSales.ts`, écriture par `db.returnSale` dans `db/parts/stock.ts`, contrôle `check:pos-sales`, 49 contrôles). Deux onglets en haut de la page : **Vente** (le ticket reste en place quand on change d'onglet) et **Ventes du jour**.
  - **Ventes** : liste du jour (numéro, heure de Madagascar, articles, total, état : Retour partiel / Retournée / Annulée) ; boutons ‹ › pour changer de jour (jamais dans le futur).
  - **Retour** : on choisit les quantités avec + / − (kg et litre par demi, boîte et pièce jamais en morceaux), le bouton « Rendre … » montre le montant, une confirmation avant d'écrire. Le stock remonte (mouvements `in` « Retour »), l'argent rendu sort (catégorie « Retour client »). Jamais plus que le reste, jamais deux fois.
  - **Annuler toute la vente** : tout le reste revient (note « Annulation »), état « Annulée ». **Rien n'est supprimé.**
  - **Clôture du jour** : ventes, retours rendus, **espèces attendues** (ventes − retours) et « Copier le récapitulatif » (texte FR ou EN). Les chiffres viennent de `db.getCashNet()` (la caisse qui compte), comme partout.
  - **Tout ou rien** : si l'écriture de l'argent est refusée, le stock revient en arrière et rien n'est écrit (contrôlé). Réservé au responsable (un employé reçoit « admin »). Double toucher : un seul retour (verrou).
  - **Pas de changement du serveur ni de la base** (les mêmes champs que la vente).
  - [ ] À regarder sur le site en ligne (après Vercel) : un retour et une annulation en vrai sur téléphone, et la clôture copiée.
  - [ ] Limite : l'heure d'une vente vient de l'horodatage de sa première ligne ; une vente sans horodatage (très ancienne) s'affiche sans heure.
- [x] **C5. Graphiques et Trésorerie** — FAIT le 29/11 : 4 cartes de plus dans le filtre « Stock » de la page Graphiques (20 cartes au total, Stock = 9) : **Ventes par jour** (choix 7 ou 30 jours, argent des ventes moins argent rendu, comme la clôture du jour), **Produits les plus vendus** (argent net, retours déduits), **Produits qui ne se vendent pas** (en stock, aucune vente sur la période, les plus chers d'abord), **Marge des ventes** (vente − prix d'achat actuel ; les produits sans prix d'achat sont comptés à part). Règles pures `src/utils/posStats.ts`, cartes dans `src/views/admin/graphs/GraphsStock.tsx` (lecture seule, rien n'est écrit), contrôle `check:pos-stats` : les totaux des graphiques = les écritures de la caisse (testé sur 300 magasins tirés au hasard). La Trésorerie montrait déjà les entrées « Ventes ». Aucun changement serveur ni base.
  - [ ] À regarder sur le site en ligne : les 4 cartes avec de vraies ventes (téléphone).
  - [ ] Limite : la marge utilise le prix d'achat **actuel** du produit (pas celui du jour de la vente) ; les cartes « par produit » suivent la période et le stockage choisis, « Ventes par jour » prend tous les stockages.

### Partie B : réglages, scanner, vendeur (avec le serveur)

- [x] **C6. Réglages > Caisse** — CODE FAIT le 29/11 (site + serveur dans le dépôt ; **serveur redéployé le 30/11**, version 7 : les interrupteurs sont gardés). Section « Caisse » dans Réglages > Conditions (`src/components/PosSettingsSection.tsx`), interrupteurs **tous éteints au départ**. Règle `src/utils/posSettings.ts` (clés connues, seulement vrai/faux, propriétés propres seulement) ; le serveur a la copie exacte (bloc `POSSETTINGS` de `df-api/index.ts`, clé `pos` réservée à l'admin dans `SETTINGS_ADMIN_KEYS`, nettoyée à l'enregistrement) ; contrôle `check:pos-settings`. **Le serveur reconnaît déjà toutes les clés** (aussi scanner, payments, discounts, receipt, client_link, round_50) : les étapes suivantes n'ont pas besoin de redéploiement pour un simple réglage. **Branchés aujourd'hui** : « Vendre sous zéro » (vente, ajout au ticket, touche Entrée, carte produit), « Son de validation » (bip), « Ventes par le serveur » (stocké, **utilisé seulement par C8**, voir ci-dessous). L'écran n'affiche que les réglages réellement disponibles : scanner = C7 ; moyens de paiement, remises, ticket, client lié, arrondi à 50 Ar = C9.
  - [ ] **À faire par la session qui a la connexion Supabase de gestion** : redéployer `df-api` avec le dernier commit (sans lui, un interrupteur allumé revient éteint au rechargement, le serveur ne garde pas la clé `pos`).
  - [ ] **Répartition (29/11)** : **C8 (vendeur) est réservée à l'autre session** (celle qui a déjà appliqué la migration `df_sales`) : route `pos-sale`, `can_sell`, produits sans prix d'achat, `roles.ts`, `check:pos-server`. Cette session n'y touche pas. C9 attend C8 (elle change les fonctions SQL de vente).
  - [ ] Limite : « Vendre sous zéro » ne s'applique qu'au chemin du responsable (`db.sellCart`). La fonction SQL `df_make_sale` a son propre paramètre `p_allow_below_zero` : la route de C8 devra le recevoir du réglage `pos.below_zero` lu **côté serveur** (jamais envoyé par le vendeur).
- [x] **C7. Code produit et scanner** — CODE FAIT le 29/11 (site + serveur dans le dépôt ; **serveur redéployé le 30/11**, version 7 : il garde maintenant le champ `code`). **Aucun changement de base de données** (les produits sont en `jsonb`, pas de migration). Fait : `Product.code` (facultatif, 32 caractères au plus, sans espace ; règle `cleanProductCode` dans `utils/stock.ts`, copie exacte dans `cleanProduct` de `df-api`) ; champ « Code produit » dans Stockage > fiche produit (« Plus de détails »), code affiché dans la liste, recherche du Stockage par code ; colonne « Code produit » à l'import (alias code barre, EAN, SKU, référence ; modèle mis à jour) ; colonne dans l'export Excel des sauvegardes ; la recherche de la Caisse met en premier le produit dont le code est **exactement** la recherche (`byCode`, majuscules et espaces autour ignorés ; un code partiel ne compte jamais). **Règles décidées pour que le scanner ne se trompe pas** : (1) deux produits ne partagent jamais un code (refusé à l'ajout, à la modification et à l'import : `code_exists`, majuscules ignorées) ; (2) un code scanné d'un produit épuisé affiche « … est épuisé » et n'ajoute JAMAIS un autre produit à sa place (sauf « Vendre sous zéro » allumé). Contrôles : `check:stock` (139), `check:pos` (149), `check:import` (92), `check:pos-page` (54). **Limites** : l'unicité du code est vérifiée par le site, pas par le serveur (le serveur garde le code tel quel) ; la lecture par la caméra du téléphone reste « plus tard, éventuellement ». **Essai à faire par BTK** : avec un scanner clavier (ou en tapant un code dans la recherche de la Caisse puis Entrée) : créer un produit avec un code, le chercher dans la Caisse, vérifier le cas épuisé. **À faire par la session qui a la connexion Supabase de gestion** : redéployer `df-api` (avec C6).
- [~] **C8. Le vendeur — PARTIE BASE DE DONNÉES FAITE le 29/11** (sur demande de BTK : « exécute la tâche avec la base »). Fait : sauvegarde n°1 (`df_take_backup()`), puis migration `supabase/migrations/20261129_create_df_sales.sql` APPLIQUÉE sur la base de gestion (`blvuwirzmtmlehafnvew`, seul projet visible du connecteur : Nprojet et les autres bases ne sont pas touchables d'ici) : table `df_sales` (sécurité au niveau des lignes, aucun droit navigateur, numéro unique), `df_make_sale` (vendre, tout ou rien, idempotente) et `df_return_sale` (retour / annulation, jamais plus que le reste). Essayées en vrai dans la base puis ANNULÉES (rien laissé) : vente 11 200 Ar / 8 800 à rendre / numéro V-…-001, même vente renvoyée = pas de doublon, refus (stock, montant trop petit, prix manquant, décimale sur une boîte, produit inconnu, ligne illisible, date fausse, ticket vide, reçu non entier) sans aucune écriture, lignes du même produit additionnées, retour partiel 4 900, retour trop grand refusé, annulation 6 300 puis re-annulation refusée, stock revenu à 20, argent 11 200 entré / 11 200 rendu. Contrôle `check:pos-sql` (14). **SERVEUR FAIT le 29/11 (« GO serveur C8 »), REDÉPLOYÉ le 30/11 (voir plus bas)** : dans `supabase/functions/df-api/index.ts`, bloc `BEGIN POS … END POS` (règles pures) + routes `pos-sale` (POST, responsable ou vendeur `can_sell`), `pos-return` (POST, responsable seulement ; écrit `pos_return` dans le journal d'audit), `pos-products` (GET, produits vendables + stock SANS prix d'achat ni fournisseur : liste blanche) et `pos-sales` (GET, le vendeur ne voit que SES ventes d'AUJOURD'HUI). Le serveur ne croit que « produit, quantité, montant reçu » : prix, total, monnaie, date et numéro viennent de lui et de la base ; erreurs de la base traduites en clair ; `df_sales` n'est PAS dans `T` (ni synchro ni state). `can_sell` (réglage du responsable, jamais celui de l'employé, seulement opérateur ou chef d'équipe avec compte) gardé dans le bloc `users` de la synchro. Contrôle `check:pos-server` (79 contrôles : le vrai code est joué avec une fausse base ; cassé exprès, il échoue). **REDÉPLOYÉ le 30/11 (« go redéployer »)** sur la base de gestion `blvuwirzmtmlehafnvew` : `df-api` version 7, épinglé sur le commit `6caa91f9afd59a7cfe025170a40615fe500f7f9a` du dépôt gestion (`import "https://raw.githubusercontent.com/BTKzeyrox/gestion/6caa91f9afd59a7cfe025170a40615fe500f7f9a/supabase/functions/df-api/index.ts";`), verify_jwt éteint comme avant. Avant : sauvegarde n°3 (`df_take_backup()`), et table `df_stories` appliquée (le nouveau serveur contient aussi les stories de la synchro, jusque-là 404). La différence serveur entre l'ancien commit en ligne (`900d746`) et le nouveau : `index.ts` seulement, +279 / −10 (stories, réglages Caisse C6, code produit C7, routes Caisse C8, `pos_return` dans l'audit). Démarrage vérifié dans les journaux (`booted`, réponses 200, aucune erreur). **RETOUR ARRIÈRE** : redéployer `df-api` avec le même fichier d'une ligne mais l'ancien commit `900d746a882ace9cce4d1992f7b1367de879fae5` (version 6 d'avant) ; la table `df_sales` et ses fonctions ne gênent pas l'ancien serveur (il ne les appelle pas). Les routes `pos-*` sont en ligne mais le site ne les appelle pas encore : il reste l'écran vendeur côté site. (Ancien texte : le site en ligne n'utilisait rien de cela tant que `df-api` n'était pas redéployé.) **RESTE À FAIRE pour finir C8** : (1) redéployer `df-api` (étape à part, sur décision de BTK, voir HANDOVER.md) ; (2) côté site : interrupteur « Peut vendre » sur la fiche employé, `roles.ts` (le vendeur n'a que la Caisse et ses ventes du jour), et une Caisse « vendeur » qui lit `pos-products` / `pos-sale` au lieu de la copie locale (le vendeur ne reçoit pas la collection produits). Tant que le serveur n'est pas redéployé, la base est prête mais personne ne l'utilise : la Caisse du responsable (C2) marche comme avant. Retour en arrière : voir l'en-tête du fichier SQL (`drop function … ; drop table public.df_sales;`).
- [ ] **(rappel du plan d'origine) C8. Le vendeur** (accès à la caisse sans voir ta marge ni ta trésorerie). **C'est ici, et seulement ici, que la base de données change** (voir §5bis). Le serveur et la base doivent :
  - reconnaître un employé autorisé à vendre (réglage par employé, par exemple `can_sell`, coché par l'admin dans la fiche employé ; le serveur le garde dans `cleanUser`, aucune colonne à créer : `df_users.data` est un JSON) ;
  - lui envoyer les produits **avec le prix de vente et le stock, sans prix d'achat, ni fournisseur** (le serveur retire ces champs avant d'envoyer) ;
  - ajouter **une route `pos-sale`** : le vendeur envoie seulement « ces produits, ces quantités, ce montant reçu » ; **le serveur** relit les prix dans `df_products`, calcule le total lui-même, refuse une vente sous le stock (sauf réglage) et appelle **une fonction SQL** qui écrit **d'un coup** la vente, les mouvements de stock et l'entrée d'argent : **une vente complète ou pas du tout**, jamais à moitié ;
  - n'accepter du vendeur que cette route (jamais lire ou écrire `cash`, `products`, `stock` directement), et garder qui a vendu ;
  - garder la **règle d'or** : aucun employé ne modifie une vente déjà faite ; le retour et l'annulation restent au **responsable** (ou au chef de caisse, plus tard) ;
  - côté site : le vendeur n'a **que** « Caisse » et ses ventes du jour dans son menu (`viewAllowedFor` dans `roles.ts`).
  - **Migration SQL** `supabase/migrations/2026XXXX_create_df_sales.sql` : voir §5bis (table, 3 fonctions, retour en arrière).
  - **Contrôle** `check:pos-server` : les règles du site (`pos.ts`) et le bloc POS du serveur donnent le même résultat sur les mêmes cas.
- [ ] **C9. Autres moyens de paiement, crédit, ticket** : `payment_method` (espèces, mobile money, carte, crédit) gardé par le serveur ; la **vente à crédit** crée une dette liée à une fiche client (déjà existantes) ; reçu numéroté par le serveur ; ticket imprimable (A6 / 58 mm) ; remises (en % ou en Ar) avec un plafond réglable ; paiement mixte (espèces + mobile money).
  - **Avancement C9 (30/11, tranche par tranche, chaque tranche derrière son interrupteur de C6, éteint au départ)** :
    - [x] **Ticket imprimable** (interrupteur « Ticket imprimable », `receipt`) : bouton « Ticket » après une vente et « Ticket de cette vente » dans Ventes du jour ; aperçu, Imprimer 58 mm, Imprimer A6, Partager ou copier le texte. Règles pures `src/utils/posReceipt.ts` (largeurs 32 et 42 signes, HTML échappé), impression `src/utils/posPrint.ts` (page cachée, rien n'est envoyé), fenêtre `components/pos/PosReceiptSheet.tsx`, contrôle `check:pos-receipt`. Aucun changement serveur ni base. Le numéro du ticket est celui de la vente (caisse ou serveur). Limite : le « reçu » et la « monnaie » ne sont gardés nulle part : ils ne sont imprimés que pour la vente qu'on vient de faire.
    - [x] **Moyens de paiement et paiement mixte** (interrupteur « Moyens de paiement », `payments`) — CODE FAIT le 30/11, **le serveur doit être redéployé** (`cleanCash` garde maintenant `payment_method`, 40 signes ; sans cela le moyen est jeté à l'envoi et la clôture redevient « tout en espèces »). Au paiement : Espèces, Mobile money, Carte, Mixte (mobile + carte saisis, le reste en espèces avec monnaie), référence facultative. **Une vente reste UNE ligne d'argent « Ventes »** (le total) : le moyen est dans `payment_method`, les parts d'un mixte dans la note (« payé : espèces 5000, mobile money 3000, carte 2000 »). Règles `src/utils/posPay.ts`, clôture par moyen `src/utils/posClosing.ts` (espèces attendues = ventes en espèces − retours en espèces ; tout en espèces = identique à la clôture d'avant), retour d'une vente mobile money ou carte rendu de la même façon (un mixte est rendu en espèces), ticket avec une ligne par moyen, texte de clôture « Dont : … ». Contrôle `check:pos-pay` (dont 400 journées tirées au hasard). Limites : la vente passe par le chemin du responsable (`db.sellCart`) ; **pas encore pour la route serveur `pos-sale`** (vendeur, C8) qui n'écrit que des espèces, tant que la fonction SQL `df_make_sale` n'a pas de paramètre de moyen ; un retour partiel d'un mixte est rendu en espèces (à ajuster à la main si besoin).
    - [x] **Remises et arrondi à 50 Ar** (interrupteurs « Remises » `discounts` et « Arrondi à 50 Ar » `round_50`, plafond « Remise maximale » `discount_max_pct`, 20 % tant que rien n'est réglé) — CODE FAIT le 30/11, **le serveur doit être redéployé** pour garder le plafond (`cleanPosSettings` accepte maintenant `discount_max_pct`, entier de 1 à 100). Au paiement : une remise sur toute la vente, en % ou en Ar, refusée au-dessus du plafond ou si elle ne laisse pas 1 Ar à payer ; l'arrondi met le total au multiple de 50 Ar vers le BAS (jusqu'à 49 Ar) et s'écrit comme une remise. **Comment c'est écrit** : les prix des lignes restent ceux du catalogue ; la remise est dans la note de chaque mouvement (`Vente V-… · prix 2500 · remise 1200`) et dans la note de l'argent ; la ligne d'argent « Ventes » est ce que le client a PAYÉ. `listSales` retrouve `gross` (catalogue), `discount`, `total` (payé). **Retours au prorata de ce qui a été payé** (`netShare`, `buildReturn`) : les retours successifs d'une vente totalisent EXACTEMENT le payé, jamais plus ; l'aperçu du montant à rendre est le même que ce qui est écrit. Statistiques : l'argent net d'une vente (payé − rendu) est réparti entre ses produits au plus grand reste (`spread`) : graphiques = argent de la caisse. Ticket : Sous-total, Remise, TOTAL payé. Règles `src/utils/posDiscount.ts`, contrôle `check:pos-discount` (dont 500 magasins tirés au hasard : jamais plus rendu que payé, clôture et graphiques = argent de la caisse). **Limites** : (1) pas pour la route serveur `pos-sale` (vendeur, C8) qui n'a pas de remise ; (2) **ne jamais rendre une vente avec remise par la route serveur `pos-return`** (la fonction SQL `df_return_sale` rend au prix du catalogue, donc trop) : le site n'utilise que `db.returnSale`, qui est correct ; (3) la marge (graphique) utilise le prix du catalogue réparti, donc suit la remise ; (4) l'arrondi ne s'applique pas à un total de 50 Ar ou moins.
    - [ ] **Vente à crédit liée à une fiche client** (interrupteur « Client lié » `client_link`) : **volontairement PAS codée (30/11)** : elle ne peut pas se faire proprement sans décisions de BTK. Analyse (le code existant : `saveInvoiceDraft` + `issueInvoice` (numéro émis par le serveur, EN LIGNE seulement) + `payInvoice`, créances = `utils/receivables.ts`) :
      1. Une vente à crédit = les mouvements de stock « Vente V-… » **sans** ligne d'argent « Ventes », plus une facture émise au client (lignes = les produits vendus, prix après remise). Rien n'entre en caisse tant que le client ne paie pas (`payInvoice` écrit alors l'argent, lié à la facture).
      2. **Hors ligne impossible** : le numéro de facture vient du serveur. Que fait la Caisse sans réseau ? (refuser le crédit ? garder en attente ?) : décision de BTK.
      3. **Retour ou annulation d'une vente à crédit** : `buildReturn` écrit une sortie d'argent « Retour client » ; or aucun argent n'a été reçu. Il faudrait un **avoir** (`cancelInvoice` / note de crédit) à la place : tout un autre chemin à écrire et à tester.
      4. **Clôture et graphiques** : la clôture du jour compte l'argent (une vente à crédit n'y figure pas), la liste « Ventes du jour » vient des mouvements (elle y figure) ; les graphiques « par produit » l'incluraient, « par jour » non. Il faut décider d'un affichage « dont à crédit » pour que les totaux restent lisibles.
      5. Quel client ? Fiche obligatoire (sinon pas de dette), échéance par défaut (réglage de facturation), plafond de crédit par client ? : décisions de BTK.
      → À reprendre quand BTK a répondu aux points 2, 4 et 5. Estimation : une étape à part (C10), avec le serveur, des essais en ligne et des essais d'avoir.

### Mise en page de la Caisse sur grand écran (29/11, d'après une capture de BTK, 1366×768)

- **Constats** : (1) le ticket (colonne de droite) était plus haut que l'écran, donc le **total** et **« Encaisser »** sortaient par le bas ; (2) la colonne se collait à 8 px du haut alors que la barre du haut flotte (77 px sur ordinateur) : le titre et la première ligne passaient dessous ; (3) la **recherche** disparaissait quand on défilait ; (4) l'icône « image barrée » sur chaque produit sans photo ressemblait à une image cassée.
- **Corrigé** : le ticket est une colonne qui ne dépasse jamais `100dvh − barre du haut` ; **seules les lignes défilent** (`data-pos-lines`), le **pied** (total, Encaisser, Annuler) reste visible (`data-pos-ticket-foot`) ; dans le tiroir du téléphone le pied est collé en bas. La colonne et la **recherche** se collent **sous la barre du haut** (`var(--hdr)`). Produit sans photo : **pastille** avec la première lettre et une couleur stable (`src/utils/posTile.ts`).
- **Contrôle** : `check:pos-layout` (23 contrôles : le vrai ticket et la vraie carte sont rendus, l'ordre lignes puis pied, les classes de position).
- [ ] **À regarder en vrai (je n'ai aucun navigateur ici, seulement le code et le HTML rendu)** : ticket avec beaucoup de lignes sur un écran 1366×768 (Encaisser visible sans défiler la page), recherche qui reste en haut, tiroir du téléphone.
- [ ] **Pas touché** : les prix qui s'affichent « 3500 Ar » sans espace visible (le code met une espace fine insécable ; la police l'affiche peut-être trop étroite). À confirmer avant de changer `formatCurrencyAr`, qui sert partout.

### Calculatrice déplaçable (30/11)

- **Demande de BTK** : pouvoir déplacer la calculatrice où l'on veut.
- **Fait** : la calculatrice est maintenant dans un **panneau flottant** (`src/components/pos/PosFloatingPanel.tsx`, règles pures `src/utils/posFloat.ts`). On l'attrape par sa **barre de titre** (doigt ou souris, avec capture du doigt, `touch-none` pour ne pas faire défiler la page) ; au **clavier** : flèches (16 px), Maj + flèche (64 px). Elle reste **entièrement visible** et **sous la barre du site** (`--hdr`), se remet dans l'écran quand la fenêtre change de taille, **retient sa place sur l'appareil** (`delta_pos_calc_pos`, toujours dans un try/catch) et un bouton **↺** la remet au coin d'origine. Tant qu'on ne la bouge pas, rien ne change (mêmes classes de coin qu'avant).
- **Contrôles** : `check:pos-float` (24 : règles, rendu, câblage) et l'**essai manuel** `npm run test:dom:pos-float` (33 contrôles dans un DOM simulé : souris, doigt, clavier, écran réduit, mémoire cassée, stockage refusé ; il échoue bien quand on casse le code). Il n'est **pas** dans `check:all` : il demande `jsdom`, installé sans être ajouté au projet (`npm i --no-save`).
- **Pas fait** : changer la **taille** de la calculatrice (seulement la déplacer) ; la calculatrice de la fenêtre « Encaisser » reste dans la fenêtre.
- [ ] **À regarder en vrai** (aucun navigateur ici) : glisser avec la souris et au doigt sur téléphone, la position retrouvée après rechargement, le bouton ↺.

### Calculatrice : un seul champ, résultat en direct, historique 1 h (30/11)

- **Demande de BTK** (d'après une capture avec deux zones entourées en rouge) : la zone du haut = là où on déplace ; la zone du dessous = « du bug » : la ligne vide au-dessus du résultat + le champ doivent **fusionner** ; ajouter un **calcul automatique** qui affiche déjà le résultat sans appuyer sur « = » ; ajouter un **historique** qui se **supprime tout seul après 1 h**.
- **Lecture de la capture (à confirmer par BTK)** : la « zone du dessous » = la petite ligne d'expression (`min-h-[16px]`), souvent **vide**, au-dessus du gros nombre. Elle est **supprimée** : l'expression est maintenant **à gauche** et le résultat **à droite** dans **un seul champ** sur **une seule ligne** (`data-pos-calc-field`). Toute la **barre du haut** du panneau (y compris la bande au-dessus du titre) sert maintenant à déplacer ; ↺ et ✕ restent de vrais boutons.
- **Résultat en direct** (`src/utils/posCalc.ts`) : `calcPressX` garde l'expression complète (« 2 + 3 × 4 ») en appelant le moteur existant `calcPress` (inchangé) ; `calcLive` donne le résultat avant « = » (avec un petit « = » devant). Il est **toujours égal** à ce que « = » donnera (contrôlé sur 3000 suites de touches au hasard). Division par zéro **en cours de frappe** : pas d'erreur (on peut encore taper 0,5), l'erreur vient avec « = » ou l'opérateur suivant. « Utiliser ce résultat » (fenêtre Encaisser) prend maintenant le résultat **en direct**.
- **Historique** (`src/utils/posCalcHistory.ts`) : chaque calcul fini avec « = » (et pas une erreur) est gardé avec son heure ; **effacé après 1 h** (59 min 59 s : gardé ; 60 min : retiré) **même si le site est fermé** (l'heure est retenue ; le périmé est retiré à l'ouverture, toutes les 30 s, et au retour sur l'onglet). 30 lignes au plus ; double toucher sur « = » (moins de 2 s) : une seule ligne ; toucher une ligne **reprend son résultat** ; « Vider l'historique ». **Sur l'appareil seulement** (`delta_pos_calc_history`, toujours dans un try/catch) : rien ne part sur le serveur. Le panneau et la fenêtre « Encaisser » **partagent** la même liste et la même minuterie (arrêtée quand plus aucune calculatrice n'est ouverte).
- **Contrôles** : `check:pos-calc` (85 : expression, direct, montant, historique, magasin avec horloge et minuterie simulées, rendu, câblage) et l'essai manuel `npm run test:dom:pos-calc` (31 : vrais clics et **temps qui passe** : 59 min = gardé, 61 min = effacé, stockage nettoyé) ; les deux **échouent bien** quand on casse volontairement la durée ou le calcul direct. `check:pos-page` : 21 / 20 boutons (la touche « Historique » s'ajoute).
- [ ] **À regarder en vrai** (aucun navigateur ici) : le champ fusionné sur téléphone et sur ordinateur (expression longue, grand nombre), le déplacement par la barre du haut, l'historique après une heure réelle. **Si la « zone du dessous » n'était pas celle-ci, BTK renvoie une capture** et je corrige.
- [ ] **Pas fait** : changer la **taille** de la calculatrice ; touches du **clavier** (taper les chiffres sans cliquer) ; l'heure exacte de chaque ligne n'est pas affichée (seulement « effacé automatiquement après 1 h »).

### Glissement de la calculatrice trop lent sur tablette 2 Go (1/12)

- **Retour de BTK** : sur sa tablette de 2 Go de RAM, déplacer la calculatrice **ralentit trop**.
- **Cause (dans mon code du 30/11)** : à **chaque mouvement du doigt** (60 à 120 fois par seconde) `PosFloatingPanel` : (1) mesurait la page (`getBoundingClientRect` + `getComputedStyle`, deux lectures qui **forcent** le recalcul de la mise en page), (2) faisait un **rendu React**, (3) déplaçait le panneau en changeant `left`/`top` (nouvelle mise en page et nouveau dessin, avec une grande ombre), et tout cela **sans limite par image**.
- **Corrigé** : pendant le glissement il n'y a **plus aucun rendu React** ni **aucune mesure** : tout est mesuré **une seule fois** au début ; la position est appliquée avec `transform: translate3d(...)` (le navigateur déplace le panneau sans refaire la mise en page), **au plus une fois par image** (`requestAnimationFrame` : les autres mouvements ne font que noter le dernier point) ; `will-change: transform` seulement pendant le glissement (puis retiré : rien n'est gardé en mémoire) ; la position (`left`/`top`) n'est écrite qu'**une fois, au relâchement** (`flushSync`, pas de saut), et **seulement si on a bougé** (un simple appui ne fait plus rien). L'image en attente est annulée au relâchement et à la fermeture du panneau. J'ai aussi retiré le **flou d'arrière-plan** (`backdrop-blur`) de la barre de recherche collée en haut de la Caisse (coûteux sur un petit processeur graphique).
- **Preuves** (`npm run test:dom:pos-float`, 55 contrôles dans un DOM simulé, compteurs de mesures et de rendus) : **200 mouvements du doigt = 0 mesure, 0 rendu React, 1 seule image demandée** ; 60 images de suite = 0 rendu et 0 mesure ; au relâchement = **1** rendu et **1** écriture. `check:pos-float` (32) vérifie dans le code que le gestionnaire de mouvement ne contient ni `setPos`, ni mesure, ni stockage. Les deux **échouent bien** (1 et 6 échecs) si on remet l'ancien comportement.
- **Limite honnête** : je n'ai **aucun navigateur ni tablette** ici, donc je n'ai **pas mesuré les images par seconde réelles**. Je prouve que le travail par mouvement est tombé à presque rien, pas que la tablette est fluide. [ ] **À essayer par BTK sur la tablette de 2 Go.**
- [ ] **Si c'est encore lent** : les touches de la calculatrice font refaire le rendu de **toute la page Caisse** (l'état `calc` vit dans `PosPage`) ; on pourrait le descendre dans la calculatrice ou mémoriser les cartes produit.

### Produits d'exemple pour essayer la Caisse (29/11)

- **Fichier** : `supabase/seed_products.sql` : **30 produits** de petite boutique (Alimentation, Boissons, Entretien, Papeterie, Emballage) avec leur **stock de départ** (une entrée « Stock de départ (exemple) » par produit, au prix d'achat). **À lancer à la main** dans l'éditeur SQL de Supabase (projet de `gestion`), **une seule fois** ; le site ne le lance jamais (règle « jamais de remplissage automatique »).
- **Les prix sont des exemples inventés**, pas ceux du marché : à changer dans Stockage > Produits. **Sûr à relancer** (`on conflict do nothing`, identifiants `seed-p-…` et `seed-m-…`) ; il ne touche à aucun autre produit, mouvement, vente ou argent.
- **Retour en arrière** (écrit dans le fichier) : `delete from public.df_stock_moves where id like 'seed-m-%'; delete from public.df_products where id like 'seed-p-%';` (à ne pas faire après avoir vendu avec ces produits).
- **Essayé sur un vrai PostgreSQL 16** (tables comme `setup-complete.sql`) : 1re exécution = 30 produits + 30 mouvements ; 2e exécution = 0 ; retour en arrière = n'efface que les `seed-` ; les champs écrits sont **exactement** ceux que le serveur garde (`cleanProduct`, `cleanStockMove`). **Contrôle** : `check:seed-products` (24 contrôles : chaque produit passe les vraies règles du site et de la caisse, le stock se calcule, vente d'essai).
- **Alertes voulues** : Sucre (8, seuil 10), Huile (6, seuil 8) et Papier A4 (3, seuil 3) sont au seuil ou en dessous pour montrer le voyant rouge.
- [ ] **À faire par BTK** : sauvegarde, puis lancer le fichier dans l'éditeur SQL, puis ouvrir la Caisse. Je ne peux pas l'exécuter sur Supabase (aucun accès).

### Idées en plus pour le stock (à décider plus tard)

- **Boutons rapides** : les produits les plus vendus en un seul geste en haut de la caisse.
- **Prix en gros** (à partir de N pièces) et prix par catégorie de client.
- **Date de péremption** et alerte des produits qui périment bientôt.
- **Réapprovisionnement** : « 8 produits sont bas », bon de commande prêt en un clic (les bons existent déjà dans Achats).
- **Plusieurs unités** (boîte de 12, pièce) avec conversion.
- **Marges et rapport** de fin de mois.

## 5bis. La base de données : à quelle étape, et quoi

**Réponse : à l'étape C8 seulement.** Avant (C1 à C7), aucune migration SQL : toutes les tables `df_*` ont la forme `id` + `data` (JSON) + `updated_at`, donc un nouveau champ ne demande pas de colonne ; ce qui compte, c'est le **code du serveur** qui garde ou jette les champs.

| Étape | Base de données | Code du serveur (`df-api`) |
|---|---|---|
| C1 à C5 | Non | Non |
| C6 (réglages `pos`) | Non (une clé de plus dans `df_settings`) | Oui : `SETTINGS_ADMIN_KEYS` + nettoyage |
| C7 (code produit) | Non (un champ de plus dans `df_products.data`) | Oui : `cleanProduct` garde `code` |
| **C8 (vendeur)** | **Oui** | Oui : route `pos-sale`, `can_sell`, produits sans prix d'achat |
| C9 (paiements, crédit, reçu) | Peut-être (crédit lié aux clients) | Oui |

**Ce que la migration de C8 contient** (fichier unique, même style que `20261023_create_df_audit.sql` et `20261021_create_df_invoices.sql`) :
1. **Table `df_sales`** : `id` (texte), `data` (JSON : numéro, date, heure, lignes `{product_id, nom, quantité, prix}`, total, montant reçu, rendu, qui a vendu, état `ok | returned | cancelled`, retours), `updated_at`. Row Level Security activée, **aucun droit pour `anon` ni `authenticated`** (lecture et écriture par le serveur seulement, comme `df_cash`), index sur la date. Elle est **prise par la sauvegarde de nuit** (`df_take_backup()` prend toutes les tables `df_*`) ; la remise à zéro (`df-restore`) **ne la touche pas**, comme `df_cash`, `df_products` et `df_stock_moves`.
2. **Numéro de vente** : on **réutilise `public.df_next_counter('sale:AAAAMMJJ')`** qui existe déjà (créée avec les factures). Aucune nouvelle table de compteurs. Le numéro devient `V-AAAAMMJJ-NNN`, sans doublon même avec plusieurs vendeurs.
3. **`df_make_sale(...)`** : fonction SQL atomique (dans une seule transaction) : verrouille les produits de la vente, **recontrôle le stock**, écrit la ligne `df_sales`, les mouvements `out` dans `df_stock_moves` et l'entrée d'argent « Ventes » dans `df_cash`, renvoie la vente. Si une ligne échoue, **rien n'est écrit**.
4. **`df_return_sale(...)`** : fonction SQL atomique : écrit les mouvements `in` du retour, la sortie d'argent « Retour client » et met la vente à jour ; **refuse** de retourner plus que le reste retournable (jamais deux fois).
5. **Retour en arrière** écrit en haut du fichier : `drop function if exists public.df_make_sale, public.df_return_sale; drop table public.df_sales;` (la table est vide au départ).

**Marche à suivre (règles du dépôt) :**
1. **Sauvegarde avant** : bouton de sauvegarde à la demande, ou `select public.df_take_backup();`.
2. BTK dit **« GO C8 »** (accord écrit dans l'en-tête du fichier SQL, comme pour `df_audit`).
3. Je **prépare** le fichier SQL et le serveur, avec `check:pos-server` ; **je ne peux pas les exécuter** (aucun accès à Supabase depuis ici).
4. **BTK lance la migration** dans l'éditeur SQL du projet de `gestion` (id `blvuwirzmtmlehafnvew`), **puis** on redéploie `df-api` par la méthode du petit `index.ts` : **dans cet ordre** (la table avant le serveur).
5. Essai en vrai avec un compte vendeur : une vente, un retour, une annulation, une vente sous le stock (refusée), une coupure réseau en pleine vente (rien d'écrit à moitié).

**Après C8** les ventes du responsable (C2 à C4) peuvent aussi passer par `pos-sale` : on garde alors **un seul chemin** pour vendre (un seul code à contrôler). Les ventes d'**avant** C8 restent lisibles (reconstruites à partir des notes) : aucune donnée à convertir.

## 6. Contrôles à écrire (comme pour E9)

- `check:pos` (C1) : recherche, panier, totaux, monnaie à rendre, stock, numéro de vente, fabrication des écritures, retours (reste retournable, jamais deux fois), clôture, double validation.
- **Câblage** : page dans la Sidebar du responsable seulement, dans le groupe Stock, une fiche dans le guide, `check:guide` et `check:site-map` à jour.
- **Graphiques** : totaux = écritures de la caisse.
- Partie B : `check:pos-server` (le bloc serveur et le site se comparent sur les mêmes cas, comme `check:payroll-modes`).

## 7. Risques à surveiller

- **Vente à moitié** : le site envoie les mouvements puis l'argent en deux fois ; un réseau coupé entre les deux laisserait un stock baissé sans argent. Dans la partie A, on envoie tout dans **la même synchronisation** et on contrôle ensuite ; **la vraie solution est la route `pos-sale` du serveur (C8)**.
- **Double toucher** sur « Valider » : bouton bloqué pendant l'envoi.
- **Arrondis** : tous les montants en Ar entiers, comme le serveur.
- **Date et heure** de Madagascar (UTC+3), comme partout dans le site.
- **Numéro de vente** : le compteur est calculé sur le téléphone en partie A ; deux appareils qui vendent en même temps pourraient prendre le même numéro. Au pire, deux ventes se partagent un numéro (la liste les regroupe) : **c'est pour ça qu'en partie B le serveur numérote**.
- **Prix d'achat** : en partie A seul le responsable est connecté, donc rien ne fuit ; en partie B le serveur ne l'envoie jamais au vendeur.

## 8. À décider avec BTK

1. **Le vendeur dès le début ?** Si oui, la partie B (C8) passe avant la mise en service chez un vrai vendeur, avec **un redéploiement**.
2. **Vente sous le stock** : refusée (conseillé), ou permise avec un avertissement ?
3. **Retour et annulation** : seulement le responsable (conseillé), ou aussi le vendeur ?
4. **Ticket** : nécessaire dès la version 1 (copier / imprimer), ou plus tard ?
5. **Quel stockage vend la caisse** quand il y en a plusieurs : un choix en haut de la page, mémorisé.
6. **Moyens de paiement utilisés** dans ton magasin (espèces seulement, mobile money, crédit…) : pour décider l'ordre de C9.
7. **La table `df_sales` et les fonctions SQL** (C8) : d'accord pour une vraie table des ventes (conseillé : historique, retours, qui a vendu), au lieu de seulement lire les notes ?

## 9. Ordre conseillé et « GO »

1. **GO C1 + C2 + C3** : la page de caisse du responsable, en espèces (utilisable tout de suite).
2. **GO C4** : retours, annulations, clôture du jour.
3. **GO C5** : graphiques de ventes.
4. Ensuite, sur décision de BTK (avec **un déploiement du serveur**) : **C6** (réglages), **C8** (vendeur : **la seule étape qui crée une table et des fonctions SQL**, sauvegarde avant, migration d'abord puis serveur), puis **C7** (scanner) et **C9** (paiements).

Chaque « GO » = une étape, un commit, ce fichier et le guide à jour, `npm run build` et `check:*` vérifiés avant d'envoyer.
