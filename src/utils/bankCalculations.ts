import type {
  AccountWiseLedgerResult,
  AccountWiseLedgerRow,
  BankAccount,
  BankAccountLedgerResult,
  BankAlert,
  BankLedgerEntry,
  BankLedgerRow,
  BankPaymentMode,
  BankRebuildReport,
  BankStatementLine,
  BankTransaction,
  BankTransactionType,
  HeadLedgerRow,
  LedgerAccount,
  TransactionHead,
  TransactionHeadGroup,
  TransactionHeadLedgerResult,
} from '../types';

export const TRANSACTION_HEAD_GROUPS: TransactionHeadGroup[] = [
  'Supplier Payments',
  'Sales Realization',
  'Operating Expenses',
  'Staff',
  'Taxes and Duties',
  'Loans and Interest',
  'Bank Charges',
  'Owner Drawings and Capital',
  'Other Income',
  'Other Expenses',
];

export const STARTER_TRANSACTION_HEADS: TransactionHead[] = [];

export function maskAccountNumber(accNo?: string): string {
  if (!accNo || !accNo.trim()) return 'Not set';
  const clean = accNo.replace(/\s+/g, '');
  if (clean.length <= 4) return `•••• ${clean}`;
  return `•••• ${clean.slice(-4)}`;
}

export function deriveFinancialYear(dateStr: string): string {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return 'FY 2026-27';
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const startYear = m >= 4 ? y : y - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `FY ${startYear}-${endYearShort}`;
}

export function getTransactionHeadSplits(t: Pick<BankTransaction, 'type' | 'amount' | 'headId' | 'secondaryHeadId' | 'secondaryHeadAmount'>): {
  primAmt: number;
  secAmt: number;
} {
  const cleanAmt = Number((Number(t.amount) || 0).toFixed(2));
  if (t.type === 'Transfer' || !t.secondaryHeadId || t.secondaryHeadId === t.headId) {
    return { primAmt: cleanAmt, secAmt: 0 };
  }
  const rawSec = Number(t.secondaryHeadAmount) || 0;
  const secAmt = Number(Math.min(cleanAmt, Math.max(0, rawSec)).toFixed(2));
  const primAmt = Number((cleanAmt - secAmt).toFixed(2));
  return { primAmt, secAmt };
}

export function formatTransactionHeadDisplay(
  t: Pick<BankTransaction, 'headId' | 'headName' | 'secondaryHeadId' | 'secondaryHeadName'>,
  headsMap: Map<string, TransactionHead>
): string {
  const primary = (t.headId ? headsMap.get(t.headId)?.name : undefined) || t.headName || '';
  const secondary =
    t.secondaryHeadId && t.secondaryHeadId !== t.headId
      ? (headsMap.get(t.secondaryHeadId)?.name || t.secondaryHeadName || '')
      : '';
  return [primary, secondary].filter(Boolean).join(' / ');
}

export function buildDoubleEntryLines(
  transactionId: string,
  type: BankTransactionType,
  bankAccountId: string,
  headId: string | undefined,
  toAccountId: string | undefined,
  amount: number,
  secondaryHeadId?: string,
  secondaryHeadAmount?: number
): BankLedgerEntry[] {
  const cleanAmt = Number((Number(amount) || 0).toFixed(2));
  const hasSecondary = type !== 'Transfer' && Boolean(secondaryHeadId) && secondaryHeadId !== headId;
  const secAmt = hasSecondary ? Number(Math.min(cleanAmt, Math.max(0, Number(secondaryHeadAmount) || 0)).toFixed(2)) : 0;
  const primAmt = Number((cleanAmt - secAmt).toFixed(2));

  if (type === 'Payment') {
    const entries: BankLedgerEntry[] = [];
    if (primAmt > 0 || !hasSecondary || secAmt === 0) {
      entries.push({
        id: `${transactionId}-dr`,
        transactionId,
        side: 'Debit',
        entityType: 'TransactionHead',
        refId: headId || '',
        amount: primAmt,
      });
    }
    if (hasSecondary && secAmt > 0 && secondaryHeadId) {
      entries.push({
        id: `${transactionId}-dr2`,
        transactionId,
        side: 'Debit',
        entityType: 'TransactionHead',
        refId: secondaryHeadId,
        amount: secAmt,
      });
    }
    entries.push({
      id: `${transactionId}-cr`,
      transactionId,
      side: 'Credit',
      entityType: 'BankAccount',
      refId: bankAccountId,
      amount: cleanAmt,
    });
    return entries;
  }
  if (type === 'Receipt') {
    const entries: BankLedgerEntry[] = [
      {
        id: `${transactionId}-dr`,
        transactionId,
        side: 'Debit',
        entityType: 'BankAccount',
        refId: bankAccountId,
        amount: cleanAmt,
      },
    ];
    if (primAmt > 0 || !hasSecondary || secAmt === 0) {
      entries.push({
        id: `${transactionId}-cr`,
        transactionId,
        side: 'Credit',
        entityType: 'TransactionHead',
        refId: headId || '',
        amount: primAmt,
      });
    }
    if (hasSecondary && secAmt > 0 && secondaryHeadId) {
      entries.push({
        id: `${transactionId}-cr2`,
        transactionId,
        side: 'Credit',
        entityType: 'TransactionHead',
        refId: secondaryHeadId,
        amount: secAmt,
      });
    }
    return entries;
  }
  // Transfer: Debit receiving account (toAccountId), Credit paying account (bankAccountId)
  return [
    {
      id: `${transactionId}-dr`,
      transactionId,
      side: 'Debit',
      entityType: 'BankAccount',
      refId: toAccountId || '',
      amount: cleanAmt,
    },
    {
      id: `${transactionId}-cr`,
      transactionId,
      side: 'Credit',
      entityType: 'BankAccount',
      refId: bankAccountId,
      amount: cleanAmt,
    },
  ];
}

