import React, { useState } from 'react';
import { Modal } from '../common/Modal';
import { BankTransaction } from '../../types';
import { useBank } from '../../context/BankContext';
import { useAuth } from '../../context/AuthContext';
import { printTransactionVoucherPDF } from '../../utils/exportBankStatements';
import { getTransactionHeadSplits } from '../../utils/bankCalculations';
import {
  Printer,
  CheckCircle2,
  XCircle,
  Trash2,
  FileText,
  ArrowRightLeft,
  Link2,
  Paperclip,
  ShieldAlert,
} from 'lucide-react';

interface TransactionVoucherModalProps {
  transaction: BankTransaction | null;
  onClose: () => void;
  onEdit?: (txn: BankTransaction) => void;
}

export const TransactionVoucherModal: React.FC<TransactionVoucherModalProps> = ({
  transaction,
  onClose,
  onEdit,
}) => {
  const {
    bankAccounts,
    transactionHeads,
    bankAuditLogs,
    voidBankTransaction,
    permanentlyDeleteBankTransaction,
    toggleTransactionReconciled,
  } = useBank();
  const { permissions } = useAuth();

  const [voidReason, setVoidReason] = useState('');
  const [showVoidInput, setShowVoidInput] = useState(false);

  if (!transaction) return null;

  const accountsMap = new Map(bankAccounts.map((a) => [a.id, a]));
  const headsMap = new Map(transactionHeads.map((h) => [h.id, h]));

  const acc = accountsMap.get(transaction.bankAccountId);
  const toAcc = transaction.toAccountId ? accountsMap.get(transaction.toAccountId) : undefined;
  const head = transaction.headId ? headsMap.get(transaction.headId) : undefined;
  const secondaryHead =
    transaction.secondaryHeadId && transaction.secondaryHeadId !== transaction.headId
      ? headsMap.get(transaction.secondaryHeadId)
      : undefined;
  const { primAmt, secAmt } = getTransactionHeadSplits(transaction);

  const txnAudits = bankAuditLogs.filter(
    (a) => a.entityId === transaction.id || a.entityRef === transaction.transactionNo
  );

  const resolveEntryName = (entityType: string, refId: string) => {
    if (entityType === 'BankAccount') {
      const a = accountsMap.get(refId);
      return a ? `${a.name} (${a.code})` : refId;
    }
    const h = headsMap.get(refId);
    return h ? `${h.name} · ${h.group}` : refId;
  };

  const handleVoid = () => {
    if (!voidReason.trim()) return;
    const res = voidBankTransaction(transaction.id, voidReason.trim());
    if (res.success) {
      setShowVoidInput(false);
      setVoidReason('');
      onClose();
    }
  };

  const handleDelete = () => {
    const reason = window.prompt(`Permanently delete ${transaction.transactionNo}? Enter reason:`);
    if (reason === null) return;
    const res = permanentlyDeleteBankTransaction(transaction.id, reason);
    if (res.success) onClose();
  };

  return (
    <Modal
      isOpen={!!transaction}
      onClose={onClose}
      title={`Transaction Voucher · ${transaction.transactionNo}`}
      maxWidth="max-w-3xl"
    >
      <div className="space-y-5">
        {/* Top Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                  transaction.type === 'Receipt'
                    ? 'bg-emerald-100 text-emerald-800'
                    : transaction.type === 'Payment'
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-indigo-100 text-indigo-800'
                }`}
              >
                {transaction.type}
              </span>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                {transaction.paymentMode}
              </span>
              {transaction.isAutoPosted && (
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800">
                  {transaction.sourceTag} (Read-Only)
                </span>
              )}
              <span
                className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                  transaction.status === 'Active'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : transaction.status === 'Draft'
                    ? 'bg-amber-50 text-amber-700 border border-amber-200'
                    : 'bg-slate-200 text-slate-600 line-through'
                }`}
              >
                {transaction.status}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              Date: <strong className="text-slate-800">{transaction.date}</strong> · FY: {transaction.financialYear} · Ref:{' '}
              <strong className="text-slate-800">{transaction.reference || '—'}</strong>
            </p>
          </div>
          <div className="text-right">
            <div className="text-[11px] uppercase font-bold text-slate-400">Amount</div>
            <div className="text-2xl font-black text-slate-900">
              ₹{transaction.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </div>
          </div>
        </div>

        {/* Details Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
          <div className="p-3 rounded-xl bg-white border border-slate-200">
            <div className="text-[11px] font-bold uppercase text-slate-400">
              {transaction.type === 'Transfer' ? 'From Account' : 'Bank / Cash Account'}
            </div>
            <div className="font-bold text-slate-800 mt-0.5">
              {acc ? `${acc.name} (${acc.code})` : transaction.bankAccountId}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-white border border-slate-200">
            <div className="text-[11px] font-bold uppercase text-slate-400">
              {transaction.type === 'Transfer'
                ? 'To Account'
                : secondaryHead
                ? 'Transaction Heads (Split)'
                : 'Transaction Head'}
            </div>
            <div className="font-bold text-slate-800 mt-0.5">
              {transaction.type === 'Transfer' ? (
                toAcc ? `${toAcc.name} (${toAcc.code})` : '—'
              ) : secondaryHead ? (
                <div className="space-y-0.5">
                  <div>
                    {head ? `${head.name} (${head.group})` : transaction.headName || '—'}
                    <span className="ml-1.5 text-xs font-semibold text-slate-500">
                      (₹{primAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })})
                    </span>
                  </div>
                  <div>
                    {`${secondaryHead.name} (${secondaryHead.group})`}
                    <span className="ml-1.5 text-xs font-semibold text-slate-500">
                      (₹{secAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })})
                    </span>
                  </div>
                </div>
              ) : head ? (
                `${head.name} (${head.group})`
              ) : (
                '—'
              )}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-white border border-slate-200">
            <div className="text-[11px] font-bold uppercase text-slate-400">Party</div>
            <div className="font-semibold text-slate-800 mt-0.5">
              {transaction.partyName ? `${transaction.partyName} (${transaction.partyType || 'Other'})` : '—'}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-white border border-slate-200">
            <div className="text-[11px] font-bold uppercase text-slate-400">Reconciliation Status</div>
            <div className="flex items-center justify-between mt-0.5">
              <span
                className={`inline-flex items-center gap-1 text-xs font-bold ${
                  transaction.reconciled ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {transaction.reconciled
                  ? `Reconciled (${transaction.clearedDate || transaction.reconciledAt?.slice(0, 10) || ''})`
                  : 'Unreconciled'}
              </span>
              {permissions.canReconcileBank && transaction.status === 'Active' && (
                <button
                  onClick={() => toggleTransactionReconciled(transaction.id, !transaction.reconciled)}
                  className="text-xs font-semibold text-rose-600 hover:underline"
                >
                  {transaction.reconciled ? 'Unreconcile' : 'Mark Reconciled'}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-white border border-slate-200 text-sm">
          <div className="text-[11px] font-bold uppercase text-slate-400">Narration</div>
          <div className="text-slate-700 mt-0.5">{transaction.narration || '—'}</div>
          {transaction.linkedRecordRef && (
            <div className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 bg-sky-50 px-2.5 py-1 rounded-lg">
              <Link2 className="w-3.5 h-3.5" />
              Linked {transaction.linkedRecordType}: {transaction.linkedRecordRef}
            </div>
          )}
          {transaction.voidReason && (
            <div className="mt-2 text-xs font-semibold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-lg">
              Void Reason: {transaction.voidReason}
            </div>
          )}
        </div>

        {/* Double Entry Table */}
        <div>
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
            <ArrowRightLeft className="w-3.5 h-3.5 text-rose-600" />
            Double-Entry Ledger Posting (Balanced)
          </h4>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase">
                <tr>
                  <th className="py-2 px-3 text-left">Side</th>
                  <th className="py-2 px-3 text-left">Type</th>
                  <th className="py-2 px-3 text-left">Account / Head</th>
                  <th className="py-2 px-3 text-right">Debit (₹)</th>
                  <th className="py-2 px-3 text-right">Credit (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transaction.ledgerEntries.map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 px-3 font-bold">
                      <span className={e.side === 'Debit' ? 'text-emerald-700' : 'text-rose-700'}>{e.side}</span>
                    </td>
                    <td className="py-2 px-3 text-slate-500">{e.entityType}</td>
                    <td className="py-2 px-3 font-semibold text-slate-800">{resolveEntryName(e.entityType, e.refId)}</td>
                    <td className="py-2 px-3 text-right font-mono font-bold">
                      {e.side === 'Debit' ? `₹${e.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '—'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-bold">
                      {e.side === 'Credit' ? `₹${e.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Attachments */}
        {transaction.attachments && transaction.attachments.length > 0 && (
          <div>
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
              <Paperclip className="w-3.5 h-3.5" /> Attachments ({transaction.attachments.length})
            </h4>
            <div className="flex flex-wrap gap-2">
              {transaction.attachments.map((att) => (
                <a
                  key={att.id}
                  href={att.dataUrl || '#'}
                  download={att.name}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                >
                  <FileText className="w-3.5 h-3.5" />
                  {att.name}
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Audit Trail (Owner/Admin or basic metadata) */}
        {permissions.canViewBankAuditLog && txnAudits.length > 0 && (
          <div>
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-rose-600" /> Voucher Audit Trail
            </h4>
            <div className="max-h-32 overflow-y-auto space-y-1.5">
              {txnAudits.map((log) => (
                <div key={log.id} className="text-xs p-2 rounded-lg bg-slate-50 border border-slate-200 flex justify-between gap-2">
                  <span>
                    <strong className="text-slate-800">{log.action}</strong> — {log.summary}
                  </span>
                  <span className="text-slate-400 whitespace-nowrap">
                    {log.userEmail} · {new Date(log.timestamp).toLocaleString('en-IN')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Void Input */}
        {showVoidInput && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-2">
            <label className="block text-xs font-bold text-rose-800">Reason for voiding this transaction *</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g. Duplicate entry / Cheque cancelled"
                className="flex-1 px-3 py-1.5 text-sm rounded-lg border border-rose-300 bg-white"
              />
              <button
                onClick={handleVoid}
                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700"
              >
                Confirm Void
              </button>
              <button
                onClick={() => setShowVoidInput(false)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
          <button
            onClick={() => printTransactionVoucherPDF(transaction, accountsMap, headsMap)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
          >
            <Printer className="w-3.5 h-3.5" /> Print / PDF Voucher
          </button>

          <div className="flex items-center gap-2">
            {!transaction.isAutoPosted && transaction.status === 'Active' && onEdit && permissions.canCreateEditBankTransactions && (
              <button
                onClick={() => {
                  onClose();
                  onEdit(transaction);
                }}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold"
              >
                Edit Transaction
              </button>
            )}
            {!transaction.isAutoPosted && transaction.status === 'Active' && permissions.canVoidBankTransactions && (
              <button
                onClick={() => setShowVoidInput(true)}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold"
              >
                <XCircle className="w-3.5 h-3.5" /> Void
              </button>
            )}
            {!transaction.isAutoPosted && permissions.canDeleteBankTransactions && (
              <button
                onClick={handleDelete}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-800 text-xs font-bold"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete (Admin)
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};
