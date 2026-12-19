import React, { useState } from 'react';
import { useBank } from '../../context/BankContext';
import { useData } from '../../context/DataContext';
import { useAuth } from '../../context/AuthContext';
import { ShieldAlert, RefreshCw, Lock, Unlock, CheckCircle2, AlertTriangle } from 'lucide-react';

export const BankAuditAndControlView: React.FC = () => {
  const {
    bankAuditLogs,
    autoPostEnabled,
    setAutoPostEnabled,
    syncAutoPostedTransactions,
    rebuildAndVerify,
    lastRebuildReport,
  } = useBank();
  const { periodCloseLocks, closePeriodLock, unlockPeriod, inventoryCalculation } = useData();
  const { permissions } = useAuth();

  const [periodToLock, setPeriodToLock] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });

  const handleLockMonth = () => {
    closePeriodLock(
      periodToLock,
      inventoryCalculation.totalClosingQty,
      inventoryCalculation.totalClosingValue,
      'Month-end period locked from Bank & Transactions'
    );
  };

  const handleUnlockMonth = (period: string) => {
    const reason = window.prompt(`Unlock period ${period}? Enter audit reason:`);
    if (!reason || !reason.trim()) return;
    unlockPeriod(period, reason.trim());
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/70 backdrop-blur-md p-5 rounded-2xl border border-white/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-xl bg-rose-600 text-white shadow-2xs">
              <ShieldAlert className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-black text-ink-900 tracking-tight">Audit Trail, Period Lock & Integrity</h1>
          </div>
          <p className="text-xs text-ink-500 font-medium mt-1">
            Auto-posting controls, month-end period locks, ledger rebuild verification & Owner/Admin audit surveillance
          </p>
        </div>
      </div>

      {/* Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Auto-Posting Control */}
        <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 p-5 shadow-xs space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
            Purchase & Sales Auto-Posting
          </h3>
          <p className="text-xs text-slate-500">
            Automatically syncs Purchase Payments (under &quot;Supplier payments&quot;) and Sales Realizations (under &quot;Sales realization&quot;) idempotently without duplicates.
          </p>
          <label className="flex items-center gap-2 text-xs font-bold text-slate-800">
            <input
              type="checkbox"
              checked={autoPostEnabled}
              onChange={(e) => setAutoPostEnabled(e.target.checked)}
              disabled={!permissions.canManageBankAccounts}
            />
            Automatic Postings Enabled
          </label>
          <button
            onClick={() => syncAutoPostedTransactions(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Re-Sync & Backfill Now
          </button>
        </div>

        {/* Period Lock */}
        <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 p-5 shadow-xs space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-rose-600" /> Month-End Period Lock
          </h3>
          <p className="text-xs text-slate-500">
            Shared with Inventory module&apos;s month-end close. Locked months cannot be changed except by Owner/Admin with audit logging.
          </p>
          {permissions.canPeriodClose && (
            <div className="flex gap-2">
              <input
                type="month"
                value={periodToLock}
                onChange={(e) => setPeriodToLock(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
              />
              <button
                onClick={handleLockMonth}
                className="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700"
              >
                Lock Period
              </button>
            </div>
          )}
          <div className="space-y-1.5 max-h-28 overflow-y-auto">
            {periodCloseLocks.map((l) => (
              <div key={l.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-slate-50 border border-slate-200">
                <span className="font-bold">
                  {l.period} ·{' '}
                  <span className={l.status === 'locked' ? 'text-rose-700' : 'text-emerald-700'}>
                    {l.status || 'locked'}
                  </span>
                </span>
                {l.status === 'locked' && permissions.isOwnerAdmin && (
                  <button
                    onClick={() => handleUnlockMonth(l.period)}
                    className="inline-flex items-center gap-1 text-rose-600 font-bold hover:underline"
                  >
                    <Unlock className="w-3 h-3" /> Unlock
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Rebuild & Verify (Owner/Admin Only) */}
        <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 p-5 shadow-xs space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
            Rebuild & Verify Ledgers (Admin Only)
          </h3>
          <p className="text-xs text-slate-500">
            Recomputes every account balance, double-entry pair, and Bank-vs-Head invariant from stored entries.
          </p>
          {permissions.canRebuildBankLedger ? (
            <button
              onClick={() => rebuildAndVerify()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-xs"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Run Rebuild & Verify
            </button>
          ) : (
            <div className="text-xs text-slate-400 italic">Restricted to Owner / Admin.</div>
          )}

          {lastRebuildReport && (
            <div
              className={`p-3 rounded-xl text-xs border ${
                lastRebuildReport.matchedCleanly
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="font-extrabold flex items-center gap-1">
                {lastRebuildReport.matchedCleanly ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5" />
                )}
                {lastRebuildReport.matchedCleanly ? '100% Verified Clean' : 'Variance Found'}
              </div>
              <div className="mt-1 opacity-85">
                Checked {lastRebuildReport.transactionsChecked} active txns across {lastRebuildReport.accountsChecked} accounts.
                Imbalances: {lastRebuildReport.doubleEntryImbalances} · Bank/Head Variance: ₹{lastRebuildReport.bankVsHeadVariance}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Audit Log Table (Owner/Admin Only) */}
      {permissions.canViewBankAuditLog && (
        <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 bg-slate-50/80">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
              Bank & Transactions Surveillance Audit Log ({bankAuditLogs.length})
            </h3>
          </div>
          <div className="overflow-x-auto max-h-[420px]">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3 text-left">Timestamp</th>
                  <th className="py-2.5 px-3 text-left">User / Role</th>
                  <th className="py-2.5 px-3 text-left">Action</th>
                  <th className="py-2.5 px-3 text-left">Entity</th>
                  <th className="py-2.5 px-3 text-left">Summary</th>
                  <th className="py-2.5 px-3 text-left">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bankAuditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      No audit events recorded yet.
                    </td>
                  </tr>
                ) : (
                  bankAuditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 px-3 whitespace-nowrap text-slate-500">
                        {new Date(log.timestamp).toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-3">
                        <span className="font-bold text-slate-800">{log.userName}</span>
                        <span className="text-[10px] text-slate-400 block">{log.userRole}</span>
                      </td>
                      <td className="py-2 px-3">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                          {log.action}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-semibold text-slate-700">
                        {log.entityType} {log.entityRef ? `(${log.entityRef})` : ''}
                      </td>
                      <td className="py-2 px-3 text-slate-700">{log.summary}</td>
                      <td className="py-2 px-3 text-slate-500">{log.reason || '—'}</td>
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
