// Transfert d'un produit d'un stockage à un autre (dépôt → stockage qui vend). RÈGLE PURE : aucun réseau, aucune donnée.
// Un transfert = une SORTIE dans le stockage d'origine + une ENTRÉE dans celui de destination, avec la même note « Transfert T-xxxx vers/depuis … ».
// La note sert de marque : les ventes, pertes, achats et graphiques IGNORENT ces mouvements (rien n'est vendu ni acheté, la valeur change seulement de place). Aucun nouveau champ : le serveur n'a pas à changer.
// Utilisé par : db/parts/stock.ts (transferStock), utils/stock.ts, utils/posStats.ts (exclusions), components/StockTransferDialog.tsx, utils/stockLink.ts. Contrôlé par : npm run check:stock-transfer.
export const TRANSFER_RE = /^Transfert (T[a-z0-9]{4,24}) (vers|depuis) /;

/** La note d'un mouvement de transfert. `dir` 'out' = sortie du stockage d'origine (« vers … »), 'in' = entrée dans la destination (« depuis … »). */
export const transferNote = (id: string, dir: 'out' | 'in', otherName: string): string => `Transfert ${id} ${dir === 'out' ? 'vers' : 'depuis'} ${String(otherName).trim().slice(0, 60)}`.slice(0, 300);

/** Ce mouvement est-il l'un des deux côtés d'un transfert ? */
export const isTransferNote = (note: unknown): boolean => typeof note === 'string' && TRANSFER_RE.test(note);
export const isTransferMove = (m: { note?: string }): boolean => isTransferNote(m.note);
export const transferIdOf = (note: unknown): string | null => { const m = typeof note === 'string' ? TRANSFER_RE.exec(note) : null; return m ? m[1] : null; };

/** Le nom comparé sans majuscules, sans accents ni espaces en trop : « Thermos  » = « thermos ». Sert à retrouver le même produit dans un autre stockage. */
export const sameNameKey = (name: string): string => String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export const newTransferId = (): string => `T${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
