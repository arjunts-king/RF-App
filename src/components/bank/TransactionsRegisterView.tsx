import React, { useMemo, useState } from 'react';
import { useBank } from '../../context/BankContext';
import { useAuth } from '../../context/AuthContext';
import { BankPaymentMode, BankTransaction, BankTransactionType } from '../../types';
import { TransactionEntryModal } from './TransactionEntryModal';
import { TransactionVoucherModal } from './TransactionVoucherModal';
import { exportTransactionRegisterExcel } from '../../utils/exportBankStatements';
import { formatTransactionHeadDisplay } from '../../utils/bankCalculations';
import {
  Receipt,
  PlusCircle,
  Search,
  Download,
  CheckCircle2,
  Clock,
  Sparkles,
  FileSpreadsheet,
  Trash2,
} from 'lucide-react';
import { BankNavTab } from './BankSidebar';

export const TransactionsRegisterView: React.FC<{ onNavigateTab?: (tab: BankNavTab) => void }> = ({
  onNavigateTab,
}) => {
  const {
    bankAccounts,
    transactionHeads,
    bankTransactions,
    postDraftTransaction,
    bulkDeleteBankTransactions,
  } = useBank();
  const { permissions, currentUser } = useAuth();

  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | BankTransactionType>('ALL');
  const [accountFilter, setAccountFilter] = useState('ALL');
  const [headFilter, setHeadFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState<'ALL' | BankPaymentMode>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Active' | 'Void' | 'Draft'>('ALL');

  const [isEntryOpen, setIsEntryOpen] = useState(false);
  const [editingTxn, setEditingTxn] = useState<BankTransaction | null>(null);
  const [viewingTxn, setViewingTxn] = useState<BankTransaction | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const accountsMap = useMemo(() => new Map(bankAccounts.map((a) => [a.id, a])), [bankAccounts]);
  const headsMap = useMemo(() => new Map(transactionHeads.map((h) => [h.id, h])), [transactionHeads]);

  const draftTxns = useMemo(() => bankTransactions.filter((t) => t.status === 'Draft'), [bankTransactions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bankTransactions
      .filter((t) => {
        if (dateFrom && t.date < dateFrom) return false;
        if (dateTo && t.date > dateTo) return false;
        if (typeFilter !== 'ALL' && t.type !== typeFilter) return false;
        if (accountFilter !== 'ALL' && t.bankAccountId !== accountFilter && t.toAccountId !== accountFilter) return false;
        if (headFilter !== 'ALL' && t.headId !== headFilter && t.secondaryHeadId !== headFilter) return false;
        if (modeFilter !== 'ALL' && t.paymentMode !== modeFilter) return false;
        if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
        if (q) {
          const accName = accountsMap.get(t.bankAccountId)?.name.toLowerCase() || '';
          const headName = formatTransactionHeadDisplay(t, headsMap).toLowerCase();
          const hit =
            t.transactionNo.toLowerCase().includes(q) ||
            (t.reference || '').toLowerCase().includes(q) ||
            (t.partyName || '').toLowerCase().includes(q) ||
            t.narration.toLowerCase().includes(q) ||
            accName.includes(q) ||
            headName.includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => (a.date !== b.date ? b.date.localeCompare(a.date) : b.createdAt.localeCompare(a.createdAt)));
  }, [bankTransactions, dateFrom, dateTo, typeFilter, accountFilter, headFilter, modeFilter, statusFilter, search, accountsMap, headsMap]);

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((t) => selectedIds.includes(t.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((t) => t.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBulkDelete = () => {
    if (selectedIds.length === 0) return;
    const reason = window.prompt(
      `Permanently delete ${selectedIds.length} selected transaction(s)? Enter reason:`
    );
    if (reason === null) return;
    const res = bulkDeleteBankTransactions(selectedIds, reason);
    if (res.deleted > 0) setSelectedIds([]);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/70 backdrop-blur-md p-5 rounded-2xl border border-white/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-xl bg-rose-600 text-white shadow-2xs">
              <Receipt className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-black text-ink-900 tracking-tight">Transaction Register (Day Book)</h1>
          </div>
          <p className="text-xs text-ink-500 font-medium mt-1">
            Click any transaction row to inspect its double-entry Voucher, linked record, and audit trail
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onNavigateTab && permissions.canCreateEditBankTransactions && (
            <button
              onClick={() => onNavigateTab('bank-import')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Import Excel / CSV
            </button>
          )}
          <button
            onClick={() => exportTransactionRegisterExcel(filtered, accountsMap, headsMap)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700"
          >
            <Download className="w-3.5 h-3.5" /> Export Excel
          </button>
          {permissions.canCreateEditBankTransactions && (
            <button
              onClick={() => {
                setEditingTxn(null);
                setIsEntryOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-xs"
            >
              <PlusCircle className="w-3.5 h-3.5" /> New Transaction
            </button>
          )}
        </div>
      </div>

      {/* Drafts Review Banner */}
      {draftTxns.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-600" />
              {draftTxns.length} Recurring Draft Transaction(s) awaiting review before posting
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {draftTxns.map((d) => (
              <div
                key={d.id}
                className="flex items-center gap-3 px-3 py-2 rounded-xl bg-white border border-amber-200 text-xs"
              >
                <span className="font-bold text-slate-800">
                  {d.transactionNo} · {d.date} · ₹{d.amount.toLocaleString('en-IN')}
                </span>
                <span className="text-slate-500">{d.narration}</span>
                {permissions.canCreateEditBankTransactions && (
                  <button
                    onClick={() => postDraftTransaction(d.id)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700"
                  >
                    Approve & Post
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white/75 backdrop-blur-md p-4 rounded-2xl border border-white/80 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
        <div className="relative lg:col-span-2">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Txn No, Ref, Party, Narration..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
          />
        </div>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
        />
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as any)}
          className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
        >
          <option value="ALL">All Types</option>
          <option value="Payment">Payment</option>
          <option value="Receipt">Receipt</option>
          <option value="Transfer">Transfer</option>
        </select>
        <select
          value={accountFilter}
          onChange={(e) => setAccountFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
        >
          <option value="ALL">All Accounts</option>
          {bankAccounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select
          value={headFilter}
          onChange={(e) => setHeadFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
        >
          <option value="ALL">All Heads</option>
          {transactionHeads.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </select>
        <select
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value as any)}
          className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
        >
          <option value="ALL">All Modes</option>
          {['NEFT', 'RTGS', 'IMPS', 'UPI', 'Cheque', 'Card', 'Cash'].map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as any)}
          className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
        >
          <option value="ALL">All Status</option>
          <option value="Active">Active</option>
          <option value="Draft">Draft</option>
          <option value="Void">Void</option>
        </select>
      </div>

      {/* Bulk Delete Action Bar (Owner/Admin) */}
      {permissions.canDeleteBankTransactions && selectedIds.length > 0 && (
        <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-extrabold text-rose-900">
            {selectedIds.length} transaction(s) selected
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSelectedIds([])}
              className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Clear Selection
            </button>
            <button
              onClick={handleBulkDelete}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-xs"
            >
              <Trash2 className="w-3.5 h-3.5" /> Bulk Delete ({selectedIds.length})
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50/90 text-slate-500 uppercase font-bold border-b border-slate-200">
              <tr>
                {permissions.canDeleteBankTransactions && (
                  <th className="py-3 px-3 text-center w-9">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAll}
                      title="Select All Filtered"
                    />
                  </th>
                )}
                <th className="py-3 px-3 text-left">Txn ID</th>
                <th className="py-3 px-3 text-left">Date</th>
                <th className="py-3 px-3 text-left">Type</th>
                <th className="py-3 px-3 text-left">Bank Account</th>
                <th className="py-3 px-3 text-left">Head / To Account</th>
                <th className="py-3 px-3 text-left">Mode & Ref</th>
                <th className="py-3 px-3 text-left">Party & Narration</th>
                <th className="py-3 px-3 text-right">Amount (₹)</th>
                <th className="py-3 px-3 text-center">Recon</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={permissions.canDeleteBankTransactions ? 10 : 9} className="py-10 text-center text-slate-400">
                    No transactions match the selected filters.
                  </td>
                </tr>
              ) : (
                filtered.map((t) => {
                  const acc = accountsMap.get(t.bankAccountId);
                  const toAcc = t.toAccountId ? accountsMap.get(t.toAccountId) : undefined;
                  const headDisplay = formatTransactionHeadDisplay(t, headsMap);
                  const isVoid = t.status === 'Void';
                  const isSelected = selectedIds.includes(t.id);
                  return (
                    <tr
                      key={t.id}
                      onClick={() => setViewingTxn(t)}
                      className={`cursor-pointer hover:bg-rose-50/40 transition ${isVoid ? 'opacity-50 line-through' : ''} ${
                        isSelected ? 'bg-rose-50/60' : ''
                      }`}
                    >
                      {permissions.canDeleteBankTransactions && (
                        <td
                          className="py-2.5 px-3 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectOne(t.id)}
                          />
                        </td>
                      )}
                      <td className="py-2.5 px-3 font-bold text-slate-800 whitespace-nowrap">
                        {t.transactionNo}
                        {t.isAutoPosted && (
                          <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 font-bold">
                            {t.sourceTag}
                          </span>
                        )}
                        {t.status === 'Draft' && (
                          <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                            Draft
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">{t.date}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            t.type === 'Receipt'
                              ? 'bg-emerald-100 text-emerald-800'
                              : t.type === 'Payment'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-indigo-100 text-indigo-800'
                          }`}
                        >
                          {t.type}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-700">{acc?.name || t.bankAccountId}</td>
                      <td className="py-2.5 px-3 text-slate-700">
                        {t.type === 'Transfer' ? `→ ${toAcc?.name || t.toAccountId}` : headDisplay || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        <span className="font-semibold">{t.paymentMode}</span>
                        {t.reference ? ` · ${t.reference}` : ''}
                      </td>
                      <td className="py-2.5 px-3 max-w-[220px] truncate text-slate-600">
                        {t.partyName ? <strong className="text-slate-800">{t.partyName}: </strong> : ''}
                        {t.narration}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-extrabold whitespace-nowrap ${
                          t.type === 'Receipt' ? 'text-emerald-700' : t.type === 'Payment' ? 'text-rose-700' : 'text-indigo-700'
                        }`}
                      >
                        ₹{t.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {t.reconciled ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 inline" />
                        ) : (
                          <Clock className="w-3.5 h-3.5 text-slate-300 inline" />
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <TransactionEntryModal
        isOpen={isEntryOpen}
        onClose={() => {
          setIsEntryOpen(false);
          setEditingTxn(null);
        }}
        editingTransaction={editingTxn}
      />

      <TransactionVoucherModal
        transaction={viewingTxn}
        onClose={() => setViewingTxn(null)}
        onEdit={(txn) => {
          if (permissions.isJuniorAccountant && txn.createdBy !== currentUser.email) return;
          setEditingTxn(txn);
          setIsEntryOpen(true);
        }}
      />
    </div>
  );
};
