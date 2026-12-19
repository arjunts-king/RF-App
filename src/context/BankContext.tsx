import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, ReactNode } from 'react';
import {
  BankAccount,
  BankAuditLog,
  BankPaymentMode,
  BankRebuildReport,
  BankStatementLine,
  BankTransaction,
  BankTransactionType,
  ChequeStatus,
  RecurringTransactionTemplate,
  TransactionHead,
} from '../types';
import { useAuth } from './AuthContext';
import { useData } from './DataContext';
import { useFinancialYear } from './FinancialYearContext';
import { useToast } from './ToastContext';
import { getDbPrefixForFinancialYear } from '../utils/financialYear';
import { idbGet, idbSet } from '../utils/storage';
import {
  buildDoubleEntryLines,
  computeAccountBalance,
  deriveFinancialYear,
  runBankRebuildVerification,
  STARTER_TRANSACTION_HEADS,
} from '../utils/bankCalculations';

interface BankContextValue {
  // Master data (bankAccounts comes from DataContext)
  bankAccounts: BankAccount[];
  transactionHeads: TransactionHead[];
  bankTransactions: BankTransaction[];
  recurringTemplates: RecurringTransactionTemplate[];
  statementLines: BankStatementLine[];
  bankAuditLogs: BankAuditLog[];
  autoPostEnabled: boolean;
  setAutoPostEnabled: (enabled: boolean) => void;
  accountBalances: Record<string, number>;
  lastRebuildReport: BankRebuildReport | null;

  // Bank Account actions (extending DataContext)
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
  ) => { success: boolean; message: string };
  removeOrDeactivateTransactionHead: (id: string) => { success: boolean; action: 'deleted' | 'deactivated' | 'blocked'; message: string };
  toggleTransactionHeadActive: (id: string) => void;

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
  updateChequeStatus: (id: string, chequeStatus: ChequeStatus, clearedDate?: string) => { success: boolean; message: string };
  postDraftTransaction: (id: string) => { success: boolean; message: string };

  // Auto-posting sync
  syncAutoPostedTransactions: (manualTrigger?: boolean) => { added: number; updated: number; voided: number };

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

