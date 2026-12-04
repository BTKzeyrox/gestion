// Sauvegarde Excel des données du store (une feuille par thème), téléchargée par le navigateur ; aucun mot de passe exporté.
// Utilisé par : RestoreSection.tsx.
// Pour modifier : un nouveau thème = un appel add(...) ; finances et stock sont vides pour un opérateur (le serveur ne les envoie pas) ; le jour du nom de fichier est en UTC.
import { db } from '../db/store';
import { downloadWorkbook, fromObjects, type XSheet } from './xlsxA4';

// Sauvegarde Excel : une feuille par thème. Aucun mot de passe n'est exporté.
// A4, Times New Roman 12 ; si une feuille est très longue (beaucoup de messages, par exemple), le site fait un autre fichier (-partie-2, …) : voir `xlsxA4.ts`.
// Mots lisibles à la place des codes internes (completed, night, employee…) ; un code inconnu reste tel quel.
const LAB: Record<string, string> = {
  completed: 'Validée', rejected: 'Refusée', active: 'En cours', pending_start: 'À démarrer', pending_end: 'Fin à valider', force_released: 'Libérée',
  pending: 'En attente', approved: 'Acceptée', blocked: 'Bloqué', day: 'Jour', night: 'Nuit',
  admin: 'Responsable', employee: 'Opérateur', accountant: 'Comptable', team_lead: "Chef d'équipe",
};
const lab = (v: unknown): string => { const k = String(v ?? ''); return LAB[k] ?? k; };

export async function downloadBackupExcel(): Promise<void> {
  const users = db.getUsers();
  const sheets: XSheet[] = [];
  const add = (name: string, rows: Record<string, unknown>[]) => { sheets.push({ name, rows: fromObjects(rows.length ? rows : [{ info: 'Aucune donnée' }]) }); };
  add('Opérateurs', users.map(u => ({
    Nom: u.name, Pseudo: u.username, Rôle: lab(u.role), Statut: u.status === 'active' ? 'Actif' : lab(u.status), Vacation: lab(u.shift), Téléphone: u.phone,
    Badge: u.performance_badge, 'Volume total': u.total_score_boosted, 'Gains (Ar)': u.total_earnings_ar,
    'Avance en attente (Ar)': u.pending_advance_ar,
  })));
  add('Sessions', db.getPosts().map(p => ({
    Date: p.date, Début: p.start_time, Fin: p.end_time || '', Mission: p.post_number ?? '', Titre: p.client_name, Référence: p.account_tag,
    Opérateur: p.employee_name, Vacation: lab(p.shift_type), Statut: lab(p.status), 'Volume départ': p.initial_score,
    'Quantité faite': p.current_score, 'Quantité finale': p.final_score ?? '', Cible: p.target_score,
    'Montant (Ar)': p.calculated_ar ?? '', Notes: p.notes || '', 'Motif de rejet': p.rejection_reason || '',
  })));
  add('Missions', db.getContracts().map(c => ({
    Mission: c.post_number, Titre: c.client_name, Référence: c.account_tag, Type: c.post_type || '', Description: c.description || '',
    Début: c.initial_score, Actuel: c.current_score ?? c.initial_score, Cible: c.target_score,
    Reste: Math.max(0, c.target_score - (c.current_score ?? c.initial_score)), Priorité: c.priority,
  })));
  add('Avances', db.getAdvanceRequests().map(a => ({
    Date: a.request_date, Opérateur: a.employee_name, 'Montant (Ar)': a.amount_ar, Motif: a.reason, Statut: lab(a.status), Notes: a.admin_notes || '',
  })));
  add('Messages', db.getMessages().map(m => ({
    Date: m.timestamp, De: m.sender_name, Rôle: lab(m.sender_role), Pour: m.recipient_id || '', Message: m.message, Fichier: m.attachment_name || '',
  })));
  add('Finances', db.getCash().map(c => ({
    Date: c.date, Sens: c.kind === 'in' ? 'Entrée' : 'Sortie', Catégorie: c.category, 'Montant (Ar)': c.amount_ar,
    Client: c.client_name || '', Note: c.note || '',
  }))); // vide pour un opérateur : le serveur n'envoie les finances qu'au responsable

  const names = new Map(db.getProducts().map(p => [p.id, p.name]));
  add('Produits', db.getProducts().map(p => ({
    Produit: p.name, Catégorie: p.category, Unité: p.unit, "Prix d'achat (Ar)": p.buy_price_ar, 'Prix de vente (Ar)': p.sell_price_ar, "Seuil d'alerte": p.alert_threshold, 'Code produit': p.code || '', Favori: p.favorite ? 'oui' : '',
  })));
  add('Mouvements de stock', db.getStockMoves().map(m => ({
    Date: m.date, Produit: names.get(m.product_id) || m.product_id, Type: m.type === 'in' ? 'Entrée' : m.type === 'out' ? 'Sortie' : 'Ajustement', Quantité: m.qty, 'Prix payé par unité (Ar)': m.unit_cost_ar ?? '', Note: m.note || '',
  }))); // vides pour un opérateur : le serveur n'envoie le stock qu'au responsable

  const day = new Date().toISOString().slice(0, 10);
  await downloadWorkbook(sheets, `sauvegarde-gestion-pro-${day}`);
}
