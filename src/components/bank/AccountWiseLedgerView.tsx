import React, { useMemo, useState } from 'react';
import { useBank } from '../../context/BankContext';
import { useData } from '../../context/DataContext';
import { useAuth } from '../../context/AuthContext';
import { useFinancialYear } from '../../context/FinancialYearContext';
import { BankPaymentMode, BankTransaction, LedgerAccount } from '../../types';
import { generateAccountWiseLedger } from '../../utils/bankCalculations';
import { exportAccountWiseLedgerExcel, printAccountWiseLedgerPDF } from '../../utils/exportBankStatements';
import { TransactionVoucherModal } from './TransactionVoucherModal';
import { Modal } from '../common/Modal';
import { BookOpen, PlusCircle, Download, Printer, Edit2, Trash2 } from 'lucide-react';

export const AccountWiseLedgerView: React.FC = () => {
  const {
    bankAccounts,
    transactionHeads,
    ledgerAccounts,
    bankTransactions,
    saveLedgerAccount,
    deleteOrDeactivateLedgerAccount,
  } = useBank();
  const { businessSettings } = useData();
  const { permissions } = useAuth();
  const { activeFinancialYear } = useFinancialYear();

  const [selectedAccountId, setSelectedAccountId] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [asOfDate, setAsOfDate] = useState('');
  const [fyFilter, setFyFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState<'ALL' | BankPaymentMode>('ALL');
  const [viewingTxn, setViewingTxn] = useState<BankTransaction | null>(null);

  // Create / Edit Account Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<LedgerAccount | null>(null);
  const [accCode, setAccCode] = useState('');
  const [accName, setAccName] = useState('');
  const [accCategory, setAccCategory] = useState<LedgerAccount['category']>('Other');
  const [accOpening, setAccOpening] = useState('0');
  const [accNotes, setAccNotes] = useState('');
  const [accActive, setAccActive] = useState(true);
  const [error, setError] = useState('');

  const accountsMap = useMemo(() => new Map(bankAccounts.map((a) => [a.id, a])), [bankAccounts]);
  const headsMap = useMemo(() => new Map(transactionHeads.map((h) => [h.id, h])), [transactionHeads]);

  const ledgers = useMemo(() => {
    const targets =
      selectedAccountId === 'ALL'
        ? ledgerAccounts
        : ledgerAccounts.filter((a) => a.id === selectedAccountId);
    return targets.map((acc) =>
      generateAccountWiseLedger(acc, bankTransactions, accountsMap, headsMap, {
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        asOfDate: asOfDate || undefined,
        financialYear: fyFilter !== 'ALL' ? fyFilter : undefined,
        paymentMode: modeFilter,
      })
    );
  }, [ledgerAccounts, selectedAccountId, bankTransactions, accountsMap, headsMap, dateFrom, dateTo, asOfDate, fyFilter, modeFilter]);

  const periodLabel = asOfDate
    ? `As of ${asOfDate}`
    : dateFrom || dateTo
    ? `${dateFrom || 'Start'} to ${dateTo || 'Present'}`
    : fyFilter !== 'ALL'
    ? fyFilter
    : activeFinancialYear === 'consolidated'
    ? 'All Periods (FY 25-27)'
    : `FY ${activeFinancialYear}`;

  const openCreate = () => {
    setEditingAcc(null);
    setError('');
    setAccCode(`LA-${String(ledgerAccounts.length + 1).padStart(3, '0')}`);
    setAccName('');
    setAccCategory('Other');
    setAccOpening('0');
    setAccNotes('');
    setAccActive(true);
    setIsModalOpen(true);
  };

  const openEdit = (acc: LedgerAccount) => {
    setEditingAcc(acc);
    setError('');
    setAccCode(acc.code);
    setAccName(acc.name);
    setAccCategory(acc.category);
    setAccOpening(String(acc.openingBalance || 0));
    setAccNotes(acc.notes || '');
    setAccActive(acc.active);
    setIsModalOpen(true);
  };

  const handleSaveAccount = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = saveLedgerAccount(
      {
        code: accCode.trim(),
        name: accName.trim(),
        category: accCategory,
        openingBalance: parseFloat(accOpening) || 0,
        notes: accNotes.trim() || undefined,
        active: accActive,
      },
      editingAcc?.id
    );
    if (!res.success) {
      setError(res.message);
      return;
    }
    setIsModalOpen(false);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/70 backdrop-blur-md p-5 rounded-2xl border border-white/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-xl bg-rose-600 text-white shadow-2xs">
              <BookOpen className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-black text-ink-900 tracking-tight">Account Wise Ledger</h1>
          </div>
          <p className="text-xs text-ink-500 font-medium mt-1">
            Create and maintain a dedicated ledger for each account connected while making a transaction
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {permissions.canCreateEditBankTransactions && (
            <button
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-xs"
            >
              <PlusCircle className="w-3.5 h-3.5" /> Create Account
            </button>
          )}
          <button
            onClick={() => exportAccountWiseLedgerExcel(ledgers, periodLabel)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs"
          >
            <Download className="w-3.5 h-3.5" /> Excel
          </button>
          <button
            onClick={() => printAccountWiseLedgerPDF(ledgers, periodLabel, businessSettings)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs"
          >
            <Printer className="w-3.5 h-3.5" /> Print / PDF
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white/75 backdrop-blur-md p-4 rounded-2xl border border-white/80 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
        <select
          value={selectedAccountId}
          onChange={(e) => setSelectedAccountId(e.target.value)}
          className="lg:col-span-2 px-3 py-1.5 text-xs font-bold rounded-xl border border-slate-200 bg-white"
        >
          <option value="ALL">All Connected Accounts ({ledgerAccounts.length})</option>
          {ledgerAccounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.code}) · {a.category}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => {
            setDateFrom(e.target.value);
            setAsOfDate('');
          }}
          className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
          title="From Date"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => {
            setDateTo(e.target.value);
            setAsOfDate('');
          }}
          className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
          title="To Date"
        />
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
          value={fyFilter}
          onChange={(e) => setFyFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
        >
          <option value="ALL">All Financial Years</option>
          <option value="FY 2026-27">FY 2026-27</option>
          <option value="FY 2025-26">FY 2025-26</option>
        </select>
      </div>

      {/* Account Ledgers */}
      {ledgers.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500 bg-white/75 rounded-2xl border border-white/80">
          No accounts created yet. Click <strong>Create Account</strong> above (or create one while recording a transaction) to start tracking account-wise ledgers.
        </div>
      ) : (
        ledgers.map((l) => (
          <div key={l.account.id} className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 shadow-xs overflow-hidden">
            <div className="p-4 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-black text-slate-900">
                    {l.account.name} ({l.account.code})
                  </h2>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                    {l.account.category}
                  </span>
                  {!l.account.active && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                      Inactive
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Period: {periodLabel} {l.account.notes ? `· ${l.account.notes}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div>
                  <span className="text-slate-400 block">Opening</span>
                  <strong className="text-slate-800">₹{l.openingBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">Debit (Out)</span>
                  <strong className="text-rose-700">₹{l.totalDebit.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">Credit (In)</span>
                  <strong className="text-emerald-700">₹{l.totalCredit.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">Closing Balance</span>
                  <strong className={l.closingBalance < 0 ? 'text-rose-700' : 'text-slate-900'}>
                    ₹{l.closingBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </strong>
                </div>
                {permissions.canCreateEditBankTransactions && (
                  <div className="flex items-center gap-1 ml-2">
                    <button
                      onClick={() => openEdit(l.account)}
                      className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600"
                      title="Edit Account"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => deleteOrDeactivateLedgerAccount(l.account.id)}
                      className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-600"
                      title="Delete / Deactivate Account"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3 text-left">Date</th>
                    <th className="py-2.5 px-3 text-left">Reference</th>
                    <th className="py-2.5 px-3 text-left">Bank Account</th>
                    <th className="py-2.5 px-3 text-left">Head</th>
                    <th className="py-2.5 px-3 text-left">Narration</th>
                    <th className="py-2.5 px-3 text-right">Debit / Out (₹)</th>
                    <th className="py-2.5 px-3 text-right">Credit / In (₹)</th>
                    <th className="py-2.5 px-3 text-right">Running Balance (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="bg-slate-50/50 font-semibold">
                    <td colSpan={7} className="py-2 px-3 text-slate-600">
                      Opening Balance
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-bold text-slate-800">
                      ₹{l.openingBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                  {l.rows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-6 text-center text-slate-400">
                        No transactions connected to this account in this period.
                      </td>
                    </tr>
                  ) : (
                    l.rows.map((r) => (
                      <tr
                        key={r.transaction.id}
                        onClick={() => setViewingTxn(r.transaction)}
                        className="cursor-pointer hover:bg-rose-50/40 transition"
                      >
                        <td className="py-2 px-3 whitespace-nowrap text-slate-600">{r.date}</td>
                        <td className="py-2 px-3 font-semibold text-slate-800 whitespace-nowrap">{r.reference}</td>
                        <td className="py-2 px-3 text-slate-700">{r.bankAccountName}</td>
                        <td className="py-2 px-3 text-slate-600">{r.headName}</td>
                        <td className="py-2 px-3 max-w-[220px] truncate text-slate-600">{r.narration}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-rose-700">
                          {r.debitAmount > 0 ? `₹${r.debitAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700">
                          {r.creditAmount > 0 ? `₹${r.creditAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">
                          ₹{r.runningBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))
                  )}
                  <tr className="bg-slate-100/80 font-extrabold border-t-2 border-slate-300">
                    <td colSpan={5} className="py-2.5 px-3 text-slate-800">
                      Totals & Closing Balance
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-rose-700">
                      ₹{l.totalDebit.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                      ₹{l.totalCredit.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-900">
                      ₹{l.closingBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        ))
      )}

      {/* Create / Edit Account Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingAcc ? `Edit Account · ${editingAcc.code}` : 'Create Account for Ledger'}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveAccount} className="space-y-4">
          {error && <div className="p-3 rounded-xl bg-rose-50 text-xs font-bold text-rose-700">{error}</div>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Account Code *</label>
              <input
                type="text"
                required
                value={accCode}
                onChange={(e) => setAccCode(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Account Name *</label>
              <input
                type="text"
                required
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                placeholder="e.g. Plant Electricity / ABC Logistics"
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
              <select
                value={accCategory}
                onChange={(e) => setAccCategory(e.target.value as LedgerAccount['category'])}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              >
                <option value="Supplier">Supplier</option>
                <option value="Customer">Customer</option>
                <option value="Vendor">Vendor</option>
                <option value="Staff">Staff</option>
                <option value="Expense">Expense</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Opening Balance (₹)</label>
              <input
                type="number"
                step="0.01"
                value={accOpening}
                onChange={(e) => setAccOpening(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Notes</label>
            <textarea
              rows={2}
              value={accNotes}
              onChange={(e) => setAccNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700">
            <input type="checkbox" checked={accActive} onChange={(e) => setAccActive(e.target.checked)} />
            Active Account
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-rose-600 text-white text-xs font-extrabold hover:bg-rose-700">
              Save Account
            </button>
          </div>
        </form>
      </Modal>

      <TransactionVoucherModal transaction={viewingTxn} onClose={() => setViewingTxn(null)} />
    </div>
  );
};
