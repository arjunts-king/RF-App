import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { useData } from '../../context/DataContext';
import { usePerformance, computeExpenseGrandTotal } from '../../context/PerformanceContext';
import { useAuth } from '../../context/AuthContext';
import { PageHeader } from '../common/PageHeader';
import { PerformanceExpenseEntry } from '../../types';
import { formatINR, formatDDMMYYYY, isDateInLockedPeriod } from '../../utils/performanceHelpers';
import {
  EXPORT_EXPENSE_COMPONENTS,
  ExportExpenseFieldKey,
  compareInvoiceNoAsc,
  getExportExpenseValue,
} from './exportExpenseConstants';
import { FileSpreadsheet, Search, Save, CheckCircle2, Lock } from 'lucide-react';

interface ExportExpensesComponentViewProps {
  initialComponent?: ExportExpenseFieldKey;
}

export const ExportExpensesComponentView: React.FC<ExportExpensesComponentViewProps> = ({
  initialComponent = 'eiaExpense',
}) => {
  const { salesInvoices, species, speciesHeads, customers, periodCloseLocks: periodLocks } = useData();
  const { performanceExpenses, upsertExpenseEntry, syncFromInvoices } = usePerformance();
  const { currentUser, permissions } = useAuth();

  const [selectedKey, setSelectedKey] = useState<ExportExpenseFieldKey>(initialComponent);
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, Partial<PerformanceExpenseEntry>>>({});
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    setSelectedKey(initialComponent);
  }, [initialComponent]);

  useEffect(() => {
    syncFromInvoices(salesInvoices, species, speciesHeads, customers);
  }, [salesInvoices, species, speciesHeads, customers, syncFromInvoices]);

  const activeComponent = useMemo(
    () => EXPORT_EXPENSE_COMPONENTS.find((c) => c.key === selectedKey) || EXPORT_EXPENSE_COMPONENTS[0],
    [selectedKey]
  );

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return performanceExpenses
      .filter((e) => {
        if (e.isDeleted || e.isVoided) return false;
        if (!q) return true;
        return (
          e.invoiceNo.toLowerCase().includes(q) ||
          e.customerName.toLowerCase().includes(q) ||
          e.speciesHeadName.toLowerCase().includes(q) ||
          (e.freightProvider || '').toLowerCase().includes(q) ||
          (e.freightContainerNo || '').toLowerCase().includes(q) ||
          (e.freightBlNo || '').toLowerCase().includes(q) ||
          (e.buyerAgentName || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => compareInvoiceNoAsc(a.invoiceNo, b.invoiceNo));
  }, [performanceExpenses, search]);

  const getMergedValue = (entry: PerformanceExpenseEntry, field: keyof PerformanceExpenseEntry) => {
    const d = drafts[entry.id];
    if (d && field in d) return d[field];
    return entry[field];
  };

  const componentTotal = useMemo(
    () =>
      rows.reduce((sum, e) => {
        const val = Number(getMergedValue(e, selectedKey)) || 0;
        return sum + val;
      }, 0),
    [rows, drafts, selectedKey]
  );

  const updateDraft = (id: string, patch: Partial<PerformanceExpenseEntry>) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || {}), ...patch },
    }));
  };

  const dirtyCount = Object.keys(drafts).length;

  const handleSaveAll = () => {
    let saved = 0;
    Object.entries(drafts).forEach(([id, patch]) => {
      const existing = performanceExpenses.find((e) => e.id === id);
      if (!existing) return;
      const locked = Boolean(isDateInLockedPeriod(existing.invoiceDate, periodLocks));
      if (locked && !permissions.isOwnerAdmin) return;

      const updated: PerformanceExpenseEntry = {
        ...existing,
        ...patch,
        freightEnteredTotal:
          patch.freight !== undefined ? Number(patch.freight) || 0 : existing.freightEnteredTotal,
        courierEnteredTotal:
          patch.courier !== undefined ? Number(patch.courier) || 0 : existing.courierEnteredTotal,
      };
      updated.grandTotal = computeExpenseGrandTotal(updated);
      updated.expensesComplete = updated.grandTotal > 0;
      upsertExpenseEntry(updated, currentUser, `Component edit (${activeComponent.label})`);
      saved++;
    });
    setDrafts({});
    if (saved > 0) {
      setSavedMsg(`Saved ${activeComponent.label} updates for ${saved} invoice(s).`);
      setTimeout(() => setSavedMsg(''), 3000);
    }
  };

  const handleExport = () => {
    const headers = activeComponent.hasFreightMeta
      ? ['Inv No.', 'Date', 'Customer', 'Freight Provider', 'Container No.', 'Bill of Lading No.', 'Freight (INR)']
      : activeComponent.hasAgentMeta
      ? ['Inv No.', 'Date', 'Customer', 'Buyer Agent Name', 'Commission (INR)']
      : ['Inv No.', 'Date', 'Customer', 'Species', 'Weight (Kg)', `${activeComponent.label} (INR)`];

    const body = rows.map((e) => {
      const amt = getExportExpenseValue(e, selectedKey);
      if (activeComponent.hasFreightMeta) {
        return [
          e.invoiceNo,
          formatDDMMYYYY(e.invoiceDate),
          e.customerName,
          e.freightProvider || '',
          e.freightContainerNo || '',
          e.freightBlNo || '',
          amt,
        ];
      }
      if (activeComponent.hasAgentMeta) {
        return [
          e.invoiceNo,
          formatDDMMYYYY(e.invoiceDate),
          e.customerName,
          e.buyerAgentName || '',
          amt,
        ];
      }
      return [
        e.invoiceNo,
        formatDDMMYYYY(e.invoiceDate),
        e.customerName,
        e.speciesHeadName,
        e.lineWeightKg,
        amt,
      ];
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([[activeComponent.label], headers, ...body]),
      activeComponent.shortLabel
    );
    XLSX.writeFile(wb, `${activeComponent.shortLabel.replace(/[^a-z0-9]/gi, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Component View · ${activeComponent.label}`}
        subtitle={`${activeComponent.description} (live-synced to Performance Direct Expenses)`}
        badge="Synced with Performance"
        primaryAction={
          dirtyCount > 0
            ? {
                label: `Save ${dirtyCount} Change(s)`,
                icon: Save,
                onClick: handleSaveAll,
              }
            : {
                label: 'Export Excel',
                icon: FileSpreadsheet,
                onClick: handleExport,
              }
        }
        secondaryAction={
          dirtyCount > 0
            ? {
                label: 'Export Excel',
                icon: FileSpreadsheet,
                onClick: handleExport,
              }
            : undefined
        }
      />

      {/* Component Selector Pills */}
      <div className="flex flex-wrap gap-2">
        {EXPORT_EXPENSE_COMPONENTS.map((comp) => {
          const active = comp.key === selectedKey;
          return (
            <button
              key={comp.key}
              onClick={() => {
                setSelectedKey(comp.key);
                setDrafts({});
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition border ${
                active
                  ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                  : 'bg-white/90 text-ink-700 border-gray-200 hover:border-rose-300 hover:text-rose-700'
              }`}
            >
              {comp.label}
            </button>
          );
        })}
      </div>

      {savedMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{savedMsg}</span>
        </div>
      )}

      {/* Search & Total Strip */}
      <div className="glass-surface-thin p-4 rounded-2xl border border-white/80 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-ink-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoice, customer, provider, container, B/L, agent..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 bg-white outline-none focus:border-rose-500"
          />
        </div>
        <div className="px-4 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 font-bold">
          {activeComponent.label} Total: <span className="font-mono ml-1">{formatINR(componentTotal)}</span>
        </div>
      </div>

      {/* Inline Editable Component Table */}
      <div className="glass-surface-regular rounded-2xl border border-white/80 overflow-hidden shadow-xs">
        <div className="overflow-x-auto max-h-[540px]">
          <table className="w-full text-xs border-collapse bg-white">
            <thead className="bg-gray-50 sticky top-0 border-b text-ink-700 font-bold z-10">
              <tr>
                <th className="p-2.5 text-left">Inv No.</th>
                <th className="p-2.5 text-left">Date</th>
                <th className="p-2.5 text-left">Customer</th>
                {activeComponent.hasFreightMeta && (
                  <>
                    <th className="p-2.5 text-left">Freight Provider</th>
                    <th className="p-2.5 text-left">Container No.</th>
                    <th className="p-2.5 text-left">Bill of Lading No.</th>
                  </>
                )}
                {activeComponent.hasAgentMeta && (
                  <th className="p-2.5 text-left">Buyer Agent Name</th>
                )}
                {!activeComponent.hasFreightMeta && !activeComponent.hasAgentMeta && (
                  <>
                    <th className="p-2.5 text-left">Species</th>
                    <th className="p-2.5 text-right">Weight (Kg)</th>
                  </>
                )}
                <th className="p-2.5 text-right">{activeComponent.label} (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((e) => {
                const locked = Boolean(isDateInLockedPeriod(e.invoiceDate, periodLocks));
                const canEdit = !permissions.isViewer && (!locked || permissions.isOwnerAdmin);
                const val = Number(getMergedValue(e, selectedKey)) || 0;
                return (
                  <tr key={e.id} className="hover:bg-rose-50/30">
                    <td className="p-2.5 font-mono font-bold text-rose-800 whitespace-nowrap">
                      {e.invoiceNo}
                      {locked && <Lock className="w-3 h-3 inline ml-1 text-amber-600" />}
                    </td>
                    <td className="p-2.5 whitespace-nowrap text-ink-600">{formatDDMMYYYY(e.invoiceDate)}</td>
                    <td className="p-2.5 max-w-[180px] truncate">{e.customerName}</td>
                    {activeComponent.hasFreightMeta && (
                      <>
                        <td className="p-2">
                          <input
                            type="text"
                            disabled={!canEdit}
                            value={String(getMergedValue(e, 'freightProvider') || '')}
                            onChange={(ev) => updateDraft(e.id, { freightProvider: ev.target.value })}
                            placeholder="Freight provider..."
                            className="w-full min-w-[140px] px-2 py-1 rounded-lg border border-gray-200 bg-white disabled:bg-gray-50"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            disabled={!canEdit}
                            value={String(getMergedValue(e, 'freightContainerNo') || '')}
                            onChange={(ev) => updateDraft(e.id, { freightContainerNo: ev.target.value })}
                            placeholder="Container no..."
                            className="w-full min-w-[120px] px-2 py-1 rounded-lg border border-gray-200 bg-white font-mono disabled:bg-gray-50"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            disabled={!canEdit}
                            value={String(getMergedValue(e, 'freightBlNo') || '')}
                            onChange={(ev) => updateDraft(e.id, { freightBlNo: ev.target.value })}
                            placeholder="B/L no..."
                            className="w-full min-w-[120px] px-2 py-1 rounded-lg border border-gray-200 bg-white font-mono disabled:bg-gray-50"
                          />
                        </td>
                      </>
                    )}
                    {activeComponent.hasAgentMeta && (
                      <td className="p-2">
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={String(getMergedValue(e, 'buyerAgentName') || '')}
                          onChange={(ev) => updateDraft(e.id, { buyerAgentName: ev.target.value })}
                          placeholder="Buyer agent name..."
                          className="w-full min-w-[180px] px-2 py-1 rounded-lg border border-gray-200 bg-white disabled:bg-gray-50"
                        />
                      </td>
                    )}
                    {!activeComponent.hasFreightMeta && !activeComponent.hasAgentMeta && (
                      <>
                        <td className="p-2.5 text-ink-700">{e.speciesHeadName}</td>
                        <td className="p-2.5 text-right font-mono">{e.lineWeightKg.toFixed(2)}</td>
                      </>
                    )}
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        step="0.01"
                        disabled={!canEdit}
                        value={val}
                        onChange={(ev) =>
                          updateDraft(e.id, {
                            [selectedKey]: parseFloat(ev.target.value) || 0,
                          } as Partial<PerformanceExpenseEntry>)
                        }
                        className="w-28 px-2 py-1 text-right rounded-lg border border-gray-200 bg-white font-mono font-bold disabled:bg-gray-50"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
