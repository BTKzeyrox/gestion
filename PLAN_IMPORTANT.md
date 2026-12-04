# PLAN_IMPORTANT.md — Le plan de BTK pour copier le projet (à lire si une IA plante ou change)

> Ce fichier est la **mémoire du plan dans le dépôt** : il ne dépend d'aucune IA ni d'aucune conversation. Une IA qui reprend le travail lit d'abord `LIRE_EN_PREMIER.md` (règles de BTK : récap, puis attendre « GO »), puis ce fichier, puis `NOUVEAU_PROJET.md`.
> Dernière mise à jour : 2026-11-19. Propriétaire : BTK (français, mots simples, réponses courtes).

## 1. Ce que BTK veut (décisions, dans ses mots)
- **Copier le projet** dans un **nouveau dépôt, dans le même compte GitHub**.
- **Même Vercel** (le compte n'est pas un problème).
- **Autre Supabase** : son compte Supabase actuel est limité et il va encore en changer. **C'est le vrai problème : la base de données et le serveur.**
- On **reste sur Supabase** : seulement un autre *compte*. Changer de plateforme (Netlify, Firebase…) est **hors sujet pour l'instant**.
- La copie doit être **identique** à l'original ; seuls les **comptes** changent, et le dépôt doit **savoir** quels comptes changer.
- Il faut un **guide complet** pour la copie et la passation.
- Aussi : améliorer la copie du site (rendre la copie fiable et vérifiable).

## 2. Ce qui est fait (poussé sur `main`, 2026-11-19)
| # | Sujet | Où |
|---|---|---|
| 1 | CI GitHub : lint, build et tous les `check:*` à chaque envoi | `.github/workflows/ci.yml`, `npm run check:all` |
| 2 | Copie du menu du chat sécurisée | `src/utils/longPress.ts` |
| 3 | Un seul fichier pour les comptes (Supabase, Cloudinary, GitHub) ; la construction s'arrête si c'est faux | `site.config.json`, `src/utils/siteConfig.ts`, `npm run config:sync` |
| 4 | SQL complet d'une base neuve + sauvegardes qui manquaient au dépôt + tâches planifiées sans adresse de Nprojet | `npm run setup:sql`, `supabase/migrations/20261023_create_df_backups.sql` |
| 5 | Script « copier dans mon compte » : 2 commits (copie pure identique, puis comptes) | `npm run copy:project` |
| 6 | Script de déploiement du serveur (3 fonctions) avec confirmation du projet | `npm run deploy:server` |
| 7 | Contrôle « zéro trace de l'ancien compte » | `npm run check:no-old-account` |
| 8 | Guide complet de copie et de passation | `NOUVEAU_PROJET.md`, `HANDOVER.md` § 0 bis |
| 9 | `df-api` : découpage en cours. Tranche 1 : bloc TOTP dans `totp.ts`. Tranche 2 (2026-11-20) : règles pures de la comptabilité dans `accounting.ts` | `supabase/functions/df-api/totp.ts`, `accounting.ts` |

## 2 bis. CE DÉPÔT (`BTKzeyrox/gestion`) est la copie n° 1 de Nprojet (2026-11-19)
Les textes `.md` ci-dessous parlent encore de Nprojet : c'est voulu (copie identique, **seuls les comptes changent**, décision de BTK). Les comptes de ce dépôt : `site.config.json` (Supabase `blvuwirzmtmlehafnvew`, même Cloudinary que Nprojet, dépôt `BTKzeyrox/gestion`).
- **Décisions de BTK** : base **vide** (aucune donnée de Nprojet) ; un seul compte admin, pseudo `admin`, mot de passe donné par BTK dans le chat (**à changer à la première connexion** ; jamais écrit dans le dépôt) ; même GitHub, même Vercel, autre Supabase.
- **Fait** : dépôt créé (2 commits : copie pure, puis comptes) ; `supabase/setup-complete.sql` généré (`npm run setup:sql`) et lancé par BTK dans le SQL Editor du nouveau Supabase (la 5e tâche planifiée est apparue) ; SQL du compte admin donné à BTK.
- **Reste** : (a) vérifier la base (44 tables avec RLS, 5 tâches dans `cron.job`, secret `df_project_url` = adresse du nouveau projet) ; (b) lancer le SQL du compte admin (`npm run admin:sql` le refait) ; (c) secrets Cloudinary / Resend dans le coffre-fort (`NOUVEAU_PROJET.md` § 2) ; (d) envoyer le serveur : `SUPABASE_ACCESS_TOKEN=sbp_… npm run deploy:server -- --confirm-ref blvuwirzmtmlehafnvew` (3 fonctions, tous les fichiers de `df-api`) ; (e) projet Vercel relié à `BTKzeyrox/gestion` (Vite, aucune variable) ; (f) contrôle final (`NOUVEAU_PROJET.md` § 7). Cocher ici ce qui est fait.
- **Limite** : l'IA de la session n'a pas accès au Supabase `blvuwirzmtmlehafnvew` (autre compte, réseau bloqué) : le SQL se lance à la main dans le SQL Editor. Ne jamais mettre une clé `sb_secret_…` ou `sbp_…` dans le dépôt ; la régénérer après usage.

## 2 ter. Mise à niveau de cette copie sur Nprojet (2026-11-21, dernière mise à niveau : Nprojet 5040b13, le 24 nov. ; décision de BTK : « tout remplacer par Nprojet »)
- Le code de `gestion` = le code de `Nprojet` au commit `817645b` (photos hors ligne, collage d'images Ctrl+V, galerie d'images, glissement « Retour », header 64 px, `accounting.ts`, chat, guides…). **Seuls les comptes restent ceux de `gestion`** : `site.config.json` et `supabase/functions/df-api/site-config.ts`.
- Les 5 commits de design propres à `gestion` (20 nov. : header au niveau du menu, charte BTK, thèmes, `PLAN_DESIGN.md`) sont **remplacés** par ceux de Nprojet. Ils restent lisibles dans l'historique git (`cccbf32` à `f2628c7`).
- Aucune migration nouvelle : la base de `gestion` n'a rien à rattraper. Le serveur de `gestion` n'a **pas** été redéployé (le découpage `accounting.ts` ne change pas le comportement) : au prochain déploiement, envoyer les 4 fichiers de `df-api` (voir `NOUVEAU_PROJET.md`, méthode B).
- ~~Règle : Nprojet reste la référence. Pour rattraper de nouveau : reprendre l'arbre de Nprojet, puis remettre les deux fichiers de comptes.~~ **Remplacée le 24/11 par la décision de BTK ci-dessous.**
- **DÉCISION DE BTK (24/11) : « A ». `gestion` GARDE ses propres changements.** Les mises à niveau sur Nprojet se font par **FUSION** (`git fetch` de Nprojet puis `git merge`, conflits résolus en gardant ce qui est propre à `gestion`), et **plus jamais par « tout remplacer »**. Propre à `gestion` et à garder : les deux fichiers de comptes, `TODO_SUIVI_PAIE.md`, le logo « Équipe » (6 images de `public/`), et les changements du suivi des employés (`TODO_SUIVI_PAIE.md` § 3 : E3, E4, puis E5 à E9). Un changement de serveur ne se déploie qu'avec le code du même commit (méthode B de `NOUVEAU_PROJET.md`).

## 3. Ce qui reste à faire (dans l'ordre)
1. **Première vraie copie** (jamais faite : tout a été testé en local seulement). Il faut de BTK : le nom du nouveau dépôt (`BTKzeyrox/<nom>`), le **ref du nouveau projet Supabase** (pg_cron et pg_net activés), un token GitHub avec `repo` + `workflow`, un token Supabase `sbp_…`, le choix Cloudinary (même ou autre), et le pseudo / nom / mot de passe de l'admin. Puis suivre `NOUVEAU_PROJET.md` étape par étape, **avec un essai à blanc d'abord** (`copy:project` sans `--push`, `deploy:server --dry-run`).
2. **Corriger `NOUVEAU_PROJET.md`** avec tout ce qui coince à la première copie (et le dire à BTK).
3. **Réécrire dans la copie** les textes `.md` qui citent encore Nprojet (liste donnée par `copy:project`).
4. Poursuivre le **découpage de `df-api`** (7 000 lignes), une tranche à la fois : sortir un bloc, adapter son `check:*`, `npm run check:all`, redéployer **tous les fichiers**.
5. À décider avec BTK (pas fait, pas demandé) : copier aussi des **données**, ou changer de plateforme un jour.

## 4. Comment reprendre sans l'IA précédente (5 minutes)
```bash
git clone https://github.com/BTKzeyrox/Nprojet.git && cd Nprojet && npm ci
git log --oneline -15        # ce qui a été fait, du plus récent au plus ancien
npm run check:all            # tout doit être vert (≈ 3 minutes)
npm run copy:project -- --help
```
Puis lire dans l'ordre : `LIRE_EN_PREMIER.md` → `GUIDE_SITE.md` → ce fichier → `NOUVEAU_PROJET.md` → `HANDOVER.md`.

## 5. Règles à ne pas casser
- **Pas de code sans le mot « GO »** de BTK (un document de texte demandé clairement est permis). Récap court d'abord. Voir `LIRE_EN_PREMIER.md`.
- **Ne jamais toucher** à `DF-boosting` ni à `nova-language-coach`. Le dépôt d'origine `Nprojet` n'est jamais écrasé par une copie.
- **Aucun secret dans le dépôt** (tokens, clés, mots de passe). Les tokens se donnent dans le chat, se passent par variable d'environnement, et se **suppriment après le travail** : https://github.com/settings/tokens
- Écrire sur GitHub avec le token de BTK et `git` dans le terminal, jamais avec le connecteur. Un commit clair par sujet, `npm run build` et `npm run check:all` verts avant chaque envoi, `GUIDE_SITE.md` mis à jour dans le même commit (`npm run guide`).
- Dire honnêtement ce qui est fait, testé ou non testé.
- **Règle de BTK (24 nov.) : un plan poussé n'est pas un ordre de coder.** `Nprojet` et `gestion` ont chacun leurs changements ; on pousse seulement le plan (ce qui a changé, en mots), jamais le code de l'autre, sauf demande de BTK. Dernier commit de Nprojet repris dans cette copie (avant cette règle) : 5040b13.
- **Mise à niveau sur Nprojet : GARDER `TODO_SUIVI_PAIE.md`** (le TODO du suivi des employés, propre à `gestion`). Il a déjà été effacé 3 fois par des mises à niveau « tout remplacer ». Fichiers à garder en plus des comptes : `TODO_SUIVI_PAIE.md` et les fichiers de ce plan.
- **Mise à niveau sur Nprojet : GARDER aussi `TODO_CAISSE.md`** (le plan de la page Caisse, propre à `gestion`, écrit le 29/11) **et les 6 icônes du logo Équipe dans `public/`** (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `favicon-32.png`, `favicon.svg`) : la mise à niveau du 24/11 (`d5b2937`) les avait remplacées par celles de Nprojet et la webapp installée avait retrouvé l'ancien logo (corrigé le 29/11).

## 6. Limites connues (honnêteté)
- La copie réelle sur un nouveau Supabase n'a **pas** été essayée : seuls les contrôles locaux existent (`check:copy-project`, `check:setup-sql`, `check:deploy-server`, `check:no-old-account`, `check:site-config`).
- Le **fuseau horaire** (UTC+3, Madagascar) est écrit à plusieurs endroits du code : un autre pays serait un vrai chantier.
- Les **données** ne sont pas copiées : la copie est vide (structure seulement).
- Le **déploiement du serveur** passe par la CLI Supabase (`supabase@3.2.0`, mode API) : non essayée sur un vrai projet.

- **Plan seulement (25 nov.), pas de code repris :** `Nprojet` a un nouveau réglage de compte « Menu du téléphone » (barre du bas ou seulement le haut, synchronisé par compte, réglage `nav_mode`, serveur v91 sur la base de Nprojet). Rien n'est codé dans `gestion` ; à faire seulement si BTK le demande.
- **Plan seulement (25 nov.), pas de code repris :** `Nprojet` a un retour visible après chaque bouton d'action (outil `fb()` dans `src/utils/actionFeedback.ts` : « Enregistré ✓ », « Copié ✓ », « Supprimé ✓ »… ; « Gardé » hors ligne ; rien d'affiché si le bouton a refusé). À reprendre ici seulement si BTK le demande.
- **Plan seulement (26 nov.), pas de code repris :** `Nprojet` a (1) un retour par glissement direct dans l'ordre d'entrée, actif dans le chat (discussion -> liste), (2) un chargement doux des images (fond qui respire puis fondu), (3) le retour des boutons d'action corrigé (« ✓ » à l'instant). À reprendre ici seulement si BTK le demande.
- **Plan seulement (26 nov.), pas de code repris :** `Nprojet` a changé le retour par glissement : la page ne bouge plus du tout ; une petite bulle à flèche (style Redmi/Android) sort du bord gauche, suit le doigt de haut en bas, grossit, change de couleur quand c'est validé, puis se referme ou rentre. Mêmes règles d'étapes qu'avant. Fichiers côté Nprojet : `src/utils/backBubble.ts`, `src/index.css` (`.df-back-bubble`), `src/App.tsx`. À ne coder ici que si BTK le demande.
- **Plan seulement (26 nov.), pas de code repris :** `Nprojet` rend le changement de page plus doux : fondu de 0,3 s (au lieu de 0,18 s) et une petite barre de chargement sous l'en-tête pendant environ 0,4 s à chaque changement de page (`LoadingBar` avec `pageKey`). Aucun clic n'est retardé. À ne coder ici que si BTK le demande.
- **Plan seulement (26 nov.), pas de code repris :** `Nprojet` : sur téléphone, le menu latéral s'ouvre maintenant du côté droit (grand écran inchangé, à gauche). Fichier côté Nprojet : `src/components/Sidebar.tsx`. À ne coder ici que si BTK le demande.
- **Plan seulement (27 nov.), pas de code repris :** `Nprojet` : sur grand écran (≥ 1024 px), les formulaires en fenêtre ne sont plus une colonne étroite : ajout d'un opérateur = sections Compte / Profil côte à côte, modification = deux colonnes, début/fin de session et nouvelle mission = deux colonnes (classe `.df-form-cols`). Téléphone inchangé. À ne coder ici que si BTK le demande.
- **Plan seulement (27 nov.), pas de code repris :** `Nprojet` : sur grand écran, ajout et modification d'un opérateur ne sont plus une fenêtre mais le contenu de la page (le formulaire remplace la liste, bouton « Retour à la liste », classe `.df-page-form`) ; et les pages/onglets (Performance, RH, Direction, Historique, Trésorerie, Comptabilité, Clients, Achats, Stockage, Réglages, Notifications, Validations) n'ont plus de limite de largeur dès 1024 px. Téléphone inchangé. À ne coder ici que si BTK le demande.
- **Plan seulement (27 nov.), pas de code repris :** `Nprojet` : sur grand écran, début de session, fin de session et nouvelle mission ne sont plus des fenêtres : ils remplacent la page (attribut `data-form-open` + classe `.df-page-form`) ; RH : congés et dossiers sur 2 colonnes très grand écran. Téléphone inchangé. À ne coder ici que si BTK le demande.
- **Plan seulement (27 nov.), pas de code repris :** `Nprojet` : sur très grand écran (≥ 1280 px), les scores de performance et les évaluations RH sont en cartes côte à côte (classe `.df-cards-2`). Téléphone inchangé. À ne coder ici que si BTK le demande.
- **Plan seulement (27 nov.), pas de code repris :** `Nprojet` : le formulaire de publication des Actualités est refait (titre clair, texte en grand, compteur, options « Visible par » / photo / sondage / épingler dans un bloc à droite sur grand écran, gros bouton Publier) et le badge bleu « Seulement : … » n'est plus affiché sur la publication (le choix reste dans le formulaire ; les règles de visibilité ne changent pas). À ne coder ici que si BTK le demande.
- **Plan seulement (27 nov.), pas de code repris :** `Nprojet` : ajout des **stories** (24 h) en haut des Actualités : rangée de ronds, lecteur plein écran, photo ou texte sur fond de couleur, liste des vues visible seulement par l'auteur et le responsable. Nouveau réglage admin « Qui peut publier » : pour les publications (personnes choisies en plus du réglage par rôle) et pour les stories (tout le monde, rôles, personnes). Côté serveur : table `df_stories` + routes `story-*` dans df-api (v92). À ne coder ici que si BTK le demande.