export function computeAccountBalance(
  account: BankAccount,
  transactions: BankTransaction[],
  asOfDate?: string
): number {
  let balance = Number(account.openingBalance) || 0;
  for (const t of transactions) {
    if (t.status !== 'Active') continue;
    if (asOfDate && t.date > asOfDate) continue;
    if (account.openingBalanceDate && t.date < account.openingBalanceDate) continue;

    if (t.ledgerEntries && t.ledgerEntries.length > 0) {
      for (const entry of t.ledgerEntries) {
        if (entry.entityType === 'BankAccount' && entry.refId === account.id) {
          balance += entry.side === 'Debit' ? entry.amount : -entry.amount;
        }
      }
    } else {
      if (t.type === 'Receipt' && t.bankAccountId === account.id) {
        balance += t.amount;
      } else if (t.type === 'Payment' && t.bankAccountId === account.id) {
        balance -= t.amount;
      } else if (t.type === 'Transfer') {
        if (t.bankAccountId === account.id) balance -= t.amount;
        if (t.toAccountId === account.id) balance += t.amount;
      }
    }
  }
  return Number(balance.toFixed(2));
}

export interface LedgerFilterOptions {
  dateFrom?: string;
  dateTo?: string;
  asOfDate?: string;
  financialYear?: string;
  bankAccountId?: string;
  partyId?: string;
  paymentMode?: BankPaymentMode | 'ALL';
  drCrFilter?: 'ALL' | 'Dr' | 'Cr';
}

export function matchesTransactionFilters(
  t: BankTransaction,
  filters: LedgerFilterOptions
): boolean {
  if (t.status !== 'Active') return false;
  if (filters.financialYear && filters.financialYear !== 'ALL' && t.financialYear !== filters.financialYear) {
    return false;
  }
  if (filters.asOfDate && t.date > filters.asOfDate) return false;
  if (filters.dateFrom && t.date < filters.dateFrom) return false;
  if (filters.dateTo && t.date > filters.dateTo) return false;
  if (filters.bankAccountId && filters.bankAccountId !== 'ALL') {
    if (t.bankAccountId !== filters.bankAccountId && t.toAccountId !== filters.bankAccountId) return false;
  }
  if (filters.partyId && filters.partyId !== 'ALL') {
    if (t.partyId !== filters.partyId && t.partyName !== filters.partyId) return false;
  }
  if (filters.paymentMode && filters.paymentMode !== 'ALL' && t.paymentMode !== filters.paymentMode) {
    return false;
  }
  if (filters.drCrFilter === 'Dr' && t.type !== 'Payment') return false;
  if (filters.drCrFilter === 'Cr' && t.type !== 'Receipt') return false;
  return true;
}

