/**
 * Optional app lock (PIN).
 *
 * IMPORTANT: this locks the USER INTERFACE only. The IndexedDB database itself
 * is NOT encrypted; anyone with access to the browser profile/devtools can
 * still read it. The PIN prevents casual access on a shared device.
 *
 * - The PIN is never stored in clear: PBKDF2-HMAC-SHA-256 (200,000 iterations,
 *   random 16-byte salt) and only the derived hash is kept.
 * - A one-time recovery code (shown once at setup) is stored hashed the same way.
 * - Repeated wrong attempts trigger an increasing waiting delay.
 */

import { bytesToBase64, base64ToBytes } from './backupCrypto';

export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 12;
const PIN_ITERATIONS = 200_000;

export interface PinRecord {
  version: 1;
  iterations: number;
  salt: string;
  hash: string;
  recoverySalt: string;
  recoveryHash: string;
  createdAt: string;
}

export function isValidPinFormat(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_MIN_LENGTH},${PIN_MAX_LENGTH}}$`).test(pin);
}

async function pbkdf2(secret: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('CRYPTO_UNAVAILABLE');
  const key = await subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256);
  return new Uint8Array(bits);
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I

export function generateRecoveryCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = Array.from(bytes, (b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

function normalizeRecovery(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export async function createPinRecord(
  pin: string,
  options?: { iterations?: number; recoveryCode?: string }
): Promise<{ record: PinRecord; recoveryCode: string }> {
  if (!isValidPinFormat(pin)) throw new Error('INVALID_PIN_FORMAT');
  const iterations = options?.iterations ?? PIN_ITERATIONS;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const recoverySalt = crypto.getRandomValues(new Uint8Array(16));
  const recoveryCode = options?.recoveryCode ?? generateRecoveryCode();
  const [hash, recoveryHash] = await Promise.all([
    pbkdf2(pin, salt, iterations),
    pbkdf2(normalizeRecovery(recoveryCode), recoverySalt, iterations),
  ]);
  return {
    recoveryCode,
    record: {
      version: 1,
      iterations,
      salt: bytesToBase64(salt),
      hash: bytesToBase64(hash),
      recoverySalt: bytesToBase64(recoverySalt),
      recoveryHash: bytesToBase64(recoveryHash),
      createdAt: new Date().toISOString(),
    },
  };
}

export async function verifyPin(record: PinRecord, pin: string): Promise<boolean> {
  if (!isValidPinFormat(pin)) return false;
  const derived = await pbkdf2(pin, base64ToBytes(record.salt), record.iterations);
  return constantTimeEqual(derived, base64ToBytes(record.hash));
}

export async function verifyRecoveryCode(record: PinRecord, code: string): Promise<boolean> {
  const normalized = normalizeRecovery(code);
  if (normalized.length !== 12) return false;
  const derived = await pbkdf2(normalized, base64ToBytes(record.recoverySalt), record.iterations);
  return constantTimeEqual(derived, base64ToBytes(record.recoveryHash));
}

export function isPinRecord(value: unknown): value is PinRecord {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<PinRecord>;
  return v.version === 1 && typeof v.hash === 'string' && typeof v.salt === 'string' && typeof v.iterations === 'number';
}

// ------------------------------------------------------------------
// Attempt throttling (per device)
// ------------------------------------------------------------------

export interface ThrottleState {
  failures: number;
  lockedUntil: number; // epoch ms
}

const THROTTLE_KEY = 'pharmacy-pin-throttle';
const FREE_ATTEMPTS = 5;

/** Delay after `failures` wrong attempts: 0 for the first 5, then 30s, 60s, 120s… (max 30 min). */
export function throttleDelayMs(failures: number): number {
  if (failures < FREE_ATTEMPTS) return 0;
  const step = failures - FREE_ATTEMPTS;
  return Math.min(30_000 * 2 ** step, 30 * 60_000);
}

export function registerFailure(state: ThrottleState, now: number = Date.now()): ThrottleState {
  const failures = state.failures + 1;
  return { failures, lockedUntil: now + throttleDelayMs(failures) };
}

export function loadThrottle(): ThrottleState {
  try {
    const raw = localStorage.getItem(THROTTLE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as ThrottleState;
      if (typeof p.failures === 'number' && typeof p.lockedUntil === 'number') return p;
    }
  } catch {
    // ignore
  }
  return { failures: 0, lockedUntil: 0 };
}

export function saveThrottle(state: ThrottleState): void {
  try {
    localStorage.setItem(THROTTLE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function resetThrottle(): void {
  saveThrottle({ failures: 0, lockedUntil: 0 });
}