## Synchronisation Nprojet <-> gestion (2026-11-27)
- **Décision de BTK : les deux dépôts doivent avoir le même code et être à jour l'un comme l'autre.** Seuls restent propres à chacun : `site.config.json`, `supabase/functions/df-api/site-config.ts` et ce fichier (`PLAN_IMPORTANT.md`).
- **Repris dans gestion depuis Nprojet (code, plus seulement un plan)** : réglage « Menu du téléphone » (`nav_mode`), retour visible des boutons (`fb()`), retour par glissement et par bulle, chargement doux des images, changement de page plus doux, menu latéral à droite sur téléphone, formulaires et cartes en colonnes sur grand écran, nouveau formulaire de publication, **stories 24 h** et réglage « Qui peut publier ».
- **Repris dans Nprojet depuis gestion** : suivi des employés par type de paie (E3 présence par la feuille seule, E4 heures d'envoi et de validation, E5a/E5b envoi par l'employé et carte « Envoyer ma journée », E6 assistant de départ, E7 commission, E8 stock lié aux types de travail) et `TODO_SUIVI_PAIE.md`.
- **Méthode** : fusion à 3 voies, point de départ = Nprojet au commit `5040b13`. Un seul conflit de texte (ce fichier). Contrôles : `tsc --noEmit` et `vite build` sans erreur ; les 23 contrôles `check:*` ciblés (stories, nav-mode, boutons, images, formulaires, ma journée, assistant, stock, paie, calendrier, actualités, hors ligne, galerie) sont verts. Les 4 contrôles `clients`, `badges`, `offline-vault`, `offline-sync` échouaient déjà avant la fusion dans les deux dépôts.
- **À FAIRE AVANT DE DÉCLARER FINI (à la main par BTK, jamais fait par l'IA sans accord)** :
  - Base de **gestion** : lancer `supabase/migrations/20261127_create_df_stories.sql` (table `df_stories`), puis déployer `df-api` avec le code du même commit (méthode B de `NOUVEAU_PROJET.md`).
  - Base de **Nprojet** : le serveur doit recevoir les routes d'E5a (envoi par l'employé), E7 (commission) et E8 (stock) ; vérifier s'il y a une migration à lancer avant, puis redéployer `df-api` avec le code du même commit. Sauvegarde (`df_take_backup`) avant.
  - Avant de pousser sur `main` : essayer sur téléphone (`ESSAI_BTK.md`).

