import React, { useMemo, useState } from 'react';
import { useBank } from '../../context/BankContext';
import { useData } from '../../context/DataContext';
import { BankPaymentMode, BankTransaction, TransactionHeadGroup } from '../../types';
import {
  generateTransactionHeadLedger,
  TRANSACTION_HEAD_GROUPS,
  verifyBankVsHeadReconciliation,
} from '../../utils/bankCalculations';
import { exportTransactionHeadLedgerExcel, printTransactionHeadLedgerPDF } from '../../utils/exportBankStatements';
import { TransactionVoucherModal } from './TransactionVoucherModal';
import { Layers, Download, Printer, CheckCircle2, AlertTriangle } from 'lucide-react';

export const TransactionHeadLedgerView: React.FC = () => {
  const { bankAccounts, transactionHeads, bankTransactions } = useBank();
  const { businessSettings } = useData();

  const [filterMode, setFilterMode] = useState<'head' | 'group' | 'all'>('all');
  const [selectedHeadId, setSelectedHeadId] = useState<string>(transactionHeads[0]?.id || '');
  const [selectedGroup, setSelectedGroup] = useState<TransactionHeadGroup>('Operating Expenses');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [fyFilter, setFyFilter] = useState('ALL');
  const [bankAccountFilter, setBankAccountFilter] = useState('ALL');
  const [partyFilter, setPartyFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState<'ALL' | BankPaymentMode>('ALL');
  const [drCrFilter, setDrCrFilter] = useState<'ALL' | 'Dr' | 'Cr'>('ALL');
  const [viewingTxn, setViewingTxn] = useState<BankTransaction | null>(null);

  const headsMap = useMemo(() => new Map(transactionHeads.map((h) => [h.id, h])), [transactionHeads]);
  const accountsMap = useMemo(() => new Map(bankAccounts.map((a) => [a.id, a])), [bankAccounts]);
  const availableGroups = useMemo(() => {
    const set = new Set<string>(TRANSACTION_HEAD_GROUPS);
    transactionHeads.forEach((h) => {
      if (h.group) set.add(h.group);
    });
    return Array.from(set).sort();
  }, [transactionHeads]);

  const filters = useMemo(
    () => ({
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      financialYear: fyFilter !== 'ALL' ? fyFilter : undefined,
      bankAccountId: bankAccountFilter !== 'ALL' ? bankAccountFilter : undefined,
      partyId: partyFilter !== 'ALL' ? partyFilter : undefined,
      paymentMode: modeFilter,
      drCrFilter,
    }),
    [dateFrom, dateTo, fyFilter, bankAccountFilter, partyFilter, modeFilter, drCrFilter]
  );

  const ledger = useMemo(
    () =>
      generateTransactionHeadLedger(
        filterMode === 'head'
          ? { headId: selectedHeadId }
          : filterMode === 'group'
          ? { group: selectedGroup }
          : {},
        bankTransactions,
        accountsMap,
        headsMap,
        filters
      ),
    [filterMode, selectedHeadId, selectedGroup, bankTransactions, accountsMap, headsMap, filters]
  );

  const partyOptions = useMemo(() => {
    const set = new Set<string>();
    bankTransactions.forEach((t) => {
      if (t.partyName) set.add(t.partyName);
    });
    return Array.from(set).sort();
  }, [bankTransactions]);
  const recon = useMemo(
    () => verifyBankVsHeadReconciliation(bankAccounts, bankTransactions, headsMap, filters),
    [bankAccounts, bankTransactions, headsMap, filters]
  );

  const baseTitle =
    filterMode === 'head'
      ? headsMap.get(selectedHeadId)?.name || 'Selected Head'
      : filterMode === 'group'
      ? `Group: ${selectedGroup}`
      : 'All Transaction Heads';
  const selectedBankAccount = bankAccountFilter !== 'ALL' ? accountsMap.get(bankAccountFilter) : undefined;
  const title = selectedBankAccount ? `${baseTitle} - ${selectedBankAccount.name}` : baseTitle;
  const periodLabel = dateFrom || dateTo ? `${dateFrom || 'Start'} to ${dateTo || 'Present'}` : fyFilter !== 'ALL' ? fyFilter : 'All Periods';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/70 backdrop-blur-md p-5 rounded-2xl border border-white/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-xl bg-rose-600 text-white shadow-2xs">
              <Layers className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-black text-ink-900 tracking-tight">Transaction Head Ledger</h1>
          </div>
          <p className="text-xs text-ink-500 font-medium mt-1">
            Per-head & per-group ledger across all bank accounts with monthly/account subtotals and Bank-vs-Head reconciliation
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200">
            {(['ALL', 'Dr', 'Cr'] as const).map((opt) => (
              <button
                key={opt}
                onClick={() => setDrCrFilter(opt)}
                className={`px-3 py-1 rounded-lg text-xs font-extrabold transition ${
                  drCrFilter === opt
                    ? opt === 'Dr'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : opt === 'Cr'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt === 'ALL' ? 'All' : opt}
              </button>
            ))}
          </div>
          <button
            onClick={() => exportTransactionHeadLedgerExcel(ledger, title, periodLabel)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs"
          >
            <Download className="w-3.5 h-3.5" /> Export Excel
          </button>
          <button
            onClick={() => printTransactionHeadLedgerPDF(ledger, title, periodLabel, businessSettings)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs"
          >
            <Printer className="w-3.5 h-3.5" /> Print / PDF
          </button>
        </div>
      </div>

      {/* Reconciliation Tie-Out Panel (Bank Movement === Head Movement) */}
      <div
        className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-4 ${
          recon.isReconciled
            ? 'bg-emerald-50/90 border-emerald-200 text-emerald-950'
            : 'bg-rose-50/90 border-rose-200 text-rose-950'
        }`}
      >
        <div className="flex items-center gap-3">
          {recon.isReconciled ? (
            <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-6 h-6 text-rose-600 shrink-0" />
          )}
          <div>
            <div className="text-xs font-black uppercase tracking-wider flex items-center gap-2">
              Ledger Reconciliation Check
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                  recon.isReconciled ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                }`}
              >
                {recon.isReconciled ? 'RECONCILED' : 'VARIANCE DETECTED'}
              </span>
            </div>
            <p className="text-xs mt-0.5 opacity-85">
              Sum of all Bank Account movements (Net: ₹{recon.bankNet.toLocaleString('en-IN', { minimumFractionDigits: 2 })})
              {' === '}
              Sum of all Transaction Head movements (Net: ₹{recon.headNet.toLocaleString('en-IN', { minimumFractionDigits: 2 })})
              {recon.transferVolume > 0 && ` · Internal Transfers: ₹${recon.transferVolume.toLocaleString('en-IN')} (net 0)`}
            </p>
          </div>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase font-bold opacity-70">Variance</div>
          <div className="text-base font-black font-mono">₹{recon.variance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white/75 backdrop-blur-md p-4 rounded-2xl border border-white/80 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-8 gap-2.5">
        <select
          value={filterMode}
          onChange={(e) => setFilterMode(e.target.value as any)}
          className="px-2.5 py-1.5 text-xs font-bold rounded-xl border border-slate-200 bg-white"
        >
          <option value="all">All Heads</option>
          <option value="head">Single Head</option>
          <option value="group">Head Group</option>
        </select>

        {filterMode === 'head' && (
          <select
            value={selectedHeadId}
            onChange={(e) => setSelectedHeadId(e.target.value)}
            className="lg:col-span-2 px-2.5 py-1.5 text-xs font-bold rounded-xl border border-slate-200 bg-white"
          >
            {transactionHeads.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name} ({h.group})
              </option>
            ))}
          </select>
        )}

        {filterMode === 'group' && (
          <select
            value={selectedGroup}
            onChange={(e) => setSelectedGroup(e.target.value as TransactionHeadGroup)}
            className="lg:col-span-2 px-2.5 py-1.5 text-xs font-bold rounded-xl border border-slate-200 bg-white"
          >
            {availableGroups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        )}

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
          value={bankAccountFilter}
          onChange={(e) => setBankAccountFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
        >
          <option value="ALL">All Bank Accounts</option>
          {bankAccounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select
          value={partyFilter}
          onChange={(e) => setPartyFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
        >
          <option value="ALL">All Accounts</option>
          {partyOptions.map((name) => (
            <option key={name} value={name}>
              {name}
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
          value={fyFilter}
          onChange={(e) => setFyFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
        >
          <option value="ALL">All FY</option>
          <option value="FY 2026-27">FY 2026-27</option>
          <option value="FY 2025-26">FY 2025-26</option>
        </select>
      </div>

      {/* Subtotals Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 p-4 shadow-xs">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-3">Subtotals by Month</h3>
          {ledger.monthlySubtotals.length === 0 ? (
            <div className="text-xs text-slate-400">No monthly data.</div>
          ) : (
            <table className="w-full text-xs">
              <thead className="text-slate-400 border-b border-slate-200">
                <tr>
                  <th className="py-1.5 text-left">Month</th>
                  <th className="py-1.5 text-right">Count</th>
                  <th className="py-1.5 text-right">Payments</th>
                  <th className="py-1.5 text-right">Receipts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ledger.monthlySubtotals.map((m) => (
                  <tr key={m.month}>
                    <td className="py-1.5 font-bold text-slate-700">{m.month}</td>
                    <td className="py-1.5 text-right text-slate-500">{m.count}</td>
                    <td className="py-1.5 text-right font-mono text-rose-700">₹{m.payments.toLocaleString('en-IN')}</td>
                    <td className="py-1.5 text-right font-mono text-emerald-700">₹{m.receipts.toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 p-4 shadow-xs">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-3">Subtotals by Bank Account</h3>
          {ledger.accountSubtotals.length === 0 ? (
            <div className="text-xs text-slate-400">No account data.</div>
          ) : (
            <table className="w-full text-xs">
              <thead className="text-slate-400 border-b border-slate-200">
                <tr>
                  <th className="py-1.5 text-left">Account</th>
                  <th className="py-1.5 text-right">Count</th>
                  <th className="py-1.5 text-right">Payments</th>
                  <th className="py-1.5 text-right">Receipts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ledger.accountSubtotals.map((a) => (
                  <tr key={a.bankAccountId}>
                    <td className="py-1.5 font-bold text-slate-700">{a.bankAccountName}</td>
                    <td className="py-1.5 text-right text-slate-500">{a.count}</td>
                    <td className="py-1.5 text-right font-mono text-rose-700">₹{a.payments.toLocaleString('en-IN')}</td>
                    <td className="py-1.5 text-right font-mono text-emerald-700">₹{a.receipts.toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Main Ledger Table */}
      <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase font-bold border-b border-slate-200">
              <tr className="bg-slate-100/90 font-extrabold border-b-2 border-slate-300 normal-case">
                <td colSpan={filterMode !== 'head' ? 4 : 3} className="py-2.5 px-3 text-slate-900">
                  Total
                </td>
                <td className="py-2.5 px-3 text-right font-mono text-rose-700">
                  {ledger.totalPayments.toLocaleString('en-IN')}
                </td>
                <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                  {ledger.totalReceipts.toLocaleString('en-IN')}
                </td>
              </tr>
              <tr>
                <th className="py-2.5 px-3 text-left">Date</th>
                {filterMode !== 'head' && <th className="py-2.5 px-3 text-left">Transaction Head Account</th>}
                <th className="py-2.5 px-3 text-left">Bank Account</th>
                <th className="py-2.5 px-3 text-left">Account</th>
                <th className="py-2.5 px-3 text-right">Dr</th>
                <th className="py-2.5 px-3 text-right">Cr</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ledger.rows.length === 0 ? (
                <tr>
                  <td colSpan={filterMode !== 'head' ? 6 : 5} className="py-8 text-center text-slate-400">
                    No transactions match the selected head / filters.
                  </td>
                </tr>
              ) : (
                ledger.rows.map((r) => (
                  <tr
                    key={r.transaction.id}
                    onClick={() => setViewingTxn(r.transaction)}
                    className="cursor-pointer hover:bg-rose-50/40 transition"
                  >
                    <td className="py-2 px-3 whitespace-nowrap text-slate-600">{r.date}</td>
                    {filterMode !== 'head' && (
                      <td className="py-2 px-3 font-semibold text-slate-800">{r.headName || ''}</td>
                    )}
                    <td className="py-2 px-3 font-semibold text-slate-800">{r.bankAccountName}</td>
                    <td className="py-2 px-3 text-slate-600">
                      {r.partyDisplay || r.narration || ''}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-bold text-rose-700">
                      {r.paymentAmount > 0 ? r.paymentAmount.toLocaleString('en-IN') : ''}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700">
                      {r.receiptAmount > 0 ? r.receiptAmount.toLocaleString('en-IN') : ''}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <TransactionVoucherModal transaction={viewingTxn} onClose={() => setViewingTxn(null)} />
    </div>
  );
};
