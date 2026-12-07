import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createBackupPayload,
  getRollbackStatus,
  loadFullDataset,
  restoreBackupAtomic,
  rollbackLastImportAtomic,
  saveAppSettings,
  saveBankAppEntry,
  saveDailyRecord,
  saveEmployee,
  validateAndPreviewBackup,
} from '../db/indexedDb';
import { BackupDataPayload } from '../types/accounting';
import { decryptBackupFile, detectEncryptedBackup, encryptBackupJson } from '../utils/backupCrypto';
import { computeBackupReminder } from '../utils/backupReminder';
import { verifyBackupChecksum } from '../utils/checksum';
import { freshDb, makeBank, makeDay } from './helpers';

beforeEach(() => {
  freshDb();
});

async function seedPharmacyA() {
  await saveAppSettings({
    pharmacyName: 'صيدلية أ',
    pharmacyPhone: '+222 11 11 11 11',
    pharmacyAddress: 'نواكشوط',
  });
  await saveDailyRecord(makeDay('2026-10-01', 0, 10_000, [1_000]));
  await saveDailyRecord(makeDay('2026-10-02', 10_000, 15_000));
  await saveBankAppEntry(makeBank('2026-10-01', 'bankily', 4_000));
}

async function exportCurrent(): Promise<BackupDataPayload> {
  return createBackupPayload(await loadFullDataset());
}

function validPayloadFrom(text: string) {
  return loadFullDataset().then((ds) => validateAndPreviewBackup(text, ds));
}

describe('Phase 2 · Export completeness & checksum', () => {
  it('exports every store plus settings with a verifiable SHA-256 checksum', async () => {
    await seedPharmacyA();
    await saveAppSettings({ language: 'fr', theme: 'dark', backupReminderDays: 3 });
    const payload = await exportCurrent();
    expect(payload.schemaVersion).toBe(2);
    expect(payload.counts?.dailyRecords).toBe(2);
    expect(payload.counts?.bankAppEntries).toBe(1);
    expect(payload.data.settings).toMatchObject({
      pharmacyName: 'صيدلية أ',
      pharmacyPhone: '+222 11 11 11 11',
      language: 'fr',
      theme: 'dark',
      backupReminderDays: 3,
    });
    expect(verifyBackupChecksum(payload as unknown as Record<string, unknown>).status).toBe('valid');
    // PIN / security material is never part of a backup
    expect(JSON.stringify(payload)).not.toContain('securityPin');
  });

  it('detects tampering (single digit change) and refuses the file', async () => {
    await seedPharmacyA();
    const text = JSON.stringify(await exportCurrent()).replace('"currentBalance":15000', '"currentBalance":15001');
    const preview = await validPayloadFrom(text);
    expect(preview.valid).toBe(false);
    expect(preview.checksumStatus).toBe('mismatch');
  });
});