## Plan (sans code) — Feuille du jour en pleine largeur (Nprojet 2cb9ae9)
- Sur grand écran (≥ 1024 px), la page « Feuille du jour » prend toute la largeur (plus de vide sur les côtés).
- La liste des personnes passe en 2 colonnes (3 sur très grand écran) ; le bouton Enregistrer n'est plus étiré.
- Téléphone : inchangé. Rien à coder ici sans demande de BTK.

## Plan (sans code) — Page Notifications + sons au choix (Nprojet)
- Page Notifications : les filtres passent à la ligne (plus de défilement de gauche à droite, seul le vertical reste) ; notifications groupées « Aujourd'hui / Hier / Avant » ; 2 colonnes sur très grand écran.
- Sons : 4 au choix dans Réglages (Ding par défaut, Cloche, Goutte, Pop), avec écoute au toucher. Choix gardé sur chaque appareil. Aucun fichier audio.
- Rien à coder ici sans demande de BTK.

## Plan (sans code) — Guide sans carte au démarrage + écran Hors ligne en page (Nprojet)
- Guide : la carte « Voir le guide ? » ne s'ouvre plus seule (un réglage AUTO_OFFER = false). Le guide se lance seulement à la demande (bouton « ? », Réglages > Aide).
- Hors ligne (envois en attente) : fenêtre remplacée par une page plein écran ; sur grand écran « En attente » et « À revoir » côte à côte ; un résumé en phrase ; bouton « Tout renvoyer » quand le réseau est là. Bandeau « À récupérer » plus court.
- Rien à coder ici sans demande de BTK.

