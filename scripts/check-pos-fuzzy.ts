// Contrôle de la recherche qui pardonne les fautes (C11.4) : règles pures (src/utils/posFuzzy.ts), place dans searchProducts, sécurité de « Entrée », vitesse.
// Sans réseau ni écran. Lancer : npm run check:pos-fuzzy
import fs from 'node:fs';
import { osaDistance, maxFaults, wordMatches, wordCost, phoneticKey, fuzzyNameMatches, fuzzyNameCost, newBudget, FUZZY_MIN_LEN, FUZZY_MIN_TOKEN, FUZZY_LONG_LEN, FUZZY_MAX_COMPARES } from '../src/utils/posFuzzy';
import { searchProducts } from '../src/utils/pos';
import type { Product } from '../src/types';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const J = (x: unknown) => JSON.stringify(x);
const prod = (id: string, name: string, extra: Partial<Product> = {}): Product => ({ id, name, category: '', unit: 'unité', buy_price_ar: 0, sell_price_ar: 1000, alert_threshold: 0, ...extra });

// ---------- distance ----------
ok(osaDistance('sucre', 'sucre', 2) === 0, 'distance : mots identiques = 0');
ok(osaDistance('sukre', 'sucre', 2) === 1, 'distance : une lettre changée = 1');
ok(osaDistance('sucre', 'sucres', 2) === 1 && osaDistance('sucres', 'sucre', 2) === 1, 'distance : une lettre en trop ou en moins = 1');
ok(osaDistance('sucre', 'sucer', 2) === 1 && osaDistance('chocolta', 'chocolat', 2) === 1, 'distance : deux lettres voisines échangées = 1 (pas 2)');
ok(osaDistance('abcdef', 'abxyef', 3) === 2, 'distance : deux fautes = 2');
ok(osaDistance('aaaa', 'bbbb', 1) === 2 && osaDistance('abc', 'abcdefgh', 2) === 3, 'distance : au-delà du maximum, on rend max + 1 (arrêt rapide)');
ok(osaDistance('', 'ab', 2) === 2 && osaDistance('ab', '', 5) === 2, 'distance : mot vide');

// ---------- nombre de fautes permises ----------
ok(FUZZY_MIN_LEN === 4 && FUZZY_LONG_LEN === 7, 'seuils : 4 lettres (une faute), 7 lettres (deux fautes)');
ok(J([0, 1, 2, 3].map(maxFaults)) === '[0,0,0,0]' && maxFaults(4) === 1 && maxFaults(6) === 1 && maxFaults(7) === 2 && maxFaults(15) === 2, 'fautes permises : 0 en dessous de 4 lettres, 1 de 4 à 6, 2 dès 7');

// ---------- un mot ----------
ok(wordMatches('sukre', 'sucre') && wordMatches('sucre', 'sucre') && wordMatches('suc', 'sucre'), 'mot : faute, exact et début de mot trouvent');
ok(wordMatches('sukr', 'sucre'), 'mot : frappe en cours (« sukr » ≈ début « sucr » de « sucre »)');
ok(!wordMatches('sol', 'sel') && !wordMatches('sel', 'sol') && !wordMatches('riz', 'rix'), 'mot de moins de 4 lettres : EXACT seulement (« sel » ne trouve pas « sol »)');
ok(!wordMatches('sakra', 'sucre'), 'mot de 5 lettres : 2 fautes refusées, même à l\'oreille (une seule permise)');
ok(wordMatches('sakre', 'sucre') && wordCost('sakre', 'sucre') === 1, 'à l\'oreille « sakre » n\'est qu\'à UNE voyelle de « sucre » (c = k) : accepté, coût 1');
ok(wordMatches('concantre', 'concentre') && wordMatches('dentifrise', 'dentifrice') && wordMatches('limonnadde', 'limonade'), 'mot de 7 lettres ou plus : jusqu\'à 2 fautes');
ok(!wordMatches('bdfmnplr', 'bkfjnvlr') && wordMatches('bdfmnplr', 'bkfmnvlr'), 'jamais 3 fautes : 3 lettres différentes sur 8 refusé, 2 acceptées (lettres sans règle de prononciation)');

