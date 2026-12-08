import React, { useState, useMemo, useEffect } from 'react';
import { useData } from '../../context/DataContext';
import { SalesInvoice } from '../../types';
import { formatINR, formatKg, formatForwardRate } from '../../utils/calculations';
import { getSettledInvoiceShortfallBreakdown } from '../../utils/collectionAnalysis';
import { resolveInvoiceDestinationCountry } from '../../utils/portDeduplication';
import { normalizeProductBaseName, findBestMatchingSpecies } from '../../utils/productMatching';
import { inferSpeciesHeadFromName } from '../../data/speciesHeadsData';
import { convertToCSV, downloadFile } from '../../utils/exportUtils';
import { PageHeader } from '../common/PageHeader';
import { BentoCard } from '../common/BentoCard';
import { MultiSelectFilter } from '../common/MultiSelectFilter';
import { StatusBadge } from '../common/StatusBadge';
import { PaginationControls } from '../common/PaginationControls';
import { RealizationModal } from './RealizationModal';
import { Carousel } from '../common/Carousel';
import { ChartSlideCard } from '../common/ChartSlideCard';
import {
  TrendingUp,
  Anchor,
  Users,
  BadgeDollarSign,
  PlusCircle,
  Filter,
  Layers,
  ArrowUpRight,
  ArrowRight,
  X,
  FileText,
  Ship,
  DollarSign,
  CheckCircle2,
  Download,
  Search,
  Boxes,
  ArrowUpDown,
  Table,
  LayoutGrid,
  Clock,
  Globe,
  BarChart3,
  Fish
} from 'lucide-react';

