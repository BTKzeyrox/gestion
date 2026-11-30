// Caisse C9 : impression et partage du ticket (navigateur). Aucune donnée n'est envoyée nulle part : le ticket s'imprime dans une page cachée de l'appareil, ou se partage en texte (partage du téléphone, sinon copie).
// Utilisé par : components/pos/PosReceiptSheet.tsx. Jamais d'erreur levée : un échec renvoie false.
export function printHtml(html: string): boolean {
  try {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;';
    document.body.appendChild(frame);
    const doc = frame.contentDocument; const win = frame.contentWindow;
    if (!doc || !win) { frame.remove(); return false; }
    doc.open(); doc.write(html); doc.close();
    const go = () => { try { win.focus(); win.print(); } catch { /* impression refusée */ } setTimeout(() => frame.remove(), 60_000); };
    if (doc.readyState === 'complete') setTimeout(go, 50); else frame.onload = () => setTimeout(go, 50);
    return true;
  } catch { return false; }
}

/** Partage du téléphone si possible, sinon copie dans le presse-papiers. Renvoie « shared », « copied » ou « failed ». */
export async function shareText(title: string, text: string): Promise<'shared' | 'copied' | 'failed'> {
  try {
    const nav = navigator as Navigator & { share?: (d: { title?: string; text?: string }) => Promise<void> };
    if (typeof nav.share === 'function') { await nav.share({ title, text }); return 'shared'; }
  } catch (e) { if ((e as { name?: string })?.name === 'AbortError') return 'failed'; /* partage indisponible : on copie */ }
  try { await navigator.clipboard.writeText(text); return 'copied'; } catch { return 'failed'; }
}