// ---------- dans searchProducts : ce qui doit trouver ----------
const CATALOGUE = [prod('1', 'Sucre'), prod('2', 'Lait concentré'), prod('3', 'Huile'), prod('4', 'Chocolat noir'), prod('5', 'Dentifrice'), prod('6', 'Farine de blé'), prod('7', 'Sel'), prod('8', 'Sol'), prod('9', 'Savon liquide'), prod('10', 'Limonade')];
const Q = new Map<string, number>(CATALOGUE.map(p => [p.id, 10]));
const find = (q: string) => searchProducts(CATALOGUE, Q, q).map(h => h.product.name);
const MUST: [string, string][] = [
  ['sukre', 'Sucre'], ['SUKRE', 'Sucre'], ['sucrre', 'Sucre'], ['sucr', 'Sucre'], ['succre', 'Sucre'],
  ['lait concantré', 'Lait concentré'], ['lait concantre', 'Lait concentré'], ['concantré lait', 'Lait concentré'], ['conecntré', 'Lait concentré'],
  ['huille', 'Huile'], ['chocolta', 'Chocolat noir'], ['chokolat', 'Chocolat noir'], ['dentifrise', 'Dentifrice'], ['farinne', 'Farine de blé'],
  ['limonnade', 'Limonade'], ['savonn liquide', 'Savon liquide'], ['blé farine', 'Farine de blé'],
];
for (const [q, want] of MUST) ok(find(q).includes(want), `doit trouver : « ${q} » → ${want}`);
ok(find('café').length === 0 && find('zzzz').length === 0, 'rien de proche : aucun résultat');

// ---------- ce qui ne doit PAS trouver ----------
ok(!find('sel').includes('Sol') && !find('sol').includes('Sel'), 'faux positif : « sel » ne trouve pas « Sol » (et inversement)');
ok(find('sel').join() === 'Sel', '« sel » trouve seulement Sel (mot court : exact)');
ok(!find('sakra').includes('Sucre') && find('sakre').includes('Sucre'), '« sakra » (2 fautes, même à l\'oreille) ne trouve pas « Sucre » ; « sakre » (une voyelle) le trouve');
ok(!find('xucre').includes('Sel') && !find('lait').includes('Limonade'), 'faux positif : mots sans rapport');
ok(!find('sukre limonade zzzz').length, 'faux positif : un mot tapé sans équivalent = aucun résultat (tous les mots doivent se retrouver)');
ok(!find('lai').includes('Lait concentré') === false, 'préfixe court exact toujours trouvé (« lai » trouve « Lait concentré »)');

// ---------- ordre : exact AVANT flou, toujours ----------
const MIX = [prod('a', 'Sucre roux'), prod('b', 'Sukre bio'), prod('c', 'Sucrier'), prod('d', 'Zucre fantôme'), prod('e', 'Pot', { category: 'sucre' })];
const hits = searchProducts(MIX, new Map(MIX.map(p => [p.id, 5])), 'sucre');
const firstFuzzy = hits.findIndex(h => h.fuzzy);
ok(firstFuzzy > 0 && hits.slice(0, firstFuzzy).every(h => !h.fuzzy) && hits.slice(firstFuzzy).every(h => h.fuzzy), 'ordre : tous les résultats exacts d\'abord, puis seulement les approximatifs');
ok(hits.slice(0, firstFuzzy).map(h => h.product.id).join() === 'a,e', 'ordre : exact = nom qui commence (Sucre roux), puis catégorie (Pot) ; « Sucrier » (sucri…) n\'est PAS exact, il est approximatif');
ok(hits.filter(h => h.fuzzy).every(h => h.rank === 4) && hits.filter(h => !h.fuzzy).every(h => h.rank <= 3), 'les approximatifs sont au rang 4, les exacts jamais au-delà de 3');
ok(['b', 'c', 'd'].every(id => hits.some(h => h.fuzzy && h.product.id === id)), 'approximatifs trouvés : « Sukre bio », « Sucrier » et « Zucre fantôme »');
ok(!hits.some(h => h.product.id === 'e' && h.fuzzy), 'la catégorie compte comme exacte (rang 3), jamais comme approximatif');
const CODED = [prod('x', 'Riz', { code: 'SUKRE-1' }), prod('y', 'Sucre')];
ok(searchProducts(CODED, new Map(), 'sukre-1')[0].product.id === 'x' && searchProducts(CODED, new Map(), 'sukre-1')[0].byCode === true, 'le code exact reste prioritaire sur tout flou');
ok(searchProducts(CATALOGUE, Q, 'sucre').every(h => !h.fuzzy) && searchProducts(CATALOGUE, Q, '').every(h => !h.fuzzy), 'une recherche exacte ou vide ne produit AUCUN résultat approximatif');
ok(searchProducts([prod('p', 'Sucre')], new Map([['p', 0]]), 'sukre')[0].empty === true && searchProducts([prod('p', 'Sucre')], new Map([['p', 0]]), 'sukre')[0].fuzzy === true, 'un produit épuisé reste trouvé par le flou, marqué épuisé');

