import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, ReactNode } from 'react';
import {
  BankAccount,
  BankAuditLog,
  BankRebuildReport,
  BankStatementLine,
  BankTransaction,
  ChequeStatus,
  LedgerAccount,
  PeriodCloseLock,
  RecurringTransactionTemplate,
  TransactionHead,
} from '../types';
import { useAuth } from './AuthContext';
import { useFinancialYear } from './FinancialYearContext';
import { useToast } from './ToastContext';
import { getDbPrefixForFinancialYear } from '../utils/financialYear';
import { idbGet, idbSet } from '../utils/storage';
import {
  buildDoubleEntryLines,
  computeAccountBalance,
  deriveFinancialYear,
  runBankRebuildVerification,
} from '../utils/bankCalculations';

interface BankContextValue {
  // Self-contained Bank & Transactions master data
  bankAccounts: BankAccount[];
  transactionHeads: TransactionHead[];
  ledgerAccounts: LedgerAccount[];
  bankTransactions: BankTransaction[];
  recurringTemplates: RecurringTransactionTemplate[];
  statementLines: BankStatementLine[];
  bankAuditLogs: BankAuditLog[];
  bankPeriodLocks: PeriodCloseLock[];
  accountBalances: Record<string, number>;
  lastRebuildReport: BankRebuildReport | null;

  // Bank Account actions
  saveBankAccount: (
    data: Omit<BankAccount, 'id'>,
    editingId?: string
  ) => { success: boolean; message: string };
  removeOrDeactivateBankAccount: (id: string) => { success: boolean; action: 'deleted' | 'deactivated' | 'blocked'; message: string };
  toggleBankAccountStatus: (id: string) => void;

  // Transaction Head actions
  saveTransactionHead: (
    data: Omit<TransactionHead, 'id' | 'createdAt' | 'updatedAt'>,
    editingId?: string
  ) => { success: boolean; message: string; head?: TransactionHead };
  removeOrDeactivateTransactionHead: (id: string) => { success: boolean; action: 'deleted' | 'deactivated' | 'blocked'; message: string };
  toggleTransactionHeadActive: (id: string) => void;

  // Ledger Account (Account Wise Ledger) actions
  saveLedgerAccount: (
    data: Omit<LedgerAccount, 'id' | 'createdAt' | 'updatedAt'>,
    editingId?: string
  ) => { success: boolean; message: string; account?: LedgerAccount };
  deleteOrDeactivateLedgerAccount: (id: string) => { success: boolean; action: 'deleted' | 'deactivated' | 'blocked'; message: string };

  // Transaction actions
  addBankTransaction: (
    data: Omit<
      BankTransaction,
      'id' | 'transactionNo' | 'financialYear' | 'ledgerEntries' | 'createdBy' | 'createdByRole' | 'createdAt' | 'isAutoPosted' | 'sourceTag'
    > & { sourceTag?: BankTransaction['sourceTag'] }
  ) => { success: boolean; message: string; transaction?: BankTransaction };
  updateBankTransaction: (
    id: string,
    updates: Partial<BankTransaction>
  ) => { success: boolean; message: string };
  voidBankTransaction: (id: string, reason: string) => { success: boolean; message: string };
  permanentlyDeleteBankTransaction: (id: string, reason: string) => { success: boolean; message: string };
  bulkDeleteBankTransactions: (ids: string[], reason: string) => { deleted: number; message: string };
  updateChequeStatus: (id: string, chequeStatus: ChequeStatus, clearedDate?: string) => { success: boolean; message: string };
  postDraftTransaction: (id: string) => { success: boolean; message: string };

  // Bank Reconciliation
  importStatementLines: (lines: BankStatementLine[]) => void;
  matchAndReconcile: (statementLineId: string, transactionId: string) => { success: boolean; message: string };
  toggleTransactionReconciled: (transactionId: string, reconciled: boolean) => { success: boolean; message: string };
  clearStatementLinesForAccount: (bankAccountId: string) => void;

  // Recurring Transactions
  saveRecurringTemplate: (
    data: Omit<RecurringTransactionTemplate, 'id' | 'createdBy' | 'createdAt'>,
    editingId?: string
  ) => { success: boolean; message: string };
  deleteRecurringTemplate: (id: string) => void;
  generateDueRecurringDrafts: () => { createdCount: number; message: string };

  // Period Lock & Rebuild
  isDateLocked: (dateStr: string) => boolean;
  lockBankPeriod: (period: string, remarks?: string) => void;
  unlockBankPeriod: (period: string, reason: string) => void;
  rebuildAndVerify: () => BankRebuildReport;

  // Bulk Import
  bulkImportBankTransactions: (
    rows: Array<
      Omit<
        BankTransaction,
        'id' | 'transactionNo' | 'financialYear' | 'ledgerEntries' | 'createdBy' | 'createdByRole' | 'createdAt' | 'isAutoPosted' | 'sourceTag'
      >
    >
  ) => { imported: number; skipped: number; message: string };
}

const BankContext = createContext<BankContextValue | undefined>(undefined);

function readLS<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeLS(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors; idbSet handles overflow
  }
  void idbSet(key, value);
}

function getNextTxnNo(txns: BankTransaction[]): string {
  const maxNum = txns.reduce((max, t) => {
    const m = t.transactionNo?.match(/TXN-(\d+)/i);
    return m ? Math.max(max, parseInt(m[1], 10)) : max;
  }, 0);
  return `TXN-${String(maxNum + 1).padStart(5, '0')}`;
}

function advanceDateByFrequency(dateStr: string, freq: RecurringTransactionTemplate['frequency']): string {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  if (freq === 'Weekly') d.setDate(d.getDate() + 7);
  else if (freq === 'Monthly') d.setMonth(d.getMonth() + 1);
  else if (freq === 'Quarterly') d.setMonth(d.getMonth() + 3);
  else if (freq === 'Yearly') d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().split('T')[0];
}

export const BankProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { currentUser, permissions } = useAuth();
  const { activeFinancialYear } = useFinancialYear();
  const { showToast } = useToast();

  const prefix = getDbPrefixForFinancialYear(activeFinancialYear);

  const keys = useMemo(
    () => ({
      accounts: `${prefix}bank_module_accounts`,
      heads: `${prefix}bank_transaction_heads`,
      ledgerAccounts: `${prefix}bank_ledger_accounts`,
      txns: `${prefix}bank_transactions`,
      recurring: `${prefix}bank_recurring_templates`,
      statements: `${prefix}bank_statement_lines`,
      audit: `${prefix}bank_audit_logs`,
      periodLocks: `${prefix}bank_period_locks`,
    }),
    [prefix]
  );

