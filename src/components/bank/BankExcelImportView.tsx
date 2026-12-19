import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { useBank } from '../../context/BankContext';
import { useAuth } from '../../context/AuthContext';
import {
  BankAccount,
  BankPaymentMode,
  BankTransactionType,
  TransactionHeadGroup,
  TransactionHeadNature,
} from '../../types';
import { TRANSACTION_HEAD_GROUPS } from '../../utils/bankCalculations';
import {
  FileSpreadsheet,
  Upload,
  Download,
  CheckCircle2,
  AlertTriangle,
  XCircle,
} from 'lucide-react';
import { BankNavTab } from './BankSidebar';

interface BankExcelImportViewProps {
  onNavigateTab?: (tab: BankNavTab) => void;
}

interface ParsedTxnRow {
  rowIndex: number;
  date: string;
  type: BankTransactionType;
  bankAccountId: string;
  bankAccountDisplay: string;
  toAccountId?: string;
  toAccountDisplay?: string;
  headId?: string;
  headDisplay?: string;
  ledgerAccountId?: string;
  amount: number;
  paymentMode: BankPaymentMode;
  reference?: string;
  partyType?: 'Supplier' | 'Customer' | 'Other';
  partyId?: string;
  partyName?: string;
  narration: string;
  status: 'ready' | 'duplicate' | 'locked' | 'error';
  issue?: string;
}

interface ParsedAccountRow {
  rowIndex: number;
  code: string;
  name: string;
  bank: string;
  branch?: string;
  accountNumber?: string;
  ifsc?: string;
  category: 'Savings' | 'Current' | 'Overdraft' | 'Cash Credit' | 'Cash';
  currency: string;
  openingBalance: number;
  openingBalanceDate?: string;
  overdraftLimit: number;
  lowBalanceThreshold: number;
  status: 'ready' | 'error';
  issue?: string;
}

interface ParsedHeadRow {
  rowIndex: number;
  code: string;
  name: string;
  group: TransactionHeadGroup;
  nature: TransactionHeadNature;
  notes?: string;
  status: 'ready' | 'error';
  issue?: string;
}

function norm(v: unknown): string {
  return String(v ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const RESERVED_ACCOUNT_KEYS = new Set([
  'bankaccount',
  'fromaccount',
  'toaccount',
  'receivingaccount',
  'transactionheadaccount',
]);

function getCol(row: Record<string, any>, candidates: string[]): any {
  const keys = Object.keys(row);
  for (const c of candidates) {
    const exact = keys.find((k) => norm(k) === c);
    if (exact !== undefined && row[exact] !== '' && row[exact] !== null && row[exact] !== undefined) {
      return row[exact];
    }
  }
  for (const c of candidates) {
    const partial = keys.find((k) => {
      const nk = norm(k);
      if (c === 'account' && RESERVED_ACCOUNT_KEYS.has(nk)) return false;
      return nk.includes(c);
    });
    if (partial !== undefined && row[partial] !== '' && row[partial] !== null && row[partial] !== undefined) {
      return row[partial];
    }
  }
  return undefined;
}

function parseNum(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const cleaned = String(v ?? '').replace(/[₹$,\s]/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function parseExcelDate(raw: unknown): string {
  if (raw === undefined || raw === null || raw === '') return '';
  if (typeof raw === 'number' && raw > 20000 && raw < 80000) {
    const utcDays = Math.floor(raw - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!isNaN(d.getTime())) return d.toISOString().split('T')[0];
  }
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy4 = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy4) return `${dmy4[3]}-${dmy4[2].padStart(2, '0')}-${dmy4[1].padStart(2, '0')}`;
  const dmy2 = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2})$/);
  if (dmy2) {
    const yr = parseInt(dmy2[3], 10) >= 70 ? `19${dmy2[3]}` : `20${dmy2[3]}`;
    return `${yr}-${dmy2[2].padStart(2, '0')}-${dmy2[1].padStart(2, '0')}`;
  }
  const d = new Date(s);
  if (!isNaN(d.getTime())) return d.toISOString().split('T')[0];
  return '';
}

