import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { loadFullDataset, openDatabase, resetDbConnectionForTest, saveDailyRecord } from '../db/indexedDb';
import {
  applyPendingUpdate,
  dismissUpdate,
  getUpdateState,
  markNeedRefresh,
  resetUpdateStateForTest,
  setUpdateHandler,
  subscribeUpdate,
} from '../utils/pwaUpdate';
import { resetUnsavedForTest, setUnsaved } from '../utils/unsavedGuard';
import { makeDay } from './helpers';

beforeEach(() => {
  resetUpdateStateForTest();
  resetUnsavedForTest();
});

describe('Phase 6 · App update without data loss', () => {
  it('never applies an update while financial input is unsaved', async () => {
    let applied = 0;
    setUpdateHandler(async () => {
      applied += 1;
    });
    markNeedRefresh();
    setUnsaved('daily-form', true);
    expect(await applyPendingUpdate()).toBe('blocked-unsaved');
    expect(applied).toBe(0);
    setUnsaved('daily-form', false);
    expect(await applyPendingUpdate()).toBe('applied');
    expect(applied).toBe(1);
  });

  it('notifies the UI and lets the user postpone', () => {
    const seen: boolean[] = [];
    subscribeUpdate((s) => seen.push(s.needRefresh));
    markNeedRefresh();
    dismissUpdate();
    expect(seen).toEqual([true, false]);
    expect(getUpdateState().needRefresh).toBe(false);
  });

  it('reports unavailable when no service worker is registered', async () => {
    expect(await applyPendingUpdate()).toBe('unavailable');
  });

  it('a database created by the previous version (v2 schema, same name) opens with all data intact', async () => {
    const factory = new IDBFactory();
    // Simulate data written by the PREVIOUS app version using the raw IndexedDB API.
    await new Promise<void>((resolve, reject) => {
      const req = factory.open('PharmacyAccountantDB', 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        const daily = db.createObjectStore('dailyRecords', { keyPath: 'id' });
        daily.createIndex('date', 'date', { unique: true });
        const bank = db.createObjectStore('bankAppEntries', { keyPath: 'id' });
        bank.createIndex('date', 'date', { unique: false });
        bank.createIndex('date_app', ['date', 'appId'], { unique: true });
        db.createObjectStore('employees', { keyPath: 'id' });
        const pay = db.createObjectStore('employeePayments', { keyPath: 'id' });
        pay.createIndex('employeeId', 'employeeId', { unique: false });
        pay.createIndex('month', 'month', { unique: false });
        db.createObjectStore('partners', { keyPath: 'id' });
        const ptx = db.createObjectStore('partnerTransactions', { keyPath: 'id' });
        ptx.createIndex('partnerId', 'partnerId', { unique: false });
        ptx.createIndex('date', 'date', { unique: false });
        db.createObjectStore('bankApps', { keyPath: 'id' });
        db.createObjectStore('settings', { keyPath: 'key' });
        daily.put(makeDay('2026-06-01', 1000, 4000, [500]));
        db.createObjectStore; // keep linter quiet
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('settings', 'readwrite');
        tx.objectStore('settings').put({ key: 'pharmacyName', value: 'صيدلية قديمة' });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    // New version opens the same database.
    resetDbConnectionForTest(factory);
    await openDatabase();
    const ds = await loadFullDataset();
    expect(ds.dailyRecords).toHaveLength(1);
    expect(ds.dailyRecords[0].cashSalesResult).toBe(3500);
    expect(ds.settings.pharmacyName).toBe('صيدلية قديمة');
    expect(ds.bankApps.length).toBeGreaterThanOrEqual(5); // default apps seeded, nothing removed
    await saveDailyRecord(makeDay('2026-06-02', 4000, 5000));
    expect((await loadFullDataset()).dailyRecords).toHaveLength(2);
  });
});
