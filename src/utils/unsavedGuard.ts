/**
 * Tracks unsaved financial input across the app and keeps form drafts
 * alive when the user switches language/theme, navigates between screens,
 * or the page is reloaded (e.g. after an app update).
 *
 * - Dirty registry: used to block/postpone app updates and to warn on unload.
 * - Draft store: in-memory first, mirrored to sessionStorage when available
 *   (wrapped in try/catch because storage can be unavailable).
 */

type Listener = (dirty: boolean) => void;

const dirtySources = new Set<string>();
const listeners = new Set<Listener>();

export function setUnsaved(source: string, dirty: boolean): void {
  const before = dirtySources.size > 0;
  if (dirty) dirtySources.add(source);
  else dirtySources.delete(source);
  const after = dirtySources.size > 0;
  if (before !== after) {
    for (const l of listeners) l(after);
  }
}

export function hasUnsavedChanges(): boolean {
  return dirtySources.size > 0;
}

export function subscribeUnsaved(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Test helper. */
export function resetUnsavedForTest(): void {
  dirtySources.clear();
  memoryDrafts.clear();
}

// ------------------------------------------------------------------
// Drafts
// ------------------------------------------------------------------

const DRAFT_PREFIX = 'pharmacy-draft:';
const memoryDrafts = new Map<string, unknown>();

function getSession(): Storage | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
  } catch {
    return null;
  }
}

export function saveDraft<T>(key: string, value: T): void {
  memoryDrafts.set(key, value);
  const s = getSession();
  if (!s) return;
  try {
    s.setItem(DRAFT_PREFIX + key, JSON.stringify(value));
  } catch {
    // quota/private mode: memory copy still works within the session
  }
}

export function loadDraft<T>(key: string): T | null {
  if (memoryDrafts.has(key)) return memoryDrafts.get(key) as T;
  const s = getSession();
  if (!s) return null;
  try {
    const raw = s.getItem(DRAFT_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    memoryDrafts.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function clearDraft(key: string): void {
  memoryDrafts.delete(key);
  const s = getSession();
  if (!s) return;
  try {
    s.removeItem(DRAFT_PREFIX + key);
  } catch {
    // ignore
  }
}
