// Réglages de la Caisse → « Zones » : la VUE PLAN (toute la grille d'un coup, un toucher ouvre la zone sur la page de vente) et la MODIFICATION du plan
// (ajouter ou enlever une ligne ou une colonne ; créer, déplacer, renommer, colorer, bloquer ou supprimer une zone). « Accueil » ne se supprime ni ne se bloque.
// Chaque changement est enregistré tout de suite par le serveur (route pos-plan-save, avec la version de départ) ; sans réseau ou refusé : rien ne change à l'écran.
// Règles : utils/zonePlan.ts. Utilisé par : views/PosSellerPage.tsx. Contrôlé par : npm run check:zone-plan.
import React, { useEffect, useRef, useState } from 'react';
import { Lock, Move, Plus, Trash2 } from 'lucide-react';
import { db } from '../../db/store';
import { PosSettingsAction, PosSettingsSection } from './PosSettingsPage';
import { readZoneCache, writeZoneCache } from '../../utils/useZoneGrid';
import {
  HOME_ID, ZONE_COLORS, addCol, addRow, addZone, defaultGrid, finishName, moveZone, recolorZone, removeCol, removeRow, removeZone, renameZone, setBlocked, slotOf, zoneById, zoneFor,
  type ZoneGrid,
} from '../../utils/zonePlan';

type T = (fr: string, en: string) => string;
const textOn = (hex: string): string => { const n = parseInt(hex.slice(1), 16); const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; return l > 0.6 ? '#0f172a' : '#ffffff'; };
const ctl = 'min-h-[44px] px-3 rounded-xl border border-slate-600 bg-slate-900/60 text-sm font-semibold text-slate-100 disabled:opacity-40 flex items-center justify-center gap-1';