## Plan (sans code) — Guide et aide de page lisibles en thème sombre (Nprojet)
- Bug : en thème sombre, des règles générales repeignaient en bleu foncé les fenêtres du guide et de l'aide (texte foncé illisible).
- Correction : une règle CSS ciblée (dans les zones data-guide-ui) garde leurs couleurs fixes. Rien d'autre ne change.
- Rien à coder ici sans demande de BTK.

## Plan (sans code) — Bande sombre des publications + fenêtre de la cloche (Nprojet)
- Publications : l'en-tête n'est plus une balise « header » (le thème sombre la peignait en bande foncée). Même chose pour les colonnes de PostsGrid20.
- Cloche (grand écran) : la fenêtre des notifications s'élargit jusqu'au bord droit de l'en-tête ; filtres sans retour à la ligne.
- Rien à coder ici sans demande de BTK.

## Plan (sans code) — Header : chemin cliquable + recherche centrée (Nprojet)
- À gauche de l'en-tête (écrans ≥ 1400 px) : icône menu (replie/ouvre la barre latérale) + chemin cliquable « Gestion Pro › Entrée › Onglet » (noms pris dans le menu existant).
- La barre de recherche est centrée dans l'en-tête (≥ 1400 px). En dessous, ancienne disposition ; téléphone inchangé.
- Rien à coder ici sans demande de BTK.

