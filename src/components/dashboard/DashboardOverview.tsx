import React, { useState, useMemo } from 'react';
import { useData } from '../../context/DataContext';
import { formatINR, formatKg, formatCroreINR } from '../../utils/calculations';
import { PageHeader } from '../common/PageHeader';
import { MultiSelectFilter } from '../common/MultiSelectFilter';
import { Carousel } from '../common/Carousel';
import { ChartSlideCard } from '../common/ChartSlideCard';
import { NavTab } from '../common/Sidebar';
import {
  Scale,
  DollarSign,
  TrendingUp,
  Layers,
  Clock,
  Users,
  Filter,
  PieChart,
  BarChart3,
  X,
  ArrowRight,
  PlusCircle,
  Fish,
  Anchor,
  ShoppingBag,
  Activity,
  Calendar,
  Boxes
} from 'lucide-react';
import { inferSpeciesHeadFromName } from '../../data/speciesHeadsData';

interface DashboardOverviewProps {
  onNavigateTab?: (tab: NavTab) => void;
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({ onNavigateTab }) => {
  const { purchases, suppliers, purchaseSpecies, speciesHeads, locations, expenseTypes, peelingExpenses } = useData();

  // Dashboard Multiple Filters (all combinable)
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<string[]>([]);
  const [selectedSpeciesHeadIds, setSelectedSpeciesHeadIds] = useState<string[]>([]);
  const [selectedSpeciesIds, setSelectedSpeciesIds] = useState<string[]>([]);
  const [selectedLocationIds, setSelectedLocationIds] = useState<string[]>([]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [kpiViewMode, setKpiViewMode] = useState<'carousel' | 'grid'>('carousel');

  const speciesMap = useMemo(() => new Map(purchaseSpecies.map((sp) => [sp.id, sp])), [purchaseSpecies]);

  // Robust species resolver across ID, code, name, rawSpeciesName, scientificName
  const findSpecies = useMemo(() => {
    const byId = new Map(purchaseSpecies.map((sp) => [sp.id.toLowerCase(), sp]));
    const byCode = new Map(purchaseSpecies.map((sp) => [sp.code.toLowerCase(), sp]));
    const byName = new Map(purchaseSpecies.map((sp) => [sp.name.trim().toLowerCase(), sp]));
    const byRaw = new Map<string, (typeof purchaseSpecies)[0]>();
    purchaseSpecies.forEach((sp) => {
      if (sp.rawSpeciesName) {
        byRaw.set(sp.rawSpeciesName.trim().toLowerCase(), sp);
      }
    });

    return (idOrKey: string) => {
      if (!idOrKey) return undefined;
      const clean = idOrKey.trim();
      const lower = clean.toLowerCase();
      return (
        byId.get(lower) ||
        byCode.get(lower) ||
        byName.get(lower) ||
        byRaw.get(lower) ||
        purchaseSpecies.find(
          (sp) =>
            sp.id.toLowerCase() === lower ||
            sp.code.toLowerCase() === lower ||
            sp.name.toLowerCase() === lower ||
            (sp.rawSpeciesName && sp.rawSpeciesName.toLowerCase() === lower) ||
            (sp.scientificName && sp.scientificName.toLowerCase() === lower)
        )
      );
    };
  }, [purchaseSpecies]);

  const isAutoString = (str?: string): boolean => {
    if (!str) return false;
    const s = str.trim().toLowerCase();
    return (
      s.startsWith('sp-auto') ||
      s.startsWith('auto-') ||
      s.includes('auto uploaded') ||
      s.includes('autouploaded') ||
      s.includes('auto-uploaded') ||
      s.includes('auto-created') ||
      s.includes('autocreated') ||
      s === 'auto' ||
      s === 'recorded'
    );
  };

  // Helper to obtain clean authentic purchase/raw species name (never sales export names)
  const getRawPurchaseSpeciesName = (rawId: string, p?: (typeof purchases)[0]): { id: string; label: string; subLabel?: string } => {
    const sp = findSpecies(rawId);
    let label = '';
    let subLabel = sp?.scientificName || undefined;

    if (sp) {
      if (sp.rawSpeciesName && !isAutoString(sp.rawSpeciesName)) {
        label = sp.rawSpeciesName.trim();
      } else if (sp.name && !isAutoString(sp.name)) {
        // Strip export sales prefixes/suffixes (e.g. "Frozen Indian Mackerel" -> "Indian Mackerel")
        label = sp.name.replace(/^Frozen\s+/i, '').replace(/\s*\[.*?\]/g, '').replace(/\s*\(.*?\)/g, '').trim();
      } else if (sp.code && !isAutoString(sp.code)) {
        label = sp.code.trim();
      }
    }

    // Fallback: If label is empty or still an auto string, check purchase remarks or rawId
    if (!label || isAutoString(label)) {
      if (p?.remarks && !isAutoString(p.remarks)) {
        label = p.remarks.trim();
      } else if (!isAutoString(rawId)) {
        label = rawId.replace(/^Frozen\s+/i, '').replace(/\s*\[.*?\]/g, '').replace(/\s*\(.*?\)/g, '').trim();
      } else {
        const extracted = rawId.replace(/^(sp-)?auto[-_]?/i, '').replace(/[-_]\d+.*$/, '').trim();
        label = extracted ? extracted.charAt(0).toUpperCase() + extracted.slice(1) : (sp?.rawSpeciesName || sp?.name || 'Raw Material');
      }
    }

    const resolvedSp = sp || findSpecies(label);
    const resolvedId = resolvedSp ? resolvedSp.id : (isAutoString(rawId) ? label : rawId);

    return {
      id: resolvedId,
      label,
      subLabel: subLabel || resolvedSp?.scientificName
    };
  };

  const isVannameiPurchase = (p: (typeof purchases)[0]): boolean => {
    const sp = findSpecies(p.speciesId);
    const rawInfo = getRawPurchaseSpeciesName(p.speciesId, p);
    const nameStr = `${p.speciesId || ''} ${sp?.name || ''} ${sp?.rawSpeciesName || ''} ${rawInfo.label || ''}`.toLowerCase();
    return nameStr.includes('vannamei') || nameStr.includes('vanamei');
  };

  // For Vannamei and Vannamei HL purchases, use yield quantity as total weight in the Purchase Dashboard
  const getPurchaseDashboardWeightKg = (p: (typeof purchases)[0]): number => {
    if (isVannameiPurchase(p)) {
      return Number(p.yieldWeightKg) || 0;
    }
    return Number(p.weightKg) || 0;
  };

  // Purchase-Only Species Options for MultiSelectFilter:
  // Strictly includes ONLY species that have been purchased / uploaded through Excel.
  // Displays authentic purchase/raw species names (e.g. "Mackerel", "Ribbonfish Net") rather than export sales product names.
  // Replaces any auto-generated IDs/labels ("auto uploaded", "sp-auto-...") with the genuine species name.
  const speciesOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: { id: string; label: string; subLabel?: string }[] = [];

    // When purchases exist, strictly derive options from purchases uploaded through Excel
    if (purchases.length > 0) {
      purchases.forEach((p) => {
        if (p.isVoided) return;
        const rawId = (p.speciesId || '').trim();
        if (!rawId) return;

        const info = getRawPurchaseSpeciesName(rawId, p);
        const lowerLabel = info.label.toLowerCase();

        if (!seen.has(lowerLabel) && !isAutoString(info.label)) {
          seen.add(lowerLabel);
          seen.add(info.id.toLowerCase());
          seen.add(rawId.toLowerCase());
          options.push({
            id: info.id,
            label: info.label,
            subLabel: info.subLabel
          });
        }
      });
    } else {
      // In initial state before any purchases are recorded/uploaded, show registered raw purchase species (never sales products)
      purchaseSpecies.forEach((sp) => {
        const rawName = sp.rawSpeciesName && !isAutoString(sp.rawSpeciesName)
          ? sp.rawSpeciesName.trim()
          : sp.name.replace(/^Frozen\s+/i, '').replace(/\s*\[.*?\]/g, '').replace(/\s*\(.*?\)/g, '').trim();

        const lowerLabel = rawName.toLowerCase();
        if (!seen.has(lowerLabel) && !isAutoString(rawName)) {
          seen.add(lowerLabel);
          options.push({
            id: sp.id,
            label: rawName,
            subLabel: sp.scientificName || undefined
          });
        }
      });
    }

    return options.sort((a, b) => a.label.localeCompare(b.label));
  }, [purchases, purchaseSpecies, findSpecies]);

  const resolveSpeciesName = (spId: string): string => {
    if (!spId) return 'Unspecified Species';
    const opt = speciesOptions.find((o) => o.id === spId || o.label.toLowerCase() === spId.toLowerCase());
    if (opt) return opt.label;
    const direct = speciesMap.get(spId);
    if (direct) {
      if (direct.rawSpeciesName && !isAutoString(direct.rawSpeciesName)) return direct.rawSpeciesName;
      if (direct.name && !isAutoString(direct.name)) {
        return direct.name.replace(/^Frozen\s+/i, '').replace(/\s*\[.*?\]/g, '').replace(/\s*\(.*?\)/g, '').trim();
      }
    }
    const found = findSpecies(spId);
    if (found) {
      if (found.rawSpeciesName && !isAutoString(found.rawSpeciesName)) return found.rawSpeciesName;
      if (found.name && !isAutoString(found.name)) {
        return found.name.replace(/^Frozen\s+/i, '').replace(/\s*\[.*?\]/g, '').replace(/\s*\(.*?\)/g, '').trim();
      }
    }
    if (!isAutoString(spId) && !spId.startsWith('prd-') && !spId.startsWith('sp-')) {
      return spId.replace(/^Frozen\s+/i, '').trim();
    }
    return 'Raw Material';
  };

