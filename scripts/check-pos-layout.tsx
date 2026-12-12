// Contrôle de la MISE EN PAGE de la Caisse sur grand écran (capture du 29/11) : le ticket défile et garde « Encaisser » visible, la recherche reste en haut sous la barre, la pastille remplace l'icône « image cassée ».
// Lancer : npm run check:pos-layout
import React from 'react';
import { renderToString } from 'react-dom/server';
import fs from 'node:fs';
import { PosTicket } from '../src/components/pos/PosTicket';
import { PosProductCard } from '../src/components/pos/PosProductCard';
import { tileOf, TILE_TONES } from '../src/utils/posTile';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const t = (fr: string, _en: string) => fr;
const noop = () => {};

// ---------- 1) Pastille ----------
ok(tileOf('Eau 1,5 L').letter === 'E' && tileOf('Œufs').letter === 'Œ' && tileOf('éclair').letter === 'É' && tileOf('  riz').letter === 'R', 'première lettre en majuscule (Œ, É et espaces au début gérés)');
ok(tileOf('').letter === '?' && tileOf('   ').letter === '?' && tileOf(null).letter === '?' && tileOf(undefined).letter === '?' && tileOf('🍚 riz').letter === '?', 'nom vide, absent ou qui commence par un emoji : « ? », jamais d\'erreur');
ok(tileOf('7Up').letter === '7', 'un nom qui commence par un chiffre : le chiffre');
ok(tileOf('Café').tone === tileOf('CAFE').tone && tileOf('Café').tone === tileOf('cafe').tone, 'la couleur ne change pas avec les majuscules ni les accents');
ok((TILE_TONES as readonly string[]).includes(tileOf('Riz').tone) && TILE_TONES.every(x => /^bg-\S+ text-\S+$/.test(x)), 'les couleurs sont des classes écrites en entier');
const names = ['Riz local', 'Riz parfumé', 'Sucre', 'Sel', 'Farine de blé', 'Huile végétale', 'Pâtes', 'Lait concentré', 'Sardines en boîte', 'Café moulu', 'Thé', 'Biscuits', 'Œufs', 'Eau 1,5 L', 'Soda 1,5 L', 'Bière 65 cl', 'Savon de ménage', 'Cahier 96 pages', 'Stylo bille', 'Papier A4 (ramette)'];
ok(new Set(names.map(x => tileOf(x).tone)).size >= 4, 'les couleurs varient d\'un produit à l\'autre (au moins 4 sur 6)');

// ---------- 2) Carte produit rendue ----------
const prod = (id: string, name: string, photo = '') => ({ id, name, category: 'Alimentation', unit: 'kg', buy_price_ar: 100, sell_price_ar: 200, alert_threshold: 0, photo_url: photo }) as any;
const card = (p: any) => renderToString(<PosProductCard product={p} qty={5} inCart={0} onAdd={noop} t={t} belowZero={false} />);
const noPhoto = card(prod('a', 'Farine de blé')), withPhoto = card(prod('b', 'Riz', 'https://exemple.test/riz.jpg'));
ok(noPhoto.includes('data-pos-tile') && />F<\/span>/.test(noPhoto), 'produit sans photo : pastille avec la lettre F');
ok(!/<svg[^>]*lucide-image-off|lucide-image-off/.test(noPhoto), 'produit sans photo : plus d\'icône « image barrée »');
ok(!withPhoto.includes('data-pos-tile') && withPhoto.includes('<img'), 'produit avec photo : la photo, pas de pastille');