## Plan (sans code) — Header : chemin visible dès 1280 px (Nprojet)
- Le chemin cliquable apparaît dès 1280 px de large (avant : 1400 px). Entre 1280 et 1399 px la recherche reste entre le chemin et les icônes ; centrée seulement à partir de 1400 px.
- Rien à coder ici sans demande de BTK.

## Plan (sans code) — Recherche centrée dès 1280 px (Nprojet)
- La barre de recherche du header est centrée dès 1280 px (250 px de large entre 1280 et 1399 px, 370 px au-dessus). Elle ne touche ni le chemin ni les icônes.
- Rien à coder ici sans demande de BTK.

## Plan (sans code) — Barres de défilement modèle C (Nprojet)
- Toutes les barres de défilement du site : fines (8 px), invisibles au repos, visibles quand la souris survole la zone (règle globale dans index.css ; « df-noscroll » reste caché). Téléphone : barre du système.
- Boutons haut/bas inchangés (modèle actuel).
- Rien à coder ici sans demande de BTK.

## Plan (sans code) — Barre de la page toujours visible (Nprojet)
- La barre de défilement de la PAGE (accueil, actualités…) reste visible en permanence (fine, grise). Les autres zones (listes, fenêtres) gardent le modèle C : visibles au survol.
- Rien à coder ici sans demande de BTK.

## Plan (sans code) — Barre de la page cachée (Nprojet)
- La barre de défilement de la PAGE est cachée (le défilement marche toujours ; les boutons haut/bas restent). Les listes et fenêtres gardent le modèle C (visible au survol).
- Rien à coder ici sans demande de BTK.