export const PosZonePlanEditor: React.FC<{ storageId: string | null; storageName?: string; products: { id: string; zone_id?: string }[]; onOpenZone: (zoneId: string) => void; t: T }> = ({ storageId, storageName, products, onOpenZone, t }) => {
  const [grid, setGrid] = useState<ZoneGrid>(() => (storageId ? readZoneCache(storageId) : defaultGrid()));
  const [floors, setFloors] = useState<unknown[]>([]);
  const [version, setVersion] = useState(0);
  const [loaded, setLoaded] = useState<'loading' | 'ready' | 'offline'>('loading');
  const [mode, setMode] = useState<'view' | 'edit'>('view');
  const [sel, setSel] = useState<number | null>(null); // case choisie (mode « Modifier »)
  const [moving, setMoving] = useState<string | null>(null); // zone qu'on est en train de déplacer
  const [name, setName] = useState('');
  const [color, setColor] = useState(ZONE_COLORS[0]);
  const [confirmDel, setConfirmDel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);

  useEffect(() => {
    let on = true;
    setLoaded('loading'); setSel(null); setMoving(null);
    if (!storageId) { setLoaded('offline'); return; }
    setGrid(readZoneCache(storageId));
    void db.posSellerZones(storageId).then(r => {
      if (!on) return;
      if (r.ok) { setGrid(r.grid); setFloors(r.floors); setVersion(r.version); setLoaded('ready'); writeZoneCache(storageId, r.grid); } else setLoaded('offline');
    }).catch(() => { if (on) setLoaded('offline'); });
    return () => { on = false; };
  }, [storageId]);

  const canEdit = loaded === 'ready' && !!storageId;
  const count = (zoneId: string): number => products.filter(p => zoneFor(grid, p.zone_id) === zoneId).length;

  /** Enregistre un nouveau plan. Refusé (réseau, droits) : on revient à l'ancien. Conflit (modifié ailleurs) : on prend celui du serveur. */
  const commit = async (next: ZoneGrid): Promise<boolean> => {
    if (!storageId || busy || !canEdit) return false;
    setBusy(true); setMsg('');
    const before = grid; setGrid(next);
    let r: Awaited<ReturnType<typeof db.posSellerZonesSave>>;
    try { r = await db.posSellerZonesSave(storageId, next, floors, version); } catch { r = { ok: false, status: 0, conflict: false, grid: before, floors, version }; }
    if (!live.current) return r.ok && !r.conflict;
    setBusy(false);
    if (!r.ok) { setGrid(before); setMsg(t('Pas enregistré (réseau ou droits) : rien n\'a changé.', 'Not saved (network or rights): nothing changed.')); return false; }
    setGrid(r.grid); setFloors(r.floors); setVersion(r.version); writeZoneCache(storageId, r.grid);
    if (r.conflict) { setMsg(t('Le plan avait été modifié ailleurs : voici la version à jour. Refais ton changement.', 'The plan was changed elsewhere: here is the latest version. Redo your change.')); return false; }
    return true;
  };

  const pickSlot = (i: number) => {
    setMsg(''); setConfirmDel(false);
    const id = grid.slots[i];
    if (mode === 'view') { if (id) onOpenZone(id); return; }
    if (moving) { const m = moving; setMoving(null); void commit(moveZone(grid, m, i)).then(() => setSel(i)); return; }
    setSel(i); setName(id ? zoneById(grid, id)?.name ?? '' : ''); setColor(id ? zoneById(grid, id)?.color ?? ZONE_COLORS[0] : ZONE_COLORS[grid.zones.length % ZONE_COLORS.length]);
  };

  const selId = sel !== null ? grid.slots[sel] ?? null : null;
  const selZone = selId ? zoneById(grid, selId) : undefined;
  const adds = { row: addRow(grid), col: addCol(grid), rmRow: removeRow(grid), rmCol: removeCol(grid) };
  const run = (next: ZoneGrid | null) => { if (next) void commit(next); };

  return (
    <div className="space-y-3" data-pos-zone-editor>
      <PosSettingsSection title={`${t('Plan de zones', 'Zone plan')}${storageName ? ` — ${storageName}` : ''}`}>
        <div className="flex gap-2" role="group" aria-label={t('Vue plan ou modification', 'Plan view or editing')}>
          <button type="button" aria-pressed={mode === 'view'} onClick={() => { setMode('view'); setSel(null); setMoving(null); setMsg(''); }} data-pos-zone-mode="view" className={`${ctl} flex-1 ${mode === 'view' ? '!bg-sky-700 !border-sky-700 !text-white' : ''}`}>{t('Vue plan', 'Plan view')}</button>
          <button type="button" aria-pressed={mode === 'edit'} onClick={() => { setMode('edit'); setMsg(''); }} disabled={!canEdit} data-pos-zone-mode="edit" className={`${ctl} flex-1 ${mode === 'edit' ? '!bg-sky-700 !border-sky-700 !text-white' : ''}`}>{t('Modifier le plan', 'Edit the plan')}</button>
        </div>
        {loaded === 'loading' && <p className="text-sm text-slate-400" role="status">{t('Chargement du plan…', 'Loading the plan…')}</p>}
        {loaded === 'offline' && <p className="text-sm text-amber-300" role="status" data-pos-zone-offline>{t('Pas de réseau : voici le dernier plan connu. On ne peut pas le modifier maintenant.', 'No network: this is the last known plan. It cannot be changed now.')}</p>}
        {mode === 'view' && <p className="text-sm text-slate-300">{t('Touche une zone pour l\'ouvrir sur la page de vente.', 'Tap a zone to open it on the sale page.')}</p>}
        {mode === 'edit' && !moving && <p className="text-sm text-slate-300">{t('Touche une zone pour la modifier, ou une case vide pour créer une zone.', 'Tap a zone to edit it, or an empty cell to create a zone.')}</p>}
        {moving && <p role="status" className="text-sm text-amber-300" data-pos-zone-moving>{t(`Touche la case où mettre « ${zoneById(grid, moving)?.name ?? ''} ».`, `Tap the cell where to put “${zoneById(grid, moving)?.name ?? ''}”.`)} <button type="button" onClick={() => setMoving(null)} className="underline">{t('Annuler', 'Cancel')}</button></p>}

        <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${grid.cols}, minmax(0, 1fr))` }} data-pos-zone-grid>
          {grid.slots.map((id, i) => {
            const z = id ? zoneById(grid, id) : undefined;
            const picked = mode === 'edit' && sel === i;
            return z ? (
              <button key={i} type="button" onClick={() => pickSlot(i)} data-pos-zone-tile={z.id} aria-label={`${z.name}${z.status === 'blocked' ? ` (${t('bloquée', 'blocked')})` : ''}, ${count(z.id)} ${t('produits', 'products')}`}
                style={{ background: z.color, color: textOn(z.color) }} className={`min-h-[84px] rounded-xl p-2 text-left flex flex-col justify-between ${z.status === 'blocked' ? 'opacity-60' : ''} ${picked ? 'ring-4 ring-sky-400' : ''}`}>
                <span className="font-bold text-sm leading-tight break-words">{z.name}{z.status === 'blocked' && <Lock className="inline w-3.5 h-3.5 ml-1" aria-hidden="true" />}</span>
                <span className="text-xs opacity-80">{count(z.id)} {t('produits', 'products')}</span>
              </button>
            ) : (
              <button key={i} type="button" onClick={() => pickSlot(i)} disabled={mode === 'view' && !moving} aria-label={t('Case vide', 'Empty cell')} data-pos-zone-empty
                className={`min-h-[84px] rounded-xl border-2 border-dashed border-slate-600 text-slate-500 flex items-center justify-center ${picked ? 'ring-4 ring-sky-400' : ''}`}>{mode === 'edit' ? <Plus className="w-5 h-5" aria-hidden="true" /> : null}</button>
            );
          })}
        </div>
        {msg && <p role="alert" className="text-sm text-amber-300" data-pos-zone-msg>{msg}</p>}
      </PosSettingsSection>

      {mode === 'edit' && canEdit && (
        <PosSettingsSection title={t('Lignes et colonnes', 'Rows and columns')} data="data-pos-zone-size">
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy || !adds.row} onClick={() => run(adds.row)} data-pos-zone-add-row className={ctl}>{t('+ Ligne', '+ Row')}</button>
            <button type="button" disabled={busy || !adds.col} onClick={() => run(adds.col)} data-pos-zone-add-col className={ctl}>{t('+ Colonne', '+ Column')}</button>
            <button type="button" disabled={busy || !adds.rmRow} onClick={() => run(adds.rmRow)} data-pos-zone-rm-row className={ctl}>{t('− Ligne', '− Row')}</button>
            <button type="button" disabled={busy || !adds.rmCol} onClick={() => run(adds.rmCol)} data-pos-zone-rm-col className={ctl}>{t('− Colonne', '− Column')}</button>
          </div>
          <p className="text-xs text-slate-400">{t(`${grid.cols} colonnes × ${grid.rows} lignes (6 × 6 au plus). On n'enlève que la dernière ligne ou colonne, et seulement si elle est vide.`, `${grid.cols} columns × ${grid.rows} rows (6 × 6 at most). Only the last row or column can be removed, and only if it is empty.`)}</p>
        </PosSettingsSection>
      )}

      {mode === 'edit' && canEdit && sel !== null && !moving && (
        <PosSettingsSection title={selZone ? t('Modifier la zone', 'Edit the zone') : t('Nouvelle zone', 'New zone')} data="data-pos-zone-panel">
          <label className="block text-xs text-slate-400">{t('Nom', 'Name')}
            <input value={name} maxLength={24} onChange={e => setName(e.target.value)} data-pos-zone-name placeholder={t('Nom de la zone', 'Zone name')}
              onBlur={() => { if (selZone && selId && name.trim() !== selZone.name) void commit(finishName(renameZone(grid, selId, name), selId)); }}
              onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
              className="w-full min-h-[48px] rounded-xl border border-slate-700 bg-slate-900/60 px-3 text-white mt-1" />
          </label>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('Couleur', 'Colour')}>
            {ZONE_COLORS.map(c => (
              <button key={c} type="button" aria-label={c} aria-pressed={(selZone ? selZone.color : color) === c} data-pos-zone-color={c}
                onClick={() => { if (selZone && selId) { void commit(recolorZone(grid, selId, c)); } setColor(c); }}
                style={{ background: c }} className={`w-11 h-11 rounded-full border-2 ${(selZone ? selZone.color : color) === c ? 'border-white ring-2 ring-sky-400' : 'border-slate-600'}`} />
            ))}
          </div>
          {!selZone && (
            <PosSettingsAction data="data-pos-zone-create" disabled={busy} onClick={() => { const r = addZone(grid, sel, name, color); if (!r) { setMsg(t('Impossible de créer la zone ici.', 'Cannot create a zone here.')); return; } void commit(r.grid).then(ok => { if (ok) { setName(zoneById(r.grid, r.zoneId)?.name ?? ''); setSel(slotOf(r.grid, r.zoneId)); } }); }}>
              <Plus className="w-5 h-5" aria-hidden="true" />{t('Créer la zone', 'Create the zone')}
            </PosSettingsAction>
          )}
          {selZone && selId && (
            <>
              {selId === HOME_ID
                ? <p className="text-xs text-slate-400" data-pos-zone-home-note>{t('« Accueil » ne peut être ni bloquée ni supprimée : elle reçoit les produits sans zone.', '“Home” cannot be blocked or deleted: it holds the products without a zone.')}</p>
                : <PosSettingsAction data="data-pos-zone-block" disabled={busy} onClick={() => void commit(setBlocked(grid, selId, selZone.status !== 'blocked'))}>
                    <Lock className="w-5 h-5" aria-hidden="true" />{selZone.status === 'blocked' ? t('Débloquer la zone', 'Unblock the zone') : t('Bloquer la zone (ses produits ne se vendent plus)', 'Block the zone (its products stop being sold)')}
                  </PosSettingsAction>}
              <PosSettingsAction data="data-pos-zone-move" disabled={busy} onClick={() => setMoving(selId)}><Move className="w-5 h-5" aria-hidden="true" />{t('Déplacer la zone', 'Move the zone')}</PosSettingsAction>
              <PosSettingsAction data="data-pos-zone-open" onClick={() => onOpenZone(selId)}>{t('Ouvrir cette zone sur la page de vente', 'Open this zone on the sale page')}</PosSettingsAction>
              {selId !== HOME_ID && (confirmDel
                ? <div className="space-y-2" data-pos-zone-confirm>
                    <p className="text-sm text-red-300">{t(`Supprimer « ${selZone.name} » ? Ses ${count(selId)} produits reviennent dans « Accueil » (rien n'est effacé).`, `Delete “${selZone.name}”? Its ${count(selId)} products go back to “Home” (nothing is erased).`)}</p>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => setConfirmDel(false)} className={ctl}>{t('Non, garder', 'No, keep')}</button>
                      <button type="button" disabled={busy} onClick={() => { const r = removeZone(grid, selId); if (r) void commit(r).then(ok => { if (ok) { setSel(null); setConfirmDel(false); } }); }} data-pos-zone-delete-yes className={`${ctl} !border-red-500/60 !text-red-300`}>{t('Oui, supprimer', 'Yes, delete')}</button>
                    </div>
                  </div>
                : <PosSettingsAction data="data-pos-zone-delete" tone="danger" onClick={() => setConfirmDel(true)}><Trash2 className="w-5 h-5" aria-hidden="true" />{t('Supprimer la zone', 'Delete the zone')}</PosSettingsAction>)}
            </>
          )}
        </PosSettingsSection>
      )}
    </div>
  );
};
