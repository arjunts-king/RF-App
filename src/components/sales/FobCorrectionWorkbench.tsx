import React, { useState, useMemo } from 'react';
import { useData } from '../../context/DataContext';
import { useFinancialYear } from '../../context/FinancialYearContext';
import { useToast } from '../../context/ToastContext';
import { PageHeader } from '../common/PageHeader';
import { extractInvoiceNumericValue, formatINR, formatKg } from '../../utils/calculations';
import {
  BadgeDollarSign,
  Search,
  RotateCcw,
  Save,
  Calendar,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';

interface DraftFobState {
  totalFobValueCurrency: number;
  totalFobValueINR?: number;
}

export const FobCorrectionWorkbench: React.FC = () => {
  const { salesInvoices, customers, bulkUpdateSalesInvoiceFob } = useData();
  const { activeFinancialYear, setActiveFinancialYear } = useFinancialYear();
  const { showToast } = useToast();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'modified' | 'missing'>('all');
  const [drafts, setDrafts] = useState<Record<string, DraftFobState>>({});

  const customerMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const activeInvoices = useMemo(
    () =>
      salesInvoices
        .filter((inv) => !inv.isVoided)
        .sort((a, b) => extractInvoiceNumericValue(a.invoiceNo) - extractInvoiceNumericValue(b.invoiceNo)),
    [salesInvoices]
  );

  const getEffectiveFobUsd = (invId: string): number => {
    const draft = drafts[invId];
    if (draft !== undefined) return draft.totalFobValueCurrency;
    const inv = activeInvoices.find((i) => i.id === invId);
    return Number(inv?.totalFobValueCurrency) || 0;
  };

  const getEffectiveFobInr = (invId: string): number => {
    const draft = drafts[invId];
    if (draft?.totalFobValueINR !== undefined) return draft.totalFobValueINR;
    const inv = activeInvoices.find((i) => i.id === invId);
    return Number(inv?.totalFobValueINR) || 0;
  };

  const isRowModified = (invId: string): boolean => {
    const inv = activeInvoices.find((i) => i.id === invId);
    const draft = drafts[invId];
    if (!inv || !draft) return false;
    const usdChanged = draft.totalFobValueCurrency !== (Number(inv.totalFobValueCurrency) || 0);
    const inrChanged =
      draft.totalFobValueINR !== undefined &&
      draft.totalFobValueINR !== (Number(inv.totalFobValueINR) || 0);
    return usdChanged || inrChanged;
  };

  const handleFobUsdChange = (invId: string, rawVal: string) => {
    const inv = activeInvoices.find((i) => i.id === invId);
    if (!inv) return;
    const parsed = rawVal === '' ? 0 : Math.max(0, Number(rawVal) || 0);
    setDrafts((prev) => ({
      ...prev,
      [invId]: {
        totalFobValueCurrency: parsed,
        totalFobValueINR: prev[invId]?.totalFobValueINR
      }
    }));
  };

  const handleFobInrChange = (invId: string, rawVal: string) => {
    const inv = activeInvoices.find((i) => i.id === invId);
    if (!inv) return;
    const parsed = rawVal === '' ? 0 : Math.max(0, Number(rawVal) || 0);
    setDrafts((prev) => ({
      ...prev,
      [invId]: {
        totalFobValueCurrency:
          prev[invId]?.totalFobValueCurrency ?? (Number(inv.totalFobValueCurrency) || 0),
        totalFobValueINR: parsed
      }
    }));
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
    showToast('Discarded unsaved FOB edits.', 'info');
  };

  const modifiedInvoices = useMemo(
    () => activeInvoices.filter((inv) => isRowModified(inv.id)),
    [activeInvoices, drafts]
  );

  const missingFobCount = useMemo(
    () => activeInvoices.filter((inv) => getEffectiveFobUsd(inv.id) <= 0).length,
    [activeInvoices, drafts]
  );

  const totalDraftFobUsd = useMemo(
    () => activeInvoices.reduce((s, inv) => s + getEffectiveFobUsd(inv.id), 0),
    [activeInvoices, drafts]
  );

  const totalDraftFobInr = useMemo(
    () => activeInvoices.reduce((s, inv) => s + getEffectiveFobInr(inv.id), 0),
    [activeInvoices, drafts]
  );

  const filteredInvoices = useMemo(() => {
    return activeInvoices.filter((inv) => {
      if (statusFilter === 'modified' && !isRowModified(inv.id)) return false;
      if (statusFilter === 'missing' && getEffectiveFobUsd(inv.id) > 0) return false;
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
      showToast('No FOB changes to apply.', 'info');
      return;
    }

    const payload = modifiedInvoices.map((inv) => {
      const d = drafts[inv.id];
      return {
        invoiceId: inv.id,
        totalFobValueCurrency: d.totalFobValueCurrency,
        totalFobValueINR: d.totalFobValueINR
      };
    });

    const { updatedCount } = bulkUpdateSalesInvoiceFob(payload);
    setDrafts({});
    showToast(
      `Updated FOB values on ${updatedCount} invoice(s) for FY ${activeFinancialYear}.`,
      'success'
    );
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-20 animate-fade-in">
      <PageHeader
        title={`Invoice FOB Corrector (FY ${activeFinancialYear})`}
        subtitle="Enter or correct FOB Value (USD & optional INR) invoice-wise across all export shipments, then save all changes together."
        breadcrumbs={['Sales', `FY ${activeFinancialYear}`, 'Invoice FOB Corrector']}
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
              ' Switch to the FY 2025-26 window to edit 2025-26 year FOB values.'}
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
          <span className="text-[11px] font-bold text-ink-500 uppercase">Total FOB (USD Draft)</span>
          <div className="text-2xl font-black text-emerald-700 mt-1">
            ${totalDraftFobUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-ink-500">FY {activeFinancialYear}</span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs">
          <span className="text-[11px] font-bold text-ink-500 uppercase">Total FOB (INR Draft)</span>
          <div className="text-2xl font-black text-ink-900 mt-1">{formatINR(totalDraftFobInr)}</div>
          <span className="text-[11px] text-ink-500">Optional INR valuation</span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs">
          <span className="text-[11px] font-bold text-ink-500 uppercase">Zero / Missing FOB</span>
          <div className="text-2xl font-black text-amber-700 mt-1">{missingFobCount}</div>
          <span className="text-[11px] text-ink-500">Invoices with 0 FOB USD</span>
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
              {mode === 'missing' && `Zero FOB (${missingFobCount})`}
            </button>
          ))}
        </div>
      </div>

      {/* Editable FOB Table */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-gray-50 text-[11px] font-bold text-ink-500 uppercase border-b border-gray-200">
                <th className="py-3 px-3">Invoice</th>
                <th className="py-3 px-3">Consignee &amp; Country</th>
                <th className="py-3 px-3 text-right">Net Weight</th>
                <th className="py-3 px-3 text-right">Invoice Value (USD)</th>
                <th className="py-3 px-3 text-right">Saved FOB (USD)</th>
                <th className="py-3 px-3 text-right w-40">Corrected FOB (USD)</th>
                <th className="py-3 px-3 text-right w-40">Corrected FOB (INR)</th>
                <th className="py-3 px-3 text-right">Revert</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredInvoices.map((inv) => {
                const modified = isRowModified(inv.id);
                const effectiveUsd = getEffectiveFobUsd(inv.id);
                const effectiveInr = getEffectiveFobInr(inv.id);
                const cust = customerMap.get(inv.consigneeId);
                const custName = cust?.name || inv.consigneeName || inv.buyerName || 'Customer';
                const custCountry = cust?.country || inv.countryOfDestination || '';

                return (
                  <tr
                    key={inv.id}
                    className={
                      modified
                        ? 'bg-amber-50/50 hover:bg-amber-50'
                        : effectiveUsd <= 0
                        ? 'bg-rose-50/20 hover:bg-rose-50/40'
                        : 'hover:bg-gray-50/60'
                    }
                  >
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-ink-900">{inv.invoiceNo}</span>
                        {modified && (
                          <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-amber-200 text-amber-900">
                            Edited
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-ink-500">{inv.invoiceDate}</div>
                    </td>

                    <td className="py-2.5 px-3 max-w-[210px]">
                      <div className="font-semibold text-ink-800 truncate" title={custName}>
                        {custName}
                      </div>
                      <div className="text-[11px] font-bold text-rose-700">{custCountry || '—'}</div>
                    </td>

                    <td className="py-2.5 px-3 text-right font-semibold text-ink-800 whitespace-nowrap">
                      {formatKg(inv.totalWeightKg)}
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono text-ink-700 whitespace-nowrap">
                      ${(Number(inv.totalAmountCurrency) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono text-ink-600 whitespace-nowrap">
                      ${(Number(inv.totalFobValueCurrency) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>

                    <td className="py-2.5 px-3 text-right">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="—"
                        value={effectiveUsd > 0 ? effectiveUsd : ''}
                        onChange={(e) => handleFobUsdChange(inv.id, e.target.value)}
                        className={`w-32 text-right px-2.5 py-1.5 text-xs font-bold rounded-lg border outline-none transition ${
                          modified
                            ? 'bg-white border-amber-400 text-amber-950 focus:border-rose-500'
                            : effectiveUsd <= 0
                            ? 'bg-rose-50/40 border-rose-200 text-rose-900 focus:bg-white focus:border-rose-400'
                            : 'bg-gray-50 border-gray-200 text-ink-900 focus:bg-white focus:border-rose-400'
                        }`}
                      />
                    </td>

                    <td className="py-2.5 px-3 text-right">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="—"
                        value={effectiveInr > 0 ? effectiveInr : ''}
                        onChange={(e) => handleFobInrChange(inv.id, e.target.value)}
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
                          title="Revert invoice changes"
                          className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-100 transition"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}

              {filteredInvoices.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-ink-500">
                    <BadgeDollarSign className="w-6 h-6 mx-auto mb-2 text-ink-300" />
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
            {modifiedInvoices.some((inv) => getEffectiveFobUsd(inv.id) <= 0) ? (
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
