// Caisse du vendeur : fenêtre « Nouveau produit » (seulement si le responsable l'a autorisé sur sa fiche). 4 champs : photo, nom, quantité, prix de vente.
// « Enregistrer » ferme ; « Enregistrer et ajouter un autre » vide les champs et remet le curseur sur le nom. Entrée passe au champ suivant ; Entrée dans la quantité = ajouter un autre.
// Le produit va dans le stockage du vendeur (le serveur décide). Sans réseau : on le dit, les champs sont gardés. Même demande renvoyée = un seul produit (identifiant gardé).
// Téléphone : la fenêtre s'affiche EN HAUT, dans la zone que le clavier n'atteint pas (utils/useVisualViewport.ts) ; les boutons restent en bas de cette zone ; le clavier ne s'ouvre JAMAIS tout seul (seulement au toucher d'un champ).
// Utilisé par : views/PosSellerPage.tsx. Règles pures : utils/posSellerAdd.ts. Contrôlé par : npm run check:pos-seller. FR/EN avec t(fr, en).
import React, { useRef, useState } from 'react';
import { groupDigits, ungroupDigits } from '../../utils/formatUtils';
import { Camera, X } from 'lucide-react';
import { db } from '../../db/store';
import { SafeImage } from '../SafeImage';
import { compressImageKeepRatio } from '../../utils/imageUtils';
import { checkAddDraft, newProductId } from '../../utils/posSellerAdd';
import { finePointer } from '../../utils/finePointer';
import { useZoneGrid } from '../../utils/useZoneGrid';
import { useVisualViewportBox } from '../../utils/useVisualViewport';
import { ZoneOrderSelect, ZonePicker } from '../ZonePicker';
import { zonesByNumber } from '../../utils/zonePlan';

type T = (fr: string, en: string) => string;

