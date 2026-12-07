import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  SECURITY_SETTINGS_KEY,
  createBackupPayload,
  loadFullDataset,
  readSettingValue,
  restoreBackupAtomic,
  saveAppSettings,
  validateAndPreviewBackup,
  writeSettingValue,
} from '../db/indexedDb';
import { escapeHtml, sanitizeText } from '../utils/accounting';
import {
  createPinRecord,
  isPinRecord,
  isValidPinFormat,
  registerFailure,
  throttleDelayMs,
  verifyPin,
  verifyRecoveryCode,
} from '../utils/pinLock';
import { buildReportHeaderHtml } from '../utils/reportHeaderHtml';
import { DEFAULT_SETTINGS } from '../db/indexedDb';
import { freshDb, makeDay } from './helpers';

beforeEach(() => {
  freshDb();
});

describe('Phase 4 · PIN lock', () => {
  it('never stores the PIN in clear and verifies it with PBKDF2', async () => {
    const { record, recoveryCode } = await createPinRecord('482913', { iterations: 100_000 });
    const serialized = JSON.stringify(record);
    expect(serialized).not.toContain('482913');
    expect(isPinRecord(record)).toBe(true);
    expect(await verifyPin(record, '482913')).toBe(true);
    expect(await verifyPin(record, '482914')).toBe(false);
    expect(await verifyPin(record, 'abcd')).toBe(false);
    expect(recoveryCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(await verifyRecoveryCode(record, recoveryCode.toLowerCase())).toBe(true);
    expect(await verifyRecoveryCode(record, 'AAAA-BBBB-CCCC')).toBe(false);
  });

  it('accepts only 4–12 digit PINs', () => {
    expect(isValidPinFormat('1234')).toBe(true);
    expect(isValidPinFormat('123')).toBe(false);
    expect(isValidPinFormat('12a4')).toBe(false);
    expect(isValidPinFormat('1234567890123')).toBe(false);
  });

  it('slows down repeated wrong attempts', () => {
    expect(throttleDelayMs(4)).toBe(0);
    expect(throttleDelayMs(5)).toBe(30_000);
    expect(throttleDelayMs(6)).toBe(60_000);
    expect(throttleDelayMs(50)).toBe(30 * 60_000);
    let s = { failures: 0, lockedUntil: 0 };
    for (let i = 0; i < 5; i += 1) s = registerFailure(s, 1_000);
    expect(s.lockedUntil).toBe(31_000);
  });

  it('PIN material is never exported in backups and never overwritten by a restore', async () => {
    const { record } = await createPinRecord('1234', { iterations: 100_000 });
    await writeSettingValue(SECURITY_SETTINGS_KEY, record);
    await saveAppSettings({ securityPin: 'x' } as never); // generic settings API cannot touch it
    const payload = createBackupPayload(await loadFullDataset());
    expect(JSON.stringify(payload)).not.toContain(record.hash);

    const preview = validateAndPreviewBackup(JSON.stringify(payload), await loadFullDataset());
    await restoreBackupAtomic(preview.payload!, 'replace');
    const after = await readSettingValue<unknown>(SECURITY_SETTINGS_KEY);
    expect(isPinRecord(after)).toBe(true);
    expect((after as typeof record).hash).toBe(record.hash);
  });
});

describe('Phase 4 · XSS & input hardening', () => {
  it('sanitizes user text and escapes report HTML', () => {
    expect(sanitizeText('<img src=x onerror=alert(1)>كهرباء')).toBe('img src=x onerror=alert(1)كهرباء');
    expect(escapeHtml('"><script>')).toBe('&quot;&gt;&lt;script&gt;');
    const html = buildReportHeaderHtml(
      { ...DEFAULT_SETTINGS, pharmacyName: '<script>alert(1)</script>', pharmacyLogo: 'javascript:alert(1)' },
      'ar',
      '<b>x</b>',
      'y'
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<b>x</b>');
  });

  it('imported names/notes are sanitized and malicious logos rejected', async () => {
    const payload = createBackupPayload({
      ...(await loadFullDataset()),
      dailyRecords: [{ ...makeDay('2026-01-01', 0, 10), notes: '<svg onload=alert(1)>' }],
      settings: { ...DEFAULT_SETTINGS, pharmacyName: '<b>ph</b>', pharmacyLogo: 'data:image/svg+xml;base64,PHN2Zz4=' },
    });
    const preview = validateAndPreviewBackup(JSON.stringify({ ...payload, checksum: undefined }), await loadFullDataset());
    expect(preview.valid).toBe(true);
    expect(preview.payload!.data.dailyRecords[0].notes).not.toContain('<');
    expect(preview.payload!.data.settings?.pharmacyName).toBe('bph/b');
    expect(preview.payload!.data.settings?.pharmacyLogo).toBeUndefined();
  });
});

describe('Phase 4 · Privacy: no external network calls or secrets in source', () => {
  const srcDir = path.resolve(__dirname, '..');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'tests') walk(full);
      } else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
    }
  };
  walk(srcDir);

  it('no fetch/XHR/beacon to remote hosts and no API keys', () => {
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const code = fs.readFileSync(f, 'utf8');
      expect(code, f).not.toMatch(/fetch\(\s*['"`]https?:/);
      expect(code, f).not.toMatch(/XMLHttpRequest|sendBeacon|WebSocket\(/);
      expect(code, f).not.toMatch(/GEMINI_API_KEY|AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9]{20,}/);
    }
  });
});