export const SalesDashboard: React.FC<{ onNavigate?: (tab: string) => void }> = ({ onNavigate }) => {
  const { salesInvoices, customers, ports, species, speciesHeads } = useData();

  // Multi-Filter States (all combinable)
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<string[]>([]);
  const [selectedSpeciesHeadIds, setSelectedSpeciesHeadIds] = useState<string[]>([]);
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [selectedPolIds, setSelectedPolIds] = useState<string[]>([]);
  const [selectedPodIds, setSelectedPodIds] = useState<string[]>([]);
  const [selectedCountries, setSelectedCountries] = useState<string[]>([]);
  const [selectedCurrencies, setSelectedCurrencies] = useState<string[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [kpiViewMode, setKpiViewMode] = useState<'carousel' | 'grid'>('carousel');

  // Product Share Matrix State
  const [matrixSearch, setMatrixSearch] = useState('');
  const [matrixSortBy, setMatrixSortBy] = useState<'value' | 'weight' | 'rate' | 'shipments' | 'name'>('value');
  const [matrixSortDir, setMatrixSortDir] = useState<'asc' | 'desc'>('desc');
  const [matrixViewMode, setMatrixViewMode] = useState<'table' | 'cards'>('table');

  // Pending Outstanding List States & Target Modal
  const [realizationTarget, setRealizationTarget] = useState<SalesInvoice | null>(null);
  const [outstandingSearch, setOutstandingSearch] = useState('');
  const [outstandingStatusFilter, setOutstandingStatusFilter] = useState<'all' | 'not-realized' | 'partially-realized' | 'overdue'>('all');
  const [outstandingSortBy, setOutstandingSortBy] = useState<'amount-desc' | 'amount-asc' | 'days-desc' | 'days-asc' | 'date-desc' | 'inv-asc'>('amount-desc');
  const [outstandingPage, setOutstandingPage] = useState(1);
  const [outstandingPageSize, setOutstandingPageSize] = useState(10);

  // Lookups
  const customerMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const portMap = useMemo(() => new Map(ports.map((p) => [p.id, p])), [ports]);
  const speciesMap = useMemo(() => new Map(species.map((sp) => [sp.id, sp])), [species]);

  // Options for MultiSelectFilter
  const customerOptions = useMemo(
    () => customers.map((c) => ({ id: c.id, label: c.name, subLabel: c.country })),
    [customers]
  );

  // Species Head Options for MultiSelectFilter
  const speciesHeadOptions = useMemo(() => {
    return speciesHeads.map((h) => {
      const count = species.filter((sp) => sp.speciesHeadId === h.id || sp.speciesHeadName === h.name).length;
      return {
        id: h.id,
        label: h.name,
        subLabel: h.category,
        badge: `${count} prods`
      };
    });
  }, [speciesHeads, species]);

  // Comprehensive Product Options for MultiSelectFilter (Registered Master + Historical Invoice Products)
  const productOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: { id: string; label: string; subLabel?: string; badge?: string }[] = [];

    // 1. Registered Commercial Products from Species Master
    species.forEach((sp) => {
      seen.add(sp.id.toLowerCase());
      seen.add(sp.name.trim().toLowerCase());
      options.push({
        id: sp.id,
        label: sp.name,
        subLabel: sp.scientificName || (sp.hsCode ? `HS ${sp.hsCode}` : undefined),
        badge: sp.hsCode ? `HS ${sp.hsCode}` : sp.code || undefined
      });
    });

    // 2. Any additional distinct unlinked product items/descriptions from sales invoices
    salesInvoices.forEach((inv) => {
      inv.lineItems.forEach((l) => {
        if (l.speciesId && speciesMap.has(l.speciesId)) return;
        const desc = (l.productDescription || '').trim();
        if (desc && !seen.has(desc.toLowerCase())) {
          seen.add(desc.toLowerCase());
          options.push({
            id: desc,
            label: desc,
            subLabel: l.hsCode ? `HS ${l.hsCode}` : undefined,
            badge: 'Invoice Item'
          });
        }
      });
    });

    return options.sort((a, b) => a.label.localeCompare(b.label));
  }, [species, speciesMap, salesInvoices]);

  const polOptions = useMemo(
    () => ports.map((p) => ({ id: p.id, label: `${p.code} - ${p.name}`, subLabel: p.country })),
    [ports]
  );

  const podOptions = useMemo(
    () => ports.map((p) => ({ id: p.id, label: `${p.code} - ${p.name}`, subLabel: p.country })),
    [ports]
  );

  const countryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    salesInvoices.forEach((inv) => {
      if (inv.isVoided) return;
      const country = resolveInvoiceDestinationCountry(
        inv,
        customerMap.get(inv.consigneeId)?.country,
        portMap.get(inv.portOfDischargeId)?.country,
        portMap.get(inv.finalDestinationId)?.country
      );
      if (country) counts.set(country, (counts.get(country) || 0) + 1);
    });
    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([country, count]) => ({
        id: country,
        label: country,
        badge: `${count} inv`
      }));
  }, [salesInvoices, customerMap, portMap]);

  const currencyOptions = useMemo(
    () => [
      { id: 'USD', label: 'USD ($)', subLabel: 'US Dollar' },
      { id: 'EUR', label: 'EUR (€)', subLabel: 'Euro' },
      { id: 'GBP', label: 'GBP (£)', subLabel: 'British Pound' },
      { id: 'JPY', label: 'JPY (¥)', subLabel: 'Japanese Yen' }
    ],
    []
  );

  const statusOptions = useMemo(
    () => [
      { id: 'Not Realized', label: 'Not Realized', subLabel: 'Awaiting remittance' },
      { id: 'Partially Realized', label: 'Partially Realized', subLabel: 'Advance credited' },
      { id: 'Fully Realized', label: 'Fully Realized', subLabel: '100% settled' }
    ],
    []
  );

  // Strict line-level product matcher (prevents cross-matching products that share HS codes or substrings like "Frozen Squid")
  const doesLineMatchProduct = (l: SalesInvoice['lineItems'][number], productIds: string[]): boolean => {
    if (productIds.length === 0) return true;
    const sp = speciesMap.get(l.speciesId);
    const lineDesc = (l.productDescription || '').trim().toLowerCase();
    const spName = (sp?.name || '').trim().toLowerCase();
    const lineBase = normalizeProductBaseName(lineDesc);
    const bestSp = lineDesc ? findBestMatchingSpecies(lineDesc, species) : undefined;
    const spBase = sp ? normalizeProductBaseName(sp.name) : '';
    const spMatchesLine =
      Boolean(spBase) &&
      (spBase === lineBase || lineBase.startsWith(spBase + ' ') || lineBase.includes(' ' + spBase + ' '));

    return productIds.some((pId) => {
      const opt = productOptions.find((o) => o.id === pId);
      const targetLabel = (opt?.label || pId).trim().toLowerCase();
      const targetBase = normalizeProductBaseName(targetLabel);

      if (l.speciesId === pId) return true;
      if (sp?.id === pId) return true;
      if (sp?.code && sp.code.toLowerCase() === pId.toLowerCase()) return true;
      if (lineDesc && lineDesc === targetLabel) return true;
      if (spName && spName === targetLabel) return true;

      // If line was unlinked OR mis-linked to a generic/non-matching species, match via normalized base description
      if ((!sp || !spMatchesLine) && bestSp && bestSp.id === pId) return true;
      if (!sp && lineBase && targetBase && lineBase === targetBase) return true;
      return false;
    });
  };

  const doesLineMatchSpeciesHead = (l: SalesInvoice['lineItems'][number], headIds: string[]): boolean => {
    if (headIds.length === 0) return true;

    // 1. Direct parity with Products filter: any line matching a product assigned to the selected Species Head(s) must match
    const headNameSet = new Set(
      headIds
        .map((id) => speciesHeads.find((h) => h.id === id)?.name.trim().toLowerCase())
        .filter(Boolean) as string[]
    );
    const headProducts = species.filter(
      (s) =>
        (s.speciesHeadId && headIds.includes(s.speciesHeadId)) ||
        (s.speciesHeadName && headNameSet.has(s.speciesHeadName.trim().toLowerCase()))
    );
    const headProductIds = headProducts.map((s) => s.id);
    if (headProductIds.length > 0 && doesLineMatchProduct(l, headProductIds)) {
      return true;
    }

    // 2. Fallback inference by description, species name, collapsed base name, or HSN
    const sp = speciesMap.get(l.speciesId);
    const lineHs = (l.hsCode || sp?.hsCode || '').trim();
    const inferred = inferSpeciesHeadFromName(`${l.productDescription || ''} ${sp?.name || ''}`, lineHs);
    const spHeadId = sp?.speciesHeadId || inferred?.speciesHeadId;
    const spHeadName = (sp?.speciesHeadName || inferred?.speciesHeadName || '').toLowerCase();
    const spNameLower = (sp?.name || '').toLowerCase();
    const descLower = (l.productDescription || '').toLowerCase();
    const spNorm = spNameLower.replace(/[^a-z0-9]/g, '');
    const descNorm = descLower.replace(/[^a-z0-9]/g, '');
    const lineCollapsed = normalizeProductBaseName(descLower).replace(/\s+/g, '');

    if (
      !sp?.speciesHeadId &&
      lineCollapsed &&
      headProducts.some((hp) => {
        const hpCollapsed = normalizeProductBaseName(hp.name).replace(/\s+/g, '');
        return Boolean(hpCollapsed) && lineCollapsed === hpCollapsed;
      })
    ) {
      return true;
    }

    return headIds.some((selectedHeadId) => {
      const headObj = speciesHeads.find((h) => h.id === selectedHeadId);
      const headNameLower = headObj ? headObj.name.toLowerCase() : '';
      const headNorm = headNameLower.replace(/[^a-z0-9]/g, '');
      const hsRibbonfishMatch = (selectedHeadId === 'sh-001' || headNameLower.includes('ribbon')) && lineHs === '03038930';
      return (
        spHeadId === selectedHeadId ||
        hsRibbonfishMatch ||
        (spHeadName && headNameLower && spHeadName === headNameLower) ||
        (headNameLower && (descLower.includes(headNameLower) || spNameLower.includes(headNameLower))) ||
        (headNorm.length >= 4 && (descNorm.includes(headNorm) || spNorm.includes(headNorm)))
      );
    });
  };

  const hasLineLevelFilter = selectedProductIds.length > 0 || selectedSpeciesHeadIds.length > 0;

  const doesLineMatchActiveFilters = (l: SalesInvoice['lineItems'][number]): boolean =>
    doesLineMatchProduct(l, selectedProductIds) && doesLineMatchSpeciesHead(l, selectedSpeciesHeadIds);

  // Combinable Multi-Filtering
  const filteredInvoices = useMemo(() => {
    return salesInvoices.filter((inv) => {
      if (inv.isVoided) return false;

      if (startDate && inv.invoiceDate < startDate) return false;
      if (endDate && inv.invoiceDate > endDate) return false;
      if (
        selectedCustomerIds.length > 0 &&
        !selectedCustomerIds.includes(inv.consigneeId) &&
        !(inv.buyerId && selectedCustomerIds.includes(inv.buyerId))
      ) {
        return false;
      }
      if (selectedPolIds.length > 0 && !selectedPolIds.includes(inv.portOfLoadingId)) return false;
      if (selectedPodIds.length > 0 && !selectedPodIds.includes(inv.portOfDischargeId)) return false;
      if (selectedCountries.length > 0) {
        const invCountry = resolveInvoiceDestinationCountry(
          inv,
          customerMap.get(inv.consigneeId)?.country,
          portMap.get(inv.portOfDischargeId)?.country,
          portMap.get(inv.finalDestinationId)?.country
        );
        if (!invCountry || !selectedCountries.includes(invCountry)) return false;
      }
      if (selectedCurrencies.length > 0 && !selectedCurrencies.includes(inv.currency)) return false;
      if (selectedStatuses.length > 0 && !selectedStatuses.includes(inv.realizationStatus)) return false;

      if (selectedProductIds.length > 0) {
        const lineMatch = inv.lineItems && inv.lineItems.length > 0
          ? inv.lineItems.some((l) => doesLineMatchProduct(l, selectedProductIds))
          : false;

        if (!lineMatch) {
          // Fallback to invoice-level commodity only when invoice has no lineItems
          const commDesc = (inv.commodityDescription || '').trim().toLowerCase();
          const hasCommodityMatch =
            (!inv.lineItems || inv.lineItems.length === 0) &&
            Boolean(commDesc) &&
            selectedProductIds.some((pId) => {
              const opt = productOptions.find((o) => o.id === pId);
              const targetLabel = (opt?.label || pId).trim().toLowerCase();
              return commDesc === targetLabel;
            });
          if (!hasCommodityMatch) return false;
        }
      }

      if (selectedSpeciesHeadIds.length > 0) {
        const lineMatch = inv.lineItems?.some((l) => doesLineMatchSpeciesHead(l, selectedSpeciesHeadIds));
        if (!lineMatch) {
          const commDesc = inv.commodityDescription || '';
          const commLower = commDesc.toLowerCase();
          const commNorm = commLower.replace(/[^a-z0-9]/g, '');
          const inferredComm = inferSpeciesHeadFromName(commDesc);
          const hasCommodityHead = selectedSpeciesHeadIds.some((selectedHeadId) => {
            const headObj = speciesHeads.find((h) => h.id === selectedHeadId);
            const headNameLower = headObj ? headObj.name.toLowerCase() : '';
            const headNorm = headNameLower.replace(/[^a-z0-9]/g, '');
            return (
              inferredComm?.speciesHeadId === selectedHeadId ||
              Boolean(headNameLower && commLower.includes(headNameLower)) ||
              Boolean(headNorm.length >= 4 && commNorm.includes(headNorm))
            );
          });
          if (!hasCommodityHead) return false;
        }
      }

      return true;
    });
  }, [
    salesInvoices,
    startDate,
    endDate,
    selectedCustomerIds,
    selectedSpeciesHeadIds,
    selectedProductIds,
    selectedPolIds,
    selectedPodIds,
    selectedCountries,
    selectedCurrencies,
    selectedStatuses,
    customerMap,
    portMap,
    speciesMap,
    speciesHeads,
    productOptions
  ]);

  // KPI Calculations (when product or species-head filter is active, sum matching line-item weights & USD; use full invoice totals when all lines match or no line filter is active)
  const getInvoiceFilteredMetrics = (inv: SalesInvoice) => {
    const lines = inv.lineItems || [];
    const lineWeightSum = lines.reduce((ls, l) => ls + (Number(l.weightKg) || 0), 0);
    const lineUsdSum = lines.reduce((ls, l) => ls + (Number(l.amountCurrency) || 0), 0);
    const fullWeight = Number(inv.totalWeightKg) > 0 ? Number(inv.totalWeightKg) : lineWeightSum;
    const fullUsd = Number(inv.totalAmountCurrency) > 0 ? Number(inv.totalAmountCurrency) : lineUsdSum;
    const invBreakdown = getSettledInvoiceShortfallBreakdown(inv);

    if (!hasLineLevelFilter || lines.length === 0) {
      return {
        weightKg: fullWeight,
        usd: fullUsd,
        fobUsd: inv.totalFobValueCurrency || 0,
        fobInr: inv.totalFobValueINR || 0,
        realizedInr: inv.totalRealizedINR || 0,
        realizedUsd: inv.totalRealizedCurrency || 0,
        outstandingUsd: invBreakdown.unrealizedBalanceUSD,
        shortfallUsd: invBreakdown.totalShortfallUSD
      };
    }

    const matchingLines = lines.filter(doesLineMatchActiveFilters);
    if (matchingLines.length === 0 || matchingLines.length === lines.length) {
      return {
        weightKg: fullWeight,
        usd: fullUsd,
        fobUsd: inv.totalFobValueCurrency || 0,
        fobInr: inv.totalFobValueINR || 0,
        realizedInr: inv.totalRealizedINR || 0,
        realizedUsd: inv.totalRealizedCurrency || 0,
        outstandingUsd: invBreakdown.unrealizedBalanceUSD,
        shortfallUsd: invBreakdown.totalShortfallUSD
      };
    }

    const matchedWeight = matchingLines.reduce((ls, l) => ls + (Number(l.weightKg) || 0), 0);
    const rawMatchedUsd = matchingLines.reduce((ls, l) => ls + (Number(l.amountCurrency) || 0), 0);
    const matchedUsd =
      lineUsdSum > 0 && fullUsd > 0 && Math.abs(fullUsd - lineUsdSum) > 0.01
        ? Number(((rawMatchedUsd / lineUsdSum) * fullUsd).toFixed(2))
        : rawMatchedUsd;
    const effectiveMatchedWeight = matchedWeight > 0 ? matchedWeight : fullWeight;
    const effectiveMatchedUsd = matchedUsd > 0 ? matchedUsd : fullUsd;
    const ratio =
      fullUsd > 0
        ? Math.min(1, Math.max(0, effectiveMatchedUsd / fullUsd))
        : fullWeight > 0
        ? Math.min(1, Math.max(0, effectiveMatchedWeight / fullWeight))
        : 0;
    const fobUsd = (inv.totalFobValueCurrency || 0) * ratio;
    const fobInr =
      (inv.totalFobValueINR || 0) > 0
        ? (inv.totalFobValueINR || 0) * ratio
        : (inv.exchangeRate || 0) > 0
        ? fobUsd * (inv.exchangeRate || 0)
        : 0;

    return {
      weightKg: effectiveMatchedWeight,
      usd: effectiveMatchedUsd,
      fobUsd,
      fobInr,
      realizedInr: (inv.totalRealizedINR || 0) * ratio,
      realizedUsd: (inv.totalRealizedCurrency || 0) * ratio,
      outstandingUsd: invBreakdown.unrealizedBalanceUSD * ratio,
      shortfallUsd: invBreakdown.totalShortfallUSD * ratio
    };
  };

  const totalInvoices = filteredInvoices.length;
  const aggregatedMetrics = filteredInvoices.reduce(
    (acc, inv) => {
      const m = getInvoiceFilteredMetrics(inv);
      acc.weightKg += m.weightKg;
      acc.usd += m.usd;
      acc.fobUsd += m.fobUsd;
      acc.fobInr += m.fobInr;
      acc.realizedInr += m.realizedInr;
      acc.realizedUsd += m.realizedUsd;
      acc.outstandingUsd += m.outstandingUsd;
      acc.shortfallUsd += m.shortfallUsd;
      return acc;
    },
    { weightKg: 0, usd: 0, fobUsd: 0, fobInr: 0, realizedInr: 0, realizedUsd: 0, outstandingUsd: 0, shortfallUsd: 0 }
  );

  const totalWeightKg = aggregatedMetrics.weightKg;
  const totalUSD = aggregatedMetrics.usd;
  const totalFOB = aggregatedMetrics.fobUsd;
  const totalFobINR = aggregatedMetrics.fobInr;
  const avgUSDPerKg = totalWeightKg > 0 ? totalUSD / totalWeightKg : 0;
  const totalRealizedINR = aggregatedMetrics.realizedInr;
  const totalRealizedUSD = aggregatedMetrics.realizedUsd;
  const totalOutstandingUSD = aggregatedMetrics.outstandingUsd;
  const totalShortfallUSD = aggregatedMetrics.shortfallUsd;
  const uniqueCustomerCount = new Set(filteredInvoices.map((inv) => inv.consigneeId)).size;

  // Monthly Sales Value Trend Data (Last 6 Months)
  const monthMap = new Map<string, number>();
  for (let i = 5; i >= 0; i--) {
    const d = new Date();
    d.setMonth(d.getMonth() - i);
    const key = d.toISOString().slice(0, 7);
    monthMap.set(key, 0);
  }
  filteredInvoices.forEach((inv) => {
    const m = inv.invoiceDate.slice(0, 7);
    if (monthMap.has(m)) {
      monthMap.set(m, (monthMap.get(m) || 0) + getInvoiceFilteredMetrics(inv).usd);
    }
  });
  const trendData = Array.from(monthMap.entries()).map(([month, val]) => ({
    month,
    val
  }));
  const maxTrendUSD = Math.max(...trendData.map((d) => d.val), 1000);

  // Customer-wise Distribution (Top 5)
  const custDistributionMap = new Map<string, number>();
  filteredInvoices.forEach((inv) => {
    const invVal = getInvoiceFilteredMetrics(inv).usd;
    custDistributionMap.set(
      inv.consigneeId,
      (custDistributionMap.get(inv.consigneeId) || 0) + invVal
    );
  });
  const topCustomers = Array.from(custDistributionMap.entries())
    .map(([id, val]) => {
      const matchInv = filteredInvoices.find((i) => i.consigneeId === id);
      return {
        name: customerMap.get(id)?.name || matchInv?.consigneeName || matchInv?.buyerName || 'Overseas Buyer',
        val,
        pct: totalUSD > 0 ? (val / totalUSD) * 100 : 0
      };
    })
    .sort((a, b) => b.val - a.val)
    .slice(0, 5);

  // Complete Product Share Matrix Computation
  const productShareMap = useMemo(() => {
    const map = new Map<string, {
      id: string;
      name: string;
      speciesHeadName?: string;
      scientificName?: string;
      hsCode: string;
      invoices: Set<string>;
      totalWeightKg: number;
      totalCartons: number;
      totalUSD: number;
      minRate: number;
      maxRate: number;
    }>();

    filteredInvoices.forEach((inv) => {
      inv.lineItems.forEach((l) => {
        if (hasLineLevelFilter && !doesLineMatchActiveFilters(l)) return;
        const sp = speciesMap.get(l.speciesId);
        const name = (sp?.name || l.productDescription || 'Export Seafood').trim();
        const headName = sp?.speciesHeadName || (sp?.speciesHeadId ? speciesHeads.find((h) => h.id === sp.speciesHeadId)?.name : undefined);
        const key = (l.speciesId || name).trim().toLowerCase();
        const hs = l.hsCode || sp?.hsCode || '03061790';
        const wt = Number(l.weightKg) || 0;
        const ctns = Number(l.cartonsCount) || 0;
        const usd = Number(l.amountCurrency) || 0;
        const rate = Number(l.ratePerKg) || (wt > 0 ? usd / wt : 0);

        if (!map.has(key)) {
          map.set(key, {
            id: l.speciesId || key,
            name,
            speciesHeadName: headName,
            scientificName: sp?.scientificName,
            hsCode: hs,
            invoices: new Set(),
            totalWeightKg: 0,
            totalCartons: 0,
            totalUSD: 0,
            minRate: rate > 0 ? rate : Infinity,
            maxRate: rate > 0 ? rate : 0
          });
        }

        const item = map.get(key)!;
        item.invoices.add(inv.invoiceNo);
        item.totalWeightKg += wt;
        item.totalCartons += ctns;
        item.totalUSD += usd;
        if (rate > 0) {
          if (rate < item.minRate) item.minRate = rate;
          if (rate > item.maxRate) item.maxRate = rate;
        }
      });
    });

    return map;
  }, [filteredInvoices, speciesMap, speciesHeads, selectedProductIds, selectedSpeciesHeadIds, productOptions]);

  const fullProductShareMatrix = useMemo(() => {
    return Array.from(productShareMap.values()).map((item) => {
      const volumeSharePct = totalWeightKg > 0 ? (item.totalWeightKg / totalWeightKg) * 100 : 0;
      const valueSharePct = totalUSD > 0 ? (item.totalUSD / totalUSD) * 100 : 0;
      const avgRatePerKg = item.totalWeightKg > 0 ? item.totalUSD / item.totalWeightKg : 0;
      const safeMinRate = item.minRate === Infinity ? avgRatePerKg : item.minRate;

      return {
        id: item.id,
        name: item.name,
        speciesHeadName: item.speciesHeadName,
        scientificName: item.scientificName,
        hsCode: item.hsCode,
        invoicesCount: item.invoices.size,
        totalWeightKg: item.totalWeightKg,
        volumeSharePct,
        totalCartons: item.totalCartons,
        totalUSD: item.totalUSD,
        valueSharePct,
        avgRatePerKg,
        minRate: safeMinRate,
        maxRate: item.maxRate || avgRatePerKg,
        indicativeINR: item.totalUSD * 84.5
      };
    }).sort((a, b) => b.totalUSD - a.totalUSD);
  }, [productShareMap, totalWeightKg, totalUSD]);

  // Filtered and sorted product share matrix
  const displayProductMatrix = useMemo(() => {
    let list = fullProductShareMatrix;
    if (matrixSearch.trim()) {
      const q = matrixSearch.trim().toLowerCase();
      const tokens = q.split(/\s+/).filter(Boolean);
      const normQ = q.replace(/[^a-z0-9]/g, '');

      list = list.filter((p) => {
        const full = `${p.name} ${p.speciesHeadName || ''} ${p.hsCode} ${p.scientificName || ''}`.toLowerCase();
        const normFull = full.replace(/[^a-z0-9]/g, '');
        const allTokens = tokens.every((t) => full.includes(t));
        const normMatch = normQ.length >= 2 && normFull.includes(normQ);
        return allTokens || normMatch;
      });
    }

    list = [...list].sort((a, b) => {
      let diff = 0;
      if (matrixSortBy === 'value') diff = b.totalUSD - a.totalUSD;
      else if (matrixSortBy === 'weight') diff = b.totalWeightKg - a.totalWeightKg;
      else if (matrixSortBy === 'rate') diff = b.avgRatePerKg - a.avgRatePerKg;
      else if (matrixSortBy === 'shipments') diff = b.invoicesCount - a.invoicesCount;
      else if (matrixSortBy === 'name') diff = a.name.localeCompare(b.name);

      return matrixSortDir === 'desc' ? diff : -diff;
    });

    return list;
  }, [fullProductShareMatrix, matrixSearch, matrixSortBy, matrixSortDir]);

  // Top 6 products for visual card widget
  const topProducts = useMemo(() => fullProductShareMatrix.slice(0, 6), [fullProductShareMatrix]);

  // Export Matrix CSV handler
  const handleExportMatrixCSV = () => {
    const data = displayProductMatrix.map((p, idx) => ({
      Rank: idx + 1,
      Commodity: p.name,
      ScientificName: p.scientificName || '',
      HSCode: p.hsCode,
      Shipments: p.invoicesCount,
      NetWeightKg: p.totalWeightKg,
      VolumeSharePct: `${p.volumeSharePct.toFixed(2)}%`,
      Cartons: p.totalCartons,
      TotalSalesUSD: p.totalUSD,
      ValueSharePct: `${p.valueSharePct.toFixed(2)}%`,
      WeightedAvgRateUSDPerKg: p.avgRatePerKg.toFixed(2),
      PriceSpreadUSD: `$${p.minRate.toFixed(2)} – $${p.maxRate.toFixed(2)}`,
      IndicativeINR: p.indicativeINR
    }));

    const csv = convertToCSV(data, [
      { key: 'Rank', label: '#' },
      { key: 'Commodity', label: 'Export Commodity / Product' },
      { key: 'ScientificName', label: 'Scientific Name' },
      { key: 'HSCode', label: 'HS Code' },
      { key: 'Shipments', label: 'Shipments' },
      { key: 'NetWeightKg', label: 'Total Net Wt (Kg)' },
      { key: 'VolumeSharePct', label: 'Volume Share %' },
      { key: 'Cartons', label: 'Total Cartons' },
      { key: 'TotalSalesUSD', label: 'Total Sales (USD)' },
      { key: 'ValueSharePct', label: 'Value Share %' },
      { key: 'WeightedAvgRateUSDPerKg', label: 'Weighted Avg Rate ($/Kg)' },
      { key: 'PriceSpreadUSD', label: 'Price Spread ($/Kg)' },
      { key: 'IndicativeINR', label: 'Indicative Value (INR)' }
    ]);

    downloadFile(csv, `Commercial_Product_Share_Matrix_${new Date().toISOString().split('T')[0]}.csv`);
  };

  // Destination Port-wise Distribution (Top 4)
  const podDistributionMap = new Map<string, number>();
  filteredInvoices.forEach((inv) => {
    const invWt = hasLineLevelFilter
      ? inv.lineItems.filter(doesLineMatchActiveFilters).reduce((ls, l) => ls + (Number(l.weightKg) || 0), 0)
      : inv.totalWeightKg;
    podDistributionMap.set(
      inv.portOfDischargeId,
      (podDistributionMap.get(inv.portOfDischargeId) || 0) + invWt
    );
  });
  const topPorts = Array.from(podDistributionMap.entries())
    .map(([id, wt]) => {
      const matchInv = filteredInvoices.find((i) => i.portOfDischargeId === id);
      return {
        name: portMap.get(id)?.name || matchInv?.portOfDischarge || 'Discharge Port',
        code: portMap.get(id)?.code || 'POD',
        wt,
        pct: totalWeightKg > 0 ? (wt / totalWeightKg) * 100 : 0
      };
    })
    .sort((a, b) => b.wt - a.wt)
    .slice(0, 4);

  // Realization Ageing Breakdown
  const now = new Date().getTime();
  const ageingStats = {
    '0-30': 0,
    '31-60': 0,
    '61-90': 0,
    '90+': 0
  };
  filteredInvoices
    .filter((inv) => inv.balanceRealizationCurrency > 0)
    .forEach((inv) => {
      const days = Math.max(0, Math.floor((now - new Date(inv.invoiceDate).getTime()) / (1000 * 60 * 60 * 24)));
      if (days <= 30) ageingStats['0-30'] += inv.balanceRealizationCurrency;
      else if (days <= 60) ageingStats['31-60'] += inv.balanceRealizationCurrency;
      else if (days <= 90) ageingStats['61-90'] += inv.balanceRealizationCurrency;
      else ageingStats['90+'] += inv.balanceRealizationCurrency;
    });

  // Reset pagination when search or filters change
  useEffect(() => {
    setOutstandingPage(1);
  }, [outstandingSearch, outstandingStatusFilter, outstandingSortBy]);

  // Pending Outstanding Invoices Computation (all invoices that have not been fully realized)
  const pendingOutstandingInvoices = useMemo(() => {
    const nowMs = new Date().getTime();
    return filteredInvoices
      .filter((inv) => !inv.isVoided && inv.realizationStatus !== 'Fully Realized' && inv.balanceRealizationCurrency > 0.05)
      .map((inv) => {
        const consignee = customerMap.get(inv.consigneeId);
        const buyer = inv.buyerId ? customerMap.get(inv.buyerId) : consignee;
        const daysPending = Math.max(0, Math.floor((nowMs - new Date(inv.invoiceDate).getTime()) / (1000 * 60 * 60 * 24)));
        const bankRate = inv.bankPreDeterminedExchangeRate || inv.balanceExchangeRate || inv.exchangeRate || 84.5;
        const indicativeOutstandingINR = Number((inv.balanceRealizationCurrency * bankRate).toFixed(2));

        let ageingBucket: '0-30 Days' | '31-60 Days' | '61-90 Days' | '90+ Days' = '0-30 Days';
        if (daysPending > 90) ageingBucket = '90+ Days';
        else if (daysPending > 60) ageingBucket = '61-90 Days';
        else if (daysPending > 30) ageingBucket = '31-60 Days';

        return {
          ...inv,
          consigneeNameDisplay: consignee?.name || inv.consigneeName || inv.buyerName || 'Overseas Buyer',
          buyerNameDisplay: buyer?.name || '',
          countryDisplay: consignee?.country || 'Export',
          daysPending,
          ageingBucket,
          bankRate,
          indicativeOutstandingINR
        };
      });
  }, [filteredInvoices, customerMap]);

  // Local filtering & sorting for pending outstanding ledger
  const filteredOutstandingInvoices = useMemo(() => {
    return pendingOutstandingInvoices
      .filter((inv) => {
        if (outstandingStatusFilter === 'not-realized' && inv.realizationStatus !== 'Not Realized') return false;
        if (outstandingStatusFilter === 'partially-realized' && inv.realizationStatus !== 'Partially Realized') return false;
        if (outstandingStatusFilter === 'overdue' && inv.daysPending <= 60) return false;

        if (outstandingSearch.trim()) {
          const q = outstandingSearch.toLowerCase().trim();
          const tokens = q.split(/\s+/).filter(Boolean);

          const matchesAllTokens = tokens.every((t) => {
            const matchNo = inv.invoiceNo.toLowerCase().includes(t);
            const matchCust = inv.consigneeNameDisplay.toLowerCase().includes(t) || inv.buyerNameDisplay.toLowerCase().includes(t);
            const matchCountry = inv.countryDisplay.toLowerCase().includes(t);
            const matchSO = (inv.salesOrderNo || '').toLowerCase().includes(t);
            const matchPO = (inv.orderNo || '').toLowerCase().includes(t);
            const matchContainer = (inv.containerNo || '').toLowerCase().includes(t);
            const matchSeal = (inv.sealNo || '').toLowerCase().includes(t) || (inv.eSealNo || '').toLowerCase().includes(t);
            const matchComm = (inv.commodityDescription || '').toLowerCase().includes(t);
            const matchProduct = inv.lineItems?.some((l) => {
              const sp = speciesMap.get(l.speciesId);
              const pName = (sp?.name || '').toLowerCase();
              const pDesc = (l.productDescription || '').toLowerCase();
              return pName.includes(t) || pDesc.includes(t);
            });
            return matchNo || matchCust || matchCountry || matchSO || matchPO || matchContainer || matchSeal || matchComm || matchProduct;
          });

          if (!matchesAllTokens) return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (outstandingSortBy === 'amount-desc') return b.balanceRealizationCurrency - a.balanceRealizationCurrency;
        if (outstandingSortBy === 'amount-asc') return a.balanceRealizationCurrency - b.balanceRealizationCurrency;
        if (outstandingSortBy === 'days-desc') return b.daysPending - a.daysPending;
        if (outstandingSortBy === 'days-asc') return a.daysPending - b.daysPending;
        if (outstandingSortBy === 'date-desc') return b.invoiceDate.localeCompare(a.invoiceDate);
        if (outstandingSortBy === 'inv-asc') return a.invoiceNo.localeCompare(b.invoiceNo);
        return 0;
      });
  }, [pendingOutstandingInvoices, outstandingStatusFilter, outstandingSearch, outstandingSortBy, speciesMap]);

  // Paginated records for table view
  const paginatedOutstandingInvoices = useMemo(() => {
    const start = (outstandingPage - 1) * outstandingPageSize;
    return filteredOutstandingInvoices.slice(start, start + outstandingPageSize);
  }, [filteredOutstandingInvoices, outstandingPage, outstandingPageSize]);

  // Aggregate metrics for pending outstanding ledger
  const outstandingMetrics = useMemo(() => {
    const totalCount = pendingOutstandingInvoices.length;
    const totalUSD = pendingOutstandingInvoices.reduce((s, i) => s + i.balanceRealizationCurrency, 0);
    const totalINR = pendingOutstandingInvoices.reduce((s, i) => s + i.indicativeOutstandingINR, 0);
    const notRealizedCount = pendingOutstandingInvoices.filter((i) => i.realizationStatus === 'Not Realized').length;
    const partiallyRealizedCount = pendingOutstandingInvoices.filter((i) => i.realizationStatus === 'Partially Realized').length;
    const advanceReceivedUSD = pendingOutstandingInvoices.reduce((s, i) => s + (i.advanceReceivedCurrency || 0), 0);
    const overdueCount = pendingOutstandingInvoices.filter((i) => i.daysPending > 60).length;

    return {
      totalCount,
      totalUSD,
      totalINR,
      notRealizedCount,
      partiallyRealizedCount,
      advanceReceivedUSD,
      overdueCount
    };
  }, [pendingOutstandingInvoices]);

  // Recent Invoices (Strict Requirement 2: invoice number, customer, destination, amount, realization status badge)
  const recentInvoices = useMemo(() => {
    return [...filteredInvoices]
      .sort((a, b) => (b.createdAt || b.invoiceDate).localeCompare(a.createdAt || a.invoiceDate))
      .slice(0, 8);
  }, [filteredInvoices]);

  // Combined top customers and top destinations for carousel (Strict Requirement 3)
  const topDestinationsAndCustomers = useMemo(() => {
    return [
      ...topCustomers.map((c) => ({
        id: `c-${c.name}`,
        type: 'Overseas Importer' as const,
        name: c.name,
        badge: `${c.pct.toFixed(1)}% Share`,
        metric: `$${c.val.toLocaleString()}`,
        metricLabel: 'Invoiced USD',
        subtext: 'Verified overseas buyer account',
        linkTab: 'customers',
        icon: Users,
        color: 'text-rose-600',
        barColor: 'bg-rose-600',
        pct: c.pct
      })),
      ...topPorts.map((p) => ({
        id: `p-${p.code}`,
        type: 'Destination Port' as const,
        name: p.name,
        badge: `${p.pct.toFixed(1)}% Cargo`,
        metric: formatKg(p.wt),
        metricLabel: 'Export Volume',
        subtext: `Port of Discharge (${p.code})`,
        linkTab: 'sales-reports',
        icon: Anchor,
        color: 'text-emerald-600',
        barColor: 'bg-emerald-600',
        pct: p.pct
      }))
    ];
  }, [topCustomers, topPorts]);

  // Active filter tags for display inside chart cards
  const activeFilterTags = useMemo(() => {
    const tags: { label: string; value: string; color?: 'rose' | 'blue' | 'emerald' | 'amber' | 'purple' | 'gray' }[] = [];
    if (startDate) tags.push({ label: 'From', value: startDate, color: 'gray' });
    if (endDate) tags.push({ label: 'To', value: endDate, color: 'gray' });
    if (selectedCustomerIds.length > 0) tags.push({ label: 'Clients', value: `${selectedCustomerIds.length} active`, color: 'rose' });
    if (selectedProductIds.length > 0) tags.push({ label: 'Products', value: `${selectedProductIds.length} active`, color: 'blue' });
    if (selectedPodIds.length > 0) tags.push({ label: 'Ports', value: `${selectedPodIds.length} active`, color: 'emerald' });
    if (selectedCountries.length > 0) tags.push({ label: 'Countries', value: `${selectedCountries.length} active`, color: 'amber' });
    if (selectedStatuses.length > 0) tags.push({ label: 'Status', value: `${selectedStatuses.length} active`, color: 'purple' });
    return tags;
  }, [startDate, endDate, selectedCustomerIds, selectedProductIds, selectedPodIds, selectedCountries, selectedStatuses]);

  // CSV Export for Pending Outstanding Invoices
  const handleExportOutstandingCSV = () => {
    const data = filteredOutstandingInvoices.map((inv) => ({
      InvoiceNo: inv.invoiceNo,
      InvoiceDate: inv.invoiceDate,
      SalesOrderNo: inv.salesOrderNo || '',
      Consignee: inv.consigneeNameDisplay,
      Country: inv.countryDisplay,
      Currency: inv.currency,
      TotalAmountCurrency: inv.totalAmountCurrency,
      AdvanceReceivedUSD: inv.advanceReceivedCurrency || 0,
      AdvanceReceivedINR: inv.advanceReceivedINR || 0,
      PendingOutstandingUSD: inv.balanceRealizationCurrency,
      BankForwardRate: inv.bankRate,
      IndicativeOutstandingINR: inv.indicativeOutstandingINR,
      DaysPending: inv.daysPending,
      AgeingBucket: inv.ageingBucket,
      RealizationStatus: inv.realizationStatus
    }));

    const csv = convertToCSV(data, [
      { key: 'InvoiceNo', label: 'Invoice No' },
      { key: 'InvoiceDate', label: 'Invoice Date' },
      { key: 'SalesOrderNo', label: 'Sales Order No' },
      { key: 'Consignee', label: 'Consignee / Customer' },
      { key: 'Country', label: 'Destination Country' },
      { key: 'Currency', label: 'Currency' },
      { key: 'TotalAmountCurrency', label: 'Total Invoiced Value (USD)' },
      { key: 'AdvanceReceivedUSD', label: 'Advance Received (USD)' },
      { key: 'AdvanceReceivedINR', label: 'Advance Received (INR)' },
      { key: 'PendingOutstandingUSD', label: 'Pending Outstanding (USD)' },
      { key: 'BankForwardRate', label: 'Forward / Bank Rate (INR)' },
      { key: 'IndicativeOutstandingINR', label: 'Indicative Outstanding (INR)' },
      { key: 'DaysPending', label: 'Days Outstanding' },
      { key: 'AgeingBucket', label: 'Ageing Category' },
      { key: 'RealizationStatus', label: 'Realization Status' }
    ]);
    downloadFile(csv, `pending_outstanding_invoices_${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv');
  };

  const clearAllFilters = () => {
    setStartDate('');
    setEndDate('');
    setSelectedCustomerIds([]);
    setSelectedSpeciesHeadIds([]);
    setSelectedProductIds([]);
    setSelectedPolIds([]);
    setSelectedPodIds([]);
    setSelectedCountries([]);
    setSelectedCurrencies([]);
    setSelectedStatuses([]);
  };

  const hasActiveFilter = Boolean(
    startDate ||
    endDate ||
    selectedCustomerIds.length > 0 ||
    selectedSpeciesHeadIds.length > 0 ||
    selectedProductIds.length > 0 ||
    selectedPolIds.length > 0 ||
    selectedPodIds.length > 0 ||
    selectedCountries.length > 0 ||
    selectedCurrencies.length > 0 ||
    selectedStatuses.length > 0
  );

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 animate-fade-in">
      {/* Executive Figma PageHeader */}
      <PageHeader
        title="Commercial export and sales dashboard"
        subtitle="Global seafood export turnover, overseas receivables, realization tracking, and shipment volumes."
        breadcrumbs={['Sales', 'Export Intelligence']}
        primaryAction={
          onNavigate
            ? {
                label: 'New commercial invoice',
                onClick: () => onNavigate('invoice-entry'),
                icon: PlusCircle
              }
            : undefined
        }
        secondaryActions={
          onNavigate
            ? [
                {
                  label: 'FOB Dashboard (USD & INR)',
                  onClick: () => onNavigate('fob-dashboard'),
                  icon: BadgeDollarSign
                },
                {
                  label: 'Invoices register',
                  onClick: () => onNavigate('invoices'),
                  icon: FileText
                },
                {
                  label: 'Excel import',
                  onClick: () => onNavigate('sales-excel-import')
                }
              ]
            : undefined
        }
      />

      {/* FOB Value Intelligence Quick Banner (USD & INR) */}
      <div className="relative overflow-hidden p-5 bg-white/95 backdrop-blur-xl rounded-2xl text-ink-900 flex flex-wrap items-center justify-between gap-4 shadow-md border border-rose-100/90">
        {/* Mild red liquid ambient effects */}
        <div className="absolute -top-12 -right-12 w-56 h-56 rounded-full bg-rose-200/40 blur-2xl pointer-events-none" />
        <div className="absolute -bottom-12 -left-12 w-56 h-56 rounded-full bg-rose-100/50 blur-2xl pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-r from-white/95 via-rose-50/30 to-white/90 pointer-events-none" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200/80 flex items-center justify-center text-rose-700 shadow-2xs">
            <BadgeDollarSign className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-sm text-ink-950">FOB Export Valuation Ledger</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100/70 text-rose-800 border border-rose-200/80">Dual Currency (USD &amp; INR)</span>
            </div>
            <p className="text-xs text-ink-600 mt-0.5 font-medium">
              Net Free On Board export values, foreign buyers, and exchange rate realizations in both USD ($) and Indian Rupees (₹).
            </p>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-4">
          <div className="text-right">
            <div className="text-[10px] uppercase font-bold text-rose-700">Total Net FOB Valuation</div>
            <div className="text-sm font-black text-ink-950 flex items-center gap-2 justify-end">
              <span>${totalFOB.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              {totalFobINR > 0 && (
                <>
                  <span className="text-rose-300">&bull;</span>
                  <span className="text-rose-700 font-bold">FOB: {formatINR(totalFobINR)}</span>
                </>
              )}
            </div>
          </div>
          {onNavigate && (
            <button
              onClick={() => onNavigate('fob-dashboard')}
              className="px-3.5 py-2 bg-rose-700 hover:bg-rose-800 text-white rounded-xl text-xs font-bold transition shadow-xs flex items-center gap-1.5 shrink-0 btn-liquid"
            >
              <span>Open FOB Dashboard</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Combinable Multi-Filter Bar with Removable Filter Chips (Liquid Glass Surface) */}
      <div className="relative z-30 glass-surface-thin p-4 rounded-2xl border border-white/80 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-ink-900 flex items-center gap-1.5 uppercase tracking-wider">
            <Filter className="w-3.5 h-3.5 text-rose-700" />
            Sales Multi-Filter Matrix
          </span>
          {hasActiveFilter && (
            <button
              onClick={clearAllFilters}
              className="text-xs text-rose-700 hover:text-rose-900 font-bold underline"
            >
              Clear All Filters
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Date From */}
          <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 px-3 py-1.5 rounded-xl font-medium">
            <span className="text-[10px] font-bold text-ink-500 uppercase">From:</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="bg-transparent text-xs outline-none font-semibold cursor-pointer"
            />
          </div>

          {/* Date To */}
          <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 px-3 py-1.5 rounded-xl font-medium">
            <span className="text-[10px] font-bold text-ink-500 uppercase">To:</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="bg-transparent text-xs outline-none font-semibold cursor-pointer"
            />
          </div>

          {/* Multi-select Customers */}
          <MultiSelectFilter
            label="Customers"
            options={customerOptions}
            selectedIds={selectedCustomerIds}
            onChange={setSelectedCustomerIds}
            icon={Users}
            badgeColor="rose"
            placeholder="Search customers..."
          />

          {/* Multi-select Species Heads */}
          <MultiSelectFilter
            label="Species Heads"
            options={speciesHeadOptions}
            selectedIds={selectedSpeciesHeadIds}
            onChange={setSelectedSpeciesHeadIds}
            icon={Fish}
            badgeColor="rose"
            placeholder="Search species heads..."
          />

          {/* Multi-select Products */}
          <MultiSelectFilter
            label="Products"
            options={productOptions}
            selectedIds={selectedProductIds}
            onChange={setSelectedProductIds}
            icon={Boxes}
            badgeColor="blue"
            placeholder="Search products..."
          />

          {/* Multi-select Port of Loading */}
          <MultiSelectFilter
            label="Loading Port"
            options={polOptions}
            selectedIds={selectedPolIds}
            onChange={setSelectedPolIds}
            icon={Ship}
            badgeColor="indigo"
            placeholder="Search loading ports..."
          />

          {/* Multi-select Port of Discharge */}
          <MultiSelectFilter
            label="Discharge Port"
            options={podOptions}
            selectedIds={selectedPodIds}
            onChange={setSelectedPodIds}
            icon={Anchor}
            badgeColor="emerald"
            placeholder="Search discharge ports..."
          />

          {/* Multi-select Destination Country */}
          <MultiSelectFilter
            label="Country"
            options={countryOptions}
            selectedIds={selectedCountries}
            onChange={setSelectedCountries}
            icon={Globe}
            badgeColor="amber"
            placeholder="Search countries..."
          />

          {/* Multi-select Currency */}
          <MultiSelectFilter
            label="Currency"
            options={currencyOptions}
            selectedIds={selectedCurrencies}
            onChange={setSelectedCurrencies}
            icon={DollarSign}
            badgeColor="amber"
            placeholder="Search currency..."
            align="right"
          />

          {/* Multi-select Realization Status */}
          <MultiSelectFilter
            label="Status"
            options={statusOptions}
            selectedIds={selectedStatuses}
            onChange={setSelectedStatuses}
            icon={CheckCircle2}
            badgeColor="purple"
            placeholder="Search status..."
            align="right"
          />
        </div>

        {/* Removable Filter Chips */}
        {hasActiveFilter && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-gray-100">
            <span className="text-[10px] uppercase font-bold text-ink-400">Active filters:</span>
            {startDate && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-gray-100 text-ink-800 rounded-full text-xs font-semibold border border-gray-200">
                From: {startDate}
                <button onClick={() => setStartDate('')} className="hover:text-rose-700">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {endDate && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-gray-100 text-ink-800 rounded-full text-xs font-semibold border border-gray-200">
                To: {endDate}
                <button onClick={() => setEndDate('')} className="hover:text-rose-700">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {selectedCustomerIds.map((id) => {
              const c = customerMap.get(id);
              if (!c) return null;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-rose-50 text-rose-800 rounded-full text-xs font-semibold border border-rose-200"
                >
                  Client: {c.name}
                  <button onClick={() => setSelectedCustomerIds(selectedCustomerIds.filter((item) => item !== id))} className="hover:text-rose-950">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
            {selectedSpeciesHeadIds.map((id) => {
              const head = speciesHeads.find((h) => h.id === id);
              if (!head) return null;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-rose-50 text-rose-800 rounded-full text-xs font-semibold border border-rose-200"
                >
                  Species Head: {head.name}
                  <button onClick={() => setSelectedSpeciesHeadIds(selectedSpeciesHeadIds.filter((item) => item !== id))} className="hover:text-rose-950">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
            {selectedProductIds.map((id) => {
              const opt = productOptions.find((o) => o.id === id);
              const sp = speciesMap.get(id);
              const name = opt?.label || sp?.name || id;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-blue-50 text-blue-800 rounded-full text-xs font-semibold border border-blue-200"
                >
                  Product: {name}
                  <button onClick={() => setSelectedProductIds(selectedProductIds.filter((item) => item !== id))} className="hover:text-blue-950">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
            {selectedPolIds.map((id) => {
              const p = portMap.get(id);
              if (!p) return null;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-indigo-50 text-indigo-800 rounded-full text-xs font-semibold border border-indigo-200"
                >
                  POL: {p.code}
                  <button onClick={() => setSelectedPolIds(selectedPolIds.filter((item) => item !== id))} className="hover:text-indigo-950">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
            {selectedPodIds.map((id) => {
              const p = portMap.get(id);
              if (!p) return null;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-emerald-50 text-emerald-800 rounded-full text-xs font-semibold border border-emerald-200"
                >
                  POD: {p.code}
                  <button onClick={() => setSelectedPodIds(selectedPodIds.filter((item) => item !== id))} className="hover:text-emerald-950">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
            {selectedCurrencies.map((curr) => (
              <span
                key={curr}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-amber-50 text-amber-800 rounded-full text-xs font-semibold border border-amber-200"
              >
                Currency: {curr}
                <button onClick={() => setSelectedCurrencies(selectedCurrencies.filter((item) => item !== curr))} className="hover:text-amber-950">
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            {selectedStatuses.map((st) => (
              <span
                key={st}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-purple-50 text-purple-800 rounded-full text-xs font-semibold border border-purple-200"
              >
                Status: {st}
                <button onClick={() => setSelectedStatuses(selectedStatuses.filter((item) => item !== st))} className="hover:text-purple-950">
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 8 Primary Bento KPI Cards */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-rose-700" />
            <h3 className="text-sm font-bold text-ink-900 uppercase tracking-wide">Commercial Export Key Metrics</h3>
            <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
              {totalInvoices} Invoices
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded-xl text-xs font-semibold">
              <button
                type="button"
                onClick={() => setKpiViewMode('carousel')}
                className={`px-2.5 py-1 rounded-lg transition ${
                  kpiViewMode === 'carousel' ? 'bg-white text-rose-700 shadow-2xs font-bold' : 'text-ink-600 hover:text-ink-900'
                }`}
              >
                Carousel
              </button>
              <button
                type="button"
                onClick={() => setKpiViewMode('grid')}
                className={`px-2.5 py-1 rounded-lg transition ${
                  kpiViewMode === 'grid' ? 'bg-white text-rose-700 shadow-2xs font-bold' : 'text-ink-600 hover:text-ink-900'
                }`}
              >
                Grid
              </button>
            </div>
            {onNavigate && (
              <button
                onClick={() => onNavigate('sales-reports')}
                className="text-xs font-bold text-rose-700 hover:text-rose-900 hover:underline flex items-center gap-1"
              >
                <span>Reports hub</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {kpiViewMode === 'carousel' ? (
          <Carousel
            ariaLabel="Commercial Export Key Metrics"
            style="peeking"
            depthEffect="subtle"
            cardWidthClass="w-[85%] sm:w-[48%] md:w-[32%] lg:w-[24%]"
            showIndicators={true}
            showArrows={true}
            showCount={true}
            className="relative z-10"
            viewAllLink={{
              label: 'Turnover ledger',
              onClick: () => onNavigate && onNavigate('sales-reports'),
              showEndCard: true,
              endCardTitle: 'Commercial Reports Hub',
              endCardDescription: 'Inspect global buyer orders, currency exchange forward rates, and container bills.'
            }}
          >
            <BentoCard
              label="Total Invoices"
              value={totalInvoices}
              caption="Commercial export bills"
              linkText="Browse invoices"
              onLinkClick={() => onNavigate && onNavigate('invoices')}
            />
            <BentoCard
              label="Total Export Weight"
              value={formatKg(totalWeightKg)}
              caption="Net seafood cargo"
              linkText="Weight analysis"
              onLinkClick={() => onNavigate && onNavigate('sales-reports')}
            />
            <BentoCard
              label="Gross Invoiced (USD)"
              value={`$${totalUSD.toLocaleString()}`}
              caption="Overseas gross value"
              variant="highlight"
              linkText="Turnover ledger"
              onLinkClick={() => onNavigate && onNavigate('sales-reports')}
            />
            <BentoCard
              label="Total FOB Value"
              value={`$${totalFOB.toLocaleString()}`}
              caption="Port departure valuation"
              variant="highlight"
              linkText="FOB breakdown"
              onLinkClick={() => onNavigate && onNavigate('fob-dashboard')}
            />
            <BentoCard
              label="Average USD / Kg"
              value={`$${avgUSDPerKg.toFixed(2)}`}
              caption="Realization rate per kg"
              variant="success"
              linkText="Yield analysis"
              onLinkClick={() => onNavigate && onNavigate('sales-reports')}
            />
            <BentoCard
              label="Realized (INR)"
              value={formatINR(totalRealizedINR)}
              caption="Bank settlements settled"
              variant="success"
              linkText="Realization log"
              onLinkClick={() => onNavigate && onNavigate('realizations')}
            />
            <BentoCard
              label="Pending Outstanding"
              value={`$${totalOutstandingUSD.toLocaleString()}`}
              caption={`${pendingOutstandingInvoices.length} invoices awaiting remittance`}
              variant={totalOutstandingUSD > 0 ? 'warning' : 'default'}
              linkText="View unrealized invoices"
              onLinkClick={() => {
                const el = document.getElementById('pending-outstanding-invoices');
                if (el) el.scrollIntoView({ behavior: 'smooth' });
              }}
            />
            <BentoCard
              label="Active Overseas Buyers"
              value={uniqueCustomerCount}
              caption="Verified client importers"
              linkText="Manage clients"
              onLinkClick={() => onNavigate && onNavigate('customers')}
            />
          </Carousel>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-4 gap-4 relative z-10">
            <BentoCard
              label="Total Invoices"
              value={totalInvoices}
              caption="Commercial export bills"
              linkText="Browse invoices"
              onLinkClick={() => onNavigate && onNavigate('invoices')}
            />
            <BentoCard
              label="Total Export Weight"
              value={formatKg(totalWeightKg)}
              caption="Net seafood cargo"
              linkText="Weight analysis"
              onLinkClick={() => onNavigate && onNavigate('sales-reports')}
            />
            <BentoCard
              label="Gross Invoiced (USD)"
              value={`$${totalUSD.toLocaleString()}`}
              caption="Overseas gross value"
              variant="highlight"
              linkText="Turnover ledger"
              onLinkClick={() => onNavigate && onNavigate('sales-reports')}
            />
            <BentoCard
              label="Total FOB Value"
              value={`$${totalFOB.toLocaleString()}`}
              caption="Port departure valuation"
              variant="highlight"
              linkText="FOB breakdown"
              onLinkClick={() => onNavigate && onNavigate('fob-dashboard')}
            />
            <BentoCard
              label="Average USD / Kg"
              value={`$${avgUSDPerKg.toFixed(2)}`}
              caption="Realization rate per kg"
              variant="success"
              linkText="Yield analysis"
              onLinkClick={() => onNavigate && onNavigate('sales-reports')}
            />
            <BentoCard
              label="Realized (INR)"
              value={formatINR(totalRealizedINR)}
              caption="Bank settlements settled"
              variant="success"
              linkText="Realization log"
              onLinkClick={() => onNavigate && onNavigate('realizations')}
            />
            <BentoCard
              label="Pending Outstanding"
              value={`$${totalOutstandingUSD.toLocaleString()}`}
              caption={`${pendingOutstandingInvoices.length} invoices awaiting remittance`}
              variant={totalOutstandingUSD > 0 ? 'warning' : 'default'}
              linkText="View unrealized invoices"
              onLinkClick={() => {
                const el = document.getElementById('pending-outstanding-invoices');
                if (el) el.scrollIntoView({ behavior: 'smooth' });
              }}
            />
            <BentoCard
              label="Active Overseas Buyers"
              value={uniqueCustomerCount}
              caption="Verified client importers"
              linkText="Manage clients"
              onLinkClick={() => onNavigate && onNavigate('customers')}
            />
          </div>
        )}
      </div>

      {/* 2. RECENT INVOICES CAROUSEL (Strict Requirement 2: invoice number, customer, destination, amount, realization status badge) */}
      <Carousel
        title="Recent Export Invoices"
        subtitle="Recent commercial shipping bills with foreign buyer, port of discharge, cargo volume, and realization status."
        icon={FileText}
        badge={
          <span className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200">
            {recentInvoices.length} Recent Shipments
          </span>
        }
        style="peeking"
        depthEffect="subtle"
        cardWidthClass="w-[85%] sm:w-[48%] md:w-[32%] lg:w-[24%]"
        showIndicators={true}
        showArrows={true}
        showCount={true}
        emptyMessage="No commercial invoices match the active filter criteria."
        viewAllLink={{
          label: 'View all invoices',
          onClick: () => onNavigate && onNavigate('invoices'),
          showEndCard: true,
          endCardTitle: 'Commercial Invoice Register',
          endCardDescription: 'Audit, search, edit, and export complete commercial shipping invoices.'
        }}
        items={recentInvoices}
        renderItem={(inv) => {
          const consignee = customerMap.get(inv.consigneeId);
          const podMatch = portMap.get(inv.portOfDischargeId);
          const podName = podMatch?.name || inv.portOfDischarge || 'Discharge Port';
          return (
            <div
              onClick={() => onNavigate && onNavigate('invoices')}
              className="h-full min-h-[160px] p-4 sm:p-5 rounded-2xl glass-surface-regular hover:bg-white border border-gray-100 hover:border-rose-200 cursor-pointer transition flex flex-col justify-between group shadow-2xs"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-xs text-rose-700">{inv.invoiceNo}</span>
                  <span className="text-[10px] text-ink-400 font-mono">{inv.invoiceDate}</span>
                </div>
                <div>
                  <h5 className="font-extrabold text-sm text-ink-900 group-hover:text-rose-700 transition truncate">
                    {consignee?.name || inv.consigneeName || 'Foreign Importer'}
                  </h5>
                  <p className="text-xs text-ink-500 mt-0.5 truncate flex items-center gap-1">
                    <Anchor className="w-3 h-3 text-emerald-600 shrink-0" />
                    <span>{podName}</span>
                  </p>
                  <p className="text-[11px] text-ink-500 mt-0.5">
                    Net cargo: <strong className="text-ink-800">{formatKg(getInvoiceFilteredMetrics(inv).weightKg)}</strong>
                  </p>
                </div>
              </div>

              <div className="pt-3 mt-2 border-t border-gray-100 flex items-center justify-between gap-2">
                <div className="font-black text-sm text-ink-900 font-mono">
                  ${getInvoiceFilteredMetrics(inv).usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <StatusBadge status={inv.realizationStatus} />
              </div>
            </div>
          );
        }}
      />

      {/* 3. TOP CUSTOMERS AND TOP DESTINATIONS CAROUSEL (Strict Requirement 3) */}
      <Carousel
        title="Top Overseas Buyers &amp; Destination Ports"
        subtitle="Key international purchasing accounts and highest-volume discharge terminals."
        icon={Globe}
        badge={
          <span className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200">
            {topDestinationsAndCustomers.length} Trade Channels
          </span>
        }
        style="peeking"
        depthEffect="subtle"
        cardWidthClass="w-[85%] sm:w-[48%] md:w-[32%] lg:w-[24%]"
        showIndicators={true}
        showArrows={true}
        showCount={true}
        emptyMessage="No customer or destination records available."
        viewAllLink={{
          label: 'Manage clients',
          onClick: () => onNavigate && onNavigate('customers'),
          showEndCard: true,
          endCardTitle: 'Client Importers & Ports',
          endCardDescription: 'Review overseas buyers, consignee master directories, and container discharge ports.'
        }}
        items={topDestinationsAndCustomers}
        renderItem={(item) => (
          <div
            onClick={() => onNavigate && onNavigate(item.linkTab)}
            className="h-full min-h-[160px] p-4 sm:p-5 rounded-2xl glass-surface-regular hover:bg-white border border-gray-100 hover:border-rose-200 cursor-pointer transition flex flex-col justify-between group shadow-2xs"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-gray-100 text-ink-700">
                  <item.icon className={`w-3 h-3 ${item.color}`} />
                  {item.type}
                </span>
                <span className="font-bold text-xs text-rose-700 font-mono">
                  {item.badge}
                </span>
              </div>
              <div>
                <h5 className="font-extrabold text-sm text-ink-900 group-hover:text-rose-700 transition truncate">
                  {item.name}
                </h5>
                <p className="text-[11px] text-ink-500 mt-0.5 truncate">{item.subtext}</p>
              </div>
            </div>

            <div className="pt-3 mt-2 border-t border-gray-100 flex items-center justify-between gap-2">
              <div>
                <span className="text-[10px] uppercase font-bold text-ink-400 block">{item.metricLabel}</span>
                <span className="font-black text-sm text-ink-900 font-mono">{item.metric}</span>
              </div>
              <div className="w-16 bg-gray-100 h-2 rounded-full overflow-hidden">
                <div className={`h-full ${item.barColor} rounded-full`} style={{ width: `${Math.min(100, item.pct)}%` }} />
              </div>
            </div>
          </div>
        )}
      />

      {/* 4. DASHBOARD CHARTS AS SLIDES (Strict Requirement 4: dashboard charts as slides) */}
      <Carousel
        title="Commercial Export Analytics &amp; Receivables Intelligence"
        subtitle="Swipe through graphical monthly export trends, realization balances, receivables ageing, and product market shares."
        icon={BarChart3}
        badge={
          <span className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200">
            4 Interactive Slides
          </span>
        }
        style="peeking"
        depthEffect="subtle"
        cardWidthClass="w-[96%] sm:w-[78%] lg:w-[48.5%]"
        showIndicators={true}
        showArrows={true}
        showCount={true}
        viewAllLink={{
          label: 'Open sales reports hub',
          onClick: () => onNavigate && onNavigate('sales-reports'),
          showEndCard: true,
          endCardTitle: 'Sales Reports Hub',
          endCardDescription: 'Access itemized invoice registers, overseas collection period analysis, and product spreads.'
        }}
      >
        {/* Slide 1: Monthly Sales Value Trend */}
        <ChartSlideCard
          title="Monthly Sales Value Trend (USD)"
          subtitle="Trailing 6-month commercial invoiced export totals"
          icon={TrendingUp}
          activeFilters={activeFilterTags}
          badge={
            <span className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200">
              Peak: ${(maxTrendUSD / 1000).toFixed(0)}k
            </span>
          }
          viewAllLink={{
            label: 'View monthly turnover ledger',
            onClick: () => onNavigate && onNavigate('sales-reports')
          }}
        >
          <div className="h-44 flex items-end gap-3 pt-4 border-b border-gray-100 px-2">
            {trendData.map((d) => {
              const heightPct = maxTrendUSD > 0 ? (d.val / maxTrendUSD) * 85 : 0;
              return (
                <div key={d.month} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end group">
                  <div className="text-[10px] font-bold text-rose-800 opacity-0 group-hover:opacity-100 transition tabular-nums font-mono">
                    ${(d.val / 1000).toFixed(0)}k
                  </div>
                  <div
                    className="w-full bg-rose-600 hover:bg-rose-700 rounded-t-xl transition-all duration-300 relative group-hover:shadow-md"
                    style={{ height: `${Math.max(heightPct, 6)}%` }}
                  />
                  <span className="text-[10px] font-semibold text-ink-500 whitespace-nowrap">
                    {d.month.slice(5)}/{d.month.slice(2, 4)}
                  </span>
                </div>
              );
            })}
          </div>
        </ChartSlideCard>

        {/* Slide 2: Realization Status Balance */}
        <ChartSlideCard
          title="Realization Status Balance"
          subtitle="Realized remittances received vs outstanding wire balance"
          icon={BadgeDollarSign}
          activeFilters={activeFilterTags}
          badge={
            <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
              {totalUSD > 0 ? ((totalRealizedUSD / totalUSD) * 100).toFixed(1) : 0}% Realized
            </span>
          }
          viewAllLink={{
            label: 'View realization statement',
            onClick: () => onNavigate && onNavigate('realizations')
          }}
        >
          <div className="space-y-4 py-2">
            <div className="flex flex-wrap items-center justify-between text-xs font-bold gap-1">
              <span className="text-emerald-700">Realized: ${totalRealizedUSD.toLocaleString()}</span>
              {totalShortfallUSD > 0 && (
                <span className="text-amber-700">Shortfall: ${totalShortfallUSD.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              )}
              <span className="text-rose-700">Outstanding: ${totalOutstandingUSD.toLocaleString()}</span>
            </div>

            <div className="h-4 w-full bg-rose-100 rounded-full overflow-hidden flex">
              <div
                className="bg-emerald-500 transition-all duration-500"
                style={{ width: `${totalUSD > 0 ? (totalRealizedUSD / totalUSD) * 100 : 0}%` }}
                title={`Realized Remittances: $${totalRealizedUSD.toLocaleString()}`}
              />
              {totalShortfallUSD > 0 && (
                <div
                  className="bg-amber-400 transition-all duration-500"
                  style={{ width: `${totalUSD > 0 ? (totalShortfallUSD / totalUSD) * 100 : 0}%` }}
                  title={`Accounted Shortfall / Deductions: $${totalShortfallUSD.toLocaleString()}`}
                />
              )}
              <div
                className="bg-rose-600 transition-all duration-500"
                style={{ width: `${totalUSD > 0 ? (totalOutstandingUSD / totalUSD) * 100 : 100}%` }}
                title={`Pending Outstanding: $${totalOutstandingUSD.toLocaleString()}`}
              />
            </div>

            <div className="flex items-center justify-between text-xs font-semibold text-ink-600 pt-2 border-t border-gray-100">
              <span>Total Invoiced: <strong className="text-ink-900">${totalUSD.toLocaleString()}</strong></span>
              <span>Pending Invoices: <strong className="text-rose-700">{pendingOutstandingInvoices.length}</strong></span>
            </div>
          </div>
        </ChartSlideCard>

        {/* Slide 3: Receivables Ageing Breakdown */}
        <ChartSlideCard
          title="Receivables Ageing Breakdown"
          subtitle="Pending balance exposure grouped by overdue maturity buckets"
          icon={Clock}
          activeFilters={activeFilterTags}
          badge={
            <span className="text-[11px] font-bold text-rose-800 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200">
              90+d: ${ageingStats['90+'].toLocaleString()}
            </span>
          }
          viewAllLink={{
            label: 'View receivables ageing register',
            onClick: () => {
              const el = document.getElementById('pending-outstanding-invoices');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
            }
          }}
        >
          <div className="space-y-2.5">
            <div className="flex items-center justify-between p-2 rounded-xl bg-emerald-50/60 text-xs">
              <span className="font-semibold text-emerald-950">0–30 Days (Current)</span>
              <span className="font-bold text-emerald-900 font-mono">${ageingStats['0-30'].toLocaleString()}</span>
            </div>
            <div className="flex items-center justify-between p-2 rounded-xl bg-blue-50/60 text-xs">
              <span className="font-semibold text-blue-950">31–60 Days</span>
              <span className="font-bold text-blue-900 font-mono">${ageingStats['31-60'].toLocaleString()}</span>
            </div>
            <div className="flex items-center justify-between p-2 rounded-xl bg-amber-50/60 text-xs">
              <span className="font-semibold text-amber-950">61–90 Days</span>
              <span className="font-bold text-amber-900 font-mono">${ageingStats['61-90'].toLocaleString()}</span>
            </div>
            <div className="flex items-center justify-between p-2 rounded-xl bg-rose-50/80 text-xs font-bold border border-rose-200">
              <span className="text-rose-950">90+ Days Overdue</span>
              <span className="text-rose-700 font-mono">${ageingStats['90+'].toLocaleString()}</span>
            </div>
          </div>
        </ChartSlideCard>

        {/* Slide 4: Customer Export Value Split */}
        <ChartSlideCard
          title="Customer Export Value Split"
          subtitle="Top foreign buyers by total invoiced sales turnover"
          icon={Users}
          activeFilters={activeFilterTags}
          viewAllLink={{
            label: 'View all customers',
            onClick: () => onNavigate && onNavigate('customers')
          }}
        >
          {topCustomers.length === 0 ? (
            <p className="text-xs text-ink-500 py-12 text-center italic">No customer export data recorded.</p>
          ) : (
            <div className="space-y-3">
              {topCustomers.slice(0, 5).map((c) => (
                <div key={c.name} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="truncate max-w-[200px] text-ink-900">{c.name}</span>
                    <span className="text-ink-700 tabular-nums font-mono">${c.val.toLocaleString()} ({c.pct.toFixed(1)}%)</span>
                  </div>
                  <div className="h-2 w-full bg-gray-100 rounded-full overflow-hidden">
                    <div className="h-full bg-rose-600 rounded-full" style={{ width: `${c.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </ChartSlideCard>
      </Carousel>

      {/* Row 1: Monthly Sales Trend & Realization vs Outstanding Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Monthly Sales Value Trend Chart */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-100 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-ink-900 flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-rose-700" />
                Monthly Sales Value Trend (USD)
              </h3>
              <p className="text-[11px] text-ink-500">Trailing 6-month export invoiced volumes</p>
            </div>
            <span className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-full border border-rose-200">
              Peak: ${(maxTrendUSD / 1000).toFixed(0)}k
            </span>
          </div>

          <div className="h-56 flex items-end gap-4 pt-6 px-2">
            {trendData.map((d) => {
              const heightPct = maxTrendUSD > 0 ? (d.val / maxTrendUSD) * 85 : 0;
              return (
                <div key={d.month} className="flex-1 flex flex-col items-center gap-2 h-full justify-end group">
                  <div className="text-[10px] font-bold text-rose-800 opacity-0 group-hover:opacity-100 transition tabular-nums">
                    ${(d.val / 1000).toFixed(0)}k
                  </div>
                  <div
                    className="w-full bg-rose-600 hover:bg-rose-700 rounded-t-xl transition-all duration-300 relative group-hover:shadow-md"
                    style={{ height: `${Math.max(heightPct, 6)}%` }}
                  />
                  <span className="text-[10px] font-semibold text-ink-500 whitespace-nowrap">
                    {d.month.slice(5)}/{d.month.slice(2, 4)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Realized vs Outstanding Remittance Value */}
        <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-xs space-y-4 flex flex-col justify-between">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-900 flex items-center gap-1.5">
              <BadgeDollarSign className="w-4 h-4 text-emerald-600" />
              Realization Status Balance
            </h3>
            <p className="text-[11px] text-ink-500 mt-1">Export proceeds received vs pending overseas wire transfers.</p>
          </div>

          {/* Progress / Share Bar */}
          <div className="space-y-3 py-2">
            <div className="flex flex-wrap items-center justify-between text-xs font-bold gap-1">
              <span className="text-emerald-700">Realized: ${totalRealizedUSD.toLocaleString()}</span>
              {totalShortfallUSD > 0 && (
                <span className="text-amber-700">Shortfall: ${totalShortfallUSD.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              )}
              <span className="text-rose-700">Outstanding: ${totalOutstandingUSD.toLocaleString()}</span>
            </div>

            <div className="h-4 w-full bg-rose-100 rounded-full overflow-hidden flex">
              <div
                className="bg-emerald-500 transition-all duration-500"
                style={{ width: `${totalUSD > 0 ? (totalRealizedUSD / totalUSD) * 100 : 0}%` }}
                title={`Realized Remittances: $${totalRealizedUSD.toLocaleString()}`}
              />
              {totalShortfallUSD > 0 && (
                <div
                  className="bg-amber-400 transition-all duration-500"
                  style={{ width: `${totalUSD > 0 ? (totalShortfallUSD / totalUSD) * 100 : 0}%` }}
                  title={`Accounted Shortfall / Deductions: $${totalShortfallUSD.toLocaleString()}`}
                />
              )}
              <div
                className="bg-rose-600 transition-all duration-500"
                style={{ width: `${totalUSD > 0 ? (totalOutstandingUSD / totalUSD) * 100 : 100}%` }}
                title={`Pending Outstanding: $${totalOutstandingUSD.toLocaleString()}`}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between text-[11px] text-ink-500 font-medium gap-1">
              <span>{totalUSD > 0 ? ((totalRealizedUSD / totalUSD) * 100).toFixed(1) : 0}% Realized</span>
              {totalShortfallUSD > 0 && (
                <span className="text-amber-800 font-semibold">{totalUSD > 0 ? ((totalShortfallUSD / totalUSD) * 100).toFixed(1) : 0}% Shortfall</span>
              )}
              <span>{totalUSD > 0 ? ((totalOutstandingUSD / totalUSD) * 100).toFixed(1) : 0}% Pending</span>
            </div>
            {totalShortfallUSD > 0 && (
              <p className="text-[10px] text-ink-500 italic mt-0.5">
                * Invoices settled with wire/discrepancy shortfalls are marked Fully Realized and excluded from Pending Outstanding.
              </p>
            )}
          </div>

          {/* Ageing Breakdown */}
          <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-200 text-xs space-y-2">
            <div className="font-bold text-[10px] text-ink-500 uppercase tracking-wider">Receivables Ageing Breakdown:</div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-emerald-800 font-medium">0–30 days:</span>
              <span className="font-bold tabular-nums">${ageingStats['0-30'].toLocaleString()}</span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-blue-800 font-medium">31–60 days:</span>
              <span className="font-bold tabular-nums">${ageingStats['31-60'].toLocaleString()}</span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-amber-800 font-medium">61–90 days:</span>
              <span className="font-bold tabular-nums">${ageingStats['61-90'].toLocaleString()}</span>
            </div>
            <div className="flex items-center justify-between text-[11px] pt-1 border-t border-gray-200">
              <span className="text-rose-800 font-bold">90+ days overdue:</span>
              <span className="font-extrabold text-rose-800 tabular-nums">${ageingStats['90+'].toLocaleString()}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              const el = document.getElementById('pending-outstanding-invoices');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
            }}
            className="w-full py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 hover:text-rose-900 border border-rose-200 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer"
          >
            <span>View All {pendingOutstandingInvoices.length} Unrealized Invoices</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* PENDING OUTSTANDING & UNREALIZED INVOICES LEDGER */}
      {/* ==================================================================== */}
      <div id="pending-outstanding-invoices" className="bg-white rounded-2xl border border-gray-100 p-6 shadow-xs space-y-6">
        {/* Header & Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-gray-100">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-extrabold text-ink-900 flex items-center gap-2">
                <BadgeDollarSign className="w-5 h-5 text-rose-700" />
                Pending Outstanding &amp; Unrealized Invoices
              </h3>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
                {pendingOutstandingInvoices.length} Invoices Pending
              </span>
            </div>
            <p className="text-xs text-ink-500 mt-0.5">
              Itemized audit register of commercial invoices awaiting foreign currency realization and bank remittances.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Search Box */}
            <div className="relative min-w-[220px]">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                type="text"
                placeholder="Search invoice #, customer, product, country..."
                value={outstandingSearch}
                onChange={(e) => setOutstandingSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:border-rose-400 outline-none transition"
              />
            </div>

            {/* Sort Selector */}
            <select
              value={outstandingSortBy}
              onChange={(e) => setOutstandingSortBy(e.target.value as any)}
              className="text-xs font-semibold px-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl focus:border-rose-400 outline-none transition text-ink-800"
            >
              <option value="amount-desc">Sort: Highest Outstanding (USD)</option>
              <option value="amount-asc">Sort: Lowest Outstanding (USD)</option>
              <option value="days-desc">Sort: Oldest Pending (Days)</option>
              <option value="days-asc">Sort: Newest Pending (Days)</option>
              <option value="date-desc">Sort: Invoice Date (Recent first)</option>
              <option value="inv-asc">Sort: Invoice # (A to Z)</option>
            </select>

            {/* Export CSV Button */}
            <button
              onClick={handleExportOutstandingCSV}
              className="px-3.5 py-1.5 bg-white hover:bg-rose-50 border border-gray-200 hover:border-rose-300 text-rose-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition shadow-xs cursor-pointer"
              title="Download pending outstanding invoices spreadsheet"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Outstanding CSV</span>
            </button>

            {/* Link to Realization module */}
            {onNavigate && (
              <button
                onClick={() => onNavigate('realizations')}
                className="px-3.5 py-1.5 bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition shadow-xs cursor-pointer"
              >
                <span>Realization Register</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Executive Outstanding Summary KPI Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
            <span className="text-[10px] font-bold text-ink-500 uppercase block">Pending Invoices</span>
            <span className="text-lg font-black text-ink-900 mt-0.5 block">{outstandingMetrics.totalCount}</span>
            <span className="text-[10px] text-ink-500 mt-0.5 block">
              {totalInvoices > 0 ? `${((outstandingMetrics.totalCount / totalInvoices) * 100).toFixed(0)}% of total invoices` : '—'}
            </span>
          </div>

          <div className="p-3 bg-rose-50 rounded-xl border border-rose-200">
            <span className="text-[10px] font-bold text-rose-800 uppercase block">Total Outstanding (USD)</span>
            <span className="text-lg font-black text-rose-950 mt-0.5 block">
              ${outstandingMetrics.totalUSD.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="text-[10px] text-rose-800 font-semibold mt-0.5 block">Awaiting foreign wire</span>
          </div>

          <div className="p-3 bg-amber-50 rounded-xl border border-amber-200">
            <span className="text-[10px] font-bold text-amber-800 uppercase block">Indicative INR Value</span>
            <span className="text-lg font-black text-amber-950 mt-0.5 block">
              {formatINR(outstandingMetrics.totalINR)}
            </span>
            <span className="text-[10px] text-amber-800 font-semibold mt-0.5 block">At booked forward rates</span>
          </div>

          <div className="p-3 bg-blue-50 rounded-xl border border-blue-200">
            <span className="text-[10px] font-bold text-blue-800 uppercase block">Not Realized (Zero Wire)</span>
            <span className="text-lg font-black text-blue-950 mt-0.5 block">{outstandingMetrics.notRealizedCount}</span>
            <span className="text-[10px] text-blue-800 font-semibold mt-0.5 block">No advance received</span>
          </div>

          <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200">
            <span className="text-[10px] font-bold text-emerald-800 uppercase block">Partially Realized</span>
            <span className="text-lg font-black text-emerald-950 mt-0.5 block">{outstandingMetrics.partiallyRealizedCount}</span>
            <span className="text-[10px] text-emerald-800 font-semibold mt-0.5 block">
              ${outstandingMetrics.advanceReceivedUSD.toLocaleString()} advance in
            </span>
          </div>
        </div>

        {/* Quick Filter Pill Buttons */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            onClick={() => setOutstandingStatusFilter('all')}
            className={`px-3 py-1 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              outstandingStatusFilter === 'all'
                ? 'bg-ink-900 text-white shadow-2xs'
                : 'bg-gray-100 text-ink-600 hover:bg-gray-200'
            }`}
          >
            <span>All Pending</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-white/20">
              {pendingOutstandingInvoices.length}
            </span>
          </button>

          <button
            onClick={() => setOutstandingStatusFilter('not-realized')}
            className={`px-3 py-1 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              outstandingStatusFilter === 'not-realized'
                ? 'bg-rose-700 text-white shadow-2xs'
                : 'bg-rose-50 text-rose-800 hover:bg-rose-100'
            }`}
          >
            <span>Not Realized</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-white/20">
              {outstandingMetrics.notRealizedCount}
            </span>
          </button>

          <button
            onClick={() => setOutstandingStatusFilter('partially-realized')}
            className={`px-3 py-1 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              outstandingStatusFilter === 'partially-realized'
                ? 'bg-amber-600 text-white shadow-2xs'
                : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
            }`}
          >
            <span>Partially Realized</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-white/20">
              {outstandingMetrics.partiallyRealizedCount}
            </span>
          </button>

          <button
            onClick={() => setOutstandingStatusFilter('overdue')}
            className={`px-3 py-1 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              outstandingStatusFilter === 'overdue'
                ? 'bg-rose-900 text-white shadow-2xs'
                : 'bg-gray-100 text-ink-700 hover:bg-gray-200'
            }`}
          >
            <span>Overdue (&gt; 60 Days)</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-white/20">
              {outstandingMetrics.overdueCount}
            </span>
          </button>

          {outstandingSearch && (
            <button
              onClick={() => setOutstandingSearch('')}
              className="text-xs text-rose-700 hover:text-rose-900 font-bold ml-auto flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Clear Search</span>
            </button>
          )}
        </div>

        {/* Table View */}
        <div className="overflow-x-auto rounded-xl border border-gray-200">
          <table className="w-full text-left text-xs border-collapse min-w-[980px]">
            <thead>
              <tr className="bg-gray-50 text-[10px] font-bold text-ink-500 uppercase border-b border-gray-200 tracking-wider">
                <th className="py-2.5 px-3 text-center w-12">#</th>
                <th className="py-2.5 px-3 w-40">Invoice # &amp; Date</th>
                <th className="py-2.5 px-3 min-w-[180px]">Consignee / Customer</th>
                <th className="py-2.5 px-3 text-right">Invoiced (USD)</th>
                <th className="py-2.5 px-3 text-right">Realized (USD)</th>
                <th className="py-2.5 px-3 text-right bg-rose-50/50">Outstanding (USD)</th>
                <th className="py-2.5 px-3 text-center">Forward Rate</th>
                <th className="py-2.5 px-3 text-right">Indicative INR</th>
                <th className="py-2.5 px-3 text-center">Days Pending</th>
                <th className="py-2.5 px-3 text-center">Status</th>
                <th className="py-2.5 px-3 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-medium">
              {filteredOutstandingInvoices.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-ink-500">
                    <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
                    <p className="font-bold text-sm text-ink-800">No pending outstanding invoices match your criteria</p>
                    <p className="text-xs text-ink-500 mt-1">Try clearing filters or search to view more records.</p>
                  </td>
                </tr>
              ) : (
                paginatedOutstandingInvoices.map((inv, idx) => {
                  const globalIdx = (outstandingPage - 1) * outstandingPageSize + idx + 1;
                  const scopedMetrics = getInvoiceFilteredMetrics(inv);
                  const realizedUSD = scopedMetrics.realizedUsd;
                  const realizedPct = scopedMetrics.usd > 0 ? ((realizedUSD / scopedMetrics.usd) * 100).toFixed(0) : '0';

                  let daysBadgeColor = 'bg-emerald-50 text-emerald-800 border-emerald-200';
                  if (inv.daysPending > 90) {
                    daysBadgeColor = 'bg-rose-100 text-rose-800 border-rose-300 font-extrabold';
                  } else if (inv.daysPending > 60) {
                    daysBadgeColor = 'bg-amber-50 text-amber-800 border-amber-200 font-bold';
                  } else if (inv.daysPending > 30) {
                    daysBadgeColor = 'bg-blue-50 text-blue-800 border-blue-200';
                  }

                  return (
                    <tr key={inv.id} className="hover:bg-rose-50/20 transition-colors">
                      <td className="py-3 px-3 text-center font-mono text-ink-400 font-semibold">{globalIdx}</td>
                      <td className="py-3 px-3 align-middle whitespace-nowrap">
                        {onNavigate ? (
                          <button
                            type="button"
                            onClick={() => onNavigate('invoices')}
                            className="font-mono font-bold text-rose-700 hover:text-rose-900 hover:underline text-left cursor-pointer transition flex items-center gap-1 group/inv"
                            title="Open Invoices Register"
                          >
                            <span>{inv.invoiceNo}</span>
                            <ArrowUpRight className="w-3 h-3 opacity-60 group-hover/inv:opacity-100" />
                          </button>
                        ) : (
                          <div className="font-mono font-bold text-rose-700">{inv.invoiceNo}</div>
                        )}
                        <div className="text-[11px] text-ink-600 mt-0.5">{inv.invoiceDate}</div>
                        {inv.salesOrderNo && (
                          <div className="text-[10px] text-blue-700 font-mono font-semibold">SO: {inv.salesOrderNo}</div>
                        )}
                      </td>
                      <td className="py-3 px-3 align-middle">
                        <div className="font-extrabold text-ink-900 leading-tight truncate max-w-[220px]" title={inv.consigneeNameDisplay}>
                          {inv.consigneeNameDisplay}
                        </div>
                        <div className="text-[10px] text-ink-500 flex items-center gap-1 mt-0.5">
                          <Globe className="w-3 h-3 text-ink-400 shrink-0" />
                          <span>{inv.countryDisplay}</span>
                          {inv.buyerNameDisplay && inv.buyerNameDisplay !== inv.consigneeNameDisplay && (
                            <span className="text-ink-400 truncate max-w-[120px]">· Buyer: {inv.buyerNameDisplay}</span>
                          )}
                        </div>
                        {inv.lineItems && inv.lineItems.length > 0 && (
                          <div
                            className="text-[10px] text-ink-600 truncate max-w-[220px] mt-0.5 flex items-center gap-1 font-normal"
                            title={inv.lineItems.map((l) => speciesMap.get(l.speciesId)?.name || l.productDescription || 'Product').join(', ')}
                          >
                            <Boxes className="w-2.5 h-2.5 text-ink-400 shrink-0" />
                            <span className="truncate">
                              {inv.lineItems.map((l) => speciesMap.get(l.speciesId)?.name || l.productDescription || 'Product').slice(0, 2).join(', ')}
                              {inv.lineItems.length > 2 ? ` +${inv.lineItems.length - 2} more` : ''}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-extrabold text-ink-900 tabular-nums whitespace-nowrap">
                        ${scopedMetrics.usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                        {realizedUSD > 0 ? (
                          <div>
                            <div className="font-bold text-emerald-700">${realizedUSD.toLocaleString()}</div>
                            <div className="text-[10px] text-emerald-600 font-medium">({realizedPct}%)</div>
                          </div>
                        ) : (
                          <span className="text-ink-400 font-mono text-[11px]">$0.00 (0%)</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right bg-rose-50/40 whitespace-nowrap">
                        <div className="font-black text-rose-950 tabular-nums text-xs">
                          ${scopedMetrics.outstandingUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                        <div className="text-[10px] text-rose-700 font-semibold">
                          {realizedUSD > 0 ? `${(100 - parseFloat(realizedPct)).toFixed(0)}% pending` : '100% pending'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center font-mono font-bold text-blue-800 tabular-nums text-[11px] whitespace-nowrap">
                        ₹{formatForwardRate(inv.bankRate)}
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-ink-900 tabular-nums whitespace-nowrap">
                        {formatINR(inv.indicativeOutstandingINR)}
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] border ${daysBadgeColor}`}>
                          <Clock className="w-3 h-3" />
                          <span>{inv.daysPending}d</span>
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <StatusBadge status={inv.realizationStatus} />
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setRealizationTarget(inv)}
                          className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 hover:text-rose-900 rounded-lg text-xs font-bold transition flex items-center gap-1 border border-rose-200 shadow-2xs whitespace-nowrap cursor-pointer mx-auto"
                          title="Record or view realization settlement for this invoice"
                        >
                          <BadgeDollarSign className="w-3.5 h-3.5" />
                          <span>Settle</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {filteredOutstandingInvoices.length > 0 && (
              <tfoot>
                <tr className="bg-gray-50/95 font-bold text-ink-900 border-t-2 border-gray-200">
                  <td colSpan={3} className="py-3 px-3 uppercase text-[10px] text-ink-500 text-right">
                    Total Pending ({filteredOutstandingInvoices.length} Invoices)
                  </td>
                  <td className="py-3 px-3 text-right font-extrabold text-ink-900">
                    ${filteredOutstandingInvoices.reduce((s, i) => s + i.totalAmountCurrency, 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="py-3 px-3 text-right font-bold text-emerald-800">
                    ${filteredOutstandingInvoices.reduce((s, i) => s + (i.totalRealizedCurrency || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className="py-3 px-3 text-right font-black text-rose-950 text-sm bg-rose-50/60">
                    ${filteredOutstandingInvoices.reduce((s, i) => s + i.balanceRealizationCurrency, 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td></td>
                  <td className="py-3 px-3 text-right font-black text-ink-950">
                    {formatINR(filteredOutstandingInvoices.reduce((s, i) => s + i.indicativeOutstandingINR, 0))}
                  </td>
                  <td colSpan={3}></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Pagination Controls */}
        {filteredOutstandingInvoices.length > 0 && (
          <PaginationControls
            currentPage={outstandingPage}
            totalItems={filteredOutstandingInvoices.length}
            pageSize={outstandingPageSize}
            onPageChange={setOutstandingPage}
            onPageSizeChange={(newSize) => {
              setOutstandingPageSize(newSize);
              setOutstandingPage(1);
            }}
            pageSizeOptions={[10, 25, 50, 100]}
          />
        )}
      </div>

      {/* Row 2: Customer Split, Product Split & Destination Ports */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Customer Distribution */}
        <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-900 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-rose-700" />
              Customer Value Split (Top 5)
            </h3>
            {onNavigate && (
              <button
                onClick={() => onNavigate('customers')}
                className="text-[11px] text-rose-700 font-bold hover:underline flex items-center gap-0.5"
              >
                <span>View All</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="space-y-3 pt-1">
            {topCustomers.length === 0 ? (
              <p className="text-xs text-ink-500 py-6 text-center">No export invoices recorded.</p>
            ) : (
              topCustomers.map((c) => (
                <div key={c.name} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="truncate max-w-[170px] text-ink-900">{c.name}</span>
                    <span className="text-ink-700 tabular-nums">${c.val.toLocaleString()} ({c.pct.toFixed(1)}%)</span>
                  </div>
                  <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
                    <div className="h-full bg-rose-600 rounded-full" style={{ width: `${c.pct}%` }} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Product / Species Distribution */}
        <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-900 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-rose-700" />
              Product Export Share
            </h3>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                {fullProductShareMatrix.length} Commodities
              </span>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('species')}
                  className="text-[11px] text-rose-700 font-bold hover:underline flex items-center gap-0.5 cursor-pointer"
                  title="Open Commercial Product & Species Master"
                >
                  <span>Products</span>
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div className="space-y-3 pt-1">
            {topProducts.length === 0 ? (
              <p className="text-xs text-ink-500 py-6 text-center">No product data recorded.</p>
            ) : (
              topProducts.map((p) => (
                <div key={p.id} className="space-y-1">
                  <div className="flex justify-between items-baseline text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedProductIds((prev) =>
                          prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                        )
                      }
                      className="truncate max-w-[170px] text-ink-900 font-bold hover:text-rose-700 hover:underline text-left transition flex items-center gap-1 cursor-pointer"
                      title={`Filter dashboard for ${p.name}`}
                    >
                      <span className="truncate">{p.name}</span>
                      {selectedProductIds.includes(p.id) && (
                        <span className="shrink-0 text-[9px] px-1 bg-blue-100 text-blue-800 rounded font-bold">Filtered</span>
                      )}
                    </button>
                    <span className="text-ink-700 tabular-nums font-bold text-[11px]">
                      ${p.totalUSD.toLocaleString()} ({p.valueSharePct.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-[10px] text-ink-500 font-mono">
                    <span>{formatKg(p.totalWeightKg)} ({p.volumeSharePct.toFixed(1)}% wt)</span>
                    <span className="text-emerald-700 font-bold">${p.avgRatePerKg.toFixed(2)}/kg</span>
                  </div>
                  <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden flex">
                    <div className="h-full bg-emerald-500" style={{ width: `${p.valueSharePct}%` }} title="Value share" />
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="pt-2 border-t border-gray-100">
            <a
              href="#commercial-product-share-matrix"
              className="text-[11px] font-bold text-rose-700 hover:text-rose-900 flex items-center justify-between group"
            >
              <span>Explore Full Product Share Matrix ({fullProductShareMatrix.length} items)</span>
              <ArrowUpRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
            </a>
          </div>
        </div>

        {/* Destination Port Volume */}
        <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-900 flex items-center gap-1.5">
              <Anchor className="w-4 h-4 text-rose-700" />
              Discharge Port Cargo Volume
            </h3>
            {onNavigate && (
              <button
                onClick={() => onNavigate('ports')}
                className="text-[11px] text-rose-700 font-bold hover:underline flex items-center gap-0.5"
              >
                <span>Ports</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="space-y-3 pt-1">
            {topPorts.length === 0 ? (
              <p className="text-xs text-ink-500 py-6 text-center">No port shipment volume data.</p>
            ) : (
              topPorts.map((pt) => (
                <div key={pt.code} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="truncate max-w-[170px] text-ink-900">
                      {pt.name} ({pt.code})
                    </span>
                    <span className="text-ink-700 tabular-nums">{formatKg(pt.wt)} ({pt.pct.toFixed(1)}%)</span>
                  </div>
                  <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
                    <div className="h-full bg-blue-500 rounded-full" style={{ width: `${pt.pct}%` }} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* FULL COMMERCIAL PRODUCT SHARE MATRIX (COMPLETE INTERACTIVE COMPONENT) */}
      {/* ==================================================================== */}
      <div id="commercial-product-share-matrix" className="bg-white rounded-2xl border border-gray-100 p-6 shadow-xs space-y-6">
        {/* Header & Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-gray-100">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-extrabold text-ink-900 flex items-center gap-2">
                <Boxes className="w-5 h-5 text-rose-700" />
                Commercial Product Share Matrix
              </h3>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                {fullProductShareMatrix.length} Export Commodities
              </span>
            </div>
            <p className="text-xs text-ink-500 mt-0.5">
              Comprehensive volumetric, revenue share, and $/Kg realization cross-tabulation across all shipments.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Search Box */}
            <div className="relative min-w-[200px]">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                type="text"
                placeholder="Search commodity, HS code..."
                value={matrixSearch}
                onChange={(e) => setMatrixSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:border-rose-400 outline-none transition"
              />
            </div>

            {/* Sort Selector */}
            <select
              value={matrixSortBy}
              onChange={(e) => setMatrixSortBy(e.target.value as any)}
              className="text-xs font-semibold px-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl focus:border-rose-400 outline-none transition text-ink-800"
            >
              <option value="value">Sort: Sales Value (USD)</option>
              <option value="weight">Sort: Net Weight (Kg)</option>
              <option value="rate">Sort: Realization Rate ($/Kg)</option>
              <option value="shipments">Sort: Shipment Count</option>
              <option value="name">Sort: Commodity Name</option>
            </select>

            <button
              onClick={() => setMatrixSortDir(matrixSortDir === 'desc' ? 'asc' : 'desc')}
              className="p-1.5 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl text-ink-600 transition"
              title={matrixSortDir === 'desc' ? 'Descending' : 'Ascending'}
              aria-label="Toggle sort direction"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
            </button>

            {/* View Mode Toggle */}
            <div className="flex items-center bg-gray-100 p-1 rounded-xl">
              <button
                onClick={() => setMatrixViewMode('table')}
                className={`p-1.5 rounded-lg text-xs font-bold transition ${
                  matrixViewMode === 'table' ? 'bg-white text-rose-700 shadow-xs' : 'text-ink-600 hover:text-ink-900'
                }`}
                title="Table View"
                aria-label="Table View"
              >
                <Table className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setMatrixViewMode('cards')}
                className={`p-1.5 rounded-lg text-xs font-bold transition ${
                  matrixViewMode === 'cards' ? 'bg-white text-rose-700 shadow-xs' : 'text-ink-600 hover:text-ink-900'
                }`}
                title="Grid Cards View"
                aria-label="Grid Cards View"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* CSV Export */}
            <button
              onClick={handleExportMatrixCSV}
              className="px-3.5 py-1.5 bg-white hover:bg-rose-50 border border-gray-200 hover:border-rose-300 text-rose-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition shadow-xs cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Matrix CSV</span>
            </button>

            {/* Quick Navigation to Connected Pages */}
            {onNavigate && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onNavigate('species')}
                  className="px-3 py-1.5 bg-white hover:bg-rose-50 border border-gray-200 hover:border-rose-300 text-rose-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition shadow-2xs cursor-pointer"
                  title="Open Commercial Product & Species Master"
                >
                  <Boxes className="w-3.5 h-3.5" />
                  <span>Product Master</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('sales-reports')}
                  className="px-3 py-1.5 bg-white hover:bg-rose-50 border border-gray-200 hover:border-rose-300 text-rose-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition shadow-2xs cursor-pointer"
                  title="Open Sales Reports Hub"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Sales Reports</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Executive KPI Summary Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
            <span className="text-[10px] font-bold text-ink-500 uppercase block">Active Commodities</span>
            <span className="text-lg font-black text-ink-900 mt-0.5 block">{fullProductShareMatrix.length}</span>
            <span className="text-[10px] text-ink-500 mt-0.5 block">Across {totalInvoices} Invoices</span>
          </div>
          <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
            <span className="text-[10px] font-bold text-ink-500 uppercase block">Total Net Weight</span>
            <span className="text-lg font-black text-ink-900 mt-0.5 block">{formatKg(totalWeightKg)}</span>
            <span className="text-[10px] text-ink-500 mt-0.5 block">{fullProductShareMatrix.reduce((s, p) => s + p.totalCartons, 0).toLocaleString()} Cartons</span>
          </div>
          <div className="p-3 bg-rose-50 rounded-xl border border-rose-200">
            <span className="text-[10px] font-bold text-rose-800 uppercase block">Total Export Value</span>
            <span className="text-lg font-black text-rose-950 mt-0.5 block">${totalUSD.toLocaleString()}</span>
            <span className="text-[10px] text-rose-800 font-semibold mt-0.5 block">≈ {formatINR(totalUSD * 84.5)}</span>
          </div>
          <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200">
            <span className="text-[10px] font-bold text-emerald-800 uppercase block">Weighted Realization</span>
            <span className="text-lg font-black text-emerald-950 mt-0.5 block">${avgUSDPerKg.toFixed(2)}/kg</span>
            <span className="text-[10px] text-emerald-800 font-semibold mt-0.5 block">Overall Portfolio Avg</span>
          </div>
          <div className="p-3 bg-cyan-50 rounded-xl border border-cyan-200">
            <span className="text-[10px] font-bold text-cyan-800 uppercase block">Top Commodity</span>
            <span className="text-xs font-black text-cyan-950 mt-1 block truncate" title={fullProductShareMatrix[0]?.name || 'N/A'}>
              {fullProductShareMatrix[0]?.name || 'N/A'}
            </span>
            <span className="text-[10px] text-cyan-800 font-bold mt-0.5 block">
              {fullProductShareMatrix[0] ? `$${fullProductShareMatrix[0].totalUSD.toLocaleString()} (${fullProductShareMatrix[0].valueSharePct.toFixed(1)}%)` : '—'}
            </span>
          </div>
        </div>

        {/* View Mode 1: Table View */}
        {matrixViewMode === 'table' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-gray-50 text-[10px] font-bold text-ink-500 uppercase border-b border-gray-200">
                  <th className="py-2.5 px-3 text-center">#</th>
                  <th className="py-2.5 px-3">Export Commodity / Species</th>
                  <th className="py-2.5 px-3 font-mono">HS Code</th>
                  <th className="py-2.5 px-3 text-center">Shipments</th>
                  <th className="py-2.5 px-3 text-right">Net Wt (Kg)</th>
                  <th className="py-2.5 px-3 text-right">Vol Share</th>
                  <th className="py-2.5 px-3 text-right">Cartons</th>
                  <th className="py-2.5 px-3 text-right">Sales Value (USD)</th>
                  <th className="py-2.5 px-3 text-right">Value Share</th>
                  <th className="py-2.5 px-3 text-right">Avg Rate ($/Kg)</th>
                  <th className="py-2.5 px-3 text-right">Price Spread</th>
                  <th className="py-2.5 px-3 text-right">Indicative INR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 font-medium">
                {displayProductMatrix.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="py-8 text-center text-ink-500">
                      No commodities matched the search or filter query.
                    </td>
                  </tr>
                ) : (
                  displayProductMatrix.map((p, idx) => (
                    <tr key={p.id} className="hover:bg-rose-50/20 transition-colors">
                      <td className="py-2.5 px-3 text-center font-mono text-ink-400 font-semibold">{idx + 1}</td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedProductIds((prev) =>
                                prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                              )
                            }
                            className="font-extrabold text-ink-900 hover:text-rose-700 hover:underline text-left transition cursor-pointer"
                            title={`Filter dashboard for ${p.name}`}
                          >
                            {p.name}
                          </button>
                          {p.speciesHeadName && (
                            <span className="px-1.5 py-0.2 bg-rose-50 text-rose-700 border border-rose-200 rounded text-[9px] font-bold">
                              {p.speciesHeadName}
                            </span>
                          )}
                          {selectedProductIds.includes(p.id) && (
                            <span className="px-1.5 py-0.2 bg-blue-100 text-blue-800 rounded text-[9px] font-bold">
                              Filtered
                            </span>
                          )}
                        </div>
                        {p.scientificName && (
                          <div className="text-[10px] italic text-ink-400 font-normal">{p.scientificName}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-ink-600 font-medium">{p.hsCode}</td>
                      <td className="py-2.5 px-3 text-center">
                        <span className="px-2 py-0.5 rounded-full bg-gray-100 text-ink-700 font-bold text-[10px]">
                          {p.invoicesCount} inv
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-ink-900 tabular-nums">
                        {formatKg(p.totalWeightKg)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="font-semibold text-ink-700 tabular-nums">{p.volumeSharePct.toFixed(1)}%</div>
                        <div className="h-1 w-14 bg-gray-100 rounded-full overflow-hidden ml-auto mt-0.5">
                          <div className="h-full bg-blue-500 rounded-full" style={{ width: `${Math.min(100, p.volumeSharePct)}%` }} />
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right text-ink-600 tabular-nums">
                        {p.totalCartons > 0 ? p.totalCartons.toLocaleString() : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-black text-rose-950 tabular-nums">
                        ${p.totalUSD.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="font-bold text-rose-800 tabular-nums">{p.valueSharePct.toFixed(1)}%</div>
                        <div className="h-1 w-14 bg-gray-100 rounded-full overflow-hidden ml-auto mt-0.5">
                          <div className="h-full bg-rose-600 rounded-full" style={{ width: `${Math.min(100, p.valueSharePct)}%` }} />
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-extrabold text-emerald-700 tabular-nums">
                        ${p.avgRatePerKg.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[11px] text-amber-800 tabular-nums">
                        ${p.minRate.toFixed(2)} – ${p.maxRate.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-ink-700 font-semibold tabular-nums">
                        {formatINR(p.indicativeINR)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="bg-gray-50/90 font-bold text-ink-900 border-t-2 border-gray-200">
                  <td colSpan={4} className="py-3 px-3 uppercase text-[10px] text-ink-500 text-right">
                    Total Portfolio ({displayProductMatrix.length} commodities)
                  </td>
                  <td className="py-3 px-3 text-right font-extrabold text-ink-900">
                    {formatKg(displayProductMatrix.reduce((s, p) => s + p.totalWeightKg, 0))}
                  </td>
                  <td className="py-3 px-3 text-right font-bold text-blue-700">
                    {displayProductMatrix.reduce((s, p) => s + p.volumeSharePct, 0).toFixed(1)}%
                  </td>
                  <td className="py-3 px-3 text-right text-ink-700 font-bold">
                    {displayProductMatrix.reduce((s, p) => s + p.totalCartons, 0).toLocaleString()}
                  </td>
                  <td className="py-3 px-3 text-right font-black text-rose-950 text-sm">
                    ${displayProductMatrix.reduce((s, p) => s + p.totalUSD, 0).toLocaleString()}
                  </td>
                  <td className="py-3 px-3 text-right font-bold text-rose-800">
                    {displayProductMatrix.reduce((s, p) => s + p.valueSharePct, 0).toFixed(1)}%
                  </td>
                  <td className="py-3 px-3 text-right font-black text-emerald-800">
                    ${(displayProductMatrix.reduce((s, p) => s + p.totalUSD, 0) / (displayProductMatrix.reduce((s, p) => s + p.totalWeightKg, 0) || 1)).toFixed(2)}/kg
                  </td>
                  <td></td>
                  <td className="py-3 px-3 text-right font-bold text-ink-900">
                    {formatINR(displayProductMatrix.reduce((s, p) => s + p.indicativeINR, 0))}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* View Mode 2: Grid Cards View */}
        {matrixViewMode === 'cards' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {displayProductMatrix.map((p, idx) => (
              <div key={p.id} className="p-4 bg-gray-50/80 hover:bg-rose-50/30 rounded-2xl border border-gray-200 transition space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-mono text-ink-400 font-bold">#{idx + 1}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedProductIds((prev) =>
                          prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                        )
                      }
                      className="text-sm font-extrabold text-ink-900 leading-snug hover:text-rose-700 hover:underline text-left block cursor-pointer"
                      title={`Filter dashboard for ${p.name}`}
                    >
                      {p.name}
                    </button>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-[11px] font-mono text-ink-500">HS {p.hsCode}</span>
                      {p.speciesHeadName && (
                        <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200">
                          {p.speciesHeadName}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-gray-200 text-ink-700">
                      {p.invoicesCount} inv
                    </span>
                    {selectedProductIds.includes(p.id) && (
                      <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-blue-100 text-blue-800">
                        Filtered
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-gray-200/60">
                  <div>
                    <span className="text-[10px] text-ink-400 block font-bold uppercase">Weight</span>
                    <span className="font-extrabold text-ink-900">{formatKg(p.totalWeightKg)}</span>
                    <span className="text-[10px] text-blue-700 font-semibold block">{p.volumeSharePct.toFixed(1)}% vol</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-ink-400 block font-bold uppercase">Sales USD</span>
                    <span className="font-black text-rose-950">${p.totalUSD.toLocaleString()}</span>
                    <span className="text-[10px] text-rose-700 font-semibold block">{p.valueSharePct.toFixed(1)}% val</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-ink-400 block font-bold uppercase">Weighted Avg</span>
                    <span className="font-extrabold text-emerald-700">${p.avgRatePerKg.toFixed(2)}/kg</span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-ink-400 block font-bold uppercase">Spread</span>
                    <span className="font-mono text-[11px] text-amber-800 font-bold">${p.minRate.toFixed(2)} – ${p.maxRate.toFixed(2)}</span>
                  </div>
                </div>

                <div className="space-y-1 pt-1">
                  <div className="flex justify-between text-[10px] text-ink-500 font-medium">
                    <span>Revenue Share Bar</span>
                    <span className="font-bold text-rose-700">{p.valueSharePct.toFixed(1)}%</span>
                  </div>
                  <div className="h-1.5 w-full bg-gray-200 rounded-full overflow-hidden">
                    <div className="h-full bg-rose-600 rounded-full" style={{ width: `${Math.min(100, p.valueSharePct)}%` }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ==================================================================== */}
      {/* FILTERED INVOICES BREAKDOWN (VISIBLE WHENEVER ANY FILTER IS ACTIVE) */}
      {/* ==================================================================== */}
      {hasActiveFilter && (() => {
        const rows = filteredInvoices.map((inv) => {
          const m = getInvoiceFilteredMetrics(inv);
          const cust = customerMap.get(inv.consigneeId);
          const matchingLines = hasLineLevelFilter
            ? (inv.lineItems || []).filter(doesLineMatchActiveFilters)
            : (inv.lineItems || []);
          const productLabels = Array.from(
            new Set(
              matchingLines.map(
                (l) => (speciesMap.get(l.speciesId)?.name || l.productDescription || 'Export Seafood').trim()
              )
            )
          );
          const exRate =
            (inv.exchangeRate || 0) > 0
              ? inv.exchangeRate
              : m.realizedUsd > 0 && m.realizedInr > 0
              ? m.realizedInr / m.realizedUsd
              : 84.5;
          const salesInr =
            m.realizedInr > 0
              ? Number((m.realizedInr + m.outstandingUsd * exRate).toFixed(2))
              : Number((m.usd * exRate).toFixed(2));
          return {
            inv,
            m,
            customerName: cust?.name || inv.consigneeName || inv.buyerName || 'Overseas Buyer',
            productLabels,
            salesInr
          };
        });
        const sumWeight = rows.reduce((s, r) => s + r.m.weightKg, 0);
        const sumUsd = rows.reduce((s, r) => s + r.m.usd, 0);
        const sumSalesInr = rows.reduce((s, r) => s + r.salesInr, 0);
        const sumRealizedInr = rows.reduce((s, r) => s + r.m.realizedInr, 0);

        return (
          <div id="filtered-invoices-breakdown" className="bg-white rounded-2xl border border-rose-200/80 p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-gray-100">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-extrabold text-ink-900 flex items-center gap-2">
                    <FileText className="w-5 h-5 text-rose-700" />
                    Filtered Invoices Breakdown
                  </h3>
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
                    {rows.length} {rows.length === 1 ? 'Invoice' : 'Invoices'}
                  </span>
                </div>
                <p className="text-xs text-ink-500 mt-0.5">
                  Full invoice-wise quantity, USD, and INR sales values matching the active filter criteria.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div className="px-3 py-1.5 rounded-xl bg-gray-50 border border-gray-200">
                  <span className="text-ink-500 font-medium">Total Qty: </span>
                  <strong className="text-ink-900 font-mono">{formatKg(sumWeight)}</strong>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-200">
                  <span className="text-blue-700 font-medium">Sales USD: </span>
                  <strong className="text-blue-950 font-mono">
                    ${sumUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </strong>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200">
                  <span className="text-emerald-700 font-medium">Sales INR: </span>
                  <strong className="text-emerald-950 font-mono">{formatINR(sumSalesInr)}</strong>
                </div>
              </div>
            </div>

            {rows.length === 0 ? (
              <div className="py-10 text-center text-xs text-ink-500">
                No commercial invoices match the active filter criteria.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-gray-50 border-y border-gray-200 text-ink-700 font-bold">
                      <th className="py-2.5 px-3 text-left">#</th>
                      <th className="py-2.5 px-3 text-left">Invoice No.</th>
                      <th className="py-2.5 px-3 text-left">Date</th>
                      <th className="py-2.5 px-3 text-left">Buyer / Consignee</th>
                      <th className="py-2.5 px-3 text-left">Matched Products</th>
                      <th className="py-2.5 px-3 text-right">Quantity (Kg)</th>
                      <th className="py-2.5 px-3 text-right">Sales Value (USD)</th>
                      <th className="py-2.5 px-3 text-right">Sales Value (INR)</th>
                      <th className="py-2.5 px-3 text-right">Realized (INR)</th>
                      <th className="py-2.5 px-3 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {rows.map(({ inv, m, customerName, productLabels, salesInr }, idx) => (
                      <tr key={inv.id} className="hover:bg-rose-50/30 transition-colors">
                        <td className="py-2.5 px-3 text-ink-400 font-mono">{idx + 1}</td>
                        <td className="py-2.5 px-3 font-mono font-bold text-rose-800 whitespace-nowrap">
                          {inv.invoiceNo}
                        </td>
                        <td className="py-2.5 px-3 text-ink-600 whitespace-nowrap">{inv.invoiceDate}</td>
                        <td className="py-2.5 px-3 font-medium text-ink-900 max-w-[200px] truncate" title={customerName}>
                          {customerName}
                        </td>
                        <td className="py-2.5 px-3 text-ink-600 max-w-[240px]">
                          <div className="truncate" title={productLabels.join(', ')}>
                            {productLabels.length > 0 ? productLabels.join(', ') : inv.commodityDescription || 'Export Seafood'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-ink-900 whitespace-nowrap">
                          {formatKg(m.weightKg)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-900 whitespace-nowrap">
                          ${m.usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-ink-900 whitespace-nowrap">
                          {formatINR(salesInr)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700 whitespace-nowrap">
                          {m.realizedInr > 0 ? formatINR(m.realizedInr) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <StatusBadge status={inv.realizationStatus} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-rose-50/60 border-t-2 border-rose-200 font-extrabold text-ink-900">
                      <td colSpan={5} className="py-3 px-3 text-right uppercase tracking-wider text-[11px]">
                        Filtered Total ({rows.length} {rows.length === 1 ? 'Invoice' : 'Invoices'})
                      </td>
                      <td className="py-3 px-3 text-right font-mono whitespace-nowrap">{formatKg(sumWeight)}</td>
                      <td className="py-3 px-3 text-right font-mono text-blue-950 whitespace-nowrap">
                        ${sumUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-3 px-3 text-right font-mono whitespace-nowrap">{formatINR(sumSalesInr)}</td>
                      <td className="py-3 px-3 text-right font-mono text-emerald-800 whitespace-nowrap">
                        {formatINR(sumRealizedInr)}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        );
      })()}

      {/* Realization & Settlement Modal for Quick Actions */}
      <RealizationModal
        isOpen={realizationTarget !== null}
        onClose={() => setRealizationTarget(null)}
        invoice={realizationTarget}
      />
    </div>
  );
};
