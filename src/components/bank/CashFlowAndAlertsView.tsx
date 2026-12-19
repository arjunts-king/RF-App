import React, { useMemo, useState } from 'react';
import { useBank } from '../../context/BankContext';
import { computeBankAlerts, computeCashFlowSummary } from '../../utils/bankCalculations';
import { TrendingUp, Bell, AlertTriangle, Info } from 'lucide-react';

export const CashFlowAndAlertsView: React.FC = () => {
  const { bankAccounts, transactionHeads, bankTransactions } = useBank();
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [unclearedDays, setUnclearedDays] = useState(7);

  const headsMap = useMemo(() => new Map(transactionHeads.map((h) => [h.id, h])), [transactionHeads]);

  const cashFlow = useMemo(
    () =>
      computeCashFlowSummary(bankAccounts, bankTransactions, headsMap, {
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      }),
    [bankAccounts, bankTransactions, headsMap, dateFrom, dateTo]
  );

  const alerts = useMemo(
    () => computeBankAlerts(bankAccounts, bankTransactions, headsMap, { unclearedChequeDays: unclearedDays }),
    [bankAccounts, bankTransactions, headsMap, unclearedDays]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/70 backdrop-blur-md p-5 rounded-2xl border border-white/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-xl bg-rose-600 text-white shadow-2xs">
              <TrendingUp className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-black text-ink-900 tracking-tight">Cash Flow Summary & Alerts</h1>
          </div>
          <p className="text-xs text-ink-500 font-medium mt-1">
            Inflows & outflows by head group and bank account, plus low balance, overdraft & uncleared cheque alerts
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
          <label className="text-xs font-bold text-slate-600 flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-xl border border-slate-200">
            Cheque Alert Days:
            <input
              type="number"
              min="1"
              max="90"
              value={unclearedDays}
              onChange={(e) => setUnclearedDays(parseInt(e.target.value, 10) || 7)}
              className="w-12 text-center font-bold border-b border-slate-300"
            />
          </label>
        </div>
      </div>

      {/* Alerts Section */}
      <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 p-5 shadow-xs space-y-3">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
          <Bell className="w-4 h-4 text-rose-600" /> Active Treasury Alerts ({alerts.length})
        </h3>
        {alerts.length === 0 ? (
          <div className="text-xs text-emerald-700 font-bold py-3">
            No active alerts — all balances, cheques, and party links look healthy.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {alerts.map((al) => (
              <div
                key={al.id}
                className={`p-3.5 rounded-xl border flex items-start gap-2.5 text-xs ${
                  al.severity === 'critical'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : al.severity === 'warning'
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-sky-50 border-sky-200 text-sky-900'
                }`}
              >
                {al.severity === 'info' ? (
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-extrabold">
                    [{al.category}] {al.title}
                  </div>
                  <div className="opacity-85 mt-0.5">{al.detail}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Cash Flow by Group & Account */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 p-5 shadow-xs">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-3">
            Cash Flow by Head Group
          </h3>
          <table className="w-full text-xs">
            <thead className="text-slate-400 border-b border-slate-200">
              <tr>
                <th className="py-2 text-left">Head Group</th>
                <th className="py-2 text-right">Inflow (₹)</th>
                <th className="py-2 text-right">Outflow (₹)</th>
                <th className="py-2 text-right">Net (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cashFlow.byGroup.map((g) => (
                <tr key={g.group}>
                  <td className="py-2 font-bold text-slate-800">{g.group}</td>
                  <td className="py-2 text-right font-mono text-emerald-700">₹{g.inflow.toLocaleString('en-IN')}</td>
                  <td className="py-2 text-right font-mono text-rose-700">₹{g.outflow.toLocaleString('en-IN')}</td>
                  <td className={`py-2 text-right font-mono font-bold ${g.net >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    ₹{g.net.toLocaleString('en-IN')}
                  </td>
                </tr>
              ))}
              <tr className="bg-slate-50 font-extrabold border-t-2 border-slate-200">
                <td className="py-2">Total</td>
                <td className="py-2 text-right font-mono text-emerald-700">₹{cashFlow.totalInflow.toLocaleString('en-IN')}</td>
                <td className="py-2 text-right font-mono text-rose-700">₹{cashFlow.totalOutflow.toLocaleString('en-IN')}</td>
                <td className="py-2 text-right font-mono">₹{cashFlow.netCashFlow.toLocaleString('en-IN')}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 p-5 shadow-xs">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-3">
            Cash Flow by Bank Account
          </h3>
          <table className="w-full text-xs">
            <thead className="text-slate-400 border-b border-slate-200">
              <tr>
                <th className="py-2 text-left">Account</th>
                <th className="py-2 text-right">Inflow (₹)</th>
                <th className="py-2 text-right">Outflow (₹)</th>
                <th className="py-2 text-right">Closing Bal (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cashFlow.byAccount.map((a) => (
                <tr key={a.accountId}>
                  <td className="py-2 font-bold text-slate-800">{a.accountName}</td>
                  <td className="py-2 text-right font-mono text-emerald-700">₹{a.inflow.toLocaleString('en-IN')}</td>
                  <td className="py-2 text-right font-mono text-rose-700">₹{a.outflow.toLocaleString('en-IN')}</td>
                  <td className={`py-2 text-right font-mono font-bold ${a.closingBalance < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                    ₹{a.closingBalance.toLocaleString('en-IN')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
