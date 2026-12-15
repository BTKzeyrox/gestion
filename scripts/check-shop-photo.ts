// Contrôle de la photo de la boutique : règle commune, réglage par le responsable (db), réception par le vendeur, bandeau branché dans les deux Caisses. Sans réseau. Lancer : npm run check:shop-photo
// (L'accord site = serveur sur la règle de la photo est dans check:stock-spaces.)
import fs from 'node:fs';
import { cleanShopPhoto, readCachedShopPhoto, writeCachedShopPhoto, SHOP_PHOTO_MAX } from '../src/utils/shopPhoto';
import { cleanSpacePhotos } from '../src/utils/posSeller';
import { shopBanner } from '../src/utils/shopBanner';
import { db } from '../src/db/store';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log(`ECHEC ${m}`); } else console.log(`OK    ${m}`); };
const jpg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

// ---- la règle ----
ok(cleanShopPhoto(jpg) === jpg && cleanShopPhoto(`  ${jpg} `) === jpg && cleanShopPhoto('https://exemple.mg/a.jpg') === 'https://exemple.mg/a.jpg', 'règle : une image JPEG en data: ou une adresse https est gardée (espaces autour enlevés)');
for (const bad of ['', 'http://a.mg/a.jpg', 'javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:text/html;base64,PGI+', 'ftp://a.mg/a.jpg', 5, null, undefined, {}, ['x'], 'data:image/jpeg;base64,' + 'A'.repeat(SHOP_PHOTO_MAX)]) ok(cleanShopPhoto(bad) === '', `règle : refusée → pas de photo (${String(bad).slice(0, 28)})`);

