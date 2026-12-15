// Caisse C6 : réglages de la Caisse. Tous éteints au départ ; le serveur garde une copie exacte du nettoyage ; l'écran n'affiche que ce qui existe ; la Caisse suit les interrupteurs. Lancer : npm run check:pos-settings
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import { cleanPosSettings, POS_FLAGS_SHOWN, POS_KEYS, posOn } from '../src/utils/posSettings';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
const eq = (a: unknown, b: unknown, m: string) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : ` (obtenu ${JSON.stringify(a)}, attendu ${JSON.stringify(b)})`));

// 0) nom et photo de la boutique
eq(cleanPosSettings({ shop_name: '  Ma boutique ', shop_photo: 'https://x.test/a.jpg' }), { shop_name: 'Ma boutique', shop_photo: 'https://x.test/a.jpg' }, 'boutique : nom nettoyé, photo en https gardée');
eq(cleanPosSettings({ shop_name: 'x'.repeat(61), shop_photo: 'http://x.test/a.jpg' }), {}, 'boutique : nom trop long et photo non https ignorés');
eq(cleanPosSettings({ shop_photo: 'https://x.test/a b.jpg' }), {}, 'boutique : un lien avec espace est ignoré');
// 1) règles
eq(cleanPosSettings(undefined), {}, 'rien de réglé = tout éteint');
eq(cleanPosSettings(null), {}, 'null = tout éteint');
eq(cleanPosSettings('oui'), {}, 'un texte = tout éteint');
eq(cleanPosSettings([true, true]), {}, 'une liste = tout éteint');
eq(cleanPosSettings({ below_zero: true }), { below_zero: true }, 'un interrupteur allumé est gardé');
eq(cleanPosSettings({ below_zero: 'true', sound: 1, server_sales: 'yes' }), {}, 'seulement de vrais « vrai » : « true » en texte, 1 ou « yes » = éteint');
eq(cleanPosSettings({ below_zero: false, sound: true }), { sound: true }, 'un interrupteur éteint n\'est pas écrit');
eq(cleanPosSettings({ hack: true, __proto__: { sound: true }, constructor: true }), {}, 'les clés inconnues sont jetées (jamais de clé inventée)');
eq(Object.keys(cleanPosSettings(Object.fromEntries(POS_KEYS.map(k => [k, true])))), [...POS_KEYS], 'toutes les clés connues peuvent être allumées, dans l\'ordre');
ok(posOn({ sound: true }, 'sound') && !posOn({ sound: true }, 'below_zero') && !posOn(undefined, 'sound'), 'posOn : allumé seulement si la clé est vraie');
ok(POS_FLAGS_SHOWN.every(f => (POS_KEYS as readonly string[]).includes(f.id) && f.fr && f.en && f.hintFr && f.hintEn), 'chaque réglage affiché est connu et a ses textes FR et EN');
eq(POS_FLAGS_SHOWN.map(f => f.id), ['below_zero', 'sound', 'payments', 'discounts', 'discount_free', 'price_up', 'round_50', 'client_link', 'receipt', 'server_sales', 'seller_returns'], 'l\'écran n\'affiche que les réglages qui existent déjà (paiements, remises, client lié, arrondi arrivent avec leur étape)');
eq(cleanPosSettings(cleanPosSettings({ below_zero: true, sound: true })), { below_zero: true, sound: true }, 'nettoyer deux fois ne change rien');
eq(cleanPosSettings({ discount_max_pct: 15 }), { discount_max_pct: 15 }, 'plafond des remises : un entier de 1 à 100 est gardé');
for (const bad of [0, 101, 15.5, '15', NaN, Infinity, -3, null, true, [15]]) eq(cleanPosSettings({ discount_max_pct: bad }), {}, `plafond des remises ${JSON.stringify(bad)} : ignoré`);
eq(cleanPosSettings({ discount_max_pct: 100 }), { discount_max_pct: 100 }, 'plafond 100 % : gardé');
eq(cleanPosSettings({ __proto__: { discount_max_pct: 15 } }), {}, 'plafond hérité (pas une propriété propre) : ignoré');

