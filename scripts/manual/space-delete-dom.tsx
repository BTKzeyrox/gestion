// ESSAI MANUEL de la suppression d'un stockage avec produits, dans un DOM simulé (jsdom) : la VRAIE fenêtre « Stockages » et la VRAIE fenêtre rouge à deux validations.
// Le serveur est simulé (nom, mot de passe, blocage, coupure réseau). Pas dans `check:all` : jsdom n'est pas une dépendance du projet. Lancer : npm run test:dom:space-delete
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { db } from '../../src/db/store';
import { StockSpacesDialog } from '../../src/views/admin/StockSpacesDialog';

let fails = 0, n = 0;
const ok = (c: boolean, m: string) => { n++; if (!c) { fails++; console.log('ECHEC', m); } else console.log('OK   ', m); };
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let role = 'admin';
const spaces = [{ id: 'main', name: 'Boutique' }, { id: 's2', name: 'Réserve' }, { id: 's3', name: 'Vide' }];
const prods = [{ id: 'p1', name: 'A', storage_id: 's2' }, { id: 'p2', name: 'B', storage_id: 's2' }, { id: 'p3', name: 'C', storage_id: 'main' }];
(db as any).getStockSpaces = () => spaces;
(db as any).getProducts = () => prods;
(db as any).getCurrentUser = () => ({ id: 'a1', role });
(db as any).deleteStockSpace = (id: string) => (prods.some(p => p.storage_id === id) ? { success: false, error: 'space_not_empty' } : (spaces.splice(spaces.findIndex(s => s.id === id), 1), { success: true }));
const sent: any[] = []; let reply: any = { ok: true, status: 200, deleted: 1, archived: 1, backupId: 42 };
(db as any).deleteStockSpaceForced = async (id: string, name: string, password: string) => { sent.push({ id, name, password }); return reply; };

const el = document.createElement('div'); document.body.appendChild(el); const root = createRoot(el);
let closed = 0;
await act(async () => { root.render(<StockSpacesDialog lang="fr" onClose={() => { closed++; }} onSelect={() => {}} />); });
const q = (s: string) => el.querySelector(s) as HTMLElement | null;
const qa = (s: string) => Array.from(el.querySelectorAll(s)) as HTMLElement[];
const flush = async () => { for (let i = 0; i < 4; i++) await act(async () => { await new Promise(r => setTimeout(r, 5)); }); };
const click = async (e: HTMLElement | null) => { if (!e) throw new Error('élément introuvable'); await act(async () => { e.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); }); await flush(); };
const type = async (e: HTMLInputElement, v: string) => { await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(e, v); e.dispatchEvent(new window.Event('input', { bubbles: true })); }); };
const delBtn = (name: string) => qa('button').find(b => b.getAttribute('aria-label') === `Supprimer ${name}`) || null;

// ---- un stockage VIDE : comme avant ----
await click(delBtn('Vide'));
ok(q('[data-space-delete-danger]') === null && /Supprimer « Vide » \?/.test(el.textContent || ''), 'stockage vide : la petite confirmation d\'avant (Supprimer / Garder), pas de fenêtre rouge');
await click(qa('button').find(b => b.textContent === 'Garder')!);