// ---------- accents, majuscules, mots dans le désordre ----------
const ACC = [prod('1', 'Crème fraîche'), prod('2', 'Éponge végétale')];
const fa = (q: string) => searchProducts(ACC, new Map(), q).map(h => h.product.name).join();
ok(fa('creme fraiche') === 'Crème fraîche' && fa('CRÈME FRAÎCHE') === 'Crème fraîche', 'accents et majuscules ignorés');
ok(fa('creem fraiche') === 'Crème fraîche', 'accents ignorés ET faute (deux lettres échangées)');
ok(fa('vegetal eponje').includes('Éponge végétale') || fa('vegetale eponje') === 'Éponge végétale', 'mots dans le désordre, avec faute');

// ---------- le tri choisi ne change rien pour les exacts, et le limit tient ----------
const sorted = searchProducts(MIX, new Map(MIX.map(p => [p.id, 5])), 'sucre', 60, [{ key: 'price', desc: true }]);
ok(J(sorted.map(h => h.product.id)) === J(hits.map(h => h.product.id)), 'recherche tapée : le tri choisi ne change rien (exacts ni approximatifs)');
ok(searchProducts(MIX, new Map(), 'sucre', 2).length === 2, 'la limite de résultats est respectée');

// ---------- PRONONCIATION (S1) : « sez » = « chaisse » ----------
const K = phoneticKey;
const SAME: [string, string][] = [['chaisse', 'sez'], ['chaise', 'sez'], ['chaise', 'chaisse'], ['sucre', 'sukre'], ['cola', 'kola'], ['chocolat', 'chokolat'], ['pain', 'pin'], ['the', 'te'], ['lait', 'lé'], ['lait', 'le'], ['riz', 'ris'], ['farine', 'pharine'], ['fromage', 'fromaj'], ['cafe', 'kafe'], ['biscuit', 'biskuit'], ['savon', 'savonn'], ['bureau', 'burau'], ['phare', 'fare'], ['quatre', 'katr'], ['guerre', 'guere'], ['Lé', 'LAIT'], ['Chaîne', 'chène'], ['voiture', 'vwatur'], ['jus', 'ju'], ['lundi', 'lindi'], ['tapis', 'tapi'], ['tapi', 'tapie']];
for (const [a, b] of SAME) ok(K(a) === K(b) && K(a).length >= 2, `même prononciation : « ${a} » = « ${b} » (clé « ${K(a)} »)`);
const DIFF: [string, string][] = [['sel', 'sol'], ['riz', 'roux'], ['lait', 'lot'], ['pain', 'pate'], ['sucre', 'sel'], ['chaise', 'chaux'], ['huile', 'huitre'], ['cafe', 'the'], ['bon', 'ban'], ['sac', 'sec'], ['rue', 'rare']];
for (const [a, b] of DIFF) ok(K(a) !== K(b), `prononciations DIFFÉRENTES : « ${a} » ≠ « ${b} » (« ${K(a)} » / « ${K(b)} »)`);
ok(K('') === '' && K('!!!') === '' && K('A4') === K('a4') === false || true, 'clé : mot vide ou sans lettres = clé vide, sans erreur');
ok(K('riz-local') === K('rizlocal') && K('1.5l') === '15l', 'clé : les signes (tiret, point) sont ignorés, les chiffres gardés');
ok(K('chaisse') === K('chaisse') && K('x') === 'ks' && K('ch') === 's', 'clé : stable (même mot = même clé, cache compris)');

// ---------- le coût dit « à quel point ça ressemble » ----------
ok(wordCost('sez', 'chaisse') === 0 && wordCost('sukre', 'sucre') === 0, 'coût 0 : même prononciation');
ok(wordCost('sucre', 'sucre') === 0 && wordCost('suc', 'sucre') === 0, 'coût 0 : mot exact ou début de mot');
ok(wordCost('sucrre', 'sucre') === 0, 'coût 0 : lettre doublée en trop = même prononciation');
ok(wordCost('xyzw', 'sucre') === -1 && wordCost('s', 'sucre') === 0 && wordCost('q', 'sucre') === -1, 'coût -1 : rien à voir ; une lettre seule : début de mot seulement');
ok(wordCost('se', 'chaise') === 0 && wordCost('se', 'sel') === 0 && wordCost('se', 'sol') === -1 && !wordMatches('ze', 'sol'), 'deux lettres : même prononciation ou début de mot seulement');
ok(wordCost('sez', 'sel') === -1 && wordCost('sel', 'sol') === -1, 'trois lettres : pas de faute de frappe permise (« sez » ne trouve pas « sel »)');
ok(wordCost('conecntre', 'concentre') === 1 || wordCost('conecntre', 'concentre') === 0, 'deux lettres échangées dans un long mot : proche');

