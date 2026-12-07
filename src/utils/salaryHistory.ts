import { Employee, SALARY_SINCE_BEGINNING, SalaryHistoryEntry } from '../types/accounting';

function isValidISOMonth(value: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(value)) return false;
  const m = Number(value.slice(5, 7));
  return m >= 1 && m <= 12;
}

/**
 * Salary history with effective dates.
 *
 * - Legacy employees (no history) keep their single monthlySalary for every month.
 * - A salary change is recorded with an effective month; earlier months keep
 *   the salary that applied to them, so past month summaries never change.
 */

export function isValidEffectiveMonth(value: string): boolean {
  return value === SALARY_SINCE_BEGINNING || isValidISOMonth(value);
}

/** Returns a clean, sorted history (always non-empty). */
export function normalizeSalaryHistory(employee: Pick<Employee, 'monthlySalary' | 'salaryHistory'>): SalaryHistoryEntry[] {
  const raw = Array.isArray(employee.salaryHistory) ? employee.salaryHistory : [];
  const map = new Map<string, number>();
  for (const e of raw) {
    if (!e || !isValidEffectiveMonth(e.effectiveFrom)) continue;
    if (typeof e.amount !== 'number' || !Number.isSafeInteger(e.amount) || e.amount < 0) continue;
    map.set(e.effectiveFrom, e.amount);
  }
  if (map.size === 0) {
    map.set(SALARY_SINCE_BEGINNING, Math.trunc(employee.monthlySalary || 0));
  }
  return Array.from(map.entries())
    .map(([effectiveFrom, amount]) => ({ effectiveFrom, amount }))
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
}

/** Salary applicable to `month` (YYYY-MM). */
export function salaryForMonth(employee: Pick<Employee, 'monthlySalary' | 'salaryHistory'>, month: string): number {
  const history = normalizeSalaryHistory(employee);
  let applicable = history[0];
  for (const entry of history) {
    if (entry.effectiveFrom <= month) applicable = entry;
    else break;
  }
  return applicable.amount;
}

/**
 * Records a salary change effective from `effectiveFrom`.
 * Months before `effectiveFrom` keep their previous salary.
 * monthlySalary is updated to the LATEST entry (compatibility field).
 */
export function applySalaryChange(
  employee: Pick<Employee, 'monthlySalary' | 'salaryHistory'>,
  newAmount: number,
  effectiveFrom: string
): { salaryHistory: SalaryHistoryEntry[]; monthlySalary: number } {
  if (!isValidEffectiveMonth(effectiveFrom)) throw new Error('INVALID_DATE');
  if (!Number.isSafeInteger(newAmount) || newAmount < 0) throw new Error('INVALID_AMOUNT');
  const history = normalizeSalaryHistory(employee).filter((e) => e.effectiveFrom !== effectiveFrom);
  history.push({ effectiveFrom, amount: newAmount });
  history.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  return { salaryHistory: history, monthlySalary: history[history.length - 1].amount };
}

/** Removes a non-initial entry (correction of a mistaken change). */
export function removeSalaryEntry(
  employee: Pick<Employee, 'monthlySalary' | 'salaryHistory'>,
  effectiveFrom: string
): { salaryHistory: SalaryHistoryEntry[]; monthlySalary: number } {
  const history = normalizeSalaryHistory(employee);
  if (history.length <= 1 || history[0].effectiveFrom === effectiveFrom) {
    throw new Error('CANNOT_REMOVE_INITIAL_SALARY');
  }
  const next = history.filter((e) => e.effectiveFrom !== effectiveFrom);
  return { salaryHistory: next, monthlySalary: next[next.length - 1].amount };
}
