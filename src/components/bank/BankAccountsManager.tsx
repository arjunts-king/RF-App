import React, { useState } from 'react';
import { useBank } from '../../context/BankContext';
import { useAuth } from '../../context/AuthContext';
import { BankAccount } from '../../types';
import { maskAccountNumber } from '../../utils/bankCalculations';
import { Modal } from '../common/Modal';
import { CreditCard, PlusCircle, Edit2, Power, Trash2, Eye, EyeOff } from 'lucide-react';

export const BankAccountsManager: React.FC = () => {
  const {
    bankAccounts,
    accountBalances,
    saveBankAccount,
    removeOrDeactivateBankAccount,
    toggleBankAccountStatus,
  } = useBank();
  const { permissions } = useAuth();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<BankAccount | null>(null);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');

  // Form state
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [bank, setBank] = useState('');
  const [branch, setBranch] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [accountCategory, setAccountCategory] = useState<'Savings' | 'Current' | 'Overdraft' | 'Cash Credit' | 'Cash'>('Current');
  const [currency, setCurrency] = useState('INR');
  const [overdraftLimit, setOverdraftLimit] = useState('0');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [openingBalanceDate, setOpeningBalanceDate] = useState('');
  const [lowBalanceThreshold, setLowBalanceThreshold] = useState('0');
  const [active, setActive] = useState(true);

  const openAdd = () => {
    setEditingAcc(null);
    setError('');
    setCode(`ACC-${String(bankAccounts.length + 1).padStart(3, '0')}`);
    setName('');
    setBank('');
    setBranch('');
    setAccountNumber('');
    setIfsc('');
    setAccountCategory('Current');
    setCurrency('INR');
    setOverdraftLimit('0');
    setOpeningBalance('0');
    setOpeningBalanceDate('');
    setLowBalanceThreshold('0');
    setActive(true);
    setIsModalOpen(true);
  };

  const openEdit = (acc: BankAccount) => {
    setEditingAcc(acc);
    setError('');
    setCode(acc.code);
    setName(acc.name);
    setBank(acc.bank);
    setBranch(acc.branch || '');
    setAccountNumber(acc.accountNumber || '');
    setIfsc(acc.ifsc || '');
    setAccountCategory(
      acc.bankAccountCategory || (acc.accountType === 'Cash Float' ? 'Cash' : acc.accountType)
    );
    setCurrency(acc.currency || 'INR');
    setOverdraftLimit(String(acc.overdraftLimit ?? 0));
    setOpeningBalance(String(acc.openingBalance ?? 0));
    setOpeningBalanceDate(acc.openingBalanceDate || '');
    setLowBalanceThreshold(String(acc.lowBalanceThreshold ?? 0));
    setActive(acc.active);
    setIsModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const mappedAccountType: BankAccount['accountType'] =
      accountCategory === 'Cash'
        ? 'Cash Float'
        : accountCategory === 'Savings'
        ? 'Savings'
        : 'Current';

    const res = saveBankAccount(
      {
        code: code.trim(),
        name: name.trim(),
        bank: bank.trim() || (accountCategory === 'Cash' ? 'Cash-in-Hand' : ''),
        branch: branch.trim() || undefined,
        accountNumber: accountNumber.trim() || undefined,
        ifsc: ifsc.trim().toUpperCase() || undefined,
        accountType: mappedAccountType,
        bankAccountCategory: accountCategory,
        currency: currency.trim() || 'INR',
        overdraftLimit: parseFloat(overdraftLimit) || 0,
        openingBalance: parseFloat(openingBalance) || 0,
        openingBalanceDate: openingBalanceDate || undefined,
        lowBalanceThreshold: parseFloat(lowBalanceThreshold) || 0,
        active,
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
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white/70 backdrop-blur-md p-5 rounded-2xl border border-white/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-xl bg-rose-600 text-white shadow-2xs">
              <CreditCard className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-black text-ink-900 tracking-tight">Bank & Cash Accounts Master</h1>
          </div>
          <p className="text-xs text-ink-500 font-medium mt-1">
            Shared with Purchase module&apos;s &quot;Paid From Account&quot; — Cash accounts are treated identically to bank accounts
          </p>
        </div>

        {permissions.canManageBankAccounts && (
          <button
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-xs"
          >
            <PlusCircle className="w-3.5 h-3.5" /> Add Bank Account
          </button>
        )}
      </div>

      <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-200">
              <tr>
                <th className="py-3 px-3 text-left">Code</th>
                <th className="py-3 px-3 text-left">Account Name</th>
                <th className="py-3 px-3 text-left">Bank / Branch</th>
                <th className="py-3 px-3 text-left">Account No / IFSC</th>
                <th className="py-3 px-3 text-left">Type</th>
                <th className="py-3 px-3 text-right">Opening Bal</th>
                <th className="py-3 px-3 text-right">OD Limit</th>
                <th className="py-3 px-3 text-right">Current Balance</th>
                <th className="py-3 px-3 text-center">Status</th>
                {permissions.canManageBankAccounts && <th className="py-3 px-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bankAccounts.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-400">
                    No bank or cash accounts yet. Click &quot;Add Bank Account&quot; to create one.
                  </td>
                </tr>
              ) : (
                bankAccounts.map((acc) => {
                  const bal = accountBalances[acc.id] ?? acc.openingBalance;
                  const revealed = revealedIds[acc.id];
                  return (
                    <tr key={acc.id} className={!acc.active ? 'opacity-55 bg-slate-50/50' : ''}>
                      <td className="py-2.5 px-3 font-bold text-slate-800">{acc.code}</td>
                      <td className="py-2.5 px-3 font-bold text-slate-900">{acc.name}</td>
                      <td className="py-2.5 px-3 text-slate-600">
                        {acc.bank}
                        {acc.branch ? ` · ${acc.branch}` : ''}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 font-mono">
                        <div className="flex items-center gap-1.5">
                          <span>{revealed ? acc.accountNumber || 'Not set' : maskAccountNumber(acc.accountNumber)}</span>
                          {acc.accountNumber && permissions.canManageBankAccounts && (
                            <button
                              onClick={() => setRevealedIds((p) => ({ ...p, [acc.id]: !p[acc.id] }))}
                              className="text-slate-400 hover:text-slate-700"
                              title={revealed ? 'Mask' : 'Reveal'}
                            >
                              {revealed ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                            </button>
                          )}
                        </div>
                        {acc.ifsc && <div className="text-[10px] text-slate-400">IFSC: {acc.ifsc}</div>}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                          {acc.bankAccountCategory || (acc.accountType === 'Cash Float' ? 'Cash' : acc.accountType)} ({acc.currency || 'INR'})
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        ₹{(acc.openingBalance || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-500">
                        ₹{(acc.overdraftLimit || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-extrabold ${
                          bal < 0 ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        ₹{bal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            acc.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {acc.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      {permissions.canManageBankAccounts && (
                        <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                          <button
                            onClick={() => openEdit(acc)}
                            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
                            title="Edit"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => toggleBankAccountStatus(acc.id)}
                            className="p-1.5 rounded-lg hover:bg-amber-50 text-amber-600"
                            title={acc.active ? 'Deactivate' : 'Activate'}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => removeOrDeactivateBankAccount(acc.id)}
                            className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600"
                            title="Delete (deactivates if account has transactions)"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingAcc ? `Edit Account · ${editingAcc.code}` : 'Add Bank / Cash Account'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {error && <div className="p-3 rounded-xl bg-rose-50 text-xs font-bold text-rose-700">{error}</div>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Account Code *</label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Account Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. HDFC Current A/c"
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Account Type *</label>
              <select
                value={accountCategory}
                onChange={(e) => setAccountCategory(e.target.value as any)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              >
                <option value="Current">Current</option>
                <option value="Savings">Savings</option>
                <option value="Overdraft">Overdraft</option>
                <option value="Cash Credit">Cash Credit</option>
                <option value="Cash">Cash</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Bank Name *</label>
              <input
                type="text"
                required={accountCategory !== 'Cash'}
                value={bank}
                onChange={(e) => setBank(e.target.value)}
                placeholder={accountCategory === 'Cash' ? 'Cash-in-Hand' : 'e.g. HDFC Bank'}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Branch</label>
              <input
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Account Number (Masked in UI)</label>
              <input
                type="text"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">IFSC Code</label>
              <input
                type="text"
                value={ifsc}
                onChange={(e) => setIfsc(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 uppercase font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Currency</label>
              <input
                type="text"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Opening Balance (₹)</label>
              <input
                type="number"
                step="0.01"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Opening Balance Date</label>
              <input
                type="date"
                value={openingBalanceDate}
                onChange={(e) => setOpeningBalanceDate(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Overdraft Limit (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={overdraftLimit}
                onChange={(e) => setOverdraftLimit(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Low Balance Alert Threshold (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={lowBalanceThreshold}
                onChange={(e) => setLowBalanceThreshold(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Active Account
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-rose-600 text-white text-xs font-extrabold hover:bg-rose-700"
            >
              Save Account
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
