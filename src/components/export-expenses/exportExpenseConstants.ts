import { PerformanceExpenseEntry } from '../../types';

export type ExportExpenseFieldKey =
  | 'eiaExpense'
  | 'cartonExpense'
  | 'cover'
  | 'freight'
  | 'courier'
  | 'freezingCharge'
  | 'commissionBuyerAgent'
  | 'cnfChargesJeby'
  | 'containerLoadingExpense'
  | 'containerBata'
  | 'otherExpense';

export interface ExportExpenseComponentMeta {
  key: ExportExpenseFieldKey;
  label: string;
  shortLabel: string;
  description: string;
  hasFreightMeta?: boolean;
  hasAgentMeta?: boolean;
}

export const EXPORT_EXPENSE_COMPONENTS: ExportExpenseComponentMeta[] = [
  {
    key: 'eiaExpense',
    label: 'EIA Expenses',
    shortLabel: 'EIA',
    description: 'Export Inspection Agency testing & certification charges per invoice',
  },
  {
    key: 'cartonExpense',
    label: 'Carton',
    shortLabel: 'Carton',
    description: 'Master carton & inner box packaging expenses',
  },
  {
    key: 'cover',
    label: 'Cover',
    shortLabel: 'Cover',
    description: 'Polythene cover, strapping & liner expenses',
  },
  {
    key: 'freight',
    label: 'Freight',
    shortLabel: 'Freight',
    description: 'Ocean/air freight charges with Freight Provider, Container No. & Bill of Lading No.',
    hasFreightMeta: true,
  },
  {
    key: 'courier',
    label: 'Courier',
    shortLabel: 'Courier',
    description: 'Document & sample courier charges',
  },
  {
    key: 'freezingCharge',
    label: 'Freezing Charge',
    shortLabel: 'Freezing',
    description: 'Cold storage, blast freezing & plate freezing charges',
  },
  {
    key: 'commissionBuyerAgent',
    label: 'Commission (Buyer Agent)',
    shortLabel: 'Comm. (Agent)',
    description: 'Commission payable to buyer agent with Agent Name per invoice',
    hasAgentMeta: true,
  },
  {
    key: 'cnfChargesJeby',
    label: 'C&F Charges (Jeby)',
    shortLabel: 'C&F (Jeby)',
    description: 'Clearing & forwarding charges (Jeby)',
  },
  {
    key: 'containerLoadingExpense',
    label: 'Container Loading Expense',
    shortLabel: 'Cont. Loading',
    description: 'Container stuffing & loading labour charges',
  },
  {
    key: 'containerBata',
    label: 'Container Bata',
    shortLabel: 'Cont. Bata',
    description: 'Container driver / escort bata expenses',
  },
  {
    key: 'otherExpense',
    label: 'Other Expense',
    shortLabel: 'Other',
    description: 'Miscellaneous export expenses per invoice',
  },
];

export function getExportExpenseValue(
  entry: PerformanceExpenseEntry,
  key: ExportExpenseFieldKey
): number {
  return Number((entry as unknown as Record<string, unknown>)[key]) || 0;
}

/**
 * Natural ascending sort by invoice number (e.g. 01, 02, ..., 100).
 */
export function compareInvoiceNoAsc(aNo: string, bNo: string): number {
  return (aNo || '').trim().localeCompare((bNo || '').trim(), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}
