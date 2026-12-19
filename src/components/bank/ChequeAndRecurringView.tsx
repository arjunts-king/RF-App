import React, { useMemo, useState } from 'react';
import { useBank } from '../../context/BankContext';
import { useAuth } from '../../context/AuthContext';
import { ChequeStatus, RecurringFrequency } from '../../types';
import { Modal } from '../common/Modal';
import { Repeat, CreditCard, PlusCircle, Sparkles, Trash2 } from 'lucide-react';

export const ChequeAndRecurringView: React.FC = () => {
  const {
    bankAccounts,
    transactionHeads,
    bankTransactions,
    recurringTemplates,
    updateChequeStatus,
    saveRecurringTemplate,
    deleteRecurringTemplate,
    generateDueRecurringDrafts,
    postDraftTransaction,
  } = useBank();
  const { permissions } = useAuth();

  const [activeSubTab, setActiveSubTab] = useState<'cheques' | 'recurring'>('cheques');
  const [chequeFilter, setChequeFilter] = useState<'ALL' | ChequeStatus>('ALL');
  const [isRecModalOpen, setIsRecModalOpen] = useState(false);

  // Recurring form
  const [recName, setRecName] = useState('');
  const [recType, setRecType] = useState<'Payment' | 'Receipt'>('Payment');
  const [recAccId, setRecAccId] = useState(bankAccounts[0]?.id || '');
  const [recHeadId, setRecHeadId] = useState('');
  const [recAmount, setRecAmount] = useState('');
  const [recFreq, setRecFreq] = useState<RecurringFrequency>('Monthly');
  const [recNextDate, setRecNextDate] = useState(new Date().toISOString().split('T')[0]);
  const [recNarration, setRecNarration] = useState('');

  const accountsMap = useMemo(() => new Map(bankAccounts.map((a) => [a.id, a])), [bankAccounts]);
  const headsMap = useMemo(() => new Map(transactionHeads.map((h) => [h.id, h])), [transactionHeads]);

  const chequeTxns = useMemo(() => {
    return bankTransactions
      .filter((t) => t.status === 'Active' && t.paymentMode === 'Cheque')
      .filter((t) => chequeFilter === 'ALL' || (t.chequeStatus || 'Issued') === chequeFilter)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [bankTransactions, chequeFilter]);

  const draftTxns = useMemo(() => bankTransactions.filter((t) => t.status === 'Draft'), [bankTransactions]);

  const handleSaveRecurring = (e: React.FormEvent) => {
    e.preventDefault();
    const res = saveRecurringTemplate({
      name: recName,
      type: recType,
      bankAccountId: recAccId,
      headId: recHeadId,
      amount: parseFloat(recAmount) || 0,
      paymentMode: 'NEFT',
      narration: recNarration || recName,
      frequency: recFreq,
      nextDueDate: recNextDate,
      active: true,
    });
    if (res.success) {
      setIsRecModalOpen(false);
      setRecName('');
      setRecAmount('');
      setRecNarration('');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/70 backdrop-blur-md p-5 rounded-2xl border border-white/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-xl bg-rose-600 text-white shadow-2xs">
              <Repeat className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-black text-ink-900 tracking-tight">Cheque Register & Recurring Schedules</h1>
          </div>
          <p className="text-xs text-ink-500 font-medium mt-1">
            Track issued, post-dated, cleared & bounced cheques; schedule recurring rent, salaries & EMIs as reviewable drafts
          </p>
        </div>

        <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl">
          <button
            onClick={() => setActiveSubTab('cheques')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition ${
              activeSubTab === 'cheques' ? 'bg-white text-rose-600 shadow-xs' : 'text-slate-600'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5 inline mr-1" /> Cheque Register ({chequeTxns.length})
          </button>
          <button
            onClick={() => setActiveSubTab('recurring')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition ${
              activeSubTab === 'recurring' ? 'bg-white text-rose-600 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Repeat className="w-3.5 h-3.5 inline mr-1" /> Recurring ({recurringTemplates.length})
          </button>
        </div>
      </div>

      {activeSubTab === 'cheques' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(['ALL', 'Issued', 'Post-Dated', 'Cleared', 'Bounced'] as const).map((st) => (
              <button
                key={st}
                onClick={() => setChequeFilter(st)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                  chequeFilter === st
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-white text-slate-600 border-slate-200'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3 text-left">Txn ID</th>
                    <th className="py-2.5 px-3 text-left">Cheque No</th>
                    <th className="py-2.5 px-3 text-left">Cheque Date</th>
                    <th className="py-2.5 px-3 text-left">Cleared Date</th>
                    <th className="py-2.5 px-3 text-left">Bank Account</th>
                    <th className="py-2.5 px-3 text-left">Party</th>
                    <th className="py-2.5 px-3 text-right">Amount (₹)</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {chequeTxns.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        No cheque transactions found.
                      </td>
                    </tr>
                  ) : (
                    chequeTxns.map((t) => {
                      const status = t.chequeStatus || 'Issued';
                      return (
                        <tr key={t.id}>
                          <td className="py-2.5 px-3 font-bold text-slate-800">{t.transactionNo}</td>
                          <td className="py-2.5 px-3 font-mono">{t.reference || '—'}</td>
                          <td className="py-2.5 px-3">{t.chequeDate || t.date}</td>
                          <td className="py-2.5 px-3">{t.clearedDate || '—'}</td>
                          <td className="py-2.5 px-3">{accountsMap.get(t.bankAccountId)?.name || t.bankAccountId}</td>
                          <td className="py-2.5 px-3">{t.partyName || '—'}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold">
                            ₹{t.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {permissions.canCreateEditBankTransactions ? (
                              <select
                                value={status}
                                onChange={(e) => updateChequeStatus(t.id, e.target.value as ChequeStatus)}
                                className="px-2 py-1 text-[11px] font-bold rounded-lg border border-slate-200 bg-white"
                              >
                                <option value="Issued">Issued</option>
                                <option value="Post-Dated">Post-Dated</option>
                                <option value="Cleared">Cleared</option>
                                <option value="Bounced">Bounced</option>
                              </select>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 font-bold">{status}</span>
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
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              onClick={() => generateDueRecurringDrafts()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold shadow-xs"
            >
              <Sparkles className="w-3.5 h-3.5" /> Generate Due Drafts for Review
            </button>
            {permissions.canManageRecurringTransactions && (
              <button
                onClick={() => setIsRecModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-xs"
              >
                <PlusCircle className="w-3.5 h-3.5" /> Add Recurring Schedule
              </button>
            )}
          </div>

          {draftTxns.length > 0 && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-2">
              <div className="text-xs font-extrabold text-amber-900">Drafts Awaiting Approval ({draftTxns.length})</div>
              <div className="space-y-2">
                {draftTxns.map((d) => (
                  <div key={d.id} className="flex items-center justify-between p-2.5 rounded-xl bg-white border border-amber-200 text-xs">
                    <span>
                      <strong>{d.transactionNo}</strong> · {d.date} · {d.narration} · ₹{d.amount.toLocaleString('en-IN')}
                    </span>
                    <button
                      onClick={() => postDraftTransaction(d.id)}
                      className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700"
                    >
                      Approve & Post
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 shadow-xs overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 text-left">Schedule Name</th>
                  <th className="py-2.5 px-3 text-left">Type</th>
                  <th className="py-2.5 px-3 text-left">Account</th>
                  <th className="py-2.5 px-3 text-left">Head</th>
                  <th className="py-2.5 px-3 text-left">Frequency</th>
                  <th className="py-2.5 px-3 text-left">Next Due</th>
                  <th className="py-2.5 px-3 text-right">Amount (₹)</th>
                  {permissions.canManageRecurringTransactions && <th className="py-2.5 px-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recurringTemplates.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400">
                      No recurring schedules configured yet.
                    </td>
                  </tr>
                ) : (
                  recurringTemplates.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-3 font-bold text-slate-900">{r.name}</td>
                      <td className="py-2.5 px-3">{r.type}</td>
                      <td className="py-2.5 px-3">{accountsMap.get(r.bankAccountId)?.name || r.bankAccountId}</td>
                      <td className="py-2.5 px-3">{(r.headId && headsMap.get(r.headId)?.name) || '—'}</td>
                      <td className="py-2.5 px-3">{r.frequency}</td>
                      <td className="py-2.5 px-3 font-semibold">{r.nextDueDate}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold">₹{r.amount.toLocaleString('en-IN')}</td>
                      {permissions.canManageRecurringTransactions && (
                        <td className="py-2.5 px-3 text-right">
                          <button
                            onClick={() => deleteRecurringTemplate(r.id)}
                            className="p-1 rounded hover:bg-rose-50 text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal isOpen={isRecModalOpen} onClose={() => setIsRecModalOpen(false)} title="Add Recurring Schedule" maxWidth="max-w-lg">
        <form onSubmit={handleSaveRecurring} className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Schedule Name *</label>
            <input
              type="text"
              required
              value={recName}
              onChange={(e) => setRecName(e.target.value)}
              placeholder="e.g. Cold Storage Monthly Rent"
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Type</label>
              <select
                value={recType}
                onChange={(e) => setRecType(e.target.value as any)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              >
                <option value="Payment">Payment</option>
                <option value="Receipt">Receipt</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Amount (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={recAmount}
                onChange={(e) => setRecAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Bank Account *</label>
              <select
                required
                value={recAccId}
                onChange={(e) => setRecAccId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              >
                {bankAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Transaction Head *</label>
              <select
                required
                value={recHeadId}
                onChange={(e) => setRecHeadId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              >
                <option value="">Select Head</option>
                {transactionHeads
                  .filter((h) => h.active && (h.nature === 'Both' || h.nature === recType))
                  .map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Frequency</label>
              <select
                value={recFreq}
                onChange={(e) => setRecFreq(e.target.value as RecurringFrequency)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              >
                <option value="Weekly">Weekly</option>
                <option value="Monthly">Monthly</option>
                <option value="Quarterly">Quarterly</option>
                <option value="Yearly">Yearly</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Next Due Date</label>
              <input
                type="date"
                required
                value={recNextDate}
                onChange={(e) => setRecNextDate(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Narration</label>
            <input
              type="text"
              value={recNarration}
              onChange={(e) => setRecNarration(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button type="button" onClick={() => setIsRecModalOpen(false)} className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-rose-600 text-white text-xs font-extrabold">
              Save Schedule
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
