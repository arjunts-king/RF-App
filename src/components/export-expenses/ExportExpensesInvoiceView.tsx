import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { useData } from '../../context/DataContext';
import { usePerformance, computeExpenseGrandTotal } from '../../context/PerformanceContext';
import { useAuth } from '../../context/AuthContext';
import { PageHeader } from '../common/PageHeader';
import { PaginationControls } from '../common/PaginationControls';
import { Modal } from '../common/Modal';
import { PerformanceExpenseEntry } from '../../types';
import { formatINR, formatDDMMYYYY, isDateInLockedPeriod } from '../../utils/performanceHelpers';
import {
  EXPORT_EXPENSE_COMPONENTS,
  compareInvoiceNoAsc,
  getExportExpenseValue,
} from './exportExpenseConstants';
import {
  FileSpreadsheet,
  Search,
  Edit3,
  Lock,
  CheckCircle2,
  Ship,
  Users,
  Save,
} from 'lucide-react';

export const ExportExpensesInvoiceView: React.FC = () => {
  const { salesInvoices, species, speciesHeads, customers, periodCloseLocks: periodLocks } = useData();
  const {
    performanceExpenses,
    upsertExpenseEntry,
    syncFromInvoices,
  } = usePerformance();
  const { currentUser, permissions } = useAuth();

  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'complete'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [editingEntry, setEditingEntry] = useState<PerformanceExpenseEntry | null>(null);
  const [formState, setFormState] = useState<Partial<PerformanceExpenseEntry>>({});
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    syncFromInvoices(salesInvoices, species, speciesHeads, customers);
  }, [salesInvoices, species, speciesHeads, customers, syncFromInvoices]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return performanceExpenses
      .filter((e) => {
        if (e.isDeleted || e.isVoided) return false;
        if (dateFrom && e.invoiceDate < dateFrom) return false;
        if (dateTo && e.invoiceDate > dateTo) return false;
        if (statusFilter === 'pending' && e.grandTotal > 0) return false;
        if (statusFilter === 'complete' && e.grandTotal <= 0) return false;
        if (q) {
          const hit =
            e.invoiceNo.toLowerCase().includes(q) ||
            e.customerName.toLowerCase().includes(q) ||
            e.speciesHeadName.toLowerCase().includes(q) ||
            (e.freightProvider || '').toLowerCase().includes(q) ||
            (e.freightContainerNo || '').toLowerCase().includes(q) ||
            (e.freightBlNo || '').toLowerCase().includes(q) ||
            (e.buyerAgentName || '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => compareInvoiceNoAsc(a.invoiceNo, b.invoiceNo));
  }, [performanceExpenses, search, dateFrom, dateTo, statusFilter]);

  const paginated = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, currentPage, pageSize]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, dateFrom, dateTo, statusFilter]);

  const totals = useMemo(() => {
    const map: Record<string, number> = { grandTotal: 0 };
    EXPORT_EXPENSE_COMPONENTS.forEach((c) => {
      map[c.key] = 0;
    });
    filtered.forEach((e) => {
      EXPORT_EXPENSE_COMPONENTS.forEach((c) => {
        map[c.key] += getExportExpenseValue(e, c.key);
      });
      map.grandTotal += e.grandTotal || 0;
    });
    return map;
  }, [filtered]);

  const openEditor = (entry: PerformanceExpenseEntry) => {
    setEditingEntry(entry);
    setFormState({
      eiaExpense: entry.eiaExpense || 0,
      cartonExpense: entry.cartonExpense || 0,
      cover: entry.cover || 0,
      freight: entry.freight || 0,
      freightProvider: entry.freightProvider || '',
      freightContainerNo: entry.freightContainerNo || '',
      freightBlNo: entry.freightBlNo || '',
      courier: entry.courier || 0,
      freezingCharge: entry.freezingCharge || 0,
      commissionBuyerAgent: entry.commissionBuyerAgent || 0,
      buyerAgentName: entry.buyerAgentName || '',
      cnfChargesJeby: entry.cnfChargesJeby || 0,
      containerLoadingExpense: entry.containerLoadingExpense || 0,
      containerBata: entry.containerBata || 0,
      otherExpense: entry.otherExpense || 0,
    });
  };

  const liveFormTotal = useMemo(() => {
    if (!editingEntry) return 0;
    return computeExpenseGrandTotal({
      ...editingEntry,
      ...formState,
    });
  }, [editingEntry, formState]);

  const handleSaveModal = () => {
    if (!editingEntry) return;
    const locked = Boolean(isDateInLockedPeriod(editingEntry.invoiceDate, periodLocks));
    if (locked && !permissions.isOwnerAdmin) return;

    const updated: PerformanceExpenseEntry = {
      ...editingEntry,
      eiaExpense: Number(formState.eiaExpense) || 0,
      cartonExpense: Number(formState.cartonExpense) || 0,
      cover: Number(formState.cover) || 0,
      freight: Number(formState.freight) || 0,
      freightEnteredTotal: Number(formState.freight) || 0,
      freightProvider: String(formState.freightProvider || '').trim(),
      freightContainerNo: String(formState.freightContainerNo || '').trim(),
      freightBlNo: String(formState.freightBlNo || '').trim(),
      courier: Number(formState.courier) || 0,
      courierEnteredTotal: Number(formState.courier) || 0,
      freezingCharge: Number(formState.freezingCharge) || 0,
      commissionBuyerAgent: Number(formState.commissionBuyerAgent) || 0,
      buyerAgentName: String(formState.buyerAgentName || '').trim(),
      cnfChargesJeby: Number(formState.cnfChargesJeby) || 0,
      containerLoadingExpense: Number(formState.containerLoadingExpense) || 0,
      containerBata: Number(formState.containerBata) || 0,
      otherExpense: Number(formState.otherExpense) || 0,
    };
    updated.grandTotal = computeExpenseGrandTotal(updated);
    updated.expensesComplete = updated.grandTotal > 0;

    upsertExpenseEntry(updated, currentUser, 'Updated via Export Expenses module');
    setSavedNotice(`Saved export expenses for ${editingEntry.invoiceNo}`);
    setEditingEntry(null);
    setTimeout(() => setSavedNotice(''), 3000);
  };

  const handleExportExcel = () => {
    const aoa: (string | number)[][] = [
      ['Export Expenses - Invoice Wise Statement'],
      [
        'Inv No.',
        'Inv Date',
        'Customer',
        'Species',
        'Weight (Kg)',
        'EIA Expenses',
        'Carton',
        'Cover',
        'Freight',
        'Freight Provider',
        'Container No.',
        'Bill of Lading No.',
        'Courier',
        'Freezing Charge',
        'Commission (Buyer Agent)',
        'Buyer Agent Name',
        'C&F Charges (Jeby)',
        'Container Loading Expense',
        'Container Bata',
        'Other Expense',
        'Grand Total',
      ],
      ...filtered.map((e) => [
        e.invoiceNo,
        formatDDMMYYYY(e.invoiceDate),
        e.customerName,
        e.speciesHeadName,
        e.lineWeightKg,
        e.eiaExpense || 0,
        e.cartonExpense || 0,
        e.cover || 0,
        e.freight || 0,
        e.freightProvider || '',
        e.freightContainerNo || '',
        e.freightBlNo || '',
        e.courier || 0,
        e.freezingCharge || 0,
        e.commissionBuyerAgent || 0,
        e.buyerAgentName || '',
        e.cnfChargesJeby || 0,
        e.containerLoadingExpense || 0,
        e.containerBata || 0,
        e.otherExpense || 0,
        e.grandTotal || 0,
      ]),
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Export Expenses');
    XLSX.writeFile(wb, `Export_Expenses_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Invoice-Wise Export Expenses"
        subtitle="Enter and edit all export expense heads, Freight Provider / Container / B/L, and Buyer Agent per invoice (live-synced to Performance Direct Expenses)"
        badge="Synced with Performance"
        primaryAction={{
          label: 'Export Excel',
          icon: FileSpreadsheet,
          onClick: handleExportExcel,
        }}
      />

      {savedNotice && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="glass-surface-thin p-4 rounded-2xl border border-white/80 flex flex-wrap items-center gap-3 text-xs">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-ink-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoice, customer, freight provider, container, B/L, buyer agent..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 bg-white outline-none focus:border-rose-500"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-ink-500 font-semibold">From:</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-ink-500 font-semibold">To:</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'pending' | 'complete')}
          className="px-3 py-2 rounded-xl border border-gray-200 bg-white font-semibold"
        >
          <option value="all">All Invoices ({filtered.length})</option>
          <option value="pending">Pending Expenses</option>
          <option value="complete">Completed</option>
        </select>
      </div>

      {/* Invoice Table */}
      <div className="glass-surface-regular rounded-2xl border border-white/80 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-gray-50/90 border-b text-ink-700 font-bold whitespace-nowrap">
              <tr>
                <th className="p-2.5 text-left sticky left-0 bg-gray-50/95 z-10">Inv No.</th>
                <th className="p-2.5 text-left">Date</th>
                <th className="p-2.5 text-left">Customer</th>
                <th className="p-2.5 text-right">EIA</th>
                <th className="p-2.5 text-right">Carton</th>
                <th className="p-2.5 text-right">Cover</th>
                <th className="p-2.5 text-right">Freight</th>
                <th className="p-2.5 text-left">Freight Provider / Cont. / B/L</th>
                <th className="p-2.5 text-right">Courier</th>
                <th className="p-2.5 text-right">Freezing</th>
                <th className="p-2.5 text-right">Comm. (Agent)</th>
                <th className="p-2.5 text-left">Buyer Agent</th>
                <th className="p-2.5 text-right">C&amp;F (Jeby)</th>
                <th className="p-2.5 text-right">Cont. Loading</th>
                <th className="p-2.5 text-right">Cont. Bata</th>
                <th className="p-2.5 text-right">Other</th>
                <th className="p-2.5 text-right">Grand Total</th>
                <th className="p-2.5 text-center">Action</th>
              </tr>
              <tr className="bg-rose-50/70 border-b text-rose-900 font-extrabold">
                <td className="p-2.5 sticky left-0 bg-rose-50/95 z-10" colSpan={3}>
                  Totals ({filtered.length} invoices)
                </td>
                <td className="p-2.5 text-right">{formatINR(totals.eiaExpense)}</td>
                <td className="p-2.5 text-right">{formatINR(totals.cartonExpense)}</td>
                <td className="p-2.5 text-right">{formatINR(totals.cover)}</td>
                <td className="p-2.5 text-right">{formatINR(totals.freight)}</td>
                <td className="p-2.5 text-left text-[10px] text-ink-500">—</td>
                <td className="p-2.5 text-right">{formatINR(totals.courier)}</td>
                <td className="p-2.5 text-right">{formatINR(totals.freezingCharge)}</td>
                <td className="p-2.5 text-right">{formatINR(totals.commissionBuyerAgent)}</td>
                <td className="p-2.5 text-left text-[10px] text-ink-500">—</td>
                <td className="p-2.5 text-right">{formatINR(totals.cnfChargesJeby)}</td>
                <td className="p-2.5 text-right">{formatINR(totals.containerLoadingExpense)}</td>
                <td className="p-2.5 text-right">{formatINR(totals.containerBata)}</td>
                <td className="p-2.5 text-right">{formatINR(totals.otherExpense)}</td>
                <td className="p-2.5 text-right">{formatINR(totals.grandTotal)}</td>
                <td className="p-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y bg-white">
              {paginated.length === 0 ? (
                <tr>
                  <td colSpan={18} className="p-10 text-center text-ink-400">
                    No export invoices match the selected filters.
                  </td>
                </tr>
              ) : (
                paginated.map((e) => {
                  const locked = Boolean(isDateInLockedPeriod(e.invoiceDate, periodLocks));
                  const canEdit = !permissions.isViewer && (!locked || permissions.isOwnerAdmin);
                  return (
                    <tr
                      key={e.id}
                      onClick={() => canEdit && openEditor(e)}
                      className="hover:bg-rose-50/40 cursor-pointer transition whitespace-nowrap"
                    >
                      <td className="p-2.5 font-mono font-bold text-rose-800 sticky left-0 bg-white z-10">
                        {e.invoiceNo}
                      </td>
                      <td className="p-2.5 text-ink-600">{formatDDMMYYYY(e.invoiceDate)}</td>
                      <td className="p-2.5 max-w-[180px] truncate" title={e.customerName}>
                        {e.customerName}
                      </td>
                      <td className="p-2.5 text-right">{e.eiaExpense ? formatINR(e.eiaExpense) : '—'}</td>
                      <td className="p-2.5 text-right">{e.cartonExpense ? formatINR(e.cartonExpense) : '—'}</td>
                      <td className="p-2.5 text-right">{e.cover ? formatINR(e.cover) : '—'}</td>
                      <td className="p-2.5 text-right font-semibold">{e.freight ? formatINR(e.freight) : '—'}</td>
                      <td className="p-2.5 text-[11px] text-ink-600 max-w-[200px] truncate">
                        {[e.freightProvider, e.freightContainerNo, e.freightBlNo].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="p-2.5 text-right">{e.courier ? formatINR(e.courier) : '—'}</td>
                      <td className="p-2.5 text-right">{e.freezingCharge ? formatINR(e.freezingCharge) : '—'}</td>
                      <td className="p-2.5 text-right font-semibold">
                        {e.commissionBuyerAgent ? formatINR(e.commissionBuyerAgent) : '—'}
                      </td>
                      <td className="p-2.5 text-[11px] text-ink-600">{e.buyerAgentName || '—'}</td>
                      <td className="p-2.5 text-right">{e.cnfChargesJeby ? formatINR(e.cnfChargesJeby) : '—'}</td>
                      <td className="p-2.5 text-right">
                        {e.containerLoadingExpense ? formatINR(e.containerLoadingExpense) : '—'}
                      </td>
                      <td className="p-2.5 text-right">{e.containerBata ? formatINR(e.containerBata) : '—'}</td>
                      <td className="p-2.5 text-right">{e.otherExpense ? formatINR(e.otherExpense) : '—'}</td>
                      <td className="p-2.5 text-right font-bold text-ink-900">{formatINR(e.grandTotal)}</td>
                      <td className="p-2.5 text-center" onClick={(ev) => ev.stopPropagation()}>
                        {canEdit ? (
                          <button
                            onClick={() => openEditor(e)}
                            className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit
                          </button>
                        ) : (
                          <span className="text-amber-700 inline-flex items-center gap-1">
                            <Lock className="w-3 h-3" />
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <PaginationControls
          currentPage={currentPage}
          pageSize={pageSize}
          totalItems={filtered.length}
          onPageChange={setCurrentPage}
          onPageSizeChange={(s) => {
            setPageSize(s);
            setCurrentPage(1);
          }}
        />
      </div>

      {/* Invoice Export Expenses Edit Modal */}
      {editingEntry && (
        <Modal
          isOpen={!!editingEntry}
          onClose={() => setEditingEntry(null)}
          title={`Export Expenses · ${editingEntry.invoiceNo}`}
          maxWidth="max-w-3xl"
        >
          <div className="space-y-5 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-ink-900">{editingEntry.customerName}</div>
                <div className="text-ink-500">
                  Date: {formatDDMMYYYY(editingEntry.invoiceDate)} · Species: {editingEntry.speciesHeadName} ·{' '}
                  {editingEntry.lineWeightKg.toFixed(2)} Kg
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] uppercase font-bold text-ink-400">Grand Total</div>
                <div className="text-lg font-black font-mono text-rose-700">{formatINR(liveFormTotal)}</div>
              </div>
            </div>

            {/* Freight Section with Provider, Container No., B/L No. */}
            <div className="p-4 rounded-xl bg-sky-50/50 border border-sky-200 space-y-3">
              <div className="flex items-center gap-2 text-sky-900 font-bold text-xs">
                <Ship className="w-4 h-4" />
                <span>Freight Expenses &amp; Shipment Details</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-ink-700 mb-1">Freight Amount (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={formState.freight ?? 0}
                    onChange={(e) => setFormState({ ...formState, freight: parseFloat(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-ink-700 mb-1">Freight Provider Name</label>
                  <input
                    type="text"
                    value={formState.freightProvider || ''}
                    onChange={(e) => setFormState({ ...formState, freightProvider: e.target.value })}
                    placeholder="Shipping line / Forwarder"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-ink-700 mb-1">Container No.</label>
                  <input
                    type="text"
                    value={formState.freightContainerNo || ''}
                    onChange={(e) => setFormState({ ...formState, freightContainerNo: e.target.value })}
                    placeholder="e.g. MSCU1234567"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-ink-700 mb-1">Bill of Lading No.</label>
                  <input
                    type="text"
                    value={formState.freightBlNo || ''}
                    onChange={(e) => setFormState({ ...formState, freightBlNo: e.target.value })}
                    placeholder="B/L Number"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white font-mono"
                  />
                </div>
              </div>
            </div>

            {/* Commission (Buyer Agent) Section */}
            <div className="p-4 rounded-xl bg-amber-50/50 border border-amber-200 space-y-3">
              <div className="flex items-center gap-2 text-amber-900 font-bold text-xs">
                <Users className="w-4 h-4" />
                <span>Commission (Buyer Agent)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-ink-700 mb-1">Commission Amount (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={formState.commissionBuyerAgent ?? 0}
                    onChange={(e) =>
                      setFormState({ ...formState, commissionBuyerAgent: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-ink-700 mb-1">Buyer Agent Name</label>
                  <input
                    type="text"
                    value={formState.buyerAgentName || ''}
                    onChange={(e) => setFormState({ ...formState, buyerAgentName: e.target.value })}
                    placeholder="Name of Buyer Agent"
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white"
                  />
                </div>
              </div>
            </div>

            {/* Remaining Expense Heads */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {EXPORT_EXPENSE_COMPONENTS.filter(
                (c) => c.key !== 'freight' && c.key !== 'commissionBuyerAgent'
              ).map((comp) => (
                <div key={comp.key}>
                  <label className="block font-bold text-ink-700 mb-1">{comp.label} (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={Number((formState as Record<string, unknown>)[comp.key]) || 0}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        [comp.key]: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 bg-white font-semibold"
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <button
                onClick={() => setEditingEntry(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 font-bold text-ink-600 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveModal}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1.5"
              >
                <Save className="w-4 h-4" />
                Save Invoice Expenses
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
