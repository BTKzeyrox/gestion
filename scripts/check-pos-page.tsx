// Essai de la page Caisse (C2, puis C3 pour le menu), sans écran réel ni réseau : démo admin, FR et EN, vente par le magasin, retour en arrière, rôles.
// Lancer : npm run check:pos-page
import React from 'react';
import { renderToString } from 'react-dom/server';
import fs from 'node:fs';

const mem: Record<string, string> = {};
const g = globalThis as any;
g.localStorage = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; }, removeItem: (k: string) => { delete mem[k]; } };
g.window = g; g.document = { hidden: false, documentElement: {}, addEventListener() {}, removeEventListener() {} };
let calls = 0; g.fetch = async () => { calls++; throw new Error('RESEAU'); };

const { db } = await import('../src/db/store');
const { AppProvider } = await import('../src/context/AppContext');
const { PosPage } = await import('../src/views/admin/PosPage');
const S = await import('../src/utils/stock');
const P = await import('../src/utils/pos');
type Cart = import('../src/utils/pos').Cart;
const { todayMada } = await import('../src/utils/stats');

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const bad = (html: string) => /NaN|Infinity|undefined|\[object|\bnull\b/.test(html);
const view = (lang: 'fr' | 'en') => { mem.delta_lang = lang; return renderToString(<AppProvider><PosPage /></AppProvider>).replace(/<!-- -->/g, ''); };

// ---------- 1) Rendu FR et EN ----------
db.enterDemo('admin');
const fr = view('fr'), en = view('en');
ok(fr.length > 1500 && !bad(fr) && !bad(en), 'démo admin : la page Caisse s\'affiche en FR et EN sans NaN ni undefined');
ok(fr.includes('Caisse') && fr.includes('Nom ou code du produit') && fr.includes('Le ticket est vide') && fr.includes('Encaisser') && fr.includes('Annuler la vente en cours'), 'FR : titre, recherche, ticket vide, boutons Encaisser et Annuler');
ok(en.includes('Cash register') && en.includes('Product name or code') && en.includes('The ticket is empty') && en.includes('Charge') && en.includes('Cancel current sale'), 'EN : mêmes éléments en anglais');
ok(!/Nom du produit|Le ticket est vide|Encaisser|Annuler la vente/.test(en), 'EN : aucun libellé français');
ok(!/Cash register|Product name|The ticket is empty/.test(fr), 'FR : aucun libellé anglais');
const names = db.getProducts().map(p => p.name);
ok(names.length >= 5 && names.every(x => fr.includes(x.replace(/&/g, '&amp;').replace(/'/g, '&#x27;'))), 'tous les produits de la démo sont proposés (recherche vide = tous)');
ok((fr.match(/data-pos-product=/g) || []).length === names.length, 'une carte par produit');
ok(fr.includes('autofocus') || fr.includes('autoFocus') || /<input[^>]*aria-label="Chercher un produit par nom ou par code"/.test(fr), 'la recherche est le premier champ de la page');
ok((fr.match(/min-h-\[44px\]/g) || []).length + (fr.match(/min-h-\[56px\]/g) || []).length >= 3, 'cibles tactiles de 44 px minimum');
ok(fr.includes('data-pos-total') && fr.includes('0 Ar'), 'total affiché à 0 Ar quand le ticket est vide');

// ---------- 2) Vente par le magasin ----------
db.enterDemo('admin');
const today = todayMada();
const qty0 = S.quantities(db.getProducts(), db.getStockMoves());
const sellable = db.getProducts().filter(p => p.sell_price_ar > 0 && (qty0.get(p.id) || 0) >= 5);
ok(sellable.length >= 2, `démo : au moins 2 produits vendables (${sellable.length})`);
const [a, b] = sellable;
const cart: Cart = [{ product_id: a.id, qty: 2 }, { product_id: b.id, qty: 1 }];
const total = a.sell_price_ar * 2 + b.sell_price_ar;
const moves0 = db.getStockMoves().length, cash0 = db.getCash().length;
const r = db.sellCart(cart, total + 500);
ok(r.success && r.sale?.total === total && r.sale?.change === 500 && r.sale?.count === 3, 'vente en espèces : total exact, 500 Ar à rendre, 3 articles');
ok(r.success && r.sale!.no === `V-${today.replace(/-/g, '')}-001`, 'premier numéro du jour : V-AAAAMMJJ-001');
ok(db.getStockMoves().length === moves0 + 2 && db.getCash().length === cash0 + 1, 'écrit 2 mouvements de stock et UNE entrée d\'argent');
const qty1 = S.quantities(db.getProducts(), db.getStockMoves());
ok(qty1.get(a.id) === (qty0.get(a.id) || 0) - 2 && qty1.get(b.id) === (qty0.get(b.id) || 0) - 1, 'le stock baisse tout seul (calculé avec les mouvements)');
const ce = db.getCash()[0];
ok(ce.kind === 'in' && ce.category === 'Ventes' && ce.amount_ar === total && ce.date === today && P.parseSaleNote(ce.note)?.no === r.sale!.no, 'entrée d\'argent : catégorie « Ventes », montant = total, numéro dans la note');
ok(db.getStockMoves().slice(0, 2).every(m => m.type === 'out' && P.parseSaleNote(m.note)?.no === r.sale!.no && (P.parseSaleNote(m.note)?.price || 0) > 0), 'mouvements : sorties avec numéro et prix du jour dans la note');
const r2 = db.sellCart([{ product_id: a.id, qty: 1 }], a.sell_price_ar);
ok(r2.success && r2.sale!.no === `V-${today.replace(/-/g, '')}-002`, 'deuxième vente du jour : numéro 002');
ok(P.listSales(db.getStockMoves()).length === 2 && P.dayClosing(db.getCash(), today).sales === 2 && P.dayClosing(db.getCash(), today).total === total + a.sell_price_ar, 'ventes reconstruites (2) et clôture du jour juste');
const html = view('fr');
ok(!bad(html) && html.includes('data-pos-product'), 'la page s\'affiche encore après des ventes');

// ---------- 3) Refus : rien n'est écrit ----------
const m1 = db.getStockMoves().length, c1 = db.getCash().length;
const q = S.quantities(db.getProducts(), db.getStockMoves()).get(a.id) || 0;
const tooMuch = db.sellCart([{ product_id: a.id, qty: q + 1 }], 99999999);
ok(!tooMuch.success && tooMuch.error === 'stock' && tooMuch.ids?.[0] === a.id, 'vente au-dessus du stock refusée (error stock, produit cité)');
ok(db.sellCart(cart, total - 1).error === 'short' && db.sellCart(cart, 'abc').error === 'received' && db.sellCart([], 100).error === 'empty', 'reçu trop petit, illisible, ticket vide : refusés');
ok(db.sellCart([{ product_id: 'inconnu', qty: 1 }], 100).error === 'product', 'produit inconnu refusé');
ok(db.getStockMoves().length === m1 && db.getCash().length === c1, 'après tous ces refus : aucun mouvement ni argent écrit');
// Retour en arrière si l'argent est refusé au milieu d'une vente
const realAddCash = (db as any).addCash;
(db as any).addCash = () => ({ success: false, error: 'amount' });
const rb = db.sellCart(cart, total);
(db as any).addCash = realAddCash;
ok(!rb.success && rb.error === 'amount', 'argent refusé en cours de vente : la vente échoue');
ok(db.getStockMoves().length === m1 && db.getCash().length === c1 && S.quantities(db.getProducts(), db.getStockMoves()).get(a.id) === q, 'retour en arrière : le stock n\'a pas bougé, aucune écriture à moitié');
// Double toucher
const lock = P.createSaleLock();
let sold = 0; for (let i = 0; i < 3; i++) if (lock.take()) { sold++; }
ok(sold === 1, 'double toucher : une seule vente part');

// ---------- 4) Rôles ----------
db.enterDemo('employee');
const emp = db.sellCart([{ product_id: a.id, qty: 1 }], 100000);
ok(!emp.success && emp.error === 'admin', 'un opérateur ne peut pas vendre (error admin)');
const { viewAllowedFor } = await import('../src/utils/roles');
ok(!viewAllowedFor('accountant', 'pos') && !viewAllowedFor('team_lead', 'pos') && viewAllowedFor('admin', 'pos'), 'la page Caisse n\'est ouverte qu\'au responsable (pas au Comptable ni au Chef d\'équipe)');

// ---------- 5) Un seul stockage à la fois ----------
db.enterDemo('admin');
const sp = db.addStockSpace('Dépôt');
const dep = db.addProduct({ name: 'Produit du Dépôt', sell_price: 1000, storage_id: sp.id });
db.addStockMove({ product_id: dep.id!, type: 'in', qty: 5, date: todayMada() });
const two = view('fr');
ok(two.includes('aria-label="Stockage qui vend"') && two.includes('Stockage 1') && two.includes('Dépôt'), 'plusieurs stockages : le choix du stockage qui vend s\'affiche');
ok(!two.includes('Produit du Dépôt') && two.includes('Papier A4'), 'la caisse ne montre que les produits du stockage choisi (le premier au départ)');
mem.df_pos_space = sp.id as string;
const dview = view('fr');
ok(dview.includes('Produit du Dépôt') && !dview.includes('Papier A4'), 'stockage « Dépôt » choisi : seulement ses produits');
mem.df_pos_space = '';


// ---------- 6) Branchement dans le menu (C3) ----------
const { menuFor, locate } = await import('../src/utils/menuGroups');
const { HIDEABLE_MODULES, parseHidden, BOUTIQUE_KEEP } = await import('../src/utils/moduleSwitch');
const { KNOWN_VIEWS } = await import('../src/utils/health/menu');
const stockGroup = menuFor('admin').find(g => g.id === 'stock');
ok(!!stockGroup && stockGroup.tabs.map(x => x.id).join() === 'pos,storage,purchasing', 'menu du responsable : Stock = Caisse, Stockage, Achats (Caisse en premier)');
ok(menuFor('accountant').every(g => !g.tabs.some(x => x.view === 'pos')) && menuFor('team_lead').every(g => !g.tabs.some(x => x.view === 'pos')) && menuFor('employee').every(g => !g.tabs.some(x => x.view === 'pos')), 'Comptable, Chef d\'équipe et opérateur ne voient pas la Caisse');
ok(locate('admin', 'pos')?.group === 'stock' && locate('accountant', 'pos') === null, 'la vue « pos » est dans le groupe Stock (admin) et refusée au Comptable');
ok(!menuFor('admin', 'pos').some(g => g.tabs.some(x => x.view === 'pos')) && menuFor('admin', 'storage').some(g => g.tabs.some(x => x.view === 'pos')), 'le responsable peut cacher la Caisse sans toucher au Stockage');
ok(HIDEABLE_MODULES.some(m => m.id === 'pos' && m.fr === 'Caisse' && m.en === 'Cash register') && parseHidden('pos').join() === 'pos' && (BOUTIQUE_KEEP as readonly string[]).includes('pos'), 'interrupteur de modules : « Caisse » cachable, gardée par le préréglage Boutique');
ok(KNOWN_VIEWS.includes('pos'), 'Santé du site : « pos » est une page connue');
const side = fs.readFileSync('src/components/Sidebar.tsx', 'utf8');
ok(/\.\.\.\(isAdmin \|\| isSeller\(currentUser\) \|\| canManagePos\(currentUser\) \? \[\{ id: 'pos'/.test(side), 'menu latéral : « Caisse » pour l\'admin, et pour un vendeur autorisé (C8) seulement');
const app = fs.readFileSync('src/App.tsx', 'utf8');
const posAt = app.indexOf("activeView === 'pos'");
const adminPart = app.slice(app.indexOf("viewUser.role === 'admin' ? ("));
ok((app.match(/activeView === 'pos' \? \(/g) || []).length === 1 && /activeView === 'pos' \? \(\s*<OpenGestion page="caisse" \/>/.test(adminPart) && (app.match(/activeView === 'pos' && isSeller\(viewUser\)/g) || []).length === 2, 'la Caisse complète (plein écran du gestionnaire, ouverte par OpenGestion) n\'est que dans la partie admin ; le vendeur a sa propre page, gardée par isSeller (C8)');
const { loaderKey, LOADER_KEYS } = await import('../src/utils/pagePreload');
ok(loaderKey('pos', 'admin') === 'pos' && LOADER_KEYS.includes('pos'), 'préchargement : la Caisse a son fichier de page');
const { findPage } = await import('../src/utils/siteKnowledge');
const fiche = findPage('pos');
ok(!!fiche && fiche.audience === 'admin' && fiche.howto.length === 3 && fiche.rules.length >= 5, 'guide du site : fiche « Caisse » (admin, mode d\'emploi en 3 lignes, règles)');
const guide = fs.readFileSync('GUIDE_SITE.md', 'utf8');
ok(guide.includes('Caisse') && guide.includes('V-AAAAMMJJ-NNN'), 'GUIDE_SITE.md à jour avec la Caisse');


// ---------- 7) Calculatrice ----------
const { PosCalculator } = await import('../src/components/pos/PosCalculator');
mem.df_pos_space = '';
const page = view('fr'), pageEn = view('en');
ok(page.includes('data-pos-calc-toggle') && page.includes('aria-pressed="false"') && !page.includes('data-pos-calc-panel'), 'calculatrice : un bouton pour l\'afficher, masquée au départ (la page reste légère)');
ok(page.includes('Calculatrice') && pageEn.includes('Calculator') && !/Calculatrice/.test(pageEn), 'calculatrice : bouton en FR et en EN');
const tFr = (fr: string, _en: string) => fr, tEn = (_fr: string, en: string) => en;
const cs = P.calcPress(P.calcPress(P.calcPress(P.calcPress(P.calcInitial(), '2'), '5'), '0'), '0');
const calcFr = renderToString(<PosCalculator state={cs} onChange={() => {}} onUse={() => {}} t={tFr} />).replace(/<!-- -->/g, '');
const calcEn = renderToString(<PosCalculator state={P.calcInitial()} onChange={() => {}} t={tEn} />).replace(/<!-- -->/g, '');
ok(!bad(calcFr) && !bad(calcEn) && (calcFr.match(/<button/g) || []).length === 22, 'calculatrice : 20 touches (dont 00) + « Utiliser ce résultat » + « Historique », sans NaN ni undefined');
ok((calcEn.match(/<button/g) || []).length === 21 && !calcEn.includes('Utiliser'), 'calculatrice : 20 touches + « History », sans fenêtre de paiement pas de bouton « Utiliser »');
ok(calcFr.includes('data-pos-calc-display') && /2\u202f500/.test(calcFr.replace(/<[^>]+>/g, '')) && /Utiliser ce résultat \(2.500 Ar\)/.test(calcFr), 'calculatrice : l\'affichage montre 2500 et le bouton « Utiliser » propose 2 500 Ar');
ok(!/Calculatrice|Effacer|Pourcentage|Virgule/.test(calcEn) && /Calculator|Clear all|Percent|Decimal comma/.test(calcEn), 'calculatrice : textes anglais seulement en EN');
ok(calcFr.split('min-h-[54px]').length - 1 >= 20, 'calculatrice : touches de 54 px (téléphone)');
const errHtml = renderToString(<PosCalculator state={P.calcPress(P.calcPress(P.calcPress(P.calcPress(P.calcInitial(), '5'), '÷'), '0'), '=')} onChange={() => {}} onUse={() => {}} t={tFr} />);
ok(errHtml.includes('Erreur') && /<button[^>]*disabled[^>]*>Utiliser/.test(errHtml.replace(/<!-- -->/g, '')), 'calculatrice : « Erreur » affichée et « Utiliser » désactivé');
const src = fs.readFileSync('src/components/pos/PosPaySheet.tsx', 'utf8');
ok(/PosCalculator/.test(src) && /setReceived\(a\)/.test(src), 'fenêtre de paiement : la calculatrice peut remplir « Reçu »');
const pageSrc = fs.readFileSync('src/views/admin/PosPage.tsx', 'utf8');
const calcFiles = ['src/utils/posCalcSession.ts', 'src/utils/posCalc.ts', 'src/utils/posCalcHistory.ts', 'src/components/pos/PosCalculator.tsx'].map(f => fs.readFileSync(f, 'utf8')).join('\n');
ok(!/useState<CalcState>/.test(pageSrc) && /calcSession\.reset\(\)/.test(pageSrc) && !/\bdb\b/.test(calcFiles.replace(/\/\/[^\n]*/g, '')), 'l\'état de la calculatrice vit hors de la page (session partagée, remise à 0 en quittant la Caisse) et ne touche jamais au stock ni à l\'argent (aucun accès à db)');

ok(calls === 0, `aucun appel réseau (${calls})`);
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