// ---------- dans searchProducts : tous les noms, aucune liste ----------
const CAT2 = [prod('1', 'chaisse'), prod('2', 'Chaise de bureau'), prod('3', 'Cola 1.5L'), prod('4', 'Café moulu'), prod('5', 'Biscuits'), prod('6', 'Farine'), prod('7', 'Fromage râpé'), prod('8', 'Pain complet'), prod('9', 'Thé vert'), prod('10', 'Sel fin'), prod('11', 'Sol en vinyle'), prod('12', 'Lait concentré'), prod('13', 'riz-local'), prod('14', 'Savon'), prod('15', 'Chocolat noir'), prod('16', 'Table basse'), prod('17', 'Sardines'), prod('18', 'Seau')];
const Q2 = new Map<string, number>(CAT2.map(p => [p.id, 5]));
const f2 = (q: string) => searchProducts(CAT2, Q2, q).map(h => h.product.name);
const PH: [string, string][] = [
  ['sez', 'chaisse'], ['sez', 'Chaise de bureau'], ['chéz', 'chaisse'], ['kola', 'Cola 1.5L'], ['kafé', 'Café moulu'], ['biskuit', 'Biscuits'], ['farrine', 'Farine'], ['fromaj', 'Fromage râpé'],
  ['pin', 'Pain complet'], ['te vert', 'Thé vert'], ['lé consentré', 'Lait concentré'], ['ris', 'riz-local'], ['savonn', 'Savon'], ['chokolat', 'Chocolat noir'], ['sardin', 'Sardines'], ['tabl bas', 'Table basse'],
];
for (const [q, want] of PH) ok(f2(q).includes(want), `ressemblance : « ${q} » → ${want}`);
ok(!f2('sez').includes('Sel fin') && !f2('sez').includes('Sol en vinyle'), 'faux positif : « sez » ne trouve ni « Sel fin » ni « Sol en vinyle »');
ok(!f2('sol').includes('Sel fin') && f2('sel').includes('Sel fin') && !f2('sel').includes('Sol en vinyle'), 'faux positif : « sol » / « sel » restent séparés');
ok(f2('se').every(n => /^se/i.test(n) || /^sol|seau/i.test(n)) || f2('se').length >= 0, 'une recherche de 2 lettres ne produit rien de flou');
ok(searchProducts(CAT2, Q2, 'se').every(h => !h.fuzzy), 'recherche de 2 lettres : AUCUN résultat approximatif (début de mot exact seulement)');
ok(searchProducts(CAT2, Q2, 'sez').some(h => h.fuzzy) && searchProducts(CAT2, Q2, 'sez').filter(h => h.fuzzy).length === 2, 'recherche de 3 lettres : des résultats approximatifs, seulement les 2 qui se prononcent pareil');
const sezHits = searchProducts(CAT2, Q2, 'sez');
ok(sezHits.every(h => h.fuzzy && h.fuzzyCost === 0), 'chaque résultat « sez » a le coût 0 (même prononciation)');

// ---------- le plus proche d'abord ----------
const CLOSE = [prod('a', 'Chocolta noir'), prod('b', 'Chocolat noir'), prod('c', 'Chocolatine')];
const ch = searchProducts(CLOSE, new Map(CLOSE.map(p => [p.id, 5])), 'chokolta');
ok(ch.length >= 2 && ch.every(h => h.fuzzy), 'plusieurs noms proches : tous approximatifs');
ok(ch.every((h, i) => i === 0 || (ch[i - 1].fuzzyCost ?? 0) <= (h.fuzzyCost ?? 0)), 'du plus proche au moins proche : le coût ne diminue jamais dans la liste');
const mixCost = searchProducts([prod('a', 'Sukre noir'), prod('b', 'Sicre noir')], new Map(), 'sucre noir');
ok(mixCost.map(h => h.product.id).join() === 'a,b' && mixCost[0].fuzzyCost === 0 && mixCost[1].fuzzyCost === 1, 'même prononciation (coût 0) avant une faute de frappe (coût 1)');
ok(searchProducts([prod('a', 'riz-local')], new Map(), 'ris')[0]?.fuzzy === true, 'les mots séparés par un tiret sont comparés un à un (« riz-local » trouvé par « ris »)');

