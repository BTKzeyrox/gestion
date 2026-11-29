// Retours d'action (« Copié », « Publié »…) : petits, courts, sans bouton X. Lancer : npm run check:toast-small
import { readFileSync } from 'node:fs';
import { toastMs } from '../src/components/ToastHost';
import { OFFLINE_NOTE } from '../src/utils/actionFeedback';
let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };

ok(toastMs('success', 'Copié ✓') <= 1500, 'succès (Copié, Publié…) : 1,5 s au plus');
ok(toastMs('info', 'Ok') <= 2000, 'info courte : 2 s au plus');
ok(toastMs('info', 'x'.repeat(200)) <= 3000, 'info longue : 3 s au plus');
ok(toastMs('error', 'Échec') <= 3500 && toastMs('error', 'x'.repeat(200)) <= 4500, 'erreur : lisible mais courte (4,5 s au plus)');
ok(toastMs('error', 'Impossible de supprimer ce client') > toastMs('success', 'Copié ✓'), 'une erreur reste plus longtemps qu\'un succès');
ok(OFFLINE_NOTE.length <= 40, 'le message hors ligne est court : « ' + OFFLINE_NOTE + ' »');

const t = readFileSync('src/components/ToastHost.tsx', 'utf8');
ok(!/aria-label="Fermer"|\bX\b.*lucide-react|<X /.test(t), 'plus de bouton X');
ok(!/pointer-events-auto/.test(t), 'le message ne bloque plus les touches en dessous');
ok(/text-xs/.test(t) && /w-4 h-4/.test(t) && /py-1\.5/.test(t) && /sm:max-w-xs/.test(t), 'taille réduite : texte xs, icône 16 px, hauteur basse, largeur limitée');
ok(/replace\(\/\\s\*✓\\s\*\$\/, ''\)/.test(t), 'pas de double coche (l\'icône suffit)');
console.log(fails ? `\n${fails} échec(s)` : '\nTout est bon.'); process.exit(fails ? 1 : 0);