describe('Phase 2 · Merge & replace restore', () => {
  it('merge adds only new records, never duplicates, and counts conflicts', async () => {
    await seedPharmacyA();
    const backup = await exportCurrent();
    // Local edit after the backup → conflicting value on 2026-10-02
    const ds = await loadFullDataset();
    const day2 = ds.dailyRecords.find((r) => r.date === '2026-10-02')!;
    await saveDailyRecord({ ...day2, currentBalance: 16_000 });
    await saveDailyRecord(makeDay('2026-10-03', 16_000, 20_000));

    const preview = await validPayloadFrom(JSON.stringify(backup));
    expect(preview.valid).toBe(true);
    const report = await restoreBackupAtomic(preview.payload!, 'merge', { sourceFormat: preview.sourceFormat });
    expect(report.imported.dailyRecords).toBe(0);
    expect(report.skippedDuplicates.dailyRecords).toBe(2);
    expect(report.skippedConflicts).toBe(1);

    const after = await loadFullDataset();
    expect(after.dailyRecords).toHaveLength(3);
    expect(after.dailyRecords.find((r) => r.date === '2026-10-02')!.currentBalance).toBe(16_000);
    expect(after.bankAppEntries).toHaveLength(1);
  });

  it('replace clears the OLD pharmacy phone/address when the file has none', async () => {
    await seedPharmacyA();
    // Backup of another pharmacy that has no phone/address
    freshDb();
    await saveAppSettings({ pharmacyName: 'صيدلية ب' });
    await saveDailyRecord(makeDay('2025-01-01', 0, 500));
    const backupB = await exportCurrent();

    freshDb();
    await seedPharmacyA();
    const preview = await validPayloadFrom(JSON.stringify(backupB));
    await restoreBackupAtomic(preview.payload!, 'replace', { sourceFormat: preview.sourceFormat });
    const after = await loadFullDataset();
    expect(after.settings.pharmacyName).toBe('صيدلية ب');
    expect(after.settings.pharmacyPhone).toBe('');
    expect(after.settings.pharmacyAddress).toBe('');
    expect(after.dailyRecords.map((r) => r.date)).toEqual(['2025-01-01']);
    expect(after.bankAppEntries).toHaveLength(0);
  });

  it('restore reads the CURRENT database inside its transaction (stale UI state cannot cause duplicates)', async () => {
    await seedPharmacyA();
    const staleView = await loadFullDataset(); // UI snapshot taken now…
    // …another tab adds a day the stale view does not know about:
    await saveDailyRecord(makeDay('2026-10-05', 15_000, 18_000));
    const incoming = createBackupPayload({ ...staleView, dailyRecords: [makeDay('2026-10-05', 15_000, 99_999)] });
    const preview = validateAndPreviewBackup(JSON.stringify(incoming), staleView);
    const report = await restoreBackupAtomic(preview.payload!, 'merge');
    expect(report.imported.dailyRecords).toBe(0);
    const after = await loadFullDataset();
    expect(after.dailyRecords.filter((r) => r.date === '2026-10-05')).toHaveLength(1);
    expect(after.dailyRecords.find((r) => r.date === '2026-10-05')!.currentBalance).toBe(18_000);
  });

  it('reports rejected records with an explicit reason (never silently dropped)', async () => {
    const payload = await exportCurrent();
    const bad = {
      ...payload,
      checksum: undefined,
      data: {
        ...payload.data,
        dailyRecords: [
          { ...makeDay('2026-09-01', 0, 100), cashSalesResult: 5 }, // equation mismatch
          { ...makeDay('2026-09-02', 0, 100) },
        ],
      },
    };
    const preview = await validPayloadFrom(JSON.stringify(bad));
    expect(preview.valid).toBe(true);
    expect(preview.counts.dailyRecords).toBe(1);
    expect(preview.rejectedRecords).toHaveLength(1);
    expect(preview.rejectedRecords[0].reasonKey).toBe('reasonEquationMismatch');
  });
});

describe('Phase 2 · Rollback safety', () => {
  async function importSomething() {
    await seedPharmacyA();
    freshDb();
    await saveDailyRecord(makeDay('2024-05-05', 0, 777));
    const other = await exportCurrent();
    freshDb();
    await seedPharmacyA();
    const preview = await validPayloadFrom(JSON.stringify(other));
    await restoreBackupAtomic(preview.payload!, 'replace', { now: new Date('2026-11-01T10:00:00Z') });
  }

  it('rollback restores the exact pre-import state when nothing changed since', async () => {
    await importSomething();
    const status = await getRollbackStatus(new Date('2026-11-02T10:00:00Z'));
    expect(status?.expired).toBe(false);
    expect(status?.changedSinceImport).toBe(false);
    await rollbackLastImportAtomic({ now: new Date('2026-11-02T10:00:00Z') });
    const after = await loadFullDataset();
    expect(after.dailyRecords.map((r) => r.date).sort()).toEqual(['2026-10-01', '2026-10-02']);
    expect(after.settings.pharmacyPhone).toBe('+222 11 11 11 11');
    expect(await getRollbackStatus()).toBeNull();
  });

  it('refuses to discard work done after the import unless explicitly allowed', async () => {
    await importSomething();
    await saveDailyRecord(makeDay('2026-11-01', 777, 900)); // new work after import
    const status = await getRollbackStatus(new Date('2026-11-02T10:00:00Z'));
    expect(status?.changedSinceImport).toBe(true);
    await expect(rollbackLastImportAtomic({ now: new Date('2026-11-02T10:00:00Z') })).rejects.toThrow(
      'ROLLBACK_HAS_NEWER_CHANGES'
    );
    // Nothing was written by the refused rollback:
    expect((await loadFullDataset()).dailyRecords.map((r) => r.date).sort()).toEqual(['2024-05-05', '2026-11-01']);

    await rollbackLastImportAtomic({ allowDiscardNewerChanges: true, now: new Date('2026-11-02T10:00:00Z') });
    expect((await loadFullDataset()).dailyRecords.map((r) => r.date).sort()).toEqual(['2026-10-01', '2026-10-02']);
  });

  it('expires after 7 days and then refuses to roll back', async () => {
    await importSomething();
    const later = new Date('2026-11-09T10:00:01Z');
    expect((await getRollbackStatus(later))?.expired).toBe(true);
    await expect(rollbackLastImportAtomic({ now: later })).rejects.toThrow('ROLLBACK_EXPIRED');
    expect((await loadFullDataset()).dailyRecords.map((r) => r.date)).toEqual(['2024-05-05']);
  });
});

