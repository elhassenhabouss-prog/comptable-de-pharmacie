/**
 * Optional password encryption for backup files (WebCrypto, fully offline).
 *
 *   key        = PBKDF2-HMAC-SHA-256(password, random 16-byte salt, 600,000 iterations) → AES-256
 *   ciphertext = AES-256-GCM(key, random 12-byte IV, plaintext JSON, AAD = format tag)
 *
 * AES-GCM authenticates the content: a wrong password or any modification of
 * the file makes decryption fail (nothing is imported).
 * The plaintext is the regular JSON backup (which keeps its own SHA-256 checksum),
 * so decrypted files go through exactly the same validation as unencrypted ones.
 */

export const ENCRYPTED_BACKUP_FORMAT = 'pharmacy-accountant-encrypted-backup';
export const ENCRYPTION_VERSION = 1;
export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 5_000_000;
const AAD_TEXT = 'pharmacy-accountant-pwa|encrypted-backup|v1';
export const MIN_BACKUP_PASSWORD_LENGTH = 8;

export interface EncryptedBackupFile {
  app: 'pharmacy-accountant-pwa';
  format: typeof ENCRYPTED_BACKUP_FORMAT;
  encryptionVersion: number;
  exportedAt: string;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string; tagLength: 128 };
  ciphertext: string;
}

function getSubtle(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle) throw new Error('CRYPTO_UNAVAILABLE');
  return c.subtle;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const subtle = getSubtle();
  const baseKey = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptBackupJson(
  plaintextJson: string,
  password: string,
  options?: { iterations?: number; exportedAt?: string }
): Promise<EncryptedBackupFile> {
  if (password.length < MIN_BACKUP_PASSWORD_LENGTH) throw new Error('PASSWORD_TOO_SHORT');
  const iterations = options?.iterations ?? DEFAULT_PBKDF2_ITERATIONS;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, iterations);
  const cipherBuf = await getSubtle().encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, tagLength: 128, additionalData: new TextEncoder().encode(AAD_TEXT) },
    key,
    new TextEncoder().encode(plaintextJson)
  );
  return {
    app: 'pharmacy-accountant-pwa',
    format: ENCRYPTED_BACKUP_FORMAT,
    encryptionVersion: ENCRYPTION_VERSION,
    exportedAt: options?.exportedAt ?? new Date().toISOString(),
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: bytesToBase64(salt) },
    cipher: { name: 'AES-GCM', iv: bytesToBase64(iv), tagLength: 128 },
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
  };
}

export function isEncryptedBackup(value: unknown): value is EncryptedBackupFile {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<EncryptedBackupFile>;
  return v.format === ENCRYPTED_BACKUP_FORMAT && typeof v.ciphertext === 'string';
}

/** Parses raw text and tells whether it is an encrypted backup (no decryption). */
export function detectEncryptedBackup(rawText: string): EncryptedBackupFile | null {
  try {
    const parsed = JSON.parse(rawText);
    return isEncryptedBackup(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Decrypts an encrypted backup. Throws:
 *  - 'ENCRYPTED_FORMAT_UNSUPPORTED' for unknown versions/parameters
 *  - 'WRONG_PASSWORD_OR_CORRUPTED' when authentication fails
 */
export async function decryptBackupFile(file: EncryptedBackupFile, password: string): Promise<string> {
  if (
    file.encryptionVersion !== ENCRYPTION_VERSION ||
    file.kdf?.name !== 'PBKDF2' ||
    file.kdf?.hash !== 'SHA-256' ||
    file.cipher?.name !== 'AES-GCM' ||
    typeof file.kdf.iterations !== 'number' ||
    file.kdf.iterations < MIN_ITERATIONS ||
    file.kdf.iterations > MAX_ITERATIONS
  ) {
    throw new Error('ENCRYPTED_FORMAT_UNSUPPORTED');
  }
  let salt: Uint8Array;
  let iv: Uint8Array;
  let data: Uint8Array;
  try {
    salt = base64ToBytes(file.kdf.salt);
    iv = base64ToBytes(file.cipher.iv);
    data = base64ToBytes(file.ciphertext);
  } catch {
    throw new Error('WRONG_PASSWORD_OR_CORRUPTED');
  }
  const key = await deriveKey(password, salt, file.kdf.iterations);
  try {
    const plain = await getSubtle().decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, tagLength: 128, additionalData: new TextEncoder().encode(AAD_TEXT) },
      key,
      data as BufferSource
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error('WRONG_PASSWORD_OR_CORRUPTED');
  }
}