export function generateBankAccountLedger(
  account: BankAccount,
  transactions: BankTransaction[],
  headsMap: Map<string, TransactionHead>,
  accountsMap: Map<string, BankAccount>,
  filters: LedgerFilterOptions = {}
): BankAccountLedgerResult {
  const effectiveDateTo = filters.asOfDate || filters.dateTo;

  // Sort chronologically
  const accountTxns = transactions
    .filter((t) => {
      if (t.status !== 'Active') return false;
      if (account.openingBalanceDate && t.date < account.openingBalanceDate) return false;
      return t.bankAccountId === account.id || t.toAccountId === account.id;
    })
    .sort((a, b) => (a.date !== b.date ? a.date.localeCompare(b.date) : a.createdAt.localeCompare(b.createdAt)));

  let openingBalance = Number(account.openingBalance) || 0;
  const rows: BankLedgerRow[] = [];
  let totalOut = 0;
  let totalIn = 0;

  // Pre-period transactions roll into openingBalance when dateFrom is specified
  for (const t of accountTxns) {
    if (effectiveDateTo && t.date > effectiveDateTo) continue;

    const isIn =
      (t.type === 'Receipt' && t.bankAccountId === account.id) ||
      (t.type === 'Transfer' && t.toAccountId === account.id);
    const isOut =
      (t.type === 'Payment' && t.bankAccountId === account.id) ||
      (t.type === 'Transfer' && t.bankAccountId === account.id);

    const moneyIn = isIn ? Number(t.amount) : 0;
    const moneyOut = isOut ? Number(t.amount) : 0;

    if (filters.dateFrom && t.date < filters.dateFrom) {
      openingBalance = Number((openingBalance + moneyIn - moneyOut).toFixed(2));
      continue;
    }

    if (!matchesTransactionFilters(t, { ...filters, dateTo: effectiveDateTo, drCrFilter: 'ALL' })) {
      continue;
    }

    if (filters.drCrFilter === 'Dr' && moneyOut <= 0) continue;
    if (filters.drCrFilter === 'Cr' && moneyIn <= 0) continue;

    const head = t.headId ? headsMap.get(t.headId) : undefined;
    let headName = formatTransactionHeadDisplay(t, headsMap);
    let headGroup: string | undefined = head?.group;
    if (t.type === 'Transfer') {
      const otherAccId = t.bankAccountId === account.id ? t.toAccountId : t.bankAccountId;
      const otherAcc = otherAccId ? accountsMap.get(otherAccId) : undefined;
      headName =
        t.bankAccountId === account.id
          ? `Transfer to ${otherAcc?.name || 'Account'}`
          : `Transfer from ${otherAcc?.name || 'Account'}`;
      headGroup = 'Internal Transfer';
    }

    totalOut = Number((totalOut + moneyOut).toFixed(2));
    totalIn = Number((totalIn + moneyIn).toFixed(2));
    const prevRunning = rows.length > 0 ? rows[rows.length - 1].runningBalance : openingBalance;
    const runningBalance = Number((prevRunning + moneyIn - moneyOut).toFixed(2));

    rows.push({
      transaction: t,
      date: t.date,
      reference: t.reference || t.transactionNo,
      headName,
      headGroup,
      partyDisplay: t.partyName || '',
      narration: t.narration,
      moneyOut,
      moneyIn,
      runningBalance,
    });
  }

  const closingBalance = Number((openingBalance + totalIn - totalOut).toFixed(2));

  return {
    account,
    openingBalance,
    rows,
    totalOut,
    totalIn,
    closingBalance,
  };
}

