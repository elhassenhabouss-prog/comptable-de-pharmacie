/**
 * PWA update flow (registerType: 'prompt').
 *
 * A new version is downloaded in the background but NEVER activated
 * automatically: the user chooses when to apply it, and applying is refused
 * while financial input is unsaved. Local data (IndexedDB) is untouched by
 * updates — only the cached app files change.
 */
import { hasUnsavedChanges } from './unsavedGuard';

type Listener = (state: UpdateState) => void;

export interface UpdateState {
  needRefresh: boolean;
  offlineReady: boolean;
}

let state: UpdateState = { needRefresh: false, offlineReady: false };
let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null;
const listeners = new Set<Listener>();

function emit() {
  for (const l of listeners) l(state);
}

export function getUpdateState(): UpdateState {
  return state;
}

export function subscribeUpdate(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Called from main.tsx once the service worker is registered. */
export function setUpdateHandler(handler: (reload?: boolean) => Promise<void>): void {
  applyUpdate = handler;
}

export function markNeedRefresh(): void {
  state = { ...state, needRefresh: true };
  emit();
}

export function markOfflineReady(): void {
  state = { ...state, offlineReady: true };
  emit();
}

export function dismissUpdate(): void {
  // Hidden for now; the new version is activated on the next full app start anyway.
  state = { ...state, needRefresh: false };
  emit();
}

export type ApplyResult = 'applied' | 'blocked-unsaved' | 'unavailable';

/** Applies the waiting update unless financial input is unsaved. */
export async function applyPendingUpdate(force = false): Promise<ApplyResult> {
  if (!applyUpdate) return 'unavailable';
  if (!force && hasUnsavedChanges()) return 'blocked-unsaved';
  await applyUpdate(true);
  return 'applied';
}

/** Test helper */
export function resetUpdateStateForTest(): void {
  state = { needRefresh: false, offlineReady: false };
  applyUpdate = null;
  listeners.clear();
}