// ---- mémoire de l'appareil ----
const store: Record<string, string> = {};
(globalThis as any).localStorage = { getItem: (k: string) => (k in store ? store[k] : null), setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
writeCachedShopPhoto('s2', jpg);
ok(readCachedShopPhoto('s2') === jpg && readCachedShopPhoto('main') === '' && readCachedShopPhoto(undefined) === '', 'appareil : la photo d\'un stockage est gardée pour ce stockage seulement');
store['df-shop-photo-s2'] = 'javascript:alert(1)';
ok(readCachedShopPhoto('s2') === '', 'appareil : une valeur piégée dans la mémoire n\'est jamais affichée');
writeCachedShopPhoto('s2', '');
ok(readCachedShopPhoto('s2') === '' && !('df-shop-photo-s2' in store), 'appareil : « pas de photo » efface la copie gardée');
(globalThis as any).localStorage = { getItem: () => { throw new Error('interdit'); }, setItem: () => { throw new Error('plein'); }, removeItem: () => { throw new Error('interdit'); } };
ok(readCachedShopPhoto('s2') === '' && (() => { try { writeCachedShopPhoto('s2', jpg); writeCachedShopPhoto('s2', ''); return true; } catch { return false; } })(), 'appareil : mémoire interdite ou pleine = aucune erreur');

// ---- ce que le vendeur reçoit ----
const got = cleanSpacePhotos([{ id: 'main', name: 'Gargotte', photo_url: jpg }, { id: 's2', name: 'B', photo_url: 'javascript:x' }, { id: 'Pas Valable', name: 'C', photo_url: jpg }, { id: 's3', name: 'D' }, null, 5]);
ok(JSON.stringify(got) === JSON.stringify({ main: jpg }) && JSON.stringify(cleanSpacePhotos('x')) === '{}', 'vendeur : il ne garde que les photos valables, avec un identifiant valable');

// ---- le responsable règle la photo ----
(db as any).currentUser = { id: 'a1', role: 'admin', name: 'Admin' };
const made = db.addStockSpace('Dépôt');
const photoOf = (id: string) => db.getStockSpaces().find(s => s.id === id)?.photo_url;
ok(made.success && photoOf(made.id!) === undefined, 'responsable : un nouveau stockage n\'a pas de photo');
ok(db.setStockSpacePhoto(made.id!, jpg).success && photoOf(made.id!) === jpg, 'responsable : met une photo');
ok(db.renameStockSpace(made.id!, 'Dépôt central').success && photoOf(made.id!) === jpg, 'responsable : renommer le stockage garde la photo');
const sent = (db.getSettings() as any).stock_spaces.find((s: any) => s.id === made.id);
ok(sent.photo_url === jpg, 'responsable : la photo part avec les réglages (vers le serveur)');
ok(!db.setStockSpacePhoto(made.id!, 'javascript:alert(1)').success && db.setStockSpacePhoto(made.id!, 'http://x').error === 'space_photo' && photoOf(made.id!) === jpg, 'responsable : une photo fausse est refusée, l\'ancienne reste');
ok(db.setStockSpacePhoto('inconnu', jpg).error === 'missing', 'responsable : stockage inconnu refusé');
ok(db.setStockSpacePhoto(made.id!, '').success && photoOf(made.id!) === undefined, 'responsable : retire la photo');
const sent2 = (db.getSettings() as any).stock_spaces.find((s: any) => s.id === made.id);
ok(sent2.photo_url === '' && sent2.name === 'Dépôt central', 'responsable : retirer envoie « photo_url: \'\' » (sinon le serveur garderait l\'ancienne photo)');
(db as any).currentUser = { id: 'e1', role: 'employee', name: 'E' };
ok(db.setStockSpacePhoto(made.id!, jpg).error === 'admin', 'un salarié ne peut pas changer la photo');

// ---- quelle photo pour le bandeau : celle du stockage, sinon « Ma boutique » ----
{
  const a = 'https://exemple.mg/stockage.jpg', b = 'https://exemple.mg/boutique.jpg';
  ok(JSON.stringify(shopBanner({ name: 'Gargotte', photo: a }, { name: 'Chez Mada', photo: b })) === JSON.stringify({ name: 'Gargotte', photo: a }), 'bandeau : la photo du stockage passe d\'abord, avec le nom du stockage');
  ok(JSON.stringify(shopBanner({ name: 'Gargotte' }, { name: 'Chez Mada', photo: b })) === JSON.stringify({ name: 'Chez Mada', photo: b }), 'bandeau : sans photo de stockage, celle de « Ma boutique » et son nom');
  ok(JSON.stringify(shopBanner({ name: 'Gargotte' }, { photo: b })) === JSON.stringify({ name: 'Gargotte', photo: b }), 'bandeau : « Ma boutique » sans nom : le nom du stockage');
  ok(shopBanner({ name: 'Gargotte' }, { name: 'Chez Mada' }).photo === '' && shopBanner({}, {}).photo === '', 'bandeau : aucune photo nulle part = pas de bandeau');
  ok(JSON.stringify(shopBanner({ photo: a }, {})) === JSON.stringify({ name: '', photo: a }), 'bandeau : photo de stockage sans aucun nom : bandeau sans texte');
}

// ---- l'écran ----
const read = (p: string) => fs.readFileSync(p, 'utf8');
const seller = read('src/views/PosSellerPage.tsx'), admin = read('src/views/admin/PosPage.tsx'), dialog = read('src/views/admin/StockSpacesDialog.tsx'), banner = read('src/components/pos/ShopBanner.tsx');
ok(/<ShopBanner name=\{banner\.name\} photo=\{banner\.photo\} \/>/.test(seller) && /shopBanner\(\{ name: current\?\.name, photo: shopPhoto \}, useShop\(\)\)/.test(seller) && /readCachedShopPhoto\(current\?\.id\)/.test(seller) && /writeCachedShopPhoto\(sid, r\.spacePhotos\?\.\[sid\] \?\? ''\)/.test(seller), 'Caisse du vendeur : le bandeau est affiché, la photo reste sans réseau et disparaît si le responsable l\'enlève');
ok(/<ShopBanner name=\{banner\.name\} photo=\{banner\.photo\} \/>/.test(admin) && /shopBanner\(\{ name: current\.name, photo: current\.photo_url \}, useShop\(\)\)/.test(admin), 'Caisse du responsable : le bandeau est affiché (photo du stockage, sinon « Ma boutique »)');
ok(/db\.setStockSpacePhoto\(id, url\)/.test(dialog) && /data-space-photo-input/.test(dialog) && /removePhoto\(s\.id\)/.test(dialog) && /shopPhotoFromFile/.test(dialog), 'fenêtre Stockages : choisir, changer et retirer la photo');
ok(/if \(!photo\) return null;/.test(banner) && /alt=""/.test(banner) && /data-pos-shop-banner/.test(banner), 'bandeau : rien sans photo ; l\'image est décorative (le nom est écrit à côté)');
const api = read('supabase/functions/df-api/index.ts');
ok(/photo_url: photo/.test(api) && /talked\.has\(s\.id\)/.test(api), 'serveur : la photo du stockage est vérifiée et gardée quand un ancien écran n\'en parle pas');

console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