  const speciesHeadOptions = useMemo(() => {
    return speciesHeads.map((h) => {
      const count = purchaseSpecies.filter((sp) => sp.speciesHeadId === h.id || sp.speciesHeadName === h.name).length;
      return {
        id: h.id,
        label: h.name,
        subLabel: h.category,
        badge: `${count} vars`
      };
    });
  }, [speciesHeads, purchaseSpecies]);

  const resolvePurchaseSpeciesHeadId = (p: (typeof purchases)[0]): string | undefined => {
    const sp = findSpecies(p.speciesId);
    if (sp?.speciesHeadId) return sp.speciesHeadId;
    if (sp?.speciesHeadName) {
      const matched = speciesHeads.find((h) => h.name.trim().toLowerCase() === sp.speciesHeadName!.trim().toLowerCase());
      if (matched) return matched.id;
    }
    const rawLabel = getRawPurchaseSpeciesName(p.speciesId, p).label;
    const inferred = inferSpeciesHeadFromName(`${sp?.name || ''} ${sp?.rawSpeciesName || ''} ${rawLabel} ${p.speciesId || ''}`, sp?.hsCode);
    if (inferred) {
      const matched =
        speciesHeads.find((h) => h.id === inferred.speciesHeadId) ||
        speciesHeads.find((h) => h.name.trim().toLowerCase() === inferred.speciesHeadName.trim().toLowerCase());
      return matched?.id || inferred.speciesHeadId;
    }
    return undefined;
  };

  const filteredPurchases = useMemo(() => {
    return purchases.filter((p) => {
      if (p.isVoided) return false;

      // Robust Species Head Filter
      if (selectedSpeciesHeadIds.length > 0) {
        const headId = resolvePurchaseSpeciesHeadId(p);
        if (!headId || !selectedSpeciesHeadIds.includes(headId)) return false;
      }

      // Robust Supplier Filter
      if (selectedSupplierIds.length > 0) {
        const rawSuppId = (p.supplierId || '').trim().toLowerCase();
        const matchesSupplier = selectedSupplierIds.some((selId) => {
          if (rawSuppId === selId.toLowerCase()) return true;
          const supp = suppliers.find((s) => s.id === selId || s.code === selId);
          if (supp) {
            if (rawSuppId === supp.id.toLowerCase()) return true;
            if (rawSuppId === supp.code.toLowerCase()) return true;
            if (rawSuppId === supp.name.trim().toLowerCase()) return true;
          }
          return false;
        });
        if (!matchesSupplier) return false;
      }

      // Robust Species Filter: Multi-key matching supporting direct ID, code, name, rawSpeciesName, scientificName
      if (selectedSpeciesIds.length > 0) {
        const rawEntrySpId = (p.speciesId || '').trim();
        const entrySp = findSpecies(rawEntrySpId);
        const entrySpName = (entrySp?.name || rawEntrySpId).trim().toLowerCase();
        const entrySpCode = (entrySp?.code || '').trim().toLowerCase();
        const entrySpRaw = (entrySp?.rawSpeciesName || '').trim().toLowerCase();
        const entrySpSci = (entrySp?.scientificName || '').trim().toLowerCase();

        const entryRawName = getRawPurchaseSpeciesName(rawEntrySpId, p).label.trim().toLowerCase();

        const matchesSpecies = selectedSpeciesIds.some((selectedId) => {
          // Direct ID match
          if (rawEntrySpId === selectedId) return true;
          if (rawEntrySpId.toLowerCase() === selectedId.toLowerCase()) return true;

          // Match by resolved species objects
          const selSp = findSpecies(selectedId);
          if (entrySp && selSp && entrySp.id === selSp.id) return true;

          // Match entry raw ID against selected species object properties
          if (selSp) {
            if (rawEntrySpId.toLowerCase() === selSp.id.toLowerCase()) return true;
            if (rawEntrySpId.toLowerCase() === selSp.code.toLowerCase()) return true;
            if (rawEntrySpId.toLowerCase() === selSp.name.trim().toLowerCase()) return true;
            if (selSp.rawSpeciesName && rawEntrySpId.toLowerCase() === selSp.rawSpeciesName.trim().toLowerCase()) return true;
            if (selSp.scientificName && rawEntrySpId.toLowerCase() === selSp.scientificName.trim().toLowerCase()) return true;

            if (entrySpName && entrySpName === selSp.name.trim().toLowerCase()) return true;
            if (entrySpCode && entrySpCode === selSp.code.toLowerCase()) return true;
            if (entrySpRaw && selSp.rawSpeciesName && entrySpRaw === selSp.rawSpeciesName.trim().toLowerCase()) return true;

            const selRawName = (selSp.rawSpeciesName || selSp.name).replace(/^Frozen\s+/i, '').replace(/\s*\[.*?\]/g, '').replace(/\s*\(.*?\)/g, '').trim().toLowerCase();
            if (entryRawName && entryRawName === selRawName) return true;
          }

          // Match selected ID against entry species object properties
          if (entrySp) {
            const selLower = selectedId.trim().toLowerCase();
            if (selLower === entrySp.id.toLowerCase()) return true;
            if (selLower === entrySpCode) return true;
            if (selLower === entrySpName) return true;
            if (entrySpRaw && selLower === entrySpRaw) return true;
            if (entrySpSci && selLower === entrySpSci) return true;
          }

          // Check selected option label
          const selOpt = speciesOptions.find((o) => o.id === selectedId);
          if (selOpt) {
            const optLabel = selOpt.label.trim().toLowerCase();
            if (optLabel === entrySpName || optLabel === rawEntrySpId.toLowerCase()) return true;
            if (optLabel === entryRawName) return true;
            if (entrySpRaw && optLabel.includes(entrySpRaw)) return true;
          }

          return false;
        });

        if (!matchesSpecies) return false;
      }

      // Robust Location Filter
      if (selectedLocationIds.length > 0) {
        const rawLocId = (p.locationId || '').trim().toLowerCase();
        const matchesLoc = selectedLocationIds.some((selId) => {
          if (rawLocId === selId.toLowerCase()) return true;
          const loc = locations.find((l) => l.id === selId || l.code === selId);
          if (loc) {
            if (rawLocId === loc.id.toLowerCase()) return true;
            if (rawLocId === loc.code.toLowerCase()) return true;
            if (rawLocId === loc.name.trim().toLowerCase()) return true;
          }
          return false;
        });
        if (!matchesLoc) return false;
      }

      // Date Range Filter (From / To)
      if (dateFrom && p.purchaseDate < dateFrom) return false;
      if (dateTo && p.purchaseDate > dateTo) return false;

      return true;
    });
  }, [purchases, selectedSupplierIds, selectedSpeciesHeadIds, selectedSpeciesIds, selectedLocationIds, dateFrom, dateTo, findSpecies, speciesOptions, suppliers, locations, speciesHeads]);

  // Filtered Peeling Expenses (species-level, excluded if filtering by specific supplier or harbour location)
  const filteredPeelingExpenses = useMemo(() => {
    if (selectedSupplierIds.length > 0 || selectedLocationIds.length > 0) return [];
    return (peelingExpenses || []).filter((pe) => {
      if (pe.isVoided) return false;
      if (pe.date) {
        if (dateFrom && pe.date < dateFrom) return false;
        if (dateTo && pe.date > dateTo) return false;
      }
      if (selectedSpeciesHeadIds.length > 0) {
        const spObj = findSpecies(pe.speciesId);
        const headId = spObj?.speciesHeadId;
        const headObj = headId ? speciesHeads.find((h) => h.id === headId) : undefined;
        const inferredHead = inferSpeciesHeadFromName(pe.speciesName || spObj?.name || pe.speciesId);
        const resolvedHeadId = headObj?.id || inferredHead?.speciesHeadId;
        if (!resolvedHeadId || !selectedSpeciesHeadIds.includes(resolvedHeadId)) return false;
      }
      if (selectedSpeciesIds.length > 0) {
        const spObj = findSpecies(pe.speciesId);
        const rawLower = (pe.speciesId || '').trim().toLowerCase();
        const matchesSp = selectedSpeciesIds.some((selId) => {
          const selLower = selId.trim().toLowerCase();
          if (rawLower === selLower) return true;
          if (spObj && (spObj.id.toLowerCase() === selLower || spObj.code.toLowerCase() === selLower || spObj.name.toLowerCase() === selLower)) {
            return true;
          }
          return false;
        });
        if (!matchesSp) return false;
      }
      return true;
    });
  }, [peelingExpenses, selectedSupplierIds, selectedLocationIds, selectedSpeciesHeadIds, selectedSpeciesIds, dateFrom, dateTo, findSpecies, speciesHeads]);

