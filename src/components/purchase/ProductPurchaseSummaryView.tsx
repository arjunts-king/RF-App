import React, { useState, useMemo } from 'react';
import { useData } from '../../context/DataContext';
import { formatINR } from '../../utils/calculations';
import { triggerPrint } from '../../utils/exportUtils';
import {
  exportProductPurchaseSummaryToWord,
  ProductPurchaseSummaryRow,
} from '../../utils/exportProductPurchaseSummary';
import { inferSpeciesHeadFromName } from '../../data/speciesHeadsData';
import { PageHeader } from '../common/PageHeader';
import { FileText, Printer, Search, RotateCcw, ArrowUpDown } from 'lucide-react';
import type { Species } from '../../types';

type SortKey = 'productName' | 'totalQtyKg' | 'totalLandedCost';

export const ProductPurchaseSummaryView: React.FC = () => {
  const {
    purchases,
    purchaseReturns,
    peelingExpenses,
    purchaseSpecies,
    species,
    speciesHeads,
    suppliers,
    locations,
    businessSettings,
  } = useData();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedHeadId, setSelectedHeadId] = useState('ALL');
  const [selectedSupplierId, setSelectedSupplierId] = useState('ALL');
  const [selectedLocationId, setSelectedLocationId] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('totalQtyKg');
  const [sortAsc, setSortAsc] = useState(false);

  const isAutoString = (s?: string) => {
    if (!s) return false;
    const low = s.trim().toLowerCase();
    return (
      low.startsWith('sp-auto') ||
      low.startsWith('auto-') ||
      low.includes('auto uploaded') ||
      low.includes('autouploaded') ||
      low.includes('auto-uploaded') ||
      low.includes('auto-created') ||
      low === 'auto' ||
      low === 'recorded'
    );
  };

  const speciesMap = useMemo(() => {
    const map = new Map<string, Species>();
    [...(purchaseSpecies || []), ...(species || [])].forEach((sp) => {
      map.set(sp.id, sp);
      map.set(sp.id.toLowerCase(), sp);
      if (sp.code) map.set(sp.code.trim().toLowerCase(), sp);
      if (sp.name) map.set(sp.name.trim().toLowerCase(), sp);
      if (sp.rawSpeciesName) map.set(sp.rawSpeciesName.trim().toLowerCase(), sp);
    });
    return map;
  }, [purchaseSpecies, species]);

  const findSpecies = (key?: string): Species | undefined => {
    if (!key) return undefined;
    const clean = key.trim();
    return speciesMap.get(clean) || speciesMap.get(clean.toLowerCase());
  };

  const resolveProductName = (rawId: string, p: (typeof purchases)[0]): string => {
    const sp = findSpecies(rawId);
    let label = '';
    if (sp) {
      if (sp.rawSpeciesName && !isAutoString(sp.rawSpeciesName)) {
        label = sp.rawSpeciesName.trim();
      } else if (sp.name && !isAutoString(sp.name)) {
        label = sp.name.replace(/^Frozen\s+/i, '').replace(/\s*\[.*?\]/g, '').replace(/\s*\(.*?\)/g, '').trim();
      } else if (sp.code && !isAutoString(sp.code)) {
        label = sp.code.trim();
      }
    }
    if (!label || isAutoString(label)) {
      if (p.remarks && !isAutoString(p.remarks)) {
        label = p.remarks.trim();
      } else if (!isAutoString(rawId)) {
        label = rawId.replace(/^Frozen\s+/i, '').replace(/\s*\[.*?\]/g, '').replace(/\s*\(.*?\)/g, '').trim();
      } else {
        const extracted = rawId.replace(/^(sp-)?auto[-_]?/i, '').replace(/[-_]\d+.*$/, '').trim();
        label = extracted ? extracted.charAt(0).toUpperCase() + extracted.slice(1) : 'Raw Material';
      }
    }
    const finalName = label || 'Raw Material';
    const norm = finalName.toLowerCase().replace(/\s+/g, ' ').trim();
    const normNoParens = norm.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
    if (
      norm === 'leather jacket' ||
      norm === 'leather jacket big' ||
      norm === 'leather jacket small' ||
      norm === 'leather jacket (big)' ||
      norm === 'leather jacket (small)' ||
      normNoParens === 'leather jacket'
    ) {
      return 'Leather Jacket';
    }
    if (norm === 'loligo squid(w)' || norm === 'loligo squid (w)' || norm === 'loligo squid') {
      return 'Loligo Squid';
    }
    return finalName;
  };

  const resolveHeadId = (p: (typeof purchases)[0], productName: string): string | undefined => {
    const sp = findSpecies(p.speciesId);
    if (sp?.speciesHeadId) return sp.speciesHeadId;
    if (sp?.speciesHeadName) {
      const m = speciesHeads.find((h) => h.name.trim().toLowerCase() === sp.speciesHeadName!.trim().toLowerCase());
      if (m) return m.id;
    }
    const inferred = inferSpeciesHeadFromName(`${sp?.name || ''} ${sp?.rawSpeciesName || ''} ${productName} ${p.speciesId || ''}`, sp?.hsCode);
    if (inferred) {
      const m =
        speciesHeads.find((h) => h.id === inferred.speciesHeadId) ||
        speciesHeads.find((h) => h.name.trim().toLowerCase() === inferred.speciesHeadName.trim().toLowerCase());
      return m?.id || inferred.speciesHeadId;
    }
    return undefined;
  };

  const summaryRows = useMemo(() => {
    const acc = new Map<string, ProductPurchaseSummaryRow>();

    purchases.forEach((p) => {
      if (p.isVoided) return;
      if (dateFrom && p.purchaseDate < dateFrom) return;
      if (dateTo && p.purchaseDate > dateTo) return;
      if (selectedSupplierId !== 'ALL' && p.supplierId !== selectedSupplierId) return;
      if (selectedLocationId !== 'ALL' && p.locationId !== selectedLocationId) return;

      const productName = resolveProductName(p.speciesId || '', p);
      const headId = resolveHeadId(p, productName);
      if (selectedHeadId !== 'ALL' && headId !== selectedHeadId) return;

      if (searchQuery.trim() && !productName.toLowerCase().includes(searchQuery.trim().toLowerCase())) {
        return;
      }

      const qtyKg = Number(p.weightKg) || 0;
      const rawPurchaseVal =
        p.purchaseValue !== undefined
          ? Number(p.purchaseValue)
          : Number(((Number(p.weightKg) || 0) * (Number(p.ratePerKg) || 0)).toFixed(2));
      const damageAmt = Number(p.damageAmount || 0);
      const netPurchaseVal =
        p.grossPurchaseValue !== undefined
          ? Number(p.grossPurchaseValue)
          : Number(Math.max(0, rawPurchaseVal - damageAmt).toFixed(2));
      const directExpenses = Number(p.totalExpenses || 0);
      const landedCost =
        p.totalCost !== undefined
          ? Number(p.totalCost)
          : Number((netPurchaseVal + directExpenses).toFixed(2));

      const key = productName.toLowerCase();
      const headName = headId ? speciesHeads.find((h) => h.id === headId)?.name : undefined;
      const cur = acc.get(key) || {
        productName,
        speciesHeadName: headName,
        lotsCount: 0,
        boxesCount: 0,
        totalQtyKg: 0,
        totalLandedCost: 0,
      };
      cur.lotsCount += 1;
      cur.boxesCount = (cur.boxesCount || 0) + (Number(p.boxesCount) || 0);
      cur.totalQtyKg += qtyKg;
      cur.totalLandedCost += landedCost;
      acc.set(key, cur);
    });

    // Include peeling expenses in final landed cost
    if (selectedSupplierId === 'ALL' && selectedLocationId === 'ALL') {
      (peelingExpenses || []).forEach((pe) => {
        if (pe.isVoided) return;
        if (pe.date) {
          if (dateFrom && pe.date < dateFrom) return;
          if (dateTo && pe.date > dateTo) return;
        }
        const productName = resolveProductName(pe.speciesId || '', {
          speciesId: pe.speciesId,
          remarks: pe.speciesName,
        } as (typeof purchases)[0]);
        const lowName = productName.toLowerCase();

        const sp = findSpecies(pe.speciesId);
        const inferred = inferSpeciesHeadFromName(
          `${sp?.name || ''} ${sp?.rawSpeciesName || ''} ${productName} ${pe.speciesId || ''}`,
          sp?.hsCode
        );
        const headId =
          sp?.speciesHeadId ||
          (sp?.speciesHeadName
            ? speciesHeads.find((h) => h.name.trim().toLowerCase() === sp.speciesHeadName!.trim().toLowerCase())?.id
            : undefined) ||
          inferred?.speciesHeadId;
        if (selectedHeadId !== 'ALL' && headId !== selectedHeadId) return;
        if (searchQuery.trim() && !lowName.includes(searchQuery.trim().toLowerCase())) return;

        const key = lowName;
        const headName = headId ? speciesHeads.find((h) => h.id === headId)?.name : undefined;
        const cur = acc.get(key) || {
          productName,
          speciesHeadName: headName,
          lotsCount: 0,
          boxesCount: 0,
          totalQtyKg: 0,
          totalLandedCost: 0,
        };
        cur.totalLandedCost += Number(pe.amount) || 0;
        acc.set(key, cur);
      });
    }

    // Deduct purchase returns for Ribbonfish Net to show net landed value
    const purchaseById = new Map(purchases.map((p) => [p.id, p]));
    (purchaseReturns || []).forEach((ret) => {
      if (ret.isVoided) return;
      if (dateFrom && ret.returnDate < dateFrom) return;
      if (dateTo && ret.returnDate > dateTo) return;
      if (selectedSupplierId !== 'ALL' && ret.supplierId !== selectedSupplierId) return;

      const linkedPurchase = ret.purchaseId ? purchaseById.get(ret.purchaseId) : undefined;
      if (selectedLocationId !== 'ALL' && linkedPurchase && linkedPurchase.locationId !== selectedLocationId) return;

      const rawSpId = ret.speciesId || linkedPurchase?.speciesId || '';
      const productName = resolveProductName(rawSpId, {
        speciesId: rawSpId,
        remarks: ret.detailedReason || linkedPurchase?.remarks,
      } as (typeof purchases)[0]);
      if (productName.toLowerCase() !== 'ribbonfish net') return;

      const headId = resolveHeadId(
        linkedPurchase || ({ speciesId: rawSpId } as (typeof purchases)[0]),
        productName
      );
      if (selectedHeadId !== 'ALL' && headId !== selectedHeadId) return;
      if (searchQuery.trim() && !productName.toLowerCase().includes(searchQuery.trim().toLowerCase())) return;

      const cur = acc.get('ribbonfish net');
      if (cur) {
        cur.totalLandedCost = Math.max(0, cur.totalLandedCost - (Number(ret.returnedValue) || 0));
      }
    });

    const list = Array.from(acc.values()).map((r) => ({
      ...r,
      totalQtyKg: Number(r.totalQtyKg.toFixed(2)),
      totalLandedCost: Number(r.totalLandedCost.toFixed(2)),
    }));

    list.sort((a, b) => {
      const dir = sortAsc ? 1 : -1;
      if (sortBy === 'productName') return a.productName.localeCompare(b.productName) * dir;
      if (sortBy === 'totalQtyKg') return (a.totalQtyKg - b.totalQtyKg) * dir;
      return (a.totalLandedCost - b.totalLandedCost) * dir;
    });

    return list;
  }, [purchases, purchaseReturns, peelingExpenses, speciesMap, speciesHeads, selectedHeadId, selectedSupplierId, selectedLocationId, dateFrom, dateTo, searchQuery, sortBy, sortAsc]);

  const totals = useMemo(() => {
    return summaryRows.reduce(
      (s, r) => ({
        qty: s.qty + r.totalQtyKg,
        value: s.value + r.totalLandedCost,
        lots: s.lots + r.lotsCount,
      }),
      { qty: 0, value: 0, lots: 0 }
    );
  }, [summaryRows]);

  const toggleSort = (col: SortKey) => {
    if (sortBy === col) {
      setSortAsc(!sortAsc);
    } else {
      setSortBy(col);
      setSortAsc(col === 'productName');
    }
  };

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedHeadId('ALL');
    setSelectedSupplierId('ALL');
    setSelectedLocationId('ALL');
    setDateFrom('');
    setDateTo('');
  };

  const filterSummaryText = useMemo(() => {
    const parts: string[] = [];
    if (selectedHeadId !== 'ALL') {
      const h = speciesHeads.find((x) => x.id === selectedHeadId);
      if (h) parts.push(`Head: ${h.name}`);
    }
    if (selectedSupplierId !== 'ALL') {
      const s = suppliers.find((x) => x.id === selectedSupplierId);
      if (s) parts.push(`Supplier: ${s.name}`);
    }
    if (selectedLocationId !== 'ALL') {
      const l = locations.find((x) => x.id === selectedLocationId);
      if (l) parts.push(`Harbour: ${l.name}`);
    }
    if (dateFrom || dateTo) {
      parts.push(`Period: ${dateFrom || 'Start'} to ${dateTo || 'Today'}`);
    }
    return parts.join(' · ') || 'All Purchases';
  }, [selectedHeadId, selectedSupplierId, selectedLocationId, dateFrom, dateTo, speciesHeads, suppliers, locations]);

  const handleDownloadWord = () => {
    exportProductPurchaseSummaryToWord({
      rows: summaryRows,
      totalQtyKg: totals.qty,
      totalLandedCost: totals.value,
      businessSettings,
      filterSummary: filterSummaryText,
    }).catch((err) => {
      console.error('Failed to export Product Purchase Summary to Word:', err);
      alert('Failed to generate Word document.');
    });
  };

  return (
    <div className="space-y-5 max-w-5xl mx-auto pb-12 animate-fade-in">
      <div className="print:hidden">
        <PageHeader
          title="Product-wise Purchase Summary"
          subtitle="Single-window summary of Product, Total Quantity (Kg), and Final Landed Cost (₹)"
          breadcrumbs={['Purchase', 'Product Summary']}
          primaryAction={{
            label: 'Download Word',
            onClick: handleDownloadWord,
            icon: FileText,
          }}
          secondaryActions={[
            {
              label: 'Print / PDF (A4)',
              onClick: triggerPrint,
              icon: Printer,
            },
          ]}
        />
      </div>

      {/* Filters Bar */}
      <div className="bg-white p-4 rounded-2xl shadow-xs border border-gray-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs print:hidden">
        <div className="lg:col-span-2 relative">
          <label className="block text-[10px] font-bold text-ink-500 uppercase mb-1">Search Product</label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-ink-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Ribbonfish, Mackerel, Squid..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-medium focus:bg-white focus:border-rose-400 outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-[10px] font-bold text-ink-500 uppercase mb-1">Species Head</label>
          <select
            value={selectedHeadId}
            onChange={(e) => setSelectedHeadId(e.target.value)}
            className="w-full p-2 bg-gray-50 border border-gray-200 rounded-xl font-medium focus:bg-white focus:border-rose-400 outline-none"
          >
            <option value="ALL">All Heads</option>
            {speciesHeads.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold text-ink-500 uppercase mb-1">Supplier</label>
          <select
            value={selectedSupplierId}
            onChange={(e) => setSelectedSupplierId(e.target.value)}
            className="w-full p-2 bg-gray-50 border border-gray-200 rounded-xl font-medium focus:bg-white focus:border-rose-400 outline-none"
          >
            <option value="ALL">All Suppliers</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold text-ink-500 uppercase mb-1">From Date</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-full p-2 bg-gray-50 border border-gray-200 rounded-xl font-medium focus:bg-white focus:border-rose-400 outline-none"
          />
        </div>

        <div>
          <label className="block text-[10px] font-bold text-ink-500 uppercase mb-1">To Date</label>
          <div className="flex gap-1.5">
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full p-2 bg-gray-50 border border-gray-200 rounded-xl font-medium focus:bg-white focus:border-rose-400 outline-none"
            />
            <button
              type="button"
              onClick={resetFilters}
              title="Reset Filters"
              className="px-2.5 py-2 bg-gray-100 hover:bg-gray-200 text-ink-600 rounded-xl shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Single-Window Printable Summary Card */}
      <div className="bg-white rounded-2xl shadow-xs border border-gray-200 overflow-hidden p-5 sm:p-6 space-y-5 print:border-none print:shadow-none print:p-0 print:space-y-4">
        {/* Executive Printable Header Banner */}
        <div className="rounded-xl bg-gradient-to-r from-slate-900 via-slate-800 to-sky-900 text-white p-5 flex flex-wrap items-center justify-between gap-4 print:rounded-lg print:p-4">
          <div className="space-y-1">
            <div className="text-[10px] font-extrabold uppercase tracking-widest text-sky-300">
              Procurement &amp; Costing Summary
            </div>
            <h2 className="text-xl font-extrabold tracking-tight uppercase text-white print:text-lg">
              {businessSettings.businessName || 'Product-wise Purchase Summary'}
            </h2>
            <p className="text-xs text-slate-200">
              Product-wise Purchase Summary · {filterSummaryText}
            </p>
          </div>
          <div className="text-right space-y-1">
            <span className="inline-block px-3 py-1 rounded-full bg-white/15 border border-white/25 text-[10px] font-bold uppercase tracking-wider text-white">
              A4 Statement · {summaryRows.length} Products
            </span>
            <div className="text-[11px] text-slate-300">
              Generated: {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
            </div>
          </div>
        </div>

        {/* Executive KPI Strip */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 print:p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Products / Lots</div>
            <div className="text-base font-black text-slate-900 mt-0.5 tabular-nums">
              {summaryRows.length} <span className="text-xs font-semibold text-slate-500">({totals.lots} Lots)</span>
            </div>
          </div>
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 print:p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-sky-700">Total Quantity</div>
            <div className="text-base font-black text-sky-950 font-mono mt-0.5 tabular-nums">
              {totals.qty.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Kg
            </div>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 print:p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-rose-700">Total Landed Cost</div>
            <div className="text-base font-black text-rose-900 font-mono mt-0.5 tabular-nums">
              {formatINR(totals.value)}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 print:rounded-lg">
          <table className="w-full text-left border-collapse text-sm print:text-xs">
            <thead>
              <tr className="bg-slate-800 text-white text-[11px] font-bold uppercase tracking-wider">
                <th
                  onClick={() => toggleSort('productName')}
                  className="py-3 px-4 cursor-pointer hover:bg-slate-700/80 select-none print:py-2 print:px-3"
                >
                  <span className="inline-flex items-center gap-1">
                    Product <ArrowUpDown className="w-3 h-3 print:hidden" />
                  </span>
                </th>
                <th
                  onClick={() => toggleSort('totalQtyKg')}
                  className="py-3 px-4 text-right cursor-pointer hover:bg-slate-700/80 select-none print:py-2 print:px-3"
                >
                  <span className="inline-flex items-center justify-end gap-1">
                    Qty (Kg) <ArrowUpDown className="w-3 h-3 print:hidden" />
                  </span>
                </th>
                <th
                  onClick={() => toggleSort('totalLandedCost')}
                  className="py-3 px-4 text-right cursor-pointer hover:bg-slate-700/80 select-none print:py-2 print:px-3"
                >
                  <span className="inline-flex items-center justify-end gap-1">
                    Landed Cost (₹) <ArrowUpDown className="w-3 h-3 print:hidden" />
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {/* Totals Row at Top */}
              <tr className="bg-rose-50 font-extrabold border-b-2 border-rose-200 text-slate-900">
                <td className="py-3 px-4 uppercase text-xs print:py-2 print:px-3">
                  Total ({summaryRows.length} Products)
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-sky-900 print:py-2 print:px-3">
                  {totals.qty.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-rose-900 print:py-2 print:px-3">
                  {formatINR(totals.value)}
                </td>
              </tr>

              {summaryRows.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-10 text-center text-ink-400 text-xs">
                    No purchases match the selected filters.
                  </td>
                </tr>
              ) : (
                summaryRows.map((row, idx) => {
                  const isDeepsea = row.productName.toLowerCase().includes('deepsea');
                  return (
                    <tr
                      key={row.productName}
                      className={`${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/70'} hover:bg-sky-50/40 transition-colors`}
                    >
                      <td className="py-2.5 px-4 font-semibold text-slate-900 print:py-2 print:px-3">
                        <div className="flex items-center justify-between gap-2">
                          <span>{row.productName}</span>
                          {row.lotsCount > 0 && (
                            <span className="text-[10px] font-medium text-slate-400">
                              {row.lotsCount} {row.lotsCount === 1 ? 'lot' : 'lots'}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 print:py-2 print:px-3">
                        <div>{row.totalQtyKg.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                        {isDeepsea && row.boxesCount && row.boxesCount > 0 ? (
                          <div className="text-[11px] font-bold text-amber-700">
                            {row.boxesCount.toLocaleString('en-IN')} Boxes
                          </div>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums text-slate-900 print:py-2 print:px-3">
                        {formatINR(row.totalLandedCost)}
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
  );
};
