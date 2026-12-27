import React, { useState, useMemo, useEffect } from 'react';
import { Modal } from '../common/Modal';
import { useBank } from '../../context/BankContext';
import {
  BankPaymentMode,
  BankTransaction,
  BankTransactionAttachment,
  BankTransactionType,
  ChequeStatus,
} from '../../types';
import { AlertTriangle, Paperclip, PlusCircle, Trash2 } from 'lucide-react';

interface TransactionEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingTransaction?: BankTransaction | null;
  defaultType?: BankTransactionType;
}

const PAYMENT_MODES: BankPaymentMode[] = ['NEFT', 'RTGS', 'IMPS', 'UPI', 'Cheque', 'Card', 'Cash'];

export const TransactionEntryModal: React.FC<TransactionEntryModalProps> = ({
  isOpen,
  onClose,
  editingTransaction,
  defaultType = 'Payment',
}) => {
  const {
    bankAccounts,
    transactionHeads,
    ledgerAccounts,
    bankTransactions,
    accountBalances,
    addBankTransaction,
    updateBankTransaction,
    saveLedgerAccount,
    isDateLocked,
  } = useBank();

  const activeAccounts = useMemo(() => bankAccounts.filter((a) => a.active), [bankAccounts]);

  const [type, setType] = useState<BankTransactionType>(defaultType);
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [bankAccountId, setBankAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [headId, setHeadId] = useState('');
  const [secondaryHeadId, setSecondaryHeadId] = useState('');
  const [secondaryHeadAmount, setSecondaryHeadAmount] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState<BankPaymentMode>('NEFT');
  const [reference, setReference] = useState('');
  const [partyType, setPartyType] = useState<'Supplier' | 'Customer' | 'Other'>('Other');
  const [ledgerAccountId, setLedgerAccountId] = useState('');
  const [partyName, setPartyName] = useState('');
  const [showQuickCreateAcc, setShowQuickCreateAcc] = useState(false);
  const [quickAccName, setQuickAccName] = useState('');
  const [narration, setNarration] = useState('');
  const [clearedDate, setClearedDate] = useState('');
  const [chequeDate, setChequeDate] = useState('');
  const [chequeStatus, setChequeStatus] = useState<ChequeStatus>('Issued');
  const [attachments, setAttachments] = useState<BankTransactionAttachment[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (editingTransaction) {
      setType(editingTransaction.type);
      setDate(editingTransaction.date);
      setBankAccountId(editingTransaction.bankAccountId);
      setToAccountId(editingTransaction.toAccountId || '');
      setHeadId(editingTransaction.headId || '');
      setSecondaryHeadId(editingTransaction.secondaryHeadId || '');
      setSecondaryHeadAmount(
        editingTransaction.secondaryHeadId && editingTransaction.secondaryHeadAmount !== undefined
          ? String(editingTransaction.secondaryHeadAmount)
          : ''
      );
      setAmount(String(editingTransaction.amount));
      setPaymentMode(editingTransaction.paymentMode);
      setReference(editingTransaction.reference || '');
      setPartyType(editingTransaction.partyType || 'Other');
      setLedgerAccountId(editingTransaction.ledgerAccountId || '');
      setPartyName(editingTransaction.partyName || '');
      setShowQuickCreateAcc(false);
      setQuickAccName('');
      setNarration(editingTransaction.narration || '');
      setClearedDate(editingTransaction.clearedDate || '');
      setChequeDate(editingTransaction.chequeDate || '');
      setChequeStatus(editingTransaction.chequeStatus || 'Issued');
      setAttachments(editingTransaction.attachments || []);
    } else {
      setType(defaultType);
      setDate(new Date().toISOString().split('T')[0]);
      setBankAccountId(activeAccounts[0]?.id || '');
      setToAccountId(activeAccounts[1]?.id || '');
      setHeadId('');
      setSecondaryHeadId('');
      setSecondaryHeadAmount('');
      setAmount('');
      setPaymentMode('NEFT');
      setReference('');
      setPartyType('Other');
      setLedgerAccountId('');
      setPartyName('');
      setShowQuickCreateAcc(false);
      setQuickAccName('');
      setNarration('');
      setClearedDate('');
      setChequeDate('');
      setChequeStatus('Issued');
      setAttachments([]);
    }
  }, [isOpen, editingTransaction, defaultType, activeAccounts]);

  // Filter heads by Nature
  const filteredHeads = useMemo(() => {
    if (type === 'Transfer') return [];
    return transactionHeads.filter(
      (h) => h.active && (h.nature === 'Both' || h.nature === type)
    );
  }, [transactionHeads, type]);

  // Warnings: Duplicate & Overdraft/Below-zero
  const numAmount = parseFloat(amount) || 0;

  const duplicateWarning = useMemo(() => {
    if (!numAmount || !bankAccountId) return '';
    const dup = bankTransactions.find(
      (t) =>
        t.id !== editingTransaction?.id &&
        t.status === 'Active' &&
        t.date === date &&
        t.bankAccountId === bankAccountId &&
        (type === 'Transfer' ? t.type === 'Transfer' : t.headId === headId) &&
        Math.abs(t.amount - numAmount) < 0.01 &&
        (reference.trim() ? (t.reference || '').toLowerCase() === reference.trim().toLowerCase() : true)
    );
    return dup
      ? `Possible duplicate of ${dup.transactionNo} (${dup.date}, ₹${dup.amount.toLocaleString('en-IN')}${dup.reference ? `, Ref: ${dup.reference}` : ''}).`
      : '';
  }, [bankTransactions, editingTransaction, date, bankAccountId, headId, numAmount, reference, type]);

  const balanceWarning = useMemo(() => {
    if (type === 'Receipt' || !bankAccountId || numAmount <= 0) return '';
    const acc = bankAccounts.find((a) => a.id === bankAccountId);
    if (!acc) return '';
    const currentBal = accountBalances[acc.id] ?? acc.openingBalance;
    const prevImpact =
      editingTransaction && editingTransaction.bankAccountId === acc.id && editingTransaction.type !== 'Receipt'
        ? editingTransaction.amount
        : 0;
    const projected = currentBal + prevImpact - numAmount;
    const odLimit = acc.overdraftLimit || 0;
    if (projected < -odLimit) {
      return `Warning: This ${type.toLowerCase()} will take ${acc.name} to ₹${projected.toLocaleString('en-IN', {
        minimumFractionDigits: 2,
      })}, exceeding its overdraft limit of ₹${odLimit.toLocaleString('en-IN')}.`;
    }
    if (projected < 0) {
      return `Note: This ${type.toLowerCase()} will take ${acc.name} below zero to ₹${projected.toLocaleString('en-IN', {
        minimumFractionDigits: 2,
      })} (within OD limit).`;
    }
    return '';
  }, [type, bankAccountId, numAmount, bankAccounts, accountBalances, editingTransaction]);

  const periodLocked = isDateLocked(date);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        setAttachments((prev) => [
          ...prev,
          {
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            name: file.name,
            type: file.type,
            size: file.size,
            dataUrl: typeof reader.result === 'string' ? reader.result : undefined,
          },
        ]);
      };
      reader.readAsDataURL(file);
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (numAmount <= 0) {
      setError('Amount must be greater than zero.');
      return;
    }
    if (!bankAccountId) {
      setError('Please select a Bank / Cash Account.');
      return;
    }
    if (type === 'Transfer') {
      if (!toAccountId || toAccountId === bankAccountId) {
        setError('Please select a distinct To Account for Transfer.');
        return;
      }
    } else if (!headId && !ledgerAccountId && filteredHeads.length > 0) {
      setError('Please select a Transaction Head or Account.');
      return;
    }

    const hasSecondary = type !== 'Transfer' && Boolean(secondaryHeadId) && secondaryHeadId !== headId;
    const parsedSecAmt = hasSecondary ? Math.max(0, parseFloat(secondaryHeadAmount) || 0) : 0;
    if (hasSecondary && parsedSecAmt > numAmount) {
      setError('Second head amount cannot exceed the total transaction amount.');
      return;
    }

    const selectedLedgerAcc = ledgerAccounts.find((a) => a.id === ledgerAccountId);
    const resolvedPartyName = selectedLedgerAcc?.name || partyName.trim() || undefined;
    const secondaryHeadObj = hasSecondary ? filteredHeads.find((h) => h.id === secondaryHeadId) : undefined;

    const payload = {
      date,
      type,
      bankAccountId,
      toAccountId: type === 'Transfer' ? toAccountId : undefined,
      headId: type === 'Transfer' ? undefined : headId || undefined,
      secondaryHeadId: hasSecondary ? secondaryHeadId : undefined,
      secondaryHeadName: secondaryHeadObj?.name,
      secondaryHeadAmount: hasSecondary ? Number(parsedSecAmt.toFixed(2)) : undefined,
      amount: numAmount,
      paymentMode,
      reference: reference.trim() || undefined,
      partyType: resolvedPartyName ? partyType : undefined,
      ledgerAccountId: type === 'Transfer' ? undefined : ledgerAccountId || undefined,
      partyName: type === 'Transfer' ? undefined : resolvedPartyName,
      narration: narration.trim() || `${type} entry`,
      attachments,
      clearedDate: clearedDate || undefined,
      chequeDate: paymentMode === 'Cheque' ? chequeDate || date : undefined,
      chequeStatus: paymentMode === 'Cheque' ? chequeStatus : undefined,
      reconciled: editingTransaction?.reconciled ?? false,
      status: editingTransaction?.status === 'Draft' ? ('Active' as const) : editingTransaction?.status || ('Active' as const),
    };

    const res = editingTransaction
      ? updateBankTransaction(editingTransaction.id, payload)
      : addBankTransaction(payload);

    if (!res.success) {
      setError(res.message);
      return;
    }
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={editingTransaction ? `Edit Transaction · ${editingTransaction.transactionNo}` : 'Record Bank / Cash Transaction'}
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Type Selector */}
        <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-slate-100">
          {(['Payment', 'Receipt', 'Transfer'] as BankTransactionType[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setType(t);
                setHeadId('');
              }}
              className={`py-2 rounded-lg text-xs font-extrabold transition ${
                type === t
                  ? t === 'Payment'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : t === 'Receipt'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-white/60'
              }`}
            >
              {t === 'Payment' ? 'Payment (Out)' : t === 'Receipt' ? 'Receipt (In)' : 'Transfer (Self)'}
            </button>
          ))}
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
            {error}
          </div>
        )}

        {periodLocked && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Period {date.slice(0, 7)} is locked. Only Owner/Admin can post into a locked period (action will be audited).
          </div>
        )}

        {duplicateWarning && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {duplicateWarning}
          </div>
        )}

        {balanceWarning && (
          <div className="p-3 rounded-xl bg-orange-50 border border-orange-200 text-xs font-semibold text-orange-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {balanceWarning}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Date *</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 bg-white"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Amount (₹) *</label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 bg-white font-bold"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {type === 'Transfer' ? 'From Account *' : 'Bank / Cash Account *'}
            </label>
            <select
              required
              value={bankAccountId}
              onChange={(e) => setBankAccountId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 bg-white"
            >
              <option value="">Select Account</option>
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.code}) — Bal: ₹{(accountBalances[a.id] ?? a.openingBalance).toLocaleString('en-IN')}
                </option>
              ))}
            </select>
          </div>

          {type === 'Transfer' ? (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">To Account *</label>
              <select
                required
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 bg-white"
              >
                <option value="">Select Receiving Account</option>
                {activeAccounts
                  .filter((a) => a.id !== bankAccountId)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.code})
                    </option>
                  ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Transaction Head {filteredHeads.length > 0 && !ledgerAccountId ? '*' : '(Optional)'}
              </label>
              <select
                value={headId}
                onChange={(e) => {
                  setHeadId(e.target.value);
                  if (e.target.value === secondaryHeadId) {
                    setSecondaryHeadId('');
                    setSecondaryHeadAmount('');
                  }
                }}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 bg-white"
              >
                <option value="">
                  {filteredHeads.length > 0 ? `Select Head (${type})` : 'No heads configured (optional)'}
                </option>
                {filteredHeads.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} [{h.group}]
                  </option>
                ))}
              </select>

              {filteredHeads.length > 1 && headId && (
                <div className="mt-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      2nd Head Account (Optional — No Duplication)
                    </label>
                    <select
                      value={secondaryHeadId}
                      onChange={(e) => {
                        const nextSec = e.target.value;
                        setSecondaryHeadId(nextSec);
                        if (!nextSec) {
                          setSecondaryHeadAmount('');
                        } else if (!secondaryHeadAmount && numAmount > 0) {
                          setSecondaryHeadAmount(String(Number((numAmount / 2).toFixed(2))));
                        }
                      }}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                    >
                      <option value="">None (Single Head)</option>
                      {filteredHeads
                        .filter((h) => h.id !== headId)
                        .map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.name} [{h.group}]
                          </option>
                        ))}
                    </select>
                  </div>
                  {secondaryHeadId && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                          Primary Head (₹)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max={numAmount || undefined}
                          value={
                            numAmount > 0
                              ? String(Number(Math.max(0, numAmount - (parseFloat(secondaryHeadAmount) || 0)).toFixed(2)))
                              : '0'
                          }
                          onChange={(e) => {
                            const pAmt = Math.min(numAmount, Math.max(0, parseFloat(e.target.value) || 0));
                            setSecondaryHeadAmount(String(Number((numAmount - pAmt).toFixed(2))));
                          }}
                          className="w-full px-2 py-1 text-xs rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                          2nd Head (₹)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max={numAmount || undefined}
                          value={secondaryHeadAmount}
                          onChange={(e) => setSecondaryHeadAmount(e.target.value)}
                          placeholder="0.00"
                          className="w-full px-2 py-1 text-xs rounded-lg border border-slate-200 bg-white font-semibold"
                        />
                      </div>
                      <p className="col-span-2 text-[10px] text-slate-500">
                        Recorded once in Bank Ledger (₹{numAmount.toLocaleString('en-IN')}); split across both heads without duplicating.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Payment Mode *</label>
            <select
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value as BankPaymentMode)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 bg-white"
            >
              {PAYMENT_MODES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Reference (UTR / Cheque / Voucher No)</label>
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g. UTR123456 / CHQ-0045"
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 bg-white"
            />
          </div>
        </div>

        {/* Cheque extra fields */}
        {paymentMode === 'Cheque' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Cheque Date</label>
              <input
                type="date"
                value={chequeDate || date}
                onChange={(e) => setChequeDate(e.target.value)}
                className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-200 bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Cheque Status</label>
              <select
                value={chequeStatus}
                onChange={(e) => setChequeStatus(e.target.value as ChequeStatus)}
                className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-200 bg-white"
              >
                <option value="Issued">Issued</option>
                <option value="Post-Dated">Post-Dated</option>
                <option value="Cleared">Cleared</option>
                <option value="Bounced">Bounced</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Cleared Date</label>
              <input
                type="date"
                value={clearedDate}
                onChange={(e) => setClearedDate(e.target.value)}
                className="w-full px-3 py-1.5 text-sm rounded-lg border border-slate-200 bg-white"
              />
            </div>
          </div>
        )}

        {/* Connected Account (for Account Wise Ledger) */}
        {type !== 'Transfer' && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-slate-700">
                Connect Account (Account Wise Ledger)
              </label>
              <button
                type="button"
                onClick={() => setShowQuickCreateAcc((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:underline"
              >
                <PlusCircle className="w-3 h-3" /> {showQuickCreateAcc ? 'Cancel' : 'Quick Create Account'}
              </button>
            </div>

            {showQuickCreateAcc && (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={quickAccName}
                  onChange={(e) => setQuickAccName(e.target.value)}
                  placeholder="New account name (e.g. Plant Electricity)"
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!quickAccName.trim()) return;
                    const res = saveLedgerAccount({
                      code: `LA-${String(ledgerAccounts.length + 1).padStart(3, '0')}`,
                      name: quickAccName.trim(),
                      category: 'Other',
                      openingBalance: 0,
                      active: true,
                    });
                    if (res.success && res.account) {
                      setLedgerAccountId(res.account.id);
                      setPartyName(res.account.name);
                      setQuickAccName('');
                      setShowQuickCreateAcc(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700"
                >
                  Create & Connect
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <select
                value={ledgerAccountId}
                onChange={(e) => {
                  const id = e.target.value;
                  setLedgerAccountId(id);
                  const found = ledgerAccounts.find((a) => a.id === id);
                  if (found) setPartyName(found.name);
                }}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 bg-white"
              >
                <option value="">-- Select Connected Account (Optional) --</option>
                {ledgerAccounts
                  .filter((a) => a.active)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.code}) · {a.category}
                    </option>
                  ))}
              </select>

              <input
                type="text"
                value={partyName}
                onChange={(e) => {
                  setPartyName(e.target.value);
                  if (ledgerAccountId) setLedgerAccountId('');
                }}
                placeholder="Or enter account / party name"
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 bg-white"
              />
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Narration *</label>
          <textarea
            rows={2}
            required
            value={narration}
            onChange={(e) => setNarration(e.target.value)}
            placeholder="Describe the transaction..."
            className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 bg-white"
          />
        </div>

        {/* Attachments */}
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">Attachments (Voucher / Slip / Advice)</label>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 cursor-pointer">
              <Paperclip className="w-3.5 h-3.5" /> Attach File
              <input type="file" multiple className="hidden" onChange={handleFileUpload} />
            </label>
            {attachments.map((att) => (
              <span
                key={att.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs"
              >
                {att.name}
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                  className="text-rose-600 hover:text-rose-800"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-xs"
          >
            {editingTransaction ? 'Save Changes' : 'Post Transaction'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
