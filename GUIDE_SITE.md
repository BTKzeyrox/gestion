# GUIDE DU SITE « Gestion Pro » (Nprojet)

> **But de ce fichier : expliquer le site entièrement, sans avoir à lire le code.** Une IA (ou une personne) qui reprend le projet lit ce guide, puis `LIRE_EN_PREMIER.md` pour les règles de travail avec BTK.
> **Date de l'état décrit : 2026-10-24.** Les parties marquées `AUTO` sont générées depuis le code par `npm run guide` : ne les modifie pas à la main. `npm run check:guide` échoue si elles sont périmées ou si le texte écrit à la main cite un fichier ou une commande qui n'existe plus.
> **Règle** : toute étape qui change une page, une règle, une table ou un piège met ce guide à jour **dans le même commit** (lancer `npm run guide`, puis compléter les sections écrites à la main).

---

## 1. Le site en deux minutes

**Gestion Pro** est un site (téléphone d'abord, aussi ordinateur) pour une entreprise qui **paie son équipe à la mission** et doit **valider le travail sur preuves**, puis tenir ses clients, factures, argent, stock et achats.

- **Un site = une entreprise.** Il n'y a pas de gestion de plusieurs entreprises sur le même site.
- **Pour qui** : une équipe de 5 à 50 personnes (saisie de données, contrôle, administratif, support, tâches web). Le responsable gère tout ; les opérateurs font les missions.
- **Langues** : français et anglais. Le français est la source. L'anglais vient soit de `t(fr, en)` écrit dans la page (pages récentes, marquées `data-notranslate` pour que la traduction automatique n'y touche pas), soit de la traduction automatique `src/utils/enTranslate.ts` qui s'appuie sur le dictionnaire `src/utils/enDict.json`. Le chinois n'existe plus (ni le code, ni la police).
- **Thème** : clair et sombre, tailles de texte réglables sur l'appareil.
- **Coût** : tout tourne sur des offres gratuites (Vercel pour le site, Supabase pour la base et le serveur, Cloudinary pour les photos). Voir §9 pour ce qui change en usage commercial.
- **Plus de mode démo (M18.3, 2026-10-28)** : plus de bouton « Voir la démo », plus de lien `?demo=`, plus de bandeau, plus de suppression des données de démonstration dans les Réglages. Le site ne montre que la vraie base. Les données inventées servent seulement aux essais automatiques (`src/demo/demoData.ts`).

Ce qui est fait : les modules **M0 à M12** du plan (`TODO_MODULES.md`), la page Direction **M8** (mise à jour avec la comptabilité et le prévu contre réel), le mode hors ligne **M13** (code et serveur jusqu'à M13.7), la comptabilité **M14**, le management **M15** (sauf M15.7, plusieurs sites) et **M16** (code). Ce qui reste : tes essais (M12.6, M13.8, M14.10, M15.9, M16.8), **M17** (étude seulement) et **M18** (retrait de la démo : M18.1 et M18.2 faites, le reste attend ton « GO »).

---

## 2. Les rôles : qui voit quoi

Quatre rôles (`src/utils/roles.ts`, copie exacte dans le serveur, comparée par `npm run check:roles`). Un seul **Responsable** (identifiant `user-admin-1`, à ne jamais changer) ; il crée les autres comptes.

| Rôle | Ce qu'il peut faire | Ce qu'il ne voit jamais |
|---|---|---|
| **Responsable** (`admin`) | Tout : missions, validations, paie, clients, factures, argent, stock, achats, RH, réglages, sauvegardes, audit, Santé du site, Direction. | — |
| **Comptable** (`accountant`) | Factures, avoirs, devis, clients, achats, messagerie, réglages personnels. Il lit et écrit l'argent (collections d'argent). | Paie, comptes des salariés, présence, réglages du site, statistiques, dépenses (décision en attente, §10). |
| **Chef d'équipe** (`team_lead`) | Valide les débuts et fins de mission **de son équipe seulement**. Le serveur fait le calcul (valider fige la paie et le prix client, qu'il ne doit pas voir). **Plafond (M15.6) :** si le responsable règle un plafond (Réglages > Missions), une mission dont le prix client est au-dessus ne peut plus être décidée par le Chef d'équipe (début, fin ni refus) : le responsable décide. | Paie, réglages, argent, prix clients, autres équipes. |
| **Opérateur** (`employee`) | Prend et fait des missions, envoie les preuves, voit sa paie, ses congés, son dossier, ses tableaux, la messagerie. | Argent, clients, factures, prix clients, fiches des autres, points à améliorer de ses évaluations. |

**Comment c'est appliqué** : le navigateur filtre l'affichage, mais **le vrai contrôle est dans le serveur** (`df-api`). Il ne renvoie jamais à un opérateur les collections d'argent ou le journal de sécurité (`READ_ADMIN_COLS`), retire le téléphone et le CV des autres personnes (`stripUser`), filtre les congés et évaluations par salarié, et refuse toute écriture non permise. Une règle de sécurité sans test qui échoue si on la retire est considérée comme absente.

---

## 3. Les pages, une par une

Chaque fiche ci-dessous est la même que celle que l'assistant du site utilise (`src/utils/siteKnowledge.ts`). **Une formule qui change dans le code = cette fiche change.**

<!-- AUTO:pages -->
### Actualités  `feed`
- **Qui** : responsable et opérateur
- **À quoi ça sert** : Les annonces de l'équipe : ce qu'il faut savoir avant de travailler.
- **Comment l'utiliser** : 1. Lire les publications, les plus récentes en premier. 2. Écrire une publication si ton rôle l'autorise, puis « Visible par » : Tous, des rôles, ou des personnes choisies. 3. Menu ⋮ : Modifier, Supprimer, Épingler. « + Ajouter » : fichier, sondage, date, « J'ai lu ».
- **Règles** :
  - Réglage par rôle (Réglages > Équipe) : ne publie pas, validation par l'admin, ou publie directement. Par défaut : validation.
  - « Visible par » : le serveur ne donne la publication qu'aux rôles choisis ; l'auteur et l'admin la voient toujours.
  - Modifier ou supprimer une publication publiée : seulement les siennes, si « Peut modifier » est coché. Épingler : l'admin seul.
  - Partager : cocher une ou plusieurs personnes puis Envoyer, ou copier le lien. Il s'affiche « Voir la publication » ; hors public : « introuvable ».
  - Les derniers commentaires se voient sous la publication ; « Répondre » répond à un commentaire ; toucher un nom ouvre son profil.
  - Cloche et notifications du téléphone (Réglages > Notifications) : nouvelle publication, à valider, validée ou refusée, commentaire, réponse. Jamais le texte.
- **Dans le code** : `src/views/FeedView.tsx`