export function generateTransactionHeadLedger(
  options: { headId?: string; group?: TransactionHeadGroup },
  transactions: BankTransaction[],
  accountsMap: Map<string, BankAccount>,
  headsMap: Map<string, TransactionHead>,
  filters: LedgerFilterOptions = {}
): TransactionHeadLedgerResult {
  const head = options.headId ? headsMap.get(options.headId) : undefined;

  const matchingTxns = transactions
    .filter((t) => {
      if (t.type === 'Transfer') return false; // Transfers have no head
      if (!matchesTransactionFilters(t, filters)) return false;
      const hasSecondary = Boolean(t.secondaryHeadId && t.secondaryHeadId !== t.headId);
      if (options.headId) {
        return t.headId === options.headId || (hasSecondary && t.secondaryHeadId === options.headId);
      }
      if (options.group) {
        const h1 = t.headId ? headsMap.get(t.headId) : undefined;
        const h2 = hasSecondary && t.secondaryHeadId ? headsMap.get(t.secondaryHeadId) : undefined;
        return (h1 && h1.group === options.group) || (h2 && h2.group === options.group);
      }
      return true;
    })
    .sort((a, b) => (a.date !== b.date ? a.date.localeCompare(b.date) : a.createdAt.localeCompare(b.createdAt)));

  const rows: HeadLedgerRow[] = [];
  let totalPayments = 0;
  let totalReceipts = 0;
  let runningTotal = 0;

  const monthMap = new Map<string, { payments: number; receipts: number; net: number; count: number }>();
  const accSubMap = new Map<string, { bankAccountId: string; bankAccountName: string; payments: number; receipts: number; net: number; count: number }>();

  for (const t of matchingTxns) {
    const acc = t.bankAccountId ? accountsMap.get(t.bankAccountId) : undefined;
    const bankAccountName = acc ? acc.name : t.bankAccountId || '';
    const { primAmt, secAmt } = getTransactionHeadSplits(t);
    const hasSecondary = Boolean(t.secondaryHeadId && t.secondaryHeadId !== t.headId);

    const legs: { headId?: string; headName: string; amount: number }[] = [];
    const h1 = t.headId ? headsMap.get(t.headId) : undefined;
    const h1Name = h1 ? h1.name : t.headName || '';
    const h2 = hasSecondary && t.secondaryHeadId ? headsMap.get(t.secondaryHeadId) : undefined;
    const h2Name = h2 ? h2.name : t.secondaryHeadName || '';

    if (options.headId) {
      if (t.headId === options.headId) {
        legs.push({ headId: t.headId, headName: h1Name, amount: primAmt });
      }
      if (hasSecondary && t.secondaryHeadId === options.headId) {
        legs.push({ headId: t.secondaryHeadId, headName: h2Name, amount: secAmt });
      }
    } else if (options.group) {
      if (h1 && h1.group === options.group && (primAmt > 0 || !hasSecondary || secAmt === 0)) {
        legs.push({ headId: t.headId, headName: h1Name, amount: primAmt });
      }
      if (hasSecondary && h2 && h2.group === options.group && secAmt > 0) {
        legs.push({ headId: t.secondaryHeadId, headName: h2Name, amount: secAmt });
      }
    } else {
      if (primAmt > 0 || !hasSecondary || secAmt === 0) {
        legs.push({ headId: t.headId, headName: h1Name, amount: primAmt });
      }
      if (hasSecondary && secAmt > 0) {
        legs.push({ headId: t.secondaryHeadId, headName: h2Name, amount: secAmt });
      }
    }

    for (const leg of legs) {
      const paymentAmount = t.type === 'Payment' ? Number(leg.amount) : 0;
      const receiptAmount = t.type === 'Receipt' ? Number(leg.amount) : 0;
      const netAmount = Number((receiptAmount - paymentAmount).toFixed(2));

      totalPayments = Number((totalPayments + paymentAmount).toFixed(2));
      totalReceipts = Number((totalReceipts + receiptAmount).toFixed(2));
      runningTotal = Number((runningTotal + netAmount).toFixed(2));

      rows.push({
        transaction: t,
        date: t.date,
        headName: leg.headName,
        bankAccountId: t.bankAccountId,
        bankAccountName,
        reference: t.reference || t.transactionNo,
        partyDisplay: t.partyName || '',
        narration: t.narration,
        paymentAmount,
        receiptAmount,
        netAmount,
        runningTotal,
      });

      const monthKey = t.date.slice(0, 7);
      const mCur = monthMap.get(monthKey) || { payments: 0, receipts: 0, net: 0, count: 0 };
      mCur.payments = Number((mCur.payments + paymentAmount).toFixed(2));
      mCur.receipts = Number((mCur.receipts + receiptAmount).toFixed(2));
      mCur.net = Number((mCur.net + netAmount).toFixed(2));
      mCur.count += 1;
      monthMap.set(monthKey, mCur);

      const aCur = accSubMap.get(t.bankAccountId) || {
        bankAccountId: t.bankAccountId,
        bankAccountName,
        payments: 0,
        receipts: 0,
        net: 0,
        count: 0,
      };
      aCur.payments = Number((aCur.payments + paymentAmount).toFixed(2));
      aCur.receipts = Number((aCur.receipts + receiptAmount).toFixed(2));
      aCur.net = Number((aCur.net + netAmount).toFixed(2));
      aCur.count += 1;
      accSubMap.set(t.bankAccountId, aCur);
    }
  }

  return {
    head,
    group: options.group,
    rows,
    totalPayments,
    totalReceipts,
    netMovement: Number((totalReceipts - totalPayments).toFixed(2)),
    monthlySubtotals: Array.from(monthMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, v]) => ({ month, ...v })),
    accountSubtotals: Array.from(accSubMap.values()).sort((a, b) => a.bankAccountName.localeCompare(b.bankAccountName)),
  };
}

