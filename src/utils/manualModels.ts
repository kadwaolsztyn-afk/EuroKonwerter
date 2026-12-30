import { DocumentRow, ImportedDocument } from '../types';

export const MANUAL_PINNED_MODELS_KEY = 'carlamps_manual_pinned_models';

/**
 * Generates a normalized unique signature for a vehicle entry based on brand, model and production years.
 */
export function getManualModelSignature(row: Pick<DocumentRow, 'brand' | 'model' | 'years'>): string {
  return `${(row.brand || '').trim()}|||${(row.model || '').trim()}|||${(row.years || '').trim()}`.toLowerCase();
}

/**
 * Computes unique brand count across catalog rows.
 */
export function computeBrandsCount(rows: DocumentRow[]): number {
  const set = new Set<string>();
  for (const r of rows) {
    const b = (r.brand || '').trim();
    if (b && b !== '-' && !/^\d+[\.\)]?$/.test(b)) {
      set.add(b.toLowerCase());
    }
  }
  return set.size;
}

/**
 * Reads permanently pinned manual car models from localStorage.
 */
export function getLocalManualPinnedModels(): DocumentRow[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(MANUAL_PINNED_MODELS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r) => r && typeof r === 'object' && r.brand && r.model)
      .map((r) => ({ ...r, isManualPinned: true }));
  } catch {
    return [];
  }
}

/**
 * Writes permanently pinned manual car models to localStorage.
 */
export function saveLocalManualPinnedModels(models: DocumentRow[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const normalized = models.map((m) => ({ ...m, isManualPinned: true }));
    window.localStorage.setItem(MANUAL_PINNED_MODELS_KEY, JSON.stringify(normalized));
  } catch (err) {
    console.warn('Could not persist manual pinned models in localStorage:', err);
  }
}

/**
 * Upserts a manually added car model into localStorage and persists it on the server.
 */
export async function upsertManualPinnedModel(row: DocumentRow): Promise<DocumentRow[]> {
  const pinnedRow: DocumentRow = {
    ...row,
    brand: (row.brand || '').trim(),
    model: (row.model || '').trim(),
    years: (row.years || '').trim() || '-',
    factoryCode: (row.factoryCode || '').trim() || '-',
    isManualPinned: true,
  };

  const current = getLocalManualPinnedModels();
  const sig = getManualModelSignature(pinnedRow);
  const existingIdx = current.findIndex((item) => getManualModelSignature(item) === sig);

  let nextList: DocumentRow[];
  if (existingIdx >= 0) {
    nextList = current.map((item, idx) => (idx === existingIdx ? { ...item, ...pinnedRow, isManualPinned: true } : item));
  } else {
    nextList = [...current, pinnedRow];
  }

  saveLocalManualPinnedModels(nextList);

  try {
    const res = await fetch('/api/manual-models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: pinnedRow }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.success && Array.isArray(data.models)) {
        saveLocalManualPinnedModels(data.models);
        return data.models;
      }
    }
  } catch {
    // Non-blocking in offline/static builds; localStorage already holds the pinned model
  }

  return nextList;
}

/**
 * Updates local & server pinned copies whenever any row in the catalog is edited (only updates rows that are pinned).
 */
export function syncUpdatedPinnedRowsFromCatalog(rows: DocumentRow[]): void {
  const current = getLocalManualPinnedModels();
  if (current.length === 0) return;

  const pinnedSigSet = new Set(current.map((m) => getManualModelSignature(m)));
  let changed = false;
  const updatedPinnedMap = new Map<string, DocumentRow>();

  for (const m of current) {
    updatedPinnedMap.set(getManualModelSignature(m), m);
  }

  for (const row of rows) {
    const sig = getManualModelSignature(row);
    if (row.isManualPinned || pinnedSigSet.has(sig)) {
      const prev = updatedPinnedMap.get(sig);
      const next: DocumentRow = { ...row, isManualPinned: true };
      if (!prev || JSON.stringify(prev) !== JSON.stringify(next)) {
        updatedPinnedMap.set(sig, next);
        changed = true;
        // Fire-and-forget server sync for the edited pinned row
        fetch('/api/manual-models', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: next }),
        }).catch(() => {});
      }
    }
  }

  if (changed) {
    saveLocalManualPinnedModels(Array.from(updatedPinnedMap.values()));
  }
}

/**
 * Explicitly unpins/deletes a manually pinned car model (when deleted by Settings user).
 */
export async function removeManualPinnedModel(row: Pick<DocumentRow, 'brand' | 'model' | 'years'>): Promise<DocumentRow[]> {
  const sig = getManualModelSignature(row);
  const current = getLocalManualPinnedModels();
  const nextList = current.filter((item) => getManualModelSignature(item) !== sig);
  saveLocalManualPinnedModels(nextList);

  try {
    const res = await fetch('/api/manual-models', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: row.brand,
        model: row.model,
        years: row.years,
        signature: sig,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.success && Array.isArray(data.models)) {
        saveLocalManualPinnedModels(data.models);
        return data.models;
      }
    }
  } catch {
    // Non-blocking
  }

  return nextList;
}

