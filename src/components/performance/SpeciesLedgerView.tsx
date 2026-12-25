import React, { useState, useEffect, useMemo } from 'react';
import { useData } from '../../context/DataContext';
import { usePerformance } from '../../context/PerformanceContext';
import { useAuth } from '../../context/AuthContext';
import { PageHeader } from '../common/PageHeader';
import { PerformanceFilterBar } from './PerformanceFilterBar';
import {
  applySharedFiltersToSales,
  formatINR,
  formatUSD,
  formatDDMMYYYY,
  exportLedgerExcel,
  printPdfReport,
  resolvePurchaseSpeciesHead,
  resolveSpeciesHead,
  stripFyNamespace,
} from '../../utils/performanceHelpers';
import { getSettledInvoiceShortfallBreakdown } from '../../utils/collectionAnalysis';
import { doesSalesLineMatchSpeciesHead } from '../../utils/productMatching';
import { FileSpreadsheet, Printer, ShieldAlert, X, TrendingUp, TrendingDown } from 'lucide-react';

interface LedgerLine {
  id: string;
  particulars: string;
  amount: number | null;
  usdAmount?: number | null;
  isDivider?: boolean;
  isTotal?: boolean;
  isSubtotal?: boolean;
  isDeduction?: boolean;
  drillType?: 'sales' | 'sales_realized' | 'sales_unrealized' | 'drawback' | 'rodtep' | 'closing_stock' | 'opening_stock' | 'purchase' | 'purchase_exp' | 'invoice_exp';
  expenseField?: string;
}

