/**
 * Local storage durability helpers (IndexedDB stays the only database).
 *
 * navigator.storage.persist() is only a *request*: the browser may refuse it.
 * We never claim the data is protected when the request is denied, and
 * persistent storage is never presented as a replacement for external backups.
 */

export type PersistenceState = 'granted' | 'denied' | 'unsupported' | 'unknown';

export interface StorageStatus {
  persistence: PersistenceState;
  usageBytes: number | null;
  quotaBytes: number | null;
  /** Remaining bytes when the browser exposes an estimate. */
  availableBytes: number | null;
  /** True when the estimate says free space is low. */
  lowSpace: boolean;
}

/** Below this free space (or above 90% usage) we warn the user. */
export const LOW_SPACE_BYTES = 50 * 1024 * 1024;
export const LOW_SPACE_RATIO = 0.9;

type StorageManagerLike = {
  persist?: () => Promise<boolean>;
  persisted?: () => Promise<boolean>;
  estimate?: () => Promise<{ usage?: number; quota?: number }>;
};

function getStorageManager(): StorageManagerLike | null {
  if (typeof navigator === 'undefined') return null;
  const sm = (navigator as Navigator & { storage?: StorageManagerLike }).storage;
  return sm ?? null;
}

export function evaluateLowSpace(usage: number | null, quota: number | null): boolean {
  if (usage === null || quota === null || quota <= 0) return false;
  const available = quota - usage;
  return available < LOW_SPACE_BYTES || usage / quota > LOW_SPACE_RATIO;
}

/** Requests persistent storage once (if not already granted) and reports the real result. */
export async function requestPersistentStorage(
  sm: StorageManagerLike | null = getStorageManager()
): Promise<PersistenceState> {
  if (!sm || typeof sm.persist !== 'function') return 'unsupported';
  try {
    if (typeof sm.persisted === 'function' && (await sm.persisted())) return 'granted';
    const granted = await sm.persist();
    return granted ? 'granted' : 'denied';
  } catch {
    return 'unknown';
  }
}

export async function readStorageStatus(
  sm: StorageManagerLike | null = getStorageManager()
): Promise<StorageStatus> {
  let persistence: PersistenceState = 'unsupported';
  if (sm && typeof sm.persisted === 'function') {
    try {
      persistence = (await sm.persisted()) ? 'granted' : 'denied';
    } catch {
      persistence = 'unknown';
    }
  }
  let usage: number | null = null;
  let quota: number | null = null;
  if (sm && typeof sm.estimate === 'function') {
    try {
      const est = await sm.estimate();
      usage = typeof est.usage === 'number' ? est.usage : null;
      quota = typeof est.quota === 'number' ? est.quota : null;
    } catch {
      // estimate unavailable
    }
  }
  return {
    persistence,
    usageBytes: usage,
    quotaBytes: quota,
    availableBytes: usage !== null && quota !== null ? Math.max(0, quota - usage) : null,
    lowSpace: evaluateLowSpace(usage, quota),
  };
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let val = bytes / 1024;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i += 1;
  }
  return `${val.toFixed(val >= 100 ? 0 : 1)} ${units[i]}`;
}