## Plan (sans code) — Compteurs dans les boutons + Enregistrer (favoris) (Nprojet b5d25ba)
- Publications : plus de ligne de compteurs au-dessus ; les nombres (J'adore, Commenter, Partager) sont dans les boutons, affichés seulement s'ils sont > 0.
- Nouveau 4e bouton « Enregistrer » (marque-page, privé) + filtre « Toutes / Enregistrées (n) » en haut des Actualités.
- Serveur : table df_post_saves (une fiche par personne, privée), routes df-api save-list / save-toggle (df-api v94).
- Prévu ensuite (pas encore fait) : partage d'une photo depuis l'extérieur vers l'appli (share target) ; l'auteur voit qui a vu / aimé / commenté / partagé.
- Rien à coder ici sans demande de BTK.

## Clavier ordinateur (Nprojet)
- Recherche de l’en-tête : flèches ↑↓ choisissent une suggestion, Entrée l’ouvre, Échap ferme.
- Formulaires : Entrée passe au champ suivant ; dans le dernier champ, elle envoie. Téléphone inchangé.
- Plan seulement : code non copié ici.

## Publication : barre d’actions (Nprojet)
- Bouton Enregistrer déplacé en haut de la publication (à côté du menu ⋯).
- J’adore / Commenter / Partager : icône + nombre seulement (nom gardé en info-bulle).
- Plan seulement : code non copié ici.

## Pages du menu (Nprojet)
- Réglages > Général > Pages du menu refait : cartes avec icône, vrai interrupteur ON/OFF, groupes repliables, recherche, message « Annuler ».
- Nouveau : une page peut être cachée seulement pour certains rôles (chef d’équipe, opérateur, comptable). Format du réglage modules.hidden : « clients,pos@employee+accountant » ; l’ancien format marche toujours ; taille max 900.
- Serveur df-api v95 (même limite 900).
- Plan seulement : code non copié ici.

## Maître de contrôle (Nprojet)
- Nouveau compte spécial « superadmin » (créé dans la base, mot de passe chiffré, jamais dans le code). Même écran de connexion : il arrive directement sur la page Contrôle.
- Page Contrôle : onglets Entreprises (créer, activer/suspendre, pages cachées par entreprise), Bugs, Santé, Activité (reprennent les pages existantes).
- Les autres comptes ne le voient pas et le serveur refuse ses routes (super-*). Table privée df_companies. Serveur df-api v96.
- Pas encore : données séparées par entreprise et comptes par entreprise (étape 2).
- Plan seulement : code non copié ici.

## Entreprises, étape 1 (Nprojet)
- Base : champ company_id (défaut c1 = Entreprise 1) + index sur 42 tables de données. Aucun changement visible : le serveur ne filtre pas encore.
- Prochaine étape : le filtre central dans le serveur (étape 2), à lancer seulement sur GO de BTK.
- Plan seulement : code non copié ici.

## Entreprises, étape 2 (Nprojet)
- Serveur : un filtre central par entreprise (chaque lecture/écriture porte company_id). Clés (company_id, id). Fonctions SQL (factures, paiements, écritures, compteurs) par entreprise. Sauvegarde avant : n° 147. Serveur df-api v99, df-restore v5.
- Sauvegarde et restauration : réservées au maître de contrôle dès qu’il y a plus d’une entreprise.
- Test d’espion fait avec une entreprise de test (supprimée ensuite) : lecture séparée, écriture et suppression sur les identifiants de l’autre sans effet.
- Pas encore prêt pour une vraie 2e entreprise : mot de passe oublié, inscription, erreurs avant connexion et les 4 tâches planifiées (rappels, récurrents, rapports, notifications) ne tiennent pas encore compte de l’entreprise (étapes 3-4).
- Plan seulement : code non copié ici.

## Multi-entreprise — étape 3 faite (Nprojet, commit 843cbfb)
Ce qui a changé (en mots) :
- Les 4 tâches automatiques (cron) tournent maintenant entreprise par entreprise.
- « Mot de passe oublié », « demande d'accès », alertes de connexion et « signaler une erreur » utilisent l'entreprise de la personne.
- Sans entreprise connue, le serveur prend « c1 » par défaut.
- Déployé sur Supabase ; login superadmin vérifié OK.
Reste : étape 4 (comptes/login par entreprise), 5 (choix d'entreprise pour Bugs/Santé/Activité), 6 (test espion final).

## Multi-entreprise — étape 4 faite (Nprojet, commit 2f5bb0a)
Ce qui a changé (en mots) :
- Page Contrôle : bouton « Créer l'admin » par entreprise. Le mot de passe est choisi au hasard et montré une seule fois.
- Entreprise suspendue : plus de connexion, et les sessions déjà ouvertes sont coupées (délai max ~15 s).
- Les pages cachées choisies dans Contrôle sont écrites dans les réglages de CETTE entreprise (ce que voient ses utilisateurs).
- Testé en vrai : entreprise de test, admin, il ne voit que lui, pages cachées, suspension. Tout nettoyé.
Reste : étape 5 (choix d'entreprise pour Bugs/Santé/Activité), étape 6 (test espion final). Inscription publique par entreprise : pas faite.

## Multi-entreprise — étape 5 faite (Nprojet, commit 080f910)
Ce qui a changé (en mots) :
- Page Contrôle : une liste « Entreprise regardée » sur Bugs, Santé et Activité. Le maître choisit l'entreprise, les données de la page changent.
- Le serveur accepte ce choix seulement pour le maître, et seulement sur les routes de lecture (état, bugs, activité, sauvegardes). Un identifiant inconnu est ignoré.
- Au changement, les données gardées sur l'écran sont vidées puis rechargées (pas de mélange).
- Testé en vrai avec une entreprise de test (0 ligne chez elle, 58 chez l'entreprise 1). Nettoyé.
Reste : étape 6 (test espion final avant d'ouvrir à une vraie 2e entreprise). Inscription publique par entreprise : pas faite.

## Multi-entreprise — étape 6 (test espion) faite (Nprojet, commit de954c4)
Ce qui a changé (en mots) :
- Test espion en vrai avec 2 entreprises de test : même identifiant de client dans les deux = 2 fiches séparées ; B ne supprime ni ne voit rien de A ; l'état de B ne contient aucune donnée de A.
- Trou trouvé et corrigé : un admin d'une entreprise pouvait changer le mot de passe ou supprimer un compte d'une autre entreprise (identifiant deviné). Maintenant : « compte introuvable » / refusé.
- Déployé. Nettoyage des données de test : à finir (voir TODO).
Reste : inscription publique par entreprise (pas faite).

## Multi-entreprise — inscription par code (Nprojet, commit c2c78bb)
Ce qui a changé (en mots) :
- Chaque entreprise a un code à 6 signes (visible dans Contrôle, avec « Copier le lien » et « Nouveau code »).
- L'écran d'inscription a un champ « Code de l'entreprise » (rempli seul si le lien contient ?code=XXXXXX) et affiche le nom de l'entreprise trouvée.
- La demande va chez l'admin de CETTE entreprise. Code inconnu = refus. Entreprise suspendue = refus. Sans code = Entreprise 1 (comme avant).
- Testé en vrai avec une entreprise de test, nettoyée.
Reste : rien d'obligatoire. Idée : changer le mot de passe superadmin.

## Multi-entreprise — inscription fermée au départ (Nprojet, commit 0e25625)
- Une nouvelle entreprise est créée avec l'inscription FERMÉE : son admin crée lui-même ses comptes (il peut ouvrir l'inscription dans Réglages si besoin).
- Entreprise 1 : l'inscription est déjà fermée (réglage actuel).
- Le code d'entreprise ne sert que si l'admin ouvre l'inscription.

## Multi-entreprise — inscription supprimée pour les autres entreprises (Nprojet, commit 3196353)
Décision de BTK : pas de lien à usage unique ; pas d'inscription du tout hors Entreprise 1.
- Le serveur refuse toute inscription vers une autre entreprise ; chaque admin crée lui-même ses comptes.
- Le champ « Code de l'entreprise » est retiré de l'écran d'inscription et de la page Contrôle.
- Entreprise 1 : l'inscription reste possible seulement si son admin l'ouvre (elle est fermée aujourd'hui).

## Bouton « Mettre à jour » recouvert par la recherche (Nprojet)
- Cause : sur écran de 1280 à 1440 px, la barre de recherche (centrée) passait par-dessus le bouton.
- Changé : le bouton est maintenant avec les icônes de droite (messages, aide, cloche). Sur téléphone étroit, seulement l'icône (le nom « Gestion Pro » ne se coupe plus).
- Vérifié en vrai avec un navigateur de test : le bouton reste cliquable à 360, 390, 768, 1100, 1280, 1440 et 1920 px.

## Pages affichées : seulement le maître de contrôle (Nprojet, commit b2b08ac)
- Retiré des Réglages de l'admin : le choix des pages (cartes, interrupteurs, « Boutique », « Tout montrer »). Il reste dans Réglages > Général seulement « Forme du menu » (menu simplifié / ancien menu, pour cet appareil).
- Le serveur refuse aussi : si un admin d'entreprise envoie un autre choix de pages, l'ancien est gardé. Testé en vrai (entreprise de test, nettoyée).
- Fichier renommé : MenuPagesCard.tsx -> MenuModeCard.tsx ; PagesPicker.tsx n'est plus utilisé que dans Contrôle.
- Note : check-boutique a 5 anciens échecs (préréglage Boutique/liste des pages), déjà présents avant ce changement.

## Contrôle des admins par le maître (Nprojet, commit 170984b)
- Nouvel onglet « Admins » dans Contrôle : liste des admins de toutes les entreprises (nom, pseudo, Bloqué / En ligne).
- Par admin : « Nouveau mot de passe » (mot de passe au hasard montré une seule fois, sessions de cet admin coupées), « Bloquer / Débloquer » (le blocage coupe la session et refuse le login ; les autres comptes ne changent pas), « Ce qu'il a fait » (60 dernières actions du journal).
- Le serveur n'accepte que de vrais admins d'entreprise (jamais le compte maître). Le mot de passe n'est jamais écrit dans le journal.
- Testé en vrai (entreprise de test, nettoyée). Note : deux actions envoyées EN MÊME TEMPS sur le même admin peuvent s'écraser ; l'écran les envoie l'une après l'autre.
- Pas encore décidé : quels réglages de l'admin passent au maître seulement (BTK n'a pas encore choisi).

## Note (2026-12-03) — Réservé au maître de contrôle (plan seulement, pas de code)
Dans Nprojet, ces choses ne sont plus chez l'admin d'entreprise, seulement chez le maître (compte superadmin) : secours et maintenance (par entreprise), sauvegardes / import / restauration, surveillance, journal des erreurs (Bugs), journal d'activité. Le serveur refuse (403) les admins. Le maître les règle depuis la page Contrôle. Ne code ceci ici que si BTK le demande.

## Note (2026-12-03) — Bugs corrigés automatiquement (plan seulement, pas de code)
Dans Nprojet, le Journal des erreurs compare chaque erreur à une liste de correctifs (`src/data/bugFixes.ts`, remplie à chaque correction). Erreur vue avant la correction = « Corrigée automatiquement » ; revue après = « Revenue après correction ». Plus besoin de cliquer « résolue ». Ne code ceci ici que si BTK le demande.

## Note (2026-12-03) — Mode fantôme du maître (plan seulement, pas de code)
Dans Nprojet, le maître de contrôle a un bouton « Accéder » par entreprise : il voit toute l'entreprise comme son admin, ses essais restent sur son écran (rien n'est envoyé, le serveur refuse toute écriture), sa visite est notée seulement dans son propre journal. Pas encore fait : l'« accès réel » (écrire pour de vrai sous un nom choisi, sans notification). Ne code ceci ici que si BTK le demande.

## Note (2026-12-03) — Accès réel et suppression d'une entreprise (plan seulement, pas de code)
Dans Nprojet : (1) le maître peut passer du mode fantôme à l'« accès réel » : il agit comme admin d'une entreprise sous un nom choisi, sans notification ni trace chez elle (sa trace est dans son propre journal) ; (2) le maître peut supprimer définitivement une entreprise depuis Contrôle (nom à retaper, jamais l'Entreprise 1). Ne code ceci ici que si BTK le demande.

## Note de plan (Nprojet, c71c610) : responsive tablette 8" et grand écran en portrait
- Changé : les mots ne sont plus coupés lettre par lettre dans les colonnes étroites ; tendance des cartes chiffres, légende du camembert, en-tête du calendrier et classements passent à la ligne.
- À savoir pour ce dépôt : si une page a le même défaut (texte étroit à 800–1080 px), vérifier le CSS global des mots et `.truncate`. Pas de code copié.

## Note de plan (Nprojet, 6bf9000) : retour d'image sans écran noir
- Changé : tout rechargement du site affiche d'abord une animation de chargement ; pendant et 5 minutes après un choix de fichier (galerie, appareil photo), le site ne se recharge pas tout seul pour les réglages du compte.
- À savoir pour ce dépôt : si le même écran noir apparaît au retour d'une image, chercher les `location.reload()` sur le retour au premier plan. Pas de code copié.

## Note de plan (Nprojet, b3d62c1) : mode fantôme en icône dans l'en-tête
- Changé : le bandeau bleu qui recouvrait l'en-tête est remplacé par une petite icône dans l'en-tête (menu : Accès réel, Revenir en fantôme, Quitter) ; en accès réel, un liseré rouge de 3 px en haut. Pas de code copié.

## Note de plan (Nprojet, 1d8ec31) : onglets des sous-menus dans l'en-tête, règle générale
- Changé : tout menu de la barre latérale qui a plusieurs onglets les montre dans l'en-tête dès 1280 px (plus de liste fixe de groupes) ; la rangée d'onglets sous l'en-tête disparaît à ce seuil et reste en dessous. Gestion garde sa liste de 4 groupes et son seuil : si un jour on veut la même règle, la reprendre sur demande de BTK. Pas de code copié.

## Note de plan (Nprojet) : carte « Forme du menu » retirée des Réglages de l'admin
- Changé : l'admin ne choisit plus entre menu simplifié et ancien menu ; le menu simplifié est le défaut. Gestion garde sa carte « Pages du menu » tant que BTK ne demande pas de la retirer. Pas de code copié.

## Note de plan (Nprojet) : espace au-dessus de l'en-tête
- Changé : dès 768 px, une bande de la couleur de la page couvre les 12 px au-dessus de l'en-tête flottant ; le contenu qui défile n'y apparaît plus. Pas de code copié.

## Note de plan (Nprojet) : menu simplifié pour tous
- Changé : plus d'ancien menu ; un vieux choix « classic » resté sur un appareil est ignoré et effacé. Gestion garde son réglage tant que BTK ne demande pas de le retirer. Pas de code copié.

## Note de plan (Nprojet) : pastilles de chiffre de la barre latérale
- Changé : pastilles rouges unies, chiffre blanc gras (contraste ≥ 4,5), au lieu de blanc sur jaune doré. Si Gestion a le même défaut, regarder `.df-sb-badge.df-sb-alert` dans `index.css`. Pas de code copié.

## Note de plan (Nprojet, ca396f2) : mode fantôme gardé après un rechargement
- Changé : le mode fantôme / accès réel du maître est noté dans la session de l'onglet et repris tout seul après un rechargement de la page ; en fantôme, plus de rechargement ni d'envoi pour les réglages du compte. Serveur v114 (pas de nouvelle ligne de journal à la reprise). Gestion n'a pas de maître de contrôle : rien à reprendre. Pas de code copié.

- Note (plan seulement) : dans Nprojet, en mode fantôme / accès réel, l assistant IA ne publie plus la nouvelle « Bienvenue » et n envoie plus la notification d accueil. Gestion n a pas de mode fantôme : rien à porter.
