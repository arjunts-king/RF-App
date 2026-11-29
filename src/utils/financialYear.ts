export type FinancialYearWindow = '2026-27' | '2025-26' | 'consolidated';

export const ACTIVE_FY_STORAGE_KEY = 'seafood_active_fy';

export function getDbPrefixForFinancialYear(fy: FinancialYearWindow): string {
  if (fy === '2025-26') return 'seafood_fy2526_';
  if (fy === 'consolidated') return 'seafood_consolidated_';
  return 'seafood_v2_';
}

export function formatFinancialYearLabel(fy: FinancialYearWindow): string {
  if (fy === 'consolidated') return 'Consolidated (2025-26 & 2026-27)';
  return `FY ${fy}`;
}

/**
 * Merges records from FY 2025-26 and FY 2026-27 without dropping colliding IDs.
 * If an ID exists in both years, the FY 2025-26 record is preserved with a `fy2526_` ID prefix.
 */
export function mergeFinancialYearRecords<T extends { id?: string }>(
  fy2526Records: T[],
  fy2627Records: T[],
  namespaceCollisions = true
): T[] {
  const result: T[] = [];
  const seenIds = new Set<string>();

  for (const item of fy2627Records || []) {
    if (!item) continue;
    if (item.id) seenIds.add(item.id);
    result.push(item);
  }

  for (const item of fy2526Records || []) {
    if (!item) continue;
    if (item.id && seenIds.has(item.id)) {
      if (namespaceCollisions) {
        result.push({ ...item, id: `fy2526_${item.id}` });
      }
      continue;
    }
    if (item.id) seenIds.add(item.id);
    result.push(item);
  }

  return result;
}