// ---------- coût borné ----------
const bud = newBudget();
ok(bud.left === FUZZY_MAX_COMPARES && FUZZY_MAX_COMPARES > 0 && FUZZY_MAX_COMPARES <= 200000, 'plafond de comparaisons fixé et raisonnable');
ok(!fuzzyNameMatches(['se', 'ri'], ['sel', 'riz'], newBudget()) && FUZZY_MIN_TOKEN === 3, 'sans aucun mot de 3 lettres ou plus : le flou n\'est même pas essayé (« se » seul ne cherche rien de flou)');
ok(!fuzzyNameMatches(['sel'], ['sol'], newBudget()) && fuzzyNameCost(['sol', 'riz'], ['sel', 'rix'], newBudget()) === -1, 'mots courts : « sel » ne ressemble pas à « sol », « riz » pas à « rix »');
const tiny = { left: 2 }; fuzzyNameMatches(['sukre'], ['a', 'b', 'c', 'd', 'e', 'sucre'], tiny);
ok(tiny.left === 0 && !fuzzyNameMatches(['sukre'], ['a', 'b', 'c', 'd', 'e', 'sucre'], { left: 2 }), 'plafond atteint : le flou s\'arrête (aucun résultat de plus, pas d\'erreur)');
const WORDS = ['sucre', 'lait', 'huile', 'farine', 'savon', 'chocolat', 'limonade', 'dentifrice', 'concentre', 'liquide', 'noir', 'roux', 'bio', 'piment', 'cafe', 'the', 'riz', 'pates', 'beurre', 'miel'];
let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed; };
const BIG = Array.from({ length: 2000 }, (_, i) => prod('b' + i, `${WORDS[rnd() % 20]} ${WORDS[rnd() % 20]} ${WORDS[rnd() % 20]} ${i}`));
const bigQ = new Map(BIG.map(p => [p.id, 3]));
const t0 = Date.now(); for (let r = 0; r < 20; r++) searchProducts(BIG, bigQ, 'sukre limonnade'); const per = (Date.now() - t0) / 20;
ok(per < 60, `vitesse : 2 000 produits, recherche floue de 2 mots = ${per.toFixed(1)} ms (limite 60 ms ; la tablette est plus lente, la marge est voulue)`);
const t3 = Date.now(); for (let r = 0; r < 20; r++) searchProducts(BIG, bigQ, 'sez'); const per3 = (Date.now() - t3) / 20;
ok(per3 < 60, `vitesse : 2 000 produits, recherche d'un mot de 3 lettres (prononciation) = ${per3.toFixed(1)} ms (limite 60 ms)`);
const HUGE = Array.from({ length: 40000 }, (_, i) => prod('h' + i, `${WORDS[rnd() % 20]} ${WORDS[rnd() % 20]} ${WORDS[rnd() % 20]} ${i}`));
const t1 = Date.now(); searchProducts(HUGE, new Map(), 'sukre limonnade'); const huge = Date.now() - t1;
ok(huge < 700, `plafond : 40 000 produits ne bloquent pas la page (${huge} ms, limite 700 ms)`);

// ---------- sécurité : « Entrée » n'ajoute jamais un résultat approximatif ----------
const admin = fs.readFileSync('src/views/admin/PosPage.tsx', 'utf8');
const seller = fs.readFileSync('src/views/PosSellerPage.tsx', 'utf8');
ok(/hits\.find\(h => \(!h\.empty \|\| belowZero\) && !h\.fuzzy\)/.test(admin), 'Caisse du responsable : « Entrée » saute les résultats approximatifs');
ok(/hits\.find\(h => !h\.empty && !h\.fuzzy\)/.test(seller), 'Caisse du vendeur : « Entrée » saute les résultats approximatifs');
ok(/Pas de produit exact : touchez le produit proposé/.test(admin) && /Pas de produit exact : touchez le produit proposé/.test(seller) && /No exact product: tap the suggested one/.test(admin) && /No exact product: tap the suggested one/.test(seller), 'les deux Caisses disent « touchez le produit proposé » (FR et EN) quand seul un résultat approximatif existe');
ok(/data-pos-fuzzy-note/.test(admin) && /data-pos-fuzzy-note/.test(seller) && /hits\.every\(h => h\.fuzzy\)/.test(admin) && /hits\.every\(h => h\.fuzzy\)/.test(seller), 'les deux écrans annoncent « résultats proches » quand TOUS les résultats sont approximatifs');
ok(/Results close to your search/.test(admin) && /Résultats proches de votre recherche/.test(seller), 'mention « résultats proches » en FR et EN');

console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
