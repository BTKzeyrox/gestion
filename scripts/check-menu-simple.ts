import { readFileSync } from 'node:fs';
let bad = 0;
const ok = (c: boolean, m: string) => { if (!c) { bad++; console.error('ÉCHEC :', m); } else console.log('ok :', m); };
const mm = readFileSync('src/utils/menuMode.ts', 'utf8');
ok(/getMenuMode = \(\): MenuMode => 'merged'/.test(mm), 'menu simplifié toujours actif, même si un appareil a gardé « classic »');
ok(/clearOldMenuMode\(\); \/\/ dès le chargement/.test(mm) && /removeItem\(MODE_KEY\)/.test(mm), "l'ancien choix est effacé au chargement");
ok(!/setMenuMode/.test(mm), 'plus de réglage « Ancien menu »');
if (bad) process.exit(1);