function sheetToObjectsSmart(ws: XLSX.WorkSheet): Record<string, any>[] {
  const aoa = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
  if (aoa.length === 0) return [];
  // Find header row (first row containing 'date' and ('dr'/'debit'/'amount'/'expensehead'/'narrations'))
  let headerIdx = 0;
  for (let i = 0; i < Math.min(10, aoa.length); i++) {
    const cells = (aoa[i] || []).map((c) => norm(c));
    if (cells.includes('date') && (cells.includes('dr') || cells.includes('debit') || cells.includes('amount') || cells.includes('cr'))) {
      headerIdx = i;
      break;
    }
  }
  const headers = (aoa[headerIdx] || []).map((h, idx) => String(h ?? '').trim() || `Col${idx}`);
  const rows: Record<string, any>[] = [];
  for (let i = headerIdx + 1; i < aoa.length; i++) {
    const rowArr = aoa[i] || [];
    if (rowArr.every((v) => v === '' || v === null || v === undefined)) continue;
    const obj: Record<string, any> = {};
    headers.forEach((h, idx) => {
      obj[h] = rowArr[idx] ?? '';
    });
    rows.push(obj);
  }
  return rows;
}

function normalizePaymentMode(raw: unknown): BankPaymentMode {
  const s = norm(raw);
  if (s.includes('cheque') || s.includes('chq')) return 'Cheque';
  if (s.includes('rtgs')) return 'RTGS';
  if (s.includes('imps')) return 'IMPS';
  if (s.includes('upi')) return 'UPI';
  if (s.includes('card')) return 'Card';
  if (s.includes('cash')) return 'Cash';
  return 'NEFT';
}