describe('Phase 2 · Optional AES-GCM encryption', () => {
  it('round-trips a backup and the decrypted file still validates', async () => {
    await seedPharmacyA();
    const payload = await exportCurrent();
    const enc = await encryptBackupJson(JSON.stringify(payload), 'correct horse battery', { iterations: 100_000 });
    const text = JSON.stringify(enc);
    expect(text).not.toContain('صيدلية أ'); // nothing readable in clear
    const detected = detectEncryptedBackup(text);
    expect(detected).not.toBeNull();
    const plain = await decryptBackupFile(detected!, 'correct horse battery');
    const preview = await validPayloadFrom(plain);
    expect(preview.valid).toBe(true);
    expect(preview.checksumStatus).toBe('valid');
  });

  it('rejects wrong passwords and tampered ciphertext', async () => {
    const enc = await encryptBackupJson('{"a":1}', 'password-123', { iterations: 100_000 });
    await expect(decryptBackupFile(enc, 'password-124')).rejects.toThrow('WRONG_PASSWORD_OR_CORRUPTED');
    const flipped = enc.ciphertext.startsWith('A') ? `B${enc.ciphertext.slice(1)}` : `A${enc.ciphertext.slice(1)}`;
    await expect(decryptBackupFile({ ...enc, ciphertext: flipped }, 'password-123')).rejects.toThrow(
      'WRONG_PASSWORD_OR_CORRUPTED'
    );
    await expect(encryptBackupJson('{}', 'short')).rejects.toThrow('PASSWORD_TOO_SHORT');
  });

  it('refuses weak/unknown KDF parameters', async () => {
    const enc = await encryptBackupJson('{}', 'password-123', { iterations: 100_000 });
    await expect(decryptBackupFile({ ...enc, kdf: { ...enc.kdf, iterations: 10 } }, 'password-123')).rejects.toThrow(
      'ENCRYPTED_FORMAT_UNSUPPORTED'
    );
  });
});

describe('Phase 2 · Backward compatibility', () => {
  it('still imports schema v1 files (no checksum, no bankApps, no profile)', async () => {
    const v1 = {
      app: 'pharmacy-accountant-pwa',
      schemaVersion: 1,
      exportedAt: '2025-06-01T00:00:00.000Z',
      data: {
        dailyRecords: [makeDay('2025-05-31', 100, 300, [50])],
        bankAppEntries: [makeBank('2025-05-31', 'masrvi', 70)],
        employees: [],
        employeePayments: [],
        partners: [],
        partnerTransactions: [],
        settings: { pharmacyName: 'قديمة', currency: 'MRU' },
      },
    };
    const preview = await validPayloadFrom(JSON.stringify(v1));
    expect(preview.valid).toBe(true);
    expect(preview.checksumStatus).toBe('absent');
    await restoreBackupAtomic(preview.payload!, 'replace');
    const after = await loadFullDataset();
    expect(after.dailyRecords[0].cashSalesResult).toBe(250);
    expect(after.bankAppEntries[0].amount).toBe(70);
    expect(after.bankApps.length).toBeGreaterThanOrEqual(5); // defaults kept
  });

  it('v2 backups exported by the previous version (appVersion 2.0.0) still verify', async () => {
    await saveEmployee({ id: 'e', name: 'X', monthlySalary: 1, createdAt: 'a', updatedAt: 'a' });
    const payload = await exportCurrent();
    const legacyLike = { ...payload, appVersion: '2.0.0' } as Record<string, unknown>;
    delete legacyLike.checksum;
    const preview = await validPayloadFrom(JSON.stringify(legacyLike));
    expect(preview.valid).toBe(true);
  });
});

describe('Phase 2 · Backup reminder', () => {
  const now = new Date('2026-11-20T12:00:00Z');
  it('reminds when no confirmed backup exists', () => {
    expect(computeBackupReminder({ lastBackupAt: null, lastBackupStatus: null, backupReminderDays: 7 }, true, now).kind).toBe('never');
    expect(computeBackupReminder({ lastBackupAt: null, lastBackupStatus: null, backupReminderDays: 7 }, false, now).kind).toBe('none');
  });
  it('reminds after the configured interval and can be disabled', () => {
    const s = { lastBackupAt: '2026-11-10T12:00:00Z', lastBackupStatus: 'confirmed' as const, backupReminderDays: 7 };
    expect(computeBackupReminder(s, true, now)).toEqual({ kind: 'old', daysSince: 10 });
    expect(computeBackupReminder({ ...s, backupReminderDays: 14 }, true, now).kind).toBe('none');
    expect(computeBackupReminder({ ...s, backupReminderDays: 0 }, true, now).kind).toBe('none');
  });
});