export const PosSellerAddProduct: React.FC<{ spaceName?: string; storageId?: string | null; zoneProducts?: { name?: string; zone_id?: string; zone_order?: number }[]; onAdded: () => void; onClose: () => void; t: T }> = ({ spaceName, storageId, zoneProducts, onAdded, onClose, t }) => {
  const box = useVisualViewportBox(); // zone visible au-dessus du clavier
  const grid = useZoneGrid(storageId || 'main'); // les zones du stockage du vendeur ; hors ligne : « Accueil » seule, le choix reste caché
  const [zone, setZone] = useState(''); // vide = « Accueil »
  const [order, setOrder] = useState(''); // numéro dans la zone ; vide = « À la fin » (sans numéro)
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('');
  const [photo, setPhoto] = useState('');
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const idRef = useRef(newProductId());
  const nameRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setError(''); setPhotoBusy(true);
    try {
      const r = await db.posUpload(await compressImageKeepRatio(file, 900));
      if (r.ok && r.url) setPhoto(r.url); else setError(r.error || t('Photo non envoyée. Vérifiez la connexion et réessayez.', 'Photo not sent. Check the connection and try again.'));
    } catch { setError(t('Image illisible.', 'Unreadable image.')); } finally { setPhotoBusy(false); }
  };

  const save = async (another: boolean) => {
    if (busy || photoBusy) return;
    setError(''); setDone('');
    const v = checkAddDraft({ name, price, qty });
    if (!v.ok) {
      setError(v.error === 'name' ? t('Écrivez le nom du produit.', 'Write the product name.') : v.error === 'price' ? t('Le prix de vente doit être un nombre entier, plus grand que 0.', 'The selling price must be a whole number above 0.') : t('La quantité doit être un nombre entier.', 'The quantity must be a whole number.'));
      const bad = (v.error === 'name' ? nameRef : v.error === 'price' ? priceRef : qtyRef).current;
      if (finePointer()) bad?.focus(); // ordinateur : le curseur va dans le champ ; téléphone : on le montre SANS ouvrir le clavier
      else bad?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      return;
    }
    setBusy(true);
    const r = await db.posProductAdd({ product_id: idRef.current, name: v.clean.name, sell_price_ar: v.clean.sell_price_ar, qty: v.clean.qty, photo_url: photo, zone_id: zone, zone_order: order ? Number(order) : undefined });
    setBusy(false);
    if (!r.ok) { setError(r.status === 0 ? t('Pas de réseau : rien n\'est parti. Vos champs sont gardés, réessayez.', 'No network: nothing was sent. Your fields are kept, try again.') : (r.error || t('Ajout impossible.', 'Could not add.'))); return; }
    onAdded();
    if (another) {
      idRef.current = newProductId();
      setName(''); setPrice(''); setQty(''); setPhoto(''); setOrder(''); // la zone reste, le numéro revient à « À la fin »
      setDone(`✓ ${v.clean.name} ${t('ajouté', 'added')}`);
      if (finePointer()) setTimeout(() => nameRef.current?.focus(), 0); // tablette : le clavier ne remonte pas tout seul, on touche « Nom » quand on veut
    } else onClose();
  };

  const next = (ref: React.RefObject<HTMLInputElement | null>) => (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); ref.current?.focus(); } };
  const field = 'w-full min-h-[48px] rounded-lg border border-slate-600 bg-slate-900 px-3 text-base text-white';

  return (
    <div className="fixed left-0 right-0 z-[120] box-border bg-black/70 flex items-start sm:items-center justify-center" style={{ top: box.top, height: box.height, paddingTop: 'env(safe-area-inset-top, 0px)' }} role="dialog" aria-modal="true" aria-label={t('Nouveau produit', 'New product')} data-pos-add-product>
      <div className="w-full sm:max-w-md max-h-full min-h-0 flex flex-col rounded-b-3xl sm:rounded-3xl border border-slate-700 bg-[#0b1220] text-slate-100 shadow-2xl" data-pos-add-sheet>
       <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 space-y-3" data-pos-add-scroll onFocusCapture={e => { const el = e.target as HTMLElement; setTimeout(() => el.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 300); }}>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1"><h2 className="text-lg font-bold">{t('Nouveau produit', 'New product')}</h2>{spaceName && <p className="text-xs text-slate-400">{t('Ajouté dans', 'Added to')} « {spaceName} »</p>}</div>
          <button type="button" onClick={onClose} aria-label={t('Fermer', 'Close')} className="min-h-[44px] min-w-[44px] -mt-1 -mr-1 flex items-center justify-center text-slate-300" data-pos-add-close><X className="w-5 h-5" /></button>
        </div>

        <div className="flex items-center gap-3">
          <label className="relative shrink-0 w-20 h-20 rounded-xl border border-dashed border-slate-500 bg-slate-900 flex items-center justify-center overflow-hidden cursor-pointer" data-pos-add-photo>
            {photo ? <SafeImage src={photo} alt="" className="w-full h-full object-cover" /> : <Camera className={`w-7 h-7 ${photoBusy ? 'animate-pulse text-sky-300' : 'text-slate-300'}`} aria-hidden="true" />}
            <input type="file" accept="image/*" className="absolute inset-0 opacity-0 cursor-pointer" aria-label={t('Photo du produit', 'Product photo')} onChange={e => { void pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <div className="min-w-0 flex-1">
            <label className="block text-xs text-slate-300 mb-1" htmlFor="pos-add-name">{t('Nom', 'Name')}</label>
            <input id="pos-add-name" ref={nameRef} autoFocus={finePointer()} value={name} onChange={e => setName(e.target.value)} onKeyDown={next(priceRef)} enterKeyHint="next" maxLength={80} className={field} data-pos-add-name />
          </div>
        </div>
        <p className="text-[11px] text-slate-400 -mt-1">{photoBusy ? t('Envoi de la photo…', 'Sending the photo…') : t('Photo : touchez le carré (facultatif).', 'Photo: tap the square (optional).')}</p>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-300 mb-1" htmlFor="pos-add-price">{t('Prix de vente (Ar)', 'Selling price (Ar)')}</label>
            <input id="pos-add-price" ref={priceRef} inputMode="numeric" value={groupDigits(price)} onChange={e => setPrice(ungroupDigits(e.target.value).replace(/\D/g, ''))} onKeyDown={next(qtyRef)} enterKeyHint="next" className={field} data-pos-add-price />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1" htmlFor="pos-add-qty">{t('Quantité en stock', 'Quantity in stock')}</label>
            <input id="pos-add-qty" ref={qtyRef} inputMode="numeric" value={groupDigits(qty)} onChange={e => setQty(ungroupDigits(e.target.value).replace(/\D/g, ''))} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void save(true); } }} enterKeyHint="done" className={field} data-pos-add-qty />
          </div>
        </div>

        {zonesByNumber(grid).length > 1 && (
          <div className="grid grid-cols-2 gap-3" data-pos-add-zone-row>
            <ZonePicker grid={grid} value={zone} onChange={z => { setZone(z); setOrder(''); }} t={t} className="w-full min-h-[48px] rounded-xl border border-slate-700 bg-slate-900/60 px-3 text-white mt-1" />
            <ZoneOrderSelect grid={grid} zone={zone} products={zoneProducts ?? []} value={order} onChange={setOrder} t={t} className="w-full min-h-[48px] rounded-xl border border-slate-700 bg-slate-900/60 px-3 text-white mt-1" />
          </div>
        )}

        {error && <p role="alert" className="text-sm text-red-300" data-pos-add-error>{error}</p>}
        {done && !error && <p role="status" className="text-sm text-emerald-300" data-pos-add-done>{done}</p>}
       </div>

        <div className="shrink-0 grid grid-cols-2 gap-2 border-t border-slate-700 p-3 rounded-b-3xl bg-[#0b1220]" data-pos-add-footer>
          <button type="button" onClick={() => void save(false)} disabled={busy || photoBusy} className="min-h-[48px] rounded-xl bg-emerald-600 text-white font-bold disabled:opacity-50" data-pos-add-save>{busy ? t('Envoi…', 'Sending…') : t('Enregistrer', 'Save')}</button>
          <button type="button" onClick={() => void save(true)} disabled={busy || photoBusy} className="min-h-[48px] rounded-xl border border-emerald-500 text-emerald-100 font-semibold disabled:opacity-50" data-pos-add-another>{t('Enregistrer et ajouter un autre', 'Save and add another')}</button>
        </div>
      </div>
    </div>
  );
};