// ---- un stockage avec produits, ADMIN : la fenêtre rouge ----
await click(delBtn('Réserve'));
ok(!!q('[data-space-delete-danger]') && /avec ses 2 produits/.test(q('[data-space-delete-danger]')!.textContent || '') && /Une sauvegarde est faite juste avant/.test(el.textContent || ''), 'stockage avec produits : la fenêtre rouge dit combien de produits, que c\'est définitif et qu\'une sauvegarde est faite avant');
const nameIn = q('[data-space-delete-name]') as HTMLInputElement, pwIn = q('[data-space-delete-password]') as HTMLInputElement, go = q('[data-space-delete-go]') as HTMLButtonElement;
ok(pwIn.disabled && go.disabled, 'au départ : le mot de passe est fermé et le bouton « Supprimer définitivement » éteint');
await type(nameIn, 'Boutique');
ok((q('[data-space-delete-password]') as HTMLInputElement).disabled && (q('[data-space-delete-go]') as HTMLButtonElement).disabled, 'validation 1 : un mauvais nom (celui d\'un autre stockage) ne débloque rien');
await type(nameIn, ' réserve ');
ok(!(q('[data-space-delete-password]') as HTMLInputElement).disabled && (q('[data-space-delete-go]') as HTMLButtonElement).disabled, 'validation 1 : le bon nom (majuscules et espaces sans importance) ouvre le mot de passe ; le bouton reste éteint sans mot de passe');
await type(q('[data-space-delete-password]') as HTMLInputElement, 'secret');
ok(!(q('[data-space-delete-go]') as HTMLButtonElement).disabled, 'validation 2 : avec le mot de passe, le bouton s\'allume');
ok((q('[data-space-delete-password]') as HTMLInputElement).type === 'password' && (q('[data-space-delete-password]') as HTMLInputElement).autocomplete === 'current-password', 'le mot de passe est masqué');

// ---- refus du serveur : mot de passe faux ----
reply = { ok: false, status: 401, code: 'bad_password', error: 'Mot de passe incorrect.', deleted: 0, archived: 0 };
await click(q('[data-space-delete-go]'));
ok(sent.length === 1 && sent[0].id === 's2' && sent[0].name === ' réserve ' && sent[0].password === 'secret', 'la demande part avec le stockage, le nom écrit et le mot de passe');
ok(/Mot de passe incorrect/.test(q('[data-space-delete-error]')?.textContent || '') && (q('[data-space-delete-password]') as HTMLInputElement).value === '' && !!q('[data-space-delete-danger]'), 'mot de passe faux : le message du serveur, le champ est vidé, la fenêtre reste ouverte');
reply = { ok: false, status: 429, code: 'locked', error: 'Trop d\'essais. Réessaie dans 2 minutes.', retryAfter: 120, deleted: 0, archived: 0 };
await type(q('[data-space-delete-password]') as HTMLInputElement, 'x'); await click(q('[data-space-delete-go]'));
ok(/Trop d'essais/.test(q('[data-space-delete-error]')?.textContent || ''), 'trop d\'essais : le message de blocage du serveur est montré');
reply = { ok: false, status: 0, deleted: 0, archived: 0 };
await type(q('[data-space-delete-password]') as HTMLInputElement, 'x'); await click(q('[data-space-delete-go]'));
ok(/Pas de réseau/.test(q('[data-space-delete-error]')?.textContent || ''), 'pas de réseau : « rien n\'a été supprimé »');

// ---- succès ----
reply = { ok: true, status: 200, deleted: 1, archived: 1, backupId: 42 };
await type(q('[data-space-delete-password]') as HTMLInputElement, 'secret'); await click(q('[data-space-delete-go]'));
ok(!!q('[data-space-delete-done]') && /1 produit\(s\) supprimé\(s\), 1 archivé\(s\)/.test(q('[data-space-delete-done]')!.textContent || '') && /n° 42/.test(q('[data-space-delete-done]')!.textContent || ''), 'succès : le résumé (supprimés, archivés) et le numéro de la sauvegarde');
await click(qa('button').find(b => b.textContent === 'Fermer' && q('[data-space-delete-done]')!.contains(b))!);
ok(closed === 1, '« Fermer » ferme la fenêtre des stockages (la liste se relit)');

// ---- pas admin : pas de fenêtre rouge ----
role = 'manager';
await act(async () => { root.render(<StockSpacesDialog lang="fr" onClose={() => {}} onSelect={() => {}} />); }); await flush();
await click(delBtn('Boutique'));
ok(q('[data-space-delete-danger]') === null, 'un compte qui n\'est pas admin ne voit jamais la fenêtre rouge');
await click(qa('button').find(b => b.textContent === 'Supprimer' && b.className.includes('rose'))!);
ok(/seul l'admin peut le supprimer avec ses produits/.test(el.textContent || ''), 'et reçoit un message clair : seul l\'admin peut supprimer un stockage avec ses produits');

root.unmount();
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