function mapPurchasePaymentMode(mode: string): BankPaymentMode {
  if (mode === 'Cheque') return 'Cheque';
  if (mode === 'Cash') return 'Cash';
  if (mode === 'UPI') return 'UPI';
  if (mode === 'RTGS/NEFT' || mode === 'Bank Transfer') return 'NEFT';
  return 'NEFT';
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
  const {
    bankAccounts,
    addBankAccount,
    updateBankAccount,
    deleteBankAccount,
    toggleBankAccountActive,
    purchases,
    payments,
    salesInvoices,
    suppliers,
    customers,
    periodCloseLocks,
    logAudit,
  } = useData();

  const prefix = getDbPrefixForFinancialYear(activeFinancialYear);

  const keys = useMemo(
    () => ({
      heads: `${prefix}bank_transaction_heads`,
      txns: `${prefix}bank_transactions`,
      recurring: `${prefix}bank_recurring_templates`,
      statements: `${prefix}bank_statement_lines`,
      audit: `${prefix}bank_audit_logs`,
      autoPost: `${prefix}bank_autopost_enabled`,
    }),
    [prefix]
  );

  const [transactionHeads, setTransactionHeads] = useState<TransactionHead[]>(() =>
    readLS<TransactionHead[]>(keys.heads, STARTER_TRANSACTION_HEADS)
  );
  const [bankTransactions, setBankTransactions] = useState<BankTransaction[]>(() =>
    readLS<BankTransaction[]>(keys.txns, [])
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
  const [autoPostEnabled, setAutoPostEnabledState] = useState<boolean>(() =>
    readLS<boolean>(keys.autoPost, true)
  );
  const [lastRebuildReport, setLastRebuildReport] = useState<BankRebuildReport | null>(null);

  // Reload when FY changes
  useEffect(() => {
    let active = true;
    const load = async () => {
      const lsHeads = readLS<TransactionHead[] | null>(keys.heads, null);
      const idbHeads = lsHeads ?? (await idbGet<TransactionHead[]>(keys.heads));
      if (active) setTransactionHeads(idbHeads && idbHeads.length > 0 ? idbHeads : STARTER_TRANSACTION_HEADS);

      const lsTxns = readLS<BankTransaction[] | null>(keys.txns, null);
      const idbTxns = lsTxns ?? (await idbGet<BankTransaction[]>(keys.txns));
      if (active) setBankTransactions(idbTxns ?? []);

      const lsRec = readLS<RecurringTransactionTemplate[] | null>(keys.recurring, null);
      const idbRec = lsRec ?? (await idbGet<RecurringTransactionTemplate[]>(keys.recurring));
      if (active) setRecurringTemplates(idbRec ?? []);

      const lsStmt = readLS<BankStatementLine[] | null>(keys.statements, null);
      const idbStmt = lsStmt ?? (await idbGet<BankStatementLine[]>(keys.statements));
      if (active) setStatementLines(idbStmt ?? []);

      const lsAud = readLS<BankAuditLog[] | null>(keys.audit, null);
      const idbAud = lsAud ?? (await idbGet<BankAuditLog[]>(keys.audit));
      if (active) setBankAuditLogs(idbAud ?? []);

      setAutoPostEnabledState(readLS<boolean>(keys.autoPost, true));
    };
    void load();
    return () => {
      active = false;
    };
  }, [keys]);

  // Persist changes
  useEffect(() => {
    writeLS(keys.heads, transactionHeads);
  }, [keys.heads, transactionHeads]);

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

  const setAutoPostEnabled = useCallback(
    (enabled: boolean) => {
      setAutoPostEnabledState(enabled);
      writeLS(keys.autoPost, enabled);
    },
    [keys.autoPost]
  );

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
      return periodCloseLocks.some((l) => l.period === period && l.status === 'locked');
    },
    [periodCloseLocks]
  );

  // Server-style computed account balances
  const accountBalances = useMemo(() => {
    const map: Record<string, number> = {};
    for (const acc of bankAccounts) {
      map[acc.id] = computeAccountBalance(acc, bankTransactions);
    }
    return map;
  }, [bankAccounts, bankTransactions]);

  // Idempotent Auto-Posting Sync from Purchase & Sales
  const syncAutoPostedTransactions = useCallback(
    (manualTrigger = false): { added: number; updated: number; voided: number } => {
      if (!autoPostEnabled && !manualTrigger) {
        return { added: 0, updated: 0, voided: 0 };
      }

      const supplierMap = new Map(suppliers.map((s) => [s.id, s]));
      const customerMap = new Map(customers.map((c) => [c.id, c]));
      const fallbackAccountId = bankAccounts[0]?.id || '';

      interface DesiredAuto {
        autoSourceKey: string;
        date: string;
        type: BankTransactionType;
        bankAccountId: string;
        headId: string;
        amount: number;
        paymentMode: BankPaymentMode;
        reference: string;
        partyType: 'Supplier' | 'Customer';
        partyId: string;
        partyName: string;
        narration: string;
        linkedRecordType: BankTransaction['linkedRecordType'];
        linkedRecordId: string;
        linkedRecordRef: string;
        sourceTag: 'from Purchase' | 'from Sales';
        status: 'Active' | 'Void';
        voidReason?: string;
      }

      const desiredList: DesiredAuto[] = [];

      // 1. Purchase standalone payments
      const purchaseIdsWithStandalone = new Set<string>();
      for (const pay of payments) {
        if (pay.purchaseId) purchaseIdsWithStandalone.add(pay.purchaseId);
        if (!pay.paidFromAccountId || pay.amount <= 0) continue;
        const sup = supplierMap.get(pay.supplierId);
        desiredList.push({
          autoSourceKey: `pur-pay-${pay.id}`,
          date: pay.paymentDate,
          type: 'Payment',
          bankAccountId: pay.paidFromAccountId,
          headId: 'head-supplier-payments',
          amount: Number(pay.amount),
          paymentMode: mapPurchasePaymentMode(pay.paymentMode),
          reference: pay.referenceNo || pay.paymentNo,
          partyType: 'Supplier',
          partyId: pay.supplierId,
          partyName: sup?.name || 'Supplier',
          narration: pay.notes || `Supplier payment ${pay.paymentNo}`,
          linkedRecordType: 'PurchasePayment',
          linkedRecordId: pay.id,
          linkedRecordRef: pay.paymentNo,
          sourceTag: 'from Purchase',
          status: pay.isVoided ? 'Void' : 'Active',
          voidReason: pay.voidReason,
        });
      }

      // 2. Purchase direct payments (recorded on Purchase entry form)
      for (const pur of purchases) {
        const directAmt =
          pur.directAmountPaid !== undefined
            ? pur.directAmountPaid
            : !purchaseIdsWithStandalone.has(pur.id)
            ? pur.amountPaid
            : 0;
        if (!directAmt || directAmt <= 0 || !pur.paidFromAccountId) continue;
        const sup = supplierMap.get(pur.supplierId);
        desiredList.push({
          autoSourceKey: `pur-direct-${pur.id}`,
          date: pur.paymentDate || pur.purchaseDate,
          type: 'Payment',
          bankAccountId: pur.paidFromAccountId,
          headId: 'head-supplier-payments',
          amount: Number(directAmt),
          paymentMode: 'NEFT',
          reference: pur.purchaseId,
          partyType: 'Supplier',
          partyId: pur.supplierId,
          partyName: sup?.name || 'Supplier',
          narration: `Purchase payment at entry (${pur.purchaseId})`,
          linkedRecordType: 'Purchase',
          linkedRecordId: pur.id,
          linkedRecordRef: pur.purchaseId,
          sourceTag: 'from Purchase',
          status: pur.isVoided ? 'Void' : 'Active',
          voidReason: pur.voidReason,
        });
      }

      // 3. Sales Realizations
      for (const inv of salesInvoices) {
        if (!inv.realizations || inv.realizations.length === 0) continue;
        const cust = customerMap.get(inv.consigneeId);
        for (const real of inv.realizations) {
          const amtInr = Number(real.amountINR) || 0;
          if (amtInr <= 0) continue;
          const accId = real.bankAccountId || fallbackAccountId;
          if (!accId) continue;
          desiredList.push({
            autoSourceKey: `sales-real-${inv.id}-${real.id}`,
            date: real.settlementDate,
            type: 'Receipt',
            bankAccountId: accId,
            headId: 'head-sales-realization',
            amount: amtInr,
            paymentMode: 'NEFT',
            reference: real.bankRefNo || inv.invoiceNo,
            partyType: 'Customer',
            partyId: inv.consigneeId,
            partyName: cust?.name || 'Customer',
            narration: `Sales realization ${inv.invoiceNo}${real.paymentType ? ` (${real.paymentType})` : ''}`,
            linkedRecordType: 'SalesRealization',
            linkedRecordId: inv.id,
            linkedRecordRef: inv.invoiceNo,
            sourceTag: 'from Sales',
            status: inv.isVoided ? 'Void' : 'Active',
            voidReason: inv.voidReason,
          });
        }
      }

      let added = 0;
      let updated = 0;
      let voided = 0;

      setBankTransactions((prev) => {
        const next = [...prev];
        const byAutoKey = new Map<string, number>();
        next.forEach((t, idx) => {
          if (t.isAutoPosted && t.autoSourceKey) {
            byAutoKey.set(t.autoSourceKey, idx);
          }
        });

        const desiredKeys = new Set<string>();

        for (const d of desiredList) {
          desiredKeys.add(d.autoSourceKey);
          const existingIdx = byAutoKey.get(d.autoSourceKey);
          if (existingIdx !== undefined) {
            const cur = next[existingIdx];
            const changed =
              cur.date !== d.date ||
              cur.amount !== d.amount ||
              cur.bankAccountId !== d.bankAccountId ||
              cur.reference !== d.reference ||
              cur.partyId !== d.partyId ||
              cur.partyName !== d.partyName ||
              cur.status !== d.status ||
              cur.voidReason !== d.voidReason ||
              cur.narration !== d.narration;

            if (changed) {
              next[existingIdx] = {
                ...cur,
                date: d.date,
                financialYear: deriveFinancialYear(d.date),
                bankAccountId: d.bankAccountId,
                amount: d.amount,
                paymentMode: d.paymentMode,
                reference: d.reference,
                partyType: d.partyType,
                partyId: d.partyId,
                partyName: d.partyName,
                narration: d.narration,
                status: d.status,
                voidReason: d.voidReason,
                ledgerEntries: buildDoubleEntryLines(cur.id, d.type, d.bankAccountId, d.headId, undefined, d.amount),
                updatedAt: new Date().toISOString(),
              };
              updated += 1;
            }
          } else if (d.status === 'Active') {
            const id = `btxn-auto-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            const transactionNo = getNextTxnNo(next);
            const newTxn: BankTransaction = {
              id,
              transactionNo,
              date: d.date,
              financialYear: deriveFinancialYear(d.date),
              type: d.type,
              bankAccountId: d.bankAccountId,
              headId: d.headId,
              amount: d.amount,
              paymentMode: d.paymentMode,
              reference: d.reference,
              partyType: d.partyType,
              partyId: d.partyId,
              partyName: d.partyName,
              narration: d.narration,
              linkedRecordType: d.linkedRecordType,
              linkedRecordId: d.linkedRecordId,
              linkedRecordRef: d.linkedRecordRef,
              sourceTag: d.sourceTag,
              isAutoPosted: true,
              autoSourceKey: d.autoSourceKey,
              reconciled: false,
              status: 'Active',
              ledgerEntries: buildDoubleEntryLines(id, d.type, d.bankAccountId, d.headId, undefined, d.amount),
              createdBy: 'system-auto-sync',
              createdAt: new Date().toISOString(),
            };
            next.push(newTxn);
            added += 1;
          }
        }

        // Void auto-posted entries whose source was deleted
        for (let i = 0; i < next.length; i++) {
          const t = next[i];
          if (t.isAutoPosted && t.autoSourceKey && !desiredKeys.has(t.autoSourceKey) && t.status === 'Active') {
            next[i] = {
              ...t,
              status: 'Void',
              voidReason: 'Source record removed or voided in source module',
              voidedAt: new Date().toISOString(),
              voidedBy: 'system-auto-sync',
            };
            voided += 1;
          }
        }

        if (added === 0 && updated === 0 && voided === 0) {
          return prev;
        }
        return next;
      });

      if (manualTrigger) {
        appendBankAudit({
          action: 'SYNC',
          entityType: 'System',
          entityId: 'auto-post-sync',
          summary: `Auto-posting sync completed: ${added} added, ${updated} updated, ${voided} voided.`,
        });
        showToast(`Sync complete: ${added} added, ${updated} updated, ${voided} reversed.`, 'success');
      }

      return { added, updated, voided };
    },
    [autoPostEnabled, bankAccounts, customers, payments, purchases, salesInvoices, suppliers, appendBankAudit, showToast]
  );

  // Run auto-posting sync whenever source data changes
  useEffect(() => {
    if (autoPostEnabled) {
      syncAutoPostedTransactions(false);
    }
  }, [autoPostEnabled, syncAutoPostedTransactions]);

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
      updateBankAccount(editingId, data);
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

    addBankAccount(data);
    appendBankAudit({
      action: 'CREATE',
      entityType: 'BankAccount',
      entityId: data.code,
      entityRef: data.code,
      summary: `Created bank account ${data.name} (${data.code})`,
      newValues: data,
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

    const hasTxns =
      bankTransactions.some((t) => t.bankAccountId === id || t.toAccountId === id) ||
      payments.some((p) => p.paidFromAccountId === id) ||
      purchases.some((p) => p.paidFromAccountId === id) ||
      salesInvoices.some((inv) => inv.realizations?.some((r) => r.bankAccountId === id));

    if (hasTxns) {
      updateBankAccount(id, { active: false });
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
      updateBankAccount(id, { active: false });
      return {
        success: true,
        action: 'deactivated',
        message: 'Only Owner/Admin can permanently delete. Account deactivated instead.',
      };
    }

    const res = deleteBankAccount(id);
    if (res.success) {
      appendBankAudit({
        action: 'DELETE',
        entityType: 'BankAccount',
        entityId: id,
        entityRef: acc.code,
        summary: `Permanently deleted unused bank account ${acc.name} (${acc.code})`,
      });
      showToast(`Bank account "${acc.name}" deleted.`, 'success');
      return { success: true, action: 'deleted', message: 'Account deleted.' };
    }
    return { success: false, action: 'blocked', message: res.message || 'Could not delete account.' };
  };

  const toggleBankAccountStatus = (id: string) => {
    if (!permissions.canManageBankAccounts) return;
    const acc = bankAccounts.find((a) => a.id === id);
    toggleBankAccountActive(id);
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
  ): { success: boolean; message: string } => {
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
      setTransactionHeads((prev) =>
        prev.map((h) => (h.id === editingId ? { ...h, ...data, updatedAt: now } : h))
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
      return { success: true, message: 'Transaction head updated.' };
    }

    const newHead: TransactionHead = {
      ...data,
      id: `head-${Date.now()}`,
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
    return { success: true, message: 'Transaction head created.' };
  };

  const removeOrDeactivateTransactionHead = (
    id: string
  ): { success: boolean; action: 'deleted' | 'deactivated' | 'blocked'; message: string } => {
    if (!permissions.canManageTransactionHeads) {
      return { success: false, action: 'blocked', message: 'Unauthorized.' };
    }
    const head = transactionHeads.find((h) => h.id === id);
    if (!head) return { success: false, action: 'blocked', message: 'Head not found.' };

    const hasTxns = bankTransactions.some((t) => t.headId === id);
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
    } else if (!data.headId) {
      return { success: false, message: 'Transaction Head is required for Payment and Receipt.' };
    }

    const locked = isDateLocked(data.date);
    if (locked && !permissions.isOwnerAdmin) {
      return { success: false, message: `Period ${data.date.slice(0, 7)} is locked. Only Owner/Admin can post into a closed month.` };
    }

    const id = `btxn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const transactionNo = getNextTxnNo(bankTransactions);
    const ledgerEntries = buildDoubleEntryLines(
      id,
      data.type,
      data.bankAccountId,
      data.type === 'Transfer' ? undefined : data.headId,
      data.type === 'Transfer' ? data.toAccountId : undefined,
      data.amount
    );

    const newTxn: BankTransaction = {
      ...data,
      headId: data.type === 'Transfer' ? undefined : data.headId,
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
    logAudit('CREATE', 'BankTransaction', transactionNo, { newValues: { type: data.type, amount: data.amount, date: data.date } });

    showToast(`Transaction ${transactionNo} recorded.`, 'success');
    return { success: true, message: `Transaction ${transactionNo} recorded.`, transaction: newTxn };
  };

  const updateBankTransaction: BankContextValue['updateBankTransaction'] = (id, updates) => {
    const existing = bankTransactions.find((t) => t.id === id);
    if (!existing) return { success: false, message: 'Transaction not found.' };
    if (existing.isAutoPosted) {
      return { success: false, message: `Auto-posted entry (${existing.sourceTag}) is read-only. Edit it at its source module.` };
    }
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

    if (nextAmt <= 0) return { success: false, message: 'Amount must be greater than zero.' };

    const updatedTxn: BankTransaction = {
      ...existing,
      ...updates,
      type: nextType,
      bankAccountId: nextAcc,
      toAccountId: nextTo,
      headId: nextHead,
      amount: nextAmt,
      financialYear: deriveFinancialYear(targetDate),
      ledgerEntries: buildDoubleEntryLines(id, nextType, nextAcc, nextHead, nextTo, nextAmt),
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
    if (existing.isAutoPosted) {
      return { success: false, message: `Auto-posted entry (${existing.sourceTag}) must be voided at its source.` };
    }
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
    logAudit('VOID', 'BankTransaction', existing.transactionNo, { changeReason: reason.trim() });
    showToast(`Transaction ${existing.transactionNo} voided.`, 'info');
    return { success: true, message: 'Transaction voided.' };
  };

  const permanentlyDeleteBankTransaction = (id: string, reason: string): { success: boolean; message: string } => {
    if (!permissions.canDeleteBankTransactions) {
      return { success: false, message: 'Unauthorized: Only Owner/Admin can permanently delete transactions.' };
    }
    const existing = bankTransactions.find((t) => t.id === id);
    if (!existing) return { success: false, message: 'Transaction not found.' };
    if (existing.isAutoPosted) {
      return { success: false, message: 'Auto-posted transactions cannot be deleted here; delete or void at source.' };
    }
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
    logAudit('DELETE', 'BankTransaction', existing.transactionNo, { changeReason: reason.trim() });
    showToast(`Transaction ${existing.transactionNo} permanently deleted.`, 'success');
    return { success: true, message: 'Transaction permanently deleted.' };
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
        if (!row.amount || row.amount <= 0 || !row.bankAccountId || !row.date) {
          skipped += 1;
          continue;
        }
        if (row.type === 'Transfer' && (!row.toAccountId || row.toAccountId === row.bankAccountId)) {
          skipped += 1;
          continue;
        }
        if (row.type !== 'Transfer' && !row.headId) {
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
      logAudit('CREATE', 'BankTransaction', `BULK (${imported})`, {
        changeReason: `Imported ${imported} bank transactions from Excel/CSV`,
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
        bankTransactions,
        recurringTemplates,
        statementLines,
        bankAuditLogs,
        autoPostEnabled,
        setAutoPostEnabled,
        accountBalances,
        lastRebuildReport,
        saveBankAccount,
        removeOrDeactivateBankAccount,
        toggleBankAccountStatus,
        saveTransactionHead,
        removeOrDeactivateTransactionHead,
        toggleTransactionHeadActive,
        addBankTransaction,
        updateBankTransaction,
        voidBankTransaction,
        permanentlyDeleteBankTransaction,
        updateChequeStatus,
        postDraftTransaction,
        syncAutoPostedTransactions,
        importStatementLines,
        matchAndReconcile,
        toggleTransactionReconciled,
        clearStatementLinesForAccount,
        saveRecurringTemplate,
        deleteRecurringTemplate,
        generateDueRecurringDrafts,
        isDateLocked,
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