  // Memoized KPI Calculations
  const kpis = useMemo(() => {
    const totalWeight = filteredPurchases.reduce((s, p) => s + getPurchaseDashboardWeightKg(p), 0);
    const vannameiLots = filteredPurchases.filter(isVannameiPurchase);
    const vannameiYieldKg = vannameiLots.reduce((s, p) => s + (Number(p.yieldWeightKg) || 0), 0);
    const vannameiPurchasedKg = vannameiLots.reduce((s, p) => s + (Number(p.weightKg) || 0), 0);
    const hasVannamei = vannameiLots.length > 0;
    const isOnlyVannamei = hasVannamei && vannameiLots.length === filteredPurchases.length;
    const totalPurchaseValue = filteredPurchases.reduce((s, p) => s + p.purchaseValue, 0);
    const totalPeelingExpenses = filteredPeelingExpenses.reduce((s, pe) => s + (pe.amount || 0), 0);
    const totalCost = filteredPurchases.reduce((s, p) => s + p.totalCost, 0) + totalPeelingExpenses;
    const totalExpenses = filteredPurchases.reduce((s, p) => s + p.totalExpenses, 0) + totalPeelingExpenses;
    const totalOutstanding = filteredPurchases.reduce((s, p) => s + p.balancePayable, 0);
    const totalBoxes = filteredPurchases.reduce((s, p) => s + (p.boxesCount || 0), 0);

    const avgRate = totalWeight > 0 ? totalPurchaseValue / totalWeight : 0;
    const effectiveCostPerKg = totalWeight > 0 ? totalCost / totalWeight : 0;
    const activeSupplierCount = new Set(filteredPurchases.map((p) => p.supplierId)).size;

    return {
      totalWeight,
      vannameiYieldKg,
      vannameiPurchasedKg,
      hasVannamei,
      isOnlyVannamei,
      totalPurchaseValue,
      totalCost,
      totalExpenses,
      totalOutstanding,
      totalBoxes,
      avgRate,
      effectiveCostPerKg,
      activeSupplierCount
    };
  }, [filteredPurchases, filteredPeelingExpenses]);

  const {
    totalWeight,
    vannameiYieldKg,
    vannameiPurchasedKg,
    hasVannamei,
    isOnlyVannamei,
    totalPurchaseValue,
    totalCost,
    totalExpenses,
    totalOutstanding,
    totalBoxes,
    avgRate,
    effectiveCostPerKg,
    activeSupplierCount
  } = kpis;

  // Charts 1, 2, 3: Single-pass O(P) grouping accumulator instead of repeated O(N * M) filtering
  const { speciesData, expenseBreakdownData, supplierOutstandingData } = useMemo(() => {
    const spAccumulator = new Map<string, {
      name: string;
      weight: number;
      purchaseValue: number;
      expenses: number;
      cost: number;
      boxesCount: number;
      lotsCount: number;
      avgRate: number;
      effectiveCostPerKg: number;
    }>();
    const expMap = new Map<string, number>();
    const suppMap = new Map<string, number>();

    for (const p of filteredPurchases) {
      if (p.speciesId) {
        const resolvedName = resolveSpeciesName(p.speciesId);
        const cur = spAccumulator.get(resolvedName) || {
          name: resolvedName,
          weight: 0,
          purchaseValue: 0,
          expenses: 0,
          cost: 0,
          boxesCount: 0,
          lotsCount: 0,
          avgRate: 0,
          effectiveCostPerKg: 0
        };
        cur.weight += getPurchaseDashboardWeightKg(p);
        cur.purchaseValue += p.purchaseValue || 0;
        cur.expenses += p.totalExpenses || 0;
        cur.cost += p.totalCost || 0;
        cur.boxesCount += p.boxesCount || 0;
        cur.lotsCount += 1;
        spAccumulator.set(resolvedName, cur);
      }
      if (p.expenseBreakdown) {
        for (const [expId, amt] of Object.entries(p.expenseBreakdown)) {
          if (amt) {
            expMap.set(expId, (expMap.get(expId) || 0) + amt);
          }
        }
      }
      if (p.supplierId && (p.balancePayable || 0) > 0) {
        suppMap.set(p.supplierId, (suppMap.get(p.supplierId) || 0) + (p.balancePayable || 0));
      }
    }

    let totalPeeling = 0;
    for (const pe of filteredPeelingExpenses) {
      const amt = pe.amount || 0;
      if (amt <= 0) continue;
      totalPeeling += amt;
      if (pe.speciesId) {
        const resolvedName = resolveSpeciesName(pe.speciesId);
        const cur = spAccumulator.get(resolvedName);
        if (cur) {
          cur.expenses += amt;
          cur.cost += amt;
        }
      }
    }

    const speciesList = Array.from(spAccumulator.values())
      .filter((d) => d.weight > 0)
      .map((d) => ({
        ...d,
        avgRate: d.weight > 0 ? d.purchaseValue / d.weight : 0,
        effectiveCostPerKg: d.weight > 0 ? d.cost / d.weight : 0
      }))
      .sort((a, b) => b.weight - a.weight);

    const expenseList = expenseTypes
      .map((exp) => ({ name: exp.name, total: expMap.get(exp.id) || 0 }))
      .filter((d) => d.total > 0);
    if (totalPeeling > 0) {
      expenseList.push({ name: 'Peeling Expenses', total: totalPeeling });
    }

    const supplierList = suppliers
      .map((supp) => ({ name: supp.name, outstanding: suppMap.get(supp.id) || 0 }))
      .filter((d) => d.outstanding > 0);

    return {
      speciesData: speciesList,
      expenseBreakdownData: expenseList,
      supplierOutstandingData: supplierList
    };
  }, [filteredPurchases, filteredPeelingExpenses, expenseTypes, suppliers, speciesMap, findSpecies, speciesOptions]);

  // Recent Purchases (Strict Requirement 2: supplier, species, weight, total cost, payment status badge)
  const recentPurchases = useMemo(() => {
    return [...filteredPurchases]
      .sort((a, b) => (b.createdAt || b.purchaseDate).localeCompare(a.createdAt || a.purchaseDate))
      .slice(0, 8);
  }, [filteredPurchases]);

  // Top Suppliers by Landed Value (Strict Requirement 3)
  const topSuppliersByValue = useMemo(() => {
    const suppValMap = new Map<string, { id: string; name: string; batches: number; weight: number; value: number }>();
    filteredPurchases.forEach((p) => {
      const supp = suppliers.find((s) => s.id === p.supplierId);
      const name = supp?.name || 'Unknown Supplier';
      const cur = suppValMap.get(p.supplierId) || { id: p.supplierId, name, batches: 0, weight: 0, value: 0 };
      cur.batches += 1;
      cur.weight += getPurchaseDashboardWeightKg(p);
      cur.value += p.totalCost || 0;
      suppValMap.set(p.supplierId, cur);
    });
    return Array.from(suppValMap.values()).sort((a, b) => b.value - a.value).slice(0, 10);
  }, [filteredPurchases, suppliers]);