export interface BankVsHeadReconciliation {
  bankIn: number;
  bankOut: number;
  bankNet: number;
  headReceipts: number;
  headPayments: number;
  headNet: number;
  transferVolume: number;
  variance: number;
  isReconciled: boolean;
}

export function verifyBankVsHeadReconciliation(
  accounts: BankAccount[],
  transactions: BankTransaction[],
  headsMap: Map<string, TransactionHead>,
  filters: LedgerFilterOptions = {}
): BankVsHeadReconciliation {
  const accountsMap = new Map(accounts.map((a) => [a.id, a]));
  let bankIn = 0;
  let bankOut = 0;
  let transferVolume = 0;

  for (const acc of accounts) {
    const ledger = generateBankAccountLedger(acc, transactions, headsMap, accountsMap, filters);
    bankIn = Number((bankIn + ledger.totalIn).toFixed(2));
    bankOut = Number((bankOut + ledger.totalOut).toFixed(2));
  }

  for (const t of transactions) {
    if (t.type === 'Transfer' && matchesTransactionFilters(t, filters)) {
      transferVolume = Number((transferVolume + t.amount).toFixed(2));
    }
  }

  const headLedger = generateTransactionHeadLedger({}, transactions, accountsMap, headsMap, filters);
  const bankNet = Number((bankIn - bankOut).toFixed(2));
  const headNet = headLedger.netMovement;
  const variance = Number(Math.abs(bankNet - headNet).toFixed(2));

  return {
    bankIn,
    bankOut,
    bankNet,
    headReceipts: headLedger.totalReceipts,
    headPayments: headLedger.totalPayments,
    headNet,
    transferVolume,
    variance,
    isReconciled: variance <= 0.01,
  };
}

export interface CashFlowSummaryResult {
  byGroup: { group: string; inflow: number; outflow: number; net: number; count: number }[];
  byAccount: { accountId: string; accountName: string; inflow: number; outflow: number; net: number; closingBalance: number }[];
  totalInflow: number;
  totalOutflow: number;
  netCashFlow: number;
}

export function computeCashFlowSummary(
  accounts: BankAccount[],
  transactions: BankTransaction[],
  headsMap: Map<string, TransactionHead>,
  filters: LedgerFilterOptions = {}
): CashFlowSummaryResult {
  const groupMap = new Map<string, { inflow: number; outflow: number; net: number; count: number }>();
  let totalInflow = 0;
  let totalOutflow = 0;

  for (const t of transactions) {
    if (!matchesTransactionFilters(t, filters)) continue;
    if (t.type === 'Transfer') continue;
    const { primAmt, secAmt } = getTransactionHeadSplits(t);
    const legs: { headId?: string; amt: number }[] = [];
    if (primAmt > 0 || secAmt === 0) legs.push({ headId: t.headId, amt: primAmt });
    if (secAmt > 0 && t.secondaryHeadId) legs.push({ headId: t.secondaryHeadId, amt: secAmt });

    for (const leg of legs) {
      const head = leg.headId ? headsMap.get(leg.headId) : undefined;
      const group = head?.group || 'Uncategorized';
      const cur = groupMap.get(group) || { inflow: 0, outflow: 0, net: 0, count: 0 };
      if (t.type === 'Receipt') {
        cur.inflow = Number((cur.inflow + leg.amt).toFixed(2));
        totalInflow = Number((totalInflow + leg.amt).toFixed(2));
      } else if (t.type === 'Payment') {
        cur.outflow = Number((cur.outflow + leg.amt).toFixed(2));
        totalOutflow = Number((totalOutflow + leg.amt).toFixed(2));
      }
      cur.net = Number((cur.inflow - cur.outflow).toFixed(2));
      cur.count += 1;
      groupMap.set(group, cur);
    }
  }

  const accountsMap = new Map(accounts.map((a) => [a.id, a]));
  const byAccount = accounts.map((acc) => {
    const ledger = generateBankAccountLedger(acc, transactions, headsMap, accountsMap, filters);
    return {
      accountId: acc.id,
      accountName: `${acc.name} (${acc.code})`,
      inflow: ledger.totalIn,
      outflow: ledger.totalOut,
      net: Number((ledger.totalIn - ledger.totalOut).toFixed(2)),
      closingBalance: ledger.closingBalance,
    };
  });

  return {
    byGroup: Array.from(groupMap.entries())
      .map(([group, v]) => ({ group, ...v }))
      .sort((a, b) => Math.abs(b.net) - Math.abs(a.net)),
    byAccount,
    totalInflow,
    totalOutflow,
    netCashFlow: Number((totalInflow - totalOutflow).toFixed(2)),
  };
}