export const BankExcelImportView: React.FC<BankExcelImportViewProps> = ({ onNavigateTab }) => {
  const {
    bankAccounts,
    transactionHeads,
    ledgerAccounts,
    bankTransactions,
    bulkImportBankTransactions,
    saveBankAccount,
    saveTransactionHead,
    saveLedgerAccount,
    isDateLocked,
  } = useBank();
  const { permissions } = useAuth();

  const [importType, setImportType] = useState<'transactions' | 'accounts' | 'heads'>('transactions');
  const [defaultBankAccountId, setDefaultBankAccountId] = useState<string>(bankAccounts[0]?.id || '');
  const [autoCreateHeads, setAutoCreateHeads] = useState(true);
  const [autoCreateAccounts, setAutoCreateAccounts] = useState(true);
  const [fileName, setFileName] = useState('');
  const [parsedTxns, setParsedTxns] = useState<ParsedTxnRow[]>([]);
  const [parsedAccounts, setParsedAccounts] = useState<ParsedAccountRow[]>([]);
  const [parsedHeads, setParsedHeads] = useState<ParsedHeadRow[]>([]);
  const [includeDuplicates, setIncludeDuplicates] = useState(false);
  const [resultMsg, setResultMsg] = useState('');

  const accountMatcher = useMemo(() => {
    return (raw: unknown): BankAccount | undefined => {
      const q = String(raw ?? '').trim().toLowerCase();
      if (!q) return undefined;
      return bankAccounts.find(
        (a) =>
          a.id.toLowerCase() === q ||
          a.code.toLowerCase() === q ||
          a.name.toLowerCase() === q
      );
    };
  }, [bankAccounts]);

  const headMatcher = useMemo(() => {
    return (raw: unknown) => {
      const q = String(raw ?? '').trim().toLowerCase();
      if (!q) return undefined;
      return transactionHeads.find(
        (h) =>
          h.id.toLowerCase() === q ||
          h.code.toLowerCase() === q ||
          h.name.toLowerCase() === q
      );
    };
  }, [transactionHeads]);

  const handleDownloadHeadsTemplate = () => {
    const wb = XLSX.utils.book_new();
    const headSheet = XLSX.utils.aoa_to_sheet([
      ['Head Code', 'Transaction Head Account', 'Group', 'Nature', 'Notes'],
      ['HEAD-001', 'ABC', 'Other Expenses', 'Both', ''],
      ['HEAD-002', 'Bank Charges', 'Bank Charges', 'Payment', 'Bank fees & charges'],
      ['HEAD-003', 'Construction', 'Operating Expenses', 'Payment', ''],
      ['HEAD-004', 'GFM', 'Operating Expenses', 'Payment', ''],
    ]);
    headSheet['!cols'] = [{ wch: 12 }, { wch: 26 }, { wch: 22 }, { wch: 12 }, { wch: 24 }];
    XLSX.utils.book_append_sheet(wb, headSheet, 'Transaction Heads');
    XLSX.writeFile(wb, 'Transaction_Heads_Template.xlsx');
  };

  const handleDownloadTemplate = () => {
    const wb = XLSX.utils.book_new();
    const firstAcc = bankAccounts[0]?.code || 'ACC-001';

    const txnSheet = XLSX.utils.aoa_to_sheet([
      ['Date', 'Bank Account', 'Transaction Head Account', 'Account', 'Dr', 'Cr'],
      ['01/01/25', firstAcc, 'ABC', '', '', 121200],
      ['01/01/25', firstAcc, 'Bank Charges', '', 1048, ''],
      ['01/01/25', firstAcc, 'XYZ', '', 13675, ''],
      ['01/01/25', firstAcc, 'Construction', 'JJ Hardwares', 1105, ''],
      ['01/01/25', firstAcc, 'Construction', 'Craft', 1430, ''],
      ['01/01/25', firstAcc, 'GFM', 'Tyre', 121200, ''],
    ]);
    txnSheet['!cols'] = [{ wch: 12 }, { wch: 16 }, { wch: 26 }, { wch: 24 }, { wch: 14 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, txnSheet, 'Transactions');

    const accSheet = XLSX.utils.aoa_to_sheet([
      ['Account Code', 'Account Name', 'Bank Name', 'Branch', 'Account Number', 'IFSC', 'Account Type', 'Currency', 'Opening Balance', 'Opening Balance Date', 'Overdraft Limit', 'Low Balance Threshold'],
      ['ACC-001', 'Union bank Current A/c', 'Union Bank', 'Harbour', '336801010310722', 'UBIN0533688', 'Current', 'INR', 0, '2025-01-01', 0, 25000],
    ]);
    XLSX.utils.book_append_sheet(wb, accSheet, 'Bank Accounts');

    const headSheet = XLSX.utils.aoa_to_sheet([
      ['Head Code', 'Head Name', 'Group', 'Nature', 'Notes'],
      ['HEAD-001', 'Bank Charges', 'Bank Charges', 'Payment', 'Bank fees & charges'],
    ]);
    XLSX.utils.book_append_sheet(wb, headSheet, 'Transaction Heads');

    XLSX.writeFile(wb, 'Bank_Transactions_Import_Template.xlsx');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setResultMsg('');

    const reader = new FileReader();
    reader.onload = (evt) => {
      const data = evt.target?.result;
      if (!data) return;
      const wb = XLSX.read(data, { type: 'array' });

      // Detect sheets or use active importType
      const txnSheetName =
        wb.SheetNames.find((n) => norm(n).includes('transaction') && !norm(n).includes('head')) ||
        (importType === 'transactions' ? wb.SheetNames[0] : undefined);
      const accSheetName =
        wb.SheetNames.find((n) => norm(n).includes('account')) ||
        (importType === 'accounts' ? wb.SheetNames[0] : undefined);
      const headSheetName =
        wb.SheetNames.find((n) => norm(n).includes('head')) ||
        (importType === 'heads' ? wb.SheetNames[0] : undefined);

      if (txnSheetName && (importType === 'transactions' || wb.SheetNames.length > 1)) {
        const rawRows = sheetToObjectsSmart(wb.Sheets[txnSheetName]);
        const parsed: ParsedTxnRow[] = rawRows
          .filter((r) => String(getCol(r, ['date', 'txndate', 'valuedate']) ?? '').toLowerCase() !== 'total')
          .map((r, idx) => {
          const date = parseExcelDate(getCol(r, ['date', 'txndate', 'valuedate']));
          const rawType = String(getCol(r, ['type', 'txntype']) ?? '').trim().toLowerCase();
          const debit = parseNum(getCol(r, ['dr', 'debit', 'moneyout', 'withdrawal', 'out']));
          const credit = parseNum(getCol(r, ['cr', 'credit', 'moneyin', 'deposit', 'in']));
          let amount = parseNum(getCol(r, ['amount', 'amt', 'value']));
          let type: BankTransactionType = 'Payment';

          if (rawType.includes('transfer')) type = 'Transfer';
          else if (rawType.includes('receipt') || rawType === 'cr' || rawType === 'in') type = 'Receipt';
          else if (rawType.includes('payment') || rawType === 'dr' || rawType === 'out') type = 'Payment';
          else if (credit > 0 && debit === 0) type = 'Receipt';

          if (amount <= 0) {
            amount = type === 'Receipt' ? credit : debit || credit;
          }

          const rawAcc = getCol(r, ['bankaccount', 'fromaccount', 'acc']);
          const acc = rawAcc ? accountMatcher(rawAcc) : bankAccounts.find((a) => a.id === defaultBankAccountId);
          const rawToAcc = getCol(r, ['toaccount', 'receivingaccount']);
          const toAcc = accountMatcher(rawToAcc);
          const rawHead = String(
            getCol(r, ['transactionheadaccount', 'expensehead', 'transactionhead', 'head', 'category']) ?? ''
          ).trim();
          const head = rawHead ? headMatcher(rawHead) : undefined;
          const rawAccountCol = String(
            getCol(r, ['account', 'narrations', 'narration', 'party', 'partyname', 'description', 'particulars']) ?? ''
          ).trim();
          const accountKey = rawAccountCol || rawHead;
          const matchedLedgerAcc = accountKey
            ? ledgerAccounts.find(
                (la) => la.name.toLowerCase() === accountKey.toLowerCase() || la.code.toLowerCase() === accountKey.toLowerCase()
              )
            : undefined;
          const paymentMode = normalizePaymentMode(getCol(r, ['paymentmode', 'mode']));
          const reference = String(getCol(r, ['reference', 'ref', 'utr', 'chequeno', 'voucherno']) ?? '').trim();
          const rawParty = rawAccountCol;
          const narration = rawAccountCol;

          const partyType: 'Supplier' | 'Customer' | 'Other' | undefined = rawParty ? 'Other' : undefined;
          const partyId: string | undefined = undefined;
          const partyName: string | undefined = rawParty || undefined;

          let status: ParsedTxnRow['status'] = 'ready';
          let issue = '';
          if (!date) {
            status = 'error';
            issue = 'Invalid or missing Date';
          } else if (amount <= 0) {
            status = 'error';
            issue = 'Dr / Cr amount must be > 0';
          } else if (!acc) {
            status = 'error';
            issue = rawAcc ? `Unknown Bank Account "${rawAcc}"` : 'Select a Default Bank Account above';
          } else if (type === 'Transfer' && (!toAcc || toAcc.id === acc.id)) {
            status = 'error';
            issue = `Transfer requires a valid distinct To Account`;
          } else if (isDateLocked(date) && !permissions.isOwnerAdmin) {
            status = 'locked';
            issue = `Period ${date.slice(0, 7)} is locked`;
          } else {
            const dup = bankTransactions.find(
              (t) =>
                t.status === 'Active' &&
                t.date === date &&
                t.bankAccountId === acc.id &&
                Math.abs(t.amount - amount) < 0.01 &&
                (!reference || (t.reference || '').toLowerCase() === reference.toLowerCase())
            );
            if (dup) {
              status = 'duplicate';
              issue = `Possible duplicate of ${dup.transactionNo}`;
            }
          }

          return {
            rowIndex: idx + 2,
            date,
            type,
            bankAccountId: acc?.id || '',
            bankAccountDisplay: acc ? `${acc.name} (${acc.code})` : rawAcc ? String(rawAcc) : '',
            toAccountId: toAcc?.id,
            toAccountDisplay: toAcc ? `${toAcc.name} (${toAcc.code})` : rawToAcc ? String(rawToAcc) : undefined,
            headId: head?.id,
            headDisplay: head ? head.name : rawHead || '',
            ledgerAccountId: matchedLedgerAcc?.id,
            amount,
            paymentMode,
            reference: reference || undefined,
            partyType,
            partyId,
            partyName,
            narration,
            status,
            issue,
          };
        });
        setParsedTxns(parsed);
      } else {
        setParsedTxns([]);
      }

      if (accSheetName && (importType === 'accounts' || wb.SheetNames.length > 1)) {
        const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[accSheetName], { defval: '' });
        const parsedAccs: ParsedAccountRow[] = rawRows.map((r, idx) => {
          const code = String(getCol(r, ['accountcode', 'code']) ?? '').trim();
          const name = String(getCol(r, ['accountname', 'name']) ?? '').trim();
          const bank = String(getCol(r, ['bankname', 'bank']) ?? '').trim();
          const rawCat = String(getCol(r, ['accounttype', 'type']) ?? 'Current').toLowerCase();
          let category: ParsedAccountRow['category'] = 'Current';
          if (rawCat.includes('sav')) category = 'Savings';
          else if (rawCat.includes('overdraft') || rawCat === 'od') category = 'Overdraft';
          else if (rawCat.includes('credit') || rawCat === 'cc') category = 'Cash Credit';
          else if (rawCat.includes('cash')) category = 'Cash';

          const status: 'ready' | 'error' = !code || !name ? 'error' : 'ready';
          return {
            rowIndex: idx + 2,
            code,
            name,
            bank: bank || (category === 'Cash' ? 'Cash-in-Hand' : ''),
            branch: String(getCol(r, ['branch']) ?? '').trim() || undefined,
            accountNumber: String(getCol(r, ['accountnumber', 'accountno', 'acno']) ?? '').trim() || undefined,
            ifsc: String(getCol(r, ['ifsc']) ?? '').trim().toUpperCase() || undefined,
            category,
            currency: String(getCol(r, ['currency']) ?? 'INR').trim() || 'INR',
            openingBalance: parseNum(getCol(r, ['openingbalance', 'opening'])),
            openingBalanceDate: parseExcelDate(getCol(r, ['openingbalancedate', 'openingdate'])) || undefined,
            overdraftLimit: parseNum(getCol(r, ['overdraftlimit', 'odlimit'])),
            lowBalanceThreshold: parseNum(getCol(r, ['lowbalancethreshold', 'threshold'])),
            status,
            issue: status === 'error' ? 'Account Code and Name are required' : undefined,
          };
        });
        setParsedAccounts(parsedAccs);
      } else {
        setParsedAccounts([]);
      }

      if (headSheetName && (importType === 'heads' || wb.SheetNames.length > 1)) {
        const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[headSheetName], { defval: '' });
        let autoCodeIdx = transactionHeads.length + 1;
        const parsedH: ParsedHeadRow[] = rawRows
          .map((r, idx) => {
            const name = String(
              getCol(r, ['transactionheadaccount', 'headname', 'expensehead', 'transactionhead', 'name', 'head']) ?? ''
            ).trim();
            const rawCode = String(getCol(r, ['headcode', 'code']) ?? '').trim();
            const code = rawCode || (name ? `HEAD-${String(autoCodeIdx++).padStart(3, '0')}` : '');
            const rawGroup = String(getCol(r, ['group', 'headgroup']) ?? '').trim();
            const matchedGroup =
              TRANSACTION_HEAD_GROUPS.find((g) => g.toLowerCase() === rawGroup.toLowerCase()) || 'Operating Expenses';
            const rawNature = String(getCol(r, ['nature']) ?? 'Both').toLowerCase();
            const nature: TransactionHeadNature = rawNature.includes('receipt')
              ? 'Receipt'
              : rawNature.includes('payment')
              ? 'Payment'
              : 'Both';
            const status: 'ready' | 'error' = !name ? 'error' : 'ready';
            return {
              rowIndex: idx + 2,
              code,
              name,
              group: matchedGroup,
              nature,
              notes: String(getCol(r, ['notes', 'remarks']) ?? '').trim() || undefined,
              status,
              issue: status === 'error' ? 'Transaction Head Name is required' : undefined,
            };
          })
          .filter((h) => h.name || h.code);
        setParsedHeads(parsedH);
      } else {
        setParsedHeads([]);
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  const handleImportTransactions = () => {
    const valid = parsedTxns.filter(
      (r) => r.status === 'ready' || (includeDuplicates && r.status === 'duplicate')
    );

    // Auto-create missing Transaction Heads if enabled
    const createdHeadMap = new Map<string, string>();
    if (autoCreateHeads) {
      let nextHeadIdx = transactionHeads.length + 1;
      for (const r of valid) {
        if (r.type !== 'Transfer' && !r.headId && r.headDisplay) {
          const key = r.headDisplay.trim().toLowerCase();
          if (!createdHeadMap.has(key)) {
            const existing = transactionHeads.find((h) => h.name.trim().toLowerCase() === key);
            if (existing) {
              createdHeadMap.set(key, existing.id);
            } else {
              const created = saveTransactionHead({
                code: `HEAD-${String(nextHeadIdx++).padStart(3, '0')}`,
                name: r.headDisplay.trim(),
                group: 'Operating Expenses',
                nature: 'Both',
                active: true,
              });
              if (created.success && created.head) {
                createdHeadMap.set(key, created.head.id);
              }
            }
          }
        }
      }
    }

    // Auto-create missing Ledger Accounts if enabled
    const createdAccMap = new Map<string, string>();
    if (autoCreateAccounts) {
      let nextIdx = ledgerAccounts.length + 1;
      for (const r of valid) {
        if (r.type !== 'Transfer' && !r.ledgerAccountId && r.partyName) {
          const key = r.partyName.trim().toLowerCase();
          if (!createdAccMap.has(key)) {
            const created = saveLedgerAccount({
              code: `LA-${String(nextIdx++).padStart(3, '0')}`,
              name: r.partyName.trim(),
              category: 'Other',
              openingBalance: 0,
              active: true,
            });
            if (created.success && created.account) {
              createdAccMap.set(key, created.account.id);
            }
          }
        }
      }
    }

    const res = bulkImportBankTransactions(
      valid.map((r) => {
        const resolvedHeadId =
          r.type === 'Transfer'
            ? undefined
            : r.headId || (r.headDisplay ? createdHeadMap.get(r.headDisplay.trim().toLowerCase()) : undefined);
        return {
          date: r.date,
          type: r.type,
          bankAccountId: r.bankAccountId,
          toAccountId: r.toAccountId,
          headId: resolvedHeadId,
          headName: r.type === 'Transfer' ? undefined : r.headDisplay || undefined,
          ledgerAccountId:
            r.ledgerAccountId || (r.partyName ? createdAccMap.get(r.partyName.trim().toLowerCase()) : undefined),
          amount: r.amount,
          paymentMode: r.paymentMode,
          reference: r.reference,
          partyType: r.partyType,
          partyId: r.partyId,
          partyName: r.partyName,
          narration: r.narration,
          reconciled: false,
          status: 'Active',
        };
      })
    );
    setResultMsg(res.message);
    if (res.imported > 0) setParsedTxns([]);
  };

  const handleImportAccounts = () => {
    let added = 0;
    for (const a of parsedAccounts.filter((x) => x.status === 'ready')) {
      const mappedType: BankAccount['accountType'] =
        a.category === 'Cash' ? 'Cash Float' : a.category === 'Savings' ? 'Savings' : 'Current';
      const res = saveBankAccount({
        code: a.code,
        name: a.name,
        bank: a.bank,
        branch: a.branch,
        accountNumber: a.accountNumber,
        ifsc: a.ifsc,
        accountType: mappedType,
        bankAccountCategory: a.category,
        currency: a.currency,
        openingBalance: a.openingBalance,
        openingBalanceDate: a.openingBalanceDate,
        overdraftLimit: a.overdraftLimit,
        lowBalanceThreshold: a.lowBalanceThreshold,
        active: true,
      });
      if (res.success) added += 1;
    }
    setResultMsg(`Imported ${added} bank/cash account(s).`);
    if (added > 0) setParsedAccounts([]);
  };

  const handleImportHeads = () => {
    let added = 0;
    for (const h of parsedHeads.filter((x) => x.status === 'ready')) {
      const res = saveTransactionHead({
        code: h.code,
        name: h.name,
        group: h.group,
        nature: h.nature,
        notes: h.notes,
        active: true,
      });
      if (res.success) added += 1;
    }
    setResultMsg(`Imported ${added} transaction head(s).`);
    if (added > 0) setParsedHeads([]);
  };

  const readyTxnCount = parsedTxns.filter(
    (r) => r.status === 'ready' || (includeDuplicates && r.status === 'duplicate')
  ).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/70 backdrop-blur-md p-5 rounded-2xl border border-white/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-xl bg-rose-600 text-white shadow-2xs">
              <FileSpreadsheet className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-black text-ink-900 tracking-tight">Bank & Transactions Excel / CSV Import</h1>
          </div>
          <p className="text-xs text-ink-500 font-medium mt-1">
            Bulk import Transactions, Bank/Cash Accounts, or Transaction Heads from Excel (.xlsx) or CSV with validation preview
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={defaultBankAccountId}
            onChange={(e) => setDefaultBankAccountId(e.target.value)}
            className="px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 bg-white"
            title="Default Bank Account (used when sheet has no Bank Account column)"
          >
            <option value="">Default Bank Account (for 5-col sheets)</option>
            {bankAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.code})
              </option>
            ))}
          </select>
          <button
            onClick={importType === 'heads' ? handleDownloadHeadsTemplate : handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700"
          >
            <Download className="w-3.5 h-3.5" />{' '}
            {importType === 'heads' ? 'Download Heads Template (.xlsx)' : 'Download Sample Template (.xlsx)'}
          </button>
          {permissions.canCreateEditBankTransactions && (
            <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer shadow-xs">
              <Upload className="w-3.5 h-3.5" /> Choose Excel / CSV File
              <input
                type="file"
                accept=".xlsx,.xls,.csv,text/csv"
                className="hidden"
                onChange={handleFileUpload}
              />
            </label>
          )}
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white/75 p-3 rounded-2xl border border-white/80 shadow-xs">
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
          {[
            { id: 'transactions', label: `Transactions (${parsedTxns.length})` },
            { id: 'accounts', label: `Bank Accounts (${parsedAccounts.length})`, show: permissions.canManageBankAccounts },
            { id: 'heads', label: `Transaction Heads (${parsedHeads.length})`, show: permissions.canManageTransactionHeads },
          ]
            .filter((t) => t.show === undefined || t.show)
            .map((t) => (
              <button
                key={t.id}
                onClick={() => setImportType(t.id as any)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition ${
                  importType === t.id ? 'bg-white text-rose-600 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t.label}
              </button>
            ))}
        </div>

        {fileName && (
          <span className="text-xs font-semibold text-slate-600">
            Loaded: <strong className="text-slate-900">{fileName}</strong>
          </span>
        )}
      </div>

      {resultMsg && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3 text-xs font-bold text-emerald-900">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            {resultMsg}
          </span>
          {onNavigateTab && (
            <button
              onClick={() => onNavigateTab('bank-transactions')}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
            >
              View Day Book →
            </button>
          )}
        </div>
      )}

      {/* Transactions Preview */}
      {importType === 'transactions' && (
        <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <span className="font-bold text-slate-700">Preview: {parsedTxns.length} row(s)</span>
              <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={autoCreateHeads}
                  onChange={(e) => setAutoCreateHeads(e.target.checked)}
                />
                Auto-create missing Transaction Heads
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={autoCreateAccounts}
                  onChange={(e) => setAutoCreateAccounts(e.target.checked)}
                />
                Auto-create missing Accounts
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-amber-800">
                <input
                  type="checkbox"
                  checked={includeDuplicates}
                  onChange={(e) => setIncludeDuplicates(e.target.checked)}
                />
                Allow possible duplicates
              </label>
            </div>
            {readyTxnCount > 0 && (
              <button
                onClick={handleImportTransactions}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-xs"
              >
                Import {readyTxnCount} Valid Transaction(s)
              </button>
            )}
          </div>

          <div className="overflow-x-auto max-h-[460px]">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase font-bold border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3 text-left">Row</th>
                  <th className="py-2.5 px-3 text-left">Status</th>
                  <th className="py-2.5 px-3 text-left">Date</th>
                  <th className="py-2.5 px-3 text-left">Bank Account</th>
                  <th className="py-2.5 px-3 text-left">Transaction Head Account</th>
                  <th className="py-2.5 px-3 text-left">Account</th>
                  <th className="py-2.5 px-3 text-right">Dr</th>
                  <th className="py-2.5 px-3 text-right">Cr</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsedTxns.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      Upload an Excel (.xlsx) or CSV file matching the template (Date, Bank Account, Transaction Head Account, Account, Dr, Cr) to preview before importing.
                    </td>
                  </tr>
                ) : (
                  parsedTxns.map((r) => (
                    <tr key={r.rowIndex} className={r.status === 'error' || r.status === 'locked' ? 'bg-rose-50/40' : ''}>
                      <td className="py-2 px-3 text-slate-400">#{r.rowIndex}</td>
                      <td className="py-2 px-3">
                        {r.status === 'ready' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                          </span>
                        ) : r.status === 'duplicate' ? (
                          <span className="inline-flex items-center gap-1 text-amber-700 font-bold" title={r.issue}>
                            <AlertTriangle className="w-3.5 h-3.5" /> {r.issue || 'Duplicate'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-rose-700 font-bold" title={r.issue}>
                            <XCircle className="w-3.5 h-3.5" /> {r.issue || (r.status === 'locked' ? 'Locked' : 'Error')}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">{r.date || ''}</td>
                      <td className="py-2 px-3">{r.bankAccountDisplay}</td>
                      <td className="py-2 px-3 font-semibold text-slate-800">
                        {r.type === 'Transfer' ? (r.toAccountDisplay ? `Transfer → ${r.toAccountDisplay}` : '') : r.headDisplay || ''}
                      </td>
                      <td className="py-2 px-3 text-slate-600">{r.partyName || ''}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-rose-700">
                        {r.type !== 'Receipt' && r.amount > 0 ? r.amount.toLocaleString('en-IN') : ''}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700">
                        {r.type === 'Receipt' && r.amount > 0 ? r.amount.toLocaleString('en-IN') : ''}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bank Accounts Preview */}
      {importType === 'accounts' && (
        <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
            <span className="text-xs font-bold text-slate-700">Bank Accounts Preview ({parsedAccounts.length})</span>
            {parsedAccounts.some((a) => a.status === 'ready') && (
              <button
                onClick={handleImportAccounts}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold"
              >
                Import Valid Accounts
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 text-left">Code</th>
                  <th className="py-2.5 px-3 text-left">Name</th>
                  <th className="py-2.5 px-3 text-left">Bank</th>
                  <th className="py-2.5 px-3 text-left">Type</th>
                  <th className="py-2.5 px-3 text-right">Opening Bal</th>
                  <th className="py-2.5 px-3 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsedAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      Upload a file with a &quot;Bank Accounts&quot; sheet (or select this tab before uploading CSV).
                    </td>
                  </tr>
                ) : (
                  parsedAccounts.map((a) => (
                    <tr key={a.rowIndex}>
                      <td className="py-2 px-3 font-bold">{a.code || '—'}</td>
                      <td className="py-2 px-3">{a.name || '—'}</td>
                      <td className="py-2 px-3">{a.bank}</td>
                      <td className="py-2 px-3">{a.category}</td>
                      <td className="py-2 px-3 text-right font-mono">₹{a.openingBalance.toLocaleString('en-IN')}</td>
                      <td className="py-2 px-3">{a.status === 'ready' ? 'Ready' : a.issue}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Transaction Heads Preview */}
      {importType === 'heads' && (
        <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
            <span className="text-xs font-bold text-slate-700">Transaction Heads Preview ({parsedHeads.length})</span>
            {parsedHeads.some((h) => h.status === 'ready') && (
              <button
                onClick={handleImportHeads}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold"
              >
                Import Valid Heads
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 text-left">Code</th>
                  <th className="py-2.5 px-3 text-left">Name</th>
                  <th className="py-2.5 px-3 text-left">Group</th>
                  <th className="py-2.5 px-3 text-left">Nature</th>
                  <th className="py-2.5 px-3 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsedHeads.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      Upload a file with a &quot;Transaction Heads&quot; sheet (or select this tab before uploading CSV).
                    </td>
                  </tr>
                ) : (
                  parsedHeads.map((h) => (
                    <tr key={h.rowIndex}>
                      <td className="py-2 px-3 font-bold">{h.code || '—'}</td>
                      <td className="py-2 px-3">{h.name || '—'}</td>
                      <td className="py-2 px-3">{h.group}</td>
                      <td className="py-2 px-3">{h.nature}</td>
                      <td className="py-2 px-3">{h.status === 'ready' ? 'Ready' : h.issue}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
