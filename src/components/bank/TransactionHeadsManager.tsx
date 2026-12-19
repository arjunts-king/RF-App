import React, { useMemo, useState } from 'react';
import { useBank } from '../../context/BankContext';
import { useAuth } from '../../context/AuthContext';
import { TransactionHead, TransactionHeadGroup, TransactionHeadNature } from '../../types';
import { TRANSACTION_HEAD_GROUPS } from '../../utils/bankCalculations';
import { Modal } from '../common/Modal';
import { Database, PlusCircle, Edit2, Power, Trash2, FileSpreadsheet } from 'lucide-react';
import { BankNavTab } from './BankSidebar';

export const TransactionHeadsManager: React.FC<{ onNavigateTab?: (tab: BankNavTab) => void }> = ({
  onNavigateTab,
}) => {
  const {
    transactionHeads,
    saveTransactionHead,
    removeOrDeactivateTransactionHead,
    toggleTransactionHeadActive,
  } = useBank();
  const { permissions } = useAuth();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingHead, setEditingHead] = useState<TransactionHead | null>(null);
  const [error, setError] = useState('');

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [group, setGroup] = useState<TransactionHeadGroup>('Operating Expenses');
  const [nature, setNature] = useState<TransactionHeadNature>('Payment');
  const [active, setActive] = useState(true);
  const [notes, setNotes] = useState('');

  const availableGroups = useMemo(() => {
    const set = new Set<string>(TRANSACTION_HEAD_GROUPS);
    transactionHeads.forEach((h) => {
      if (h.group) set.add(h.group);
    });
    return Array.from(set).sort();
  }, [transactionHeads]);

  const openAdd = () => {
    setEditingHead(null);
    setError('');
    setCode(`HEAD-${String(transactionHeads.length + 1).padStart(3, '0')}`);
    setName('');
    setGroup('Operating Expenses');
    setNature('Payment');
    setActive(true);
    setNotes('');
    setIsModalOpen(true);
  };

  const openEdit = (head: TransactionHead) => {
    setEditingHead(head);
    setError('');
    setCode(head.code);
    setName(head.name);
    setGroup(head.group);
    setNature(head.nature);
    setActive(head.active);
    setNotes(head.notes || '');
    setIsModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = saveTransactionHead(
      {
        code: code.trim(),
        name: name.trim(),
        group: (group.trim() || 'Operating Expenses') as TransactionHeadGroup,
        nature,
        active,
        notes: notes.trim() || undefined,
        isSystem: editingHead?.isSystem,
      },
      editingHead?.id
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
              <Database className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-black text-ink-900 tracking-tight">Transaction Heads Master</h1>
          </div>
          <p className="text-xs text-ink-500 font-medium mt-1">
            Structured chart of accounts for every Payment & Receipt; heads with transactions are deactivated rather than deleted
          </p>
        </div>

        {permissions.canManageTransactionHeads && (
          <div className="flex flex-wrap items-center gap-2">
            {onNavigateTab && (
              <button
                onClick={() => onNavigateTab('bank-import')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Import Heads (Excel / CSV)
              </button>
            )}
            <button
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-xs"
            >
              <PlusCircle className="w-3.5 h-3.5" /> Add Transaction Head
            </button>
          </div>
        )}
      </div>

      <div className="bg-white/80 backdrop-blur-md rounded-2xl border border-white/90 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase font-bold border-b border-slate-200">
              <tr>
                <th className="py-3 px-3 text-left">Code</th>
                <th className="py-3 px-3 text-left">Head Name</th>
                <th className="py-3 px-3 text-left">Group</th>
                <th className="py-3 px-3 text-left">Nature</th>
                <th className="py-3 px-3 text-left">Notes</th>
                <th className="py-3 px-3 text-center">Status</th>
                {permissions.canManageTransactionHeads && <th className="py-3 px-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transactionHeads.map((h) => (
                <tr key={h.id} className={!h.active ? 'opacity-55 bg-slate-50/50' : ''}>
                  <td className="py-2.5 px-3 font-bold text-slate-800">{h.code}</td>
                  <td className="py-2.5 px-3 font-bold text-slate-900">
                    {h.name}
                    {h.isSystem && (
                      <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 font-bold">
                        Auto-Post
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-slate-700">
                    {permissions.canManageTransactionHeads ? (
                      <input
                        type="text"
                        list="head-group-options"
                        defaultValue={h.group}
                        onBlur={(e) => {
                          const nextGroup = e.target.value.trim();
                          if (nextGroup && nextGroup !== h.group) {
                            saveTransactionHead(
                              {
                                code: h.code,
                                name: h.name,
                                group: nextGroup as TransactionHeadGroup,
                                nature: h.nature,
                                active: h.active,
                                notes: h.notes,
                                isSystem: h.isSystem,
                              },
                              h.id
                            );
                          }
                        }}
                        className="px-2 py-1 text-xs rounded-lg border border-transparent hover:border-slate-200 focus:border-rose-400 bg-transparent focus:bg-white outline-none w-44"
                        title="Click to edit group"
                      />
                    ) : (
                      h.group
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        h.nature === 'Receipt'
                          ? 'bg-emerald-100 text-emerald-800'
                          : h.nature === 'Payment'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-indigo-100 text-indigo-800'
                      }`}
                    >
                      {h.nature}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-slate-500 max-w-[260px] truncate">{h.notes || '—'}</td>
                  <td className="py-2.5 px-3 text-center">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        h.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {h.active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  {permissions.canManageTransactionHeads && (
                    <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                      <button
                        onClick={() => openEdit(h)}
                        className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
                        title="Edit"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => toggleTransactionHeadActive(h.id)}
                        className="p-1.5 rounded-lg hover:bg-amber-50 text-amber-600"
                        title={h.active ? 'Deactivate' : 'Activate'}
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>
                      {!h.isSystem && (
                        <button
                          onClick={() => removeOrDeactivateTransactionHead(h.id)}
                          className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600"
                          title="Delete (deactivates if used in transactions)"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingHead ? `Edit Head · ${editingHead.code}` : 'Add Transaction Head'}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {error && <div className="p-3 rounded-xl bg-rose-50 text-xs font-bold text-rose-700">{error}</div>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Head Code *</label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Head Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Group *</label>
              <input
                type="text"
                required
                list="head-group-options"
                value={group}
                onChange={(e) => setGroup(e.target.value as TransactionHeadGroup)}
                placeholder="Select or type custom group"
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              />
              <datalist id="head-group-options">
                {availableGroups.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Nature *</label>
              <select
                value={nature}
                onChange={(e) => setNature(e.target.value as TransactionHeadNature)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
              >
                <option value="Payment">Payment</option>
                <option value="Receipt">Receipt</option>
                <option value="Both">Both</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Active Head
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
              Save Head
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