  // Monthly Procurement Trend for Chart Slide (Strict Requirement 4)
  const monthlyTrendData = useMemo(() => {
    const monthMap = new Map<string, { month: string; weight: number; cost: number; value: number }>();
    filteredPurchases.forEach((p) => {
      const m = (p.purchaseDate || '').slice(0, 7) || 'Current';
      const cur = monthMap.get(m) || { month: m, weight: 0, cost: 0, value: 0 };
      cur.weight += getPurchaseDashboardWeightKg(p);
      cur.cost += p.totalCost || 0;
      cur.value += p.purchaseValue || 0;
      monthMap.set(m, cur);
    });
    return Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));
  }, [filteredPurchases]);

  const maxMonthCost = Math.max(...monthlyTrendData.map((d) => d.cost), 1000);
  const maxMonthWeight = Math.max(...monthlyTrendData.map((d) => d.weight), 100);

  // Rate Trend (Volume-weighted Buy Rate vs Effective Landed Rate)
  const rateTrendData = useMemo(() => {
    return monthlyTrendData.map((d) => ({
      month: d.month,
      avgBuyRate: d.weight > 0 ? d.value / d.weight : 0,
      effectiveCostPerKg: d.weight > 0 ? d.cost / d.weight : 0
    }));
  }, [monthlyTrendData]);

  // Active filter tags for display inside chart cards
  const activeFilterTags = useMemo(() => {
    const tags: { label: string; value: string; color?: 'rose' | 'blue' | 'emerald' | 'amber' | 'purple' | 'gray' }[] = [];
    if (dateFrom) tags.push({ label: 'From', value: dateFrom, color: 'gray' });
    if (dateTo) tags.push({ label: 'To', value: dateTo, color: 'gray' });
    if (selectedSupplierIds.length > 0) tags.push({ label: 'Suppliers', value: `${selectedSupplierIds.length} active`, color: 'rose' });
    if (selectedSpeciesHeadIds.length > 0) tags.push({ label: 'Species Heads', value: `${selectedSpeciesHeadIds.length} active`, color: 'rose' });
    if (selectedSpeciesIds.length > 0) tags.push({ label: 'Species', value: `${selectedSpeciesIds.length} active`, color: 'blue' });
    if (selectedLocationIds.length > 0) tags.push({ label: 'Harbours', value: `${selectedLocationIds.length} active`, color: 'emerald' });
    return tags;
  }, [dateFrom, dateTo, selectedSupplierIds, selectedSpeciesHeadIds, selectedSpeciesIds, selectedLocationIds]);

  const hasActiveFilters = Boolean(
    dateFrom ||
    dateTo ||
    selectedSupplierIds.length > 0 ||
    selectedSpeciesHeadIds.length > 0 ||
    selectedSpeciesIds.length > 0 ||
    selectedLocationIds.length > 0
  );

  const clearAllFilters = () => {
    setDateFrom('');
    setDateTo('');
    setSelectedSupplierIds([]);
    setSelectedSpeciesHeadIds([]);
    setSelectedSpeciesIds([]);
    setSelectedLocationIds([]);
  };

  // Options for MultiSelectFilter
  const supplierOptions = useMemo(
    () => suppliers.map((s) => ({ id: s.id, label: s.name, subLabel: s.district ? `${s.district}, ${s.state}` : s.state || s.code || undefined })),
    [suppliers]
  );

  const locationOptions = useMemo(
    () => locations.map((l) => ({ id: l.id, label: l.name, subLabel: l.state || undefined })),
    [locations]
  );

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      {/* 1. FIGMA-STYLE HEADLINE-FIRST PAGE OPENING */}
      <PageHeader
        title="Procurement dashboard"
        description="Real-time operational intelligence across harbour landings, weighments, direct landing expenses, and outstanding supplier payables."
        badge={`${filteredPurchases.length} Batches`}
        primaryAction={
          onNavigateTab
            ? {
                label: 'New harbour purchase',
                icon: PlusCircle,
                onClick: () => onNavigateTab('purchase-entry')
              }
            : undefined
        }
        secondaryActions={[
          {
            label: 'View transactions',
            onClick: () => onNavigateTab && onNavigateTab('purchases')
          },
          {
            label: 'Supplier ledger',
            onClick: () => onNavigateTab && onNavigateTab('payments')
          }
        ]}
      />

      {/* 2. CLEAN STICKY FILTER BAR WITH MULTI-SELECT FILTERS & REMOVABLE FILTER CHIPS (Liquid Glass Surface) */}
      <div className="sticky top-16 z-30 glass-surface-thin p-4 rounded-2xl border border-white/80 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-ink-900 font-bold">
            <Filter className="w-4 h-4 text-rose-600" />
            <span>Dashboard Multi-Filters</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <div className="flex items-center gap-1">
                <span className="text-[11px] font-semibold text-ink-500">From:</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-xl font-medium outline-none focus:border-rose-600 transition text-xs"
                  title="Filter From Purchase Date"
                />
              </div>
              <div className="flex items-center gap-1">
                <span className="text-[11px] font-semibold text-ink-500">To:</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-xl font-medium outline-none focus:border-rose-600 transition text-xs"
                  title="Filter To Purchase Date"
                />
              </div>
              {(dateFrom || dateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                  }}
                  className="px-2.5 py-1.5 text-xs font-semibold rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-ink-700 transition"
                  title="View all dates"
                >
                  All Dates
                </button>
              )}
            </div>

            <MultiSelectFilter
              label="Suppliers"
              options={supplierOptions}
              selectedIds={selectedSupplierIds}
              onChange={setSelectedSupplierIds}
              icon={Users}
              badgeColor="rose"
              placeholder="Search suppliers..."
            />

            <MultiSelectFilter
              label="Species Heads"
              options={speciesHeadOptions}
              selectedIds={selectedSpeciesHeadIds}
              onChange={setSelectedSpeciesHeadIds}
              icon={Layers}
              badgeColor="rose"
              placeholder="Search species heads..."
            />

            <MultiSelectFilter
              label="Species"
              options={speciesOptions}
              selectedIds={selectedSpeciesIds}
              onChange={setSelectedSpeciesIds}
              icon={Fish}
              badgeColor="blue"
              placeholder="Search species..."
            />

            <MultiSelectFilter
              label="Harbours"
              options={locationOptions}
              selectedIds={selectedLocationIds}
              onChange={setSelectedLocationIds}
              icon={Anchor}
              badgeColor="emerald"
              placeholder="Search harbours..."
              align="right"
            />

            {hasActiveFilters && (
              <button
                onClick={clearAllFilters}
                className="px-2.5 py-1.5 text-xs font-bold text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-xl transition"
              >
                Clear All
              </button>
            )}
          </div>
        </div>

        {/* Removable Active Filter Chips Strip */}
        {hasActiveFilters && (
          <div className="pt-2 border-t border-gray-100 flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold text-ink-500">Active filters:</span>

            {dateFrom && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-ink-800 border border-gray-200">
                <span>From: {dateFrom}</span>
                <button onClick={() => setDateFrom('')} className="hover:text-rose-700">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {dateTo && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-ink-800 border border-gray-200">
                <span>To: {dateTo}</span>
                <button onClick={() => setDateTo('')} className="hover:text-rose-700">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {selectedSupplierIds.map((id) => {
              const supp = suppliers.find((s) => s.id === id);
              if (!supp) return null;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200"
                >
                  <span>Supplier: {supp.name}</span>
                  <button
                    onClick={() => setSelectedSupplierIds(selectedSupplierIds.filter((item) => item !== id))}
                    className="hover:text-rose-950"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}

            {selectedSpeciesIds.map((id) => {
              const displayName = resolveSpeciesName(id);
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-800 border border-blue-200"
                >
                  <span>Species: {displayName}</span>
                  <button
                    onClick={() => setSelectedSpeciesIds(selectedSpeciesIds.filter((item) => item !== id))}
                    className="hover:text-blue-950"
                    title="Remove species filter"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}

            {selectedLocationIds.map((id) => {
              const loc = locations.find((l) => l.id === id);
              if (!loc) return null;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200"
                >
                  <span>Harbour: {loc.name}</span>
                  <button
                    onClick={() => setSelectedLocationIds(selectedLocationIds.filter((item) => item !== id))}
                    className="hover:text-emerald-950"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. BENTO-STYLE GRID OF ROUNDED KPI CARDS WITH CAPTIONS & REPORT LINKS (Liquid Glass Polish, 100-Crore Aligned) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-rose-600" />
            <h3 className="text-sm font-bold text-ink-900 uppercase tracking-wide">Key Procurement Indicators</h3>
            <span className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200">
              {filteredPurchases.length} Batches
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
            {onNavigateTab && (
              <button
                onClick={() => onNavigateTab('reports')}
                className="text-xs font-bold text-rose-700 hover:text-rose-900 hover:underline flex items-center gap-1"
              >
                <span>View daily landing report</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {kpiViewMode === 'carousel' ? (
          <Carousel
            ariaLabel="Key Procurement Indicators"
            style="peeking"
            depthEffect="subtle"
            cardWidthClass="w-[88%] sm:w-[48%] md:w-[32%] lg:w-[24.2%]"
            showIndicators={true}
            showArrows={true}
            showCount={true}
            className="relative z-10"
            viewAllLink={{
              label: 'View daily landing report',
              onClick: () => onNavigateTab && onNavigateTab('reports'),
              showEndCard: true,
              endCardTitle: 'Operational Reports Hub',
              endCardDescription: 'Dive into all 8 procurement analysis views, supplier ledgers, and cost matrices.'
            }}
          >
            {/* KPI 1: Total Volume */}
            <div className="glass-surface-regular card-liquid-hover p-4 sm:p-5 rounded-2xl border border-white/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-ink-500 block truncate min-w-0" title="Total Volume">
                    Total Volume
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 shadow-2xs">
                    <Scale className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className={`font-black font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full ${
                        formatKg(totalWeight).length > 18 ? 'text-base sm:text-lg' : formatKg(totalWeight).length > 14 ? 'text-lg sm:text-xl' : formatKg(totalWeight).length > 10 ? 'text-xl sm:text-2xl' : 'text-2xl'
                      } text-ink-900`}
                      title={formatKg(totalWeight)}
                    >
                      {formatKg(totalWeight)}
                    </span>
                    {totalBoxes > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-amber-50 text-amber-800 border border-amber-200 shrink-0 inline-flex items-center gap-1">
                        <Boxes className="w-3 h-3 text-amber-600" />
                        {totalBoxes.toLocaleString('en-IN')} Boxes
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-500 leading-snug line-clamp-2" title="Weighed landings across all centres">
                    {hasVannamei ? (
                      <>
                        <span className="font-semibold text-emerald-700">
                          {isOnlyVannamei ? 'Total Yield' : 'Vannamei Yield'}: {formatKg(vannameiYieldKg)}
                        </span>
                        {' • '}
                        <span className="font-semibold text-blue-700">
                          Purchased Qty: {formatKg(vannameiPurchasedKg)}
                        </span>
                        {totalBoxes > 0 ? ` • ${totalBoxes.toLocaleString('en-IN')} boxes` : ''}
                      </>
                    ) : totalBoxes > 0 ? (
                      `Weighed landings across all centres • ${totalBoxes.toLocaleString('en-IN')} boxes`
                    ) : (
                      'Weighed landings across all centres'
                    )}
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-gray-50">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('reports')}
                  className="text-xs font-semibold text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">View daily landing report</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>

            {/* KPI 2: Raw Purchase Value */}
            <div className="glass-surface-regular card-liquid-hover p-4 sm:p-5 rounded-2xl border border-white/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-ink-500 block truncate min-w-0" title="Raw Purchase Value">
                    Raw Purchase Value
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 shadow-2xs">
                    <DollarSign className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className={`font-black font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full ${
                        formatINR(totalPurchaseValue).length > 18 ? 'text-base sm:text-lg' : formatINR(totalPurchaseValue).length > 14 ? 'text-lg sm:text-xl' : formatINR(totalPurchaseValue).length > 10 ? 'text-xl sm:text-2xl' : 'text-2xl'
                      } text-ink-900`}
                      title={formatINR(totalPurchaseValue)}
                    >
                      {formatINR(totalPurchaseValue)}
                    </span>
                    {totalPurchaseValue >= 10000000 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                        {formatCroreINR(totalPurchaseValue)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-500 leading-snug line-clamp-1" title="Pre-expense base procurement cost">
                    Pre-expense base procurement cost
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-gray-50">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('purchases')}
                  className="text-xs font-semibold text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">View purchase transactions</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>

            {/* KPI 3: Final Landed Cost */}
            <div className="glass-surface-blush card-liquid-hover p-4 sm:p-5 rounded-2xl border border-rose-200/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-rose-800 block truncate min-w-0" title="Final Landed Cost">
                    Final Landed Cost
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className={`font-black font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full ${
                        formatINR(totalCost).length > 18 ? 'text-base sm:text-lg' : formatINR(totalCost).length > 14 ? 'text-lg sm:text-xl' : formatINR(totalCost).length > 10 ? 'text-xl sm:text-2xl' : 'text-2xl'
                      } text-rose-700`}
                      title={formatINR(totalCost)}
                    >
                      {formatINR(totalCost)}
                    </span>
                    {totalCost >= 10000000 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-rose-100 text-rose-800 border border-rose-300 shrink-0">
                        {formatCroreINR(totalCost)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-rose-900/70 leading-snug line-clamp-1" title="Includes base cost minus damage + all expenses">
                    Includes base cost minus damage + all expenses
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-rose-100">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('reports')}
                  className="text-xs font-bold text-rose-800 hover:text-rose-950 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">View consolidated monthly audit</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>

            {/* KPI 4: Direct Expenses */}
            <div className="glass-surface-regular card-liquid-hover p-4 sm:p-5 rounded-2xl border border-white/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-ink-500 block truncate min-w-0" title="Direct Expenses">
                    Direct Expenses
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 shadow-2xs">
                    <Layers className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className={`font-black font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full ${
                        formatINR(totalExpenses).length > 18 ? 'text-base sm:text-lg' : formatINR(totalExpenses).length > 14 ? 'text-lg sm:text-xl' : formatINR(totalExpenses).length > 10 ? 'text-xl sm:text-2xl' : 'text-2xl'
                      } text-ink-900`}
                      title={formatINR(totalExpenses)}
                    >
                      {formatINR(totalExpenses)}
                    </span>
                    {totalExpenses >= 10000000 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                        {formatCroreINR(totalExpenses)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-500 leading-snug line-clamp-1" title="Ice, transport, dalali & harbour labour">
                    Ice, transport, dalali &amp; harbour labour
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-gray-50">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('batch-expenses')}
                  className="text-xs font-semibold text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">View shared batch expense pools</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>

            {/* KPI 5: Average Buy Rate */}
            <div className="glass-surface-regular card-liquid-hover p-4 sm:p-5 rounded-2xl border border-white/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-ink-500 block truncate min-w-0" title="Average Buy Rate">
                    Average Buy Rate
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0 shadow-2xs">
                    <BarChart3 className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className="text-xl sm:text-2xl font-black text-ink-900 font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full"
                      title={`₹${avgRate.toFixed(2)} / Kg`}
                    >
                      ₹{avgRate.toFixed(2)} <span className="text-sm font-semibold text-ink-500">/ Kg</span>
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-500 leading-snug line-clamp-1" title="Volume-weighted raw buy rate">
                    Volume-weighted raw buy rate
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-gray-50">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('reports')}
                  className="text-xs font-semibold text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">View species &amp; grade price variance</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>

            {/* KPI 6: Effective Landed Rate */}
            <div className="glass-surface-regular card-liquid-hover p-4 sm:p-5 rounded-2xl border border-white/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-ink-500 block truncate min-w-0" title="Effective Landed Rate">
                    Effective Landed Rate
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 shadow-2xs">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className="text-xl sm:text-2xl font-black text-rose-900 font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full"
                      title={`₹${effectiveCostPerKg.toFixed(2)} / Kg`}
                    >
                      ₹{effectiveCostPerKg.toFixed(2)} <span className="text-sm font-semibold text-ink-500">/ Kg</span>
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-500 leading-snug line-clamp-1" title="True landed unit cost per raw Kg">
                    True landed unit cost per raw Kg
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-gray-50">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('reports')}
                  className="text-xs font-semibold text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">View cost matrix analysis</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>

            {/* KPI 7: Outstanding Payables */}
            <div className="glass-surface-regular card-liquid-hover p-4 sm:p-5 rounded-2xl border border-white/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-ink-500 block truncate min-w-0" title="Outstanding Payables">
                    Outstanding Payables
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0 shadow-2xs">
                    <Clock className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className={`font-black font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full ${
                        formatINR(totalOutstanding).length > 18 ? 'text-base sm:text-lg' : formatINR(totalOutstanding).length > 14 ? 'text-lg sm:text-xl' : formatINR(totalOutstanding).length > 10 ? 'text-xl sm:text-2xl' : 'text-2xl'
                      } text-rose-700`}
                      title={formatINR(totalOutstanding)}
                    >
                      {formatINR(totalOutstanding)}
                    </span>
                    {totalOutstanding >= 10000000 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                        {formatCroreINR(totalOutstanding)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-500 leading-snug line-clamp-1" title="Unsettled dues to suppliers & boats">
                    Unsettled dues to suppliers &amp; boats
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-gray-50">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('outstanding')}
                  className="text-xs font-semibold text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">View ageing buckets (180+d)</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>

            {/* KPI 8: Active Suppliers */}
            <div className="glass-surface-regular card-liquid-hover p-4 sm:p-5 rounded-2xl border border-white/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-ink-500 block truncate min-w-0" title="Active Suppliers">
                    Active Suppliers
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0 shadow-2xs">
                    <Users className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className="text-xl sm:text-2xl font-black text-ink-900 font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full"
                      title={String(activeSupplierCount)}
                    >
                      {activeSupplierCount}
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-500 leading-snug line-clamp-1" title="Supplying boats, agents & farms">
                    Supplying boats, agents &amp; farms
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-gray-50">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('payments')}
                  className="text-xs font-semibold text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">Open supplier ledger statement</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>
          </Carousel>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 relative z-10">
            {/* KPI 1: Total Volume */}
            <div className="glass-surface-regular card-liquid-hover p-4 sm:p-5 rounded-2xl border border-white/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-ink-500 block truncate min-w-0" title="Total Volume">
                    Total Volume
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 shadow-2xs">
                    <Scale className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className={`font-black font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full ${
                        formatKg(totalWeight).length > 18 ? 'text-base sm:text-lg' : formatKg(totalWeight).length > 14 ? 'text-lg sm:text-xl' : formatKg(totalWeight).length > 10 ? 'text-xl sm:text-2xl' : 'text-2xl'
                      } text-ink-900`}
                      title={formatKg(totalWeight)}
                    >
                      {formatKg(totalWeight)}
                    </span>
                    {totalBoxes > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-amber-50 text-amber-800 border border-amber-200 shrink-0 inline-flex items-center gap-1">
                        <Boxes className="w-3 h-3 text-amber-600" />
                        {totalBoxes.toLocaleString('en-IN')} Boxes
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-500 leading-snug line-clamp-2" title="Weighed landings across all centres">
                    {hasVannamei ? (
                      <>
                        <span className="font-semibold text-emerald-700">
                          {isOnlyVannamei ? 'Total Yield' : 'Vannamei Yield'}: {formatKg(vannameiYieldKg)}
                        </span>
                        {' • '}
                        <span className="font-semibold text-blue-700">
                          Purchased Qty: {formatKg(vannameiPurchasedKg)}
                        </span>
                        {totalBoxes > 0 ? ` • ${totalBoxes.toLocaleString('en-IN')} boxes` : ''}
                      </>
                    ) : totalBoxes > 0 ? (
                      `Weighed landings across all centres • ${totalBoxes.toLocaleString('en-IN')} boxes`
                    ) : (
                      'Weighed landings across all centres'
                    )}
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-gray-50">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('reports')}
                  className="text-xs font-semibold text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">View daily landing report</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>

            {/* KPI 2: Raw Purchase Value */}
            <div className="glass-surface-regular card-liquid-hover p-4 sm:p-5 rounded-2xl border border-white/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-ink-500 block truncate min-w-0" title="Raw Purchase Value">
                    Raw Purchase Value
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 shadow-2xs">
                    <DollarSign className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className={`font-black font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full ${
                        formatINR(totalPurchaseValue).length > 18 ? 'text-base sm:text-lg' : formatINR(totalPurchaseValue).length > 14 ? 'text-lg sm:text-xl' : formatINR(totalPurchaseValue).length > 10 ? 'text-xl sm:text-2xl' : 'text-2xl'
                      } text-ink-900`}
                      title={formatINR(totalPurchaseValue)}
                    >
                      {formatINR(totalPurchaseValue)}
                    </span>
                    {totalPurchaseValue >= 10000000 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                        {formatCroreINR(totalPurchaseValue)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-500 leading-snug line-clamp-1" title="Pre-expense base procurement cost">
                    Pre-expense base procurement cost
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-gray-50">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('purchases')}
                  className="text-xs font-semibold text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">View purchase transactions</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>

            {/* KPI 3: Final Landed Cost */}
            <div className="glass-surface-blush card-liquid-hover p-4 sm:p-5 rounded-2xl border border-rose-200/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-rose-800 block truncate min-w-0" title="Final Landed Cost">
                    Final Landed Cost
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className={`font-black font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full ${
                        formatINR(totalCost).length > 18 ? 'text-base sm:text-lg' : formatINR(totalCost).length > 14 ? 'text-lg sm:text-xl' : formatINR(totalCost).length > 10 ? 'text-xl sm:text-2xl' : 'text-2xl'
                      } text-rose-700`}
                      title={formatINR(totalCost)}
                    >
                      {formatINR(totalCost)}
                    </span>
                    {totalCost >= 10000000 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-rose-100 text-rose-800 border border-rose-300 shrink-0">
                        {formatCroreINR(totalCost)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-rose-900/70 leading-snug line-clamp-1" title="Includes base cost minus damage + all expenses">
                    Includes base cost minus damage + all expenses
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-rose-100">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('reports')}
                  className="text-xs font-bold text-rose-800 hover:text-rose-950 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">View consolidated monthly audit</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>

            {/* KPI 4: Direct Expenses */}
            <div className="glass-surface-regular card-liquid-hover p-4 sm:p-5 rounded-2xl border border-white/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-ink-500 block truncate min-w-0" title="Direct Expenses">
                    Direct Expenses
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 shadow-2xs">
                    <Layers className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className={`font-black font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full ${
                        formatINR(totalExpenses).length > 18 ? 'text-base sm:text-lg' : formatINR(totalExpenses).length > 14 ? 'text-lg sm:text-xl' : formatINR(totalExpenses).length > 10 ? 'text-xl sm:text-2xl' : 'text-2xl'
                      } text-ink-900`}
                      title={formatINR(totalExpenses)}
                    >
                      {formatINR(totalExpenses)}
                    </span>
                    {totalExpenses >= 10000000 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                        {formatCroreINR(totalExpenses)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-500 leading-snug line-clamp-1" title="Ice, transport, dalali & harbour labour">
                    Ice, transport, dalali &amp; harbour labour
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-gray-50">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('batch-expenses')}
                  className="text-xs font-semibold text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">View shared batch expense pools</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>

            {/* KPI 5: Average Buy Rate */}
            <div className="glass-surface-regular card-liquid-hover p-4 sm:p-5 rounded-2xl border border-white/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-ink-500 block truncate min-w-0" title="Average Buy Rate">
                    Average Buy Rate
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0 shadow-2xs">
                    <BarChart3 className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className="text-xl sm:text-2xl font-black text-ink-900 font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full"
                      title={`₹${avgRate.toFixed(2)} / Kg`}
                    >
                      ₹{avgRate.toFixed(2)} <span className="text-sm font-semibold text-ink-500">/ Kg</span>
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-500 leading-snug line-clamp-1" title="Volume-weighted raw buy rate">
                    Volume-weighted raw buy rate
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-gray-50">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('reports')}
                  className="text-xs font-semibold text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">View species &amp; grade price variance</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>

            {/* KPI 6: Effective Landed Rate */}
            <div className="glass-surface-regular card-liquid-hover p-4 sm:p-5 rounded-2xl border border-white/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-ink-500 block truncate min-w-0" title="Effective Landed Rate">
                    Effective Landed Rate
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 shadow-2xs">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className="text-xl sm:text-2xl font-black text-rose-900 font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full"
                      title={`₹${effectiveCostPerKg.toFixed(2)} / Kg`}
                    >
                      ₹{effectiveCostPerKg.toFixed(2)} <span className="text-sm font-semibold text-ink-500">/ Kg</span>
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-500 leading-snug line-clamp-1" title="True landed unit cost per raw Kg">
                    True landed unit cost per raw Kg
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-gray-50">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('reports')}
                  className="text-xs font-semibold text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">View cost matrix analysis</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>

            {/* KPI 7: Outstanding Payables */}
            <div className="glass-surface-regular card-liquid-hover p-4 sm:p-5 rounded-2xl border border-white/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-ink-500 block truncate min-w-0" title="Outstanding Payables">
                    Outstanding Payables
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0 shadow-2xs">
                    <Clock className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className={`font-black font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full ${
                        formatINR(totalOutstanding).length > 18 ? 'text-base sm:text-lg' : formatINR(totalOutstanding).length > 14 ? 'text-lg sm:text-xl' : formatINR(totalOutstanding).length > 10 ? 'text-xl sm:text-2xl' : 'text-2xl'
                      } text-rose-700`}
                      title={formatINR(totalOutstanding)}
                    >
                      {formatINR(totalOutstanding)}
                    </span>
                    {totalOutstanding >= 10000000 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                        {formatCroreINR(totalOutstanding)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-500 leading-snug line-clamp-1" title="Unsettled dues to suppliers & boats">
                    Unsettled dues to suppliers &amp; boats
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-gray-50">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('outstanding')}
                  className="text-xs font-semibold text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">View ageing buckets (180+d)</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>

            {/* KPI 8: Active Suppliers */}
            <div className="glass-surface-regular card-liquid-hover p-4 sm:p-5 rounded-2xl border border-white/80 shadow-xs flex flex-col justify-between h-full min-w-0 overflow-hidden min-h-[175px]">
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-ink-500 block truncate min-w-0" title="Active Suppliers">
                    Active Suppliers
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0 shadow-2xs">
                    <Users className="w-4 h-4" />
                  </div>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap min-w-0">
                    <span
                      className="text-xl sm:text-2xl font-black text-ink-900 font-mono tracking-tight whitespace-nowrap tabular-nums block truncate max-w-full"
                      title={String(activeSupplierCount)}
                    >
                      {activeSupplierCount}
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-500 leading-snug line-clamp-1" title="Supplying boats, agents & farms">
                    Supplying boats, agents &amp; farms
                  </p>
                </div>
              </div>
              <div className="pt-3 mt-2 border-t border-gray-50">
                <button
                  onClick={() => onNavigateTab && onNavigateTab('payments')}
                  className="text-xs font-semibold text-rose-700 hover:text-rose-900 inline-flex items-center gap-1 group truncate max-w-full"
                >
                  <span className="truncate">Open supplier ledger statement</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform shrink-0" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 4. RECENT PURCHASES CAROUSEL (Strict Requirement 2: supplier, species, weight, total cost, payment status badge) */}
      <Carousel
        title="Recent Harbour Purchases"
        subtitle="Live arrival feed of raw catch landings with supplier, species, net weight and payment status."
        icon={ShoppingBag}
        badge={
          <span className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200">
            {recentPurchases.length} Batches
          </span>
        }
        style="peeking"
        depthEffect="subtle"
        cardWidthClass="w-[85%] sm:w-[48%] md:w-[32%] lg:w-[24%]"
        showIndicators={true}
        showArrows={true}
        showCount={true}
        emptyMessage="No recent purchase records match the current filter selection."
        viewAllLink={{
          label: 'View purchase transactions',
          onClick: () => onNavigateTab && onNavigateTab('purchases'),
          showEndCard: true,
          endCardTitle: 'View Complete Register',
          endCardDescription: 'Scan, search, filter, and verify all harbour landings in the transactions register.'
        }}
        items={recentPurchases}
        renderItem={(p) => {
          const supp = suppliers.find((s) => s.id === p.supplierId);
          const spName = resolveSpeciesName(p.speciesId);
          return (
            <div
              onClick={() => onNavigateTab && onNavigateTab('purchases')}
              className="h-full min-h-[160px] p-4 sm:p-5 rounded-2xl glass-surface-regular hover:bg-white border border-gray-100 hover:border-rose-200 cursor-pointer transition flex flex-col justify-between group shadow-2xs"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-xs text-rose-700">{p.purchaseId}</span>
                  <span className="text-[10px] text-ink-400 font-mono">{p.purchaseDate}</span>
                </div>
                <div>
                  <h5 className="font-extrabold text-sm text-ink-900 group-hover:text-rose-700 transition truncate">
                    {supp?.name || 'Unknown Supplier'}
                  </h5>
                  <p className="text-xs text-ink-500 mt-0.5 truncate flex items-center gap-1.5 flex-wrap">
                    <span>{spName}</span>
                    <span>·</span>
                    <span className="font-semibold text-ink-700">
                      {isVannameiPurchase(p)
                        ? `Yield: ${formatKg(p.yieldWeightKg || 0)} (Pur: ${formatKg(p.weightKg)})`
                        : formatKg(getPurchaseDashboardWeightKg(p))}
                    </span>
                    {p.boxesCount > 0 && (
                      <>
                        <span>·</span>
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                          <Boxes className="w-2.5 h-2.5 text-amber-600" />
                          {p.boxesCount} {p.boxesCount === 1 ? 'Box' : 'Boxes'}
                        </span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="pt-3 mt-2 border-t border-gray-100 flex items-center justify-between gap-2">
                <div className="font-black text-sm text-ink-900 font-mono">
                  {formatINR(p.totalCost)}
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    p.paymentStatus === 'Fully Paid'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : p.paymentStatus === 'Partially Paid'
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200'
                  }`}
                >
                  {p.paymentStatus}
                </span>
              </div>
            </div>
          );
        }}
      />

      {/* 5. TOP SUPPLIERS BY PROCUREMENT VALUE CAROUSEL (Strict Requirement 3) */}
      <Carousel
        title="Top Suppliers by Procurement Value"
        subtitle="Leading supply partners and fishing boat operators by cumulative landed turnover."
        icon={Users}
        badge={
          <span className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200">
            Top {topSuppliersByValue.length}
          </span>
        }
        style="peeking"
        depthEffect="subtle"
        cardWidthClass="w-[85%] sm:w-[48%] md:w-[32%] lg:w-[24%]"
        showIndicators={true}
        showArrows={true}
        showCount={true}
        emptyMessage="No supplier purchase history recorded for this selection."
        viewAllLink={{
          label: 'Open supplier ledger',
          onClick: () => onNavigateTab && onNavigateTab('payments'),
          showEndCard: true,
          endCardTitle: 'Supplier Statements',
          endCardDescription: 'Generate A4 ledger statements, debit purchases, credit payments, and bank balances.'
        }}
        items={topSuppliersByValue}
        renderItem={(supp, idx) => (
          <div
            onClick={() => onNavigateTab && onNavigateTab('payments')}
            className="h-full min-h-[160px] p-4 sm:p-5 rounded-2xl glass-surface-regular hover:bg-white border border-gray-100 hover:border-rose-200 cursor-pointer transition flex flex-col justify-between group shadow-2xs"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="w-6 h-6 rounded-lg bg-rose-50 text-rose-700 text-xs font-black flex items-center justify-center border border-rose-200">
                  #{idx + 1}
                </span>
                <span className="text-[10px] font-bold text-ink-500 uppercase tracking-wide">
                  {supp.batches} {supp.batches === 1 ? 'Batch' : 'Batches'}
                </span>
              </div>
              <div>
                <h5 className="font-extrabold text-sm text-ink-900 group-hover:text-rose-700 transition truncate">
                  {supp.name}
                </h5>
                <p className="text-xs text-ink-500 mt-0.5">
                  Volume: <strong className="text-ink-800">{formatKg(supp.weight)}</strong>
                </p>
              </div>
            </div>

            <div className="pt-3 mt-2 border-t border-gray-100 flex items-center justify-between gap-2">
              <div className="text-[10px] font-bold text-ink-500 uppercase">Procured Value</div>
              <div className="font-black text-sm text-rose-700 font-mono">
                {formatINR(supp.value)}
              </div>
            </div>
          </div>
        )}
      />

      {/* 6. SLIDE-THROUGH OF DASHBOARD CHARTS (Strict Requirement 4: monthly trend, species split, supplier-wise value, rate trend, outstanding by supplier) */}
      <Carousel
        title="Procurement Analytics &amp; Visual Intelligence"
        subtitle="Swipe through graphical trends, species distributions, supplier values, unit rate spreads, and outstanding dues."
        icon={BarChart3}
        badge={
          <span className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-200">
            5 Interactive Slides
          </span>
        }
        style="peeking"
        depthEffect="subtle"
        cardWidthClass="w-[96%] sm:w-[78%] lg:w-[48.5%]"
        showIndicators={true}
        showArrows={true}
        showCount={true}
        viewAllLink={{
          label: 'Open reports hub',
          onClick: () => onNavigateTab && onNavigateTab('reports'),
          showEndCard: true,
          endCardTitle: 'Operational Reports Hub',
          endCardDescription: 'View full-screen multi-dimensional reports and export spreadsheets.'
        }}
      >
        {/* Slide 1: Monthly Trend */}
        <ChartSlideCard
          title="Monthly Procurement Trend"
          subtitle="Trailing landed procurement volume and expenditure"
          icon={Calendar}
          activeFilters={activeFilterTags}
          viewAllLink={{
            label: 'View monthly audit report',
            onClick: () => onNavigateTab && onNavigateTab('reports')
          }}
        >
          {monthlyTrendData.length === 0 ? (
            <p className="text-xs text-ink-500 py-12 text-center italic">No monthly trend data available.</p>
          ) : (
            <div className="space-y-4">
              <div className="h-44 flex items-end gap-3 pt-4 border-b border-gray-100">
                {monthlyTrendData.map((d) => {
                  const heightPct = maxMonthCost > 0 ? (d.cost / maxMonthCost) * 100 : 0;
                  return (
                    <div key={d.month} className="flex-1 min-w-[36px] flex flex-col items-center gap-1.5 group relative">
                      <div className="absolute -top-7 opacity-0 group-hover:opacity-100 bg-ink-900 text-white text-[10px] py-0.5 px-1.5 rounded pointer-events-none whitespace-nowrap transition-opacity z-10 font-mono">
                        {formatINR(d.cost)}
                      </div>
                      <div
                        style={{ height: `${Math.max(8, heightPct)}%` }}
                        className="w-full bg-gradient-to-t from-rose-700 to-rose-400 rounded-t-lg hover:brightness-110 transition cursor-pointer"
                      />
                      <span className="text-[10px] text-ink-500 font-semibold">{d.month.slice(5)}/{d.month.slice(2, 4)}</span>
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-between items-center text-xs font-semibold text-ink-600">
                <span>Peak Monthly Cost: <strong className="text-rose-700">{formatINR(maxMonthCost)}</strong></span>
                <span>Peak Volume: <strong className="text-ink-900">{formatKg(maxMonthWeight)}</strong></span>
              </div>
            </div>
          )}
        </ChartSlideCard>

        {/* Slide 2: Species Split */}
        <ChartSlideCard
          title="Species Volume Split"
          subtitle="Relative landing share of harvested raw marine varieties"
          icon={PieChart}
          activeFilters={activeFilterTags}
          viewAllLink={{
            label: 'Open fish-wise ledger statement',
            onClick: () => onNavigateTab && onNavigateTab('fish-ledger')
          }}
        >
          {speciesData.length === 0 ? (
            <p className="text-xs text-ink-500 py-12 text-center italic">No species data recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {speciesData.slice(0, 6).map((item) => {
                const weightPct = totalWeight > 0 ? (item.weight / totalWeight) * 100 : 0;
                return (
                  <div key={item.name} className="p-2.5 rounded-xl bg-gray-50/70 hover:bg-gray-50 border border-gray-100 transition space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Fish className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                        <span className="font-bold text-ink-900 truncate max-w-[180px]">{item.name}</span>
                        {item.boxesCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold shrink-0">
                            <Boxes className="w-2.5 h-2.5 text-amber-600" />
                            {item.boxesCount.toLocaleString('en-IN')} Boxes
                          </span>
                        )}
                      </div>
                      <span className="text-ink-600 text-[11px] font-mono font-bold whitespace-nowrap">
                        {formatKg(item.weight)} <span className="text-ink-400 font-normal">({weightPct.toFixed(1)}%)</span>
                      </span>
                    </div>

                    <div className="w-full bg-gray-200 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-rose-600 h-full rounded-full transition-all duration-300"
                        style={{ width: `${weightPct}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-ink-500 font-mono pt-0.5">
                      <span>Purch: <strong className="text-ink-800">{formatINR(item.purchaseValue)}</strong></span>
                      <span>Exp: <strong className="text-amber-700">{formatINR(item.expenses)}</strong></span>
                      <span>Landed: <strong className="text-rose-700">{formatINR(item.cost)}</strong></span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </ChartSlideCard>

        {/* Slide 3: Supplier-wise Value */}
        <ChartSlideCard
          title="Supplier-wise Landed Value"
          subtitle="Distribution of procurement expenditure across leading suppliers"
          icon={Users}
          activeFilters={activeFilterTags}
          viewAllLink={{
            label: 'Open supplier ledger statement',
            onClick: () => onNavigateTab && onNavigateTab('payments')
          }}
        >
          {topSuppliersByValue.length === 0 ? (
            <p className="text-xs text-ink-500 py-12 text-center italic">No supplier records available.</p>
          ) : (
            <div className="space-y-3">
              {topSuppliersByValue.slice(0, 5).map((supp) => {
                const valPct = totalCost > 0 ? (supp.value / totalCost) * 100 : 0;
                return (
                  <div key={supp.id} className="space-y-1">
                    <div className="flex justify-between text-xs font-medium">
                      <span className="font-bold text-ink-900 truncate max-w-[220px]">{supp.name}</span>
                      <span className="text-rose-700 font-bold text-[11px] font-mono whitespace-nowrap">
                        {formatINR(supp.value)} ({valPct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="w-full bg-gray-100 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-amber-600 h-full rounded-full transition-all duration-300"
                        style={{ width: `${valPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </ChartSlideCard>

        {/* Slide 4: Rate Trend */}
        <ChartSlideCard
          title="Procurement Rate Trend"
          subtitle="Raw buy rate vs true effective landed cost per Kg"
          icon={Activity}
          activeFilters={activeFilterTags}
          viewAllLink={{
            label: 'View cost matrix report',
            onClick: () => onNavigateTab && onNavigateTab('reports')
          }}
        >
          {rateTrendData.length === 0 ? (
            <p className="text-xs text-ink-500 py-12 text-center italic">No rate trend data available.</p>
          ) : (
            <div className="space-y-4">
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 flex items-center justify-between text-xs">
                <div>
                  <span className="text-ink-500 block text-[10px] font-bold uppercase">Avg Raw Buy Rate</span>
                  <span className="text-base font-black text-ink-900 font-mono">₹{avgRate.toFixed(2)}/Kg</span>
                </div>
                <div className="text-right">
                  <span className="text-rose-700 block text-[10px] font-bold uppercase">Effective Landed Rate</span>
                  <span className="text-base font-black text-rose-700 font-mono">₹{effectiveCostPerKg.toFixed(2)}/Kg</span>
                </div>
              </div>
              <div className="space-y-2">
                {rateTrendData.slice(-4).map((r) => (
                  <div key={r.month} className="flex items-center justify-between text-xs p-2 rounded-lg hover:bg-gray-50">
                    <span className="font-bold text-ink-900">{r.month}</span>
                    <div className="flex items-center gap-3 font-mono">
                      <span className="text-ink-600">Buy: ₹{r.avgBuyRate.toFixed(2)}</span>
                      <span className="text-rose-700 font-bold">Landed: ₹{r.effectiveCostPerKg.toFixed(2)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </ChartSlideCard>

        {/* Slide 5: Outstanding by Supplier */}
        <ChartSlideCard
          title="Supplier Outstanding Liabilities"
          subtitle="Unsettled payable balances and credit exposure"
          icon={Clock}
          activeFilters={activeFilterTags}
          viewAllLink={{
            label: 'View ageing report (180+d)',
            onClick: () => onNavigateTab && onNavigateTab('outstanding')
          }}
        >
          {supplierOutstandingData.length === 0 ? (
            <p className="text-xs text-ink-500 py-12 text-center italic">All supplier accounts fully settled.</p>
          ) : (
            <div className="space-y-3">
              {supplierOutstandingData.slice(0, 5).map((item) => {
                const outPct = totalOutstanding > 0 ? (item.outstanding / totalOutstanding) * 100 : 0;
                return (
                  <div key={item.name} className="space-y-1">
                    <div className="flex justify-between text-xs font-medium">
                      <span className="font-bold text-ink-900 truncate max-w-[220px]">{item.name}</span>
                      <span className="text-rose-700 font-bold text-[11px] font-mono whitespace-nowrap">
                        {formatINR(item.outstanding)} ({outPct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="w-full bg-gray-100 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-rose-700 h-full rounded-full transition-all duration-300"
                        style={{ width: `${outPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </ChartSlideCard>
      </Carousel>

      {/* 7. DETAILED CHARTS SITTING IN WHITE CARDS WITH CLEAR TITLES, SOFT SHADOWS & PALETTE COLORS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Chart 1: Species Volume Split */}
        <div className="bg-white p-6 rounded-2xl shadow-xs border border-gray-100 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-gray-100">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-900 flex items-center gap-2">
              <PieChart className="w-4 h-4 text-rose-600" />
              Species Volume Share
            </h3>
            <span className="text-[11px] font-semibold text-ink-500">Live Catch</span>
          </div>

          <div className="space-y-3 pt-2">
            {speciesData.length === 0 ? (
              <p className="text-xs text-ink-500 py-8 text-center italic">
                No purchase transactions recorded yet. Entries will show up here live.
              </p>
            ) : (
              speciesData.map((item) => {
                const weightPct = totalWeight > 0 ? (item.weight / totalWeight) * 100 : 0;
                return (
                  <div key={item.name} className="p-2.5 rounded-xl bg-gray-50/70 border border-gray-100 hover:border-gray-200 transition space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-ink-900 truncate">{item.name}</span>
                        {item.boxesCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold shrink-0">
                            <Boxes className="w-2.5 h-2.5 text-amber-600" />
                            {item.boxesCount.toLocaleString('en-IN')} Boxes
                          </span>
                        )}
                      </div>
                      <span className="text-ink-500 text-[11px] font-mono whitespace-nowrap">
                        {formatKg(item.weight)} ({weightPct.toFixed(1)}%)
                      </span>
                    </div>

                    <div className="w-full bg-gray-200 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-rose-600 h-full rounded-full transition-all duration-300"
                        style={{ width: `${weightPct}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-ink-500 font-mono">
                      <span>Purch: <strong className="text-ink-800">{formatINR(item.purchaseValue)}</strong></span>
                      <span>Exp: <strong className="text-amber-700">{formatINR(item.expenses)}</strong></span>
                      <span>Landed: <strong className="text-rose-700">{formatINR(item.cost)}</strong></span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Chart 2: Direct Expense Heads Breakdown */}
        <div className="bg-white p-6 rounded-2xl shadow-xs border border-gray-100 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-gray-100">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-amber-600" />
              Expense Head Breakdown
            </h3>
            <span className="text-[11px] font-bold text-ink-900 font-mono">Total: {formatINR(totalExpenses)}</span>
          </div>

          <div className="space-y-3 pt-2">
            {expenseBreakdownData.length === 0 ? (
              <p className="text-xs text-ink-500 py-8 text-center italic">
                No landing expenses recorded yet.
              </p>
            ) : (
              expenseBreakdownData.map((item) => {
                const expensePct = totalExpenses > 0 ? (item.total / totalExpenses) * 100 : 0;
                return (
                  <div key={item.name} className="space-y-1">
                    <div className="flex justify-between text-xs font-medium">
                      <span className="font-bold text-ink-900 line-clamp-1">{item.name}</span>
                      <span className="text-ink-500 text-[11px] font-mono whitespace-nowrap">
                        {formatINR(item.total)} ({expensePct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="w-full bg-gray-100 h-2.5 rounded-full overflow-hidden">
                      <div
                        className="bg-amber-500 h-full rounded-full transition-all duration-300"
                        style={{ width: `${expensePct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Chart 3: Outstanding Payables by Supplier */}
        <div className="bg-white p-6 rounded-2xl shadow-xs border border-gray-100 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-gray-100">
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-rose-600" />
              Supplier Outstanding
            </h3>
            <span className="text-[11px] font-bold text-rose-700 font-mono">Total: {formatINR(totalOutstanding)}</span>
          </div>

          <div className="space-y-3 pt-2">
            {supplierOutstandingData.length === 0 ? (
              <p className="text-xs text-ink-500 py-8 text-center italic">
                All supplier purchase accounts are fully settled.
              </p>
            ) : (
              supplierOutstandingData.map((item) => {
                const outPct = totalOutstanding > 0 ? (item.outstanding / totalOutstanding) * 100 : 0;
                return (
                  <div key={item.name} className="space-y-1">
                    <div className="flex justify-between text-xs font-medium">
                      <span className="font-bold text-ink-900 line-clamp-1">{item.name}</span>
                      <span className="text-rose-700 font-bold text-[11px] font-mono whitespace-nowrap">
                        {formatINR(item.outstanding)} ({outPct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="w-full bg-gray-100 h-2.5 rounded-full overflow-hidden">
                      <div
                        className="bg-rose-700 h-full rounded-full transition-all duration-300"
                        style={{ width: `${outPct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* 8. PRODUCT-WISE PROCUREMENT BREAKDOWN (With Boxes Count, Quantity, Purchase & Expense Amounts) */}
      <div className="bg-white rounded-2xl shadow-xs border border-gray-100 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-100 shadow-2xs">
              <Boxes className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-ink-900 tracking-tight flex items-center gap-2">
                Product-wise Procurement Breakdown
                {speciesData.some((s) => s.boxesCount > 0) && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                    <Boxes className="w-3 h-3 text-amber-600" />
                    Box Purchases Active
                  </span>
                )}
              </h3>
              <p className="text-xs text-ink-500 mt-0.5">
                Breakdown of procured quantities, total box purchases, base value, direct expenses, and landed cost by product.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-ink-600 bg-gray-50 px-2.5 py-1 rounded-xl border border-gray-200">
              {speciesData.length} {speciesData.length === 1 ? 'Variety' : 'Varieties'}
            </span>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('fish-ledger')}
                className="text-xs font-bold text-rose-700 hover:text-rose-900 px-3 py-1 bg-rose-50 hover:bg-rose-100 rounded-xl border border-rose-200 transition inline-flex items-center gap-1"
              >
                <span>Fish Ledger</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-gray-50/75 border-b border-gray-100 text-ink-600 font-bold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4">Product / Species</th>
                <th className="py-3 px-3 text-center">Lots</th>
                <th className="py-3 px-3 text-right">Procured Quantity</th>
                <th className="py-3 px-3 text-center">Total Boxes Purchased</th>
                <th className="py-3 px-3 text-right">Purchase Amount</th>
                <th className="py-3 px-3 text-right">Direct Expenses</th>
                <th className="py-3 px-3 text-right">Total Landed Cost</th>
                <th className="py-3 px-3 text-right">Avg Buy Rate</th>
                <th className="py-3 px-3 text-right">Effective Landed Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-medium">
              {speciesData.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-ink-400 italic">
                    No purchase data available for the current filter criteria.
                  </td>
                </tr>
              ) : (
                speciesData.map((item) => (
                  <tr key={item.name} className="hover:bg-rose-50/30 transition">
                    <td className="py-3 px-4 font-bold text-ink-900">
                      <div className="flex items-center gap-2">
                        <Fish className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                        <span className="truncate max-w-[200px]">{item.name}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center font-semibold text-ink-700">
                      {item.lotsCount}
                    </td>
                    <td className="py-3 px-3 text-right font-black font-mono text-ink-900">
                      {formatKg(item.weight)}
                    </td>
                    <td className="py-3 px-3 text-center">
                      {item.boxesCount > 0 ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-extrabold bg-amber-50 text-amber-800 border border-amber-200 shadow-2xs">
                          <Boxes className="w-3.5 h-3.5 text-amber-600" />
                          {item.boxesCount.toLocaleString('en-IN')} Boxes
                        </span>
                      ) : (
                        <span className="text-ink-400 font-mono">—</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-bold font-mono text-ink-800">
                      {formatINR(item.purchaseValue)}
                    </td>
                    <td className="py-3 px-3 text-right font-bold font-mono text-amber-700">
                      {formatINR(item.expenses)}
                    </td>
                    <td className="py-3 px-3 text-right font-black font-mono text-rose-700">
                      {formatINR(item.cost)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-ink-600">
                      ₹{item.avgRate.toFixed(2)}/Kg
                    </td>
                    <td className="py-3 px-3 text-right font-bold font-mono text-rose-800">
                      ₹{item.effectiveCostPerKg.toFixed(2)}/Kg
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {speciesData.length > 0 && (
              <tfoot className="bg-gray-50 font-bold border-t-2 border-gray-200 text-ink-900 text-xs">
                <tr>
                  <td className="py-3 px-4 uppercase tracking-wider font-extrabold">Total</td>
                  <td className="py-3 px-3 text-center font-mono">
                    {speciesData.reduce((s, i) => s + i.lotsCount, 0)}
                  </td>
                  <td className="py-3 px-3 text-right font-black font-mono text-ink-900">
                    {formatKg(totalWeight)}
                  </td>
                  <td className="py-3 px-3 text-center">
                    {totalBoxes > 0 ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-black bg-amber-100 text-amber-900 border border-amber-300">
                        <Boxes className="w-3.5 h-3.5 text-amber-700" />
                        {totalBoxes.toLocaleString('en-IN')} Boxes
                      </span>
                    ) : (
                      <span className="text-ink-400 font-mono">—</span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-black font-mono text-ink-900">
                    {formatINR(totalPurchaseValue)}
                  </td>
                  <td className="py-3 px-3 text-right font-black font-mono text-amber-800">
                    {formatINR(totalExpenses)}
                  </td>
                  <td className="py-3 px-3 text-right font-black font-mono text-rose-800">
                    {formatINR(totalCost)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-ink-700">
                    ₹{avgRate.toFixed(2)}/Kg
                  </td>
                  <td className="py-3 px-3 text-right font-black font-mono text-rose-900">
                    ₹{effectiveCostPerKg.toFixed(2)}/Kg
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
};