export function computeBankAlerts(
  accounts: BankAccount[],
  transactions: BankTransaction[],
  headsMap: Map<string, TransactionHead>,
  options: { unclearedChequeDays?: number; referenceDate?: string } = {}
): BankAlert[] {
  const alerts: BankAlert[] = [];
  const todayStr = options.referenceDate || new Date().toISOString().split('T')[0];
  const todayMs = new Date(todayStr).getTime();
  const chequeDaysLimit = options.unclearedChequeDays ?? 7;

  for (const acc of accounts) {
    if (!acc.active) continue;
    const balance = computeAccountBalance(acc, transactions);
    if (balance < 0) {
      alerts.push({
        id: `alert-od-${acc.id}`,
        severity: 'critical',
        category: 'Overdraft Used',
        title: `Overdraft / Negative Balance: ${acc.name}`,
        detail: `Current balance is ₹${balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}${
          acc.overdraftLimit ? ` (OD Limit: ₹${acc.overdraftLimit.toLocaleString('en-IN')})` : ''
        }.`,
        bankAccountId: acc.id,
      });
    } else if (acc.lowBalanceThreshold && acc.lowBalanceThreshold > 0 && balance < acc.lowBalanceThreshold) {
      alerts.push({
        id: `alert-low-${acc.id}`,
        severity: 'warning',
        category: 'Low Balance',
        title: `Low Balance: ${acc.name}`,
        detail: `Balance ₹${balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })} is below configured threshold ₹${acc.lowBalanceThreshold.toLocaleString('en-IN')}.`,
        bankAccountId: acc.id,
      });
    }
  }

  for (const t of transactions) {
    if (t.status !== 'Active') continue;
    if (t.paymentMode === 'Cheque' && !t.clearedDate && t.chequeStatus !== 'Cleared' && t.chequeStatus !== 'Bounced') {
      const refDate = t.chequeDate || t.date;
      const diffDays = Math.floor((todayMs - new Date(refDate).getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays >= chequeDaysLimit) {
        alerts.push({
          id: `alert-chq-${t.id}`,
          severity: 'warning',
          category: 'Uncleared Cheque',
          title: `Uncleared Cheque (${diffDays}d): ${t.reference || t.transactionNo}`,
          detail: `₹${t.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })} dated ${refDate} has not been marked cleared.`,
          bankAccountId: t.bankAccountId,
          transactionId: t.id,
        });
      }
    }

    const head = t.headId ? headsMap.get(t.headId) : undefined;
    const expectsParty =
      head?.id === 'head-supplier-payments' ||
      head?.id === 'head-sales-realization' ||
      head?.group === 'Supplier Payments' ||
      head?.group === 'Sales Realization';
    if (expectsParty && !t.partyId && !t.partyName) {
      alerts.push({
        id: `alert-party-${t.id}`,
        severity: 'info',
        category: 'Missing Party',
        title: `Missing Party on ${t.transactionNo}`,
        detail: `${head?.name || 'Transaction'} of ₹${t.amount.toLocaleString('en-IN')} on ${t.date} has no linked supplier/customer.`,
        bankAccountId: t.bankAccountId,
        transactionId: t.id,
      });
    }
  }

  return alerts;
}

export function parseBankStatementCSV(csvText: string, bankAccountId: string): BankStatementLine[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const splitCSVLine = (line: string): string[] => {
    const res: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        res.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    res.push(cur.trim());
    return res;
  };

  const headers = splitCSVLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const findIdx = (keys: string[]) => headers.findIndex((h) => keys.some((k) => h.includes(k)));

  const dateIdx = findIdx(['date', 'txndate', 'valuedate']);
  const descIdx = findIdx(['description', 'narration', 'particulars', 'remarks', 'details']);
  const refIdx = findIdx(['ref', 'utr', 'cheque', 'chq']);
  const debitIdx = findIdx(['debit', 'withdrawal', 'out', 'dr']);
  const creditIdx = findIdx(['credit', 'deposit', 'in', 'cr']);
  const balIdx = findIdx(['balance', 'closing']);

  if (dateIdx === -1) return [];

  const parseNum = (s?: string): number => {
    if (!s) return 0;
    const cleaned = s.replace(/[₹,\s]/g, '');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? Math.abs(n) : 0;
  };

  const normalizeDate = (raw: string): string => {
    const trimmed = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const dmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (dmy) {
      return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    }
    const parsed = new Date(trimmed);
    if (!isNaN(parsed.getTime())) {
      return parsed.toISOString().split('T')[0];
    }
    return trimmed;
  };

  const now = new Date().toISOString();
  const parsedLines: BankStatementLine[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCSVLine(lines[i]);
    const rawDate = cols[dateIdx] || '';
    if (!rawDate) continue;
    const debit = debitIdx >= 0 ? parseNum(cols[debitIdx]) : 0;
    const credit = creditIdx >= 0 ? parseNum(cols[creditIdx]) : 0;
    if (debit === 0 && credit === 0) continue;

    parsedLines.push({
      id: `stmt-${Date.now()}-${i}`,
      bankAccountId,
      date: normalizeDate(rawDate),
      description: descIdx >= 0 ? cols[descIdx] || '' : '',
      reference: refIdx >= 0 ? cols[refIdx] || '' : '',
      debit,
      credit,
      balance: balIdx >= 0 ? parseNum(cols[balIdx]) : undefined,
      status: 'Unmatched',
      importedAt: now,
    });
  }

  return parsedLines;
}

export function suggestStatementMatch(
  line: BankStatementLine,
  transactions: BankTransaction[]
): BankTransaction | undefined {
  const targetAmount = line.credit > 0 ? line.credit : line.debit;
  const lineMs = new Date(line.date).getTime();

  const candidates = transactions.filter((t) => {
    if (t.status !== 'Active' || t.reconciled) return false;
    const isAccountMatch = t.bankAccountId === line.bankAccountId || t.toAccountId === line.bankAccountId;
    if (!isAccountMatch) return false;

    // Direction check
    const expectsIn = line.credit > 0;
    const txnIsInForAccount =
      (t.type === 'Receipt' && t.bankAccountId === line.bankAccountId) ||
      (t.type === 'Transfer' && t.toAccountId === line.bankAccountId);
    if (expectsIn !== txnIsInForAccount) return false;

    if (Math.abs(t.amount - targetAmount) > 0.01) return false;

    const txnMs = new Date(t.date).getTime();
    if (!isNaN(lineMs) && !isNaN(txnMs)) {
      const daysDiff = Math.abs(lineMs - txnMs) / (1000 * 60 * 60 * 24);
      if (daysDiff > 7) return false;
    }
    return true;
  });

  if (candidates.length === 0) return undefined;

  // Prefer reference match, then closest date
  return candidates.sort((a, b) => {
    const refA = line.reference && a.reference && line.reference.toLowerCase().includes(a.reference.toLowerCase()) ? 0 : 1;
    const refB = line.reference && b.reference && line.reference.toLowerCase().includes(b.reference.toLowerCase()) ? 0 : 1;
    if (refA !== refB) return refA - refB;
    const diffA = Math.abs(new Date(a.date).getTime() - lineMs);
    const diffB = Math.abs(new Date(b.date).getTime() - lineMs);
    return diffA - diffB;
  })[0];
}

export function runBankRebuildVerification(
  accounts: BankAccount[],
  heads: TransactionHead[],
  transactions: BankTransaction[],
  displayedBalances?: Record<string, number>
): BankRebuildReport {
  let doubleEntryImbalances = 0;
  const rebuiltMap = new Map<string, number>();

  for (const acc of accounts) {
    rebuiltMap.set(acc.id, Number(acc.openingBalance) || 0);
  }

  for (const t of transactions) {
    if (t.status !== 'Active') continue;
    const expectedEntries = buildDoubleEntryLines(
      t.id,
      t.type,
      t.bankAccountId,
      t.headId,
      t.toAccountId,
      t.amount,
      t.secondaryHeadId,
      t.secondaryHeadAmount
    );
    const drSum = expectedEntries.filter((e) => e.side === 'Debit').reduce((s, e) => s + e.amount, 0);
    const crSum = expectedEntries.filter((e) => e.side === 'Credit').reduce((s, e) => s + e.amount, 0);
    if (Math.abs(drSum - crSum) > 0.01) {
      doubleEntryImbalances += 1;
    }
    for (const e of expectedEntries) {
      if (e.entityType === 'BankAccount') {
        const cur = rebuiltMap.get(e.refId) ?? 0;
        rebuiltMap.set(e.refId, Number((cur + (e.side === 'Debit' ? e.amount : -e.amount)).toFixed(2)));
      }
    }
  }

  const headsMap = new Map(heads.map((h) => [h.id, h]));
  const recon = verifyBankVsHeadReconciliation(accounts, transactions, headsMap, {});

  const accountVariances = accounts.map((acc) => {
    const rebuiltBalance = rebuiltMap.get(acc.id) ?? 0;
    const displayedBalance =
      displayedBalances && displayedBalances[acc.id] !== undefined
        ? displayedBalances[acc.id]
        : computeAccountBalance(acc, transactions);
    const variance = Number(Math.abs(displayedBalance - rebuiltBalance).toFixed(2));
    return {
      accountId: acc.id,
      accountName: acc.name,
      displayedBalance,
      rebuiltBalance,
      variance,
    };
  });

  const hasAccountVar = accountVariances.some((v) => v.variance > 0.01);

  return {
    timestamp: new Date().toISOString(),
    accountsChecked: accounts.length,
    headsChecked: heads.length,
    transactionsChecked: transactions.filter((t) => t.status === 'Active').length,
    doubleEntryImbalances,
    bankVsHeadVariance: recon.variance,
    accountVariances,
    matchedCleanly: doubleEntryImbalances === 0 && recon.isReconciled && !hasAccountVar,
  };
}

export function generateAccountWiseLedger(
  account: LedgerAccount,
  transactions: BankTransaction[],
  accountsMap: Map<string, BankAccount>,
  headsMap: Map<string, TransactionHead>,
  filters: LedgerFilterOptions = {}
): AccountWiseLedgerResult {
  const effectiveDateTo = filters.asOfDate || filters.dateTo;

  const matchingTxns = transactions
    .filter((t) => {
      if (t.status !== 'Active' || t.type === 'Transfer') return false;
      const matchesById = t.ledgerAccountId === account.id || t.partyId === account.id;
      const matchesByName =
        !t.ledgerAccountId &&
        t.partyName &&
        t.partyName.trim().toLowerCase() === account.name.trim().toLowerCase();
      return matchesById || matchesByName;
    })
    .sort((a, b) => (a.date !== b.date ? a.date.localeCompare(b.date) : a.createdAt.localeCompare(b.createdAt)));

  let openingBalance = Number(account.openingBalance) || 0;
  const rows: AccountWiseLedgerRow[] = [];
  let totalDebit = 0;
  let totalCredit = 0;

  for (const t of matchingTxns) {
    if (effectiveDateTo && t.date > effectiveDateTo) continue;

    const debitAmount = t.type === 'Payment' ? Number(t.amount) : 0;
    const creditAmount = t.type === 'Receipt' ? Number(t.amount) : 0;

    if (filters.dateFrom && t.date < filters.dateFrom) {
      openingBalance = Number((openingBalance + creditAmount - debitAmount).toFixed(2));
      continue;
    }

    if (!matchesTransactionFilters(t, { ...filters, dateTo: effectiveDateTo })) {
      continue;
    }

    const bankAcc = t.bankAccountId ? accountsMap.get(t.bankAccountId) : undefined;
    totalDebit = Number((totalDebit + debitAmount).toFixed(2));
    totalCredit = Number((totalCredit + creditAmount).toFixed(2));
    const prevRunning = rows.length > 0 ? rows[rows.length - 1].runningBalance : openingBalance;
    const runningBalance = Number((prevRunning + creditAmount - debitAmount).toFixed(2));

    rows.push({
      transaction: t,
      date: t.date,
      bankAccountName: bankAcc ? bankAcc.name : t.bankAccountId || '',
      headName: formatTransactionHeadDisplay(t, headsMap),
      reference: t.reference || t.transactionNo,
      narration: t.narration,
      debitAmount,
      creditAmount,
      runningBalance,
    });
  }

  const closingBalance = Number((openingBalance + totalCredit - totalDebit).toFixed(2));

  return {
    account,
    openingBalance,
    rows,
    totalDebit,
    totalCredit,
    closingBalance,
  };
}
