import React, { useMemo, useState } from 'react';
import { useBank } from '../../context/BankContext';
import { useData } from '../../context/DataContext';
import { useFinancialYear } from '../../context/FinancialYearContext';
import { BankPaymentMode, BankTransaction } from '../../types';
import { generateBankAccountLedger, maskAccountNumber } from '../../utils/bankCalculations';
import { exportBankAccountLedgerExcel, printBankAccountLedgerPDF } from '../../utils/exportBankStatements';
import { TransactionVoucherModal } from './TransactionVoucherModal';
import { BookOpen, Download, Printer } from 'lucide-react';

export const BankAccountLedgerView: React.FC = () => {
  const { bankAccounts, transactionHeads, bankTransactions } = useBank();
  const { businessSettings, suppliers, customers } = useData();
  const { activeFinancialYear } = useFinancialYear();

  const [selectedAccountId, setSelectedAccountId] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [asOfDate, setAsOfDate] = useState('');
  const [fyFilter, setFyFilter] = useState<string>('ALL');
  const [partyFilter, setPartyFilter] = useState<string>('ALL');
  const [modeFilter, setModeFilter] = useState<'ALL' | BankPaymentMode>('ALL');
  const [viewingTxn, setViewingTxn] = useState<BankTransaction | null>(null);

  const headsMap = useMemo(() => new Map(transactionHeads.map((h) => [h.id, h])), [transactionHeads]);
  const accountsMap = useMemo(() => new Map(bankAccounts.map((a) => [a.id, a])), [bankAccounts]);

  const partyOptions = useMemo(() => {
    const opts: { id: string; label: string }[] = [];
    suppliers.forEach((s) => opts.push({ id: s.id, label: `${s.name} (Supplier)` }));
    customers.forEach((c) => opts.push({ id: c.id, label: `${c.name} (Customer)` }));
    return opts;
  }, [suppliers, customers]);

  const ledgers = useMemo(() => {
    const targetAccounts =
      selectedAccountId === 'ALL'
        ? bankAccounts
        : bankAccounts.filter((a) => a.id === selectedAccountId);
    return targetAccounts.map((acc) =>
      generateBankAccountLedger(acc, bankTransactions, headsMap, accountsMap, {
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        asOfDate: asOfDate || undefined,
        financialYear: fyFilter !== 'ALL' ? fyFilter : undefined,
        partyId: partyFilter !== 'ALL' ? partyFilter : undefined,
        paymentMode: modeFilter,
      })
    );
  }, [bankAccounts, selectedAccountId, bankTransactions, headsMap, accountsMap, dateFrom, dateTo, asOfDate, fyFilter, partyFilter, modeFilter]);

  const periodLabel = asOfDate
    ? `As of ${asOfDate}`
    : dateFrom || dateTo
    ? `${dateFrom || 'Start'} to ${dateTo || 'Present'}`
    : fyFilter !== 'ALL'
    ? fyFilter
    : activeFinancialYear === 'consolidated'
    ? 'All Periods (FY 25-27)'
    : `FY ${activeFinancialYear}`;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/70 backdrop-blur-md p-5 rounded-2xl border border-white/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-xl bg-rose-600 text-white shadow-2xs">
              <BookOpen className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-black text-ink-900 tracking-tight">Bank Account Ledger (Bank Book)</h1>
          </div>
          <p className="text-xs text-ink-500 font-medium mt-1">
            Opening balance, chronological inflows/outflows, running balance & as-of-date statement
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => exportBankAccountLedgerExcel(ledgers, periodLabel)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs"
          >
            <Download className="w-3.5 h-3.5" /> Excel
          </button>
          <button
            onClick={() => printBankAccountLedgerPDF(ledgers, periodLabel, businessSettings)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs"
          >
            <Printer className="w-3.5 h-3.5" /> Print / PDF
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white/75 backdrop-blur-md p-4 rounded-2xl border border-white/80 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
        <select
          value={selectedAccountId}
          onChange={(e) => setSelectedAccountId(e.target.value)}
          className="lg:col-span-2 px-3 py-1.5 text-xs font-bold rounded-xl border border-slate-200 bg-white"
        >
          <option value="ALL">All Accounts (One Under Another)</option>
          {bankAccounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.code})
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
        <input
          type="date"
          value={asOfDate}
          onChange={(e) => setAsOfDate(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
          title="As of Date"
          placeholder="As of Date"
        />
        <select
          value={partyFilter}
          onChange={(e) => setPartyFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
        >
          <option value="ALL">All Parties</option>
          {partyOptions.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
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
          <option value="ALL">All Financial Years</option>
          <option value="FY 2026-27">FY 2026-27</option>
          <option value="FY 2025-26">FY 2025-26</option>
        </select>
      </div>

      {/* Ledgers */}
      {ledgers.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500 bg-white/75 rounded-2xl border border-white/80">
          No bank or cash accounts available.
        </div>
      ) : (
        ledgers.map((l) => (
          <div key={l.account.id} className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 shadow-xs overflow-hidden">
            <div className="p-4 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-black text-slate-900">
                  {l.account.name} ({l.account.code}) — {l.account.bank}
                </h2>
                <p className="text-xs text-slate-500">
                  {l.account.accountType} · {maskAccountNumber(l.account.accountNumber)} · Period: {periodLabel}
                </p>
              </div>
              <div className="flex flex-wrap gap-4 text-xs">
                <div>
                  <span className="text-slate-400 block">Opening</span>
                  <strong className="text-slate-800">₹{l.openingBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">Total In</span>
                  <strong className="text-emerald-700">₹{l.totalIn.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">Total Out</span>
                  <strong className="text-rose-700">₹{l.totalOut.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">Closing Balance</span>
                  <strong className={l.closingBalance < 0 ? 'text-rose-700' : 'text-slate-900'}>
                    ₹{l.closingBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </strong>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3 text-left">Date</th>
                    <th className="py-2.5 px-3 text-left">Reference</th>
                    <th className="py-2.5 px-3 text-left">Transaction Head</th>
                    <th className="py-2.5 px-3 text-left">Party</th>
                    <th className="py-2.5 px-3 text-left">Narration</th>
                    <th className="py-2.5 px-3 text-right">Money Out (₹)</th>
                    <th className="py-2.5 px-3 text-right">Money In (₹)</th>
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
                        No transactions in this period.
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
                        <td className="py-2 px-3 text-slate-700">{r.headName}</td>
                        <td className="py-2 px-3 text-slate-600">{r.partyDisplay}</td>
                        <td className="py-2 px-3 max-w-[220px] truncate text-slate-600">{r.narration}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-rose-700">
                          {r.moneyOut > 0 ? `₹${r.moneyOut.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700">
                          {r.moneyIn > 0 ? `₹${r.moneyIn.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '—'}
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
                      ₹{l.totalOut.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                      ₹{l.totalIn.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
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

      <TransactionVoucherModal transaction={viewingTxn} onClose={() => setViewingTxn(null)} />
    </div>
  );
};
