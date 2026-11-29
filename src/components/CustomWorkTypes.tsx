// « Créer mon type de travail » (module 26, M26.6b) : dans Réglages > Conditions > Types de travail et paie. Enregistre tout de suite (pas besoin du bouton Enregistrer des Conditions).
// Règles : utils/customWorkTypes.ts (copie serveur contrôlée). Stockage : db.saveCustomWorkType / removeCustomWorkType ; le lien avec le stock d'un type existant se change avec db.setCustomWorkTypeStock (utils/workTypeStockEdit.ts).
import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { db } from '../db/store';
import { MEASURES, PAY_MODES, ENTRY_BY, MEASURE_LABEL, PAY_LABEL, ENTRY_LABEL, compatible, describeWorkType, type Measure, type PayMode, type EntryBy, type WorkType } from '../utils/workTypes';
import { CW_MAX_TYPES } from '../utils/customWorkTypes';
import { workRuleLines } from '../utils/workRulesText';
import { findModel } from '../utils/workTypes';
import { fb } from '../utils/actionFeedback';

const input = 'w-full bg-[#141e2a] border border-slate-700 rounded-lg px-3 py-2 min-h-[44px] text-sm text-white focus:outline-none focus:border-emerald-500';

export const CustomWorkTypes: React.FC<{ lang: 'fr' | 'en' }> = ({ lang }) => {
  const t = (fr: string, en: string) => (lang === 'en' ? en : fr);
  const [, force] = useState(0);
  const list = db.getCustomWorkTypes();
  const work = (db.getSettings() as any).company?.work || {};
  const active = [...(findModel(work.business_model)?.types || []), ...list]; // les types que la Feuille du jour propose vraiment
  const [open, setOpen] = useState(false);
  const [fr, setFr] = useState(''); const [en, setEn] = useState('');
  const [measure, setMeasure] = useState<Measure>('quantity');
  const [pay, setPay] = useState<PayMode>('piece');
  const [entry, setEntry] = useState<EntryBy[]>(['admin', 'team_lead']);
  const [ufr, setUfr] = useState('boîte'); const [uen, setUen] = useState('box');
  const [err, setErr] = useState('');
  const [stockMode, setStockMode] = useState<'none' | 'in' | 'out' | 'gap'>('none'); // lien facultatif avec le stock : par défaut AUCUN
  const [stockProduct, setStockProduct] = useState(''); const [stockPer, setStockPer] = useState('1');
  const products = db.getProducts();
  const [editId, setEditId] = useState(''); // type dont on change le lien avec le stock
  const [eMode, setEMode] = useState<'none' | 'in' | 'out' | 'gap'>('none'); const [eProduct, setEProduct] = useState(''); const [ePer, setEPer] = useState('1'); const [eErr, setEErr] = useState('');
  const productName = (id: string) => products.find(p => p.id === id)?.name || t('(produit supprimé)', '(deleted product)');
  const pays = PAY_MODES.filter(p => compatible(measure, p));
  const needsUnit = measure === 'quantity' || pay === 'piece';
  const changeMeasure = (m: Measure) => { setMeasure(m); if (m !== 'quantity') setStockMode('none'); if (!compatible(m, pay)) setPay(PAY_MODES.find(p => compatible(m, p)) || 'fixed'); };
  const toggle = (e: EntryBy) => setEntry(p => (p.includes(e) ? p.filter(x => x !== e) : [...p, e]));
  const save = () => {
    const wantsStock = measure === 'quantity' && stockMode !== 'none';
    if (wantsStock && stockMode !== 'gap' && !stockProduct) { setErr(t('Choisis le produit du stock, ou mets « Aucun lien ».', 'Choose the stock product, or set "No link".')); return; }
    const stock = !wantsStock ? undefined : stockMode === 'gap' ? { mode: 'gap' } : { mode: stockMode, product_id: stockProduct, per_unit: Number(String(stockPer).replace(',', '.')) };
    const r = db.saveCustomWorkType({ name: { fr, en }, measure, pay, entry, ...(needsUnit ? { unit: { fr: ufr, en: uen } } : {}), ...(stock ? { stock } : {}) });
    if (!r.success) { setErr(r.error || t('Refusé.', 'Refused.')); return; }
    setErr(''); setFr(''); setEn(''); setStockMode('none'); setStockProduct(''); setStockPer('1'); setOpen(false); force(n => n + 1);
  };
  const startEdit = (x: WorkType) => { const st = x.stock; setEditId(x.id); setEErr(''); setEMode(!st ? 'none' : st.mode); setEProduct(st && st.mode !== 'gap' ? st.product_id : ''); setEPer(st && st.mode !== 'gap' ? String(st.per_unit).replace('.', ',') : '1'); };
  const saveEdit = () => {
    if ((eMode === 'in' || eMode === 'out') && !eProduct) { setEErr(t('Choisis le produit du stock, ou mets « Aucun lien ».', 'Choose the stock product, or set "No link".')); return; }
    const stock = eMode === 'none' ? undefined : eMode === 'gap' ? ({ mode: 'gap' } as const) : { mode: eMode, product_id: eProduct, per_unit: Number(String(ePer).replace(',', '.')) };
    const r = db.setCustomWorkTypeStock(editId, stock);
    if (!r.success) { setEErr(r.error || t('Refusé.', 'Refused.')); return; }
    setEErr(''); setEditId(''); force(n => n + 1);
  };
  const del = (id: string, name: string) => { if (!window.confirm(t(`Supprimer le type « ${name} » ? Les saisies déjà faites restent.`, `Delete the type "${name}"? Entries already made stay.`))) return; db.removeCustomWorkType(id); force(n => n + 1); };

  return (
    <div data-custom-work-types className="space-y-3 pt-2 border-t border-slate-700">
      <div className="text-slate-200 text-xs font-mono">{t('Mes types de travail', 'My work types')} ({list.length}/{CW_MAX_TYPES})</div>
      {list.length === 0 && <p className="text-[11px] text-slate-400">{t('Aucun pour l\'instant. Crée ton type si ceux du modèle ne conviennent pas.', 'None yet. Create your own if the ones from the model do not fit.')}</p>}
      {active.length > 0 && (
        <div data-work-rules className="rounded-lg border border-slate-700 p-3 space-y-3">
          <div className="text-slate-200 text-xs font-mono">{t('Règles que le site applique, type par type', 'Rules the site applies, type by type')}</div>
          <p className="text-[11px] text-slate-400">{t('Lu depuis tes réglages enregistrés : change le type, le tarif, le retard ou les absences plus bas, enregistre, et le site suit (feuille du jour, calendrier, paie).', 'Read from your saved settings: change the type, rate, lateness or absences below, save, and the site follows (sheet, calendar, pay).')}</p>
          {active.map(x => (
            <div key={x.id} data-work-rule-type={x.id} className="space-y-1">
              <div className="text-sm font-bold text-white">{t(x.name.fr, x.name.en)}</div>
              <ul className="list-disc pl-5 space-y-0.5 text-[11px] text-slate-300">{workRuleLines(x, work, productName).map(l => <li key={l.key}>{t(l.fr, l.en)}</li>)}</ul>
            </div>
          ))}
        </div>
      )}
      <ul className="space-y-2">
        {list.map(x => (
          <li key={x.id} className="rounded-lg border border-slate-700 p-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-bold text-white">{t(x.name.fr, x.name.en)}</div>
                <div className="text-[11px] text-slate-300">{t(describeWorkType(x).fr, describeWorkType(x).en)}</div>
              </div>
              <button type="button" aria-label={t('Supprimer', 'Delete')} onClick={fb('delete', () => del(x.id, x.name.fr))} className="shrink-0 w-11 h-11 -mt-1 -mr-2 flex items-center justify-center text-rose-300 cursor-pointer"><Trash2 className="w-5 h-5" /></button>
            </div>
            {x.measure === 'quantity' && editId !== x.id && (
              <button type="button" data-cwt-edit-stock onClick={() => startEdit(x)} className="min-h-[44px] px-3 rounded-lg border border-slate-600 text-slate-200 text-xs font-semibold cursor-pointer">{t('Changer le lien avec le stock', 'Change the stock link')}</button>
            )}
            {editId === x.id && (
              <fieldset data-cwt-edit-form className="space-y-2 rounded-lg border border-slate-700 p-3"><legend className="px-1 text-xs text-slate-300">{t('Lien avec le stock (facultatif)', 'Link with the stock (optional)')}</legend>
                <p className="text-[11px] text-slate-400">{t('Ne change que les prochaines validations. Les lignes déjà validées et leurs mouvements de stock ne bougent pas.', 'Only changes future validations. Lines already validated and their stock movements do not change.')}</p>
                <select data-cwt-edit-mode value={eMode} onChange={e => setEMode(e.target.value as 'none' | 'in' | 'out' | 'gap')} className={input}>
                  <option value="none">{t('Aucun lien', 'No link')}</option>
                  <option value="in">{t('La production fait monter le stock', 'Production adds to the stock')}</option>
                  <option value="out">{t('Le travail consomme un produit (le stock baisse)', 'The work uses up a product (stock goes down)')}</option>
                  <option value="gap">{t('Seulement un signal si l\'écart est trop grand', 'Only a warning if the gap is too big')}</option>
                </select>
                {(eMode === 'in' || eMode === 'out') && (products.length === 0
                  ? <p className="text-[11px] text-amber-300">{t('Aucun produit dans le stock : crée-le d\'abord dans Stock.', 'No product in the stock: create it in Stock first.')}</p>
                  : <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1"><span className="text-xs text-slate-300">{t('Produit', 'Product')}</span>
                        <select data-cwt-edit-product value={eProduct} onChange={e => setEProduct(e.target.value)} className={input}><option value="">{t('— choisir —', '— choose —')}</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                      <label className="block space-y-1"><span className="text-xs text-slate-300">{t('Quantité par unité faite', 'Quantity per unit done')}</span>
                        <input data-cwt-edit-per inputMode="decimal" value={ePer} onChange={e => setEPer(e.target.value)} className={input} /></label>
                    </div>)}
                {eErr && <div role="alert" className="text-rose-300 text-xs">{eErr}</div>}
                <div className="flex gap-2">
                  <button type="button" data-cwt-edit-save onClick={fb('save', saveEdit)} className="flex-1 min-h-[44px] rounded-lg bg-emerald-600 text-white text-sm font-bold cursor-pointer">{t('Enregistrer le lien', 'Save the link')}</button>
                  <button type="button" onClick={() => { setEditId(''); setEErr(''); }} className="min-h-[44px] px-4 rounded-lg border border-slate-600 text-slate-200 text-sm cursor-pointer">{t('Annuler', 'Cancel')}</button>
                </div>
              </fieldset>
            )}
          </li>
        ))}
      </ul>
      {!open ? (
        <button type="button" data-cwt-open onClick={() => setOpen(true)} disabled={list.length >= CW_MAX_TYPES} className="min-h-[44px] px-3 rounded-lg border border-emerald-600 text-emerald-300 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-40"><Plus className="w-4 h-4" />{t('Créer mon type de travail', 'Create my work type')}</button>
      ) : (
        <div className="rounded-lg border border-slate-700 p-3 space-y-3">
          <label className="block space-y-1"><span className="text-xs text-slate-300">{t('Nom en français', 'Name in French')}</span><input data-cwt-fr value={fr} maxLength={60} onChange={e => setFr(e.target.value)} className={input} placeholder="Emballage" /></label>
          <label className="block space-y-1"><span className="text-xs text-slate-300">{t('Nom en anglais', 'Name in English')}</span><input data-cwt-en value={en} maxLength={60} onChange={e => setEn(e.target.value)} className={input} placeholder="Packing" /></label>
          <label className="block space-y-1"><span className="text-xs text-slate-300">{t('Comment on le mesure', 'How it is measured')}</span>
            <select data-cwt-measure value={measure} onChange={e => changeMeasure(e.target.value as Measure)} className={input}>{MEASURES.map(m => <option key={m} value={m}>{t(MEASURE_LABEL[m].fr, MEASURE_LABEL[m].en)}</option>)}</select></label>
          <label className="block space-y-1"><span className="text-xs text-slate-300">{t('Comment on le paie', 'How it is paid')}</span>
            <select data-cwt-pay value={pay} onChange={e => setPay(e.target.value as PayMode)} className={input}>{pays.map(p => <option key={p} value={p}>{t(PAY_LABEL[p].fr, PAY_LABEL[p].en)}</option>)}</select></label>
          {needsUnit && (
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1"><span className="text-xs text-slate-300">{t('Unité (français)', 'Unit (French)')}</span><input value={ufr} maxLength={20} onChange={e => setUfr(e.target.value)} className={input} /></label>
              <label className="block space-y-1"><span className="text-xs text-slate-300">{t('Unité (anglais)', 'Unit (English)')}</span><input value={uen} maxLength={20} onChange={e => setUen(e.target.value)} className={input} /></label>
            </div>
          )}
          {measure === 'quantity' && (
            <fieldset data-cwt-stock className="space-y-2 rounded-lg border border-slate-700 p-3"><legend className="px-1 text-xs text-slate-300">{t('Lien avec le stock (facultatif)', 'Link with the stock (optional)')}</legend>
              <p className="text-[11px] text-slate-400">{t('Quand une ligne de ce travail est validée, le stock peut bouger tout seul. Par défaut : aucun lien.', 'When a line of this work is validated, the stock can move by itself. Default: no link.')}</p>
              <select data-cwt-stock-mode value={stockMode} onChange={e => setStockMode(e.target.value as 'none' | 'in' | 'out' | 'gap')} className={input}>
                <option value="none">{t('Aucun lien', 'No link')}</option>
                <option value="in">{t('La production fait monter le stock', 'Production adds to the stock')}</option>
                <option value="out">{t('Le travail consomme un produit (le stock baisse)', 'The work uses up a product (stock goes down)')}</option>
                <option value="gap">{t('Seulement un signal si l\'écart est trop grand', 'Only a warning if the gap is too big')}</option>
              </select>
              {(stockMode === 'in' || stockMode === 'out') && (products.length === 0
                ? <p className="text-[11px] text-amber-300">{t('Aucun produit dans le stock : crée-le d\'abord dans Stock.', 'No product in the stock: create it in Stock first.')}</p>
                : <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1"><span className="text-xs text-slate-300">{t('Produit', 'Product')}</span>
                      <select data-cwt-stock-product value={stockProduct} onChange={e => setStockProduct(e.target.value)} className={input}><option value="">{t('— choisir —', '— choose —')}</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                    <label className="block space-y-1"><span className="text-xs text-slate-300">{t('Quantité par unité faite', 'Quantity per unit done')}</span>
                      <input data-cwt-stock-per inputMode="decimal" value={stockPer} onChange={e => setStockPer(e.target.value)} className={input} /></label>
                  </div>)}
            </fieldset>
          )}
          <fieldset className="space-y-1"><legend className="text-xs text-slate-300">{t('Qui le saisit', 'Who enters it')}</legend>
            {ENTRY_BY.map(e => <label key={e} className="flex items-center gap-3 min-h-[44px] text-sm text-slate-200 cursor-pointer"><input type="checkbox" checked={entry.includes(e)} onChange={() => toggle(e)} className="w-5 h-5 accent-emerald-500" />{t(ENTRY_LABEL[e].fr, ENTRY_LABEL[e].en)}</label>)}
          </fieldset>
          {err && <div role="alert" className="text-rose-300 text-xs">{err}</div>}
          <div className="flex gap-2">
            <button type="button" data-cwt-save onClick={fb('create', save)} className="flex-1 min-h-[44px] rounded-lg bg-emerald-600 text-white text-sm font-bold cursor-pointer">{t('Créer', 'Create')}</button>
            <button type="button" onClick={() => { setOpen(false); setErr(''); }} className="min-h-[44px] px-4 rounded-lg border border-slate-600 text-slate-200 text-sm cursor-pointer">{t('Annuler', 'Cancel')}</button>
          </div>
        </div>
      )}
    </div>
  );
};
