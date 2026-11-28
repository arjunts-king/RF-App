import React, { useState, useMemo } from 'react';
import { useData } from '../../context/DataContext';
import { useFinancialYear } from '../../context/FinancialYearContext';
import { useToast } from '../../context/ToastContext';
import { PageHeader } from '../common/PageHeader';
import { extractInvoiceNumericValue, formatKg } from '../../utils/calculations';
import {
  Boxes,
  Search,
  RotateCcw,
  Save,
  ChevronDown,
  ChevronRight,
  Calendar,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';

interface DraftCartonState {
  totalCartons: number;
  lineCartons?: Record<string, number>;
}

export const CartonCorrectionWorkbench: React.FC = () => {
  const { salesInvoices, customers, bulkUpdateSalesInvoiceCartons } = useData();
  const { activeFinancialYear, setActiveFinancialYear } = useFinancialYear();
  const { showToast } = useToast();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'modified' | 'missing'>('all');
  const [drafts, setDrafts] = useState<Record<string, DraftCartonState>>({});
  const [expandedInvoiceIds, setExpandedInvoiceIds] = useState<Record<string, boolean>>({});

  const customerMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const activeInvoices = useMemo(
    () =>
      salesInvoices
        .filter((inv) => !inv.isVoided)
        .sort((a, b) => extractInvoiceNumericValue(a.invoiceNo) - extractInvoiceNumericValue(b.invoiceNo)),
    [salesInvoices]
  );

  const getEffectiveTotalCartons = (invId: string): number => {
    const draft = drafts[invId];
    if (draft !== undefined) return draft.totalCartons;
    const inv = activeInvoices.find((i) => i.id === invId);
    return Number(inv?.totalCartons) || 0;
  };

  const getEffectiveLineCartons = (invId: string, lineId: string, fallback: number): number => {
    const draft = drafts[invId];
    if (draft?.lineCartons && draft.lineCartons[lineId] !== undefined) {
      return draft.lineCartons[lineId];
    }
    return Number(fallback) || 0;
  };

  const isRowModified = (invId: string): boolean => {
    const inv = activeInvoices.find((i) => i.id === invId);
    const draft = drafts[invId];
    if (!inv || !draft) return false;
    if (draft.totalCartons !== (Number(inv.totalCartons) || 0)) return true;
    if (draft.lineCartons) {
      return (inv.lineItems || []).some(
        (l) => draft.lineCartons![l.id] !== undefined && draft.lineCartons![l.id] !== (Number(l.cartonsCount) || 0)
      );
    }
    return false;
  };

  const handleInvoiceTotalChange = (invId: string, rawVal: string) => {
    const parsed = Math.max(0, Math.round(Number(rawVal) || 0));
    setDrafts((prev) => ({
      ...prev,
      [invId]: {
        totalCartons: parsed
      }
    }));
  };

  const handleLineCartonChange = (invId: string, lineId: string, rawVal: string) => {
    const inv = activeInvoices.find((i) => i.id === invId);
    if (!inv) return;
    const parsed = Math.max(0, Math.round(Number(rawVal) || 0));

    setDrafts((prev) => {
      const existingLineMap: Record<string, number> = {};
      (inv.lineItems || []).forEach((l) => {
        existingLineMap[l.id] =
          prev[invId]?.lineCartons?.[l.id] !== undefined
            ? prev[invId].lineCartons![l.id]
            : Number(l.cartonsCount) || 0;
      });
      existingLineMap[lineId] = parsed;
      const summedTotal = Object.values(existingLineMap).reduce((s, c) => s + c, 0);
      return {
        ...prev,
        [invId]: {
          totalCartons: summedTotal,
          lineCartons: existingLineMap
        }
      };
    });
  };

  const handleResetRow = (invId: string) => {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[invId];
      return next;
    });
  };

  const handleResetAll = () => {
    setDrafts({});
    showToast('Discarded unsaved carton edits.', 'info');
  };

  const toggleExpand = (invId: string) => {
    setExpandedInvoiceIds((prev) => ({ ...prev, [invId]: !prev[invId] }));
  };

  const modifiedInvoices = useMemo(
    () => activeInvoices.filter((inv) => isRowModified(inv.id)),
    [activeInvoices, drafts]
  );

  const missingCartonsCount = useMemo(
    () => activeInvoices.filter((inv) => getEffectiveTotalCartons(inv.id) <= 0).length,
    [activeInvoices, drafts]
  );

  const totalDraftCartons = useMemo(
    () => activeInvoices.reduce((s, inv) => s + getEffectiveTotalCartons(inv.id), 0),
    [activeInvoices, drafts]
  );

  const filteredInvoices = useMemo(() => {
    return activeInvoices.filter((inv) => {
      if (statusFilter === 'modified' && !isRowModified(inv.id)) return false;
      if (statusFilter === 'missing' && getEffectiveTotalCartons(inv.id) > 0) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const cust = customerMap.get(inv.consigneeId);
        return (
          inv.invoiceNo.toLowerCase().includes(q) ||
          inv.invoiceDate.toLowerCase().includes(q) ||
          (cust?.name || inv.consigneeName || '').toLowerCase().includes(q) ||
          (cust?.country || inv.countryOfDestination || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeInvoices, statusFilter, searchTerm, drafts, customerMap]);

  const handleCompleteAndSave = () => {
    if (modifiedInvoices.length === 0) {
      showToast('No carton changes to apply.', 'info');
      return;
    }

    const payload = modifiedInvoices.map((inv) => {
      const d = drafts[inv.id];
      return {
        invoiceId: inv.id,
        totalCartons: d.totalCartons,
        lineCartons: d.lineCartons
      };
    });

    const { updatedCount } = bulkUpdateSalesInvoiceCartons(payload);
    setDrafts({});
    showToast(
      `Updated cartons on ${updatedCount} invoice(s) for FY ${activeFinancialYear}.`,
      'success'
    );
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-20 animate-fade-in">
      <PageHeader
        title={`Invoice Carton Correction (FY ${activeFinancialYear})`}
        subtitle="Enter or correct carton counts invoice-wise (and optionally per line item), then save all changes together."
        breadcrumbs={['Sales', `FY ${activeFinancialYear}`, 'Invoice Carton Correction']}
        primaryAction={{
          label: `Complete & Save (${modifiedInvoices.length})`,
          onClick: handleCompleteAndSave,
          icon: Save
        }}
        secondaryActions={
          modifiedInvoices.length > 0
            ? [
                {
                  label: 'Discard Drafts',
                  onClick: handleResetAll,
                  icon: RotateCcw
                }
              ]
            : undefined
        }
      />

      {/* Financial Year Context Banner */}
      <div
        className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
          activeFinancialYear === '2025-26'
            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
            : 'bg-amber-50/80 border-amber-200 text-amber-950'
        }`}
      >
        <div className="flex items-center gap-2.5 text-xs">
          <Calendar className="w-4 h-4 shrink-0" />
          <span>
            Currently editing <strong>FY {activeFinancialYear}</strong> invoices ({activeInvoices.length} active invoices).
            {activeFinancialYear !== '2025-26' &&
              ' Switch to the FY 2025-26 window to edit 2025-26 year invoice cartons.'}
          </span>
        </div>

        <div className="inline-flex items-center gap-1.5">
          {(['2025-26', '2026-27'] as const).map((fy) => (
            <button
              key={fy}
              type="button"
              onClick={() => {
                setDrafts({});
                setActiveFinancialYear(fy);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                activeFinancialYear === fy
                  ? 'bg-rose-700 text-white shadow-xs'
                  : 'bg-white border border-gray-200 text-ink-700 hover:bg-gray-50'
              }`}
            >
              FY {fy}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs">
          <span className="text-[11px] font-bold text-ink-500 uppercase">Active Invoices</span>
          <div className="text-2xl font-black text-ink-900 mt-1">{activeInvoices.length}</div>
          <span className="text-[11px] text-ink-500">FY {activeFinancialYear}</span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs">
          <span className="text-[11px] font-bold text-ink-500 uppercase">Total Cartons (Draft)</span>
          <div className="text-2xl font-black text-emerald-700 mt-1">{totalDraftCartons.toLocaleString()}</div>
          <span className="text-[11px] text-ink-500">Across all active invoices</span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs">
          <span className="text-[11px] font-bold text-ink-500 uppercase">Zero / Missing Cartons</span>
          <div className="text-2xl font-black text-amber-700 mt-1">{missingCartonsCount}</div>
          <span className="text-[11px] text-ink-500">Invoices with 0 cartons</span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-rose-100 shadow-xs">
          <span className="text-[11px] font-bold text-rose-700 uppercase">Pending Unsaved Edits</span>
          <div className="text-2xl font-black text-rose-800 mt-1">{modifiedInvoices.length}</div>
          <span className="text-[11px] text-ink-500">Click Complete &amp; Save to apply</span>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            type="text"
            placeholder="Search invoice #, date, consignee, or country..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:border-rose-400 outline-none transition"
          />
        </div>

        <div className="flex items-center gap-2">
          {(['all', 'modified', 'missing'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setStatusFilter(mode)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                statusFilter === mode
                  ? 'bg-rose-700 text-white shadow-xs'
                  : 'bg-gray-100 text-ink-700 hover:bg-gray-200'
              }`}
            >
              {mode === 'all' && `All (${activeInvoices.length})`}
              {mode === 'modified' && `Modified (${modifiedInvoices.length})`}
              {mode === 'missing' && `Zero Cartons (${missingCartonsCount})`}
            </button>
          ))}
        </div>
      </div>

      {/* Editable Carton Table */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-gray-50 text-[11px] font-bold text-ink-500 uppercase border-b border-gray-200">
                <th className="py-3 px-3 w-8"></th>
                <th className="py-3 px-3">Invoice</th>
                <th className="py-3 px-3">Consignee &amp; Country</th>
                <th className="py-3 px-3 text-right">Net Weight</th>
                <th className="py-3 px-3 text-right">Saved Cartons</th>
                <th className="py-3 px-3 text-right w-44">Corrected Cartons</th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredInvoices.map((inv) => {
                const modified = isRowModified(inv.id);
                const effectiveTotal = getEffectiveTotalCartons(inv.id);
                const isExpanded = Boolean(expandedInvoiceIds[inv.id]);
                const cust = customerMap.get(inv.consigneeId);
                const custName = cust?.name || inv.consigneeName || inv.buyerName || 'Customer';
                const custCountry = cust?.country || inv.countryOfDestination || '';
                const lines = inv.lineItems || [];

                return (
                  <React.Fragment key={inv.id}>
                    <tr
                      className={
                        modified
                          ? 'bg-amber-50/50 hover:bg-amber-50'
                          : effectiveTotal <= 0
                          ? 'bg-rose-50/25 hover:bg-rose-50/40'
                          : 'hover:bg-gray-50/60'
                      }
                    >
                      <td className="py-2.5 px-3">
                        {lines.length > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleExpand(inv.id)}
                            title={isExpanded ? 'Hide line items' : 'Edit line-item cartons'}
                            className="p-1 rounded hover:bg-gray-200/70 text-ink-600"
                          >
                            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                          </button>
                        )}
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-ink-900">{inv.invoiceNo}</span>
                          {modified && (
                            <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-amber-200 text-amber-900">
                              Edited
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-ink-500">
                          {inv.invoiceDate} · {lines.length} line{lines.length === 1 ? '' : 's'}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 max-w-[220px]">
                        <div className="font-semibold text-ink-800 truncate" title={custName}>
                          {custName}
                        </div>
                        <div className="text-[11px] font-bold text-rose-700">{custCountry || '—'}</div>
                      </td>

                      <td className="py-2.5 px-3 text-right font-semibold text-ink-800 whitespace-nowrap">
                        {formatKg(inv.totalWeightKg)}
                      </td>

                      <td className="py-2.5 px-3 text-right font-mono text-ink-600">
                        {(Number(inv.totalCartons) || 0).toLocaleString()}
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={effectiveTotal}
                          onChange={(e) => handleInvoiceTotalChange(inv.id, e.target.value)}
                          className={`w-32 text-right px-2.5 py-1.5 text-xs font-bold rounded-lg border outline-none transition ${
                            modified
                              ? 'bg-white border-amber-400 text-amber-950 focus:border-rose-500'
                              : 'bg-gray-50 border-gray-200 text-ink-900 focus:bg-white focus:border-rose-400'
                          }`}
                        />
                      </td>

                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {modified && (
                          <button
                            type="button"
                            onClick={() => handleResetRow(inv.id)}
                            title="Revert row changes"
                            className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-100 transition"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>

                    {isExpanded && lines.length > 0 && (
                      <tr className="bg-slate-50/80">
                        <td colSpan={7} className="px-6 py-3">
                          <div className="text-[11px] font-bold text-ink-500 uppercase mb-2">
                            Line-Item Carton Breakdown ({inv.invoiceNo})
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {lines.map((line) => (
                              <div
                                key={line.id}
                                className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-gray-200"
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-ink-800 truncate" title={line.productDescription}>
                                    {line.productDescription || 'Export Product'}
                                  </div>
                                  <div className="text-[10px] text-ink-500">{formatKg(line.weightKg)}</div>
                                </div>
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  value={getEffectiveLineCartons(inv.id, line.id, line.cartonsCount)}
                                  onChange={(e) => handleLineCartonChange(inv.id, line.id, e.target.value)}
                                  className="w-20 text-right px-2 py-1 text-xs font-bold bg-gray-50 border border-gray-200 rounded-lg focus:bg-white focus:border-rose-400 outline-none"
                                />
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}

              {filteredInvoices.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-ink-500">
                    <Boxes className="w-6 h-6 mx-auto mb-2 text-ink-300" />
                    {activeInvoices.length === 0
                      ? `No invoices found in FY ${activeFinancialYear} yet. Import or add FY ${activeFinancialYear} invoices first.`
                      : 'No invoices match the current filter.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sticky Action Bar when edits are staged */}
      {modifiedInvoices.length > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 bg-ink-900 text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-4 border border-white/10">
          <div className="flex items-center gap-2 text-xs font-semibold">
            {modifiedInvoices.some((inv) => getEffectiveTotalCartons(inv.id) <= 0) ? (
              <AlertTriangle className="w-4 h-4 text-amber-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            )}
            <span>
              {modifiedInvoices.length} invoice(s) modified in FY {activeFinancialYear}
            </span>
          </div>
          <button
            type="button"
            onClick={handleResetAll}
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/20 transition"
          >
            Discard
          </button>
          <button
            type="button"
            onClick={handleCompleteAndSave}
            className="px-4 py-1.5 rounded-xl text-xs font-extrabold bg-rose-600 hover:bg-rose-500 text-white flex items-center gap-1.5 transition"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Complete &amp; Save All</span>
          </button>
        </div>
      )}
    </div>
  );
};