export const SpeciesLedgerView: React.FC = () => {
  const {
    salesInvoices,
    species,
    purchaseSpecies,
    speciesHeads,
    customers,
    purchases,
    expenseTypes,
    inventoryItems,
    inventoryMappings,
    inventoryCalculation,
  } = useData();
  const { performanceExpenses, performanceSales, filters, syncFromInvoices } = usePerformance();
  const { permissions } = useAuth();

  const [selectedHeadId, setSelectedHeadId] = useState<string>('ALL');
  const [drillLine, setDrillLine] = useState<LedgerLine | null>(null);

  useEffect(() => {
    syncFromInvoices(salesInvoices, species, speciesHeads, customers);
  }, [salesInvoices, species, speciesHeads, customers, syncFromInvoices]);

  const selectedHead = useMemo(
    () => speciesHeads.find((h) => h.id === selectedHeadId) || null,
    [speciesHeads, selectedHeadId]
  );

  const ledgerTitle = selectedHead
    ? `${selectedHead.name.toUpperCase()} Sales Ledger`
    : 'CONSOLIDATED ALL SPECIES Sales Ledger';

  // Map purchase & sales speciesId/code/name/rawSpeciesName -> speciesHeadId (prioritizing explicit Purchase Module Species Head connections)
  const speciesHeadLookup = useMemo(() => {
    const map = new Map<string, string>();
    const allSp = [...purchaseSpecies, ...species];
    allSp.forEach((sp) => {
      const resolved = resolveSpeciesHead(sp.id, sp.name, allSp, speciesHeads, sp.hsCode);
      map.set(sp.id, resolved.headId);
      map.set(sp.id.toLowerCase(), resolved.headId);
      if (sp.code) map.set(sp.code.trim().toLowerCase(), resolved.headId);
      if (sp.name) map.set(sp.name.trim().toLowerCase(), resolved.headId);
      if (sp.rawSpeciesName) map.set(sp.rawSpeciesName.trim().toLowerCase(), resolved.headId);
    });
    return map;
  }, [species, purchaseSpecies, speciesHeads]);

  // Map inventoryItemId -> speciesHeadId via inventoryMappings
  const invItemHeadMap = useMemo(() => {
    const map = new Map<string, string>();
    inventoryMappings.forEach((m) => {
      const spId = m.salesProductId || m.speciesId;
      if (spId && speciesHeadLookup.has(spId)) {
        map.set(m.inventoryItemId, speciesHeadLookup.get(spId)!);
      }
    });
    return map;
  }, [inventoryMappings, speciesHeadLookup]);

  // Filtered sales & expense rows scoped to selectedHeadId + shared filters (apportioning multi-head invoices by headBreakdown)
  const scopedSales = useMemo(() => {
    const base = applySharedFiltersToSales(performanceSales, filters);
    if (selectedHeadId === 'ALL') return base;
    return base
      .map((s) => {
        const hb = (s.headBreakdown || []).find((h) => h.speciesHeadId === selectedHeadId);
        if (hb) {
          return {
            ...s,
            weightKg: hb.weightKg,
            cartonsCount: hb.cartonsCount,
            salesAmountUSD: hb.salesAmountUSD,
            salesAmountINR: hb.salesAmountINR,
            drawbackReceived: Number((s.drawbackReceived * hb.splitRatio).toFixed(2)),
            rodtepReceived: Number((s.rodtepReceived * hb.splitRatio).toFixed(2)),
          };
        }
        return s.speciesHeadId === selectedHeadId ? s : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [performanceSales, filters, selectedHeadId]);

  // Filtered purchases for the same species head & period (connected to Purchase Module Species Heads)
  const scopedPurchases = useMemo(() => {
    return purchases.filter((p) => {
      if (p.isVoided) return false;
      const { headId } = resolvePurchaseSpeciesHead(p, purchaseSpecies, speciesHeads, species);
      if (selectedHeadId !== 'ALL' && headId !== selectedHeadId) return false;
      if (filters.speciesHeadIds.length > 0 && !filters.speciesHeadIds.includes(headId)) return false;
      if (filters.dateFrom && p.purchaseDate < filters.dateFrom) return false;
      if (filters.dateTo && p.purchaseDate > filters.dateTo) return false;
      if (filters.financialYear && p.financialYear && p.financialYear !== filters.financialYear) return false;
      if (filters.month && !p.purchaseDate.startsWith(filters.month)) return false;
      return true;
    });
  }, [purchases, purchaseSpecies, species, speciesHeads, selectedHeadId, filters]);

  // Classify purchase-side expense types (Ice, Transportation, Commission, Other)
  const { purchaseExpenseBuckets, getPurchaseExpenseRow } = useMemo(() => {
    const iceIds = new Set<string>();
    const transportIds = new Set<string>();
    const commissionIds = new Set<string>();

    expenseTypes.forEach((et) => {
      const n = et.name.toLowerCase();
      const rawId = stripFyNamespace(et.id).toLowerCase();
      if (n.includes('ice')) {
        iceIds.add(et.id);
        iceIds.add(rawId);
      } else if (n.includes('transport') || n.includes('freight') || n.includes('carriage')) {
        transportIds.add(et.id);
        transportIds.add(rawId);
      } else if (n.includes('commission') || n.includes('broker')) {
        commissionIds.add(et.id);
        commissionIds.add(rawId);
      }
    });

    const getRow = (p: (typeof scopedPurchases)[number]) => {
      let ice = 0;
      let transportation = 0;
      let commission = 0;
      let other = 0;
      const bd = p.expenseBreakdown || {};
      const entries = Object.entries(bd);
      if (entries.length === 0 && p.totalExpenses > 0) {
        other += p.totalExpenses;
      } else {
        entries.forEach(([etId, amt]) => {
          const val = Number(amt) || 0;
          const rawEtId = stripFyNamespace(etId).toLowerCase();
          if (iceIds.has(etId) || iceIds.has(rawEtId)) ice += val;
          else if (transportIds.has(etId) || transportIds.has(rawEtId)) transportation += val;
          else if (commissionIds.has(etId) || commissionIds.has(rawEtId)) commission += val;
          else other += val;
        });
      }
      return {
        ice,
        transportation,
        commission,
        other,
        totalExp: ice + transportation + commission + other,
      };
    };

    let ice = 0;
    let transportation = 0;
    let commission = 0;
    let other = 0;

    scopedPurchases.forEach((p) => {
      const row = getRow(p);
      ice += row.ice;
      transportation += row.transportation;
      commission += row.commission;
      other += row.other;
    });

    return {
      purchaseExpenseBuckets: { ice, transportation, commission, other },
      getPurchaseExpenseRow: getRow,
    };
  }, [scopedPurchases, expenseTypes]);

  // Opening & Closing Stock from Inventory module (weighted average cost)
  const { openingStock, closingStock } = useMemo(() => {
    const isFullHistory = !filters.dateFrom && !filters.dateTo && !filters.financialYear && !filters.month;
    let closing = 0;
    let opening = 0;

    inventoryItems.forEach((item) => {
      if (item.isDeleted) return;
      const headId = invItemHeadMap.get(item.id);
      if (selectedHeadId !== 'ALL' && headId !== selectedHeadId) return;
      if (filters.speciesHeadIds.length > 0 && (!headId || !filters.speciesHeadIds.includes(headId))) return;

      const movs = inventoryCalculation.movementsByItem[item.id] || [];
      if (movs.length === 0) return;

      // Closing stock at end of period (or latest)
      const endMovs = filters.dateTo ? movs.filter((m) => m.date <= filters.dateTo) : movs;
      if (endMovs.length > 0) {
        closing += endMovs[endMovs.length - 1].balanceValue || 0;
      }

      // Opening stock = 0 when whole history is viewed; otherwise last balance before dateFrom
      if (!isFullHistory && filters.dateFrom) {
        const beforeMovs = movs.filter((m) => m.date < filters.dateFrom);
        if (beforeMovs.length > 0) {
          opening += beforeMovs[beforeMovs.length - 1].balanceValue || 0;
        }
      }
    });

    return { openingStock: opening, closingStock: closing };
  }, [inventoryItems, invItemHeadMap, inventoryCalculation, selectedHeadId, filters]);

  // Authoritative Sales Module calculation (line-item scoped by Species Head, broken down into Realized & Unrealized in USD and INR)
  const salesModuleRows = useMemo(() => {
    const activeHeadIds =
      selectedHeadId !== 'ALL'
        ? [selectedHeadId]
        : filters.speciesHeadIds;

    return salesInvoices
      .filter((inv) => {
        if (inv.isVoided) return false;
        if (filters.dateFrom && inv.invoiceDate < filters.dateFrom) return false;
        if (filters.dateTo && inv.invoiceDate > filters.dateTo) return false;
        if (filters.financialYear && inv.financialYear && inv.financialYear !== filters.financialYear) return false;
        if (filters.month && !inv.invoiceDate.startsWith(filters.month)) return false;
        if (filters.customerIds.length > 0 && !filters.customerIds.includes(inv.consigneeId)) return false;
        if (filters.invoiceNumbers.length > 0 && !filters.invoiceNumbers.includes(inv.invoiceNo)) return false;
        if (filters.portIds && filters.portIds.length > 0) {
          if (!inv.portOfDischargeId || !filters.portIds.includes(inv.portOfDischargeId)) return false;
        }
        return true;
      })
      .map((inv) => {
        const lines = inv.lineItems || [];
        const lineWeightSum = lines.reduce((s, l) => s + (Number(l.weightKg) || 0), 0);
        const lineUsdSum = lines.reduce((s, l) => s + (Number(l.amountCurrency) || 0), 0);
        const fullWeight = Number(inv.totalWeightKg) > 0 ? Number(inv.totalWeightKg) : lineWeightSum;
        const fullUsd = Number(inv.totalAmountCurrency) > 0 ? Number(inv.totalAmountCurrency) : lineUsdSum;

        let matchedWeight = fullWeight;
        let matchedUsd = fullUsd;
        const headNames: string[] = [];

        if (lines.length > 0) {
          const matchingLines =
            activeHeadIds.length === 0
              ? lines
              : lines.filter((l) => doesSalesLineMatchSpeciesHead(l, activeHeadIds, species, speciesHeads));
          if (matchingLines.length === 0) return null;

          if (activeHeadIds.length > 0 && matchingLines.length < lines.length) {
            matchedWeight = matchingLines.reduce((s, l) => s + (Number(l.weightKg) || 0), 0);
            matchedUsd = matchingLines.reduce((s, l) => s + (Number(l.amountCurrency) || 0), 0);
          }

          matchingLines.forEach((l) => {
            const resolved = resolveSpeciesHead(l.speciesId, l.productDescription, species, speciesHeads, l.hsCode);
            if (resolved.headName && !headNames.includes(resolved.headName)) {
              headNames.push(resolved.headName);
            }
          });
        } else {
          const resolved = resolveSpeciesHead(undefined, inv.commodityDescription, species, speciesHeads);
          if (activeHeadIds.length > 0 && !activeHeadIds.includes(resolved.headId)) return null;
          if (resolved.headName) headNames.push(resolved.headName);
        }

        const ratio =
          fullUsd > 0
            ? Math.min(1, Math.max(0, matchedUsd / fullUsd))
            : fullWeight > 0
            ? Math.min(1, Math.max(0, matchedWeight / fullWeight))
            : 1;

        const breakdown = getSettledInvoiceShortfallBreakdown(inv);
        const rawRealizedUSD =
          inv.totalRealizedCurrency !== undefined
            ? Number(inv.totalRealizedCurrency) || 0
            : Number(((Number(inv.advanceReceivedCurrency) || 0) + (Number(inv.balancePaymentAmountCurrency) || 0)).toFixed(2));
        let invRealizedUSD = Math.min(fullUsd, rawRealizedUSD);
        let invUnrealizedUSD = Math.max(0, breakdown.unrealizedBalanceUSD);

        const invExRate =
          (inv.exchangeRate || 0) > 0
            ? inv.exchangeRate
            : invRealizedUSD > 0 && (inv.totalRealizedINR || 0) > 0
            ? inv.totalRealizedINR / invRealizedUSD
            : 84.5;

        // Guard FY 2025-26 imported invoices where totalRealizedINR is populated without totalRealizedCurrency
        if (invRealizedUSD === 0 && (inv.totalRealizedINR || 0) > 0) {
          if (inv.realizationStatus === 'Fully Realized') {
            invRealizedUSD = fullUsd;
            invUnrealizedUSD = 0;
          } else if (invExRate > 0) {
            invRealizedUSD = Math.min(fullUsd, Number(((inv.totalRealizedINR || 0) / invExRate).toFixed(2)));
            invUnrealizedUSD = Math.max(0, Number((fullUsd - invRealizedUSD).toFixed(2)));
          }
        }

        const realizedUSD = Number((invRealizedUSD * ratio).toFixed(2));
        const unrealizedUSD = Number((invUnrealizedUSD * ratio).toFixed(2));
        const totalUSD = Number((realizedUSD + unrealizedUSD).toFixed(2));

        const invRealizedINR =
          (inv.totalRealizedINR || 0) > 0
            ? inv.totalRealizedINR
            : invRealizedUSD > 0
            ? invRealizedUSD * invExRate
            : 0;

        const realizedINR = Number((invRealizedINR * ratio).toFixed(2));
        const unrealizedINR = Number((unrealizedUSD * invExRate).toFixed(2));
        const totalINR = Number((realizedINR + unrealizedINR).toFixed(2));

        return {
          id: inv.id,
          invoiceNo: inv.invoiceNo,
          invoiceDate: inv.invoiceDate,
          speciesHeadName: headNames.join(' / ') || 'Export Seafood',
          weightKg: matchedWeight,
          ratio,
          realizedUSD,
          unrealizedUSD,
          totalUSD,
          realizedINR,
          unrealizedINR,
          totalINR,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [salesInvoices, species, speciesHeads, filters, selectedHeadId]);

  const scopedExpenses = useMemo(() => {
    const activeHeadIds =
      selectedHeadId !== 'ALL'
        ? [selectedHeadId]
        : filters.speciesHeadIds;
    const base = performanceExpenses.filter((e) => {
      if (e.isDeleted || e.isVoided) return false;
      if (filters.dateFrom && e.invoiceDate < filters.dateFrom) return false;
      if (filters.dateTo && e.invoiceDate > filters.dateTo) return false;
      if (filters.financialYear && e.financialYear && e.financialYear !== filters.financialYear) return false;
      if (filters.month && !e.invoiceDate.startsWith(filters.month)) return false;
      if (filters.customerIds.length > 0 && !filters.customerIds.includes(e.customerId)) return false;
      if (filters.invoiceNumbers.length > 0 && !filters.invoiceNumbers.includes(e.invoiceNo)) return false;
      if (filters.portIds && filters.portIds.length > 0) {
        const matchPort =
          (e.portOfLoadingId && filters.portIds.includes(e.portOfLoadingId)) ||
          (e.portOfDischargeId && filters.portIds.includes(e.portOfDischargeId));
        if (!matchPort) return false;
      }
      return true;
    });
    if (activeHeadIds.length === 0) return base;

    const salesRatioByInvoice = new Map(salesModuleRows.map((r) => [r.id, { ratio: r.ratio, weightKg: r.weightKg }]));

    return base
      .map((e) => {
        const salesSplit = salesRatioByInvoice.get(e.invoiceId);
        if (salesSplit) {
          const r = salesSplit.ratio;
          return {
            ...e,
            lineWeightKg: salesSplit.weightKg,
            eiaExpense: Number((e.eiaExpense * r).toFixed(2)),
            cartonExpense: Number((e.cartonExpense * r).toFixed(2)),
            cover: Number((e.cover * r).toFixed(2)),
            freight: Number((e.freight * r).toFixed(2)),
            courier: Number((e.courier * r).toFixed(2)),
            freezingCharge: Number((e.freezingCharge * r).toFixed(2)),
            ice: Number((e.ice * r).toFixed(2)),
            commissionBuyerAgent: Number(((e.commissionBuyerAgent || 0) * r).toFixed(2)),
            cnfChargesJeby: Number(((e.cnfChargesJeby || 0) * r).toFixed(2)),
            containerLoadingExpense: Number(((e.containerLoadingExpense || 0) * r).toFixed(2)),
            containerBata: Number(((e.containerBata || 0) * r).toFixed(2)),
            otherExpense: Number((e.otherExpense * r).toFixed(2)),
            grandTotal: Number((e.grandTotal * r).toFixed(2)),
          };
        }
        const hb = (e.headBreakdown || []).find((h) => activeHeadIds.includes(h.speciesHeadId));
        if (hb) {
          const r = hb.splitRatio;
          return {
            ...e,
            lineWeightKg: hb.weightKg,
            eiaExpense: Number((e.eiaExpense * r).toFixed(2)),
            cartonExpense: Number((e.cartonExpense * r).toFixed(2)),
            cover: Number((e.cover * r).toFixed(2)),
            freight: Number((e.freight * r).toFixed(2)),
            courier: Number((e.courier * r).toFixed(2)),
            freezingCharge: Number((e.freezingCharge * r).toFixed(2)),
            ice: Number((e.ice * r).toFixed(2)),
            commissionBuyerAgent: Number(((e.commissionBuyerAgent || 0) * r).toFixed(2)),
            cnfChargesJeby: Number(((e.cnfChargesJeby || 0) * r).toFixed(2)),
            containerLoadingExpense: Number(((e.containerLoadingExpense || 0) * r).toFixed(2)),
            containerBata: Number(((e.containerBata || 0) * r).toFixed(2)),
            otherExpense: Number((e.otherExpense * r).toFixed(2)),
            grandTotal: Number((e.grandTotal * r).toFixed(2)),
          };
        }
        return activeHeadIds.includes(e.speciesHeadId) ? e : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [performanceExpenses, filters, selectedHeadId, salesModuleRows]);

  const totalKg = useMemo(() => salesModuleRows.reduce((s, r) => s + r.weightKg, 0), [salesModuleRows]);

  const ledgerData = useMemo(() => {
    const salesRealizedINR = salesModuleRows.reduce((s, r) => s + r.realizedINR, 0);
    const salesRealizedUSD = salesModuleRows.reduce((s, r) => s + r.realizedUSD, 0);
    const salesUnrealizedINR = salesModuleRows.reduce((s, r) => s + r.unrealizedINR, 0);
    const salesUnrealizedUSD = salesModuleRows.reduce((s, r) => s + r.unrealizedUSD, 0);
    const salesTotal = salesRealizedINR + salesUnrealizedINR;
    const salesTotalUSD = salesRealizedUSD + salesUnrealizedUSD;
    const drawbackTotal = scopedSales.reduce((s, r) => s + (r.drawbackReceived || 0), 0);
    const rodtepTotal = scopedSales.reduce((s, r) => s + (r.rodtepReceived || 0), 0);
    const purchaseTotal = scopedPurchases.reduce((s, p) => s + (p.grossPurchaseValue ?? p.purchaseValue ?? 0), 0);

    const eia = scopedExpenses.reduce((s, e) => s + e.eiaExpense, 0);
    const carton = scopedExpenses.reduce((s, e) => s + e.cartonExpense, 0);
    const cover = scopedExpenses.reduce((s, e) => s + e.cover, 0);
    const freight = scopedExpenses.reduce((s, e) => s + e.freight, 0);
    const courier = scopedExpenses.reduce((s, e) => s + e.courier, 0);
    const freezing = scopedExpenses.reduce((s, e) => s + e.freezingCharge, 0);
    const iceInv = scopedExpenses.reduce((s, e) => s + e.ice, 0);
    const commissionBuyerAgentInv = scopedExpenses.reduce((s, e) => s + (e.commissionBuyerAgent || 0), 0);
    const cnfChargesJebyInv = scopedExpenses.reduce((s, e) => s + (e.cnfChargesJeby || 0), 0);
    const containerLoadingExpenseInv = scopedExpenses.reduce((s, e) => s + (e.containerLoadingExpense || 0), 0);
    const containerBataInv = scopedExpenses.reduce((s, e) => s + (e.containerBata || 0), 0);
    const otherInv = scopedExpenses.reduce((s, e) => s + e.otherExpense, 0);

    const totalPurchaseSideExp =
      purchaseExpenseBuckets.ice +
      purchaseExpenseBuckets.transportation +
      purchaseExpenseBuckets.commission +
      purchaseExpenseBuckets.other;
    const totalInvoiceExp =
      eia +
      carton +
      cover +
      freight +
      courier +
      freezing +
      iceInv +
      commissionBuyerAgentInv +
      cnfChargesJebyInv +
      containerLoadingExpenseInv +
      containerBataInv +
      otherInv;

    const profitLoss =
      salesTotal +
      drawbackTotal +
      rodtepTotal +
      closingStock -
      openingStock -
      purchaseTotal -
      totalPurchaseSideExp -
      totalInvoiceExp;

    const rows: LedgerLine[] = [
      { id: 'sales_realized', particulars: 'Sales — Realized', amount: salesRealizedINR, usdAmount: salesRealizedUSD, drillType: 'sales_realized' },
      { id: 'sales_unrealized', particulars: 'Sales — Unrealized', amount: salesUnrealizedINR, usdAmount: salesUnrealizedUSD, drillType: 'sales_unrealized' },
      { id: 'sales', particulars: 'Total Sales (Realized + Unrealized)', amount: salesTotal, usdAmount: salesTotalUSD, isSubtotal: true, drillType: 'sales' },
      { id: 'drawback', particulars: 'Drawback', amount: drawbackTotal, drillType: 'drawback' },
      { id: 'rodtep', particulars: 'RoTDEP', amount: rodtepTotal, drillType: 'rodtep' },
      { id: 'closing', particulars: 'Closing Stock', amount: closingStock, drillType: 'closing_stock' },
      { id: 'opening', particulars: 'Opening Stock (Less)', amount: openingStock, isDeduction: true, drillType: 'opening_stock' },
      { id: 'less_div', particulars: 'Less:', amount: null, isDivider: true },
      { id: 'purchase', particulars: 'Purchase', amount: purchaseTotal, isDeduction: true, drillType: 'purchase' },
      { id: 'pur_ice', particulars: 'Ice (Purchase)', amount: purchaseExpenseBuckets.ice, isDeduction: true, drillType: 'purchase_exp' },
      { id: 'pur_trans', particulars: 'Transportation (Purchase)', amount: purchaseExpenseBuckets.transportation, isDeduction: true, drillType: 'purchase_exp' },
      { id: 'pur_comm', particulars: 'Commission (Purchase)', amount: purchaseExpenseBuckets.commission, isDeduction: true, drillType: 'purchase_exp' },
      { id: 'pur_other', particulars: 'Other (Purchase)', amount: purchaseExpenseBuckets.other, isDeduction: true, drillType: 'purchase_exp' },
      { id: 'eia', particulars: 'EIA Expense', amount: eia, isDeduction: true, drillType: 'invoice_exp', expenseField: 'eiaExpense' },
      { id: 'carton', particulars: 'Carton ', amount: carton, isDeduction: true, drillType: 'invoice_exp', expenseField: 'cartonExpense' },
      { id: 'cover', particulars: 'Cover', amount: cover, isDeduction: true, drillType: 'invoice_exp', expenseField: 'cover' },
      { id: 'freight', particulars: 'Freight', amount: freight, isDeduction: true, drillType: 'invoice_exp', expenseField: 'freight' },
      { id: 'courier', particulars: 'Courier', amount: courier, isDeduction: true, drillType: 'invoice_exp', expenseField: 'courier' },
      { id: 'freezing', particulars: 'Freezing Charge', amount: freezing, isDeduction: true, drillType: 'invoice_exp', expenseField: 'freezingCharge' },
      { id: 'ice', particulars: 'Ice', amount: iceInv, isDeduction: true, drillType: 'invoice_exp', expenseField: 'ice' },
      { id: 'commission_buyer_agent', particulars: 'Commission (Buyer Agent)', amount: commissionBuyerAgentInv, isDeduction: true, drillType: 'invoice_exp', expenseField: 'commissionBuyerAgent' },
      { id: 'cnf_charges_jeby', particulars: 'C&F Charges (Jeby)', amount: cnfChargesJebyInv, isDeduction: true, drillType: 'invoice_exp', expenseField: 'cnfChargesJeby' },
      { id: 'container_loading_expense', particulars: 'Container Loading Expense', amount: containerLoadingExpenseInv, isDeduction: true, drillType: 'invoice_exp', expenseField: 'containerLoadingExpense' },
      { id: 'container_bata', particulars: 'Container Bata', amount: containerBataInv, isDeduction: true, drillType: 'invoice_exp', expenseField: 'containerBata' },
      { id: 'other', particulars: 'Other Expense', amount: otherInv, isDeduction: true, drillType: 'invoice_exp', expenseField: 'otherExpense' },
      { id: 'profit', particulars: 'Profit/(Loss)', amount: profitLoss, isTotal: true },
    ];

    return {
      rows,
      salesTotal,
      salesTotalUSD,
      salesRealizedINR,
      salesRealizedUSD,
      salesUnrealizedINR,
      salesUnrealizedUSD,
      profitLoss,
      totalPurchaseSideExp,
      totalInvoiceExp,
      purchaseTotal,
      drawbackTotal,
      rodtepTotal,
    };
  }, [salesModuleRows, scopedSales, scopedPurchases, scopedExpenses, purchaseExpenseBuckets, closingStock, openingStock]);

  if (!permissions.canViewPerformanceLedger) {
    return (
      <div className="glass-surface-regular rounded-2xl p-8 text-center space-y-2 border border-rose-200">
        <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
        <h2 className="text-lg font-bold text-ink-900">Access Restricted</h2>
        <p className="text-sm text-ink-600">
          Species-Head Sales Ledger and Profit/(Loss) figures are restricted for Junior Accountant role.
        </p>
      </div>
    );
  }

  const maxBar = Math.max(
    ledgerData.salesTotal,
    Math.abs(ledgerData.profitLoss),
    ledgerData.purchaseTotal,
    1
  );

  const waterfallSegments = [
    { label: 'Sales', value: ledgerData.salesTotal, color: 'bg-emerald-500' },
    { label: '+ Drawback & RoTDEP', value: ledgerData.drawbackTotal + ledgerData.rodtepTotal, color: 'bg-sky-500' },
    { label: '+ Closing Stock', value: closingStock, color: 'bg-teal-500' },
    { label: '- Opening Stock', value: -openingStock, color: 'bg-amber-500' },
    { label: '- Purchase & Pur. Exp', value: -(ledgerData.purchaseTotal + ledgerData.totalPurchaseSideExp), color: 'bg-rose-500' },
    { label: '- Direct Invoice Exp', value: -ledgerData.totalInvoiceExp, color: 'bg-orange-500' },
    { label: 'Profit / (Loss)', value: ledgerData.profitLoss, color: ledgerData.profitLoss >= 0 ? 'bg-emerald-700' : 'bg-red-600' },
  ];

  const handleExportPdf = () => {
    const headers = ['Particulars', 'Amount (USD)', 'Amount (INR)', 'Per Kg (INR)', '% of Sales'];
    const rows = ledgerData.rows.map((r) => [
      r.particulars,
      r.isDivider || r.usdAmount === undefined || r.usdAmount === null ? '' : formatUSD(r.usdAmount),
      r.isDivider || r.amount === null ? '' : formatINR(r.amount, true),
      r.isDivider || r.amount === null || totalKg <= 0 ? '' : formatINR(r.amount / totalKg, true),
      r.isDivider || r.amount === null || ledgerData.salesTotal <= 0
        ? ''
        : `${((r.amount / ledgerData.salesTotal) * 100).toFixed(2)}%`,
    ]);
    printPdfReport(ledgerTitle, headers, rows);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={ledgerTitle}
        subtitle="Part 3 — Live P&L Ledger from Sales, Purchase, Direct Expenses & Inventory Valuation"
        primaryAction={{
          label: 'Export Excel',
          icon: FileSpreadsheet,
          onClick: () => exportLedgerExcel(ledgerTitle, ledgerData.rows),
        }}
        secondaryActions={[{ label: 'Export PDF', icon: Printer, onClick: handleExportPdf }]}
      />

      <div className="glass-surface-regular rounded-2xl border border-white/80 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <label className="text-xs font-bold text-ink-600 uppercase">Select Species Head:</label>
          <select
            value={selectedHeadId}
            onChange={(e) => setSelectedHeadId(e.target.value)}
            className="px-3 py-2 text-sm font-semibold bg-white border border-gray-200 rounded-xl focus:outline-hidden focus:border-rose-500"
          >
            <option value="ALL">Consolidated — All Species Heads</option>
            {speciesHeads.map((sh) => (
              <option key={sh.id} value={sh.id}>
                {sh.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span className="text-ink-500">
            Shipped Qty: <strong className="text-ink-900">{totalKg.toLocaleString('en-IN', { maximumFractionDigits: 2 })} Kg</strong>
          </span>
          <span className="text-ink-500">
            Sales (USD): <strong className="text-ink-900">{formatUSD(ledgerData.salesTotalUSD)}</strong>
          </span>
          <span className="text-ink-500">
            Sales (INR): <strong className="text-ink-900">{formatINR(ledgerData.salesTotal, true)}</strong>
          </span>
          <span className={`font-bold flex items-center gap-1 ${ledgerData.profitLoss >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
            {ledgerData.profitLoss >= 0 ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
            Net: {formatINR(ledgerData.profitLoss, true)}
          </span>
        </div>
      </div>

      <PerformanceFilterBar showExpenseStatus={false} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Main Ledger Table */}
        <div className="lg:col-span-2 glass-surface-regular rounded-2xl border border-white/80 shadow-xs overflow-hidden">
          <div className="px-5 py-3 bg-rose-900 text-white font-bold text-sm flex justify-between items-center">
            <span>{ledgerTitle}</span>
            <span className="text-xs font-normal text-rose-200">Click any row to drill down</span>
          </div>
          <table className="w-full text-xs border-collapse bg-white">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-ink-700 font-bold">
                <th className="px-4 py-2.5 text-left">Particulars</th>
                <th className="px-4 py-2.5 text-right">Amount (USD)</th>
                <th className="px-4 py-2.5 text-right">Amount (INR)</th>
                <th className="px-4 py-2.5 text-right">Per Kg</th>
                <th className="px-4 py-2.5 text-right">% of Sales</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {ledgerData.rows.map((row) => {
                if (row.isDivider) {
                  return (
                    <tr key={row.id} className="bg-gray-100">
                      <td colSpan={5} className="px-4 py-1.5 font-extrabold text-ink-600 uppercase tracking-wider text-[11px]">
                        {row.particulars}
                      </td>
                    </tr>
                  );
                }

                const amt = row.amount ?? 0;
                const perKg = totalKg > 0 ? amt / totalKg : 0;
                const pctSales = ledgerData.salesTotal > 0 ? (amt / ledgerData.salesTotal) * 100 : 0;
                const isLoss = row.isTotal && amt < 0;
                const isProfit = row.isTotal && amt >= 0;

                return (
                  <tr
                    key={row.id}
                    onClick={() => row.drillType && setDrillLine(row)}
                    className={`${
                      row.isTotal
                        ? isLoss
                          ? 'bg-red-50/70 font-extrabold text-sm border-t-2 border-red-200'
                          : 'bg-emerald-50/70 font-extrabold text-sm border-t-2 border-emerald-200'
                        : row.isSubtotal
                        ? 'bg-sky-50/60 font-bold border-b border-sky-200'
                        : row.drillType
                        ? 'hover:bg-rose-50/40 cursor-pointer transition-colors'
                        : ''
                    }`}
                  >
                    <td className="px-4 py-2.5 font-semibold text-ink-900">{row.particulars}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-ink-800">
                      {row.usdAmount !== undefined && row.usdAmount !== null ? formatUSD(row.usdAmount) : '—'}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-mono font-bold ${
                        isLoss
                          ? 'text-red-700'
                          : isProfit
                          ? 'text-emerald-700'
                          : row.isDeduction
                          ? 'text-ink-700'
                          : 'text-ink-900'
                      }`}
                    >
                      {formatINR(amt, true)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-ink-500 font-mono">
                      {totalKg > 0 ? formatINR(perKg, true) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right text-ink-500 font-mono">
                      {ledgerData.salesTotal > 0 ? `${pctSales.toFixed(1)}%` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Waterfall Chart */}
        <div className="glass-surface-regular rounded-2xl border border-white/80 p-5 space-y-4 shadow-xs h-fit">
          <div>
            <h3 className="text-sm font-bold text-ink-900">Profit Waterfall</h3>
            <p className="text-xs text-ink-500">From Sales through Costs to Net Profit/(Loss)</p>
          </div>
          <div className="space-y-3">
            {waterfallSegments.map((seg) => {
              const widthPct = Math.min(100, Math.max(2, (Math.abs(seg.value) / maxBar) * 100));
              return (
                <div key={seg.label} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-ink-700">{seg.label}</span>
                    <span className={`font-mono font-bold ${seg.value < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {formatINR(seg.value, true)}
                    </span>
                  </div>
                  <div className="w-full h-3 bg-gray-100 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${seg.color}`} style={{ width: `${widthPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Drill-down Modal */}
      {drillLine && (
        <div className="fixed inset-0 z-50 bg-ink-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[80vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b flex items-center justify-between bg-rose-50/50">
              <div>
                <h3 className="text-base font-bold text-ink-900">Drill-Down: {drillLine.particulars}</h3>
                <p className="text-xs text-ink-500">Total: {formatINR(drillLine.amount ?? 0, true)}</p>
              </div>
              <button onClick={() => setDrillLine(null)} className="text-ink-400 hover:text-ink-900">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto text-xs">
              {(drillLine.drillType === 'sales' || drillLine.drillType === 'sales_realized' || drillLine.drillType === 'sales_unrealized') && (
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="bg-gray-50 border-b text-ink-700">
                      <th className="p-2 text-left">Inv No.</th>
                      <th className="p-2 text-left">Date</th>
                      <th className="p-2 text-left">Species Head</th>
                      <th className="p-2 text-right">Kg</th>
                      <th className="p-2 text-right">Amount (USD)</th>
                      <th className="p-2 text-right">Amount (INR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {salesModuleRows
                      .filter((r) =>
                        drillLine.drillType === 'sales_realized'
                          ? r.realizedUSD > 0 || r.realizedINR > 0
                          : drillLine.drillType === 'sales_unrealized'
                          ? r.unrealizedUSD > 0 || r.unrealizedINR > 0
                          : true
                      )
                      .map((r) => (
                        <tr key={r.id}>
                          <td className="p-2 font-mono font-bold text-rose-800">{r.invoiceNo}</td>
                          <td className="p-2">{formatDDMMYYYY(r.invoiceDate)}</td>
                          <td className="p-2">{r.speciesHeadName}</td>
                          <td className="p-2 text-right">{r.weightKg.toFixed(2)}</td>
                          <td className="p-2 text-right font-semibold">
                            {formatUSD(
                              drillLine.drillType === 'sales_realized'
                                ? r.realizedUSD
                                : drillLine.drillType === 'sales_unrealized'
                                ? r.unrealizedUSD
                                : r.totalUSD
                            )}
                          </td>
                          <td className="p-2 text-right font-bold">
                            {formatINR(
                              drillLine.drillType === 'sales_realized'
                                ? r.realizedINR
                                : drillLine.drillType === 'sales_unrealized'
                                ? r.unrealizedINR
                                : r.totalINR
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}

              {(drillLine.drillType === 'drawback' || drillLine.drillType === 'rodtep') && (
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="bg-gray-50 border-b text-ink-700">
                      <th className="p-2 text-left">Inv No.</th>
                      <th className="p-2 text-left">Date</th>
                      <th className="p-2 text-left">Species Head</th>
                      <th className="p-2 text-right">Kg</th>
                      <th className="p-2 text-right">Amount (INR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {scopedSales.map((s) => (
                      <tr key={s.id}>
                        <td className="p-2 font-mono font-bold text-rose-800">{s.invoiceNo}</td>
                        <td className="p-2">{formatDDMMYYYY(s.invoiceDate)}</td>
                        <td className="p-2">{s.speciesHeadName}</td>
                        <td className="p-2 text-right">{s.weightKg.toFixed(2)}</td>
                        <td className="p-2 text-right font-bold">
                          {formatINR(
                            drillLine.drillType === 'sales'
                              ? s.salesAmountINR
                              : drillLine.drillType === 'drawback'
                              ? s.drawbackReceived
                              : s.rodtepReceived
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {drillLine.drillType === 'invoice_exp' && (
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="bg-gray-50 border-b text-ink-700">
                      <th className="p-2 text-left">Inv No.</th>
                      <th className="p-2 text-left">Date</th>
                      <th className="p-2 text-left">Species Head</th>
                      <th className="p-2 text-right">Amount (INR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {scopedExpenses.map((e) => (
                      <tr key={e.id}>
                        <td className="p-2 font-mono font-bold text-rose-800">{e.invoiceNo}</td>
                        <td className="p-2">{formatDDMMYYYY(e.invoiceDate)}</td>
                        <td className="p-2">{e.speciesHeadName}</td>
                        <td className="p-2 text-right font-bold">
                          {formatINR(Number((e as any)[drillLine.expenseField || 'grandTotal']) || 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {(drillLine.drillType === 'purchase' || drillLine.drillType === 'purchase_exp') && (
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="bg-gray-50 border-b text-ink-700">
                      <th className="p-2 text-left">Purchase ID</th>
                      <th className="p-2 text-left">Date</th>
                      <th className="p-2 text-left">Species</th>
                      <th className="p-2 text-right">Kg</th>
                      <th className="p-2 text-right">Purchase Value</th>
                      <th className="p-2 text-right">Ice</th>
                      <th className="p-2 text-right">Transport</th>
                      <th className="p-2 text-right">Commission</th>
                      <th className="p-2 text-right">Other Exp</th>
                      <th className="p-2 text-right">Total Direct Cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {scopedPurchases.map((p) => {
                      const purVal = p.grossPurchaseValue ?? p.purchaseValue ?? 0;
                      const exp = getPurchaseExpenseRow(p);
                      const resolved = resolvePurchaseSpeciesHead(p, purchaseSpecies, speciesHeads, species);
                      const spLabel = resolved.species?.name || resolved.headName;
                      return (
                        <tr key={p.id}>
                          <td className="p-2 font-mono font-bold text-rose-800">{p.purchaseId}</td>
                          <td className="p-2">{formatDDMMYYYY(p.purchaseDate)}</td>
                          <td className="p-2">{spLabel}</td>
                          <td className="p-2 text-right">{p.weightKg.toFixed(2)}</td>
                          <td className="p-2 text-right font-bold">{formatINR(purVal)}</td>
                          <td className="p-2 text-right">{formatINR(exp.ice)}</td>
                          <td className="p-2 text-right">{formatINR(exp.transportation)}</td>
                          <td className="p-2 text-right">{formatINR(exp.commission)}</td>
                          <td className="p-2 text-right">{formatINR(exp.other)}</td>
                          <td className="p-2 text-right font-bold text-ink-900">{formatINR(purVal + exp.totalExp)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-gray-50 border-t-2 font-bold text-ink-900">
                      <td className="p-2" colSpan={3}>Total ({scopedPurchases.length} lots)</td>
                      <td className="p-2 text-right">
                        {scopedPurchases.reduce((s, p) => s + (p.weightKg || 0), 0).toFixed(2)}
                      </td>
                      <td className="p-2 text-right">{formatINR(ledgerData.purchaseTotal)}</td>
                      <td className="p-2 text-right">{formatINR(purchaseExpenseBuckets.ice)}</td>
                      <td className="p-2 text-right">{formatINR(purchaseExpenseBuckets.transportation)}</td>
                      <td className="p-2 text-right">{formatINR(purchaseExpenseBuckets.commission)}</td>
                      <td className="p-2 text-right">{formatINR(purchaseExpenseBuckets.other)}</td>
                      <td className="p-2 text-right">
                        {formatINR(ledgerData.purchaseTotal + ledgerData.totalPurchaseSideExp)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              )}

              {(drillLine.drillType === 'closing_stock' || drillLine.drillType === 'opening_stock') && (
                <p className="text-ink-600">
                  Derived directly from the Inventory module&apos;s perpetual weighted-average valuation across items mapped to this species head.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
