import React, { useMemo, useState } from 'react';
import { useBank } from '../../context/BankContext';
import { useAuth } from '../../context/AuthContext';
import { parseBankStatementCSV, suggestStatementMatch } from '../../utils/bankCalculations';
import { CheckCircle2, Upload, Link2, Trash2, Sparkles } from 'lucide-react';

export const BankReconciliationView: React.FC = () => {
  const {
    bankAccounts,
    bankTransactions,
    statementLines,
    importStatementLines,
    matchAndReconcile,
    toggleTransactionReconciled,
    clearStatementLinesForAccount,
  } = useBank();
  const { permissions } = useAuth();

  const [selectedAccountId, setSelectedAccountId] = useState<string>(bankAccounts[0]?.id || '');

  const accountStatementLines = useMemo(
    () => statementLines.filter((l) => l.bankAccountId === selectedAccountId),
    [statementLines, selectedAccountId]
  );

  const unmatchedStatement = useMemo(
    () => accountStatementLines.filter((l) => l.status === 'Unmatched'),
    [accountStatementLines]
  );

  const unreconciledTxns = useMemo(
    () =>
      bankTransactions.filter(
        (t) =>
          t.status === 'Active' &&
          !t.reconciled &&
          (t.bankAccountId === selectedAccountId || t.toAccountId === selectedAccountId)
      ),
    [bankTransactions, selectedAccountId]
  );

  const reconciledCount = useMemo(
    () =>
      bankTransactions.filter(
        (t) =>
          t.status === 'Active' &&
          t.reconciled &&
          (t.bankAccountId === selectedAccountId || t.toAccountId === selectedAccountId)
      ).length,
    [bankTransactions, selectedAccountId]
  );

  const handleCSVUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedAccountId) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseBankStatementCSV(text, selectedAccountId);
      if (parsed.length > 0) {
        importStatementLines(parsed);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/70 backdrop-blur-md p-5 rounded-2xl border border-white/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-xl bg-rose-600 text-white shadow-2xs">
              <CheckCircle2 className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-black text-ink-900 tracking-tight">Bank Reconciliation</h1>
          </div>
          <p className="text-xs text-ink-500 font-medium mt-1">
            Import bank statement CSV, review auto-suggested matches by date, amount & reference, and mark reconciled
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedAccountId}
            onChange={(e) => setSelectedAccountId(e.target.value)}
            className="px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 bg-white"
          >
            {bankAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.code})
              </option>
            ))}
          </select>

          {permissions.canReconcileBank && selectedAccountId && (
            <>
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer shadow-xs">
                <Upload className="w-3.5 h-3.5" /> Import Statement CSV
                <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleCSVUpload} />
              </label>
              {accountStatementLines.length > 0 && (
                <button
                  onClick={() => clearStatementLinesForAccount(selectedAccountId)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear Statement
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl bg-white/80 border border-white/90 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-400">Reconciled Book Entries</div>
          <div className="text-2xl font-black text-emerald-700 mt-1">{reconciledCount}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white/80 border border-white/90 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-400">Unreconciled Book Entries</div>
          <div className="text-2xl font-black text-amber-700 mt-1">{unreconciledTxns.length}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white/80 border border-white/90 shadow-xs">
          <div className="text-[11px] font-bold uppercase text-slate-400">Unmatched Statement Lines</div>
          <div className="text-2xl font-black text-rose-700 mt-1">{unmatchedStatement.length}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Left: Imported Statement Lines & Suggested Matches */}
        <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 p-4 shadow-xs space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
            Unmatched Bank Statement Lines ({unmatchedStatement.length})
          </h3>
          {unmatchedStatement.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              Import a CSV statement (columns: Date, Description, Reference, Debit, Credit) to auto-match.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[480px] overflow-y-auto">
              {unmatchedStatement.map((line) => {
                const suggestion = suggestStatementMatch(line, bankTransactions);
                return (
                  <div key={line.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                    <div className="flex justify-between items-start gap-2">
                      <div>
                        <span className="font-bold text-slate-800">{line.date}</span>
                        <span className="ml-2 text-slate-500">{line.reference || 'No Ref'}</span>
                        <div className="text-slate-600 mt-0.5">{line.description}</div>
                      </div>
                      <div className="text-right font-mono font-extrabold whitespace-nowrap">
                        {line.credit > 0 ? (
                          <span className="text-emerald-700">+₹{line.credit.toLocaleString('en-IN')}</span>
                        ) : (
                          <span className="text-rose-700">-₹{line.debit.toLocaleString('en-IN')}</span>
                        )}
                      </div>
                    </div>

                    {suggestion ? (
                      <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-emerald-50 border border-emerald-200">
                        <span className="text-[11px] font-semibold text-emerald-900 flex items-center gap-1">
                          <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                          Suggested: {suggestion.transactionNo} ({suggestion.date}, ₹{suggestion.amount.toLocaleString('en-IN')})
                        </span>
                        {permissions.canReconcileBank && (
                          <button
                            onClick={() => matchAndReconcile(line.id, suggestion.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700"
                          >
                            <Link2 className="w-3 h-3" /> Match & Reconcile
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="text-[11px] text-amber-700 font-semibold">No automatic match found in book entries</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Unreconciled Book Transactions */}
        <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 p-4 shadow-xs space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
            Unreconciled Book Transactions ({unreconciledTxns.length})
          </h3>
          {unreconciledTxns.length === 0 ? (
            <div className="py-8 text-center text-xs text-emerald-600 font-bold">
              All active transactions for this account are reconciled!
            </div>
          ) : (
            <div className="space-y-2 max-h-[480px] overflow-y-auto">
              {unreconciledTxns.map((t) => (
                <div
                  key={t.id}
                  className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-800">
                      {t.transactionNo} · {t.date} · {t.paymentMode}
                    </div>
                    <div className="text-slate-500">
                      {t.reference || 'No Ref'} · {t.narration}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono font-extrabold ${
                        t.type === 'Receipt' ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      ₹{t.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </span>
                    {permissions.canReconcileBank && (
                      <button
                        onClick={() => toggleTransactionReconciled(t.id, true)}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold hover:bg-slate-800"
                      >
                        Reconcile
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
