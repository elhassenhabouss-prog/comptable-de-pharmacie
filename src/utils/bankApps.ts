import { BankAppEntry, BankAppMeta, Lang } from '../types/accounting';

/**
 * Single source of truth for banking-app presentation & aggregation.
 * Banking apps are always independent from the cash box: nothing here ever
 * touches the cash equation.
 */

export function getBankAppBaseLabel(app: BankAppMeta, lang: Lang): string {
  if (lang === 'ar') {
    return app.shortName && app.shortName !== app.nameAr
      ? `${app.nameAr} (${app.shortName})`
      : app.nameAr;
  }
  return app.nameFr || app.shortName || app.nameAr;
}

/**
 * @param hiddenSuffix optional suffix for archived/hidden apps,
 *        e.g. ` (مؤرشف)` or ` [Masquée]`.
 */
export function getBankAppLabel(app: BankAppMeta, lang: Lang, hiddenSuffix?: string): string {
  const base = getBankAppBaseLabel(app, lang);
  return app.hidden && hiddenSuffix ? `${base}${hiddenSuffix}` : base;
}

export function hiddenAppSuffix(lang: Lang, style: 'paren' | 'bracket' = 'bracket'): string {
  const word = lang === 'ar' ? 'مخفي' : 'Masquée';
  return style === 'paren' ? ` (${word})` : ` [${word}]`;
}

export interface BankAppStat {
  amount: number;
  count: number;
}

/** Sums entries per app; each entry is counted exactly once. */
export function aggregateBankEntriesByApp(entries: Pick<BankAppEntry, 'appId' | 'amount'>[]): {
  byApp: Map<string, BankAppStat>;
  total: number;
} {
  const byApp = new Map<string, BankAppStat>();
  let total = 0;
  for (const e of entries) {
    const amt = Math.trunc(e.amount || 0);
    total += amt;
    const acc = byApp.get(e.appId) || { amount: 0, count: 0 };
    acc.amount += amt;
    acc.count += 1;
    byApp.set(e.appId, acc);
  }
  return { byApp, total };
}

/** Apps worth displaying: visible ones, plus hidden ones that still carry an amount. */
export function filterDisplayableApps(
  apps: BankAppMeta[],
  amountOf: (appId: string) => number
): BankAppMeta[] {
  return apps.filter((app) => !app.hidden || (amountOf(app.id) || 0) !== 0);
}

export function shareOfTotal(amount: number, total: number): number {
  return total > 0 ? Math.round((amount / total) * 1000) / 10 : 0;
}