### Tableau de bord  `dashboard`
- **Qui** : responsable
- **À quoi ça sert** : Le point d'entrée de l'admin : missions du moment, alertes d'argent et de stock, objectifs du mois.
- **Comment l'utiliser** : 1. Regarder les alertes en haut et cliquer pour ouvrir la bonne page. 2. Suivre les barres d'objectifs du mois. 3. Gérer les missions du tableau (créer, modifier, relier à un client).
- **Règles** :
  - Les objectifs d'argent ne sont jamais envoyés aux employés.
  - Les objectifs se règlent dans Réglages (missions, bénéfice, plafond de dépenses).
  - Carte « Équipe connectée » : opérateurs (En cours, En ligne, En pause, Hors ligne) ; chefs d'équipe et comptables (En ligne ou Hors ligne).
  - « En ligne » = signe de vie de l'appli il y a moins de 120 s, à l'heure du serveur (une horloge d'appareil fausse ne change rien). La carte se recharge toute seule (8 s).
- **Chiffres et formules** :
  - Objectif du mois : Chiffre du mois (du 1er au dernier jour) comparé à l'objectif réglé : missions validées, bénéfice, dépenses.
- **Réglages liés** (Réglages > Conditions) : `options.mission_requires_client`
- **Dans le code** : `src/views/admin/AdminDashboard.tsx`

### Validations  `validations`
- **Qui** : responsable
- **À quoi ça sert** : Tout ce que l'admin doit accepter ou refuser : débuts et fins de mission, avances, inscriptions, réinitialisations de mot de passe, changements de profil.
- **Comment l'utiliser** : 1. Ouvrir une demande et regarder les preuves. 2. Accepter, ou refuser en donnant un motif. 3. La pastille du menu tombe à zéro quand tout est traité.
- **Règles** :
  - Connexion hors horaires : la personne écrit une raison ; tu autorises (fin de vacation, 1 à 12 h ou heure précise) ou tu refuses avec un motif.
  - Un refus demande un motif si le réglage « motif de refus obligatoire » est activé.
  - Le prix de la mission est figé au moment de la validation.
  - Chef d'équipe (E9) : « Validations de mon équipe » montre le suivi de SON équipe seulement (présents, absences, retards, heures ou quantités, validations en attente). Jamais de salaire ni de paie.
  - La Santé du site signale une mission en attente depuis plus de 24 h (réglable).
  - « Feuilles du jour à valider » : « Tout valider » valide en une fois les lignes d'un chef d'équipe (2 touches). Le refus reste ligne par ligne, avec un motif.
- **Chiffres et formules** :
  - Pastille Validations : Débuts à valider + fins à valider + avances en attente + inscriptions + réinitialisations + connexions hors horaires + demandes de profil.
- **Réglages liés** (Réglages > Conditions) : `missions.validation_hours`, `missions.refusal_reason_required`
- **Dans le code** : `src/views/admin/AdminDashboard.tsx`, src/views/TeamValidations.tsx (Chef d'équipe)

### Historique  `history`
- **Qui** : responsable
- **À quoi ça sert** : Toutes les missions passées, avec de quoi les retrouver.
- **Comment l'utiliser** : 1. Filtrer la liste pour retrouver une mission. 2. Afficher plus de lignes (50 de plus à chaque fois). 3. Ouvrir une mission pour voir son détail.
- **Règles** :
  - L'histoire d'un client reste figée quand une mission change de client.
- **Dans le code** : `src/views/admin/HistoryPage.tsx`

### Clients  `clients`
- **Qui** : responsable
- **À quoi ça sert** : Les fiches clients, leur statut calculé, leur tarif et leur chiffre d'affaires.
- **Comment l'utiliser** : 1. Créer une fiche (nom, contact, tarif facultatif). 2. Rattacher les anciennes missions avec l'outil « Missions à rattacher ». 3. Archiver un client plutôt que le supprimer s'il a des missions.
- **Règles** :
  - Le statut n'est jamais saisi : il se calcule avec les missions validées.
  - Un client qui a des missions n'est jamais supprimé, seulement archivé.
  - Les clients sont visibles de l'admin seulement.
  - Import Excel ou CSV : aperçu ligne par ligne, rien n'est écrit avant « Importer » ; les noms déjà présents sont ignorés.
- **Chiffres et formules** :
  - Prospect : Aucune mission validée.
  - Nouveau : Première mission il y a moins de N jours (60 par défaut).
  - Régulier : Au moins N missions validées sur les M derniers mois (3 sur 6 par défaut).
  - Stratégique : Parmi les P % premiers du chiffre d'affaires des M derniers mois (20 % sur 12 par défaut), avec au moins N missions (5 par défaut).
  - Inactif : Aucune mission depuis N jours ou plus (90 par défaut).
  - Prix d'une mission : 1) prix de la mission, 2) prix du client pour ce type, 3) prix par défaut du client, 4) prix du type (Réglages), 5) prix par défaut (Réglages). Un prix à 0 est un vrai prix (mission offerte).
- **Réglages liés** (Réglages > Conditions) : `clients.new_days`, `clients.regular_missions`, `clients.regular_months`, `clients.strategic_top_pct`, `clients.strategic_months`, `clients.strategic_min_missions`, `clients.inactive_days`, `options.mission_requires_client`
- **Dans le code** : `src/views/admin/ClientsPage.tsx`

### Facturation  `invoices`
- **Qui** : responsable
- **À quoi ça sert** : Faire les factures des clients, enregistrer les paiements et annuler une facture par un avoir.
- **Comment l'utiliser** : 1. Nouvelle facture : choisir le client, cocher ses missions validées, enregistrer le brouillon. 2. Émettre : le numéro est attribué par le serveur et devient définitif. 3. Chaque paiement reçu s'enregistre ; une erreur s'annule (« Annuler ce paiement »). Facture fausse : avoir.
- **Règles** :
  - Devis (si « Devis activés » est coché dans Conditions) : Brouillon, Envoyé, Accepté ou Refusé ; un devis accepté devient une facture brouillon en un clic.
  - Un brouillon n'a pas de numéro ; une facture émise ne se modifie ni ne se supprime.
  - Un paiement ne dépasse jamais ce qui reste à payer.
  - Une mission ne peut être que dans une seule facture non annulée.
  - Relance : « Envoyer par WhatsApp » ou « par SMS » ouvre le message déjà écrit ; tu appuies sur « envoyer » (rien ne part tout seul).
- **Chiffres et formules** :
  - Total d'une ligne : Quantité × prix unitaire, arrondi à l'Ar.
  - TVA : Sous-total × taux ÷ 100, arrondie une seule fois à l'Ar ; 0 si la TVA est désactivée.
  - En retard : Échéance dépassée et reste à payer. Jamais pour un avoir.
- **Réglages liés** (Réglages > Conditions) : `billing.invoice_prefix`, `billing.receipt_prefix`, `billing.payment_days`, `tax.vat_enabled`, `tax.vat_rate`
- **Dans le code** : `src/views/admin/InvoicesView.tsx`, `src/views/admin/QuotesSection.tsx`

### Achats  `purchasing`
- **Qui** : responsable
- **À quoi ça sert** : Garder la liste de tes fournisseurs, faire des bons de commande, les recevoir dans le stock et compter ton stock.
- **Comment l'utiliser** : 1. Nouveau fournisseur : nom, contact, délai habituel de livraison. 2. Bon de commande : Brouillon, Commander, puis Recevoir (en une ou plusieurs fois). 3. Inventaire : écris ce que tu as compté, puis Ajuster.
- **Règles** :
  - Recevoir crée les entrées de stock et UNE dépense « Achats », après confirmation.
  - Un bon reçu ou annulé est définitif ; un bon déjà en partie reçu ne s'annule plus.
  - Un fournisseur qui a servi ne se supprime pas : on l'archive.
  - Le stock n'est jamais saisi à la main : l'inventaire crée des ajustements.
  - Budgets (dans Finances) : attention à 80 % du plafond du mois, dépassé au-dessus de 100 %.
  - « Solder le reste » clôt un bon reçu en partie : le reste jamais livré est abandonné, sans rien ajouter en caisse ni en stock.
  - À la réception, tu peux saisir le prix réel de la livraison : seulement pour une ligne reçue pour la première fois (le prix est figé ensuite).
  - Si la dépense « Achats » d'une réception est modifiée ou supprimée dans Finances, la Santé du site le signale.
- **Dans le code** : `src/views/admin/PurchasingPage.tsx`, `src/views/admin/SuppliersSection.tsx`, `src/views/admin/PurchaseOrdersSection.tsx`, `src/views/admin/InventorySection.tsx`, `src/views/admin/BudgetsCard.tsx`

### Performance  `performance`
- **Qui** : responsable
- **À quoi ça sert** : Comment chaque salarié travaille : missions faites, refusées, délais, puis un score sur 100 et des badges calculés.
- **Comment l'utiliser** : 1. Onglet Tableau : choisir la période (7 jours, 30 jours, tout) et exporter en Excel ou en CSV. 2. Onglet Scores et badges : le classement des 30 derniers jours ; toucher un salarié ouvre sa fiche. 3. Lire le « pourquoi » de chaque score et de chaque badge avant de juger.
- **Règles** :
  - Ce sont des indicateurs, pas des sanctions : le contexte reste à l'admin.
  - Rien n'est saisi à la main : scores et badges sont calculés, aucun badge n'est donné par faveur.
  - Sous 10 missions jugées sur 30 jours, aucun score n'est affiché ; le badge Qualité demande 20 missions.
  - Un salarié ne voit que son propre score et ses propres badges, jamais le classement ni les points d'attention (sauf choix contraire dans Conditions).
- **Chiffres et formules** :
  - Taux d'acceptation : Missions validées ÷ (validées + refusées), en %. Vide s'il n'y a aucune mission jugée.
  - Délai moyen : Moyenne des durées des missions (début à fin, passage de minuit compris).
  - Score de performance : Sur 30 jours : qualité 40 % (missions validées ÷ jugées), volume 25 % (missions ÷ moyenne de l'équipe), ponctualité 20 % (jours sans retard), régularité 15 % (jours actifs ÷ jours attendus). Une partie impossible à calculer est retirée et les autres poids sont recalculés à 100 %.
  - Badges : Qualité, Ponctualité, Régularité, Rendement, Polyvalence (niveaux Bronze, Argent, Or) et Recrue prometteuse : chacun a un seuil, et la fiche dit pourquoi il est obtenu et ce qui manque pour le niveau suivant.
  - Employé du mois : Meilleur score du mois civil, à partir de 5 salariés actifs et avec assez de missions jugées ; ex æquo : tous sont cités.
- **Réglages liés** (Réglages > Conditions) : `options.badges_enabled`, `options.employee_sees_badges`, `options.employee_sees_attention`, `leave.late_limit_time`, `leave.work_days_per_week`
- **Dans le code** : `src/views/admin/PerformancePage.tsx`, `src/views/admin/PerformanceScores.tsx`

### Ma performance  `my-performance`
- **Qui** : opérateur
- **À quoi ça sert** : Ton score sur 100 et tes badges, avec le pourquoi, pour voir où tu en es.
- **Comment l'utiliser** : 1. Lire ton score sur 100 et la période qu'il couvre. 2. Regarder tes badges et ce qui manque pour le niveau suivant. 3. Comparer avec les périodes d'avant dans « Tendance ».
- **Règles** :
  - Tu ne vois que ton score et tes badges : jamais ceux des autres, jamais de classement.
  - Tout est calculé sur tes missions, rien n'est donné à la main.
  - Sous 10 missions jugées sur 30 jours, aucun score n'est affiché.
- **Chiffres et formules** :
  - Score de performance : Sur 30 jours : qualité 40 %, volume 25 %, ponctualité 20 %, régularité 15 %. Une partie impossible à calculer est retirée et les autres poids sont recalculés à 100 %.
- **Réglages liés** (Réglages > Conditions) : `options.badges_enabled`, `options.employee_sees_badges`, `options.employee_sees_attention`
- **Dans le code** : `src/components/MyPerformance.tsx`

### Mes tableaux  `sheets`
- **Qui** : responsable et opérateur
- **À quoi ça sert** : Entrer et suivre tes données comme dans Excel, puis les télécharger en Excel, Word ou PDF.
- **Comment l'utiliser** : 1. Choisir un modèle, puis un type par colonne (date, montant, téléphone, code…) : la saisie se met en forme toute seule. 2. Passer de la Grille au Formulaire (une fiche par ligne), ou travailler sur un Excel externe puis « Remettre mon fichier ». 3. Écrire une formule avec « = » (=SOMME(B1:B10)), puis Télécharger en Excel, Word ou PDF.
- **Règles** :
  - Si une colonne texte ressemble à des codes, des dates, des nombres ou à quelques mots qui reviennent, le site propose de la transformer. Rien ne change sans ton clic.
  - Date : tape seulement des chiffres (28102026), les « / » arrivent seuls ; « t » donne la date du jour.
  - Code : REF001 est suivi de REF002. Une nouvelle ligne arrive déjà avec le code suivant, la date du jour et les colonnes « reprendre la ligne du dessus ».
  - Remettre un fichier Excel AJOUTE des lignes sans rien effacer ; les valeurs à corriger sont gardées et soulignées en rouge.
  - Le fichier Excel téléchargé a de vrais types (dates, nombres), un en-tête figé, des filtres et des listes déroulantes.
  - Ce que tu supprimes va à la corbeille 30 jours : tu peux le restaurer.
  - Limites : 20 tableaux, 200 colonnes, 5 000 lignes.
  - Une formule en erreur montre #DIV/0!, #REF! ou #NAME? sans rien casser.
  - Le responsable lit les tableaux de l'équipe sans pouvoir les modifier.
  - Importer un fichier Excel ou CSV crée un nouveau tableau (aperçu avant création) : colonnes nombre et date devinées, 5 000 lignes au plus.
- **Chiffres et formules** :
  - Types de colonne : Texte, Nombre, Montant (milliers automatiques), Date (jj/mm/aaaa), Heure (hh:mm), Téléphone, Code (REF001, REF002…), Liste, Case à cocher.
  - Formules : SOMME, MOYENNE, MIN, MAX, NB, SI, ET, OU, ARRONDI, RECHERCHEV, SOMME.SI, NB.SI, AUJOURDHUI, JOURS, CONCAT, GAUCHE, DROITE et autres, en français ou en anglais.
- **Dans le code** : `src/components/MySheets.tsx`

### Stockage  `storage`
- **Qui** : responsable
- **À quoi ça sert** : Choisir un stockage (Stockage 1, 2…), voir l'essentiel au Tableau de bord, puis gérer ses produits : entrer le stock, chercher, photo.
- **Comment l'utiliser** : 1. Tableau de bord : chiffres clés, alertes, rupture proche ; toucher Épuisés ou Stock bas ouvre la liste. 2. Produits : nouveau produit = nom + quantité de départ ; chercher, filtrer, −1 / +1 ou Entrée / Sortie. 3. Catégories : liste par défaut modifiable (bouton Catégories). Mouvements : historique filtré. Analyses : graphiques par période.
- **Règles** :
  - Stockage est réservé à l'admin : le serveur refuse tout autre accès.
  - Une alerte de stock (accueil, cloche, Santé du site) ouvre le bon stockage et le bon produit, qui clignote 1,5 s.
  - Les stockages ne se mélangent jamais : chaque produit est dans un seul. « Gérer » crée, renomme, supprime : un stockage vide se supprime d'un toucher ; avec des produits, seul l'admin peut le supprimer, en écrivant le nom du stockage puis son mot de passe (le serveur fait une sauvegarde avant ; les produits jamais vendus sont supprimés, les autres archivés).
  - La quantité en stock n'est jamais saisie : elle se calcule avec les mouvements.
  - Import Excel ou CSV des produits (nom, prix, seuil) ; les quantités ne s'importent pas, on les ajoute par des entrées.
  - Seul le nom d'un produit est obligatoire : catégorie, unité, prix, seuil, quantité et photo sont facultatifs.
  - La photo d'un produit est envoyée sur Cloudinary ; le serveur n'accepte que les adresses du site.
- **Chiffres et formules** :
  - Valeur du stock : Pour chaque produit : quantité (jamais négative) × prix d'achat ; puis la somme.
  - Quantité en stock : Entrées − sorties ± ajustements.
- **Dans le code** : `src/views/admin/StoragePage.tsx`, `src/views/admin/StockDashboard.tsx`, `src/views/admin/StockMovements.tsx`, `src/views/admin/StockAnalytics.tsx`, `src/views/admin/StockCategoriesDialog.tsx`, `src/views/admin/StockSpacesDialog.tsx`, `src/views/admin/StockTab.tsx`

### Caisse  `pos`
- **Qui** : responsable
- **À quoi ça sert** : Vendre vite en espèces : taper le nom du produit, le toucher, encaisser. Le stock et l'argent se mettent à jour tout seuls.
- **Comment l'utiliser** : 1. Chercher un produit, le toucher : il s'ajoute au ticket. + / − ou le clavier changent la quantité. 2. Encaisser : touche les billets donnés par le client (ils s'additionnent), lis « À rendre », puis « Valider la vente ». 3. Le bouton Calculatrice (en haut) l'affiche ou la masque ; « Annuler la vente en cours » vide le ticket.
- **Règles** :
  - Réservé au responsable : le serveur refuse le stock et l'argent à tout autre rôle.
  - Une vente = une sortie de stock par ligne + UNE entrée d'argent « Ventes », reliées par un numéro V-AAAAMMJJ-NNN. Tout est écrit, ou rien.
  - On ne vend jamais plus que le stock, et un produit sans prix de vente ne se vend pas (ajouter le prix dans Stockage).
  - Quantité décimale (1,5) seulement pour kg, litre, mètre… ; une boîte ou une unité reste entière.
  - Plusieurs stockages : un seul vend à la fois (choix gardé sur l'appareil), changeable seulement ticket vide.
  - Photo de la boutique (bandeau de la Caisse) : en haut de la Caisse du vendeur et du responsable, un bandeau avec la photo et le nom, pour que la Caisse ressemble à une boutique. Par défaut c'est la photo de « Ma boutique » (Réglages). Une photo propre à un stockage la remplace dans ce stockage : fenêtre « Stockages » (responsable), « Photo de ce stockage », puis « Changer la photo du stockage » ou « Retirer ». Sans aucune photo, rien ne s'affiche. Le vendeur garde la photo du stockage sur son appareil, même sans réseau.
  - Calculatrice : 0 à 9, virgule, + − × ÷, %, C, ⌫, =. Chaque opération part tout de suite (2 + 3 × 4 = 20). Elle ne touche jamais au stock.
  - Un seul champ : l'expression à gauche, le résultat à droite. Le résultat s'affiche EN DIRECT, sans toucher « = » : 2 + 3 × 4 montre déjà 20.
  - Historique : chaque calcul fini avec « = » est gardé, puis effacé tout seul après 1 h (même site fermé). Toucher une ligne reprend son résultat ; « Vider l'historique » l'efface.
  - Déplace la calculatrice où tu veux : attrape sa barre du haut (doigt ou souris) ou utilise les flèches du clavier (Maj = plus loin). Elle reste visible, retient sa place ; ↺ la remet au coin.
  - Dans « Encaisser », « Utiliser comme montant reçu » copie le résultat de la calculatrice (arrondi à l'Ar) dans « Reçu ».
  - Coupures : 100, 200, 500, 1 000, 2 000, 5 000, 10 000, 20 000 Ar. « Exact » met le total, « Effacer » repart à 0. Trop peu : « Il manque … » ; assez : « À rendre … », sans détail des billets.
  - Après une vente, « Annuler cette vente » (bannière verte, 10 minutes, dernière vente, responsable) : un toucher + confirmation, tout revient. Une vente à crédit s'annule par « Ventes du jour ».
  - Sous le titre : « Aujourd'hui · 12 ventes · 184 500 Ar » (net des retours, ventes annulées non comptées, jamais la marge). Un toucher ouvre « Ventes du jour ». Le vendeur voit SES ventes.
  - Vendeur : créer un compte de rôle « Vendeur » (il ne voit que la Caisse, en plein écran, sans menu) ou cocher « Peut vendre » sur un opérateur. Jamais de prix d'achat ni d'argent.
  - Un double toucher sur « Valider la vente » ne vend qu'une fois.
  - Onglet « Ventes du jour » : les ventes du jour (numéro, heure, articles, total, état) ; un bouton change de jour ; toucher une vente ouvre son détail.
  - Retour : choisis les articles avec + et −, puis « Rendre … ». Le produit revient en stock, l'argent sort de la caisse (« Retour client »). Jamais plus que le reste, ni deux fois.
  - Annuler toute la vente : tout le reste revient en stock et l'argent est rendu ; la vente passe à « Annulée ». Rien n'est supprimé. Confirmation avant d'écrire.
  - Une boîte ou une pièce ne se rend jamais en morceaux ; un kilo ou un litre, oui (par demi).
  - Clôture du jour : ventes, retours rendus et espèces attendues (ventes − retours), avec « Copier le récapitulatif ». Un retour compte le jour où il est fait.
  - Les graphiques de ventes sont prévus (C5), pas encore là.
  - Code produit (fiche Stockage ou colonne « Code » à l'import) : la recherche trouve un produit par son nom ou son code exact. Un scanner clavier écrit le code puis Entrée : il s'ajoute au ticket.
  - Un produit épuisé n'est jamais remplacé par un autre ; deux produits ne partagent jamais un code.
  - Trier la grille : Nom, Prix, Quantité ; « Tous » = ordre habituel, ou 1 à 2 critères (le 2e départage). Un appui change le sens, un 3e retire. Gardé sur l'appareil ; sans effet pendant une recherche.
  - Colonnes : Auto (2 sur téléphone, 3 sur tablette, 4 sur grand écran) ou 2 à 6 colonnes, sur tous les écrans. Le choix est gardé sur l'appareil : un téléphone et un grand écran n'ont pas le même.
  - Plus vendu : un badge « Top sem. » ou « Top mois » marque le produit le plus vendu des 7 ou 30 derniers jours (argent net, retours déduits, 2 produits vendus au moins). Tri « Plus vendus 7 j / 30 j ».
  - Favoris : l'étoile de la carte (ou la case de la fiche Stockage) marque un produit favori, vu par tous (vendeur compris). Tri « Favoris » = favoris d'abord. Seul le responsable marque.
  - Recherche : une faute ou la même prononciation suffit (« sukre » = Sucre, « sez » = chaisse), dès 3 lettres ; les exacts d'abord. « Entrée » n'ajoute jamais un résultat proche : touchez la carte.
  - Plan de zones (vendeur) : un plan par stockage, fait de zones (grille de 6 × 6 au plus). Réglages → Zones : « Vue plan » montre toute la grille ; « Modifier le plan » ajoute ou enlève une ligne ou une colonne, crée, déplace, renomme, colore, bloque ou supprime une zone.
  - Plan de zones : « Accueil » existe toujours, ne se supprime pas et ne se bloque pas. Un produit sans zone est dans « Accueil ». Supprimer une zone remet ses produits dans « Accueil » : rien n'est effacé.
  - Plan de zones : chaque produit est dans UNE zone, choisie dans « Zone » (fiche produit du site ou « Nouveau produit » de la Caisse). Dans la fiche produit du site, « Ordre dans la zone » donne son numéro dans la zone, de 1 à 9999 : les produits numérotés passent d'abord, puis les autres par nom ; vide = pas de numéro. Remettre le produit dans « Accueil » ou effacer son numéro est bien pris en compte partout. Ces champs n'apparaissent que s'il y a au moins deux zones.
  - Plan de zones : Réglages → Zones → « Modifier le plan » → choisir une zone → « Produits de la zone » : la liste des produits de la zone, avec un numéro dans la zone et un choix de zone pour déplacer un produit tout de suite ; on peut aussi cocher plusieurs produits et les déplacer d'un coup (50 au plus). Sans réseau, ou si le serveur refuse : rien ne change et un message le dit.
  - Caisse : avec au moins deux zones, le bouton « Vue plan » apparaît en haut (entre la calculatrice et l'engrenage), et le plan s'ouvre aussi en pinçant à deux doigts. Un toucher sur une zone l'ouvre ; glisser à gauche ou à droite passe à la zone voisine dans le plan (au bord, on reste) ; dans une zone, les produits numérotés passent d'abord, puis les autres par nom (le tri choisi dans la Caisse passe avant). La recherche cherche dans toutes les zones et écrit le nom de la zone sur la carte.
  - Plan de zones : une zone bloquée est grisée, marquée d'un cadenas, et ses produits ne s'ajoutent pas au ticket (contrôle sur l'écran de la Caisse).
  - Plan de zones : partagé entre tous les appareils par le serveur (un plan par stockage). Une copie reste sur l'appareil : les zones s'affichent sans réseau, mais on ne les modifie qu'avec le réseau.
  - Plan de zones : si deux appareils modifient en même temps, personne n'écrase l'autre : le plan du serveur s'affiche et un message le dit. Aucun prix, stock ni montant n'est écrit dans le plan.
- **Chiffres et formules** :
  - Total d'une vente : Somme des lignes ; chaque ligne = quantité × prix de vente, arrondie à l'Ar.
  - À rendre : Montant reçu − total (refusé si le reçu est plus petit).
- **Dans le code** : `src/views/admin/PosPage.tsx`, `src/components/pos/PosProductCard.tsx`, `src/components/pos/PosHoldQuantity.tsx`, `src/components/pos/PosTicket.tsx`, `src/components/pos/PosPaySheet.tsx`, `src/views/PosSellerPage.tsx`, `src/views/SellerApp.tsx`, `src/Root.tsx`, `src/utils/posSeller.ts`, `src/components/pos/PosCalculator.tsx`, `src/components/pos/PosFloatingPanel.tsx`, `src/components/pos/PosSales.tsx`, `src/utils/pos.ts`, `src/utils/posSales.ts`, `src/utils/posFloat.ts`, `src/utils/posHold.ts`, `src/utils/posCount.ts`, `src/utils/posTile.ts`, `src/utils/posCalc.ts`, `src/utils/posCalcHistory.ts`, `src/utils/posCalcSession.ts`, `src/utils/posCash.ts`, `src/components/pos/PosUndoLast.tsx`, `src/utils/posUndo.ts`, `src/components/pos/PosDayChip.tsx`, `src/utils/posDayChip.ts`

### Statistiques  `stats`
- **Qui** : responsable
- **À quoi ça sert** : Les chiffres de l'entreprise : missions, finances et rapport du mois. Menu simplifié : les chiffres des missions sont dans Missions > Statistiques, les finances dans Argent > Finances.
- **Comment l'utiliser** : 1. Choisir l'onglet (Statistiques, Finances, Rapport) puis la période. 2. Saisir les entrées et dépenses dans l'onglet Finances. 3. Lire le rapport du mois dans l'onglet Rapport.
- **Règles** :
  - Finances est réservé à l'admin : le serveur refuse tout autre accès.
  - Les avances sont déjà dans les salaires : elles ne sont pas comptées deux fois.
  - Prévu contre réel (Finances, 6 mois) : dépenses prévues = total des budgets par catégorie ; revenus et paie prévus = deux montants mensuels du responsable ; le réel est calculé, jamais saisi.
  - Rapport automatique : arrêté, chaque semaine ou chaque mois, à une heure de Madagascar ; le serveur crée la fiche de la période finie et prévient. Aucun e-mail.
  - La copie figée du rapport est posée une seule fois, à la première ouverture. Une période manquée (serveur arrêté plus de 2 h) n'est pas rattrapée.
- **Chiffres et formules** :
  - Facturé : Missions validées × prix client.
  - Encaissé : Somme des paiements reçus.
  - Estimé à encaisser : Facturé − encaissé (jamais négatif). Ce n'est pas le « Reste à payer » des factures émises.
  - Dépenses : Dépenses saisies + salaires (les avances sont déjà dans les salaires).
  - Bénéfice : Encaissé − dépenses.
  - Marge : Bénéfice ÷ encaissé, en %. Vide si rien n'est encaissé.
  - Écart prévu contre réel : Revenus : réel − prévu (positif = mieux que prévu). Dépenses et paie : prévu − réel (négatif = plafond dépassé). « À surveiller » à 80 % du plafond ; « rien de prévu » quand le prévu vaut 0.
- **Dans le code** : `src/views/admin/StatsPage.tsx`, `src/views/admin/FinanceTab.tsx`, `src/views/admin/ReportTab.tsx`

### Missions  `grid`
- **Qui** : opérateur
- **À quoi ça sert** : La liste des missions disponibles pour l'opérateur.
- **Comment l'utiliser** : 1. Choisir une mission libre. 2. Le réserver et commencer la mission à l'heure. 3. Envoyer les preuves demandées à la fin.
- **Règles** :
  - Une mission « sans compte » est grisée : elle n'est pas réservable.
  - Un employé ne voit jamais les prix clients ni les fiches clients.
- **Dans le code** : `src/views/employee/EmployeeDashboard.tsx`, `src/components/PostsGrid20.tsx`

### Mission en cours / Suivi des sessions  `active-post`
- **Qui** : responsable et opérateur
- **À quoi ça sert** : Pour l'employé : sa mission active. Pour l'admin : toutes les sessions en cours.
- **Comment l'utiliser** : 1. Démarrer la mission avec la preuve de début. 2. Travailler, puis envoyer la preuve de fin. 3. L'admin valide ou refuse la session.
- **Règles** :
  - Début et fin passent par une validation de l'admin.
  - La Santé du site signale une mission en cours depuis plus de 12 h sans fin.
- **Dans le code** : `src/views/employee/EmployeeDashboard.tsx`, `src/views/admin/AdminDashboard.tsx`

### Opérateurs et sessions  `employees`
- **Qui** : responsable
- **À quoi ça sert** : La liste de l'équipe (recherche, filtres, statut en direct) et, dans l'autre onglet, le suivi des sessions en cours.
- **Comment l'utiliser** : 1. Chercher par nom, identifiant, téléphone, jour ou nuit, puis filtrer : vacation, compte, statut en direct, performance. 2. Toucher un opérateur ouvre sa fiche : session en cours, profil, page, calendrier, message, modification, accès, blocage. 3. L'onglet « Suivi des sessions » montre les sessions en cours, à valider ou refuser.
- **Règles** :
  - Accès « auto » : la connexion n'est permise que pendant la vacation, avec une marge avant et après.
  - Supprimer un profil est définitif.
  - Import Excel ou CSV : tous les comptes sont des opérateurs ; un mot de passe provisoire est montré une seule fois à la fin (100 comptes au plus).
  - Statut en direct : En cours (mission ouverte), En ligne (sans mission), En pause (mission ouverte, appli silencieuse 90 s à 30 min), Hors ligne.
  - « Compte actif » veut dire seulement « non bloqué » : cela ne dit rien de la présence, qui est donnée par le statut en direct.
  - Les boutons de gestion ne sont plus sur chaque ligne : tout passe par la fiche de l'opérateur, avec confirmation pour bloquer et supprimer.
- **Dans le code** : `src/views/admin/EmployeesManagement.tsx`

### Mon profil  `profile`
- **Qui** : opérateur
- **À quoi ça sert** : Les informations de l'employé, qu'il peut demander à modifier.
- **Comment l'utiliser** : 1. Voir ses informations. 2. Demander une modification. 3. Attendre l'accord de l'admin.
- **Règles** :
  - Un changement de profil passe par une validation de l'admin.
  - Le profil s'ouvre en touchant sa photo, en haut à droite (tous les rôles) : statut Disponible / Occupé / Absent sur cet appareil, et mot de passe.
  - Le responsable y trouve « Voir comme » : Responsable, Opérateur, Comptable ou Chef d'équipe (affichage seulement).
- **Dans le code** : `src/views/employee/EmployeeDashboard.tsx`, `src/components/CVViewerModal.tsx`

### Messagerie  `chat`
- **Qui** : responsable et opérateur
- **À quoi ça sert** : Discussions entre personnes et groupes, comme une messagerie classique.
- **Comment l'utiliser** : 1. Choisir une discussion ou un groupe. 2. Écrire et joindre un fichier ou plusieurs photos (album : 4 cases, la 4e avec « +N »). 3. Modifier ou épingler ses propres messages.
- **Règles** :
  - Appui long sur une discussion : l'épingler en haut de la liste ou la cacher. Toucher le petit rond de profil : fiche « À propos » avec les actions possibles.
  - Les discussions épinglées et cachées sont propres à chaque personne, gardées sur son appareil.
  - On ne modifie que ses propres messages, même l'admin.
  - Supprimer pour tous : l'auteur ou l'admin ; le message disparaît sans trace.
  - Une seule réaction par personne et par message.
  - Pour le responsable, chaque opérateur a un statut en direct : En cours, En ligne, En pause ou Hors ligne. Les autres rôles ne voient pas ce statut.
  - Dans l'assistant, le bouton « / » ouvre 6 boutons sous le champ : 5 envoient un message prêt, « Rédiger un message » ouvre l'éditeur.
  - Le drapeau en haut ouvre « Importants et épinglés » (cette discussion ou toutes) : toucher un message y mène. « Vu » est une icône : ✓ envoyé, ✓✓ gris vu par certains, ✓✓ bleu vu.
  - « Important pour moi » est privé. « Important pour tous » et épingler le message d'un autre : responsable, chef d'équipe, créateur du groupe (le serveur vérifie).
- **Dans le code** : `src/components/ChatView.tsx`, `src/components/AssistantChat.tsx`

### Calendrier  `calendar`
- **Qui** : responsable et opérateur
- **À quoi ça sert** : Les présences et les retards, jour par jour : d'abord tous les employés ensemble (mois, résumé, vue du jour), puis le calendrier d'un employé.
- **Comment l'utiliser** : 1. Choisir le mois et la personne. 2. Cliquer un jour pour voir les sessions. 3. Repérer les retards.
- **Règles** :
  - Les jours de repos se règlent dans Réglages (par défaut le dimanche).
  - Les heures sont celles de Madagascar (UTC+3).
  - Calendrier global : chaque case montre des chiffres avec leur icône et leur couleur (présents, retards, absents, congés, missions), sans texte. C'est la somme exacte des calendriers individuels.
  - Un clic sur un jour (calendrier global ou d'un seul employé) ouvre une fenêtre avec le détail de ce jour (flèches jour précédent / suivant) ; on reste sur le mois.
  - Dans cette fenêtre : heures d'arrivée et de départ, temps en ligne, et chaque mission (heures, durée, score, paie).
  - Filtre Congés : « Acceptés » ou « En attente » ne garde que les employés concernés ce mois-ci. Les demandes refusées ne comptent jamais.
  - Onglet « Suivi » (E9) : une fiche par employé (filtres appliqués) : présents, absences, retards, congés, missions, validations en attente. Paie du mois : responsable seulement.
  - Statut (E3) : « Objectif atteint » seulement pour la paie à la mission ; les autres types (heure, jour, pièce, commission, fixe) disent « Présent ». « Objectif » = score cible d'une mission.
  - Le résumé du mois additionne jours travaillés, absences, retards, congés (sans les dimanches), missions et paie de tous les employés affichés.
  - Vue du jour : une ligne par employé avec son statut, sa 1re mission, sa dernière fin, son arrivée et son départ. Le retard se mesure sur la 1re mission.
  - Arrivée = 1re connexion du jour. Départ = déconnexion, ou « estimé » (dernier signe de vie) si l'appli est fermée. Chef d'équipe et comptable sont suivis aussi.
  - Pastille En ligne (signe de vie depuis moins de 90 s) ou Hors ligne depuis HH:MM. Un téléphone en veille ou sans réseau peut paraître hors ligne.
- **Chiffres et formules** :
  - En retard : Début de la session après l'heure de début de la vacation + la tolérance (15 min par défaut) ; pile à la tolérance n'est pas un retard. Vacation de jour à 08:00, de nuit à 20:00 par défaut.
- **Réglages liés** (Réglages > Conditions) : `leave.late_limit_time`
- **Dans le code** : `src/views/CalendarView.tsx`

### Graphiques  `charts`
- **Qui** : responsable
- **À quoi ça sert** : Tous les graphiques du site sur une seule page : missions, argent et stock, avec une seule période pour toutes les cartes.
- **Comment l'utiliser** : 1. Choisis le groupe en haut : Tout, Missions, Argent ou Stock. 2. Choisis la période (Semaine, Mois, Année) et les flèches : toutes les cartes suivent. 3. Sur « Argent reçu et dépenses » et « Dépenses par catégorie », choisis Avec salaires ou Caisse (sans salaires).
- **Règles** :
  - Page en lecture seule : rien ne s'y saisit. Les paiements et dépenses se saisissent dans Argent > Finances (ancien menu : Statistiques > Finances) ou Trésorerie.
  - Les cartes de la caisse (solde, d'où vient l'argent, sans salaires) se lisent jour par jour : pour une année, elles montrent un mois.
  - Un seul stockage à la fois pour les cartes du stock.
- **Dans le code** : `src/views/admin/GraphsPage.tsx`, `src/views/admin/graphs/GraphCard.tsx`, `src/views/admin/graphs/GraphsMissions.tsx`, `src/views/admin/graphs/GraphsMoney.tsx`, `src/views/admin/graphs/GraphsStock.tsx`, `src/utils/graphsPage.ts`

### Trésorerie  `treasury`
- **Qui** : responsable
- **À quoi ça sert** : L'argent reçu et les dépenses du mois, sans salaires ni paie. Pour le Comptable et le responsable.
- **Comment l'utiliser** : 1. Choisir le mois avec les flèches ; lire les graphiques. 2. Ajouter un paiement reçu ou une dépense. 3. Filtrer par type ou catégorie, modifier ou supprimer une ligne.
- **Règles** :
  - Solde = argent reçu − dépenses. Les salaires et la paie restent au responsable.
  - Les lignes saisies ici sont les mêmes que dans l'onglet Finances du responsable.
  - En caisse (depuis le début) = tout l'argent reçu moins toutes les dépenses, jusqu'à aujourd'hui, sans salaires. Il ne dépend pas du mois choisi.
  - Le graphique « Solde de la caisse » part de ce qui restait à la fin du mois précédent, puis suit les jours du mois.
- **Dans le code** : `src/views/admin/TreasuryPage.tsx`, `src/views/admin/FinanceTab.tsx`

### Comptabilité  `accounting`
- **Qui** : responsable
- **À quoi ça sert** : Le journal des écritures (partie double), le grand livre, la balance, le résultat et le bilan. Les écritures viennent des factures, paiements, dépenses, paies et avances.
- **Comment l'utiliser** : 1. Appuie sur « Générer les écritures » : chaque pièce sans écriture en reçoit une, jamais de doublon. 2. Choisis la période, puis le Journal, le Grand livre, la Balance, le Résultat ou le Bilan. 3. Pour corriger : annule l'écriture (écriture inverse) puis saisis la bonne.
- **Règles** :
  - Le Comptable a aussi cette page ; seul le responsable annule une écriture.
  - Une écriture a toujours autant de débit que de crédit ; une écriture enregistrée ne se modifie jamais.
  - Le numéro d'écriture (EC-2026-0001) est donné par le serveur, dans l'ordre des dates.
  - Le Comptable lit et saisit ; seul le responsable annule. Les écritures de paie ne montrent aucun nom.
  - Le plan comptable est un plan minimal de départ, à valider par un expert-comptable.
  - La TVA collectée vient des factures ; la TVA déductible vient des achats saisis à la main (modèle « Achat avec TVA »), car les dépenses n'ont pas de champ TVA.
  - Clôture : le responsable verrouille les mois finis (onglet Clôture) ; plus d'écriture à ces dates. Au 31 décembre, le résultat passe au compte 110.
  - Rapprochement : on charge le relevé (CSV ou Excel) ; le site montre ce qui correspond, ce qui manque aux livres et ce qui manque au relevé. Rien n'est écrit sans ton accord.
  - Export pour le comptable : Excel (journal, grand livre, balance) ou CSV, sur la période choisie ; montants en nombres entiers.
  - La Santé du site signale une écriture déséquilibrée, des mois finis pas encore clos et la TVA à déclarer : ce sont des rappels, jamais des blocages.
  - Une ligne de caisse modifiée ou supprimée après sa comptabilisation est signalée : le site ne corrige rien, on annule l'écriture puis on saisit la bonne.
  - Une ligne de caisse datée dans un mois clos, sans écriture, est signalée : rouvre le mois (avec un motif), génère, puis reclos.
- **Chiffres et formules** :
  - Résultat : Produits (comptes 7) moins charges (comptes 6) de la période.
  - Balance : Pour chaque compte, total des débits, total des crédits et solde ; le total des débits égale celui des crédits.
  - TVA à payer : TVA collectée (compte 4457) moins TVA déductible (compte 4456) de la période ; négatif = crédit de TVA.
  - Bilan : Actif = soldes débiteurs ; passif = soldes créditeurs + résultat cumulé jusqu'à la date.
- **Dans le code** : `src/views/admin/AccountingPage.tsx`

### Direction  `direction`
- **Qui** : responsable
- **À quoi ça sert** : Une page de synthèse du mois en cours : argent, comptabilité, prévu contre réel, créances en retard, meilleurs clients et salariés, stock critique, alertes.
- **Comment l'utiliser** : 1. Lis les cartes de haut en bas : chacune résume une page du site. 2. Touche « Voir… » sous une carte pour ouvrir la page qui détaille. 3. Un chiffre qui te surprend : ouvre la page d'origine, c'est le même chiffre.
- **Règles** :
  - Aucun calcul nouveau : cette page reprend les chiffres des Finances, de la Facturation, des Relances, du Stock, de la Performance et de la Santé du site.
  - Le chiffre d'affaires est celui des factures émises ce mois ; sans facture, c'est la valeur des missions validées, marquée « estimé ».
  - Seuls le responsable et son accès complet voient cette page : le Comptable et les salariés ne la reçoivent pas.
  - Les cartes Comptabilité (résultat et TVA du mois) et Prévu contre réel n'apparaissent que s'il y a des écritures ou un plan réglé : rien n'est inventé.
- **Chiffres et formules** :
  - Bénéfice du mois : Argent encaissé moins dépenses saisies et salaires des missions validées (comme dans les Finances).
  - Créances en retard : Reste à payer des factures émises dont l'échéance est dépassée (comme dans les relances).
  - Stock critique : Produits sous leur seuil d'alerte ou à quantité négative (voyant rouge du Stock).
  - Résultat comptable du mois : Produits (comptes 7) moins charges (comptes 6) des écritures du mois ; les écritures de clôture ne comptent pas (comme dans le Compte de résultat).
- **Dans le code** : `src/views/admin/DirectionPage.tsx`

### Ressources humaines / Mon dossier et congés  `hr`
- **Qui** : responsable et opérateur
- **À quoi ça sert** : Le responsable garde le dossier de chaque salarié et décide des congés ; le salarié lit son dossier et demande ses congés.
- **Comment l'utiliser** : 1. Salarié : onglet Congés (type, dates, envoi) ; onglet Évaluations pour lire sa fiche et marquer « lu ». 2. Responsable : accepter un congé, ou le refuser avec un motif ; un congé accepté apparaît au calendrier. 3. Responsable : onglets Dossiers et Évaluations (fiche d'entretien avec la photo des scores, à partager).
- **Règles** :
  - Le dossier est visible par le responsable et par le salarié concerné seulement.
  - Les jours de congé sont des jours ouvrés, calculés par le serveur ; le dimanche est un repos (le samedi aussi si 5 jours par semaine sont réglés).
  - Un congé payé ne dépasse pas le solde de l'année ; deux demandes ne se chevauchent pas ; un salarié annule sa demande tant que le congé n'a pas commencé.
  - Un congé accepté n'est plus compté comme jour manqué ni comme absence.
  - Les « points à améliorer » d'une évaluation sont une note privée : le salarié ne les reçoit jamais.
  - Une évaluation en brouillon est invisible du salarié ; une fois partagée, elle ne redevient pas un brouillon.
  - Planning : une vacation Jour, Nuit ou Repos par salarié et par jour ; seul le responsable écrit, le salarié lit seulement son propre planning.
  - Conflits du planning, signalés mais jamais refusés : congé accepté, Jour le lendemain d'une Nuit, trop de jours travaillés dans la semaine.
- **Chiffres et formules** :
  - Jours ouvrés d'une demande : Jours du début à la fin inclus, sans les jours de repos (dimanche ; samedi aussi à 5 jours par semaine).
  - Solde de congé payé : Jours par an (Conditions) moins les congés payés acceptés et en attente de l'année. Vide si le réglage est à 0.
  - Ancienneté : Mois pleins depuis la date d'embauche (le jour du mois compte).
- **Réglages liés** (Réglages > Conditions) : `leave.leave_days_per_year`, `leave.work_days_per_week`
- **Dans le code** : `src/views/hr/HrPage.tsx`, `src/views/hr/DossiersSection.tsx`, `src/views/hr/LeavesSection.tsx`, `src/views/hr/ReviewsSection.tsx`

### Paie / Ma paie  `advances`
- **Qui** : responsable et opérateur
- **À quoi ça sert** : La paie des salariés, les avances et les bulletins.
- **Comment l'utiliser** : 1. L'employé demande une avance ; l'admin accepte ou refuse. 2. À la clôture d'une période, les bulletins sont calculés. 3. L'admin marque chaque bulletin payé (mode et référence).
- **Règles** :
  - La paie est mensuelle ou par quinzaine (réglage).
  - Les avances sont plafonnées à un % de ce qui est gagné dans la période (0 = pas de plafond).
  - Les retenues et pénalités sont désactivées par défaut.
  - Un employé ne voit que sa propre paie.
- **Chiffres et formules** :
  - Brut : Somme des missions validées de la période (montant figé à la validation, sinon le prix par mission des Réglages).
  - Retenues appliquées : Les pénalités, jamais plus que brut + primes.
  - Avances remboursées : Le plus petit entre l'avance restant due et la part de remboursement (en %) du reste après retenues.
  - Net : Brut + primes − retenues appliquées − avances remboursées. Jamais négatif.
- **Réglages liés** (Réglages > Conditions) : `payroll.pay_day`, `payroll.pay_rounding`
- **Dans le code** : `src/components/PayrollAdmin.tsx`, `src/components/MyPayroll.tsx`, `src/views/admin/EmployeesManagement.tsx`

### Santé du site  `health`
- **Qui** : responsable
- **À quoi ça sert** : Le site contrôle chaque page tout seul et signale ce qui mérite un coup d'œil.
- **Comment l'utiliser** : 1. Regarder les alertes, les plus graves d'abord. 2. Cliquer « Ouvrir » pour aller à la bonne page. 3. « Vérifié » ou « Ignorer » cache l'alerte ; elle revient si ça s'aggrave.
- **Règles** :
  - Ce sont des signaux à vérifier, jamais des sanctions automatiques.
  - Calcul dans le navigateur de l'admin ; un employé ne voit rien.
  - Les marques « Ignorer / Vérifié » sont gardées sur l'appareil.
  - Aucune alerte n'est lancée sans un minimum de données.
- **Chiffres et formules** :
  - Gravité : Info (pour savoir), À voir (bientôt), Urgent (maintenant). La pastille compte À voir + Urgent.
  - Comparaison statistique : Chiffre actuel comparé à la médiane des périodes d'avant, avec au moins 3 périodes ; les deux chiffres sont toujours montrés.
- **Dans le code** : `src/views/admin/HealthPage.tsx`

### Journal des erreurs  `errors`
- **Qui** : responsable
- **À quoi ça sert** : Les plantages et erreurs du site, regroupés, avec les signalements des employés.
- **Comment l'utiliser** : 1. Ouvrir une erreur pour voir le détail. 2. Copier le rapport pour le développeur. 3. La marquer « résolue ».
- **Règles** :
  - Les erreurs identiques sont regroupées avec un compteur.
  - Une erreur résolue qui revient est rouverte.
- **Dans le code** : `src/views/admin/ErrorsLog.tsx`

### Réglages  `settings`
- **Qui** : responsable et opérateur
- **À quoi ça sert** : Les réglages du site : horaires, prix, objectifs, Conditions de l'entreprise, sauvegardes.
- **Comment l'utiliser** : 1. Choisir la section à régler. 2. Enregistrer pour appliquer le changement. 3. Faire une sauvegarde avant un gros changement.
- **Règles** :
  - Niveaux de performance (Équipe) : calculés sur les missions validées du mois ; noms et seuils réglables (défaut 40, 60, 80).
  - Horaires (Équipe) : « travail normal » (un seul horaire), jour seulement, nuit seulement, ou jour et nuit. Hors « jour et nuit », les mots vacation/jour/nuit disparaissent.
  - Fin des horaires : compte à rebours de 15 min puis déconnexion automatique ; une mission ouverte est gardée.
  - Jours de travail (Équipe) : un jour décoché est un repos, jamais une absence. Le travail fait ce jour-là compte quand même.
  - Une sauvegarde de nuit est faite automatiquement et gardée environ 14 jours.
  - Les changements des Conditions sont notés dans un historique.
  - Le responsable peut cacher des pages du menu (Conditions > Pages du menu) ; rien n'est supprimé.
  - Un employé ne reçoit que le règlement et les règles de congés et de présence.
  - La visite guidée s'ouvre à la première connexion sur un appareil ; « Revoir la visite guidée » la relance.
  - Sécurité en deux étapes (facultative, responsable et Comptable) : code à 6 chiffres après le mot de passe ; garde tes codes de secours.
  - « Exporter toutes les données » télécharge un fichier complet (garde-le comme un mot de passe). Un fichier importé s'ajoute aux sauvegardes ; rien n'est remplacé sans « Restaurer ».
  - Missions récurrentes : un modèle de mission + tous les jours, certains jours de la semaine ou un jour du mois, à une heure de Madagascar. Le serveur la crée sans doublon ; 20 règles au plus.
  - Une mission récurrente manquée de plus de 2 h (serveur arrêté) n'est pas rattrapée.
  - Plafond du Chef d'équipe : au-dessus de ce prix client, seul le responsable décide (valider un début, une fin ou refuser). Le serveur refuse sans donner le montant ; 0 = pas de plafond.
- **Dans le code** : `src/views/admin/SettingsView.tsx`, `src/components/CompanyConditions.tsx`

### Feuille du jour  `worksheet`
- **Qui** : responsable
- **À quoi ça sert** : Saisir pour les opérateurs qui n'ont pas de réseau : présence, heures, quantité faite et refusée, jour par jour.
- **Comment l'utiliser** : 1. Choisir la date et le type ; « Tous présents » ou une quantité pour tous remplit d'un coup. 2. Pas de réseau : « Imprimer la feuille papier » (7 jours), à saisir plus tard. 3. Enregistrer : les lignes refusées restent à corriger.
- **Règles** :
  - Un opérateur, un jour, un type de travail = une seule ligne ; une ligne déjà saisie est refusée.
  - La date va d'aujourd'hui à 31 jours en arrière, jamais dans le futur.
  - Saisie du responsable : validée tout de suite. Saisie du Chef d'équipe : en attente du responsable ; personne ne valide sa propre saisie.
  - Le Chef d'équipe ne saisit que pour les opérateurs de son équipe.
  - Avant d'enregistrer, un résumé montre les lignes, présents, retards, absents et la paie à inscrire. Un jour d'une période de paie clôturée est refusé : rouvre la période.
  - « Présence du mois » (sous la feuille) : P, R, ½, A par jour et par personne, un tiret pour un jour oublié, des tirets pour une ligne en attente ; « Jours » = jours payés.
- **Dans le code** : `src/views/WorksheetView.tsx`, `src/utils/workEntry.ts`, `src/utils/paperSheet.ts`, `src/utils/workTypes.ts`, `src/utils/entryOnly.ts`, `src/utils/workChecks.ts`
<!-- /AUTO:pages -->

**Fenêtres et écrans qui ne sont pas des pages du menu** : connexion (`src/views/LoginView.tsx`), fiche CV d'un employé (`src/components/CVViewerModal.tsx`), « Pourquoi ce chiffre ? » (`src/components/WhyFigure.tsx`), assistant du site (`src/components/AssistantChat.tsx`), cloche de notifications, bannière de démo.

---

## 4. Le parcours d'une mission

1. Le **responsable** crée une mission : un **client**, un **type** (par défaut : Saisie de fiches, Contrôle qualité, Tâche administrative, Demande d'aide, Tâche web ; la liste se règle dans les réglages, `post_types`), une description, une quantité (« score » à faire), un justificatif demandé (`proof_mode` : selon le type, aucun, photo, note ou les deux), une date limite et une priorité (`src/utils/deadlines.ts`), éventuellement une liste de tâches à cocher (`src/utils/taskList.ts`) ou un modèle (`src/utils/missionTemplates.ts`).
2. Un **opérateur** la prend et la démarre avec une **preuve de début**. État : `pending_start`.
3. Le **responsable ou le Chef d'équipe** valide le début (`start_ok`) → état `active`. Il peut aussi refuser.
4. L'opérateur travaille puis envoie une **preuve de fin** → `pending_end`.
5. **Validation** (`end_ok`) → `completed`. À ce moment le serveur **fige la paie de l'opérateur et le prix client** (`calculated_ar`). **Refus** (`refused`) → `rejected`, avec un motif si le réglage « motif de refus obligatoire » est actif.
6. L'administrateur peut aussi **libérer de force** une session (`force_released`).
7. La paie se calcule à la clôture d'une période (mensuelle ou par quinzaine) ; les avances sont plafonnées par un réglage.

Règles de décision : `src/utils/postDecision.ts` (copie exacte dans le bloc `DECIDE` de `df-api`, comparée par `npm run check:team-lead`). Le prix client suit une règle à 5 niveaux (`src/utils/clientPrice.ts`). Les retards se calculent dans `src/utils/attendance.ts` selon l'heure limite des Conditions.

Notifications : un téléphone abonné reçoit des rappels (`src/utils/push.ts` côté appareil, `src/utils/pushRules.ts` pour les règles, `public/sw.js` pour l'affichage). Le service worker ne sert **qu'aux notifications**, pas au mode sans internet.

---

## 5. Comment les données circulent

```
Navigateur (React + Vite, hébergé sur Vercel)
   │  src/db/store.ts : UNE SEULE porte d'entrée aux données (mémoire locale + liste de ce qui a changé)
   ▼
Serveur df-api (Supabase Edge Function, fichier supabase/functions/df-api/index.ts)
   │  vérifie QUI demande, revérifie CHAQUE donnée, filtre ce que chacun peut lire
   ▼
Tables df_* (Supabase Postgres, aucun accès public : tout passe par df-api)
```

- **Lecture** : l'action `state` renvoie, collection par collection, ce qui a changé et la liste des identifiants. Le site la rappelle toutes les ~20 s par personne connectée (quota gratuit de Supabase : environ 500 000 appels par mois).
- **Écriture** : le site modifie sa copie locale (`store.ts`), puis l'action `sync` envoie les changements. Pour chaque collection, le serveur applique sa fonction `clean…` (ex. `cleanClient`, `cleanLeave`, `cleanReview`) qui **ne fait jamais confiance au navigateur** et peut **refuser** (raison renvoyée, texte clair côté site).
- **Chiffres officiels** (numéro de facture, de reçu) : attribués par le serveur par des fonctions SQL, jamais par le navigateur.
- **Moteur de démo réservé aux essais** : `db.enterDemo('admin' | 'employee')` charge `src/demo/demoData.ts` pour les tests ; en production (`import.meta.env.PROD`) elle refuse. Aucun écran du site ne l'appelle (contrôle `check:no-demo`).
- **Règle d'or du code** : les règles sont écrites **une fois, pures** (sans écran ni serveur) dans `src/utils/`, puis **copiées à l'identique** dans un bloc `BEGIN … / END …` de `df-api`. Un script `check:…` compare les deux copies et refuse toute différence.
- **Mots de passe** : `scrypt` (`scrypt$sel$hash`), jamais en clair. **Photos** : Cloudinary. **PDF, textes, Word (.docx) et Excel (.xlsx)** : bucket `df-files` (10 Mo max par fichier).
- **Sauvegardes** : `select public.df_take_backup();` (aussi chaque nuit, toutes les tables `df_*`), restauration depuis la page Réglages (admin).

### Les tables (AUTO)

<!-- AUTO:tables -->
| Collection (site) | Table (base) | Remarque |
|---|---|---|
| `users` | `df_users` |  |
| `clients` | `df_clients` | avant les missions et les sessions : une fiche créée dans le même envoi existe déjà quand on vérifie le lien |
| `suppliers` | `df_suppliers` | avant les dépenses, le stock et les bons de commande : le fournisseur existe déjà quand on vérifie le lien |
| `posts` | `df_posts` |  |
| `contracts` | `df_contracts` |  |
| `securityLogs` | `df_security_logs` |  |
| `advances` | `df_advances` |  |
| `messages` | `df_messages` |  |
| `groups` | `df_groups` |  |
| `settings` | `df_settings` |  |
| `news` | `df_news` |  |
| `cash` | `df_cash` |  |
| `products` | `df_products` |  |
| `stock` | `df_stock_moves` |  |
| `purchases` | `df_purchase_orders` | après les produits et les fournisseurs : un bon ne se crée que si tout ce qu'il cite existe |
| `invoices` | `df_invoices` | factures et avoirs (les compteurs de numéros ne sont JAMAIS une collection : uniquement des fonctions SQL) |
| `reviews` | `df_reviews` | fiches d'évaluation (M5.4) : le salarié ne reçoit que SES fiches partagées, sans « points à améliorer » |
| `sheets` | `df_sheets` | « Mes tableaux » (M12.4) : l'opérateur écrit et lit les siens, l'admin lit tous (lecture seule) |
| `leaves` | `df_leaves` | demandes de congé (M5.2) : le salarié ne voit que les siennes, l'admin voit tout |
| `shifts` | `df_shifts` | planning des équipes (M15.2) : le responsable écrit, le salarié ne voit que SON planning |
| `entries` | `df_entries` | écritures comptables (M14.3) : JAMAIS écrites par la synchro, seulement par les routes accounting-* ; lecture responsable et Comptable |
| `quotes` | `df_quotes` | devis (module 2, M2.9) : après les clients et les factures (un devis cite un client et, une fois facturé, une facture) |
<!-- /AUTO:tables -->

Remarques : le dossier salarié n'a pas de table (champ `hr` dans `df_users`). La table de numéros de factures est faite de **fonctions SQL**, jamais d'une collection.

### Les actions du serveur (AUTO)

<!-- AUTO:actions -->
`login`, `forgot`, `access-request`, `signup`, `signup-info`, `report-error`, `push-due`, `recurring-due`, `reminders-due`, `report-due`, `state`, `attendance`, `super-accounts`, `super-account-save`, `super-password`, `super-backups`, `super-backup-get`, `super-backup-now`, `super-errors`, `super-error-update`, `super-audit`, `super-health`, `super-access`, `super-access-save`, `errors`, `error-update`, `backups`, `backup-get`, `backup-import`, `backup-now`, `stock-space-delete`, `audit-list`, `switch-account`, `report-list`, `report-open`, `report-freeze`, `post-decide`, `work-entry`, `work-line-cancel`, `chat-mark`, `chat-ephemeral`, `sync`, `prefs`, `prefs-set`, `reminders`, `reminder-save`, `reminder-delete`, `reminder-snooze`, `reminder-cfg`, `assistant-memory`, `assistant-memory-save`, `assistant-memory-delete`, `push-key`, `push-subscribe`, `push-prefs`, `push-unsubscribe`, `push-test`, `news-vote`, `news-poll-close`, `news-react`, `news-comment`, `news-comment-delete`, `news-comment-react`, `typing`, `news-share`, `news-submit`, `news-decision`, `news-withdraw`, `news-edit`, `news-delete`, `story-list`, `story-create`, `story-seen`, `story-delete`, `create-user`, `give-account`, `set-password`, `totp-status`, `totp-start`, `totp-enable`, `totp-disable`, `totp-new-backup`, `totp-reset`, `logout`, `reset-decision`, `access-decide`, `force-logout`, `signup-decision`, `invoice-issue`, `invoice-cancel`, `invoice-pay`, `invoice-void-payment`, `pos-products`, `pos-sales`, `pos-plan`, `pos-plan-save`, `pos-zone-assign`, `pos-sale`, `pos-space-request`, `pos-product-add`, `pos-upload`, `pos-space-decision`, `pos-return`, `pos-exchange`, `accounting-sync`, `accounting-post`, `accounting-reverse`, `accounting-close`, `payroll-period`, `payroll-close`, `payroll-reopen`, `payroll-pay`, `payroll-bonus`, `payroll-bonus-delete`, `payroll-mine`, `chat-read`, `queue`, `upload`, `profile-request`, `profile-decision`
<!-- /AUTO:actions -->

Les collections passent par `state` (lecture) et `sync` (écriture) ; les autres actions sont des opérations précises (connexion, validation, paie, facture, notifications…).

---

## 6. Les modules (ce qui a été construit, et où)

Chaque module suit la même méthode (`TODO_MODULES.md`, « démarche commune ») : décisions de BTK → règles pures + contrôle → table (avec sauvegarde avant) → serveur → écrans → démo → contrôles → documents → essai de BTK.

| Module | Ce qu'il ajoute | Règles (site) | Table / serveur | Contrôle |
|---|---|---|---|---|
| **M0 Conditions** | Page « Conditions de l'entreprise » : identité, mentions légales, TVA, facturation, paie, congés, missions, règlement. Tout est facultatif. | `src/utils/companyRules.ts` | réglages (`df_settings`) | `npm run check:company` |
| **M1 Clients** | Fiches clients, statut calculé, prix à 5 niveaux, missions liées | `src/utils/clients.ts`, `src/utils/clientPrice.ts` | `df_clients` | `npm run check:clients` |
| **M2 Facturation** | Factures, avoirs, reçus, relances, créances, devis (annulation d'une facture = avoir, jamais suppression) | `src/utils/invoices.ts`, `src/utils/receivables.ts`, `src/utils/invoiceStats.ts`, `src/utils/invoiceDoc.ts`, `src/utils/quotes.ts` | `df_invoices`, `df_quotes` | `npm run check:invoices`, `npm run check:receivables`, `npm run check:quotes` |
| **M3 Performance et badges** | Score 0 à 100, badges à niveaux, tendance, points d'attention, employé du mois ; badges et relation des clients. **Tout est calculé et expliqué**, rien n'est donné à la main. | `src/utils/performanceScore.ts`, `src/utils/clientBadges.ts`, `src/utils/recognition.ts`, `src/utils/performanceExport.ts` | aucune (calculé) | `npm run check:badges` |
| **M4 Achats et stock** | Fournisseurs, bons de commande, inventaire, budgets par catégorie | `src/utils/purchasing.ts`, `src/utils/stock.ts` | `df_suppliers`, `df_purchase_orders` (le stock : `df_products`, `df_stock_moves`, existait déjà avant les modules) | `npm run check:purchasing`, `npm run check:stock` |
| **M5 Ressources humaines** | Dossier salarié, congés, bulletin de paie imprimable, évaluations | `src/utils/hrFile.ts`, `src/utils/leaves.ts`, `src/utils/payslip.ts`, `src/utils/reviews.ts` | champ `hr` de `df_users`, `df_leaves`, `df_reviews` | `npm run check:hr`, `npm run check:leaves`, `npm run check:reviews` |
| **M6 Missions avancées** | Date limite et priorité, modèles, liste de tâches, notifications push | `src/utils/deadlines.ts`, `src/utils/missionTemplates.ts`, `src/utils/taskList.ts`, `src/utils/pushRules.ts` | dans `df_posts` | `npm run check:deadlines`, `npm run check:templates`, `npm run check:tasks`, `npm run check:push` |
| **M7 Droits et traçabilité** | Quatre rôles, Chef d'équipe, journal d'audit, restauration | `src/utils/roles.ts`, `src/utils/auditRules.ts`, `src/utils/postDecision.ts`, `src/utils/teamLead.ts` | journal dans `df_security_logs` | `npm run check:roles`, `npm run check:audit`, `npm run check:team-lead` |
| **M8.1 Direction** | Une page de synthèse du mois, **sans nouveau calcul** | `src/utils/direction.ts` | aucune | `npm run check:direction` |
| **M14 Comptabilité** (code fait jusqu'à M14.9 ; reste la relecture d'un expert-comptable, M14.10) | Plan comptable minimal, écritures à partie double, grand livre, balance, résultat, bilan, TVA. **Règles pures (M14.1), écritures automatiques depuis factures, avoirs, argent, paie et avances (M14.2), table `df_entries` et serveur en ligne depuis `df-api` v37 (M14.3) ; page « Comptabilité » faite (M14.4) : journal, grand livre, balance, résultat, bilan, saisie et annulation. Aucune écriture n'est générée tant que personne n'appuie sur « Générer ». TVA mois par mois (M14.5), clôture par fin de mois avec report à nouveau (M14.6), rapprochement bancaire et Mobile Money (M14.7), export Excel et CSV pour le comptable (M14.8). Santé du site (M14.9) : trois rappels, jamais bloquants : écriture déséquilibrée (urgent), mois finis depuis plus de 10 jours pas encore clos, TVA à payer sur un mois fini depuis plus de 15 jours. Le site ne garde pas « déclaration faite » : un mois clos n'est plus signalé.** À valider par un expert-comptable. | `src/utils/accounting.ts`, `src/utils/accountingEntries.ts`, `src/views/admin/AccountingPage.tsx`, `src/utils/health/rules/accounting.ts` | `df_entries` | `npm run check:accounting`, `npm run check:accounting-entries`, `npm run check:accounting-server`, `npm run check:accounting-page`, `npm run check:health-accounting` |
| **M11 Admin IA Pro** | Santé du site (alertes automatiques par page), assistant sans IA externe, « Pourquoi ce chiffre ? », carte du site, IA externe facultative (désactivée par défaut) | `src/utils/health/`, `src/utils/assistant.ts`, `src/utils/siteKnowledge.ts`, `src/utils/siteSnapshot.ts`, `src/utils/advice.ts`, `src/utils/aiAssist.ts` | aucune (calcul dans le navigateur de l'admin) | `npm run check:health`, `npm run check:assistant`, `npm run check:site-map` **Liens exacts (2026-11-01, étape 1/3)** : dans « Quoi faire maintenant ? » et « Résumé du jour », chaque élément en attente (fin ou début de mission, avance, inscription, mot de passe oublié, changement de profil, accès hors horaires) a sa ligne et son bouton qui ouvre la page Validations avec le bon filtre et l'élément qui clignote (`waitingItems` dans `assistant.ts`, adresses `val-post-`, `val-adv-`, `val-sig-`, `val-rst-`, `val-prf-`, `val-acc-`) ; « + N autres » ouvre la liste filtrée ; « Équipe » = un bouton par employé (`emp-`), 8 au plus. Les demandes en attente viennent de `SnapshotInput.pending` (lu dans le navigateur, jamais envoyé à l'IA externe). **Cartes de Finances (étape 2/3)** : `src/utils/financeNav.ts` donne une adresse à chaque carte de Statistiques > Finances (`fin-profit`, `fin-treasury`, `fin-toCollect`, `fin-budgets`, `fin-plan`…). Les liens « Pourquoi ce chiffre ? » (`FIGURE_GO`) et les alertes d'argent (accueil et Santé du site) ouvrent la carte et la font clignoter ; une carte sans `data-nav` dans la page = lien cassé (`check:alert-links` l'attrape). **Boutons dans les réponses de l'IA (étape 3/3)** : `entityLinks` (`assistant.ts`) repère les personnes, clients et factures nommés par leur nom complet ou leur numéro (3 au plus) et ouvre la ligne exacte (`emp-`, `client-`, `inv-`) ; jamais de devinette (noms en double ou trop courts = pas de bouton) ; calculé dans le navigateur, les factures ne passent pas par l'instantané envoyé à l'IA. **Boutons du bas de l'assistant (2026-11-02, étape A)** : `src/utils/assistantShortcuts.ts` : À valider, Avances, Factures en retard, Stock bas, Qui travaille maintenant, Argent du mois, Clients silencieux, Résumé du jour ; le chiffre est dans le bouton, un bouton à 0 se cache, chaque réponse a des boutons exacts. **Messages prêts (2026-11-02, étape B + C)** : `src/utils/assistantMessages.ts` remplit les modèles avec les vrais éléments (relance d'une facture en retard, réponse à une avance ou une inscription, remerciement, annonce à l'équipe) ; boutons « Relancer » et « Répondre à X » dans les réponses ; le motif reste à écrire ; rien n'est envoyé. **Page Graphiques (2026-11-03, étape 1/3)** : `GraphsPage.tsx` réunit les 16 graphiques du site (Missions 3, Argent 8, Stock 5) avec les filtres Tout / Missions / Argent / Stock et une seule période ; 4 carrés sur grand écran ; « avec ou sans salaires » sur 2 cartes ; lecture seule. Les anciennes pages gardent encore leurs graphiques. |
| **M12 Mes tableaux** | Tableur simple pour saisir à la place d'Excel : formules sûres, tri, filtre, corbeille, exports | `src/utils/sheets.ts`, `src/utils/sheetFormula.ts`, `src/utils/sheetExport.ts` | `df_sheets` | `npm run check:sheets` |
| **M15.1 Missions récurrentes** (M15 en cours) | Une règle crée une mission toute seule (chaque jour, jours de la semaine ou jour du mois) à l'heure de Madagascar, jamais en double ; arrêt et reprise sans rattrapage. Réglages > Missions. | `src/utils/recurring.ts` | aucune table : règles dans les réglages (`recurring_missions`, admin seulement) ; tâche planifiée `df-recurring-due` toutes les 15 min → route `recurring-due` | `npm run check:recurring` |
| **M15.2 Planning des équipes** (M15 en cours) | Onglet « Planning » de la page Ressources humaines : grille de la semaine par salarié (Jour, Nuit, Repos, un clic par case), conflits signalés (congé accepté, Nuit puis Jour, trop de jours dans la semaine), copie de la semaine précédente. Le salarié voit « Mon planning », en lecture seule. | `src/utils/planning.ts` | table `df_shifts` ; bloc `SHIFTS` de `df-api` (seul le responsable écrit, un salarié ne reçoit que son planning) | `npm run check:planning`, `npm run check:planning-page` |
| **M15.3 Objectifs par salarié et par équipe** (M15 en cours) | Onglet « Objectifs » de la page Performance : une cible (valeur prévue) par mois ou chaque mois, pour l'équipe ou un salarié ; mesures : missions validées, taux de validation. La valeur réelle est calculée à partir des missions, jamais saisie. Lien avec les évaluations : l'éditeur de fiche (page RH) montre ces objectifs sur la période, calculés, sans les enregistrer. | `src/utils/teamGoals.ts` | aucune table : objectifs dans les réglages (`team_goals`, admin seulement) ; bloc `TEAMGOALS` de `df-api` | `npm run check:team-goals`, `npm run check:team-goals-page` |
| **M15.4 Budget prévu contre réel** (M15 en cours) | Carte « Prévu contre réel » de l'onglet Finances : pour les 6 derniers mois, revenus, dépenses, paie et bénéfice, prévu contre réel, écart et situation (dans le prévu, attention, hors prévu, en cours). Prévu : dépenses = total des budgets par catégorie (module 4), revenus et paie = deux montants mensuels réglés sur la carte. Réel : toujours calculé, jamais saisi. | `src/utils/budgetPlan.ts` | aucune table : plan dans les réglages (`monthly_plan`, admin seulement) ; bloc `BUDGETPLAN` de `df-api` | `npm run check:budget-plan`, `npm run check:budget-plan-page` |
| **M15.5 Rapport automatique** (M15 en cours ; **code fini le 2026-10-27 : règles, serveur en ligne (v45) et écran ; réglage sur « Arrêté » tant que BTK ne l'active pas ; essai de BTK à faire en M15.9**) | Le responsable choisit (Statistiques > Rapport > « Rapport automatique ») : arrêté, chaque semaine ou chaque mois, à une heure de Madagascar. À l'heure prévue, le serveur crée UNE fiche pour la période FINIE (semaine passée, lundi à dimanche, ou mois passé) et prévient le responsable ; l'identifiant vient de la période : jamais de doublon. La copie figée du rapport est posée une seule fois, à la première ouverture par le responsable, puis ne change plus. 24 fiches gardées. Pas d'e-mail. Une période manquée (serveur arrêté plus de 2 h) n'est pas rattrapée. Le rapport sait faire le mois et la semaine (la semaine n'a ni objectifs du mois, ni prévision, ni alertes). Ouvrir un rapport « en attente » le calcule avec les données du moment puis le fige. | `src/utils/autoReport.ts`, `src/views/admin/AutoReportCard.tsx` (écran), `src/utils/report.ts` (mois et semaine) | table `df_reports` (migration `20261027_create_df_reports.sql`, appliquée le 2026-10-27) : jamais une collection de la synchro, seulement les routes `report-list`, `report-open`, `report-freeze` (responsable) et `report-due` (tâche planifiée avec secret, migration `20261027_auto_report_cron.sql`, appliquée le 2026-10-27) ; bloc `AUTOREPORT` de `df-api` ; réglage `auto_report` (admin seulement) | `npm run check:auto-report`, `check:auto-report-ui`, `check:report-week` |
| **M15.6 Validation à plusieurs niveaux** (M15 en cours ; **en ligne depuis le 2026-10-27, serveur v46 ; essai de BTK à faire en M15.9**) | Un plafond réglable en Ar (Réglages > Missions > « Plafond du Chef d'équipe », 0 = aucun). Le montant comparé est le **prix client** de la mission (la paie est la même pour toutes). Au-dessus du plafond (strictement), le Chef d'équipe ne peut ni valider un début, ni valider une fin, ni refuser : le serveur répond 403 sans dire le montant ; le responsable n'est jamais bloqué. Le plafond n'est jamais envoyé au Chef d'équipe. **Limite :** le Chef d'équipe voit l'erreur au moment de décider, sa liste ne marque pas ces missions à l'avance. | `src/utils/approvalLimit.ts` | pas de nouvelle table ; réglage `team_lead_limit_ar` (admin seulement) ; bloc `LEADLIMIT` et `postDecide` de `df-api` | `npm run check:approval-limit` |
| **M15.8 Santé du site, carte du site et démo du module 15** (M15 en cours ; code fait le 2026-10-27, rien à déployer) | La Santé du site signale (à voir) les conflits du planning des 14 prochains jours et la paie ou les dépenses du mois en cours au-dessus du prévu ; la carte du site et l'assistant décrivent les missions récurrentes, le planning, le prévu contre réel, le rapport automatique et le plafond du Chef d'équipe ; la démo montre une règle récurrente. **Limites :** pas d'alerte pour le rapport automatique ni pour le plafond ; l'alerte ouvre la page, pas l'onglet. | `src/utils/health/rules/management.ts`, `src/utils/siteKnowledge.ts` | pas de nouvelle table ni de changement du serveur | `npm run check:health-management`, `npm run check:site-map` |
| **M18.6 Tableau préparé par mission** (**en ligne depuis le 2026-10-28, serveur v49 ; essai de BTK à faire avec `operator1`**) | Quand un opérateur démarre une session, le site lui prépare UN tableau dans « Mes tableaux » (groupe « Tableaux de mes missions »), avec les colonnes du type de la mission (saisie de fiches, contrôle qualité, administratif, web, aide ; inconnu = suivi de tâches), titre « Mission n° … — date » et une première ligne vide. Un seul par session (identifiant `sp-` + id de la session). Ne compte pas dans les 20 tableaux personnels (limite propre : 400). Le serveur vérifie que la session est celle de l'opérateur ; le lien ne change jamais. Le responsable lit ces tableaux, sans les modifier. | `src/utils/missionSheet.ts`, `src/utils/sheets.ts`, `src/components/MySheets.tsx` | table `df_sheets` (champ `post_id`, pas de nouvelle table) ; `cleanSheetWrite` du bloc SHEETS de `df-api` | `npm run check:mission-sheet`, `check:sheets-shared` |
| **Graphiques lisibles et thème/langue** (2026-10-29, demande de BTK, hors modules) | Trois graphiques redessinés, un style chacun : **« Argent reçu et dépenses »** (Statistiques de l'argent) = 3 gros chiffres (reçu, dépenses, solde) + 2 courbes douces avec zone colorée ; **« Facturé et reçu »** = barres larges avec onglets (Les deux / Facturé / Reçu), le reçu dans le facturé, défilement horizontal au-delà de ~12 jours ; **« Missions faites »** (Statistiques) = calendrier de carrés (plus c'est foncé, plus il y a de missions ; total, moyenne, meilleur). Toucher un point, une barre ou un carré affiche le détail SOUS le graphique. L'ancienne comparaison « période d'avant » et le « rythme de l'objectif » deviennent une ligne de texte sous le calendrier. Les autres graphiques (Bénéfice cumulé, Missions par type, Stock) ne changent pas. **Réglages > Apparence et langue** : un interrupteur soleil / lune pour le thème et une petite liste Français / English (au lieu de 4 gros boutons). | `src/components/charts/StyledCharts.tsx`, `src/components/ThemeLangControls.tsx` | aucune (site seulement) | `npm run check:styled-charts` |
| **Boutons sobres et taille du texte** (2026-10-29, demande de BTK, hors modules) | La règle globale du CSS qui mettait TOUS les boutons en gélule est retirée : les boutons ont des coins arrondis de 8 px ; 75 boutons avec texte qui avaient `rounded-full` passent en `rounded-lg`. Les ronds d'icône, les points et l'interrupteur soleil/lune gardent leur forme ronde. **Les hauteurs de 44 px et les ronds de 40 px sont gardés** : plusieurs contrôles d'accessibilité du projet exigent des cibles tactiles d'au moins 44 px. **Taille du texte (Réglages)** : Très petite (80 %), Petite (90 %), Normale (100 %), Grande (110 %) ; « Très grande » (120 %) est retirée et devient « Grande » pour ceux qui l'avaient choisie. **Messagerie** : texte des bulles de 14 px à 13 px (en rem, il suit la taille choisie), message cité de 13 px à 12 px. | `src/index.css`, `src/utils/fontSize.ts`, `src/components/FontSizePicker.tsx`, `src/components/ChatView.tsx` | aucune (site seulement) | `npm run check:ui-sober` |
| **Bandeau jaune « Hors ligne » du bas retiré** (2026-10-29, demande de BTK, hors modules) | Plus de rectangle jaune en bas de l'écran (« Hors ligne », explication, compte à rebours, bouton « Réessayer »). **L'état hors ligne reste visible dans la pastille du header** (icône wifi barré, `ConnectionChip`), qui ouvre le centre hors ligne (le bouton « Réessayer maintenant » y est quand des éléments attendent). **Le composant `ConnectionBanner` reste monté dans `App.tsx` mais n'affiche rien** : son hook `useConnectionModel(true)` fait la relance automatique des envois (toutes les `retry_seconds` secondes et au retour du réseau). **Ne pas le supprimer** : les envois en attente ne repartiraient plus tout seuls. | `src/components/ConnectionBanner.tsx`, `src/App.tsx` | aucune (site seulement) | `npm run check:header-status` |
| **Guide interactif par rôle, version 1** (2026-10-29, hors modules ; remplace la fenêtre de texte de M16.2 ; lecteur « vidéo » : voir la ligne M20 plus bas) | Quatre guides différents (`guideScripts.ts`) : responsable (9 étapes : tableau de bord, valider, clients, factures, chiffres, équipe, santé, réglages), chef d'équipe (6 : valider, refuser, plafond du responsable, messages, réglages), comptable (7 : factures, émettre, clients, achats, messages, réglages), opérateur (10 : actualités, prendre une mission, finir, tableau de mission, congé, paie, messages, calendrier, réglages). Chaque étape ouvre la VRAIE page (`onNavigate`), assombrit le reste et fait CLIGNOTER un contour (`.gp-tour-ring`) autour de l'élément réel, trouvé par un repère `data-tour` (menus : `nav-<page>`, `sheets-new`, `leave-request`) ou par le texte français ou anglais d'un bouton, d'un onglet ou d'un titre (`guideEngine.ts`). Toucher le contour lance une SIMULATION : une bulle montre ce qui se passerait ; **aucune donnée n'est lue ni écrite**. Si l'élément n'est pas là (par exemple aucune facture en brouillon), la bulle l'explique au lieu de bloquer. La bulle est du côté opposé à l'élément ; le clignotement s'arrête si l'appareil demande moins d'animations ; Échap ou Passer ferme ; à la fin on revient aux actualités. Les éléments du guide lui-même ne sont jamais visés. **Un élément n'est visé que s'il est vraiment visible à l'écran** (au moins la moitié de sa surface dans la fenêtre, pas dans une zone `aria-hidden` ou `inert`) : le menu latéral fermé, poussé hors de l'écran, est ignoré (défaut vu sur téléphone le 2026-10-30 : trait vert au bord gauche et écran noir) ; quand le même mot existe dans le menu et dans la page, la page passe avant ; un cadre de moins de 8 px est refusé ; le fond est assombri à 45 % (40 % de noir sans cadre). **Pour ajouter une étape** : l'écrire dans `guideScripts.ts` ; `check:guide-tour` vérifie que le texte visé existe dans la bonne page. | `src/components/TourGuide.tsx`, `src/utils/guideEngine.ts`, `src/utils/guideScripts.ts` | aucune (site seulement) | `npm run check:guide-tour`, `check:tour` |
| **M20.1 à M20.3 Guide en « vidéo courte »** (2026-10-30, faits ; M20.4 à M20.7 à faire) | **Lecteur** : lecture automatique, une scène = 4 à 7 secondes ; sur chaque scène avec simulation un **doigt animé glisse vers l'élément, touche (onde), puis la bulle montre le résultat** (« Simulation : rien n'est modifié ») ; pause (qui garde le temps déjà joué), précédent, suivant, liste des scènes, « Rejouer » à la fin, barre de progression par scène ; **sans animation et sans lecture automatique si l'appareil demande moins d'animations**. **Bulle claire à couleurs fixes** (nette en thème sombre comme clair), fond assombri à 28 % ; sans élément trouvé la bulle va en bas et la page n'est pas assombrie. **Détection par compte** : chaque nouveau compte (chef d'équipe et comptable compris) voit son guide une fois par appareil ; **en « Voir comme »** le guide suit le rôle regardé (une ouverture par rôle regardé). Étape « Valider » du responsable : filtres « Débuts / Fins / Avances » (les boutons « Valider le départ / la fin » ne sont que dans la fenêtre d'une demande) ; étape « Accepter une avance ». **Pour ajouter une scène** : `guideScripts.ts` ; le texte visé doit être un VRAI libellé de la page (contrôlé). | `src/components/TourGuide.tsx`, `src/utils/guideEngine.ts` (`sceneDuration`, `sceneEvents`, `bubbleDock`), `src/utils/guideScripts.ts`, `src/App.tsx` (« Voir comme ») | aucune (site seulement) | `npm run check:guide-tour` (80 contrôles) |
| **M16 Facilité et sécurité** (en cours) | M16.1 fait : import Excel et CSV (clients, produits, salariés, tableaux) avec aperçu ligne par ligne. M16.2 faite : visite guidée par rôle à la première connexion sur un appareil (textes pris dans la carte du site), à revoir dans Réglages. M16.3 faite : après 5 mots de passe ratés sur un compte (ou 20 depuis une même adresse), la connexion est refusée pendant 1 minute, puis 2, 4… jusqu'à 30 minutes (5 minutes pour le responsable) ; jamais définitif, un bon mot de passe ne passe pas pendant le délai ; le début de chaque délai est écrit dans le journal d'audit. M16.4 faite : sécurité en deux étapes facultative (Réglages) pour le responsable et le Comptable : code à 6 chiffres d'une application d'authentification après le mot de passe, 8 codes de secours à usage unique, le responsable peut remettre à zéro celle d'un Comptable. M16.5 faite : « Exporter toutes les données » (fichier complet) et « Importer un fichier d'export » dans Réglages > Sauvegardes ; un fichier importé s'ajoute à la liste, la reprise se fait par « Restaurer » avec toutes ses protections. M16.7 faite : la Santé du site (page Système) signale les délais de connexion des dernières 24 h ; tout le module est dans la carte du site, l'assistant et ce guide. M16.6 faite (liens) : dans Factures > À relancer, « Envoyer par WhatsApp » et « Envoyer par SMS » ouvrent le message de relance déjà écrit (numéro du client mis au format Madagascar) ; la personne appuie sur « envoyer » ; aucun envoi automatique. Le reste ( export complet, WhatsApp) à venir | `src/utils/importRules.ts`, `src/utils/importFile.ts`, `src/utils/tour.ts`, `src/components/TourGuide.tsx`, `src/utils/loginGuard.ts`, `src/utils/totp.ts`, `src/components/TwoStepCard.tsx` | `df_login_attempts` (compteurs d'essais), `df_totp` (secret et empreintes des codes de secours ; serveur seulement ; la visite est gardée sur l'appareil ; l'import réutilise les règles de saisie, le serveur revérifie) | `npm run check:import`, `npm run check:import-page`, `npm run check:tour`, `npm run check:login-guard`, `npm run check:totp`, `npm run check:totp-page`, `npm run check:export` |

Versions du serveur en ligne : voir `AI_STUDIO.md` (chaque déploiement note la version, le commit et le retour en arrière). Exemples : M5.1 et M5.2 en v26, M5.4 en v29 (sauvegarde n° 35), Mes tableaux en v31.

**Décisions de fond à connaître** (prises par BTK) :
- Argent, factures, clients, tarifs : **réservés au responsable côté serveur**.
- Une facture émise **ne se supprime jamais** : on l'annule par un **avoir**.
- Les chiffres de la démo restent locaux ; aucun chiffre inventé dans la vraie base.
- Le salarié ne reçoit **jamais** les points faibles le concernant (« points à améliorer » d'une évaluation, points d'attention de la performance).
- La paie est à la **mission** (tarif figé à la validation).
- Un module à la fois ; une étape = un commit + le plan à jour.

---

## 7. Où est quoi dans le code, et comment modifier

### Carte des fichiers (AUTO : première phrase de chaque fichier)

<!-- AUTO:codemap -->
**Règles du site (`src/utils/`)**

| Fichier | Rôle |
|---|---|
| `accessRequest.ts` | Demande de connexion hors horaires : règles pures (heure de fin d'une autorisation). Le serveur (df-api) a la même copie ; `npm run check:access-request` compare les deux. |
| `accounting.ts` | Comptabilité (module 14, M14.1) : règles pures, sans écran, sans serveur, sans table. Contrôlé par `npm run check:accounting`. |
| `accountingEntries.ts` | Écritures AUTOMATIQUES (module 14, M14.2) : règles pures qui transforment chaque pièce du site en écriture comptable. Sans écran, sans serveur, sans table. |
| `accountingExport.ts` | Export pour le comptable (module 14, M14.8) : règles pures, sans écran, sans serveur. Contrôlé par `npm run check:accounting-export`. |
| `actionFeedback.ts` | Retour visible après un bouton d'action (Enregistrer, Copier, Publier, Envoyer, Télécharger, Supprimer…). Utilisé par : les boutons d'action de tout le site. |
| `advice.ts` | Solutions proposées (suggestions) pour chaque règle de la Santé du site. Texte fixe, FR/EN, jamais d'accusation : ce sont des pistes que l'admin juge lui-même. |
| `aiAssist.ts` | Assistant IA externe (niveau B, M11.13) côté site. ADMIN SEULEMENT, DÉSACTIVÉ PAR DÉFAUT (case dans Réglages, réglée sur cet appareil). |
| `alerts.ts` | Alertes de l'accueil admin (sans écran, sans serveur). Contrôlé par `npm run check:phase4`. |
| `alertsDb.ts` | Liste des alertes de l'admin, gardée en mémoire jusqu'au prochain changement de données ; lit le store, aucun appel serveur. |
| `approvalLimit.ts` | Validation à plusieurs niveaux (module 15, M15.6). Règles pures : sans écran, sans serveur. Contrôlé par `npm run check:approval-limit`. |
| `assistant.ts` | Assistant « Admin IA Pro », niveau A (module 11, M11.10) : AUCUNE IA externe, que des règles et des calculs faits dans le navigateur de l'admin. |
| `assistantActions.ts` | Assistant : créer un rappel, un événement ou une tâche à partir d'une phrase (BTK, 2026-11-08, étape C1). |
| `assistantExtras.ts` | Assistant : résumé de la journée / de la semaine, modèles de messages, fichier à télécharger (BTK, 2026-11-09, étape C3, points 3, 2 et 4). |
| `assistantMemory.ts` | Mémoire de l'assistant (BTK, 2026-11-08) : « mémorise : … » enregistre la phrase telle quelle, « qu'est-ce que tu as retenu ? » la relit, |
| `assistantMenu.ts` | Menu « / » de l'assistant (comme le clavier de Telegram) : 6 gros boutons, sans défilement, sans recherche, sans titre. |
| `assistantMessages.ts` | Messages prêts, DÉJÀ REMPLIS avec les vrais éléments du site : relancer un client en retard, répondre à une avance ou à une inscription, remercier un client, prévenir l'équipe. |
| `assistantMission.ts` | Assistant : créer une MISSION à partir d'une phrase (BTK, 2026-11-09, étape C3, point 1). Admin seulement. |
| `assistantPublish.ts` | Assistant : publier une annonce (et plus tard un sondage) dans les Actualités depuis une phrase (BTK, 2026-11-08, étape C2). |
| `assistantShortcuts.ts` | Boutons du bas de l'assistant : chacun montre un vrai chiffre du jour et mène à l'élément exact (À valider, Avances, Factures en retard, Stock bas, Qui travaille, Argent du mois, Clients silencieux, Résumé du jour). |
| `attachments.ts` | Préparation (compression des photos) et envoi des pièces jointes des publications et commentaires ; touche le navigateur et le réseau. |
| `attendance.ts` | Retard d'une session (utilisé par le calendrier et par les alertes). Pur, sans écran. |
| `attendanceView.ts` | Arrivée, départ et pastille « en ligne / hors ligne » pour TOUS les rôles suivis (opérateur, chef d'équipe, comptable). |
| `auditRules.ts` | Journal d'audit (M7.2) : règles pures, sans écran ni serveur. Le serveur (bloc AUDIT de df-api) a la même copie ; `npm run check:audit` compare les deux. |
| `autoReport.ts` | Rapport automatique (module 15, M15.5). Règles pures : sans écran, sans serveur. Contrôlé par `npm run check:auto-report`. |
| `avatarColor.ts` | Couleur d'une personne tirée de sa photo de profil (sinon de son nom) ; lit l'image dans le navigateur, aucun serveur. |
| `backBubble.ts` | Bulle de « Retour » (comme le geste des Redmi / d'Android) : la page ne bouge pas ; une bulle à flèche sort du bord gauche, suit le doigt de haut en bas, |
| `backupExcel.ts` | Sauvegarde Excel des données du store (une feuille par thème), téléchargée par le navigateur ; aucun mot de passe exporté. |
| `bankRecon.ts` | Rapprochement bancaire et Mobile Money (module 14, M14.7) : règles pures, sans écran, sans serveur, sans table. Contrôlé par `npm run check:bank-recon`. |
| `bottomNavItems.ts` | Les pages de la barre du bas (téléphone) selon le rôle. Utilisé par : components/BottomNav.tsx. Contrôlé par scripts/check-bottom-nav.ts. |
| `budgetPlan.ts` | Budget prévu contre réel (module 15, M15.4). Règles pures : sans écran, sans serveur. Contrôlé par `npm run check:budget-plan`. |
| `bugFixes.ts` | Bugs corrigés automatiquement : compare une erreur du journal à la liste src/data/bugFixes.ts. |
| `calendarGlobal.ts` | Calendrier GLOBAL (tous les employés) : mois, résumé et vue du jour. Règles pures, sans écran, sans réseau ; contrôlé par `npm run check:calendar-global`. |
| `cashVoid.ts` | Paiements annulés (Module 23, M23.3a) : règle UNIQUE pour savoir quelles lignes de caisse comptent vraiment. |
| `chartData.ts` | Données des graphiques : parties réelles, prévision en pointillé, rythme d'un objectif (purs, sans écran). |
| `chartParts.ts` | Règles pures des graphiques « C3 » : parts de l'anneau, barres de classement, jauge d'objectif, mini-courbe. |
| `chartScale.ts` | Calculs des graphiques (purs, sans écran) : graduations rondes, courbe douce, point le plus proche, statistiques. |
| `chatAbout.ts` | Fiche « À propos » d'une personne ou d'un groupe dans la messagerie : règles pures (quoi montrer, quelles actions), sans écran ni serveur. |
| `chatBack.ts` | Pont « Retour » du chat : le glissement de retour (App.tsx) demande à la messagerie si une discussion est ouverte (téléphone) et la referme vers la liste. |
| `chatMarks.ts` | Repères sur les messages du chat (2026-11-12) : Important (privé, gardé sur l'appareil), Épinglé (existant), Transféré (nouveau). |
| `chatMarksList.ts` | Liste « Importants et épinglés » du chat (étape 1 de la demande de BTK, 2026-11-12) : règles pures, sans écran ni serveur. |
| `chatPrefs.ts` | Préférences de messagerie propres à chaque personne, gardées sur son appareil : |
| `chatScrollGuard.ts` | Messagerie : un glissement du doigt au bout d'une liste (tout en haut ou tout en bas) ne doit JAMAIS faire bouger la page, |
| `chatSearch.ts` | Recherche dans une conversation (2026-11-12) : par texte, par jour, ou les deux. Règle pure, utilisée par components/ChatSearch.tsx. |
| `chatShared.ts` | Droits « pour tous » du chat (M28.2) : qui peut poser « Important pour tous » ou épingler le message d'un autre. Règles pures, sans écran ni serveur. |
| `chatSwipe.ts` | Balayage de la barre de saisie du chat (M28.4) : un geste horizontal qui ouvre le réglage « Messages éphémères ». Règles pures. |
| `chatTemplates.ts` | Messagerie S4 (2026-11-09) : modèles de messages personnels (réponses rapides, gardés sur CET appareil) et règle du message programmé. |
| `clientBadges.ts` | Badges et score de relation des CLIENTS (module 3, M3.5) : règles pures, sans écran ni serveur. Contrôlé par `npm run check:client-badges`. |
| `clientBadgesDb.ts` | Badges des clients calculés avec les données du site (module 3). Réservé au responsable : un salarié n'a ni clients ni factures. |
| `clientPrice.ts` | Règles pures (sans écran, sans serveur) du prix client d'une mission : prix de la mission, du client, du type, puis prix par défaut. |
| `clients.ts` | Clients (module 1) : statut calculé, chiffres et prix. Règles pures : pas d'écran, pas de serveur, pas de table. |
| `companyRules.ts` | Conditions de l'entreprise (module 0) : valeurs de départ, validation et filtre employé. |
| `composerKeys.ts` | Champs de message à plusieurs lignes (BTK, 2026-11-08) : même règle partout. |
| `copyImage.ts` | Copier une image dans le presse-papiers (pour la coller ailleurs) sans la télécharger. Le presse-papiers n'accepte sûrement que le PNG : les autres formats sont convertis. |
| `customWorkTypes.ts` | Types de travail créés par le responsable (module 26, M26.6b) : « Créer mon type de travail ». Règles pures, sans écran, sans serveur. |
| `dataUrls.ts` | Photos « collées » dans un enregistrement (module 13, M13.5b) : quand l'envoi d'une photo échoue (pas de réseau), l'appli garde la version compressée |
| `dayDetail.ts` | Règles pures (sans écran, sans serveur) du détail d'un employé pour un jour : connexions, missions et totaux. |
| `dayStatus.ts` | Statut d'une journée pour un opérateur (calendrier individuel ET calendrier global : la MÊME règle, donc les mêmes chiffres). Pur, sans écran. |
| `deadlines.ts` | Date limite et priorité d'une mission (module 6, M6.1). Règles pures : sans écran, sans serveur. Contrôlé par `npm run check:deadlines`. |
| `deepLink.ts` | Lien exact d'une notification externe (push) : le clic ouvre la bonne page, au bon élément, avec le même clignotement de 1,5 s que la cloche. |
| `direction.ts` | Page « Direction » (module 8, M8.1) : UNE page de synthèse pour le responsable. Règle pure, sans écran ni serveur. |
| `drafts.ts` | Brouillons de texte (BTK, 2026-11-12) : ce qu'on tape sans l'avoir envoyé est gardé sur l'appareil et remis au retour (changement d'application, rechargement, réseau coupé). |
| `empTracking.ts` | Fiche de suivi par employé (E9) : règles pures, sans écran ni réseau. |
| `enTranslate.ts` | Traduit l'interface française en anglais en remplaçant les textes de la page (dictionnaire enDict.json) ; agit sur la page du navigateur. |
| `enterNext.ts` | Ordinateur : « Entrée » dans un champ de formulaire = champ suivant ; dans le dernier = envoyer. |
| `entryOnly.ts` | Employé « suivi par saisie seulement » (module 26, M26.7) : règles pures, sans écran, sans serveur. |
| `errorReport.ts` | Rapports d'erreur : construction, mémoire locale (20 derniers), envoi limité au journal, texte à copier. |
| `exportDoc.ts` | Télécharger un document (bulletin, facture, reçu, rapport) en PDF ou en Excel, en plus d'« Imprimer ». |
| `exportFile.ts` | Export complet et reprise (module 16, M16.5) : règles pures. Le fichier est exactement celui du bouton « Télécharger » des sauvegardes |
| `feedScroll.ts` | Position de défilement du fil Actualités : gardée quand on va sur une autre page (recherche, menu…) et rétablie au retour, |
| `fileLabel.ts` | Nom neutre d'un fichier joint : « Document PDF », « Tableur »… (le vrai nom d'origine et la taille ne sont montrés qu'à l'admin : c'est trop d'informations publiques). |
| `filterBar.ts` | Barre de filtres commune (module 22, M22.7) : règles pures. Même texte partout : « Nom (3) » ; un filtre à 0 reste visible mais grisé. |
| `finance.ts` | Finances : règles pures (sans écran, sans serveur). Utilisées par l'onglet « Finances » et par le contrôle `npm run check:finance`. |
| `financeNav.ts` | Adresses (data-nav) des cartes de la page Finances et de la page Graphiques : les liens des chiffres de l'assistant et des alertes |
| `financeStats.ts` | Finances : chiffres « vraie entreprise » (sans écran, sans serveur). Utilisés par l'onglet Finances et par `npm run check:finance-stats`. |
| `finePointer.ts` | Vrai sur un ordinateur avec souris (curseur précis), faux sur tablette et téléphone (doigt). |
| `fixedSalary.ts` | Salaire fixe dans la fiche de paie (module 26, point faible T1, 2026-11-09). Règle pure, sans écran ni serveur. |
| `fontSize.ts` | Taille du texte, réglée sur cet appareil (garde dans le navigateur) |
| `formatUtils.ts` | Petits formats d'affichage : points et scores abrégés (1M), montants en Ar, libellés de badge et de vacation, pluriels. |
| `gestionMode.ts` | Application plein écran du GESTIONNAIRE (Caisse, ventes, produits et stock, graphiques, réglages) : règles pures, sans écran ni réseau. |
| `goals.ts` | Objectifs du mois et prévision simple (sans écran, sans serveur). Contrôlé par `npm run check:phase4`. |
| `graphsNav.ts` | « Voir les graphiques » : un bouton des anciennes pages ouvre la page Graphiques sur le bon groupe (Missions, Argent ou Stock). |
| `graphsPage.ts` | Page « Graphiques » du responsable : tous les graphiques du site sur une seule page (20 cartes), classés Missions / Argent / Stock, |
| `guideEngine.ts` | Guide interactif (visite guidée, module 16 revu le 2026-10-29) : règles pures, sans écran, sans serveur. Contrôlé par `npm run check:guide-tour`. |
| `guideScripts.ts` | Les 4 guides interactifs (un par rôle, 2026-10-29). Chaque étape ouvre la vraie page et fait clignoter un élément réel ; certaines proposent une petite simulation. |
| `haptic.ts` | Retour tactile (très courte vibration) aux gestes clés : tirer pour actualiser, envoyer, voter, appui long, valider (BTK, 2026-11-12). Touche le téléphone, pas le serveur. |
| `headerPath.ts` | Chemin de l'en-tête (« Gestion Pro › Missions › À valider ») : règles pures, sans écran. Contrôlé par scripts/check-form-wide.ts. |
| `healthDb.ts` | « Santé du site » : relie le moteur d'alertes (src/utils/health/) aux données du site. ADMIN SEULEMENT (liste vide pour un employé : il n'a ni argent ni stock). |
| `healthNotif.ts` | Notifications de la cloche pour l'admin (M11.7 / M9.4) : règles PURES (aucun écran, aucun serveur). |
| `hrFile.ts` | Dossier du salarié (module 5, M5.1) : règles pures, sans écran ni serveur. |
| `i18n.ts` | Table des textes de l'interface par clé (menus, grille, connexion) et getTranslation ; pur, sans écran ni serveur. |
| `imageCache.ts` | Photos gardées pour le hors ligne (cache « df-images » du service worker, voir public/sw.js). Elles ne sont PAS chiffrées comme les données : |
| `imageUtils.ts` | Justificatif de remplacement (image SVG générée localement, sans service externe). |
| `importFile.ts` | Import Excel et CSV (module 16, M16.1) : lire un fichier choisi par le responsable et le rendre en tableau de textes. |
| `importRules.ts` | Import Excel et CSV (module 16, M16.1) : règles pures, sans écran, sans serveur, sans réseau, sans lecture de fichier. |
| `invoiceDoc.ts` | Facture, avoir et reçu imprimables (A4), même méthode que le bulletin de paie : page claire isolée, tout échappé, « Imprimer » puis « Enregistrer en PDF ». |
| `invoiceStats.ts` | Chiffres de facturation pour Finances, Statistiques et le rapport du mois (module 2, M2.8). Pur : sans écran, sans serveur. Contrôlé par `npm run check:invoice-stats`. |
| `invoices.ts` | Facturation : règles pures (sans écran, sans serveur). Utilisées par l'écran « Facturation » et par `npm run check:invoices`. |
| `isPhone.ts` | Vrai sur un TÉLÉPHONE (écran étroit, ou paysage très bas avec le doigt) ; faux sur tablette et ordinateur. |
| `keyboard.ts` | Clavier virtuel ouvert ? (iPhone : la vue visible rétrécit et la page est poussée vers le haut) |
| `lazyRetry.ts` | Pages chargées à la demande : si le fichier de la page arrive vide ou échoue (réseau lent, iPhone, site mis à jour), |
| `leaves.ts` | Congés et absences (module 5, M5.2) : règles pures, sans écran ni serveur. |
| `listNav.ts` | Navigation au clavier dans une liste de suggestions (recherche de l'en-tête). |
| `loginGuard.ts` | Blocage après trop d'essais de connexion (module 16, M16.3) : règles pures, sans écran, sans serveur, sans réseau. |
| `longPress.ts` | Appui long (messages et discussions du chat) — règles pures (2026-11-13). Utilisé par ChatView.tsx. |
| `menuGroups.ts` | Menu fusionné (module 22, M22.5) : règles PURES, sans écran ni serveur. 25 entrées d'avant → 12 entrées (Calendrier et Réglages ont leur propre entrée) avec onglets. |
| `menuMode.ts` | Menu fusionné (module 22, M22.6) : réglage de CET appareil (« Menu simplifié » ou « Ancien menu ») + dernier onglet retenu par entrée. |
| `menuNav.ts` | Menu simplifié : aller à une entrée ou à un onglet, et quelles entrées sont dans la barre du bas (téléphone). Pur, sauf le réglage de l'onglet de Statistiques. |
| `menuPages.ts` | Les pages qu'on peut cacher, rangées comme le menu simplifié (Réglages > Général > Pages du menu). Règles PURES (aucun écran, aucun serveur), contrôlées par check:boutique. |
| `messageLinks.ts` | Rappels par WhatsApp et SMS (module 16, M16.6) : règles pures. Aucun envoi automatique, aucun service payant, aucune clé : |
| `messageTemplates.ts` | Modèles de messages FR/EN (M11.11). Pur : pas d'écran, pas de serveur, pas d'envoi. L'admin relit et modifie le texte avant de l'utiliser. |
| `missionGuides.ts` | Guides des 5 types de mission : ce qu'il faut faire, quel justificatif envoyer, ce que le responsable vérifie. |
| `missionSheet.ts` | Tableau préparé par mission (module 18, M18.6). Règles pures : sans écran, sans serveur. Contrôlé par `npm run check:mission-sheet`. |
| `missionTemplates.ts` | Modèles de mission (module 6, M6.2). Règles pures : sans écran, sans serveur. Contrôlé par `npm run check:templates`. |
| `modalGuard.ts` | Fermeture d'une fenêtre par un clic sur le fond sombre. Règles pures, sans écran. Contrôlé par `npm run check:reason-modal`. |
| `moduleSwitch.ts` | Interrupteur de modules : le responsable peut CACHER des pages du menu (rien n'est supprimé, les données restent). |
| `monthGrid.ts` | Grille de présence du mois (M27.10) : les personnes en lignes, les jours en colonnes, P / R / ½ / A et le total de jours. Règles pures, sans écran ni serveur. |
| `monthLevel.ts` | Niveau de performance d'un opérateur = nombre de missions VALIDÉES dans le mois (du 1er au dernier jour, heure de Madagascar). Règle pure, calculée, jamais donnée à la main. |
| `myDay.ts` | « Envoyer ma journée » (E5b, TODO_SUIVI_PAIE.md) : l'employé envoie lui-même sa ligne ; elle attend la validation du chef d'équipe ou du responsable. |
| `navIntent.ts` | Filtre à appliquer sur la page Validations quand on arrive depuis une notification |
| `navMode.ts` | Réglage « Menu du téléphone » : barre du bas (défaut) ou seulement le haut, comme avant. Utilisé par : App.tsx, TopBar.tsx, BottomNav.tsx, ThemeLangControls.tsx. |
| `navTarget.ts` | « Va exactement à cet élément » : une page marque ses éléments avec data-nav="...", |
| `newsAccess.ts` | Actualités : qui peut publier, qui peut modifier, qui peut voir (règles pures, copie identique dans supabase/functions/df-api/index.ts, bloc NEWSACCESS ; contrôlé par scripts/check-news-access.ts) |
| `newsLink.ts` | Lien direct vers une publication des Actualités, et lecture de ces liens dans un message (règles pures, sans écran, sans réseau ; contrôlé par scripts/check-news-link.ts) |
| `notifSound.ts` | Bip de notification et préférence du son (activé, volume) gardée sur cet appareil ; utilise l'audio et le stockage du navigateur. |
| `notifView.ts` | Affichage de la cloche : heure de Madagascar + filtres (règles pures, testées dans scripts/check-notif-view.ts) |
| `notifications.ts` | Construit la liste de la cloche (à valider, refus, messages, Actualités, alertes Santé) et l'état lu ou non lu ; lit le store et le navigateur. |
| `offline.ts` | Mode hors ligne (module 13, M13.2) : règles pures, SANS écran, SANS serveur, SANS stockage. Contrôlé par `npm run check:offline`. |
| `offlineServer.ts` | Règles du SERVEUR pour les actions envoyées après une coupure (module 13, M13.7) : « une même action n'est exécutée qu'une fois ». |
| `offlineShell.ts` | Enregistre le service worker pour que l'appli s'ouvre sans réseau (module 13, M13.4). Seulement en production (jamais en développement : |
| `offlineSync.ts` | Pont entre le magasin de données et la file d'actions hors ligne (module 13, M13.5) : règles pures, sans réseau, sans stockage. |
| `offlineText.ts` | Textes et décisions d'affichage du mode hors ligne (module 13, M13.6) : règles pures, sans écran, sans réseau. Contrôlé par `npm run check:offline-ui`. |
| `offlineVault.ts` | Copie locale du mode hors ligne (module 13, M13.3) : garder sur l'appareil, PAR PERSONNE, la dernière copie des données et la file d'actions, |
| `operatorList.ts` | Liste des opérateurs : recherche, filtres (vacation, compte, statut en direct, niveau de performance) et tri. Règles pures, sans écran ; |
| `pagePreload.ts` | Prépare la page vers laquelle mène le glissement « Retour » AVANT de la faire apparaître (pas de vide ni de chargement visible). |
| `pageSwipe.ts` | Glissement « Retour » sur téléphone (comme le retour d'iOS) : règles pures, sans écran. Utilisé par App.tsx. |
| `pageZoomLock.ts` | Bloque le zoom de TOUTE la page sur ordinateur (pincement à deux doigts sur le pavé tactile, Ctrl + molette, Ctrl +, Ctrl −, Ctrl 0). |
| `paperSheet.ts` | Feuille papier imprimable et saisie groupée (module 26, M26.9). Règles pures, sans écran, sans serveur. |
| `pasteImages.ts` | Coller une image (capture d'écran, image copiée) avec Ctrl+V / Cmd+V / « Coller » : règles pures, sans écran. |
| `payrollClosed.ts` | Un jour est-il dans une période de paie déjà clôturée (ou payée) ? Règle pure, sans écran ni serveur. |
| `payslip.ts` | Met en page le bulletin de paie imprimable (A4, FR ou EN) et le CSV ; le serveur calcule les montants, ici on les affiche et on les vérifie. |
| `pendingCount.ts` | Compte ce que l'admin doit valider (débuts, fins, avances, inscriptions, mots de passe, accès, profils, stockage des vendeurs) ; lit le store. |
| `performance.ts` | Statistiques de performance par opérateur (missions validées, refusées, taux, délai moyen) avec export Excel et CSV ; lit le store. |
| `performanceExport.ts` | Export des scores et des badges (module 3, M3.8) : tableau Excel/CSV de la page Performance et section du rapport mensuel. |
| `performanceScore.ts` | Performance des salariés (module 3, partie A) : score 0-100, badges à niveaux, tendance, points d'attention, employé du mois. |
| `phoneUtils.ts` | Téléphone : chiffres uniquement, format fixe « 261 34 12 345 67 » |
| `planning.ts` | Planning des équipes (module 15, M15.2). Règles pures : sans écran, sans serveur. Contrôlé par `npm run check:planning`. |
| `pollRules.ts` | Sondage dans les Actualités (BTK, 2026-11-08) : règles PURES (sans écran, sans réseau, sans importation). |
| `pos.ts` | Caisse (point de vente) : règles pures, sans écran, sans réseau et sans serveur. Plan : TODO_CAISSE.md (étape C1). |
| `posBest.ts` | « Plus vendu » de la Caisse (C13, étape P3) : règles pures, sans écran, sans serveur, sans horloge cachée (`today` est donné). |
| `posCalc.ts` | Caisse : calculatrice « en direct » : l'expression tapée (2 + 3 × 4) et le RÉSULTAT affiché tout de suite, sans appuyer sur « = ». Ajoute aussi le texte à garder dans l'historique. |
| `posCalcHistory.ts` | Caisse : historique de la calculatrice, EFFACÉ AUTOMATIQUEMENT après 1 heure (même si le site est fermé : l'heure de chaque calcul est retenue, et le vieux est retiré à l'ouverture, toutes les 30 s et au retour sur l'onglet). |
| `posCalcSession.ts` | Caisse : l'ÉTAT de la calculatrice (nombre en cours, opérateur, expression) vit ICI, hors de la page. Plan : TODO_CAISSE.md (calculatrice, tablette 2 Go). |
| `posCash.ts` | Caisse : paiement en ESPÈCES avec les vraies coupures de l'Ariary (100, 200, 500, 1 000, 2 000, 5 000, 10 000, 20 000 Ar) qui s'ADDITIONNENT : 20 000 + 20 000 = 40 000 reçus. Plan : TODO_CAISSE.md. |
| `posClosing.ts` | Caisse C9 : clôture du jour PAR MOYEN DE PAIEMENT (espèces, mobile money, carte, autre) et espèces attendues dans le tiroir. Règle PURE : lit seulement les lignes d'argent. |
| `posCols.ts` | Nombre de colonnes de la grille de la Caisse (C13, étape P2) : règles pures, sans écran ni réseau. |
| `posCount.ts` | Caisse C11.6 : fond de caisse et espèces comptées, sans écriture serveur ni argent. Règles pures et stockage local protégé. |
| `posCredit.ts` | Caisse C9-crédit : vente à crédit liée à une fiche client, HORS LIGNE. Règle PURE : aucun écran, aucun réseau, aucune horloge, aucune écriture. |
| `posDayChip.ts` | Caisse C11.5 : la petite pastille « Aujourd'hui · 12 ventes · 184 500 Ar » toujours visible sous le titre. Règles pures. Plan : TODO_CAISSE.md (C11.5, décision D4 : total NET des retours). |
| `posDevice.ts` | Réglages de la Caisse gardés SUR L'APPAREIL (tri, colonnes de la grille) : l'unique porte d'accès au stockage local pour la Caisse du vendeur. |
| `posDiscount.ts` | Caisse C9 : remise sur toute la vente (en Ar ou en %), plafond réglable, et arrondi à 50 Ar vers le bas. Règle PURE : aucun écran, aucun réseau, aucune horloge. |
| `posFeedback.ts` | Caisse : petit « événement » qui dit à l'animation (components/pos/PosFlash.tsx) quoi montrer : vente validée ou refusée. Aucun rendu de la page entière. |
| `posFloat.ts` | Caisse : règles pures d'un panneau flottant qu'on DÉPLACE comme on veut (la calculatrice) : garder le panneau visible, coin par défaut, position retenue sur l'appareil, flèches du clavier, glisser. |
| `posFuzzy.ts` | Recherche qui ressemble (C11.4) : règles pures, sans écran ni réseau. « sukre » trouve « Sucre », « lait concantré » trouve « Lait concentré », et « sez » trouve « chaisse » (même prononciation). |
| `posHold.ts` | Caisse C11.3 : règles pures de détection d'un appui long, sans écran ni minuterie. |
| `posPay.ts` | Caisse C9 : moyens de paiement d'une vente (espèces, mobile money, carte, mixte). Règle PURE : aucun écran, aucun réseau, aucune horloge. |
| `posPrint.ts` | Caisse C9 : impression et partage du ticket (navigateur). Aucune donnée n'est envoyée nulle part : le ticket s'imprime dans une page cachée de l'appareil, ou se partage en texte (partage du téléphone, sinon copie). |
| `posReceipt.ts` | Caisse C9 : ticket de vente imprimable (58 mm ou A6) ou à partager en texte. Règle PURE : aucun écran, aucun réseau, aucune horloge, aucune écriture. |
| `posRepeat.ts` | Caisse C11.2 : reconstruit un panier à partir d'une vente passée, sans jamais vendre automatiquement. |
| `posSales.ts` | Caisse C4 : aides pures pour l'onglet « Ventes du jour » (heure d'une vente, jour précédent/suivant, texte de la clôture à copier, choix de retour). |
| `posSeller.ts` | Caisse du vendeur (C8, côté site) : règles pures, sans écran ni réseau. Plan : TODO_CAISSE.md (C8). Contrôlées par : npm run check:pos-seller. |
| `posSellerAdd.ts` | Caisse du vendeur : règles pures de « Nouveau produit » (nom, prix de vente, quantité de départ). Le serveur refait les mêmes vérifications (df-api : pos-product-add). |
| `posSellerDevice.ts` | Caisse du vendeur HORS LIGNE (C14) : garde SUR L'APPAREIL la file des ventes en attente, la dernière liste de produits et l'identité du vendeur. L'unique porte vers le stockage local pour ces données. |
| `posSellerOffline.ts` | Caisse du vendeur HORS LIGNE (C14) : règles pures, sans écran, sans réseau, sans stockage. Plan : TODO_CAISSE.md (C14). Contrôlées par : npm run check:pos-offline. |
| `posSellerReturn.ts` | Caisse du vendeur : retours et échanges. Règles PURES (aucun réseau) : ce que le site calcule pour AFFICHER ; le serveur et la base refont tous les contrôles (SELLER : sa vente, une raison, plafond, durée). |
| `posSettings.ts` | Réglages de la Caisse (C6, TODO_CAISSE.md) : des interrupteurs, TOUS éteints au départ. Éteint = la Caisse reste comme la version 1. |
| `posSort.ts` | Tri de la grille de la Caisse (C13, étape P1) : règles pures, sans écran ni réseau. |
| `posSound.ts` | Sons de la Caisse (fabriqués par le navigateur, Web Audio : aucun fichier). Tout suit le réglage « Son de validation » (éteint au départ) : `setPosSound(true/false)` est appelé par la page Caisse. |
| `posStats.ts` | Caisse C5 : chiffres des graphiques de ventes (ventes par jour, produits les plus vendus, produits qui ne se vendent pas, marge). Règles pures : pas d'écran, pas de serveur, pas d'horloge cachée (`today` et les dates sont donnés). |
| `posTile.ts` | Caisse : pastille d'un produit SANS photo (première lettre + une couleur stable), à la place de l'icône « image barrée » qui ressemblait à une image cassée. |
| `posUndo.ts` | Caisse C11.1 : « Annuler cette vente » EN UN TOUCHER juste après l'encaissement. Règle pure : quand le bouton est proposé. Plan : TODO_CAISSE.md (C11.1). |
| `postBand.ts` | Couleur d'une carte de mission selon le « Reste » (score qu'il reste à faire) |
| `postDecision.ts` | Décision sur une session (M7.1 d) : valider ou refuser. Règles pures, sans écran ni serveur. |
| `postPay.ts` | Paie d'une session validée (module 26, M26.4) : règles pures, sans écran ni serveur. |
| `prefetch.ts` | Précharge les pages en arrière-plan (quand le navigateur est au repos) : l'ouverture devient instantanée |
| `prefsRules.ts` | Réglages synchronisés par compte (BTK, 2026-11-02) : le même compte retrouve les mêmes réglages sur tous ses appareils et navigateurs. |
| `prefsSync.ts` | Réglages synchronisés par compte : branchement navigateur (règles pures dans prefsRules.ts). |
| `presence.ts` | Présence des opérateurs : file d'attente « sans mission », missions libres, durée de connexion du jour ; lit le store. |
| `presenceCount.ts` | « Opérateurs en ligne » de l'accueil : compte seulement les opérateurs ACTIFS (non bloqués) qui ont donné un signe de vie il y a moins de 120 s. |
| `presenceStatus.ts` | Statut EN DIRECT d'un opérateur : En cours / En ligne / En pause / Hors ligne. Règles pures, sans écran, sans réseau ; contrôlé par `npm run check:live-status`. |
| `printFormat.ts` | Règles communes des documents imprimés et téléchargés (PDF et pages imprimables) : A4, Times New Roman, taille normale (12 pt). |
| `productRoutine.ts` | Routine des produits : chaque produit est jugé selon SON PROPRE rythme de vente (un produit vendu tous les 2 ou 4 mois n'est jamais « dormant » à tort). |
| `proofs.ts` | Règle pure (sans écran, sans serveur) : toutes les preuves d'une session, début puis fin, sans doublon. |
| `purchasing.ts` | Fournisseurs, bons de commande, inventaire et budgets (module 4) : règles pures, sans écran ni serveur. |
| `push.ts` | Notifications push côté téléphone/navigateur (M6.4). Aucune dépendance : service worker + API Push du navigateur. |
| `pushAlerts.ts` | Notifications externes (push), partie 2b : les alertes CALCULÉES (stock par stockage, avance en attente, validation en attente, facture en retard), |
| `pushDigest.ts` | Notifications EXTERNES groupées (demande de BTK, 2026-11-01) : quand personne n'a l'appli ouverte, plusieurs notifications ne font PAS plusieurs sons ni plusieurs bandeaux : |
| `pushEvents.ts` | Notifications externes (push), partie 2a : les événements de la cloche, envoyés aussi hors de l'appli. Règles pures, sans réseau. |
| `pushRules.ts` | Notifications push (module 6, M6.4) : règles pures, sans réseau. Contrôlé par `npm run check:push`. |
| `quotes.ts` | Règles des DEVIS (module 2, M2.9). Fonctions pures, sans écran ni serveur. Copiées dans le bloc QUOTES de supabase/functions/df-api/index.ts |
| `receivables.ts` | Créances et relances (module 2, M2.7) : règles pures, sans écran ni serveur. Contrôlé par `npm run check:receivables`. |
| `recognition.ts` | Reconnaissance (module 3, M3.7) : règles pures. Contrôlé par `npm run check:recognition`. |
| `recurring.ts` | Missions récurrentes (module 15, M15.1). Règles pures : sans écran, sans serveur. Contrôlé par `npm run check:recurring`. |
| `refreshSummary.ts` | Résumé après « tirer pour actualiser » : ce qui est arrivé (publications, messages, autres notifications), « À jour », ou « Pas de réseau ». Règles pures, sans écran. |
| `remRegistry.ts` | Pont sans écran ni réseau entre la liste des rappels de la personne (remindersState.ts) et les règles de l'assistant (assistant.ts, testé sans navigateur). |
| `reminderRules.ts` | Rappels et tâches (module 25, BTK 2026-11-05) : règles PURES (sans écran, sans réseau, sans importation). |
| `remindersState.ts` | Rappels et tâches (M25) : copie locale des éléments de la personne, rechargée du serveur, avec abonnement pour les écrans. |
| `report.ts` | Rapport du mois (S4.5) et données d'export Excel / PDF (S4.4). Sans écran, sans serveur : contrôlé par `npm run check:phase4`. |
| `resumeState.ts` | Reprise après rechargement (BTK, 2026-11-12) : quand le téléphone retire le site de la mémoire (changement d'application, 1 à 10 minutes) puis le recharge, |
| `reviews.ts` | Évaluation périodique (module 5, M5.4) : règles pures, sans écran ni serveur. |
| `roles.ts` | Rôles (M7.1) : règles pures, sans écran ni serveur. Le serveur (bloc ROLES de df-api) a la même copie ; `npm run check:roles` compare les deux. |
| `safeImage.ts` | Règles pures de <SafeImage> (src/components/SafeImage.tsx) : petite image sans texte, libellé du cadre de remplacement. Contrôlé par scripts/check-safe-image.ts. |
| `scrollRescue.ts` | Filet de sécurité du défilement (grand écran, tablette). |
| `serverClock.ts` | Horloge du SERVEUR : les signes de vie (dernière activité, arrivée, départ) sont écrits avec l'heure du serveur. Comparés à l'heure de l'appareil, un PC ou un téléphone |
| `sheetAuto.ts` | « Mes tableaux » plus intelligents (module 19, M19.2) : saisie automatique, règles PURES (aucun écran, aucun réseau, aucune date lue sur l'horloge : `today` est donné). |
| `sheetBatch.ts` | Valider toute une feuille d'un coup (M27.5) : regroupe les lignes de la Feuille du jour SAISIES PAR UN CHEF D'ÉQUIPE et encore « en attente », par chef et par jour. Règles pures, sans écran ni serveur. |
| `sheetDay.ts` | Feuille du jour : qui manque, total du jour, avancement du jour (M27.1, M27.2, M27.6, 2026-11-09). Règles pures, sans écran ni serveur. |
| `sheetExport.ts` | « Mes tableaux » : exports Excel (.xlsx), Word (.doc) et PDF (impression). Les formules sont exportées en VALEURS (ce que l'écran montre). |
| `sheetFormula.ts` | « Mes tableaux » (module 12) : lecteur de formules SÛR, type Excel. Aucun `eval`, aucun accès au réseau ni au navigateur : texte → arbre → valeur. |
| `sheetMerge.ts` | Remettre un fichier Excel rempli hors du site dans le tableau d'une mission (module 19, M19.5) : fonction PURE. |
| `sheetOutbox.ts` | Feuille du jour SANS réseau (M27.9) : règles pures de la « boîte d'envoi » des feuilles, sans écran, sans serveur, sans stockage. Contrôlé par `npm run check:sheet-outbox`. |
| `sheetReminder.ts` | Rappel « feuille du jour pas saisie » (M27.4, 2026-11-10). Règle pure : qui est prévenu, de combien de personnes sans ligne. |
| `sheetRetype.ts` | Changer le type d'une colonne SANS casser ce qu'elle contient, et DEVINER le bon type (module 19, suite). |
| `sheetSummary.ts` | Résumé d'une feuille du jour AVANT de l'enregistrer : combien de lignes, de présents, de retards, d'absents, d'heures, de quantité, et le total à payer. Règle pure, sans écran ni serveur. |
| `sheetXlsx.ts` | Un tableau → un fichier Excel « comme Excel » (module 19, M19.5) : de VRAIS types de cellules (dates, heures, nombres avec milliers, codes et téléphones en texte |
| `sheets.ts` | « Mes tableaux » (module 12) : règles pures d'un tableau (colonnes, lignes, corbeille, calcul, contrôle de saisie, tri/filtre, totaux, graphique, modèles, annuler/rétablir). |
| `sheetsStore.ts` | « Mes tableaux » : ancien rangement sur l'appareil (avant le serveur). Sert seulement à REPRENDRE une fois les tableaux déjà saisis, puis la copie est retirée. Jamais d'accès sans try/catch. |
| `shiftMode.ts` | Mode des horaires (Réglages) : « normal » = un seul horaire pour tous, « day » / « night » = une seule vacation, « both » = jour et nuit. |
| `shopBanner.ts` | Quelle photo et quel nom pour le bandeau de la Caisse ? La photo propre à un stockage (fenêtre « Stockages ») passe d'abord ; sinon celle de « Ma boutique » (Réglages) ; sinon aucun bandeau. |
| `shopPhoto.ts` | Photo de la boutique (un stockage) : facultative, une par stockage, réglée par le responsable dans la fenêtre « Stockages ». Le vendeur la voit en bandeau en haut de sa Caisse. |
| `shopPhotoFile.ts` | Choisir une photo de boutique : on la réduit (bandeau large) jusqu'à ce qu'elle tienne dans SHOP_PHOTO_MAX. Utilisé par : views/admin/StockSpacesDialog.tsx. |
| `shortcutEvents.ts` | Message interne « va dans la recherche » (raccourci / ou Ctrl+K) : envoyé par App.tsx, reçu par TopBar.tsx. |
| `shortcuts.ts` | Raccourcis clavier de l'ordinateur (BTK, 2026-11-08) : logique pure, sans écran. Utilisé par App.tsx (écoute), ShortcutsHelp.tsx (liste affichée) et check:shortcuts. |
| `siteConfig.ts` | Réglages des comptes du site (Supabase, Cloudinary, GitHub) : règles pures, sans écran, sans réseau (2026-11-19). |
| `siteKnowledge.ts` | Carte du site (module 11, M11.8) : pour CHAQUE page du menu, à quoi elle sert, comment l'utiliser, ses règles et ses chiffres avec leur formule. FR et EN. |
| `siteSnapshot.ts` | Instantané du site et « Pourquoi ce chiffre ? » (module 11, M11.9). Pur : pas d'écran, pas de serveur. ADMIN SEULEMENT (chiffres d'argent). |
| `snapshotDb.ts` | Relie l'instantané et « Pourquoi ce chiffre ? » aux données du site. ADMIN SEULEMENT : sans admin, aucune donnée n'est lue. |
| `softImage.ts` | Chargement doux des images : pendant le téléchargement, un fond qui « respire » (même taille que l'image, donc pas de saut de mise en page) ; |
| `softReload.ts` | Rechargement doux : jamais d'écran noir. On montre tout de suite une animation de chargement, puis on recharge. |
| `splash.ts` | Écran de démarrage « BTK » (défini dans index.html) : retrait en fondu quand le site est prêt. |
| `startAssistant.ts` | Assistant de départ (E6, TODO_SUIVI_PAIE.md) : au premier contact, l'admin répond à quelques questions et le site se règle (métier, paie par défaut, |
| `stats.ts` | Règles pures (sans écran, sans serveur) des périodes jour, semaine, mois, année et des chiffres de la page Statistiques. |
| `statsNav.ts` | Onglet de la page Statistiques gardé d'une visite à l'autre (et réglable depuis l'accueil : un clic sur une alerte ouvre le bon onglet). |
| `stock.ts` | Stock : règles pures (sans écran, sans serveur). Utilisées par l'onglet « Stock » et par le contrôle `npm run check:stock`. |
| `stockLink.ts` | Stockages RELIÉS pour les Graphiques : on coche un ou plusieurs stockages et on obtient UN seul résultat, sans doublons. |
| `stockTransfer.ts` | Transfert d'un produit d'un stockage à un autre (dépôt → stockage qui vend). RÈGLE PURE : aucun réseau, aucune donnée. |
| `storageNav.ts` | « Va exactement au bon endroit du Stockage » : une alerte ou une notification dit QUEL stockage, QUEL filtre et QUEL produit. |
| `stories.ts` | Stories (24 h) des Actualités : type, couleurs de fond, durée d'une story et regroupement par auteur. |
| `swRules.ts` | Règles du service worker « l'appli s'ouvre sans réseau » (module 13, M13.4). Pures, sans navigateur. |
| `switchAccount.ts` | Changer de compte (admin) : règles pures, sans écran ni réseau. Un admin passe d'un clic sur le compte d'un vendeur, opérateur, chef d'équipe ou comptable, sans se déconnecter ni taper de mot de passe, puis revient à son compte. |
| `switchDevice.ts` | Changer de compte (admin) : garde SUR L'APPAREIL la connexion de l'admin pendant qu'il est sur un autre compte, pour y revenir d'un clic. L'unique porte vers ce stockage (comme utils/posSellerDevice.ts). |
| `taskGuides.ts` | Guides par tâche (guide G3, 2026-11-08) : « Que veux-tu faire ? ». 2 à 3 étapes par tâche, une phrase par étape, mêmes bulles et même doigt que la visite guidée. |
| `taskList.ts` | Liste de tâches dans une mission (module 6, M6.3). Règles pures : sans écran, sans serveur. Contrôlé par `npm run check:tasks`. |
| `teamGoals.ts` | Objectifs par salarié et par équipe (module 15, M15.3). Règles pures : sans écran, sans serveur. Contrôlé par `npm run check:team-goals`. |
| `teamLead.ts` | Règle pure (sans écran, sans serveur) : sessions en attente des opérateurs de l'équipe d'un Chef d'équipe, les plus anciennes d'abord. |
| `totp.ts` | Sécurité en deux étapes (module 16, M16.4) : règles pures, sans écran, sans serveur. |
| `tour.ts` | Visite guidée (module 16, M16.2) : règles pures, sans écran, sans serveur. Les textes viennent de la carte du site (siteKnowledge.ts) : |
| `tourContent.ts` | Contenu de la visite guidée, écrit SÉPARÉMENT pour chaque rôle (M-guide) : l'opérateur apprend à FAIRE son travail, le responsable apprend à DÉCIDER et à CONTRÔLER. |
| `treasuryCharts.ts` | Règles pures (sans écran, sans serveur) des graphiques de Trésorerie : reçu, dépenses et solde cumulé par jour, jamais de salaires. |
| `unsentCopy.ts` | Filet de sécurité des textes envoyés SANS réseau et SANS copie protégée (BTK, 2026-11-12) : un responsable qui n'a pas créé son code de coffre n'a rien de gardé sur l'appareil ; |
| `updateBusy.ts` | La personne est-elle occupée ? (règle pure, sans réseau) : à l'ouverture du site, la mise à jour automatique n'a lieu que si c'est faux. En cours d'utilisation, rien n'est rechargé : c'est le bouton « Mettre à jour » de l'en-tête. |
| `updateWatcher.ts` | Mise à jour du site : le site lit /version.json (toutes les 2 minutes, au retour sur la page, au retour du réseau). |
| `useBackClose.ts` | Bouton « Retour » du téléphone (et du navigateur) : il FERME la fenêtre / le menu / la page ouverts au lieu de quitter le site ou l'application. |
| `useChatUnread.ts` | Hook React qui donne le nombre de messages non lus (pastille rouge de la messagerie) ; lit le store et les notifications. |
| `useDraft.ts` | Branche un champ de texte sur les brouillons (utils/drafts.ts) : remet le texte gardé à l'ouverture (ou au changement de champ), le garde 1 s après la dernière frappe et en quittant l'application. |
| `useKeepBottom.ts` | Garde le dernier message visible quand le clavier s'ouvre (BTK 2026-11-05 : « quand je tape, le clavier s'ouvre et le message remonte, il est coupé »). |
| `useLockBodyScroll.ts` | Bloque le défilement de la page derrière une fenêtre ouverte ; agit sur le style de la page dans le navigateur, aucun serveur. |
| `useNow.ts` | Horloge (à l'heure du SERVEUR, voir serverClock.ts) : fait redessiner l'écran toutes les `ms` pour que les statuts « en direct » changent d'eux-mêmes (En ligne → En pause → Hors ligne) |
| `useOfflineStatus.ts` | Petits « crochets » React pour le mode hors ligne (module 13, M13.6) : savoir si on est hors ligne, et suivre ce qui n'est pas encore envoyé |
| `usePasteImages.ts` | Écoute le collage d'images sur toute la page tant que `enabled` est vrai (écrans sans champ de texte, comme la fenêtre des photos de début de mission). |
| `usePerformance.ts` | Performance des salariés (module 3, M3.3) : branche les règles pures (performanceScore.ts) sur les données du site. |
| `usePinchPlan.ts` | Pincer à deux doigts (ou pincement du pavé tactile = molette + Ctrl) sur la page de vente : ouvre le PLAN des zones (Réglages → Zones, ou le plan de la Caisse du responsable), où un toucher sur une zone l'ouvre. |
| `useSellerOffline.ts` | Caisse du vendeur HORS LIGNE (C14) : branche la file des ventes (règles : utils/posSellerOffline.ts) sur la page. Garde la file sur l'appareil par utils/posSellerDevice.ts (la page ne touche JAMAIS le stockage local). |
| `useSwipe.ts` | Glissement horizontal d'un doigt (ou d'une souris) sur un élément : gauche ou droite. Le défilement vertical reste celui du navigateur (mettre `touch-pan-y` sur l'élément). |
| `useVisualViewport.ts` | Zone VISIBLE de l'écran (au-dessus du clavier sur téléphone) : sa hauteur et son décalage du haut. Sert aux fenêtres de saisie (ex. « Nouveau produit » de la Caisse) pour s'afficher en haut, |
| `useZoneGrid.ts` | Lit la grille de zones d'un stockage (route pos-plan). Une copie est gardée sur l'appareil : sans réseau, la dernière grille connue sert encore (les produits restent dans leurs zones). Jamais de copie = la grille de départ (« Accueil » seule), donc rien ne change à l'écran. |
| `viewportWidth.ts` | Largeur de l'écran en pixels du site, fiable APRÈS une rotation (téléphone ou tablette). |
| `workChecks.ts` | Contrôles du travail saisi (module 26, M26.8) : boîtes déclarées contre entrées en Stock, boîtes par heure, régularité. Règles pures, sans écran, sans serveur. |
| `workDays.ts` | Jours de travail réglables (Réglages) : 0 = dimanche … 6 = samedi. Par défaut lundi à samedi (le dimanche est un jour de repos). Pur : sans écran ni serveur. |
| `workEntry.ts` | Feuille du jour (module 26, M26.5a) : règles pures pour saisir présence, heures, quantité et refus d'employés qui n'ont pas de réseau. Pas d'écran ici. |
| `workLineText.ts` | Texte d'une ligne de travail (feuille du jour, M26.5) pour les listes de validation et l'historique : présence, heures, quantité et refusées, sans score ni preuve. |
| `workMode.ts` | « Ma façon de travailler » (module 19, M19.5) : sur le SITE (le tableau de la mission est préparé tout seul) ou sur un EXCEL EXTERNE |
| `workRulesText.ts` | Règles écrites d'un type de travail (Réglages > Types de travail et paie) : ce que le site DEMANDE, COMPTE et PAIE pour ce type. |
| `workStock.ts` | Lien facultatif entre le travail validé et le stock (E8, TODO_SUIVI_PAIE.md). Règles PURES : aucun réseau, aucune donnée, aucune horloge. |
| `workTypeStockEdit.ts` | Modifier le lien avec le stock d'un type de travail déjà créé (E8, TODO_SUIVI_PAIE.md). Règle PURE : aucun réseau, aucune donnée, aucune horloge. |
| `workTypes.ts` | Types de travail, modes de paie et modèles d'entreprise (module 26, M26.2) : règles pures, SANS écran, SANS serveur, SANS réseau, SANS horloge. |
| `xlsxA4.ts` | Excel au format A4 (règle de BTK) : Times New Roman 12, page A4 prête à imprimer, texte jamais rétréci. |
| `zonePlan.ts` | Plan de zones du vendeur : règles pures (grille, zones, lignes, colonnes, bloquer, supprimer), sans écran, sans réseau, sans stockage. |
| `zoneView.ts` | Caisse du vendeur : quelle zone est affichée, quels produits elle montre, et comment on passe d'une zone à l'autre. Règles pures, sans écran ni réseau. |

**Santé du site : moteur (`src/utils/health/`)**

| Fichier | Rôle |
|---|---|
| `acks.ts` | « Ignorer » / « Vérifié » : marques posées par l'admin sur une alerte. Pour l'instant gardées DANS CE NAVIGATEUR (une clé par admin) : |
| `all.ts` | Toutes les règles de surveillance (module 11) rassemblées : c'est la seule liste que l'écran utilise. |
| `menu.ts` | Où va chaque page surveillée dans le menu (pastilles) et comment ouvrir la destination d'une alerte. Pur. |
| `registry.ts` | Registre et moteur d'alertes (module 11) : exécute les règles de chaque page, ne garde que des alertes valides, |
| `stats.ts` | Détection statistique SIMPLE (module 11, M11.6) : on compare à la médiane des périodes d'avant. Jamais de boîte noire : |
| `types.ts` | Moteur d'alertes « Admin IA Pro » (module 11) : format commun de toutes les alertes. Règles pures, sans écran, sans serveur. |
| `watchPrefs.ts` | Réglages « Surveillance » (M11.14) : seuils de la Santé du site, réglés SUR CET APPAREIL (aucun serveur). Pur, sauf lecture/écriture du stockage local, protégée. |

**Santé du site : contrôles par page (`src/utils/health/rules/`)**

| Fichier | Rôle |
|---|---|
| `accounting.ts` | Contrôles de la page Comptabilité (module 14, M14.9). Règles pures : elles lisent, ne changent rien. |
| `clients.ts` | Contrôles de la page Clients (module 11, lot 2). Règles pures. |
| `common.ts` | Petits outils communs aux règles d'alertes (dates de Madagascar, noms, pluriels, durées). Purs. |
| `conditions.ts` | Contrôles de la page Conditions et des Réglages (module 11, lot 3) : réglage manquant ou qui se contredit. Règles pures. |
| `data.ts` | Contrôles « Qualité des données » (module 11, lot 3) : des chiffres ou des liens qui ne peuvent pas être justes. Règles pures. |
| `finance.ts` | Contrôles de la page Finances (module 11, lot 2). Règles pures : elles ne changent aucune donnée. |
| `hr.ts` | Contrôles de la page Ressources humaines (module 5 + module 11) : demandes de congé en attente, fin d'essai ou de contrat proche. Règles pures. |
| `invoices.ts` | Contrôles de la page Factures (module 11, M11.12). Règles pures : elles lisent, ne changent rien. |
| `lot1.ts` | Lot 1 du module 11 : Missions, Équipe, Paie (contient les briques de l'ancien M9.1). Voir TODO_MODULES.md. |
| `lot2.ts` | Lot 2 du module 11 : Finances, Clients, Stock. Voir TODO_MODULES.md. |
| `lot3.ts` | Lot 3 du module 11 : qualité des données et Conditions (ce qui se calcule dans le navigateur). |
| `management.ts` | Contrôles du module 15 (management), M15.8. Règles pures : elles lisent, ne changent rien. |
| `missions.ts` | Contrôles de la page Missions (module 11, lot 1). Règles pures : elles ne changent aucune donnée. |
| `payroll.ts` | Contrôles de la page Paie et avances (module 11, lot 1). Règles pures. |
| `performance.ts` | Contrôles de la page Performance (module 11, M11.12). Règle pure : elle réutilise le calcul de performance (module 3), ne change rien. |
| `stats.ts` | Contrôles statistiques (module 11, M11.6) : un chiffre s'écarte nettement de la médiane des périodes d'avant. Règles pures. |
| `stock.ts` | Contrôles de la page Stock (module 11, lot 2). Règles pures. |
| `suppliers.ts` | Contrôles de la page Achats / Fournisseurs (module 11, M11.12). Règles pures : elles lisent, ne changent rien. |
| `system.ts` | Contrôles « Système » (module 11, M9.2 partie A) : sauvegarde de nuit et erreurs du site. Règles pures. |
| `team.ts` | Contrôles de la page Équipe (module 11, lot 1) : absences, retards, refus, inactivité. Règles pures. |

**Pages du responsable (`src/views/admin/`)**

| Fichier | Rôle |
|---|---|
| `AccountingPage.tsx` | Page Comptabilité : journal, grand livre, balance, résultat, bilan, TVA, rapprochement bancaire, clôture et saisie d'une écriture. |
| `AdminDashboard.tsx` | Écran principal du responsable : tableau de bord, validations de missions, alertes de sécurité et liste des sessions, selon l'onglet demandé. |
| `AutoReportCard.tsx` | Carte du rapport automatique : réglage de la fréquence (semaine ou mois) et liste des rapports prêts à ouvrir, imprimer ou télécharger en PDF. |
| `BudgetsCard.tsx` | Carte Budgets du mois : un plafond mensuel par catégorie de dépense, avec barre d'avancement (attention dès 80 %, dépassé au-delà de 100 %). |
| `ClientsPage.tsx` | Page Clients : liste, fiche, création, modification, archivage et import des clients, avec statut et chiffres calculés. |
| `DirectionPage.tsx` | Page Direction : synthèse du mois en cours (argent, retards de paiement, comptabilité, prévu contre réel, meilleurs clients, stock, alertes). |
| `EmployeesManagement.tsx` | Page Opérateurs et avances : liste des opérateurs avec statut en direct, ajout, modification, blocage, suppression, et validation des avances sur salaire. |
| `ErrorsLog.tsx` | Journal des erreurs : plantages, erreurs serveur et signalements des opérateurs, regroupés, à marquer résolus ou à copier pour Claude. |
| `FinanceInsights.tsx` | Chiffres financiers de la période : bénéfice, marge, à encaisser, trésorerie, coût et gain par mission, factures. Les GRAPHIQUES sont dans la page Graphiques (bouton en bas). |
| `FinanceTab.tsx` | Onglet Finances : paiements reçus des clients et dépenses de la période, avec ajout, modification et suppression, et les cartes finance en dessous. |
| `GraphsPage.tsx` | Page « Graphiques » du responsable : tous les graphiques du site sur une seule page (20 cartes), avec un filtre Tout / Missions / Argent / Stock et UNE période pour toutes les cartes. |
| `HealthPage.tsx` | Page Santé du site : liste des alertes que le site calcule tout seul, par page, à ouvrir, marquer vérifiées ou ignorer. |
| `HistoryPage.tsx` | Page Historique : liste filtrable des demandes d'avance, sessions, profils, inscriptions et mots de passe oubliés, avec leur statut. |
| `InventorySection.tsx` | Section Inventaire de la page Achats : on saisit les quantités comptées, l'écart s'affiche et un clic crée les ajustements de stock. |
| `InvoicesView.tsx` | Page Facturation : liste des factures, brouillon, émission, paiement, avoir, créances à relancer, et onglet Devis si les devis sont activés. |
| `LevelsHistory.tsx` | Tableau de l'historique mensuel des niveaux : pour chaque opérateur et chacun des 6 derniers mois, missions validées et niveau. |
| `MissionsToLink.tsx` | Outil « Rattacher les anciennes missions » de la page Clients : propose le client de même nom et rattache une ligne à la fois. |
| `OperatorPage.tsx` | Page d'un opérateur : profil, état en direct, niveau, mission en cours, dernières sessions et liens vers son calendrier, ses messages et son historique. |
| `PerformancePage.tsx` | Page Performance : tableau par opérateur (terminées, refusées, taux, délai) avec export Excel et CSV, et onglets Niveaux, Scores et Objectifs. |
| `PerformanceScores.tsx` | Onglet Scores et badges : employé du mois, classement des derniers jours et fiche détaillée de chaque salarié. |
| `PlanVsActualCard.tsx` | Carte Prévu contre réel de l'onglet Finances : compare revenus, dépenses, paie et bénéfice prévus aux chiffres réels des 6 derniers mois. |
| `PosPage.tsx` | Page Caisse (point de vente) : le responsable cherche un produit, le touche, encaisse en espèces ; le stock et l'argent suivent tout seuls. |
| `PurchaseOrdersSection.tsx` | Section Bons de commande de la page Achats : brouillon, commandé, reçu (total ou partiel), avec entrées de stock à la réception. |
| `PurchasingPage.tsx` | Page Achats : trois onglets, bons de commande, fournisseurs et inventaire du stock. |
| `QuotesSection.tsx` | Onglet Devis de la page Facturation : brouillon, envoyé, accepté ou refusé, et transformation d'un devis accepté en facture brouillon. |
| `ReportTab.tsx` | Onglet Rapport du mois dans Statistiques : aperçu du rapport du mois choisi, avec impression, PDF et Excel. |
| `SettingsView.tsx` | Page Réglages : onglets Général, Équipe, Missions, Conditions, Performance et Données ; avec personalOnly, seulement les réglages de l'appareil. |
| `StatsPage.tsx` | Page Statistiques du responsable : choix de la période, chiffres d'activité, graphiques, et onglets Finances et Rapport. |
| `StockAnalytics.tsx` | Onglet Analyses du Stockage : ses graphiques (valeur du stock, produits les plus sortis, fournisseurs, achats les plus chers) sont maintenant dans la page Graphiques. |
| `StockCategoriesDialog.tsx` | Fenêtre Catégories du Stockage : ajouter, renommer, supprimer ou remettre la liste par défaut des catégories de produits. |
| `StockDashboard.tsx` | Tableau de bord du Stockage : valeur du stock, produits épuisés ou bas, ruptures proches, derniers mouvements. Les graphiques sont dans la page Graphiques (bouton en bas). |
| `StockMovements.tsx` | Onglet Mouvements du Stockage : historique des entrées, sorties et ajustements, filtrable par période, type et produit. |
| `StockSpaceDangerDelete.tsx` | Supprimer un stockage QUI CONTIENT DES PRODUITS : fenêtre rouge à DEUX validations (le nom du stockage, puis le mot de passe de l'admin). Le serveur vérifie les deux, fait une sauvegarde avant, supprime les produits |
| `StockSpacesDialog.tsx` | Fenêtre Stockages : créer, renommer ou supprimer un stockage ; chaque stockage a ses propres produits et ne se mélange jamais aux autres. |
| `StockTab.tsx` | Onglet Produits du Stockage : produits, quantités calculées, entrées, sorties, ajustements, photos, import et voyant sous le seuil. |
| `StoragePage.tsx` | Page Stockage : un stockage à la fois (ou « Tous les stockages » ensemble pour suivre valeur, bénéfice et pertes), avec onglets Tableau de bord, Produits, Mouvements et Analyses, et gestion des stockages. |
| `SuppliersSection.tsx` | Section Fournisseurs de la page Achats : fiches (nom, contact, délai habituel, note) avec archivage et chiffres par fournisseur. |
| `TeamGoalsSection.tsx` | Onglet Objectifs de la page Performance : objectifs d'équipe ou de salarié par mois, avec barre d'avancement et statut. |
| `TreasuryCharts.tsx` | Graphiques de la Trésorerie : argent reçu et dépenses jour par jour, solde du mois et répartition par catégorie, sans aucun salaire. |
| `TreasuryPage.tsx` | Page Trésorerie du Comptable : paiements reçus et dépenses du mois, avec graphiques, sans salaires ni paie. |

**Pages des ressources humaines (`src/views/hr/`)**

| Fichier | Rôle |
|---|---|
| `DossiersSection.tsx` | Dossier RH du salarié : poste, contrat, contact d'urgence, documents et historique de taux ; le responsable modifie, le salarié lit le sien. |
| `HrPage.tsx` | Page Ressources humaines : onglets Congés, Dossiers, Planning et Évaluations, avec une vue réduite pour le salarié. |
| `LeavesSection.tsx` | Onglet Congés des RH : solde, demande et annulation pour le salarié ; décision, saisie directe et suppression pour le responsable. |
| `PlanningSection.tsx` | Onglet Planning des RH : grille de la semaine par employé (Jour, Nuit, Repos), conflits signalés et copie de la semaine précédente. |
| `ReviewsSection.tsx` | Onglet Évaluations des RH : fiche d'évaluation périodique avec photo des scores, objectifs, remarques, partage et accusé de lecture du salarié. |

**Autres pages (`src/views/`)**

| Fichier | Rôle |
|---|---|
| `CalendarView.tsx` | Page Calendrier : le responsable voit tous les employés (mois, résumé, détail d'un jour) ; un employé voit son propre calendrier. |
| `FeedView.tsx` | Page Actualités : fil de publications avec images, fichiers, réactions, commentaires, épinglage, partage et validation des publications. |
| `GestionAnalyse.tsx` | Page « Analyse » de l'application plein écran du gestionnaire : la routine de chaque produit (à racheter, stars, en retard, vend rarement), avec son PROPRE rythme de vente. |
| `GestionApp.tsx` | Application PLEIN ÉCRAN du gestionnaire : Caisse, Ventes, Produits et stock, Graphiques, Réglages (avec sous-menus). Séparée du site : pas de menu du site, pas de messagerie, pas de visite guidée. |
| `GestionExpenses.tsx` | Page « Dépenses » de l'application plein écran du gestionnaire : la liste DÉTAILLÉE de l'argent qui sort (et de celui qui rentre), avec l'heure, la catégorie, la note et le montant, jour par jour. |
| `GestionGraphs.tsx` | Graphiques de l'application plein écran du gestionnaire : seulement ce qui touche la Caisse et le stock (Argent : ventes, bénéfice, pertes ; Stock : valeur, produits qui sortent). Pas de graphiques des missions. |
| `GestionSettings.tsx` | Réglages de l'application plein écran du gestionnaire : un sous-menu (Affichage, Conditions, Compte, Aide), chaque sous-menu sur SA page. Séparé des Réglages du site. |
| `LoginView.tsx` | Écran de connexion : identifiant et mot de passe, code de sécurité en double étape, demande de compte et mot de passe oublié. |
| `NotificationsPage.tsx` | Centre de notifications : liste filtrable (non lues, archivées), recherche, « tout marquer comme lu » et ouverture de l'écran concerné. |
| `PosSellerPage.tsx` | Caisse du VENDEUR (C8, côté site) : un opérateur ou chef d'équipe que le responsable a autorisé (« Peut vendre ») cherche un produit, le touche, encaisse en espèces. |
| `SellerApp.tsx` | Écran COMPLET du rôle Vendeur (C10) : la Caisse du vendeur, rien d'autre. Pas d'en-tête, pas de menu latéral, pas de barre du bas, pas de notifications, pas de messagerie, pas de visite guidée. PLEINE LARGEUR : aucune largeur maximale, la page remplit tout l'écran (tablette en paysage comprise). |
| `TeamValidations.tsx` | Page du chef d'équipe : valider ou refuser le début et la fin de session des opérateurs de son équipe, sans aucun montant affiché. |
| `WorksheetView.tsx` | Feuille du jour (module 26, M26.5b) : le responsable ou le Chef d'équipe saisit présence, heures, quantité et refus des opérateurs sans réseau. |

**Écran de l'opérateur (`src/views/employee/`)**

| Fichier | Rôle |
|---|---|
| `EmployeeDashboard.tsx` | Écran principal de l'employé : grille des missions, mission en cours (début, preuves, fin), avances sur salaire et messages. |

**Morceaux d'écran (`src/components/`)**

| Fichier | Rôle |
|---|---|
| `AccessBanner.tsx` | Bandeau fixe en haut qui compte à rebours avant la déconnexion : rouge si le responsable l'ordonne, orange dans les 15 dernières minutes d'accès. |
| `AccessRequestsCard.tsx` | Carte du responsable : demandes de connexion hors horaires à autoriser ou refuser, et autorisations en cours dont on peut changer l'heure de fin. |
| `ActingBar.tsx` | Changer de compte (admin) : rappel « Vous êtes sur le compte de X » et bouton « Revenir à mon compte admin ». Deux formes : `ActingBar` (dans la page, pour l'écran plein du Vendeur qui n'a ni en-tête ni menu) |
| `AdvPayTabs.tsx` | Petit sélecteur à deux onglets, « Avances » et « Paie », pour filtrer la page Avances sans ouvrir une autre page. |
| `AdvanceHistory.tsx` | Historique des demandes d'avance de salaire avec recherche, filtres (statut, mois, opérateur, montant), totaux par statut et liste des demandes. |
| `AiSettingsSection.tsx` | Section des Réglages pour activer ou non l'IA externe de l'assistant (Gemini), avec l'avertissement de confidentialité et le nombre de questions restantes. |
| `AssistantChat.tsx` | Assistant « Admin IA Pro » (niveau A) DANS la messagerie : conversation épinglée, ADMIN SEULEMENT. |
| `AudiencePicker.tsx` | Choix « Visible par » d'une publication ou d'une story : Tous (par défaut), des rôles entiers, et/ou des personnes choisies une à une (BTK 2026-11-09). Le responsable et l'auteur voient toujours le contenu. |
| `AuditSection.tsx` | Journal d'audit des Réglages : qui a fait quoi et quand, avec filtres par action, texte et dates, regroupé par jour. |
| `Avatar.tsx` | Photo de profil ronde, ou les initiales du nom sur fond bleu quand il n'y a pas de photo. |
| `BackupsSection.tsx` | Section des Réglages pour les sauvegardes : liste des sauvegardes de nuit, sauvegarde immédiate, export, import d'un fichier et restauration protégée par code. |
| `BadgeCongrats.tsx` | Composant invisible qui affiche un petit message « Bravo ! » quand l'opérateur gagne un nouveau badge de performance. |
| `BottomNav.tsx` | Barre de navigation du bas, sur téléphone seulement : Accueil, Tableau de bord, Messages, Calendrier et le menu (3 barres). |
| `CVViewerModal.tsx` | Fenêtre « Profil » d'une personne : photo, nom, horaires, téléphone, statut, badges, changement de mot de passe et demande de modification du profil. |
| `ChatAbout.tsx` | Fiche « À propos » de la messagerie : qui est la personne ou le groupe, ses informations et les actions possibles (écrire, épingler, cacher, voir le profil). |
| `ChatDialogs.tsx` | Fenêtres de la messagerie : créer une discussion ou un groupe (NewChatModal) et gérer un groupe, membres, administrateurs et photo (GroupInfoModal). |
| `ChatEphemeral.tsx` | « Messages éphémères » (M28.4) : durée de disparition d'une discussion. Le serveur applique les droits et calcule l'heure de disparition de chaque message. |
| `ChatForward.tsx` | Transférer un message : choisir la conversation de destination (le message y est envoyé, avec « Transféré de … »). |
| `ChatMarksList.tsx` | Fenêtre « Importants et épinglés » du chat : deux onglets (Importants, Épinglés), « Cette discussion » ou « Toutes », toucher un message y mène directement. Règles : utils/chatMarksList.ts. |
| `ChatPoll.tsx` | Sondage dans une discussion ou un groupe (messagerie S1, 2026-11-09) : carte SANS bulle autour, avec contour et ombre (BTK 2026-11-09), de taille fixe : elle ne bouge pas quand on vote. + fenêtre de création. |
| `ChatSearch.tsx` | Recherche de messages dans la conversation ouverte : par texte, par jour (date cliquable dans le fil ou sélecteur de date). Règle : utils/chatSearch.ts. |
| `ChatView.tsx` | Messagerie complète : liste des discussions (général, privées, groupes), conversation, pièces jointes, réponses, épinglage, archivage et assistant. |
| `ChatVisibleTo.tsx` | « Visible seulement par… » (M28.3) : choix des personnes qui verront le prochain message. Le serveur cache ensuite le message à tous les autres (règles : utils/chatShared.ts). |
| `ClientBadges.tsx` | Pastilles de badges des clients (bon payeur, payeur lent, à surveiller, gros volume) et fiche de relation avec le score et le détail du paiement. |
| `ClientPicker.tsx` | Champ de choix du client d'une mission : liste des clients actifs, recherche si plus de 8 clients, et création rapide d'un nouveau client. |
| `CompanyConditions.tsx` | Page des Conditions de l'entreprise : identité, taxes, facturation, paie, congés, missions, pages du menu à cacher, règlement et seuils de surveillance. |
| `ComposerExtras.tsx` | Bouton « + » du formulaire des Actualités (BTK 2026-11-09) : Photo / fichier, Sondage, Choix de date, « J'ai lu ». |
| `ConfirmModal.tsx` | Fenêtre de confirmation (Annuler / Confirmer, en rouge si danger), avec le hook useConfirm et la fonction globale askConfirm. |
| `ConnectionBanner.tsx` | État de la connexion : pastille du header (hors ligne, envoi, à revoir, copie verrouillée, tout est envoyé) et relance automatique des envois. |
| `CustomWorkTypes.tsx` | « Créer mon type de travail » (module 26, M26.6b) : dans Réglages > Conditions > Types de travail et paie. Enregistre tout de suite (pas besoin du bouton Enregistrer des Conditions). |
| `DayDetailsModal.tsx` | Fenêtre du détail d'une journée du calendrier : missions du jour, points gagnés, présence, preuves et contrats à échéance. |
| `DeadlineFields.tsx` | Champs « date limite, heure, priorité » d'une mission (DeadlineFields) et pastilles d'échéance et de priorité sur une carte (DeadlineBadges). |
| `DiagPanel.tsx` | Panneau de diagnostic du défilement de la page, affiché seulement quand l'adresse contient ?diag=1. |
| `EmpTrackingSheet.tsx` | Fiche de suivi par employé (E9) : présences, retards, absences, heures ou quantités, validations en attente. |
| `ErrorBoundary.tsx` | Écran de secours quand une page plante : numéro d'incident, boutons Réessayer, vider le cache, copier le rapport et se déconnecter. |
| `FileViewerModal.tsx` | Visionneuse plein écran de fiches (PDF, texte) avec Retour, Télécharger, Ouvrir à part et Supprimer. |
| `FilterBar.tsx` | Barre de filtres commune (M22.7) : une rangée de boutons, même style et même place sur toutes les pages, un chiffre sur chacun ; à 0 le filtre reste visible mais grisé. |
| `FontSizePicker.tsx` | Choix de la taille du texte de l'application, en quatre boutons. |
| `GoalsPanel.tsx` | Cartes du responsable : objectifs du mois en jauges (GoalsBars), prévision de fin de mois (ForecastCard) et liste des alertes (AlertsList). |
| `HeaderPath.tsx` | Chemin cliquable à gauche de l'en-tête (grand écran seulement, BTK 2026-11-29) : icône menu + « Gestion Pro › Entrée › Onglet ». |
| `HealthSummary.tsx` | Résumé de la Santé du site, posé en haut du Tableau de bord (le détail reste dans l'onglet « Santé du site » du même groupe). |
| `ImportDialog.tsx` | Fenêtre d'import Excel ou CSV : choix du fichier, aperçu ligne par ligne, puis validation pour clients, produits, salariés ou tableau. |
| `LightboxModal.tsx` | Visionneuse plein écran d'images (preuves) avec zoom, déplacement, précédent / suivant, téléchargement et suppression. |
| `LinkedText.tsx` | Texte de message où les liens vers une page de ce site deviennent un bouton au nom clair (« Voir la publication ») au lieu de l'adresse longue. |
| `LiveStatus.tsx` | Pastille ronde de statut en direct posée sur une photo (LiveDot) et ligne de statut avec texte (LiveLine). |
| `LoadingBar.tsx` | Fine barre verte sous l'en-tête, visible tant qu'une action est en cours d'envoi au serveur. |
| `LogoutTransition.tsx` | Écran sombre de transition « déconnexion en cours » avec animation, affiché pendant la déconnexion. |
| `MenuPagesCard.tsx` | Réglages > Général > « Pages du menu » (ADMIN) : choisir les pages affichées, simplement. |
| `MenuTabs.tsx` | Rangée d'onglets du menu simplifié (M22.6) : en haut de chaque entrée qui a plusieurs pages. Toujours au même endroit ; sur téléphone elle défile de côté. |
| `MessageToItem.tsx` | Messagerie S3 (2026-11-09) : transformer un message en rappel, tâche ou événement (menu du message). Créé pour soi seul (shared=false), comme l'assistant. |
| `MessageTools.tsx` | Messagerie S4 (2026-11-09) : « Programmer un message » et « Modèles » (fenêtres du menu « + » du chat). Règles : utils/chatTemplates.ts. Utilisé par : ChatView.tsx. |
| `MissionGuide.tsx` | Guide d'une mission en quatre étapes avec le justificatif attendu : contenu (MissionGuideContent), bouton d'aide (MissionGuideButton) et liste de contrôle du responsable (AdminChecklist). |
| `MissionTemplatesSection.tsx` | Section des Réglages pour gérer les modèles de mission : créer, modifier et supprimer, avec le type et le justificatif demandé. |
| `MoneyInput.tsx` | Champ pour un montant (prix, coût, somme…) : « 12500 » s'écrit « 12 500 » pendant la frappe, le clavier reste numérique, le curseur ne saute pas. |
| `MyDayCard.tsx` | « Envoyer ma journée » (E5b, TODO_SUIVI_PAIE.md) : l'employé envoie lui-même sa ligne (présence, heures, quantité ou montant vendu) ; elle attend la validation |
| `MyPayroll.tsx` | Page de l'opérateur pour sa paie : période en cours, fiches de paie détaillées, impression, PDF et Excel, plus le plafond d'avance (useAdvanceRoom, AdvanceRoomInfo). |
| `MyPerformance.tsx` | Page « Ma performance » de l'opérateur : son score et ses badges avec le pourquoi, jamais ceux des autres. |
| `MySheets.tsx` | Page « Mes tableaux » : saisie de tableaux type Excel (formules, filtres, import, export Excel, Word et impression) pour l'opérateur. |
| `NewsPublishSettings.tsx` | Section des Réglages : qui peut publier dans les Actualités (pas du tout, avec validation ou direct) et si l'auteur peut modifier ses publications. |
| `NewsShareSheet.tsx` | Fenêtre pour partager une publication : envoyer le lien dans un message à des personnes ou groupes, copier le lien, ou utiliser le partage du téléphone. |
| `NotificationsCard.tsx` | Carte des Réglages pour recevoir les notifications sur cet appareil : activer, choisir les catégories, envoyer un test et désactiver. |
| `OfflineCard.tsx` | Carte des Réglages « Travail hors ligne » : état de la copie sur l'appareil, code de verrouillage, actions en attente et effacement de la copie. |
| `OfflineCenter.tsx` | Page « Travail hors ligne » (plein écran, 2 blocs côte à côte sur grand écran) : actions en attente d'envoi et éléments à revoir, avec renvoi, copie du texte, annulation et suppression. |
| `OfflinePin.tsx` | Formulaire du code de verrouillage hors ligne (4 à 8 chiffres) pour ouvrir la copie, créer ou changer le code (PinForm). |
| `OfflineUnlockView.tsx` | Écran affiché quand l'appli s'ouvre sans réseau : on tape le code pour ouvrir la dernière copie des données, ou on efface la copie. |
| `OpenGestion.tsx` | Dans le site, « Caisse » et « Stockage » ne s'affichent plus ici : elles ouvrent l'application plein écran du gestionnaire (views/GestionApp.tsx), pour ne pas mélanger avec le reste du site. |
| `OpenGraphsButton.tsx` | Bouton « Voir les graphiques » des anciennes pages : les graphiques sont maintenant tous dans la page Graphiques (responsable). |
| `OperatorSheet.tsx` | Fiche d'un opérateur : son état, ses missions ouvertes et toutes les actions possibles (profil, modifier, bloquer, supprimer, déconnexion forcée). |
| `OperatorsTabs.tsx` | Barre à deux onglets de la page Opérateurs et sessions : la liste des opérateurs et le suivi des sessions. |
| `PageHelp.tsx` | Bouton « ? » : l'aide de la page ouverte en 3 lignes (celles de la carte du site : siteKnowledge.ts), sans visite ni surbrillance. Guide G2 (2026-11-08). |
| `PageSkeleton.tsx` | Page « squelette » grise et animée, affichée tout de suite pendant qu'une page se charge. |
| `PasteImageButton.tsx` | Bouton « Coller » : prend l'image copiée (capture d'écran, image copiée ailleurs) et l'envoie comme « choisir un fichier ». Sur téléphone, c'est la façon fiable de coller. |
| `PayrollAdmin.tsx` | Paie : choix de la période, fiches de paie des opérateurs, primes, retenues, paiement, clôture, réouverture et exports (CSV, Excel, PDF). |
| `PendingMark.tsx` | Petite marque « En attente » sur un élément modifié ici et pas encore reçu par le serveur, avec deux aides pour les actions qui exigent le réseau. |
| `PendingPostActions.tsx` | Boutons Modifier et Annuler sur la carte d'une mission en attente de validation, côté opérateur. |
| `PerformanceBadges.tsx` | Affiche les scores et badges de performance d'un opérateur : pastilles, détail, anneau du score, tendance, barres et carte complète. |
| `PerformanceSettings.tsx` | Réglages de la performance : période du score, minimums de missions, poids du score et seuils des badges Bronze, Argent, Or. |
| `PollBlock.tsx` | Sondage d'une publication des Actualités (étape C2) : un vote par personne (changer ou retirer son vote est possible), |
| `PosSettingsSection.tsx` | Réglages > Conditions > « Caisse » (C6, TODO_CAISSE.md) : des interrupteurs, TOUS éteints au départ ; enregistrés tout de suite. Éteint = la Caisse reste comme la version 1. |
| `PostsGrid20.tsx` | Grille des missions : liste filtrable et triable, et pour le responsable l'ajout d'une mission (client, modèle, échéance, tâches). |
| `PresenceMonthGrid.tsx` | Grille de présence du mois (M27.10) sous la Feuille du jour : personnes × jours, avec P / R / ½ / A, les jours oubliés en tiret et le total de jours payés. Lecture seule. |
| `ProfilePhotoGate.tsx` | Écran obligatoire : l'employé doit ajouter sa photo de profil (appareil photo ou galerie) avant d'utiliser le site. |
| `PullToRefresh.tsx` | Tirer la page vers le bas en haut de page : une roue tourne puis les données sont actualisées. |
| `QueueButton.tsx` | Bouton de l'opérateur « Je n'ai pas de mission » : entre dans la file d'attente vue par le responsable, ou la quitte. |
| `Reactions.tsx` | Briques des réactions emoji : choix d'un emoji, pastilles de réactions sous un message et trois points « en train d'écrire ». |
| `ReasonModal.tsx` | Fenêtre qui demande un motif (obligatoire) ou une description facultative avant une action comme un refus, une réouverture ou une annulation. |
| `RecurringMissionsSection.tsx` | Réglages, section Missions : crée, modifie, met en pause ou supprime les missions qui reviennent toutes seules (chaque jour, semaine ou mois). |
| `RemindersCard.tsx` | Carte « À faire » du Calendrier (module 25) : liste des tâches, rendez-vous, échéances et rappels de la personne, bouton « + Ajouter », formulaire complet. |
| `ReportProblemModal.tsx` | Fenêtre « Signaler un problème » : texte libre et capture d'écran facultative, envoyés à l'administrateur avec les infos techniques. |
| `RestoreSection.tsx` | Remise à zéro du site : Gmail vérifié, sauvegarde Excel, deux confirmations et code reçu par mail. |
| `SafeImage.tsx` | Image qui ne montre JAMAIS l'icône « image cassée » du navigateur (hors ligne, lien mort) : à la place, un cadre neutre de la même taille, |
| `ScoreInput.tsx` | Champ de saisie d'un score ou d'une quantité : espaces de milliers automatiques et abréviations comme 12k ou 20.467M. |
| `ScrollButtons.tsx` | Boutons ronds « Haut » et « Bas » toujours disponibles quand la page est plus longue que l'écran, même si le défilement est bloqué. |
| `SellerAddedProducts.tsx` | Page Stockage (admin) : produits ajoutés par un vendeur depuis la Caisse, pour les vérifier après coup. Bouton fermé avec recherche et filtre par vendeur. |
| `SheetForm.tsx` | Vue Formulaire d'un tableau : une fiche par ligne avec champs étiquetés, recherche et navigation, lisible sur téléphone. |
| `SheetOutboxBanner.tsx` | Feuilles du jour gardées sur le téléphone (M27.9) : « N feuille(s) en attente » + « Envoyer maintenant », et les feuilles refusées au renvoi avec la raison écrite. |
| `ShortcutsHelp.tsx` | Liste des raccourcis clavier (touche « ? »). Utilisé par : App.tsx. Contenu : utils/shortcuts.ts (SHORTCUT_LIST). |
| `SideMenu.tsx` | (11/12) Publié sur Vercel : relancé par un 2e commit car le premier n'avait pas déclenché de déploiement. |
| `Sidebar.tsx` | Menu de gauche : profil, entrées de navigation selon le rôle, pastilles de comptage et boutons de thème, déconnexion et signalement. |
| `SignupSettings.tsx` | Réglages, section Inscriptions : le responsable ouvre ou ferme la création de compte. |
| `SmartField.tsx` | Champ de saisie intelligent d'une colonne de tableau : dates, nombres, montants, téléphone, heure et suggestions de texte. |
| `SpaceRequestsCard.tsx` | Demandes de changement de stockage des vendeurs, à accepter ou refuser par le responsable : un bouton fermé (avec le nombre), qui s'ouvre sur une liste avec recherche et filtre par stockage. |
| `StartAssistant.tsx` | Assistant de départ (E6, TODO_SUIVI_PAIE.md) : une carte en haut du tableau de bord de l'admin, tant qu'aucun métier n'est choisi. 4 questions, une par écran, |
| `StatCard.tsx` | Carte de chiffre clé : libellé, valeur, unité, variation en pourcentage et mini-courbe. |
| `StockTransferDialog.tsx` | Fenêtre « Transférer » : on choisit DE quel stockage, VERS lequel, puis la quantité de chaque produit (ou « Tout »). Un seul bouton fait tout (voir db.transferStock). |
| `StorageTotalsTable.tsx` | Tableau « Par stockage » : nombre de produits, valeur au prix d'achat, valeur au prix de vente et bénéfice possible de chaque stockage, avec le total général. |
| `Stories.tsx` | Stories (24 h) en haut des Actualités : rangée de ronds, lecteur plein écran, création (photo ou texte sur fond de couleur). |
| `SwitchAccountCard.tsx` | Réglages (admin) : carte « Changer de compte » : un clic sur un compte (vendeur, opérateur, chef d'équipe, comptable) = on y est, sans se déconnecter ni mot de passe ; « Revenir à mon compte admin » ramène. |
| `TaskChecklist.tsx` | Tâches d'une mission : barre de progression sur la carte, liste à cocher pour l'opérateur et éditeur de la liste. |
| `ThemeLangControls.tsx` | Petit interrupteur soleil et lune pour le thème, et petite liste pour la langue, dans les Réglages. |
| `ToastHost.tsx` | Petite notification arrondie en bas de l'écran (courte, sans bouton, elle disparaît seule), qui remplace aussi les fenêtres alert() du navigateur. |
| `TopBar.tsx` | Barre du haut : logo avec son nom (téléphone), recherche globale (pages, missions, opérateurs, comptes, dates), cloche de notifications et profil. |
| `TourGuide.tsx` | Guide animé « vidéo courte » : ouvre la vraie page, entoure un élément, simule le geste et explique, scène par scène. |
| `TwoStepCard.tsx` | Réglages, carte de sécurité en deux étapes : activer, désactiver et refaire les codes de secours. |
| `TypeHintBanner.tsx` | Bandeau qui propose de transformer une colonne de tableau (code, date, heure, téléphone, nombre ou liste de choix), avec Oui ou Non merci. |
| `UnsentRecovery.tsx` | « À récupérer » + avertissement « pas de code » (BTK, 2026-11-12). Deux bandeaux, en haut de l'écran : |
| `UpdateChip.tsx` | Bouton « Mettre à jour » dans l'en-tête : apparaît seulement quand une nouvelle version du site est prête ; la personne l'appuie quand elle veut (la page n'est jamais rechargée toute seule en cours d'utilisation). |
| `WatchSettingsSection.tsx` | Réglages, section Surveillance : seuils de la Santé du site et notifications, réglés sur cet appareil. |
| `WelcomeAnimation.tsx` | Écran de bienvenue après la connexion : photo, « Bonjour » et barre de progression pendant environ 1,5 seconde. |
| `WhoPicker.tsx` | Choix de « qui » dans les Réglages : tout le monde, des rôles entiers et/ou des personnes une à une. |
| `WhyFigure.tsx` | Bouton « Pourquoi ce chiffre ? » qui ouvre une fenêtre avec la formule, la période, les composantes, les plus grosses lignes et les sources. |
| `WorkModeCard.tsx` | Carte « Ma façon de travailler » : tableau préparé sur le site ou fichier Excel externe, mission par mission. |
| `WorksheetShortcut.tsx` | Raccourci « Saisir la feuille du jour » (module 26) : visible sur le Tableau de bord du responsable et sur la page du chef d'équipe, seulement quand le module est ouvert. |
| `ZonePicker.tsx` | Choix de la zone d'un produit (plan de zones). Caché quand il n'y a qu'« Accueil » : rien à choisir. Valeur vide = « Accueil ». |

**Graphiques (`src/components/charts/`)**

| Fichier | Rôle |
|---|---|
| `Charts.tsx` | Graphiques en SVG sans bibliothèque : barres, courbe, anneau et mini-courbe, qui réexporte aussi XYChart, RankBars et Gauge. |
| `Gauge.tsx` | Jauge d'objectif en demi-cercle : le remplissage s'arrête à 100 %, un trait blanc montre où on devrait en être. |
| `RankBars.tsx` | Classement en barres horizontales (employés, clients, types, produits) ; la plus grande valeur donne la barre pleine. |
| `StyledCharts.tsx` | Trois graphiques lisibles : argent reçu et dépenses, facturé et reçu, et missions faites par jour en calendrier de carrés. |
| `XYChart.tsx` | Moteur de graphique en SVG : barres groupées ou empilées, courbes et zones, avec axes, infobulle, légende cliquable et lignes de repère. |
| `chartCommon.ts` | Éléments partagés par les graphiques (couleurs, textes FR/EN, nombres courts). |

**Données et types (`src/db/`, `src/types/`, `src/demo/`, `src/context/`, racine de `src/`)**

| Fichier | Rôle |
|---|---|
| `db/offlineController.ts` | Contrôleur du mode hors ligne (module 13, M13.5) : branche la copie locale (offlineVault.ts) et la file d'actions (offlineSync.ts) sur le magasin de données. |
| `db/store.ts` | Magasin de données central (db) : garde les données en mémoire, les synchronise avec le serveur, gère la démo, le hors ligne et toutes les actions. |
| `db/storeShared.ts` | Constantes et petits outils partagés par le magasin de données (store.ts) et ses parties (db/parts/*.ts). |
| `types/index.ts` | Types TypeScript des données de l'appli : utilisateurs, missions, avances, messages, actualités, clients, finances, stock, factures et achats. |
| `demo/demoData.ts` | Données de démonstration 100 % inventées (missions, finances, stock, factures, clients, congés...), identiques à chaque ouverture de la démo. |
| `context/AppContext.tsx` | Contexte global de l'appli : thème clair ou sombre, langue FR ou EN, traduction t(clé) et animation de déconnexion. |
| `App.tsx` | Coque de l'application : choisit l'écran à afficher selon le rôle (responsable, comptable, chef d'équipe, employé) et la page active. |
| `Root.tsx` | Racine du site : choisit ENTRE l'application complète (App) et l'écran plein du Vendeur (SellerApp), selon le rôle de la personne connectée. |
| `main.tsx` | Point d'entrée du site : installe suivi d'erreurs, mises à jour, défilement de secours et mode hors ligne, puis affiche l'appli. |
<!-- /AUTO:codemap -->

Autres dossiers : `src/views/` (pages), `src/components/` (morceaux d'écran réutilisables, graphiques dans `src/components/charts/`), `src/db/store.ts` (accès aux données), `src/demo/demoData.ts` (données de démo), `src/types/index.ts` (types), `supabase/functions/df-api/index.ts` (serveur), `supabase/migrations/` (tables), `scripts/` (contrôles).

**Règle d'en-tête (pour copier ou modifier un fichier sans lire tout le projet).** Chaque fichier de `src/` commence par 2 à 4 lignes de commentaire `//` :
1. **Ce qu'il fait** : une seule phrase qui se comprend seule (elle est copiée dans la carte ci-dessus par `npm run guide`).
2. **Utilisé par** : qui l'importe, et quelle commande `check:` le contrôle s'il y en a une.
3. **Pour modifier** (si utile) : d'où viennent les données, qui voit l'écran, les textes FR/EN avec `t(fr, en)`, le piège à connaître.
Un fichier nouveau ou changé de rôle met son en-tête à jour dans le même commit, puis `npm run guide` et `npm run check:guide`. Ces lignes ne changent rien au comportement du site.

### Recettes (ce qu'il faut faire, dans l'ordre)

**Ajouter une règle ou un calcul** : écrire la fonction pure dans `src/utils/…` (une phrase d'en-tête qui dit à quoi elle sert), écrire `scripts/check-….ts` (cas normaux **et** piégés : vide, zéro, gros nombres, texte, dates fausses), ajouter la commande dans `package.json`.

**Ajouter une nouvelle collection (table)** :
1. Accord de BTK, puis `select public.df_take_backup();`.
2. Migration `supabase/migrations/` (nom `AAAAMMJJ_create_df_xxx.sql`) : `id text primary key`, `data jsonb`, `updated_at`, **RLS activée, aucun droit pour `anon` ni `authenticated`**, retour en arrière écrit en commentaire. Modèle : `supabase/migrations/20261023_create_df_leaves.sql`.
3. Serveur : entrée dans `T`, bloc `BEGIN … / END …` avec la fonction `clean…`, filtre de lecture dans `state` (qui voit quoi), branche dans `sync` (qui écrit quoi), suppression avec le compte (`purgeEmployee`) si les données sont personnelles.
4. Site : `COLS`, `SORTERS`, `emptySynced`, champ privé, `arr`/`setArr` et méthodes dans `src/db/store.ts`, type dans `src/types/index.ts` ou dans le fichier de règles.
5. Données d'essai : inventées dans `src/demo/demoData.ts`, utilisées par les tests seulement (plus de démo sur le site).
6. Contrôle : `scripts/check-….ts` compare la copie du serveur à celle du site et vérifie chaque protection.

**Ajouter une page** : écran dans `src/views/…`, import paresseux et branche dans `src/App.tsx` (partie admin ou opérateur), entrée dans `src/components/Sidebar.tsx`, **fiche dans `src/utils/siteKnowledge.ts`** (mode d'emploi en **3 lignes** de 130 caractères au plus, règles de 200 au plus, but de 260 au plus, anglais sans mot français), fichier d'écran dans `PAGE_FILES` de `scripts/make-guide.ts`, nom de la page dans `src/utils/health/menu.ts` si elle a des alertes, puis `npm run guide`.

**Ajouter une alerte de la Santé du site** : règle dans `src/utils/health/rules/….ts` (format commun : `src/utils/health/types.ts`), inscription dans `src/utils/health/all.ts`, **solution écrite dans `src/utils/advice.ts`** (sinon `check:assistant` échoue), test dans un `scripts/check-health-….ts`.

**Ajouter un réglage dans Conditions** : `src/utils/companyRules.ts` (valeur de départ et règle de validation), champ dans `src/components/CompanyConditions.tsx`, `conditions` dans la fiche de la page concernée.

**Déployer le serveur** (`df-api`) : modifier le fichier dans GitHub **ne change pas le serveur en ligne**. Procédure : (1) pousser le commit, (2) `select public.df_take_backup();`, (3) migration si besoin, (4) comparer le `index.ts` en ligne à celui du dépôt, (5) déployer un `index.ts` **d'une seule ligne** qui importe le fichier du dépôt à un **commit précis** (le fichier fait plus de 230 Ko, on ne le recopie pas), **Verify JWT désactivé**, (6) noter version, commit et retour en arrière dans `AI_STUDIO.md`. Retour en arrière = redéployer la ligne du commit précédent.

**Documents à mettre à jour avec chaque étape** : `TODO_MODULES.md` (case cochée, date, commit), `TODO.md` (journal), `AI_STUDIO.md` (tables, routes, versions), `PROJET.md` si le menu change, **ce guide**.

### Les contrôles (AUTO)

`npm run build` et `npx tsc --noEmit` doivent passer, et tous les contrôles ci-dessous. Lancer avec `TZ=Indian/Antananarivo` (certains tests dépendent de l'heure de Madagascar).

<!-- AUTO:checks -->
| Commande | Ce qu'elle vérifie |
|---|---|
| `npm run check:bug-fixes` | Contrôle : un bug du journal passe tout seul en « corrigé » quand son correctif est en ligne ; s'il revient après, il reste ouvert. |
| `npm run check:responsive-wrap` | (voir `scripts/check-responsive-wrap.ts`) |
| `npm run check:soft-reload` | (voir `scripts/check-soft-reload.ts`) |
| `npm run check:topbar-gap` | (voir `scripts/check-topbar-gap.ts`) |
| `npm run check:sb-badge` | (voir `scripts/check-sb-badge.ts`) |
| `npm run check:header-tabs` | (voir `scripts/check-header-tabs.ts`) |
| `npm run check:menu-simple` | (voir `scripts/check-menu-simple.ts`) |
| `npm run check:sheets-shared` | Contrôle « Mes tableaux » : le bloc SHEETS du serveur donne EXACTEMENT les mêmes résultats que le site (src/utils/sheets.ts). Sans réseau. Lancer : npm run check:sheets-shared |
| `npm run check:sheets` | (voir `scripts/check-sheets.ts`) |
| `npm run check:hr` | Contrôle des règles du dossier salarié (module 5, M5.1), sans réseau ni écran. |
| `npm run check:leaves` | Contrôle des règles des congés (module 5, M5.2), sans réseau ni écran. |
| `npm run check:health-hr` | Contrôle des alertes RH et de l'effet des congés sur la Santé du site (modules 5 et 11). Pur, sans réseau. |
| `npm run check:hr-page` | Essai de la page Ressources humaines (sans écran réel, sans réseau) : démo admin et salarié, dossiers, congés, FR et EN. Complété à chaque étape du module 5. |
| `npm run check:reviews` | Contrôle des règles des évaluations (module 5, M5.4), sans réseau ni écran. |
| `npm run check:direction` | Contrôle de la page « Direction » (M8.1) : AUCUN nouveau calcul. Chaque chiffre est comparé à celui de sa règle d'origine, sur la démo et sur des cas piégés. |
| `npm run check:direction-page` | Essai de la page « Direction » (M8.1), sans écran réel ni réseau : démo admin, FR et EN, rôles. Lancer : npm run check:direction-page |
| `npm run check:guide` | (plusieurs contrôles) |
| `npm run check:accounting` | Contrôle des règles de comptabilité (module 14, M14.1), sans réseau ni écran. Lancer : npm run check:accounting |
| `npm run check:accounting-entries` | Contrôle des écritures automatiques (module 14, M14.2) : chaque total est comparé à celui des autres pages (créances, TVA, argent). Sans réseau. |
| `npm run check:safe-image` | Photos hors ligne : plus d'icône « image cassée », photos déjà vues gardées (200 max, Cloudinary seulement), cache vidé à la déconnexion. Lancer : npm run check:safe-image |
| `npm run check:paste-images` | Coller une image (capture d'écran) avec Ctrl+V : prise comme un fichier choisi, sans gêner le collage de texte. Lancer : npm run check:paste-images |
| `npm run check:page-swipe` | Glissement « Retour » (comme iOS) : droite = onglet d'avant, sinon page d'avant, sinon rien ; gauche ne fait rien. Lancer : npm run check:page-swipe |
| `npm run check:form-wide` | Formulaires en fenêtre : sur grand écran, sections / colonnes (pas une longue colonne étroite comme sur mobile). Lancer : npm run check:form-wide |
| `npm run check:notif-page` | Page Notifications : pas de défilement de côté, groupes par jour ; sons au choix. Lancer : npm run check:notif-page |
| `npm run check:keyboard` | (voir `scripts/check-keyboard.ts`) |
| `npm run check:stories` | Stories (24 h) : règles du site et du serveur, réglage « qui peut publier », écrans. Lancer : npm run check:stories |
| `npm run check:page-zoom-lock` | Zoom de la page bloqué sur ordinateur (pincement, Ctrl + molette, Ctrl +/−/0), zoom des photos gardé. Lancer : npm run check:page-zoom-lock |
| `npm run check:update-wait` | Règle « personne occupée » (utilisée à l'ouverture du site) : un champ resté actif mais vide (après l'envoi d'un message) ne bloque plus la mise à jour ; la frappe récente, le texte non envoyé et les fenêtres la retardent encore. Lancer : npm run check:update-wait |
| `npm run check:update-manual` | Mise à jour du site : jamais de rechargement forcé en cours d'utilisation ; bouton « Mettre à jour » dans l'en-tête ; mise à jour automatique seulement à l'ouverture. Lancer : npm run check:update-manual |
| `npm run check:toast-small` | Retours d'action (« Copié », « Publié »…) : petits, courts, sans bouton X. Lancer : npm run check:toast-small |
| `npm run check:copy-image` | « Copier l'image » dans la visionneuse : mise au presse-papiers en PNG, sans télécharger. Lancer : npm run check:copy-image |
| `npm run check:keep-originals` | Photos : toujours compressées dans le chat (plus de case « Compresser ») ; réglage admin « garder l'original », éteint au départ, jamais donné aux employés. Lancer : npm run check:keep-originals |
| `npm run check:hide-file-details` | Détails des fichiers cachés (nom d'origine, taille) sauf pour l'admin ; chat : un seul envoi, aperçu, retrait d'une photo ; avertissement « pas de code » fermable. Lancer : npm run check:hide-file-details |
| `npm run check:bottom-nav` | Barre du bas (téléphone) : Accueil, Dashboard, Messages, Calendrier, Menu ; en-tête : logo + nom, recherche, notifications, profil. Lancer : npm run check:bottom-nav |
| `npm run check:nav-mode` | Contrôle : réglage « Menu du téléphone » (barre du bas ou seulement le haut), synchronisé par compte. Lancer : npm run check:nav-mode |
| `npm run check:action-feedback` | Contrôle : retour visible après les boutons d'action (Enregistré ✓, Copié ✓, Supprimé ✓…), sans faux « ✓ ». Lancer : npm run check:action-feedback |
| `npm run check:soft-image` | Contrôle : chargement doux des images (fond qui respire, puis fondu ; image déjà en mémoire = tout de suite). Lancer : npm run check:soft-image |
| `npm run check:lightbox-gallery` | Galerie plein écran (LightboxModal) : une seule transition continue, images voisines toujours dans la page et préchargées, pas de « rechargement » après le changement. Lancer : npm run check:lightbox-gallery |
| `npm run check:accounting-server` | Contrôle du serveur de comptabilité (module 14, M14.3) : copie exacte des règles du site, mêmes résultats, protections, anonymat de la paie, migration. |
| `npm run check:bank-recon` | Contrôle du rapprochement bancaire et Mobile Money (M14.7), sans réseau. Lancer : npm run check:bank-recon |
| `npm run check:accounting-page` | Essai de la page Comptabilité (M14.4), sans écran réel ni réseau : démo, génération, saisie, annulation, FR et EN, rôles. Lancer : npm run check:accounting-page |
| `npm run check:accounting-close` | Contrôle de la clôture de la comptabilité (M14.6), sans réseau : règles, report à nouveau, démo (clôture, refus d'écrire, réouverture), serveur, écran FR/EN. |
| `npm run check:accounting-export` | Contrôle de l'export pour le comptable (M14.8), sans réseau. Lancer : npm run check:accounting-export |
| `npm run check:payslip` | Contrôle du bulletin de paie imprimable (M5.3), sans écran ni réseau. Lancer : npm run check:payslip |
| `npm run check:clients` | Contrôle des règles des clients (module 1) : statuts, chiffres, rattachement, prix à 5 niveaux. Sans écran, sans serveur. |
| `npm run check:import` | Contrôle de l'import Excel et CSV (module 16, M16.1) : lecture CSV, colonnes reconnues, aperçu ligne par ligne, doublons, tableau libre, mots de passe. Sans écran, sans réseau. |
| `npm run check:tour` | Contrôle de la visite guidée (module 16, M16.2) : étapes par rôle, pages permises, textes FR/EN, « déjà vue » par personne, carte Réglages. Sans réseau. |
| `npm run check:import-page` | Essai de l'import Excel et CSV côté site (module 16, M16.1), sans écran réel ni réseau : boutons dans les 4 pages (FR et EN), |
| `npm run check:clients-server` | Contrôle de la sécurité des clients dans le serveur df-api (module 1, étape M1.3), sans réseau. |
| `npm run check:missions-link` | Contrôle de M1.5 (missions liées aux clients), sans réseau : règles pures, store en démo, accord avec le serveur, rendu FR et EN, branchement des formulaires. |
| `npm run check:invoices-sql` | (plusieurs contrôles) |
| `npm run check:invoices-server` | Contrôle du serveur de facturation (M2.4), sans réseau : les vraies fonctions sont extraites de df-api/index.ts et comparées aux règles du site. |
| `npm run check:invoices` | Contrôle des règles de facturation (M2.3), sans réseau et sans écran. Lancer : npm run check:invoices |
| `npm run check:clients-page` | Essai de la page Clients (sans écran réel, sans réseau) : démo admin et opérateur, ajout / modification / archivage / suppression, FR et EN. |
| `npm run check:clients-demo` | Essai de la démo des clients (M1.7) : 6 fiches inventées avec tous les statuts, missions liées, opérateur sans rien voir, FR et EN, 0 appel réseau. |
| `npm run check:health` | Contrôle du moteur d'alertes (module 11, étape M11.2) : format, identifiants stables, doublons, tri, règle qui plante, états par page, Ignorer / Vérifié, seuils. |
| `npm run check:health-lot1` | Contrôle des règles du lot 1 du module 11 (Missions, Équipe, Paie) : cas normaux, seuils pile, minimum de données, pièges (dimanche, minuit, dates fausses), anglais, démo. |
| `npm run check:badges` | Contrôle des règles de performance des salariés (module 3, partie A) : score, badges, niveaux, échantillon minimum, tendance, employé du mois. |
| `npm run check:offline` | Contrôle des règles du mode hors ligne (module 13, M13.2), sans réseau. Lancer : npm run check:offline |
| `npm run check:offline-vault` | Contrôle de la copie locale chiffrée du mode hors ligne (module 13, M13.3), sans réseau. Lancer : npm run check:offline-vault |
| `npm run check:offline-sync` | Contrôle du pont magasin ↔ file d'actions hors ligne (module 13, M13.5), sans réseau. Lancer : npm run check:offline-sync |
| `npm run check:offline-store` | Contrôle du mode hors ligne branché sur le VRAI magasin de données (module 13, M13.5), sans réseau réel. |
| `npm run check:offline-ui` | Contrôle des ÉCRANS du mode hors ligne (module 13, M13.6), sans réseau réel ni vrai navigateur : |
| `npm run check:offline-server` | Contrôle des actions numérotées du serveur (module 13, M13.7). Lancer : npm run check:offline-server |
| `npm run check:chat-poll-card` | Messagerie : le sondage est une carte SANS bulle, avec contour et ombre, de taille fixe (BTK 2026-11-09). Contrôle du code (la mesure avant / après clic est faite en navigateur, voir TODO). |
| `npm run check:chat-poll` | Messagerie : sondage, choix de date et « J'ai lu » dans les discussions et groupes (S1, 2026-11-09). Règles du stockage (vote, retrait, comptes sans noms) + câblage (menu « + », serveur). |
| `npm run check:chat-tools` | Messagerie S3 + S4 (2026-11-09) : rappel/tâche/événement depuis un message, modèles de messages, message programmé. Règles pures + câblage (écran et serveur). |
| `npm run check:sheet-outbox` | Feuille du jour SANS réseau (M27.9) : règles pures de la boîte d'envoi + rejeu unique avec un « serveur » en mémoire + câblage. Lancer : npm run check:sheet-outbox |
| `npm run check:no-zoom` | Pas de zoom de la page au pincement ; la visionneuse d'images garde le sien. Lancer : npm run check:no-zoom |
| `npm run check:poll-icons` | Sondages : de vraies icônes, plus d'emoji. Lancer : npm run check:poll-icons |
| `npm run check:refresh-summary` | Tirer pour actualiser : résumé visible. Lancer : npm run check:refresh-summary |
| `npm run check:haptic` | Retour tactile : règles + câblage. Lancer : npm run check:haptic |
| `npm run check:resume` | Reprise après rechargement : règles + câblage. Lancer : npm run check:resume |
| `npm run check:drafts` | Brouillons de texte : règles + câblage. Lancer : npm run check:drafts |
| `npm run check:unsent-copy` | Filet de sécurité des textes envoyés sans réseau et sans coffre. Lancer : npm run check:unsent-copy |
| `npm run check:calendar-worktypes` | Calendrier : le détail d'un jour suit les types de travail (feuille du jour). Une ligne de présence/heures/quantité n'est JAMAIS une mission. |
| `npm run check:work-rules-text` | Règles écrites par type de travail (Réglages) : relues depuis les règles existantes, jamais inventées. Contrôle : npm run check:work-rules-text |
| `npm run check:chat-visible-to` | Chat : message « visible seulement par X » (M28.3). Règles pures (chatShared, copie exacte côté serveur), serveur, démo, écran. Contrôle : npm run check:chat-visible-to |
| `npm run check:chat-ephemeral` | Chat : messages éphémères + balayage (M28.4). Règles pures (chatShared = copie exacte côté serveur), serveur, démo, écran. Contrôle : npm run check:chat-ephemeral |
| `npm run check:open-mission` | Une ligne de la feuille du jour EN ATTENTE (saisie du chef) n'est pas une mission en cours : elle ne bloque personne, ne met personne « en cours », ne fausse aucun compteur. |
| `npm run check:calendar-sheet-only` | Calendrier : un jour avec seulement des lignes de la feuille du jour (saisies par un chef/l'admin) n'affiche ni Connexion, ni Missions, ni statut « Hors ligne ». |
| `npm run check:sheet-day` | Feuille du jour : « personne oubliée » (M27.1), « 8 sur 12 saisis » (M27.2), total du jour (M27.6). Règles pures + câblage. |
| `npm run check:stats-work-lines` | Statistiques : réglage « Feuille du jour dans les Statistiques » (money par défaut / all / none), 2026-11-10. |
| `npm run check:late-absence` | Retard en minutes et motif d'absence (M27.8, 2026-11-10) : la paie (site postPay.ts = serveur decPostPay) donne les mêmes montants sur des milliers de cas ; règles : retard retiré (jamais / minute / 15 min), absence payée selon le motif, jamais négatif. |
| `npm run check:sheet-reminder` | Rappel « feuille du jour pas saisie » (M27.4). Lancer : npm run check:sheet-reminder |
| `npm run check:chat-search` | Recherche de messages dans une conversation (date cliquable + loupe). Lancer : npm run check:chat-search |
| `npm run check:chat-shared` | M28.2 : « Important pour tous » et épinglage élargi : mêmes règles sur le site et sur le serveur, droits exacts. |
| `npm run check:chat-marks-list` | Chat : liste « Importants et épinglés », couleurs de bulle en dégradé, « Vu » en icônes seules. |
| `npm run check:chat-marks` | Important, Épinglé, Transféré : repères et couleurs de bulle du chat. Lancer : npm run check:chat-marks |
| `npm run check:long-press` | Appui long dans le chat : doigt qui bouge d'un rien, menu refermé en levant le doigt, vibration. Lancer : npm run check:long-press |
| `npm run check:no-autoseed` | Contrôle : une liste de missions VIDE reste vide (M18.2). Avant, le site recréait les 10 missions d'exemple à chaque connexion de l'admin. |
| `npm run check:sheet-auto` | Contrôle des règles de saisie automatique des tableaux (module 19, M19.2). Lancer : npm run check:sheet-auto |
| `npm run check:sheet-form` | Contrôle de la vue Formulaire et des champs intelligents (module 19, M19.3 et M19.4), rendus en français et en anglais. Lancer : npm run check:sheet-form |
| `npm run check:sheet-xlsx` | Contrôle du fichier Excel « comme Excel » (module 19, M19.5) : on fabrique le fichier, on le RELIT avec une vraie bibliothèque Excel et on vérifie les types. Lancer : npm run check:sheet-xlsx |
| `npm run check:sheet-merge` | Contrôle de « remettre mon fichier Excel » dans le tableau d'une mission (module 19, M19.5). Lancer : npm run check:sheet-merge |
| `npm run check:work-mode` | Contrôle de « Ma façon de travailler » : sur le site ou sur un Excel externe (module 19, M19.5). Lancer : npm run check:work-mode |
| `npm run check:work-mode-ui` | Contrôle de la carte « Ma façon de travailler » (module 19, M19.5), rendue en français et en anglais. Lancer : npm run check:work-mode-ui |
| `npm run check:sheet-retype` | Contrôle du changement de type d'une colonne et de la proposition automatique (module 19, suite). Lancer : npm run check:sheet-retype |
| `npm run check:offline-shell` | Contrôle de « l'appli s'ouvre sans réseau » (module 13, M13.4), sans réseau. Lancer : npm run check:offline-shell (construit le site d'abord). |
| `npm run check:performance-export` | Contrôle de l'export des scores et des badges (module 3, M3.8), sans réseau. Lancer : npm run check:performance-export |
| `npm run check:recognition` | Contrôle de la reconnaissance (module 3, M3.7), sans réseau. Lancer : npm run check:recognition |
| `npm run check:client-badges` | Contrôle des badges et du score des clients (module 3, M3.5), sans réseau. |
| `npm run check:performance-config` | Contrôle des réglages de la performance (module 3, M3.4), sans réseau. |
| `npm run check:performance-page` | Essai des écrans « Scores et badges » (module 3, M3.3) : démo responsable et opérateur, vie privée (D8, D9), FR et EN, sans réseau. |
| `npm run check:health-lot2` | Contrôle des règles du lot 2 du module 11 (Finances, Clients, Stock). Pur, sans réseau. Lancer : npm run check:health-lot2 |
| `npm run check:health-lot3` | Contrôle des règles du lot 3 du module 11 (qualité des données, Conditions). Pur, sans réseau. Lancer : npm run check:health-lot3 |
| `npm run check:health-stats` | Contrôle de la détection statistique (module 11, M11.6) : médiane, minimum de périodes, seuils pile, proportion du mois, semaines. Pur. Lancer : npm run check:health-stats |
| `npm run check:health-system` | Contrôle des règles « Système » (M9.2 partie A) : sauvegarde de nuit et erreurs. Pur, sans réseau. Lancer : npm run check:health-system |
| `npm run check:health-ui` | Contrôle de l'assemblage « Santé du site » (M11.7) : toutes les règles ensemble, marques Ignorer/Vérifié, pastilles du menu, destinations. Pur. Lancer : npm run check:health-ui |
| `npm run check:site-map` | Contrôle de la carte du site (M11.8) : chaque page du menu a sa fiche, fiches complètes en FR et EN, réglages liés qui existent. Pur. Lancer : npm run check:site-map |
| `npm run check:site-snapshot` | Contrôle de l'instantané du site et de « Pourquoi ce chiffre ? » (M11.9). Pur, sans réseau. Lancer : npm run check:site-snapshot |
| `npm run check:health-suppliers` | Contrôle des règles Achats / Fournisseurs du module 11 (M11.12). Pur, sans réseau. Lancer : npm run check:health-suppliers |
| `npm run check:health-invoices` | Contrôle des règles Factures du module 11 (M11.12). Pur, sans réseau. Lancer : npm run check:health-invoices |
| `npm run check:health-accounting` | Contrôle des règles Comptabilité du module 11 (M14.9). Pur, sans réseau. Lancer : npm run check:health-accounting |
| `npm run check:health-management` | Contrôle des règles du module 15 dans la Santé du site (M15.8) : conflits de planning, paie et dépenses au-dessus du prévu. Pur, sans réseau. |
| `npm run check:reason-modal` | Contrôle de la fenêtre de validation / refus (ReasonModal) : un clic qui atterrit sur le fond ne doit pas la fermer quand l'appui |
| `npm run check:operator-list` | Contrôle de la page « Opérateurs et sessions » : liste compacte (recherche, filtres, tri), fiche opérateur avec les actions, fusion avec le suivi des sessions. |
| `npm run check:live-status` | Contrôle du statut EN DIRECT (En cours / En ligne / En pause / Hors ligne) et de son affichage (messagerie, gestion des employés, calendrier global, |
| `npm run check:news-notif` | Cloche de notifications : publications (Actualités). Sans serveur : le store est remplacé par une liste de publications d'essai. |
| `npm run check:server-clock` | Horloge du serveur : un appareil dont l'horloge avance ou retarde ne doit plus fausser « En ligne / Hors ligne ». |
| `npm run check:calendar-global` | Contrôle du calendrier GLOBAL (tous les employés) : mois, résumé, vue du jour, filtre congés. Pur, sans réseau. |
| `npm run check:news-access` | Contrôle des actualités : qui publie, modifie, voit (règles du site = copie du serveur) + protections du serveur. Lancer : npm run check:news-access |
| `npm run check:attendance-view` | Contrôle de l'arrivée, du départ et de la pastille en ligne / hors ligne. Lancer : npm run check:attendance-view |
| `npm run check:viewport-width` | Contrôle de la largeur d'écran après rotation (défaut vu sur iPhone / iPad, 2026-11-01). Lancer : npm run check:viewport-width |
| `npm run check:post-stamps` | Contrôle des heures d'étapes d'une mission : demande de début envoyée, début validé, fin envoyée, fin validée (demande de BTK, 2026-11-01). Lancer : npm run check:post-stamps |
| `npm run check:settings-tabs` | Onglets de Réglages : la rangée ne glisse plus de côté, ne bouge pas quand on change d'onglet. Lancer : npm run check:settings-tabs |
| `npm run check:presence-count` | « Opérateurs en ligne » de l'accueil (X / Y) : seuls les actifs avec un signe de vie récent comptent. Lancer : npm run check:presence-count |
| `npm run check:boutique` | Préréglage « Boutique » (M22.9) : le menu court reste cohérent, et se retire. Lancer : npm run check:boutique |
| `npm run check:menu-links` | Contrôle des liens du menu simplifié (M22.8) : toute page visée par une alerte, la cloche, l'assistant, la Santé du site, un lien de notification ou le guide |
| `npm run check:filter-bar` | Contrôle de la barre de filtres commune (M22.7) : règles pures + pages qui l'utilisent. Lancer : npm run check:filter-bar |
| `npm run check:menu-screen` | Contrôle du menu simplifié à l'écran (M22.6) : branchements (lecture du code) + comportements purs. Lancer : npm run check:menu-screen |
| `npm run check:menu-groups` | Contrôle du menu fusionné (M22.5) : toutes les anciennes pages ont une place, aucun rôle ne gagne ni ne perd de page. Lancer : npm run check:menu-groups |
| `npm run check:prefs-sync` | Contrôle : réglages synchronisés par compte (règles identiques site/serveur, plan de synchro, branchements). Lancer : npm run check:prefs-sync |
| `npm run check:ui-sounds` | Contrôle : sons de l'appli (envoyer, J'adore, publication envoyée) + notification externe de secours. Lancer : npm run check:ui-sounds |
| `npm run check:push-device` | Contrôle : l'appareil suit le compte ouvert (déconnexion = détaché ; ouverture d'un compte = rattaché). Lancer : npm run check:push-device |
| `npm run check:notif-view` | Contrôle : heure (Madagascar) et filtres de la cloche. Lancer : npm run check:notif-view |
| `npm run check:push-digest` | Contrôle des notifications externes groupées et du nouveau son (demande de BTK, 2026-11-01). Lancer : npm run check:push-digest |
| `npm run check:news-link` | Contrôle du lien vers une publication et de sa lecture dans un message. Lancer : npm run check:news-link |
| `npm run check:header-status` | Contrôle de l'état de l'envoi dans le header (pastille) et du fond des fenêtres qui couvre le header (flou). Sans réseau, sans navigateur : rendu côté serveur |
| `npm run check:simulation` | Contrôle du générateur de simulation (module 18, M18.4) : les données inventées doivent être COHÉRENTES entre elles, vues par les vraies règles du site |
| `npm run check:health-performance` | Contrôle de la règle Performance du module 11 (M11.12). Pur, sans réseau. Lancer : npm run check:health-performance |
| `npm run check:health-notif` | Contrôle des notifications de la cloche (M11.7 / M9.4) : règles pures + câblage. Lancer : npm run check:health-notif |
| `npm run check:watch-shared` | Contrôle des seuils de Surveillance PARTAGÉS (Conditions > Surveillance, M11.14 « Accord Surveillance »). Sans réseau. Lancer : npm run check:watch-shared |
| `npm run check:health-acks-shared` | Contrôle des marques « Ignorer / Vérifié » PARTAGÉES (M11.7 / « Accord Ignorer »). Sans réseau. Lancer : npm run check:health-acks-shared |
| `npm run check:sale-cost` | Coût du jour sur chaque vente : le bénéfice ne change pas quand le prix d'achat change plus tard. Lancer : npm run check:sale-cost |
| `npm run check:sale-lines` | Prix payé article par article : assiette 3000 → 2500, fourchette 2000 → 1500, cup 10000 → 9000, le reste au prix normal. Lancer : npm run check:sale-lines |
| `npm run check:lot` | Prix du lot, moyenne pondérée, raison des pertes. |
| `npm run check:stock-categories` | Contrôle de la liste des catégories du Stockage (site = serveur). Sans réseau. Lancer : npm run check:stock-categories |
| `npm run check:stock-spaces` | Contrôle des stockages (Stockage 1, 2…) : site = serveur. Sans réseau. Lancer : npm run check:stock-spaces |
| `npm run check:stock-links` | Contrôle des liens exacts du Stockage (alertes, Santé du site, cloche) et du clignotement de 1,5 s. Sans réseau, sans écran. |
| `npm run check:alert-links` | Contrôle des liens exacts de TOUTES les alertes et notifications (au-delà du Stockage) et de l'animation unique de 1,5 s. |
| `npm run check:deep-link` | Contrôle du lien exact des notifications externes (push) : adresse construite par le serveur = lue par l'appli. Sans réseau, sans écran. |
| `npm run check:push-events` | Contrôle des notifications externes, partie 2a : textes, catégories, interrupteurs et événements. Site = serveur. Sans réseau. |
| `npm run check:push-alerts` | Contrôle des notifications externes, partie 2b : alertes calculées par la tâche planifiée. Site = serveur, mêmes règles que l'appli, anti-doublon. Sans réseau. |
| `npm run check:speed` | Vitesse et quota (M8.3). 2 ans de données (≈17 500 missions, 10 000 lignes d'argent, 14 600 mouvements, 2 190 factures) : chaque calcul des écrans est chronométré, |
| `npm run check:assistant` | Contrôle de l'assistant niveau A (M11.10) : résumé du jour, quoi faire, récap d'un employé, « et si », compréhension des phrases. Pur, sans réseau. Lancer : npm run check:assistant |
| `npm run check:assistant-menu` | Contrôle du menu « / » de l'assistant (M24.5) : 6 gros boutons sous le champ, à la place du clavier, sans défilement ni recherche. |
| `npm run check:templates` | Contrôle des modèles de messages (M11.11). Pur. Lancer : npm run check:templates |
| `npm run check:recurring` | Contrôle des missions récurrentes (M15.1). Lancer : npm run check:recurring |
| `npm run check:mission-sheet` | Contrôle du tableau préparé par mission (M18.6) : règles, serveur (même texte), démo en mémoire, écran. Sans réseau. Lancer : npm run check:mission-sheet |
| `npm run check:styled-charts` | Contrôle des trois graphiques lisibles et du bouton thème / langue (2026-10-29). Sans réseau. Lancer : npm run check:styled-charts |
| `npm run check:ui-sober` | Contrôle de l'aspect sobre des boutons et de la taille du texte (2026-10-29). Lancer : npm run check:ui-sober |
| `npm run check:topbar-notif` | Contrôle du panneau de notifications (2026-10-29) : sur téléphone il s'accroche à la barre du haut, plus à la cloche. Lancer : npm run check:topbar-notif |
| `npm run check:guide-tour` | Contrôle du guide interactif (2026-10-29) : 4 guides différents, chaque élément visé existe dans le code, simulation sans écriture. Lancer : npm run check:guide-tour |
| `npm run check:approval-limit` | Contrôle de la validation à plusieurs niveaux (M15.6) : plafond du Chef d'équipe, copie serveur, garde-fous. Lancer : npm run check:approval-limit |
| `npm run check:auto-report` | Contrôle du rapport automatique (M15.5, règles pures). Lancer : npm run check:auto-report |
| `npm run check:auto-report-ui` | Essai du rapport automatique côté site, en mode démo (aucun réseau) : réglage, liste, ouverture, copie figée une seule fois, droits. |
| `npm run check:report-week` | Contrôle du rapport par SEMAINE (M15.5) : le mois reste comme avant. Lancer : npm run check:report-week |
| `npm run check:planning` | Contrôle du planning des équipes (M15.2). Lancer : npm run check:planning |
| `npm run check:team-goals` | Contrôle des objectifs par salarié et par équipe (M15.3). Lancer : npm run check:team-goals |
| `npm run check:budget-plan` | Contrôle du budget prévu contre réel (M15.4). Lancer : npm run check:budget-plan |
| `npm run check:budget-plan-page` | Essai de la carte « Prévu contre réel » (M15.4), sans écran réel et sans réseau : démo responsable et salarié, FR et EN, calculs, enregistrement. |
| `npm run check:team-goals-page` | Essai de l'onglet « Objectifs » (M15.3), sans écran réel et sans réseau : démo responsable et salarié, FR et EN, calculs, enregistrement. |
| `npm run check:planning-page` | Essai de l'onglet « Planning » (M15.2), sans écran réel et sans réseau : démo responsable et salarié, FR et EN, écriture des cases, conflits. |
| `npm run check:ai-assistant` | Contrôle de l'assistant IA externe (M11.13) : garde-fous purs, appel simulé (aucun vrai réseau), fonction serveur lue. Lancer : npm run check:ai-assistant |
| `npm run check:monitoring-final` | Contrôle final de la surveillance (M11.14) : réglages « Surveillance », alertes de la démo, vitesse avec 2 ans de données, opérateur sans accès, anglais. Lancer : npm run check:monitoring-final |
| `npm run check:cash` | Contrôle de la sécurité des finances dans le serveur df-api (sans réseau). |
| `npm run check:company` | Contrôle des Conditions de l'entreprise (module 0), sans réseau. |
| `npm run check:modules` | Contrôle de l'interrupteur de modules (pages cachées), sans réseau. |
| `npm run check:purchasing` | Contrôle des règles pures du module 4 (fournisseurs, bons de commande, réception, inventaire, budgets, statistiques), sans réseau. |
| `npm run check:purchasing-page` | Essai de la page Achats (sans écran réel, sans réseau) : démo admin et opérateur, fournisseurs, FR et EN. Complété à chaque étape du module 4. |
| `npm run check:quotes-page` | Essai des devis (M2.9) sans écran réel ni réseau : démo, enregistrement, états, transformation en facture, écran FR et EN. |
| `npm run check:quotes` | Contrôle des DEVIS (module 2, M2.9), sans réseau : le serveur (bloc QUOTES de df-api/index.ts) est extrait et comparé aux règles du site (src/utils/quotes.ts). |
| `npm run check:purchasing-server` | Contrôle de la sécurité des fournisseurs, bons de commande et budgets dans le serveur df-api (module 4), sans réseau. |
| `npm run check:company-page` | Essai de l'écran des Conditions de l'entreprise (sans écran réel, sans réseau) : démo admin et opérateur, FR et EN. |
| `npm run check:finance` | Contrôle des règles de l'onglet Finances (sans réseau). Lancer : npm run check:finance |
| `npm run check:finance-stats` | Contrôle des chiffres financiers (sans réseau). Lancer : npm run check:finance-stats |
| `npm run check:vercel-ignore` | Contrôle du réglage « ignorer les commits de texte » de Vercel (vercel.json, clé ignoreCommand), sans réseau : la VRAIE commande est jouée dans de vrais dépôts git temporaires. |
| `npm run check:seller-role` | Contrôle du VRAI rôle Vendeur (C10) : « seller » ne voit que la Caisse, en plein écran, et le serveur ne lui répond que sur ses routes. |
| `npm run check:pos-seller` | Contrôle de la Caisse du vendeur (C8, côté site), sans réseau : règles pures, comparaison avec le serveur (bloc POS de df-api), appels au serveur avec une fausse réponse, |
| `npm run check:pos-server` | Contrôle du serveur de la Caisse (C8) : le VRAI code du bloc POS et des routes pos-* de df-api est extrait et joué avec une fausse base (aucun réseau). |
| `npm run check:returns-sql` | Contrôle de la migration SQL « retours avec raison, produit abîmé, limites du vendeur, échange » : lecture du fichier, sans réseau. |
| `npm run check:pos-sql` | Contrôle de la migration SQL de la Caisse (C8, base de données) : lecture du fichier, sans réseau. Les essais « en vrai » (vente, doublon, refus, retour, annulation) ont été joués |
| `npm run check:pos-page` | Essai de la page Caisse (C2, puis C3 pour le menu), sans écran réel ni réseau : démo admin, FR et EN, vente par le magasin, retour en arrière, rôles. |
| `npm run check:seed-products` | Contrôle du fichier supabase/seed_products.sql (produits d'exemple pour la Caisse) : chaque produit passe les VRAIES règles du site (stock.ts) et de la caisse (pos.ts), le stock de départ se calcule, les alertes sont voulues, et le SQL ne fait que des insertions sûres à relancer. |
| `npm run check:pos-layout` | Contrôle de la MISE EN PAGE de la Caisse sur grand écran (capture du 29/11) : le ticket défile et garde « Encaisser » visible, la recherche reste en haut sous la barre, la pastille remplace l'icône « image cassée ». |
| `npm run check:pos-day-chip` | Contrôle de la pastille « Aujourd'hui · N ventes · X Ar » (C11.5) : règles (net des retours, annulées non comptées, jamais de marge), texte FR/EN, rendu, câblage dans les deux écrans. Lancer : npm run check:pos-day-chip |
| `npm run check:pos-undo` | Contrôle de « Annuler cette vente » en un toucher (C11.1) : règle des 10 minutes, ventes déjà annulées ou retournées, crédit, horloge fausse, câblage (page du responsable seulement). Lancer : npm run check:pos-undo |
| `npm run check:pos-cash` | Contrôle du paiement en ESPÈCES de la Caisse : les vraies coupures de l'Ariary qui s'additionnent, le « reçu » et le « à rendre » seulement. Reprend les exemples de BTK. |
| `npm run check:routine` | Contrôle : routine des produits (rythme propre à chaque produit). Lancer : npm run check:routine |
| `npm run check:money-input` | Contrôle : champ de montant avec espacement des milliers. Lancer : npm run check:money-input |
| `npm run check:stock-transfer` | Contrôle : transfert entre stockages (dépôt → stockage qui vend). Lancer : npm run check:stock-transfer |
| `npm run check:stock-link` | Contrôle : stockages reliés dans les Graphiques (un seul résultat, sans doublons). Lancer : npm run check:stock-link |
| `npm run check:pos-calc` | Contrôle de la calculatrice de la Caisse : résultat EN DIRECT (sans « = »), un seul champ fusionné (plus de ligne vide), historique EFFACÉ après 1 h (règles + magasin avec horloge et minuterie simulées). |
| `npm run check:pos-calc-keys` | Calculatrice de la Caisse : touches du clavier d'ordinateur (chiffres, opérations, Entrée, Retour arrière). Lancer : npm run check:pos-calc-keys |
| `npm run check:space-delete` | Contrôle de la suppression d'un stockage AVEC ses produits (route stock-space-delete) : le VRAI code de df-api est extrait et joué avec une fausse base (aucun réseau). |
| `npm run check:stock-plan-server` | Contrôle du serveur du plan de zones (routes pos-plan et pos-plan-save) : le VRAI code du bloc STOCKPLAN est extrait de df-api et joué avec une fausse base (aucun réseau). |
| `npm run check:zone-plan` | Contrôle du plan de zones (phase 1) : règles pures de src/utils/zonePlan.ts (grille, zones, lignes, colonnes, bloquer, supprimer, « Accueil »), sans réseau. Lancer : npm run check:zone-plan |
| `npm run check:stock-plan-sql` | Contrôle de la migration SQL des plans (table df_stock_plans et ses deux fonctions) (partie B1, base de données) : lecture du fichier, sans réseau. Les essais « en vrai » (versions, conflit, refus, droits, sauvegarde et restauration) |
| `npm run check:pos-float` | Contrôle de la calculatrice DÉPLAÇABLE (panneau flottant de la Caisse) : règles de position, rendu, câblage. Le glissement réel (souris, doigt, clavier) est dans scripts/manual/pos-float-dom.tsx (npm run test:dom:pos-float). |
| `npm run check:gestion-app` | Contrôle de l'application PLEIN ÉCRAN du gestionnaire : qui entre, pages, sous-menus, câblage dans le site. L'essai sur navigateur réel est fait à la main (scratch). |
| `npm run check:pos-sales` | Essai de l'onglet « Ventes du jour » de la Caisse (C4), sans écran réel ni réseau : retour, annulation, clôture, rôles, retour en arrière, aides pures, FR et EN. |
| `npm run check:pos-stats` | Caisse C5 : graphiques de ventes. Les totaux des graphiques = les écritures de la caisse (ventes par jour, produits, marge). Lancer : npm run check:pos-stats |
| `npm run check:pos-settings` | Caisse C6 : réglages de la Caisse. Tous éteints au départ ; le serveur garde une copie exacte du nettoyage ; l'écran n'affiche que ce qui existe ; la Caisse suit les interrupteurs. Lancer : npm run check:pos-settings |
| `npm run check:pos-topbar` | Barre fixe du haut de la Caisse, solution B (BTK, 2026-12-05) : rangée 1 recherche + calculatrice, rangée 2 stockage / Favoris / Trier / onglets ; boutons rares hors de la barre. |
| `npm run check:pos-sort` | Contrôle du tri de la grille de la Caisse (C13 / P1) : règles pures (src/utils/posSort.ts), branchement dans searchProducts et dans PosPage. |
| `npm run check:pos-cols` | Contrôle des colonnes de la grille de la Caisse (C13 / P2) : règles pures (src/utils/posCols.ts), branchement dans PosPage, classes Tailwind réellement fabriquées. |
| `npm run check:pos-best` | Contrôle du « plus vendu » de la Caisse (C13 / P3) : règles pures (src/utils/posBest.ts), tri « Plus vendus », badge sur la carte, branchement dans PosPage. |
| `npm run check:pos-fuzzy` | Contrôle de la recherche qui pardonne les fautes (C11.4) : règles pures (src/utils/posFuzzy.ts), place dans searchProducts, sécurité de « Entrée », vitesse. |
| `npm run check:pos-receipt` | Caisse C9 : ticket de vente imprimable. Règles pures (texte 58 mm / A6, HTML échappé), branchement dans la Caisse, réglage « Ticket » éteint au départ. Lancer : npm run check:pos-receipt |
| `npm run check:pos-pay` | Caisse C9 : moyens de paiement (espèces, mobile money, carte, mixte) et clôture par moyen. Lancer : npm run check:pos-pay |
| `npm run check:pos-discount` | Caisse C9 : remises (en Ar ou en %), plafond, arrondi à 50 Ar, retours au prorata. L'argent ne se perd jamais. Lancer : npm run check:pos-discount |
| `npm run check:pos-credit` | Caisse C9-crédit : vente à crédit liée à un client, HORS LIGNE. La dette se lit dans les écritures déjà synchronisées ; l'argent ne se perd jamais. Lancer : npm run check:pos-credit |
| `npm run check:pos-repeat` | Contrôle C11.2 : reconstruire une vente avec le catalogue et le stock actuels, sans encaisser. |
| `npm run check:pos-hold` | Contrôle C11.3 : appui court/long, mouvement, deux doigts, clavier et branchement des deux Caisses. |
| `npm run check:pos-count` | Contrôle C11.6 : comptage des espèces, écart et stockage local sans écriture financière. |
| `npm run check:pos-offline` | Contrôle C14 : Caisse du vendeur HORS LIGNE, sans réseau réel. Règles pures (file, stock estimé, verdicts), envoi sans doublon ni perte sous coupures aléatoires |
| `npm run check:switch-account` | Contrôle « Changer de compte » (admin) : le VRAI code serveur (bloc SWITCH, route, authenticate, logout) joué avec une fausse base ; les règles du site comparées à celles du serveur ; |
| `npm run check:pos-offline-store` | Contrôle C14 (O3) : rouvrir la Caisse du Vendeur SANS réseau, sur le VRAI magasin de données, avec un faux serveur que l'on coupe. |
| `npm run check:pos` | Contrôle de la Caisse, étape C1 (règles pures `src/utils/pos.ts`), sans réseau ni écran. |
| `npm run check:stock` | Contrôle du stock (S3), sans réseau : règles du serveur (extraites du vrai fichier df-api), calculs, store en démo, démo cohérente, rendu FR/EN. |
| `npm run check:phase4` | Contrôle de la phase 4 (objectifs, alertes, prévision, export, rapport), sans réseau. Lancer : npm run check:phase4 |
| `npm run check:phase2` | Contrôle final de la phase 2 (finances), sans réseau. Lancer : npm run check:phase2 |
| `npm run check:finance-page` | Essai de l'onglet Finances (sans écran, sans réseau) : démo admin, ajout / modification / suppression, rendu FR et EN. |
| `npm run check:page` | Essai de rendu de la page Statistiques (sans écran) : démo admin, 4 périodes × 2 langues, aucune erreur ni « NaN ». |
| `npm run check:chart-scale` | Contrôle des calculs des graphiques (sans écran). Lancer : npm run check:chart-scale |
| `npm run check:charts` | Contrôle des graphiques : aucun ne doit casser (ni « NaN ») avec 0, 1 ou 365 données. |
| `npm run check:stats` | Contrôle des calculs de la page Statistiques (sans écran, sans serveur). |
| `npm run check:all` | (plusieurs contrôles) |
| `npm run check:site-config` | Contrôle « comptes du site à un seul endroit » (2026-11-19) : site.config.json est valide, le fichier du serveur en est la copie exacte, |
| `npm run check:setup-sql` | (plusieurs contrôles) |
| `npm run check:copy-project` | (plusieurs contrôles) |
| `npm run check:deploy-server` | (plusieurs contrôles) |
| `npm run check:no-old-account` | (plusieurs contrôles) |
| `npm run check:demo-stats` | Contrôle : les chiffres et graphiques des statistiques sont pleins avec les données de démonstration. |
| `npm run check:client-price` | Contrôle du prix client (sans écran, sans serveur). |
| `npm run check:deadlines` | Contrôle de la date limite et de la priorité (M6.1). Lancer : npm run check:deadlines |
| `npm run check:team-lead` | Contrôle du Chef d'équipe (M7.1 d) : équipe, droit de décision, décision sur une session (site = serveur), protections du serveur. Lancer : npm run check:team-lead |
| `npm run check:lazy-retry` | Contrôle : page chargée à la demande qui arrive vide (iPhone) -> une nouvelle tentative, puis erreur de fichier reconnue (rechargement unique). |
| `npm run check:audit` | Contrôle du journal d'audit (M7.2) : règles du site, copie serveur identique, protections du serveur, migration. Lancer : npm run check:audit |
| `npm run check:login-guard` | Contrôle M16.3 : blocage après trop d'essais. Règles, copie serveur identique, série d'essais simulée, panne = on laisse passer. |
| `npm run check:totp` | Contrôle M16.4 (partie règles) : TOTP contre les vecteurs officiels RFC 6238, secours, copie serveur. Le branchement serveur est contrôlé plus bas (ajouté avec le bloc). |
| `npm run check:ui-fixes` | Contrôle des corrections du 2026-10-26 : commentaires visibles dans l'actualité, profil cliquable avec « Message », un seul œil sur les mots de passe, vacation à l'inscription, messagerie sans emoji. |
| `npm run check:chat-keyboard` | (voir `scripts/check-chat-keyboard.ts`) |
| `npm run check:chat-scroll` | Messagerie : la page ne bouge pas au bout d'une liste, et le champ de message est à 40 px (BTK, 2026-11-05). |
| `npm run check:reminders` | M25 : règles des rappels (types, rôles, séries conseillées, heures, compte à rebours, répétition, reporter) + copie serveur identique. |
| `npm run check:admin-decide` | Contrôle : le responsable valide ou refuse une session par le SERVEUR (post-decide), une décision à la fois ; le mot facultatif est accepté et nettoyé. |
| `npm run check:decide-fast` | Contrôle : valider ou refuser une mission s'affiche TOUT DE SUITE, le serveur décide en arrière-plan, et tout revient comme avant s'il refuse ou si le réseau tombe. |
| `npm run check:message-links` | Contrôle M16.6 : numéros malgaches, liens WhatsApp et SMS, aucune injection, aucun appel réseau. |
| `npm run check:export` | Contrôle M16.5 : validation du fichier d'export, copie serveur identique, route backup-import (admin, jamais d'écrasement), écrans. |
| `npm run check:chat-about` | Messagerie : discussions épinglées, appui long (épingler / cacher) et fiche « À propos » (clic sur le rond de profil). Règles pures + câblage de l'écran. |
| `npm run check:settings-icons` | Réglages : chaque carte a une petite icône devant son titre (même style partout). |
| `npm run check:header-profile` | Profil dans l'en-tête : pastille pour tous les rôles, formulaire avec statut, mot de passe et vue opérateur (responsable). |
| `npm run check:header-search` | En-tête sans bouclier, recherche « Rechercher… » avec loupe et croix ; « Signaler un problème » dans le Journal des erreurs. |
| `npm run check:restore-once` | Réglages : la remise à zéro du site n'apparaît que dans l'onglet Données (et non dans chaque onglet). |
| `npm run check:composer-min` | Actualités : le formulaire de publication est réduit tant que personne ne veut publier. |
| `npm run check:treasury` | Trésorerie du Comptable : argent reçu et dépenses, JAMAIS de salaires ni de paie. |
| `npm run check:cash-void` | Contrôle des paiements annulés (Module 23, M23.3a) : la paire « paiement + correction » s'annule partout, et les écrans de chiffres lisent la caisse « nette ». |
| `npm run check:treasury-charts` | Graphiques de la Trésorerie : calculs purs, jamais de salaires ; et calendrier d'un employé au style du global. |
| `npm run check:graphs` | Page « Graphiques » (responsable) : tous les graphiques sur une seule page, 23 cartes, filtres clairs, une période pour toutes. |
| `npm run check:work-types` | Types de travail, modes de paie et modèles d'entreprise (module 26, M26.2) : règles pures, sans réseau. Cas normaux ET cas piégés. |
| `npm run check:work-stock` | Lien facultatif travail validé -> stock (E8). Lancer : npm run check:work-stock |
| `npm run check:work-type-edit` | E8 : changer le lien avec le stock d'un type de travail déjà créé. Seul le lien change ; le reste du type et les autres types ne bougent pas. Lancer : npm run check:work-type-edit |
| `npm run check:my-day` | « Envoyer ma journée » : règles pures de l'écran de l'employé (E5b). Lancer : npm run check:my-day |
| `npm run check:emp-tracking` | Contrôle E9 (fiche de suivi par employé) et reste de E3 (mot « Présent » ou « Objectif atteint » selon le type de paie). Règles pures + câblage des écrans. |
| `npm run check:start-assistant` | Assistant de départ : règles pures (E6). Lancer : npm run check:start-assistant |
| `npm run check:payroll-modes` | Paie selon le mode (module 26, M26.4) : le serveur (bloc DECIDE de df-api) et le site (postPay.ts / postDecision.ts) donnent EXACTEMENT les mêmes montants sur des milliers de cas, |
| `npm run check:sheet-batch` | M27.5 : « Tout valider » une feuille saisie par un chef d'équipe. |
| `npm run check:month-grid` | M27.10 : grille de présence du mois. |
| `npm run check:work-summary` | Résumé avant d'enregistrer la feuille du jour : mêmes chiffres que ceux que le serveur inscrira à la validation. |
| `npm run check:work-closed` | Saisie sur une période de paie clôturée : refusée par le serveur (et l'annulation voit aussi les périodes « payées »). |
| `npm run check:work-entry` | Feuille du jour (module 26, M26.5a) : le site (workEntry.ts) et le serveur (bloc WORKENTRY de df-api) donnent EXACTEMENT les mêmes résultats sur des milliers de feuilles ; |
| `npm run check:work-sheet-page` | Feuille du jour (module 26, M26.5e) : la page est branchée partout, cachée tant que le module n'est pas ouvert, et ses textes sont complets. Lancer : npm run check:work-sheet-page |
| `npm run check:custom-work-types` | « Créer mon type de travail » (module 26, M26.6b) : le site et le serveur donnent les mêmes résultats ; un type faux est refusé ; le Chef d'équipe reçoit le modèle d'entreprise mais jamais les tarifs. Lancer : npm run check:custom-work-types |
| `npm run check:entry-only` | Employé « suivi par saisie seulement » (module 26, M26.7) : jamais de connexion, jamais « en ligne », présent dans les listes. Lancer : npm run check:entry-only |
| `npm run check:work-checks` | Contrôles du travail saisi (module 26, M26.8) : boîtes déclarées contre Stock, boîtes par heure, régularité. Lancer : npm run check:work-checks |
| `npm run check:paper-sheet` | Feuille papier imprimable et saisie groupée (module 26, M26.9). Lancer : npm run check:paper-sheet |
| `npm run check:work-words` | Anglais et vocabulaire du modèle d'entreprise (module 26, M26.10). Lancer : npm run check:work-words |
| `npm run check:page-help` | Bouton « ? » d'aide de la page (guide G2). Lancer : npm run check:page-help |
| `npm run check:task-guides` | Guides par tâche « Que veux-tu faire ? » (guide G3). Lancer : npm run check:task-guides |
| `npm run check:worksheet-shortcut` | Raccourci « Saisir la feuille du jour » (module 26) sur le Tableau de bord et la page du chef d'équipe. Lancer : npm run check:worksheet-shortcut |
| `npm run check:fixed-salary` | Salaire fixe dans la fiche de paie (T1). Lancer : npm run check:fixed-salary |
| `npm run check:work-cancel` | Annuler une ligne de la feuille du jour (point faible T2). Lancer : npm run check:work-cancel |
| `npm run check:give-account` | Donner un compte à un employé « saisie seulement » (T3). Lancer : npm run check:give-account |
| `npm run check:graphs-page` | Essai de la page « Graphiques » dessinée pour de vrai (sans écran réel, sans réseau) : démo admin, 23 cartes, filtres, FR et EN, opérateur sans accès. |
| `npm run check:day-detail` | Détail du jour : connexions (connexion / déconnexion) et missions ; sessions côté serveur. |
| `npm run check:work-days` | Jours de travail : règle pure, copie du serveur identique, calendrier et Réglages branchés. |
| `npm run check:access-request` | Connexion hors horaires : règles d'heure de fin, copie serveur identique, routes, une demande par personne, formulaire et carte du responsable. |
| `npm run check:shift-mode` | Modes d'horaires (normal / jour / nuit / jour et nuit), nouveaux horaires, déconnexion forcée et compte à rebours. |
| `npm run check:month-level` | Niveaux de performance : missions validées du mois, noms et seuils réglables, historique, branchement des écrans. Jamais de blocage, aucune règle serveur. |
| `npm run check:notif-read` | Cloche de notifications : « lu / pas encore lu » pour TOUS les rôles, gardé sur l'appareil (aucun serveur). |
| `npm run check:no-demo` | M18.3 : le site n'a plus de mode démo (aucun bouton, aucun lien, aucun bandeau, entrée du store fermée en production). |
| `npm run check:print-format` | Contrôle des règles d'impression (A4, Times New Roman, taille normale, coupure propre), sans écran ni réseau. Lancer : npm run check:print-format |
| `npm run check:xlsx-a4` | Contrôle des fichiers Excel A4 (Times New Roman 12, un autre fichier si c'est long), sans écran ni réseau. Lancer : npm run check:xlsx-a4 |
| `npm run check:totp-page` | Contrôle M16.4 (écrans) : la carte « Sécurité en deux étapes » ne montre rien tant que le serveur n'a pas dit « oui » et ne fait aucun appel pendant l'affichage ; le mode démo n'appelle jamais le serveur. |
| `npm run check:module3` | (plusieurs contrôles) |
| `npm run check:roles` | Contrôle des rôles (M7.1) : règles du site, copie serveur identique, protections du serveur. Lancer : npm run check:roles |
| `npm run check:super` | Contrôle du « Maître de contrôle » (compte superadmin) : le serveur ne lui répond que sur ses routes, personne d'autre n'y a accès, le compte est caché et intouchable. Lancer : npm run check:super |
| `npm run check:backup-restore` | Contrôle M7.3 : restauration d'une sauvegarde (fonction SQL, route df-restore, écran). Lancer : npm run check:backup-restore |
| `npm run check:push` | Contrôle des notifications push (M6.4) : règles, chiffrement (exemple officiel RFC 8291), signature VAPID, copie serveur. Lancer : npm run check:push |
| `npm run check:push-store` | Essai des notifications côté site (store démo, carte Réglages, service worker, routes serveur), sans réseau. Lancer : npm run check:push-store |
| `npm run check:invoices-page` | Essai de l'écran Facturation côté site (store démo, sans réseau). Lancer : npm run check:invoices-page |
| `npm run check:invoice-doc` | Contrôle de la facture, de l'avoir et du reçu imprimables (M2.6). Lancer : npm run check:invoice-doc |
| `npm run check:receivables` | Contrôle des créances et relances (M2.7). Lancer : npm run check:receivables |
| `npm run check:invoice-stats` | Contrôle des chiffres de facturation dans Finances et dans le rapport (M2.8), sans réseau. Lancer : npm run check:invoice-stats |
| `npm run check:signup-setting` | Réglage « Inscriptions ouvertes / fermées » : le serveur refuse une nouvelle demande seulement si l'admin a mis `signup_open` à false. |
| `npm run check:tasks` | Contrôle de la liste de tâches d'une mission (M6.3) : règles du site et du serveur. Lancer : npm run check:tasks |
| `npm run check:tasks-store` | Essai de la liste de tâches côté site (store + écrans), sans réseau. Lancer : npm run check:tasks-store |
| `npm run check:templates-store` | Essai des modèles de mission côté site (store + écrans), sans réseau. Lancer : npm run check:templates-store |
| `npm run check:deadlines-store` | Essai de la date limite et de la priorité côté site (store + pastille + champs), sans réseau. Lancer : npm run check:deadlines-store |
| `npm run check:feed-scroll` | Actualités : la position du fil est gardée quand on change de page et rétablie au retour (pas de retour tout en haut). |
| `npm run check:shortcuts` | Raccourcis clavier de l'ordinateur (BTK, 2026-11-08) : jamais pendant l'écriture, navigateur intact, liste affichée = liste qui marche. |
| `npm run check:assistant-memory` | Mémoire de l'assistant (BTK, 2026-11-08) : comprendre « mémorise », enregistrer tel quel, relire, oublier avec confirmation, jamais de faux « C'est noté ». |
| `npm run check:assistant-actions` | Assistant : créer un rappel / événement / tâche / liste depuis une phrase (étape C1) : aperçu d'abord, confirmation ensuite, dates comprises, rien d'inventé. |
| `npm run check:assistant-publish` | Assistant : publier une annonce dans les Actualités depuis une phrase (étape C2) : aperçu d'abord, confirmation ensuite. |
| `npm run check:news-plus` | Actualités : bouton « + » (Photo / fichier, Sondage, Choix de date, « J'ai lu ») et public par personne (étape A1 + A2, BTK 2026-11-09). |
| `npm run check:poll-kinds` | Choix de date (plusieurs dates par personne) et « J'ai lu » (confirmation de lecture) : étape C3, points 5 et 6. Même moteur que le sondage. |
| `npm run check:assistant-mission` | Assistant : créer une mission depuis une phrase (étape C3, point 1) : aperçu d'abord, confirmation ensuite, rien d'inventé. |
| `npm run check:assistant-extras` | Assistant : résumé de la journée / semaine, fichier à télécharger, modèles de messages (étape C3, points 3, 2 et 4). Lecture seule. |
| `npm run check:poll` | Sondage dans les Actualités (étape C2) : règles, vue selon la personne (anonymat), copie serveur identique, routes, écran, assistant. |
| `npm run check:shop-photo` | Contrôle de la photo de la boutique : règle commune, réglage par le responsable (db), réception par le vendeur, bandeau branché dans les deux Caisses. Sans réseau. Lancer : npm run check:shop-photo |
<!-- /AUTO:checks -->

---

## 8. Problèmes rencontrés et leurs solutions

| Problème | Solution retenue |
|---|---|
| Le plan de copie (décisions de BTK, ce qui est fait, ce qui reste) n'existait que dans la conversation avec une IA : si elle s'arrêtait, tout était perdu. | `PLAN_IMPORTANT.md` le garde dans le dépôt (objectif, état, suite, reprise en 5 minutes, règles, limites) ; `README.md` et `LIRE_EN_PREMIER.md` y renvoient en tête (2026-11-19). |
| Le guide de copie (`NOUVEAU_PROJET.md`) demandait de modifier du code à la main (ligne Cloudinary) et décrivait un schéma de 18 tables, sans les migrations ni les sauvegardes. | `NOUVEAU_PROJET.md` est réécrit autour des commandes testées (`copy:project`, `setup:sql`, `admin:sql`, `deploy:server`) pour le cas « même GitHub, même Vercel, autre Supabase », avec vérifications SQL, erreurs fréquentes et retour en arrière ; `HANDOVER.md` § 0 bis donne la passation (où sont les comptes, quoi transmettre, quels secrets régénérer). Limite connue : la première copie réelle sur un nouveau Supabase n'a pas encore été faite (2026-11-19). |
| Rien ne prouvait qu'une copie ne citait plus le Supabase, le Cloudinary ou le dépôt de Nprojet. | `scripts/lib/oldAccount.mjs` liste les comptes d'origine et cherche leurs traces ; `npm run copy:project` s'arrête (rien n'est envoyé) si la copie en cite encore dans le code, les réglages ou le SQL, et liste les textes `.md` à réécrire. Garder le même Cloudinary est permis (c'est le défaut). `npm run check:no-old-account` fait la même vérification dans une copie ; dans le dépôt d'origine il ne s'applique pas (2026-11-19). |
| Envoyer le serveur sur un autre projet Supabase demandait de repérer à la main les 3 fonctions et leurs fichiers (df-api en a 3), avec le risque de viser le mauvais projet. | `SUPABASE_ACCESS_TOKEN=sbp_… npm run deploy:server -- --confirm-ref <ref>` (`scripts/deploy-server.mjs`) envoie `df-api` (avec `totp.ts` et `site-config.ts`), `df-restore` et `df-assistant` sur le projet de `site.config.json` avec la CLI Supabase (sans Docker), puis teste la route `signup-info`. Il refuse sans `--confirm-ref` égal au ref du fichier, sans token, ou si `site-config.ts` n'est pas à jour ; `--dry-run` montre sans rien envoyer. Le compte admin : `npm run admin:sql`. `npm run check:deploy-server` le vérifie sans rien envoyer (2026-11-19). |
| Copier le site dans un autre dépôt à la main laissait des comptes de l'original (risque d'écrire dans la mauvaise base) et rien ne prouvait que la copie était fidèle. | `npm run copy:project -- --repo COMPTE/NOUVEAU --supabase-ref REF` (`scripts/copy-project.mjs`) crée le nouveau dépôt en 2 commits : copie pure (même arbre git que l'original, vérifié) puis comptes seulement (`site.config.json` et `site-config.ts`). Il refuse le dépôt d'origine, DF-boosting, nova-language-coach et le Supabase d'origine ; sans `--push` il n'envoie rien ; le token est lu dans `GH_TOKEN` et n'est jamais écrit. `npm run check:copy-project` le vérifie (2026-11-19). |
| Une copie du site n'avait pas de sauvegarde (`df_backups`, `df_take_backup`, tâche de nuit : présents dans la base de Nprojet mais dans aucun fichier SQL) et ses tâches planifiées appelaient le serveur de Nprojet (adresse écrite en dur dans 4 migrations). | Migration `20261023_create_df_backups.sql` ajoutée ; les 4 migrations de tâches lisent maintenant l'adresse dans le coffre-fort (secret `df_project_url`). `npm run setup:sql` écrit `supabase/setup-complete.sql` (extensions, adresse du projet, schéma, réglages, toutes les migrations) pour un projet Supabase NEUF ; `npm run check:setup-sql` l'applique sur un vrai Postgres local et vérifie tables, sécurité de ligne, 5 tâches planifiées et sauvegarde (2026-11-19). |
| Les comptes (Supabase, Cloudinary, GitHub) étaient écrits en dur à plusieurs endroits : une copie du site écrivait dans la base de Nprojet. | `site.config.json` est le seul endroit des comptes. Le site le lit (`src/db/storeShared.ts`), le serveur lit `supabase/functions/df-api/site-config.ts` (généré par `npm run config:sync`), et la construction s'arrête avec un message clair si les réglages sont faux (`vite.config.ts`). `npm run check:site-config` le vérifie (2026-11-19). |
| Aucun contrôle automatique à l'envoi : une erreur pouvait partir sur Vercel sans que personne ne la voie. | `.github/workflows/ci.yml` lance `npm run lint`, `npm run build` et `npm run check:all` (= `scripts/run-checks.mjs`, tous les `check:*`) à chaque envoi sur `main` et chaque pull request (2026-11-19). |
| `df-api/index.ts` dépasse 7 000 lignes. | Découpage par tranches : le bloc double étape est dans `supabase/functions/df-api/totp.ts` et les règles pures de la comptabilité dans `accounting.ts` (import avec l'extension `.ts`). Pour chaque tranche : adapter le `check:*` du bloc, lancer `npm run check:all`, redéployer la fonction avec tous ses fichiers (2026-11-19 ; tranche 2 : 2026-11-20). |
| Le menu d'appui long de la messagerie recopie un message avec `dangerouslySetInnerHTML`. | `stripIds` (`src/utils/longPress.ts`) retire aussi les balises actives, les `on…=` et les `javascript:` ; `npm run check:long-press` le vérifie (2026-11-19). |
| Valider ou refuser une mission figeait l'écran un moment avant que la mission disparaisse (l'appli attendait le serveur, puis un rechargement complet de toutes les données) | `db.decidePostNow` (`src/db/store.ts`) : le nouvel état s'affiche tout de suite (`getPosts()` ajoute un affichage immédiat par-dessus la vraie liste, qui n'est jamais modifiée ni renvoyée au serveur), la décision part au serveur en arrière-plan, puis le rechargement complet se fait lui aussi en arrière-plan. Si le serveur refuse ou si le réseau tombe, la mission revient à son état d'avant et un message s'affiche. La paie et le prix client restent calculés par le serveur seulement. Utilisé par le tableau de bord admin et « Validations de mon équipe ». Ne jamais appeler `validatePost` / `rejectPost` hors mode démo : ils écrivent aussi les totaux et seraient renvoyés au serveur. Contrôle : `npm run check:decide-fast`. |
| Les fichiers Excel doivent aussi être en A4, Times New Roman 12, sans rétrécir, et un autre fichier si c'est long (règle de BTK) | Tout passe par `src/utils/xlsxA4.ts` (bibliothèque `exceljs`, chargée au clic ; `xlsx` ne sert plus qu'à lire les fichiers importés). Police Times New Roman 12 dans chaque case, page A4 à 100 % (jamais « ajuster à une page »), portrait ou paysage selon la largeur, marges normales, en-tête répété à chaque page, numéro de page. Au-delà de 500 lignes dans un fichier (`EXCEL_MAX_ROWS`), le site fait `nom-partie-1.xlsx`, `nom-partie-2.xlsx`… avec l'en-tête répété. Contrôle : `npm run check:xlsx-a4`. |
| Les PDF et les pages imprimables doivent être en A4, Times New Roman, taille normale, sans texte rétréci (règle de BTK) | Règle commune dans `src/utils/printFormat.ts` : page dessinée à 180 mm de large (marges de 15 mm), texte à 12 pt, coupure de page entre deux lignes ou deux blocs (jamais au milieu d'une ligne). Quand la machine n'a pas Times New Roman (téléphones), la police Tinos (mêmes largeurs de lettres), livrée dans `public/fonts`, la remplace. Contrôle : `npm run check:print-format`. |
| Le serveur en ligne ne change pas quand on modifie le fichier dans GitHub | Redéployer à chaque fois (§7). Comparer le fichier en ligne au dépôt avant de déployer. |
| `index.ts` du serveur trop gros pour être recopié (plus de 230 Ko) | Fichier d'une ligne qui importe le dépôt à un commit précis. Le retour en arrière est le commit précédent. |
| Le site et le serveur doivent appliquer **exactement** les mêmes règles | Le code est écrit une fois, copié dans un bloc délimité du serveur, et un contrôle compare les deux textes. |
| Un salarié ne doit jamais recevoir certaines données | Le serveur filtre à la lecture (`state`) et retire les champs privés (`stripUser`, champ `improvements` des évaluations). Un test échoue si la protection disparaît. |
| Un vieux navigateur renvoie une fiche sans un champ récent et l'efface | Le serveur garde l'ancien champ quand il n'est pas envoyé (ex. dossier `hr`). |
| Valider une mission fige la paie et le prix client, que le Chef d'équipe ne doit pas voir | Le calcul est fait **par le serveur** (bloc `DECIDE`), jamais dans le navigateur du Chef d'équipe. |
| Plusieurs sessions d'IA travaillent en même temps | Marquer l'étape « PRIS » dans `TODO_MODULES.md` avant de commencer, faire `git pull --rebase` avant chaque push. Les conflits arrivent surtout dans `TODO_MODULES.md`, `src/db/store.ts`, `src/demo/demoData.ts`, `src/utils/healthDb.ts` : garder les deux côtés. |
| Une alerte de la Santé du site sans solution écrite | `check:assistant` échoue : ajouter la phrase dans `src/utils/advice.ts` (une entrée par nom d'alerte). |
| Une fiche de la carte du site trop longue ou incomplète | `check:site-map` échoue (3 lignes de mode d'emploi, longueurs maximales, anglais sans français). |
| `HANDOVER.md` parle encore du chinois | Cette partie est périmée : se fier à ce guide et à `PROJET.md`. |
| Tests de dates faux la nuit | Lancer les contrôles avec `TZ=Indian/Antananarivo` (jour de Madagascar). |
| Quota gratuit Supabase (≈ 500 000 appels par mois) | Calculs faits dans le navigateur de l'admin, pas de nouvel appel en boucle, synchro toutes les 20 s seulement. |
| Fenêtre plein écran qui se coupe dans une page `fixed` | Toujours `createPortal(…, document.body)`. |
| Page qui défile derrière une fenêtre | Jamais `document.body.style.overflow` à la main : utiliser `useLockBodyScroll`. |
| Numéros de facture en double | Attribués par des fonctions SQL du serveur, jamais par le navigateur ; une facture émise ne se supprime pas (avoir). |
| Écrire sur GitHub | Avec `git` et le token de BTK passé à la commande seulement (jamais dans un fichier ni dans l'adresse du dépôt) ; le connecteur GitHub ne sert qu'à lire. |
| Le plan Vercel gratuit interdit l'usage commercial | Voir §9 : à régler avant de vendre. |

---

## 9. Limites connues et ce qui n'est PAS vérifié

**Pas testé par BTK sur un vrai téléphone, avec de vraies données** : la plupart des écrans récents (RH, Direction, Mes tableaux, évaluations, congés). Les contrôles automatiques passent, mais aucun ne remplace un essai à l'écran, en clair et sombre, en français et en anglais.

**À valider par un professionnel** : le bulletin de paie (CNaPS, OSTIE, IRSA) et les factures (mentions légales, TVA) : le plan lui-même demande la relecture d'un comptable.

**Validation instantanée : pas encore essayée sur un vrai téléphone.** Le test automatique (faux serveur lent, refusé, coupé) passe, mais seul un essai réel confirme que la mission disparaît sans attendre. Pendant 1 à 2 secondes, une mission « validée » à l'écran n'a pas encore sa paie ni son prix client (ils arrivent avec le rechargement). Si le serveur refuse après coup, le message d'erreur s'affiche et la mission revient « à valider ».

**Excel A4 : pas encore ouvert dans le vrai Excel ni imprimé.** Les contrôles relisent le fichier fabriqué (police, A4, marges, en-têtes, coupure en parties) mais seul un essai avec Excel ou LibreOffice, puis l'aperçu avant impression, le confirme. Si plusieurs fichiers sont faits, le navigateur peut demander d'autoriser les téléchargements multiples (une seule fois). La « Sauvegarde Excel » de beaucoup de messages donne donc plusieurs fichiers ; la vraie sauvegarde complète reste le fichier JSON. Une page imprimée plus large que l'A4 continue sur la page suivante, à la même taille.

**PDF : pas encore essayé sur un vrai téléphone ni à l'impression.** Le PDF reste une image de la page (le texte ne se sélectionne pas). Les contrôles automatiques vérifient les règles (A4, 12 pt, police, coupure de page), mais pas le rendu réel : à regarder à l'écran avec un bulletin, une facture et un rapport longs.

**Ce que le site ne fait pas (confirmé le 2026-10-24)** :
- Comptabilité (M14, code fait, **à valider par un expert-comptable**) : plan comptable minimal de 20 comptes, journal, grand livre, balance, résultat, bilan, TVA mois par mois, clôture, rapprochement et export. Limites : la TVA déductible vient d'écritures saisies à la main (les dépenses n'ont pas de champ TVA) ; le site ne garde pas « TVA déclarée » (un mois clos n'est plus signalé) ; la date limite légale de la TVA n'est pas codée.
- Missions récurrentes (M15.1, code fait) et planning des équipes (M15.2, fait) existent ; pas encore de rapport automatique, de validation à plusieurs niveaux ni de plusieurs sites.
- Import Excel ou CSV (M16.1) : clients, produits, salariés et tableaux libres, avec aperçu avant écriture. Pas encore : factures, missions, quantités de stock (à ajouter par des entrées).
- Pas de mode sans internet **pour l'instant** : c'est le module M13 (en cours, par une autre session ; règles et copie locale chiffrée déjà écrites, rien n'est branché dans les écrans).
- Double étape (2FA, M16.4) : facultative, seulement pour le responsable et le Comptable, par application d'authentification (pas de SMS, pas de clé physique). Le secret est gardé côté serveur, au même niveau que les mots de passe. Après 5 mots de passe ou codes ratés sur un compte (20 depuis une adresse), délai croissant de 1 à 30 minutes (5 minutes au plus pour le responsable), jamais définitif (M16.3). Si le responsable perd son téléphone ET ses codes de secours : une ligne SQL dans Supabase (écrite dans la migration `20261025_create_df_totp.sql`).
- Pas de plusieurs entreprises sur le même site (étude M17 proposée).
- WhatsApp et SMS (M16.6) : seulement des **liens** qui ouvrent le message de relance déjà écrit ; la personne appuie sur « envoyer ». Pas d'envoi automatique (il demande un service payant et une clé, à décider par BTK). L'adresse e-mail d'un client ouvre seulement le logiciel de mail.
- Export complet (M16.5) : le fichier contient les mots de passe chiffrés et les secrets de double étape : à garder comme un mot de passe. Un fichier importé s'ajoute aux sauvegardes (gardé 14 jours) ; le remettre en service passe par « Restaurer » avec ses protections. Les photos et fichiers ne sont pas dans le fichier (ils restent sur Cloudinary).
- Rapport mensuel : envoi automatique possible (carte « Rapport automatique », tâche planifiée `20261027_auto_report_cron.sql`) ; Excel et PDF aussi à la demande.
- Le Comptable n'a pas accès aux statistiques ni aux dépenses.
- L'historique de tarifs d'un salarié (dossier) est **informatif** : la paie utilise les tarifs globaux des réglages.
- Le Chef d'équipe ne décide pas des congés (seul le responsable).

**Avant de vendre le site** : le plan gratuit de Vercel n'autorise pas l'usage commercial (plan payant : environ 20 $ par mois), et la base payante de Supabase coûte de l'ordre de 25 $ par mois (à vérifier). Un site = une entreprise : chaque client demande donc son propre hébergement. Vérifier aussi les licences du code et des bibliothèques utilisées.

---

## 10. Feuille de route

**Reste du plan en cours** : M8.2 (essai complet par BTK), M8.3 (vitesse avec 2 ans de données), M8.4 (documents et nettoyage), M12.6 (essai de « Mes tableaux »), M11.13 (IA externe, attend la clé et l'accord de BTK).

**En cours par une autre session** : **M13 Mode hors ligne** (travailler sans connexion, tout part au retour du réseau) : règles `src/utils/offline.ts`, copie locale chiffrée `src/utils/offlineVault.ts`, **pas encore branchés** (service worker, file d'attente, écrans et serveur restent à faire). Voir `TODO_MODULES.md`.

**Nouveaux modules proposés** (détail et étapes dans `TODO_MODULES.md`, chacun commence par « GO Mx » de BTK ; rien n'est codé) :
- **M14 Comptabilité complète** : plan comptable malgache, journaux, écritures automatiques depuis factures, paiements, dépenses et paie, grand livre, balance, résultat, bilan, TVA collectée et déclaration, clôture, rapprochement bancaire et Mobile Money, export pour le comptable. Valider avec un expert-comptable. Accès du Comptable aux dépenses et finances à régler ici.
- **M15 Management complet** : planning des équipes, missions récurrentes, objectifs par salarié et par équipe, budget prévu contre réel, rapport envoyé automatiquement, chaîne de validation à plusieurs niveaux, plusieurs sites.
- **M16 Facilité et sécurité** : import Excel, visite guidée, blocage après trop d'essais, double vérification, export complet des données, rappels WhatsApp ou SMS (le mode sans internet est M13).
- **M17 Plusieurs entreprises sur le même site** : étude d'abord (touche toutes les tables et tous les droits).

**Décisions de BTK en attente** : accès du Comptable aux statistiques et aux dépenses ; noms envoyés ou non à l'IA externe ; « Facturé » comme total des factures émises. (Déjà faits : seuils de surveillance et marques « Ignorer / Vérifié » partagés entre appareils, serveur v27 et v28.)