const LEGACY_STARTER_HEAD_IDS = new Set([
  'head-supplier-payments',
  'head-sales-realization',
  'head-salaries-wages',
  'head-rent',
  'head-electricity-utilities',
  'head-freight-transport',
  'head-bank-charges',
  'head-loan-repayment',
  'head-interest',
  'head-gst-taxes',
  'head-drawings',
  'head-other-income',
  'head-other-expenses',
]);

  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>(() =>
    readLS<BankAccount[]>(keys.accounts, [])
  );
  const [bankTransactions, setBankTransactions] = useState<BankTransaction[]>(() =>
    readLS<BankTransaction[]>(keys.txns, []).filter((t) => !t.isAutoPosted)
  );
  const [transactionHeads, setTransactionHeads] = useState<TransactionHead[]>(() => {
    const saved = readLS<TransactionHead[]>(keys.heads, []);
    const usedIds = new Set(
      bankTransactions.flatMap((t) => [t.headId, t.secondaryHeadId]).filter(Boolean)
    );
    return saved.filter((h) => !LEGACY_STARTER_HEAD_IDS.has(h.id) || usedIds.has(h.id));
  });
  const [ledgerAccounts, setLedgerAccounts] = useState<LedgerAccount[]>(() =>
    readLS<LedgerAccount[]>(keys.ledgerAccounts, [])
  );
  const [recurringTemplates, setRecurringTemplates] = useState<RecurringTransactionTemplate[]>(() =>
    readLS<RecurringTransactionTemplate[]>(keys.recurring, [])
  );
  const [statementLines, setStatementLines] = useState<BankStatementLine[]>(() =>
    readLS<BankStatementLine[]>(keys.statements, [])
  );
  const [bankAuditLogs, setBankAuditLogs] = useState<BankAuditLog[]>(() =>
    readLS<BankAuditLog[]>(keys.audit, [])
  );
  const [bankPeriodLocks, setBankPeriodLocks] = useState<PeriodCloseLock[]>(() =>
    readLS<PeriodCloseLock[]>(keys.periodLocks, [])
  );
  const [lastRebuildReport, setLastRebuildReport] = useState<BankRebuildReport | null>(null);

  // Reload when FY changes
  useEffect(() => {
    let active = true;
    const load = async () => {
      const lsAcc = readLS<BankAccount[] | null>(keys.accounts, null);
      const idbAcc = lsAcc ?? (await idbGet<BankAccount[]>(keys.accounts));
      if (active) setBankAccounts(idbAcc ?? []);

      const lsTxns = readLS<BankTransaction[] | null>(keys.txns, null);
      const idbTxns = lsTxns ?? (await idbGet<BankTransaction[]>(keys.txns));
      const cleanTxns = (idbTxns ?? []).filter((t) => !t.isAutoPosted);
      if (active) setBankTransactions(cleanTxns);

      const lsHeads = readLS<TransactionHead[] | null>(keys.heads, null);
      const idbHeads = lsHeads ?? (await idbGet<TransactionHead[]>(keys.heads));
      const usedHeadIds = new Set(
        cleanTxns.flatMap((t) => [t.headId, t.secondaryHeadId]).filter(Boolean)
      );
      if (active) {
        setTransactionHeads((idbHeads ?? []).filter((h) => !LEGACY_STARTER_HEAD_IDS.has(h.id) || usedHeadIds.has(h.id)));
      }

      const lsLA = readLS<LedgerAccount[] | null>(keys.ledgerAccounts, null);
      const idbLA = lsLA ?? (await idbGet<LedgerAccount[]>(keys.ledgerAccounts));
      if (active) setLedgerAccounts(idbLA ?? []);

      const lsRec = readLS<RecurringTransactionTemplate[] | null>(keys.recurring, null);
      const idbRec = lsRec ?? (await idbGet<RecurringTransactionTemplate[]>(keys.recurring));
      if (active) setRecurringTemplates(idbRec ?? []);

      const lsStmt = readLS<BankStatementLine[] | null>(keys.statements, null);
      const idbStmt = lsStmt ?? (await idbGet<BankStatementLine[]>(keys.statements));
      if (active) setStatementLines(idbStmt ?? []);

      const lsAud = readLS<BankAuditLog[] | null>(keys.audit, null);
      const idbAud = lsAud ?? (await idbGet<BankAuditLog[]>(keys.audit));
      if (active) setBankAuditLogs(idbAud ?? []);

      const lsLocks = readLS<PeriodCloseLock[] | null>(keys.periodLocks, null);
      const idbLocks = lsLocks ?? (await idbGet<PeriodCloseLock[]>(keys.periodLocks));
      if (active) setBankPeriodLocks(idbLocks ?? []);
    };
    void load();
    return () => {
      active = false;
    };
  }, [keys]);

  // Persist changes
  useEffect(() => {
    writeLS(keys.accounts, bankAccounts);
  }, [keys.accounts, bankAccounts]);

  useEffect(() => {
    writeLS(keys.heads, transactionHeads);
  }, [keys.heads, transactionHeads]);

  useEffect(() => {
    writeLS(keys.ledgerAccounts, ledgerAccounts);
  }, [keys.ledgerAccounts, ledgerAccounts]);

  useEffect(() => {
    writeLS(keys.txns, bankTransactions);
  }, [keys.txns, bankTransactions]);

  useEffect(() => {
    writeLS(keys.recurring, recurringTemplates);
  }, [keys.recurring, recurringTemplates]);

  useEffect(() => {
    writeLS(keys.statements, statementLines);
  }, [keys.statements, statementLines]);

  useEffect(() => {
    writeLS(keys.audit, bankAuditLogs);
  }, [keys.audit, bankAuditLogs]);

  useEffect(() => {
    writeLS(keys.periodLocks, bankPeriodLocks);
  }, [keys.periodLocks, bankPeriodLocks]);

  const appendBankAudit = useCallback(
    (entry: Omit<BankAuditLog, 'id' | 'timestamp' | 'userEmail' | 'userName' | 'userRole'>) => {
      const log: BankAuditLog = {
        ...entry,
        id: `baud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        userEmail: currentUser.email,
        userName: currentUser.name,
        userRole: currentUser.role,
      };
      setBankAuditLogs((prev) => [log, ...prev].slice(0, 500));
    },
    [currentUser]
  );

  const isDateLocked = useCallback(
    (dateStr: string): boolean => {
      if (!dateStr) return false;
      const period = dateStr.slice(0, 7);
      return bankPeriodLocks.some((l) => l.period === period && l.status === 'locked');
    },
    [bankPeriodLocks]
  );

  const lockBankPeriod = (period: string, remarks?: string) => {
    if (!permissions.canPeriodClose) return;
    if (bankPeriodLocks.some((l) => l.period === period && l.status === 'locked')) {
      showToast(`Period ${period} is already locked.`, 'info');
      return;
    }
    const lock: PeriodCloseLock = {
      id: `bpl-${Date.now()}`,
      period,
      closedAt: new Date().toISOString(),
      closedBy: currentUser.email,
      status: 'locked',
      reconciliationPassed: true,
      reconciliationVarianceValue: 0,
      remarks: remarks || 'Locked from Bank & Transactions',
    };
    setBankPeriodLocks((prev) => [lock, ...prev]);
    appendBankAudit({
      action: 'PERIOD_LOCK',
      entityType: 'PeriodLock',
      entityId: period,
      summary: `Locked period ${period}`,
      reason: remarks,
    });
    showToast(`Period ${period} locked.`, 'success');
  };

  const unlockBankPeriod = (period: string, reason: string) => {
    if (!permissions.isOwnerAdmin) {
      showToast('Unauthorized: Only Owner/Admin can unlock a closed period.', 'error');
      return;
    }
    setBankPeriodLocks((prev) =>
      prev.map((l) =>
        l.period === period && l.status === 'locked'
          ? {
              ...l,
              status: 'unlocked',
              unlockedAt: new Date().toISOString(),
              unlockedBy: currentUser.email,
              unlockReason: reason,
            }
          : l
      )
    );
    appendBankAudit({
      action: 'PERIOD_UNLOCK',
      entityType: 'PeriodLock',
      entityId: period,
      summary: `Unlocked period ${period}`,
      reason,
    });
    showToast(`Period ${period} unlocked by Admin.`, 'info');
  };

  // Computed account balances strictly from Bank & Transactions entries
  const accountBalances = useMemo(() => {
    const map: Record<string, number> = {};
    for (const acc of bankAccounts) {
      map[acc.id] = computeAccountBalance(acc, bankTransactions);
    }
    return map;
  }, [bankAccounts, bankTransactions]);

  // Bank Account CRUD
  const saveBankAccount = (
    data: Omit<BankAccount, 'id'>,
    editingId?: string
  ): { success: boolean; message: string } => {
    if (!permissions.canManageBankAccounts) {
      return { success: false, message: 'Unauthorized: Only Owner/Admin and Master Accountant can manage bank accounts.' };
    }
    if (!data.code.trim() || !data.name.trim()) {
      return { success: false, message: 'Account Code and Account Name are required.' };
    }
    const dupCode = bankAccounts.find(
      (a) => a.code.toLowerCase() === data.code.trim().toLowerCase() && a.id !== editingId
    );
    if (dupCode) {
      return { success: false, message: `Account Code "${data.code}" already exists.` };
    }

    if (editingId) {
      const existing = bankAccounts.find((a) => a.id === editingId);
      setBankAccounts((prev) => prev.map((a) => (a.id === editingId ? { ...a, ...data } : a)));
      appendBankAudit({
        action: 'EDIT',
        entityType: 'BankAccount',
        entityId: editingId,
        entityRef: data.code,
        summary: `Updated bank account ${data.name} (${data.code})`,
        oldValues: existing,
        newValues: data,
      });
      showToast(`Bank account "${data.name}" updated.`, 'success');
      return { success: true, message: 'Bank account updated.' };
    }

    const newAcc: BankAccount = { ...data, id: `bacc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}` };
    setBankAccounts((prev) => [...prev, newAcc]);
    appendBankAudit({
      action: 'CREATE',
      entityType: 'BankAccount',
      entityId: newAcc.id,
      entityRef: data.code,
      summary: `Created bank account ${data.name} (${data.code})`,
      newValues: newAcc,
    });
    showToast(`Bank account "${data.name}" created.`, 'success');
    return { success: true, message: 'Bank account created.' };
  };

  const removeOrDeactivateBankAccount = (
    id: string
  ): { success: boolean; action: 'deleted' | 'deactivated' | 'blocked'; message: string } => {
    if (!permissions.canManageBankAccounts) {
      return { success: false, action: 'blocked', message: 'Unauthorized.' };
    }
    const acc = bankAccounts.find((a) => a.id === id);
    if (!acc) return { success: false, action: 'blocked', message: 'Account not found.' };

    const hasTxns = bankTransactions.some((t) => t.bankAccountId === id || t.toAccountId === id);

    if (hasTxns) {
      setBankAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, active: false } : a)));
      appendBankAudit({
        action: 'EDIT',
        entityType: 'BankAccount',
        entityId: id,
        entityRef: acc.code,
        summary: `Deactivated bank account ${acc.name} (has linked transactions; hard-delete blocked)`,
      });
      showToast(`Account "${acc.name}" has transactions and was deactivated instead of deleted.`, 'info');
      return {
        success: true,
        action: 'deactivated',
        message: 'Account has transactions and was deactivated instead of deleted.',
      };
    }

    if (!permissions.canDeleteBankTransactions) {
      setBankAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, active: false } : a)));
      return {
        success: true,
        action: 'deactivated',
        message: 'Only Owner/Admin can permanently delete. Account deactivated instead.',
      };
    }

    setBankAccounts((prev) => prev.filter((a) => a.id !== id));
    appendBankAudit({
      action: 'DELETE',
      entityType: 'BankAccount',
      entityId: id,
      entityRef: acc.code,
      summary: `Permanently deleted unused bank account ${acc.name} (${acc.code})`,
    });
    showToast(`Bank account "${acc.name}" deleted.`, 'success');
    return { success: true, action: 'deleted', message: 'Account deleted.' };
  };

  const toggleBankAccountStatus = (id: string) => {
    if (!permissions.canManageBankAccounts) return;
    const acc = bankAccounts.find((a) => a.id === id);
    setBankAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, active: !a.active } : a)));
    if (acc) {
      appendBankAudit({
        action: 'EDIT',
        entityType: 'BankAccount',
        entityId: id,
        entityRef: acc.code,
        summary: `${acc.active ? 'Deactivated' : 'Activated'} bank account ${acc.name}`,
      });
    }
  };

  // Transaction Head CRUD
  const saveTransactionHead = (
    data: Omit<TransactionHead, 'id' | 'createdAt' | 'updatedAt'>,
    editingId?: string
  ): { success: boolean; message: string; head?: TransactionHead } => {
    if (!permissions.canManageTransactionHeads) {
      return { success: false, message: 'Unauthorized: Only Owner/Admin and Master Accountant can manage transaction heads.' };
    }
    if (!data.code.trim() || !data.name.trim()) {
      return { success: false, message: 'Head Code and Head Name are required.' };
    }
    const dup = transactionHeads.find(
      (h) => h.code.toLowerCase() === data.code.trim().toLowerCase() && h.id !== editingId
    );
    if (dup) {
      return { success: false, message: `Head Code "${data.code}" already exists.` };
    }

    const now = new Date().toISOString();
    if (editingId) {
      const existing = transactionHeads.find((h) => h.id === editingId);
      let updatedHead: TransactionHead | undefined;
      setTransactionHeads((prev) =>
        prev.map((h) => {
          if (h.id === editingId) {
            updatedHead = { ...h, ...data, updatedAt: now };
            return updatedHead;
          }
          return h;
        })
      );
      appendBankAudit({
        action: 'EDIT',
        entityType: 'TransactionHead',
        entityId: editingId,
        entityRef: data.code,
        summary: `Updated transaction head ${data.name} (${data.code})`,
        oldValues: existing,
        newValues: data,
      });
      showToast(`Transaction head "${data.name}" updated.`, 'success');
      return { success: true, message: 'Transaction head updated.', head: updatedHead };
    }

    const newHead: TransactionHead = {
      ...data,
      id: `head-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: now,
      updatedAt: now,
    };
    setTransactionHeads((prev) => [...prev, newHead]);
    appendBankAudit({
      action: 'CREATE',
      entityType: 'TransactionHead',
      entityId: newHead.id,
      entityRef: newHead.code,
      summary: `Created transaction head ${newHead.name} (${newHead.code})`,
      newValues: newHead,
    });
    showToast(`Transaction head "${newHead.name}" created.`, 'success');
    return { success: true, message: 'Transaction head created.', head: newHead };
  };

  const removeOrDeactivateTransactionHead = (
    id: string
  ): { success: boolean; action: 'deleted' | 'deactivated' | 'blocked'; message: string } => {
    if (!permissions.canManageTransactionHeads) {
      return { success: false, action: 'blocked', message: 'Unauthorized.' };
    }
    const head = transactionHeads.find((h) => h.id === id);
    if (!head) return { success: false, action: 'blocked', message: 'Head not found.' };

    const hasTxns = bankTransactions.some((t) => t.headId === id || t.secondaryHeadId === id);
    if (head.isSystem || hasTxns || !permissions.canDeleteBankTransactions) {
      setTransactionHeads((prev) => prev.map((h) => (h.id === id ? { ...h, active: false } : h)));
      appendBankAudit({
        action: 'EDIT',
        entityType: 'TransactionHead',
        entityId: id,
        entityRef: head.code,
        summary: `Deactivated transaction head ${head.name} (${head.isSystem ? 'system head' : 'has transactions'})`,
      });
      showToast(`Head "${head.name}" deactivated instead of deleted.`, 'info');
      return { success: true, action: 'deactivated', message: 'Head deactivated instead of deleted.' };
    }

    setTransactionHeads((prev) => prev.filter((h) => h.id !== id));
    appendBankAudit({
      action: 'DELETE',
      entityType: 'TransactionHead',
      entityId: id,
      entityRef: head.code,
      summary: `Deleted unused transaction head ${head.name}`,
    });
    showToast(`Transaction head "${head.name}" deleted.`, 'success');
    return { success: true, action: 'deleted', message: 'Head deleted.' };
  };

  const toggleTransactionHeadActive = (id: string) => {
    if (!permissions.canManageTransactionHeads) return;
    const head = transactionHeads.find((h) => h.id === id);
    setTransactionHeads((prev) => prev.map((h) => (h.id === id ? { ...h, active: !h.active } : h)));
    if (head) {
      appendBankAudit({
        action: 'EDIT',
        entityType: 'TransactionHead',
        entityId: id,
        entityRef: head.code,
        summary: `${head.active ? 'Deactivated' : 'Activated'} transaction head ${head.name}`,
      });
    }
  };

  // Ledger Accounts (Account Wise Ledger) CRUD
  const saveLedgerAccount: BankContextValue['saveLedgerAccount'] = (data, editingId) => {
    if (!permissions.canCreateEditBankTransactions && !permissions.canManageBankAccounts) {
      return { success: false, message: 'Unauthorized.' };
    }
    if (!data.name.trim()) {
      return { success: false, message: 'Account Name is required.' };
    }
    const code = data.code.trim() || `LA-${String(ledgerAccounts.length + 1).padStart(3, '0')}`;
    const dup = ledgerAccounts.find(
      (a) => a.name.trim().toLowerCase() === data.name.trim().toLowerCase() && a.id !== editingId
    );
    if (dup) {
      return { success: false, message: `Account "${data.name}" already exists.` };
    }

    const now = new Date().toISOString();
    if (editingId) {
      let updatedAcc: LedgerAccount | undefined;
      setLedgerAccounts((prev) =>
        prev.map((a) => {
          if (a.id === editingId) {
            updatedAcc = { ...a, ...data, code, updatedAt: now };
            return updatedAcc;
          }
          return a;
        })
      );
      showToast(`Account "${data.name}" updated.`, 'success');
      return { success: true, message: 'Account updated.', account: updatedAcc };
    }

    const newAcc: LedgerAccount = {
      ...data,
      code,
      id: `lacc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: now,
      updatedAt: now,
    };
    setLedgerAccounts((prev) => [...prev, newAcc]);
    appendBankAudit({
      action: 'CREATE',
      entityType: 'BankAccount',
      entityId: newAcc.id,
      entityRef: code,
      summary: `Created ledger account ${newAcc.name} (${code})`,
    });
    showToast(`Account "${newAcc.name}" created.`, 'success');
    return { success: true, message: 'Account created.', account: newAcc };
  };

  const deleteOrDeactivateLedgerAccount = (
    id: string
  ): { success: boolean; action: 'deleted' | 'deactivated' | 'blocked'; message: string } => {
    if (!permissions.canManageBankAccounts && !permissions.canCreateEditBankTransactions) {
      return { success: false, action: 'blocked', message: 'Unauthorized.' };
    }
    const acc = ledgerAccounts.find((a) => a.id === id);
    if (!acc) return { success: false, action: 'blocked', message: 'Account not found.' };

    const hasTxns = bankTransactions.some(
      (t) => t.ledgerAccountId === id || t.partyId === id || (t.partyName || '').toLowerCase() === acc.name.toLowerCase()
    );
    if (hasTxns || !permissions.canDeleteBankTransactions) {
      setLedgerAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, active: false } : a)));
      showToast(`Account "${acc.name}" has transactions and was deactivated.`, 'info');
      return { success: true, action: 'deactivated', message: 'Deactivated.' };
    }
    setLedgerAccounts((prev) => prev.filter((a) => a.id !== id));
    showToast(`Account "${acc.name}" deleted.`, 'success');
    return { success: true, action: 'deleted', message: 'Deleted.' };
  };

  // Transactions CRUD
  const addBankTransaction: BankContextValue['addBankTransaction'] = (data) => {
    if (!permissions.canCreateEditBankTransactions) {
      return { success: false, message: 'Unauthorized: Viewer cannot create transactions.' };
    }
    if (!data.amount || data.amount <= 0) {
      return { success: false, message: 'Amount must be greater than zero.' };
    }
    if (!data.bankAccountId) {
      return { success: false, message: 'Bank Account is required.' };
    }
    if (data.type === 'Transfer') {
      if (!data.toAccountId || data.toAccountId === data.bankAccountId) {
        return { success: false, message: 'Transfer requires two distinct accounts.' };
      }
    } else if (!data.headId && !data.ledgerAccountId && transactionHeads.some((h) => h.active)) {
      return { success: false, message: 'Please select a Transaction Head or Account.' };
    }

    const locked = isDateLocked(data.date);
    if (locked && !permissions.isOwnerAdmin) {
      return { success: false, message: `Period ${data.date.slice(0, 7)} is locked. Only Owner/Admin can post into a closed month.` };
    }

    const id = `btxn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const transactionNo = getNextTxnNo(bankTransactions);
    const cleanSecHead =
      data.type === 'Transfer' || !data.secondaryHeadId || data.secondaryHeadId === data.headId
        ? undefined
        : data.secondaryHeadId;
    const cleanSecAmt =
      cleanSecHead !== undefined
        ? Number(Math.min(data.amount, Math.max(0, Number(data.secondaryHeadAmount) || 0)).toFixed(2))
        : undefined;

    const ledgerEntries = buildDoubleEntryLines(
      id,
      data.type,
      data.bankAccountId,
      data.type === 'Transfer' ? undefined : data.headId,
      data.type === 'Transfer' ? data.toAccountId : undefined,
      data.amount,
      cleanSecHead,
      cleanSecAmt
    );

    const newTxn: BankTransaction = {
      ...data,
      headId: data.type === 'Transfer' ? undefined : data.headId,
      secondaryHeadId: cleanSecHead,
      secondaryHeadName: cleanSecHead ? data.secondaryHeadName : undefined,
      secondaryHeadAmount: cleanSecAmt,
      toAccountId: data.type === 'Transfer' ? data.toAccountId : undefined,
      id,
      transactionNo,
      financialYear: deriveFinancialYear(data.date),
      sourceTag: data.sourceTag || 'manual',
      isAutoPosted: false,
      ledgerEntries,
      createdBy: currentUser.email,
      createdByRole: currentUser.role,
      createdAt: new Date().toISOString(),
    };

    setBankTransactions((prev) => [newTxn, ...prev]);

    appendBankAudit({
      action: 'CREATE',
      entityType: 'BankTransaction',
      entityId: id,
      entityRef: transactionNo,
      summary: `${locked ? '[LOCKED PERIOD OVERRIDE] ' : ''}Created ${data.type} ${transactionNo} for ₹${data.amount.toLocaleString('en-IN')}`,
      newValues: newTxn,
    });

    showToast(`Transaction ${transactionNo} recorded.`, 'success');
    return { success: true, message: `Transaction ${transactionNo} recorded.`, transaction: newTxn };
  };

  const updateBankTransaction: BankContextValue['updateBankTransaction'] = (id, updates) => {
    const existing = bankTransactions.find((t) => t.id === id);
    if (!existing) return { success: false, message: 'Transaction not found.' };
    if (!permissions.canCreateEditBankTransactions) {
      return { success: false, message: 'Unauthorized.' };
    }
    if (permissions.isJuniorAccountant && existing.createdBy !== currentUser.email) {
      return { success: false, message: 'Junior Accountant can only edit their own transactions.' };
    }

    const targetDate = updates.date || existing.date;
    const locked = isDateLocked(existing.date) || isDateLocked(targetDate);
    if (locked && !permissions.isOwnerAdmin) {
      return { success: false, message: 'This month is period-locked. Only Owner/Admin can modify it.' };
    }

    const nextType = updates.type || existing.type;
    const nextAcc = updates.bankAccountId || existing.bankAccountId;
    const nextTo = nextType === 'Transfer' ? updates.toAccountId ?? existing.toAccountId : undefined;
    const nextHead = nextType === 'Transfer' ? undefined : updates.headId ?? existing.headId;
    const nextAmt = updates.amount !== undefined ? Number(updates.amount) : existing.amount;
    const rawSecHead =
      nextType === 'Transfer'
        ? undefined
        : updates.secondaryHeadId !== undefined
        ? updates.secondaryHeadId
        : existing.secondaryHeadId;
    const nextSecHead = rawSecHead && rawSecHead !== nextHead ? rawSecHead : undefined;
    const rawSecAmt =
      updates.secondaryHeadAmount !== undefined
        ? updates.secondaryHeadAmount
        : existing.secondaryHeadAmount;
    const nextSecAmt = nextSecHead
      ? Number(Math.min(nextAmt, Math.max(0, Number(rawSecAmt) || 0)).toFixed(2))
      : undefined;

    if (nextAmt <= 0) return { success: false, message: 'Amount must be greater than zero.' };

    const updatedTxn: BankTransaction = {
      ...existing,
      ...updates,
      type: nextType,
      bankAccountId: nextAcc,
      toAccountId: nextTo,
      headId: nextHead,
      secondaryHeadId: nextSecHead,
      secondaryHeadName: nextSecHead ? (updates.secondaryHeadName ?? existing.secondaryHeadName) : undefined,
      secondaryHeadAmount: nextSecAmt,
      amount: nextAmt,
      financialYear: deriveFinancialYear(targetDate),
      ledgerEntries: buildDoubleEntryLines(
        id,
        nextType,
        nextAcc,
        nextHead,
        nextTo,
        nextAmt,
        nextSecHead,
        nextSecAmt
      ),
      updatedBy: currentUser.email,
      updatedAt: new Date().toISOString(),
    };

    setBankTransactions((prev) => prev.map((t) => (t.id === id ? updatedTxn : t)));
    appendBankAudit({
      action: 'EDIT',
      entityType: 'BankTransaction',
      entityId: id,
      entityRef: existing.transactionNo,
      summary: `${locked ? '[LOCKED PERIOD OVERRIDE] ' : ''}Edited ${existing.transactionNo}`,
      oldValues: existing,
      newValues: updatedTxn,
    });
    showToast(`Transaction ${existing.transactionNo} updated.`, 'success');
    return { success: true, message: 'Transaction updated.' };
  };

  const voidBankTransaction = (id: string, reason: string): { success: boolean; message: string } => {
    if (!permissions.canVoidBankTransactions) {
      return { success: false, message: 'Unauthorized: Only Owner/Admin and Master Accountant can void transactions.' };
    }
    if (!reason.trim()) {
      return { success: false, message: 'A void reason is required.' };
    }
    const existing = bankTransactions.find((t) => t.id === id);
    if (!existing) return { success: false, message: 'Transaction not found.' };
    const locked = isDateLocked(existing.date);
    if (locked && !permissions.isOwnerAdmin) {
      return { success: false, message: `Period ${existing.date.slice(0, 7)} is locked. Only Owner/Admin can void.` };
    }

    setBankTransactions((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              status: 'Void',
              voidReason: reason.trim(),
              voidedBy: currentUser.email,
              voidedAt: new Date().toISOString(),
            }
          : t
      )
    );
    appendBankAudit({
      action: 'VOID',
      entityType: 'BankTransaction',
      entityId: id,
      entityRef: existing.transactionNo,
      summary: `Voided ${existing.transactionNo} (₹${existing.amount.toLocaleString('en-IN')})`,
      reason: reason.trim(),
    });
    showToast(`Transaction ${existing.transactionNo} voided.`, 'info');
    return { success: true, message: 'Transaction voided.' };
  };

  const permanentlyDeleteBankTransaction = (id: string, reason: string): { success: boolean; message: string } => {
    if (!permissions.canDeleteBankTransactions) {
      return { success: false, message: 'Unauthorized: Only Owner/Admin can permanently delete transactions.' };
    }
    const existing = bankTransactions.find((t) => t.id === id);
    if (!existing) return { success: false, message: 'Transaction not found.' };
    setBankTransactions((prev) => prev.filter((t) => t.id !== id));
    appendBankAudit({
      action: 'DELETE',
      entityType: 'BankTransaction',
      entityId: id,
      entityRef: existing.transactionNo,
      summary: `Permanently deleted ${existing.transactionNo} (₹${existing.amount.toLocaleString('en-IN')})`,
      reason: reason.trim() || 'Admin permanent deletion',
      oldValues: existing,
    });
    showToast(`Transaction ${existing.transactionNo} permanently deleted.`, 'success');
    return { success: true, message: 'Transaction permanently deleted.' };
  };

  const bulkDeleteBankTransactions = (ids: string[], reason: string): { deleted: number; message: string } => {
    if (!permissions.canDeleteBankTransactions) {
      return { deleted: 0, message: 'Unauthorized: Only Owner/Admin can permanently delete transactions.' };
    }
    if (ids.length === 0) return { deleted: 0, message: 'No transactions selected.' };
    const idSet = new Set(ids);
    const toDelete = bankTransactions.filter((t) => idSet.has(t.id));
    if (toDelete.length === 0) return { deleted: 0, message: 'No matching transactions found.' };

    setBankTransactions((prev) => prev.filter((t) => !idSet.has(t.id)));
    appendBankAudit({
      action: 'DELETE',
      entityType: 'BankTransaction',
      entityId: 'bulk-delete',
      entityRef: `BULK (${toDelete.length})`,
      summary: `Bulk permanently deleted ${toDelete.length} transaction(s)`,
      reason: reason.trim() || 'Admin bulk deletion',
    });
    const msg = `Permanently deleted ${toDelete.length} transaction(s).`;
    showToast(msg, 'success');
    return { deleted: toDelete.length, message: msg };
  };

  const updateChequeStatus = (
    id: string,
    chequeStatus: ChequeStatus,
    clearedDate?: string
  ): { success: boolean; message: string } => {
    if (!permissions.canCreateEditBankTransactions) {
      return { success: false, message: 'Unauthorized.' };
    }
    const existing = bankTransactions.find((t) => t.id === id);
    if (!existing) return { success: false, message: 'Transaction not found.' };
    setBankTransactions((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              chequeStatus,
              clearedDate: chequeStatus === 'Cleared' ? clearedDate || new Date().toISOString().split('T')[0] : t.clearedDate,
              updatedBy: currentUser.email,
              updatedAt: new Date().toISOString(),
            }
          : t
      )
    );
    appendBankAudit({
      action: 'EDIT',
      entityType: 'BankTransaction',
      entityId: id,
      entityRef: existing.transactionNo,
      summary: `Updated cheque status to ${chequeStatus} on ${existing.transactionNo}`,
    });
    showToast(`Cheque status updated to ${chequeStatus}.`, 'success');
    return { success: true, message: 'Cheque status updated.' };
  };

  const postDraftTransaction = (id: string): { success: boolean; message: string } => {
    if (!permissions.canCreateEditBankTransactions) {
      return { success: false, message: 'Unauthorized.' };
    }
    const existing = bankTransactions.find((t) => t.id === id);
    if (!existing || existing.status !== 'Draft') {
      return { success: false, message: 'Draft transaction not found.' };
    }
    if (isDateLocked(existing.date) && !permissions.isOwnerAdmin) {
      return { success: false, message: `Period ${existing.date.slice(0, 7)} is locked.` };
    }
    setBankTransactions((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, status: 'Active', updatedBy: currentUser.email, updatedAt: new Date().toISOString() } : t
      )
    );
    appendBankAudit({
      action: 'CREATE',
      entityType: 'BankTransaction',
      entityId: id,
      entityRef: existing.transactionNo,
      summary: `Approved & posted recurring draft ${existing.transactionNo}`,
    });
    showToast(`Draft ${existing.transactionNo} posted to ledger.`, 'success');
    return { success: true, message: 'Draft posted.' };
  };

  // Bank Reconciliation
  const importStatementLines = (lines: BankStatementLine[]) => {
    if (!permissions.canReconcileBank) return;
    setStatementLines((prev) => [...lines, ...prev]);
    appendBankAudit({
      action: 'RECONCILE',
      entityType: 'Reconciliation',
      entityId: lines[0]?.bankAccountId || 'statement',
      summary: `Imported ${lines.length} bank statement lines for reconciliation`,
    });
    showToast(`Imported ${lines.length} bank statement lines.`, 'success');
  };

  const matchAndReconcile = (statementLineId: string, transactionId: string): { success: boolean; message: string } => {
    if (!permissions.canReconcileBank) {
      return { success: false, message: 'Unauthorized: Only Owner/Admin and Master Accountant can reconcile.' };
    }
    const line = statementLines.find((l) => l.id === statementLineId);
    const txn = bankTransactions.find((t) => t.id === transactionId);
    if (!line || !txn) return { success: false, message: 'Statement line or transaction not found.' };
    if (isDateLocked(txn.date) && !permissions.isOwnerAdmin) {
      return { success: false, message: `Period ${txn.date.slice(0, 7)} is locked.` };
    }

    const now = new Date().toISOString();
    setStatementLines((prev) =>
      prev.map((l) => (l.id === statementLineId ? { ...l, status: 'Matched', matchedTransactionId: transactionId } : l))
    );
    setBankTransactions((prev) =>
      prev.map((t) =>
        t.id === transactionId
          ? {
              ...t,
              reconciled: true,
              reconciledAt: now,
              reconciledBy: currentUser.email,
              clearedDate: t.clearedDate || line.date,
              reconciledStatementLineId: statementLineId,
            }
          : t
      )
    );
    appendBankAudit({
      action: 'RECONCILE',
      entityType: 'Reconciliation',
      entityId: transactionId,
      entityRef: txn.transactionNo,
      summary: `Reconciled ${txn.transactionNo} with statement line (${line.date}, ${line.reference || line.description})`,
    });
    showToast(`Matched & reconciled ${txn.transactionNo}.`, 'success');
    return { success: true, message: 'Reconciled.' };
  };

  const toggleTransactionReconciled = (transactionId: string, reconciled: boolean): { success: boolean; message: string } => {
    if (!permissions.canReconcileBank) {
      return { success: false, message: 'Unauthorized.' };
    }
    const txn = bankTransactions.find((t) => t.id === transactionId);
    if (!txn) return { success: false, message: 'Transaction not found.' };
    if (isDateLocked(txn.date) && !permissions.isOwnerAdmin) {
      return { success: false, message: `Period ${txn.date.slice(0, 7)} is locked.` };
    }
    const now = new Date().toISOString();
    setBankTransactions((prev) =>
      prev.map((t) =>
        t.id === transactionId
          ? {
              ...t,
              reconciled,
              reconciledAt: reconciled ? now : undefined,
              reconciledBy: reconciled ? currentUser.email : undefined,
            }
          : t
      )
    );
    appendBankAudit({
      action: reconciled ? 'RECONCILE' : 'UNRECONCILE',
      entityType: 'Reconciliation',
      entityId: transactionId,
      entityRef: txn.transactionNo,
      summary: `${reconciled ? 'Marked reconciled' : 'Unreconciled'} ${txn.transactionNo}`,
    });
    return { success: true, message: reconciled ? 'Marked reconciled.' : 'Unreconciled.' };
  };

  const clearStatementLinesForAccount = (bankAccountId: string) => {
    if (!permissions.canReconcileBank) return;
    setStatementLines((prev) => prev.filter((l) => l.bankAccountId !== bankAccountId));
  };

  // Recurring Transactions
  const saveRecurringTemplate = (
    data: Omit<RecurringTransactionTemplate, 'id' | 'createdBy' | 'createdAt'>,
    editingId?: string
  ): { success: boolean; message: string } => {
    if (!permissions.canManageRecurringTransactions) {
      return { success: false, message: 'Unauthorized.' };
    }
    if (!data.name.trim() || data.amount <= 0) {
      return { success: false, message: 'Template name and positive amount are required.' };
    }
    if (editingId) {
      setRecurringTemplates((prev) => prev.map((r) => (r.id === editingId ? { ...r, ...data } : r)));
      showToast(`Recurring schedule "${data.name}" updated.`, 'success');
      return { success: true, message: 'Updated.' };
    }
    const newTpl: RecurringTransactionTemplate = {
      ...data,
      id: `rec-${Date.now()}`,
      createdBy: currentUser.email,
      createdAt: new Date().toISOString(),
    };
    setRecurringTemplates((prev) => [newTpl, ...prev]);
    appendBankAudit({
      action: 'CREATE',
      entityType: 'RecurringTemplate',
      entityId: newTpl.id,
      summary: `Created recurring schedule "${newTpl.name}" (₹${newTpl.amount.toLocaleString('en-IN')}, ${newTpl.frequency})`,
    });
    showToast(`Recurring schedule "${newTpl.name}" created.`, 'success');
    return { success: true, message: 'Created.' };
  };

  const deleteRecurringTemplate = (id: string) => {
    if (!permissions.canManageRecurringTransactions) return;
    setRecurringTemplates((prev) => prev.filter((r) => r.id !== id));
    showToast('Recurring schedule removed.', 'info');
  };

  const generateDueRecurringDrafts = (): { createdCount: number; message: string } => {
    if (!permissions.canCreateEditBankTransactions) {
      return { createdCount: 0, message: 'Unauthorized.' };
    }
    const todayStr = new Date().toISOString().split('T')[0];
    let createdCount = 0;

    setBankTransactions((prevTxns) => {
      const nextTxns = [...prevTxns];
      setRecurringTemplates((prevTpls) =>
        prevTpls.map((tpl) => {
          if (!tpl.active || tpl.nextDueDate > todayStr) return tpl;
          const id = `btxn-draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const transactionNo = getNextTxnNo(nextTxns);
          const draft: BankTransaction = {
            id,
            transactionNo,
            date: tpl.nextDueDate,
            financialYear: deriveFinancialYear(tpl.nextDueDate),
            type: tpl.type,
            bankAccountId: tpl.bankAccountId,
            toAccountId: tpl.toAccountId,
            headId: tpl.headId,
            amount: tpl.amount,
            paymentMode: tpl.paymentMode,
            partyType: tpl.partyType,
            partyId: tpl.partyId,
            partyName: tpl.partyName,
            narration: `[Recurring Draft] ${tpl.narration || tpl.name}`,
            sourceTag: 'recurring',
            isAutoPosted: false,
            reconciled: false,
            status: 'Draft',
            ledgerEntries: buildDoubleEntryLines(id, tpl.type, tpl.bankAccountId, tpl.headId, tpl.toAccountId, tpl.amount),
            createdBy: currentUser.email,
            createdByRole: currentUser.role,
            createdAt: new Date().toISOString(),
          };
          nextTxns.unshift(draft);
          createdCount += 1;
          return {
            ...tpl,
            lastGeneratedDate: tpl.nextDueDate,
            nextDueDate: advanceDateByFrequency(tpl.nextDueDate, tpl.frequency),
          };
        })
      );
      return nextTxns;
    });

    const msg =
      createdCount > 0
        ? `Generated ${createdCount} recurring draft(s) for review.`
        : 'No recurring transactions are currently due.';
    showToast(msg, createdCount > 0 ? 'success' : 'info');
    return { createdCount, message: msg };
  };

  // Rebuild & Verify (Owner/Admin only)
  const rebuildAndVerify = (): BankRebuildReport => {
    const report = runBankRebuildVerification(bankAccounts, transactionHeads, bankTransactions, accountBalances);
    setLastRebuildReport(report);
    appendBankAudit({
      action: 'REBUILD',
      entityType: 'System',
      entityId: 'bank-rebuild',
      summary: `Ledger rebuild & verification: ${report.matchedCleanly ? 'PASSED (0 variance)' : 'VARIANCE DETECTED'} across ${report.transactionsChecked} transactions.`,
    });
    showToast(
      report.matchedCleanly
        ? 'Rebuild & Verify PASSED: All account balances & ledgers reconcile 100%.'
        : 'Rebuild detected a variance — inspect report.',
      report.matchedCleanly ? 'success' : 'error'
    );
    return report;
  };

  const bulkImportBankTransactions: BankContextValue['bulkImportBankTransactions'] = (rows) => {
    if (!permissions.canCreateEditBankTransactions) {
      return { imported: 0, skipped: rows.length, message: 'Unauthorized: Viewer cannot import transactions.' };
    }

    let imported = 0;
    let skipped = 0;
    const now = new Date().toISOString();

    setBankTransactions((prev) => {
      const next = [...prev];
      for (const row of rows) {
        if (!row.amount || row.amount <= 0 || !row.date) {
          skipped += 1;
          continue;
        }
        if (row.type === 'Transfer' && (!row.toAccountId || row.toAccountId === row.bankAccountId)) {
          skipped += 1;
          continue;
        }
        if (row.type !== 'Transfer' && !row.headId && !row.ledgerAccountId && transactionHeads.some((h) => h.active)) {
          skipped += 1;
          continue;
        }
        if (isDateLocked(row.date) && !permissions.isOwnerAdmin) {
          skipped += 1;
          continue;
        }

        const id = `btxn-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${imported}`;
        const transactionNo = getNextTxnNo(next);
        const newTxn: BankTransaction = {
          ...row,
          headId: row.type === 'Transfer' ? undefined : row.headId,
          toAccountId: row.type === 'Transfer' ? row.toAccountId : undefined,
          id,
          transactionNo,
          financialYear: deriveFinancialYear(row.date),
          sourceTag: 'manual',
          isAutoPosted: false,
          ledgerEntries: buildDoubleEntryLines(
            id,
            row.type,
            row.bankAccountId,
            row.type === 'Transfer' ? undefined : row.headId,
            row.type === 'Transfer' ? row.toAccountId : undefined,
            row.amount
          ),
          createdBy: currentUser.email,
          createdByRole: currentUser.role,
          createdAt: now,
        };
        next.unshift(newTxn);
        imported += 1;
      }
      return next;
    });

    if (imported > 0) {
      appendBankAudit({
        action: 'CREATE',
        entityType: 'BankTransaction',
        entityId: 'bulk-import',
        summary: `Bulk imported ${imported} bank transaction(s)${skipped > 0 ? ` (${skipped} skipped)` : ''}`,
      });
    }

    const msg = `Imported ${imported} transaction(s)${skipped > 0 ? `, ${skipped} skipped` : ''}.`;
    showToast(msg, imported > 0 ? 'success' : 'warning');
    return { imported, skipped, message: msg };
  };

  return (
    <BankContext.Provider
      value={{
        bankAccounts,
        transactionHeads,
        ledgerAccounts,
        bankTransactions,
        recurringTemplates,
        statementLines,
        bankAuditLogs,
        bankPeriodLocks,
        accountBalances,
        lastRebuildReport,
        saveBankAccount,
        removeOrDeactivateBankAccount,
        toggleBankAccountStatus,
        saveTransactionHead,
        removeOrDeactivateTransactionHead,
        toggleTransactionHeadActive,
        saveLedgerAccount,
        deleteOrDeactivateLedgerAccount,
        addBankTransaction,
        updateBankTransaction,
        voidBankTransaction,
        permanentlyDeleteBankTransaction,
        bulkDeleteBankTransactions,
        updateChequeStatus,
        postDraftTransaction,
        importStatementLines,
        matchAndReconcile,
        toggleTransactionReconciled,
        clearStatementLinesForAccount,
        saveRecurringTemplate,
        deleteRecurringTemplate,
        generateDueRecurringDrafts,
        isDateLocked,
        lockBankPeriod,
        unlockBankPeriod,
        rebuildAndVerify,
        bulkImportBankTransactions,
      }}
    >
      {children}
    </BankContext.Provider>
  );
};

export function useBank(): BankContextValue {
  const ctx = useContext(BankContext);
  if (!ctx) {
    throw new Error('useBank must be used within a BankProvider');
  }
  return ctx;
}
