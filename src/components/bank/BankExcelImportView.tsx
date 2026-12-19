import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { useBank } from '../../context/BankContext';
import { useData } from '../../context/DataContext';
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

function getCol(row: Record<string, any>, candidates: string[]): any {
  const keys = Object.keys(row);
  for (const c of candidates) {
    const exact = keys.find((k) => norm(k) === c);
    if (exact !== undefined && row[exact] !== '' && row[exact] !== null && row[exact] !== undefined) {
      return row[exact];
    }
  }
  for (const c of candidates) {
    const partial = keys.find((k) => norm(k).includes(c));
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
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  const d = new Date(s);
  if (!isNaN(d.getTime())) return d.toISOString().split('T')[0];
  return '';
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
    bankTransactions,
    bulkImportBankTransactions,
    saveBankAccount,
    saveTransactionHead,
    isDateLocked,
  } = useBank();
  const { suppliers, customers } = useData();
  const { permissions } = useAuth();

  const [importType, setImportType] = useState<'transactions' | 'accounts' | 'heads'>('transactions');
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

  const handleDownloadTemplate = () => {
    const wb = XLSX.utils.book_new();
    const firstAcc = bankAccounts[0]?.code || 'ACC-001';
    const secondAcc = bankAccounts[1]?.code || 'ACC-002';

    const txnSheet = XLSX.utils.aoa_to_sheet([
      ['Date', 'Type', 'Bank Account', 'To Account', 'Transaction Head', 'Amount', 'Payment Mode', 'Reference', 'Party', 'Narration'],
      ['2026-04-15', 'Payment', firstAcc, '', 'Salaries and wages', 45000, 'NEFT', 'UTR998811', 'Plant Staff', 'April wages batch 1'],
      ['2026-04-16', 'Receipt', firstAcc, '', 'Other income', 12500, 'NEFT', 'UTR998822', 'Duty Drawback', 'Drawback credit'],
      ['2026-04-17', 'Transfer', firstAcc, secondAcc, '', 10000, 'Cash', 'ATM-001', '', 'Petty cash replenishment'],
    ]);
    XLSX.utils.book_append_sheet(wb, txnSheet, 'Transactions');

    const accSheet = XLSX.utils.aoa_to_sheet([
      ['Account Code', 'Account Name', 'Bank Name', 'Branch', 'Account Number', 'IFSC', 'Account Type', 'Currency', 'Opening Balance', 'Opening Balance Date', 'Overdraft Limit', 'Low Balance Threshold'],
      ['ACC-NEW1', 'SBI Export Current', 'State Bank of India', 'Kochi Harbour', '309988776655', 'SBIN0001234', 'Current', 'INR', 500000, '2026-04-01', 100000, 50000],
    ]);
    XLSX.utils.book_append_sheet(wb, accSheet, 'Bank Accounts');

    const headSheet = XLSX.utils.aoa_to_sheet([
      ['Head Code', 'Head Name', 'Group', 'Nature', 'Notes'],
      ['HEAD-101', 'Cold Storage Maintenance', 'Operating Expenses', 'Payment', 'Compressor & chiller servicing'],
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
        const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[txnSheetName], { defval: '' });
        const parsed: ParsedTxnRow[] = rawRows.map((r, idx) => {
          const date = parseExcelDate(getCol(r, ['date', 'txndate', 'valuedate']));
          const rawType = String(getCol(r, ['type', 'txntype']) ?? '').trim().toLowerCase();
          const debit = parseNum(getCol(r, ['debit', 'moneyout', 'withdrawal', 'out']));
          const credit = parseNum(getCol(r, ['credit', 'moneyin', 'deposit', 'in']));
          let amount = parseNum(getCol(r, ['amount', 'amt', 'value']));
          let type: BankTransactionType = 'Payment';

          if (rawType.includes('transfer')) type = 'Transfer';
          else if (rawType.includes('receipt') || rawType === 'cr' || rawType === 'in') type = 'Receipt';
          else if (rawType.includes('payment') || rawType === 'dr' || rawType === 'out') type = 'Payment';
          else if (credit > 0 && debit === 0) type = 'Receipt';

          if (amount <= 0) {
            amount = type === 'Receipt' ? credit : debit || credit;
          }

          const rawAcc = getCol(r, ['bankaccount', 'fromaccount', 'account', 'acc']);
          const acc = accountMatcher(rawAcc);
          const rawToAcc = getCol(r, ['toaccount', 'receivingaccount']);
          const toAcc = accountMatcher(rawToAcc);
          const rawHead = getCol(r, ['transactionhead', 'head', 'category']);
          const head = headMatcher(rawHead);
          const paymentMode = normalizePaymentMode(getCol(r, ['paymentmode', 'mode']));
          const reference = String(getCol(r, ['reference', 'ref', 'utr', 'chequeno', 'voucherno']) ?? '').trim();
          const rawParty = String(getCol(r, ['party', 'partyname', 'supplier', 'customer']) ?? '').trim();
          const narration = String(getCol(r, ['narration', 'description', 'particulars', 'remarks', 'notes']) ?? '').trim() || `${type} import`;

          let partyType: 'Supplier' | 'Customer' | 'Other' | undefined;
          let partyId: string | undefined;
          let partyName: string | undefined;
          if (rawParty) {
            const sup = suppliers.find((s) => s.name.toLowerCase() === rawParty.toLowerCase() || s.code.toLowerCase() === rawParty.toLowerCase());
            const cust = customers.find((c) => c.name.toLowerCase() === rawParty.toLowerCase() || c.code.toLowerCase() === rawParty.toLowerCase());
            if (sup) {
              partyType = 'Supplier';
              partyId = sup.id;
              partyName = sup.name;
            } else if (cust) {
              partyType = 'Customer';
              partyId = cust.id;
              partyName = cust.name;
            } else {
              partyType = 'Other';
              partyName = rawParty;
            }
          }

          let status: ParsedTxnRow['status'] = 'ready';
          let issue = '';
          if (!date) {
            status = 'error';
            issue = 'Invalid or missing Date';
          } else if (amount <= 0) {
            status = 'error';
            issue = 'Amount must be > 0';
          } else if (!acc) {
            status = 'error';
            issue = `Unknown Bank Account "${rawAcc ?? ''}"`;
          } else if (type === 'Transfer' && (!toAcc || toAcc.id === acc.id)) {
            status = 'error';
            issue = `Transfer requires a valid distinct To Account`;
          } else if (type !== 'Transfer' && !head) {
            status = 'error';
            issue = `Unknown Transaction Head "${rawHead ?? ''}"`;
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
            bankAccountDisplay: acc ? `${acc.name} (${acc.code})` : String(rawAcc ?? '—'),
            toAccountId: toAcc?.id,
            toAccountDisplay: toAcc ? `${toAcc.name} (${toAcc.code})` : rawToAcc ? String(rawToAcc) : undefined,
            headId: head?.id,
            headDisplay: head ? head.name : rawHead ? String(rawHead) : undefined,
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
        const parsedH: ParsedHeadRow[] = rawRows.map((r, idx) => {
          const code = String(getCol(r, ['headcode', 'code']) ?? '').trim();
          const name = String(getCol(r, ['headname', 'name']) ?? '').trim();
          const rawGroup = String(getCol(r, ['group', 'headgroup']) ?? '').trim();
          const matchedGroup =
            TRANSACTION_HEAD_GROUPS.find((g) => g.toLowerCase() === rawGroup.toLowerCase()) || 'Other Expenses';
          const rawNature = String(getCol(r, ['nature']) ?? 'Payment').toLowerCase();
          const nature: TransactionHeadNature = rawNature.includes('both')
            ? 'Both'
            : rawNature.includes('receipt')
            ? 'Receipt'
            : 'Payment';
          const status: 'ready' | 'error' = !code || !name ? 'error' : 'ready';
          return {
            rowIndex: idx + 2,
            code,
            name,
            group: matchedGroup,
            nature,
            notes: String(getCol(r, ['notes', 'remarks']) ?? '').trim() || undefined,
            status,
            issue: status === 'error' ? 'Head Code and Name are required' : undefined,
          };
        });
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
    const res = bulkImportBankTransactions(
      valid.map((r) => ({
        date: r.date,
        type: r.type,
        bankAccountId: r.bankAccountId,
        toAccountId: r.toAccountId,
        headId: r.headId,
        amount: r.amount,
        paymentMode: r.paymentMode,
        reference: r.reference,
        partyType: r.partyType,
        partyId: r.partyId,
        partyName: r.partyName,
        narration: r.narration,
        reconciled: false,
        status: 'Active',
      }))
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
          <button
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700"
          >
            <Download className="w-3.5 h-3.5" /> Download Sample Template (.xlsx)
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
            <div className="flex items-center gap-4 text-xs">
              <span className="font-bold text-slate-700">Preview: {parsedTxns.length} row(s)</span>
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
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3 text-left">Row</th>
                  <th className="py-2.5 px-3 text-left">Status</th>
                  <th className="py-2.5 px-3 text-left">Date</th>
                  <th className="py-2.5 px-3 text-left">Type</th>
                  <th className="py-2.5 px-3 text-left">Bank Account</th>
                  <th className="py-2.5 px-3 text-left">Head / To Account</th>
                  <th className="py-2.5 px-3 text-left">Mode & Ref</th>
                  <th className="py-2.5 px-3 text-right">Amount (₹)</th>
                  <th className="py-2.5 px-3 text-left">Issue / Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsedTxns.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400">
                      Upload an Excel (.xlsx) or CSV file to preview and validate transactions before importing.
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
                          <span className="inline-flex items-center gap-1 text-amber-700 font-bold">
                            <AlertTriangle className="w-3.5 h-3.5" /> Duplicate
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-rose-700 font-bold">
                            <XCircle className="w-3.5 h-3.5" /> {r.status === 'locked' ? 'Locked' : 'Error'}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">{r.date || '—'}</td>
                      <td className="py-2 px-3 font-bold">{r.type}</td>
                      <td className="py-2 px-3">{r.bankAccountDisplay}</td>
                      <td className="py-2 px-3">{r.type === 'Transfer' ? `→ ${r.toAccountDisplay || '—'}` : r.headDisplay || '—'}</td>
                      <td className="py-2 px-3">
                        {r.paymentMode}
                        {r.reference ? ` · ${r.reference}` : ''}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold">
                        ₹{r.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2 px-3 text-slate-500">{r.issue || r.narration}</td>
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