// 2) le serveur garde une copie exacte (même résultat sur les mêmes cas)
const src = readFileSync('supabase/functions/df-api/index.ts', 'utf8');
const m = src.match(/\/\/ ===== BEGIN POSSETTINGS[^\n]*\n([\s\S]*?)\/\/ ===== END POSSETTINGS =====/);
ok(!!m, 'le bloc POSSETTINGS existe dans le serveur');
if (m) {
  new Function(transformSync(m[1] + '\n;globalThis.__p = { cleanPosSettings, POS_KEYS };', { loader: 'ts' }).code)();
  const S = (globalThis as any).__p;
  eq(S.POS_KEYS, [...POS_KEYS], 'serveur : mêmes clés, même ordre');
  const cases: unknown[] = [undefined, null, 'x', [], [true], {}, { below_zero: true }, { below_zero: 'true' }, { sound: 1, server_sales: true }, { hack: true, sound: true }, Object.fromEntries(POS_KEYS.map(k => [k, true])), { below_zero: false }, { discount_max_pct: 15 }, { seller_returns: true, seller_return_max_ar: 5000, seller_return_hours: 12 }, { seller_return_max_ar: 0 }, { seller_return_max_ar: 10000001 }, { seller_return_max_ar: 2.5 }, { seller_return_max_ar: '5000' }, { seller_return_hours: 721 }, { seller_return_hours: 0 }, { seller_returns: 'true' }, { discount_max_pct: 0 }, { discount_max_pct: 101 }, { discount_max_pct: 15.5 }, { discount_max_pct: '15' }, { sound: true, discount_max_pct: 30 }];
  ok(cases.every(c => JSON.stringify(S.cleanPosSettings(c)) === JSON.stringify(cleanPosSettings(c))), 'serveur et site : même résultat sur ' + cases.length + ' cas');
  const norm = (t: string) => t.replace(/export /g, '').replace(/\s+/g, ' ').trim();
  const site = readFileSync('src/utils/posSettings.ts', 'utf8');
  const fn = (t: string) => norm((t.match(/function cleanPosSettings[\s\S]*?\n}\n/) || [''])[0]);
  ok(fn(site) !== '' && fn(site) === fn(m[1]), 'serveur : la fonction de nettoyage est la copie exacte de celle du site');
}
// 3) le serveur : clé réservée à l'admin, nettoyée à l'enregistrement
ok(/const SETTINGS_ADMIN_KEYS: string\[\] = \[[^\]]*"pos"/.test(src), 'serveur : « pos » n\'est jamais envoyé à un employé (clé admin)');
ok(/const sentPos = \(rec as any\)\.pos === undefined \? \(existing as any\)\?\.pos : \(rec as any\)\.pos;\s*if \(sentPos !== undefined\) toSave = \{ \.\.\.toSave, pos: cleanPosSettings\(sentPos\) \}/.test(src), 'serveur : les réglages sont nettoyés à l\'enregistrement ; un vieux site qui ne les envoie pas ne les efface pas');

// 4) le magasin, l'écran, la Caisse
const st = readFileSync('src/db/parts/settings.ts', 'utf8');
ok(/setPosFlag[\s\S]{0,260}role !== 'admin'\) return/.test(st), 'magasin : allumer ou éteindre un réglage = responsable seul');
const sv = readFileSync('src/views/admin/SettingsView.tsx', 'utf8');
ok(/tab === 'company' && !personalOnly && <PosSettingsSection \/>/.test(sv), 'écran : la section « Caisse » est dans Réglages > Conditions');
const sec = readFileSync('src/components/PosSettingsSection.tsx', 'utf8');
ok(/role="switch"/.test(sec) && /aria-checked/.test(sec) && /min-h-\[44px\]/.test(sec) && /POS_FLAGS_SHOWN\.map/.test(sec), 'écran : interrupteurs accessibles, zone de toucher de 44 px, liste = POS_FLAGS_SHOWN');
const sk = readFileSync('src/db/parts/stock.ts', 'utf8');
ok(/allowBelowZero: this\.getPosSettings\(\)\.below_zero === true/.test(sk), 'vente : « Vendre sous zéro » suit le réglage (éteint = refus du stock comme avant)');
const pg = readFileSync('src/views/admin/PosPage.tsx', 'utf8');
ok(/stockProblems\(r\.cart, qty, belowZero\)/.test(pg) && /hits\.find\(h => !h\.empty \|\| belowZero\)/.test(pg) && /belowZero=\{belowZero\}/.test(pg), 'Caisse : ajout au ticket, touche Entrée et carte produit suivent « Vendre sous zéro »');
ok(/setPosSound\(posSet\.sound === true\)/.test(pg) && /posSaleOk\(\)/.test(pg), 'Caisse : les sons (vente, refus, touches) suivent « Son de validation »');
ok(/server_sales/.test(readFileSync('src/utils/posSettings.ts', 'utf8')) && !/server_sales/.test(pg), 'Caisse : « Ventes par le serveur » n\'est pas encore utilisé par l\'écran (réservé à l\'étape du vendeur C8, faite par une autre session)');
eq(cleanPosSettings({ seller_returns: true, seller_return_max_ar: 5000, seller_return_hours: 12 }), { seller_returns: true, seller_return_max_ar: 5000, seller_return_hours: 12 }, 'retours du vendeur : interrupteur, plafond (Ar) et durée (heures) gardés');
eq(cleanPosSettings({ seller_returns: 'true', seller_return_max_ar: 0, seller_return_hours: 721 }), {}, 'retours du vendeur : « true » en texte, plafond 0 ou durée au-delà de 720 h = ignorés (éteint)');
console.log(fails ? `\n${fails} échec(s)` : '\nTout est bon.'); process.exit(fails ? 1 : 0);