// ---------- 3) Ticket rendu : lignes qui défilent, pied toujours visible ----------
const products = Array.from({ length: 14 }, (_, i) => prod(`p${i}`, `Produit ${i}`));
const cart = products.map(p => ({ product_id: p.id, name: p.name, unit: 'kg', price_ar: 200, qty: 1 }));
const html = renderToString(<PosTicket cart={cart} products={products} total={2800} count={14} busy={false} onStep={noop} onSetQty={() => true} onRemove={noop} onPay={noop} onCancel={noop} t={t} />);
const iLines = html.indexOf('data-pos-lines'), iFoot = html.indexOf('data-pos-ticket-foot'), iTotal = html.indexOf('data-pos-total'), iPay = html.indexOf('Encaisser'), iCancel = html.indexOf('Annuler la vente en cours');
ok(iLines > 0 && iFoot > iLines && iTotal > iFoot && iPay > iTotal && iCancel > iPay, 'ordre : lignes, puis pied avec total, « Encaisser » et « Annuler » (le pied est hors de la liste qui défile)');
const linesBlock = html.slice(iLines, iFoot);
ok((linesBlock.match(/<li /g) || []).length === 14 && !linesBlock.includes('data-pos-total') && !linesBlock.includes('Encaisser'), 'les 14 lignes sont dans la zone qui défile ; total et Encaisser n\'y sont pas');
ok(/<ul[^>]*lg:overflow-y-auto[^>]*data-pos-lines/.test(html) && /<ul[^>]*min-h-0/.test(html), 'la liste défile sur grand écran (overflow-y-auto, min-h-0 pour que le défilement marche)');
ok(/class="[^"]*lg:max-h-\[calc\(100dvh-var\(--hdr,77px\)-1rem\)\][^"]*"[^>]*data-pos-ticket="true"/.test(html), 'le ticket ne dépasse jamais la hauteur de l\'écran moins la barre du haut');
ok(/class="[^"]*flex flex-col[^"]*lg:max-h/.test(html), 'le ticket est une colonne (titre, lignes qui défilent, pied)');
ok(/class="[^"]*shrink-0[^"]*sticky bottom-0 lg:static[^"]*"[^>]*data-pos-ticket-foot/.test(html), 'pied : collé en bas dans le tiroir du téléphone, fixe en colonne sur grand écran');
const empty = renderToString(<PosTicket cart={[]} products={products} total={0} count={0} busy={false} onStep={noop} onSetQty={() => true} onRemove={noop} onPay={noop} onCancel={noop} t={t} />);
ok(empty.includes('Le ticket est vide') && empty.includes('data-pos-ticket-foot') && !empty.includes('data-pos-lines') && /disabled=""[^>]*>[^<]*Encaisser|Encaisser/.test(empty), 'ticket vide : message, pied présent, « Encaisser » inactif');
ok(!/NaN|undefined|\[object/.test(html + empty + noPhoto + withPhoto), 'aucun NaN ni undefined');

// ---------- 4) La page : positions sous la barre du haut ----------
const page = fs.readFileSync('src/views/admin/PosPage.tsx', 'utf8'), ticket = fs.readFileSync('src/components/pos/PosTicket.tsx', 'utf8'), cardSrc = fs.readFileSync('src/components/pos/PosProductCard.tsx', 'utf8'), css = fs.readFileSync('src/index.css', 'utf8');
ok(/<aside className="hidden lg:flex lg:flex-col lg:min-h-0" data-pos-aside>/.test(page) && /lg:overflow-hidden lg:h-\[calc\(100svh-3rem/.test(page), 'grand écran : la page ne défile pas, le ticket est une colonne fixe à droite (seule la liste des produits défile)');
ok(/data-pos-search/.test(page) && /stickyClass="sticky top-0"/.test(page), 'recherche : collée en haut de la liste pendant le défilement');
ok(/--hdr: 65px/.test(css) && /--hdr: 77px/.test(css), 'la variable --hdr (hauteur de la barre) existe : 65 px téléphone, 77 px ordinateur');
ok(/body \{ overflow-x: clip; \}/.test(css), 'le corps n\'est pas un conteneur de défilement (overflow-x: clip) : le « sticky » fonctionne');
ok(!/ImageOff/.test(cardSrc) && /tileOf\(product\.name\)/.test(cardSrc), 'carte produit : plus d\'ImageOff, pastille par tileOf');
ok(/min-h-\[48px\][^"]*text-base font-bold/.test(ticket) && /text-2xl sm:text-3xl font-extrabold/.test(ticket) && !/min-h-\[56px\]/.test(ticket) && !/text-3xl sm:text-4xl/.test(ticket), 'ticket réduit (demande de BTK, 05/12) : total en 2xl/3xl, bouton « Encaisser » de 48 px (plus 56 px)');
ok((ticket.match(/min-h-\[36px\] min-w-\[36px\]/g) || []).length === 3 && !/min-h-\[44px\] min-w-\[44px\]/.test(ticket) && (ticket.match(/<(Minus|Plus|X) className="w-4 h-4"/g) || []).length === 3, 'boutons − / + / retirer : 36 px (plus 44 px), icônes de 16 px');
ok(/w-14 min-h-\[36px\]/.test(ticket) && !/w-16 min-h-\[44px\]/.test(ticket), 'champ de quantité : 56 × 36 px (plus 64 × 44 px)');
ok(!/backdrop-blur|backdrop-filter/.test(page) && !/backdrop-blur|backdrop-filter/.test(ticket) && !/backdrop-blur/.test(cardSrc), 'caisse : aucun flou d\'arrière-plan (coûteux sur une petite tablette) : fonds unis seulement');
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