/**
 * Synchronizes pinned models between server and localStorage (union merge so neither device loses pinned cars).
 */
export async function syncManualPinnedModelsFromServer(): Promise<DocumentRow[]> {
  const localModels = getLocalManualPinnedModels();
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);
    const res = await fetch('/api/manual-models', {
      headers: { 'Cache-Control': 'no-cache' },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) return localModels;
    const data = await res.json();
    if (!data || !data.success || !Array.isArray(data.models)) return localModels;

    const serverModels: DocumentRow[] = data.models.map((m: DocumentRow) => ({
      ...m,
      isManualPinned: true,
    }));

    const bySig = new Map<string, DocumentRow>();
    for (const sm of serverModels) {
      bySig.set(getManualModelSignature(sm), sm);
    }

    const missingOnServer: DocumentRow[] = [];
    for (const lm of localModels) {
      const sig = getManualModelSignature(lm);
      if (!bySig.has(sig)) {
        bySig.set(sig, lm);
        missingOnServer.push(lm);
      }
    }

    const merged = Array.from(bySig.values());
    saveLocalManualPinnedModels(merged);

    // Push any locally pinned cars that weren't yet on the server
    for (const missing of missingOnServer) {
      fetch('/api/manual-models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: missing }),
      }).catch(() => {});
    }

    return merged;
  } catch {
    return localModels;
  }
}

/**
 * Ensures every permanently pinned manual vehicle is present inside the given ImportedDocument,
 * surviving all imports (replace/append), resets, backups, and GitHub/URL syncs.
 */
export function mergeManualPinnedModelsIntoDocument(
  doc: ImportedDocument,
  overridePinned?: DocumentRow[]
): ImportedDocument {
  if (!doc || !Array.isArray(doc.rows)) return doc;

  const localPinned = overridePinned ?? getLocalManualPinnedModels();
  const inlinePinned = doc.rows.filter((r) => r && r.isManualPinned);

  // Merge inline pinned rows into localStorage so pulled/imported pinned rows are also remembered locally
  const pinnedBySig = new Map<string, DocumentRow>();
  for (const r of inlinePinned) {
    pinnedBySig.set(getManualModelSignature(r), { ...r, isManualPinned: true });
  }
  for (const r of localPinned) {
    pinnedBySig.set(getManualModelSignature(r), { ...r, isManualPinned: true });
  }

  const allPinned = Array.from(pinnedBySig.values());
  if (allPinned.length > 0 && !overridePinned) {
    if (localPinned.length !== allPinned.length) {
      saveLocalManualPinnedModels(allPinned);
    }
  }

  if (allPinned.length === 0) {
    return doc;
  }

  const rows = [...doc.rows];
  const existingSigToIndex = new Map<string, number>();
  let maxId = 0;

  rows.forEach((r, idx) => {
    if (typeof r.id === 'number' && r.id > maxId) {
      maxId = r.id;
    }
    const sig = getManualModelSignature(r);
    if (!existingSigToIndex.has(sig)) {
      existingSigToIndex.set(sig, idx);
    }
  });

  const usedIds = new Set<number>(rows.map((r) => r.id).filter((id): id is number => typeof id === 'number'));

  for (const pinned of allPinned) {
    const sig = getManualModelSignature(pinned);
    const existingIdx = existingSigToIndex.get(sig);

    if (existingIdx !== undefined) {
      const existing = rows[existingIdx];
      rows[existingIdx] = {
        ...pinned,
        ...existing,
        bumperRemovalRequired: existing.bumperRemovalRequired ?? pinned.bumperRemovalRequired,
        fogLightBumperRemovalRequired: existing.fogLightBumperRemovalRequired ?? pinned.fogLightBumperRemovalRequired,
        imageUrl: existing.imageUrl || pinned.imageUrl,
        multimediaVersion: existing.multimediaVersion || pinned.multimediaVersion,
        multimediaPriceClient: existing.multimediaPriceClient || pinned.multimediaPriceClient,
        multimediaPriceBroker: existing.multimediaPriceBroker || pinned.multimediaPriceBroker,
        multimediaImageUrl: existing.multimediaImageUrl || pinned.multimediaImageUrl,
        multimediaNotes: existing.multimediaNotes || pinned.multimediaNotes,
        multimediaItems:
          existing.multimediaItems && existing.multimediaItems.length > 0
            ? existing.multimediaItems
            : pinned.multimediaItems,
        isManualPinned: true,
      };
    } else {
      let nextId = typeof pinned.id === 'number' && pinned.id > 0 && !usedIds.has(pinned.id)
        ? pinned.id
        : ++maxId;
      while (usedIds.has(nextId)) {
        nextId = ++maxId;
      }
      usedIds.add(nextId);

      rows.push({
        ...pinned,
        id: nextId,
        lp: String(rows.length + 1),
        isManualPinned: true,
      });
      existingSigToIndex.set(sig, rows.length - 1);
    }
  }

  return {
    ...doc,
    rows,
    totalRows: rows.length,
    brandsCount: computeBrandsCount(rows),
  };
}
