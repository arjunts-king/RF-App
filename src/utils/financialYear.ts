export type FinancialYearWindow = '2026-27' | '2025-26';

export const ACTIVE_FY_STORAGE_KEY = 'seafood_active_fy';

export function getDbPrefixForFinancialYear(fy: FinancialYearWindow): string {
  return fy === '2025-26' ? 'seafood_fy2526_' : 'seafood_v2_';
}
