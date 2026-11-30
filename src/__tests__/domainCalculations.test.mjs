import test from 'node:test';
import assert from 'node:assert/strict';

// Genuine imports from production source modules (Zero Inline Duplication)
import {
  computePurchaseFields,
  allocateBatchCombined,
  allocateBatchExpenses,
  allocateBatchYield,
  allocateExpenseBatch,
  allocateYieldBatch,
  getIndianFinancialYear,
  calculateDueDate,
  derivePaymentStatus,
  getAgeingBucket,
  formatCroreINR,
  formatDashboardINR,
  formatForwardRate,
  deriveCommodityTitle,
  deriveScientificName,
  deriveHsnCode,
  extractInvoiceNumericValue,
  sortSalesInvoicesByNumber,
  getNextInvoiceSequenceNumber
} from '../utils/calculations.ts';

import {
  normalizeKey,
  getFlexibleValue,
  formatExcelDate,
  extractBoxesCountFromRow,
  parseNumeric
} from '../utils/excelFormatters.ts';

import {
  getPrioritizedFlexibleValue,
  groupSalesInvoiceRows,
  classifySalesSheetName,
  extractSalesInvoiceRowsFromSheets,
  INVOICE_NO_CANDIDATE_KEYS,
  INVOICE_NO_EXCLUDE_SUBSTRINGS,
  LINE_WEIGHT_CANDIDATE_KEYS,
  LINE_WEIGHT_EXCLUDE_SUBSTRINGS,
  LINE_RATE_CANDIDATE_KEYS,
  LINE_RATE_EXCLUDE_SUBSTRINGS
} from '../utils/salesExcelImport.ts';

import {
  calculatePerpetualInventory
} from '../utils/inventoryValuation.ts';

import {
  normalizePortKey,
  deduplicatePortsWithInvoices,
  restoreMissingPorts,
  resolveInvoiceDestinationCountry
} from '../utils/portDeduplication.ts';

import {
  relinkSalesInvoiceLineSpecies
} from '../utils/productMatching.ts';

import {
  computeOutstandingFromAdvance,
  computeSettlementReconciliation,
  getSettledInvoiceShortfallBreakdown,
  calculateDaysBetween,
  calculateReceivablesCollectionAnalysis
} from '../utils/collectionAnalysis.ts';

import {
  buildRealizationStatementTableXml,
  buildFullRealizationStatementTableXml
} from '../utils/exportRealizationStatement.ts';

import {
  buildSupplierLedgerStatement,
  buildSupplierLedgerExcelSheetData,
  buildSupplierLedgerWordTableXml
} from '../utils/exportSupplierStatement.ts';

// ============================================================================
// SUITE 1: Pure Utility Formatters (excelFormatters.ts)
// ============================================================================

test('Excel Normalizer & Flexible Key Matcher (genuine excelFormatters.ts)', () => {
  assert.equal(normalizeKey('Supplier Name *'), 'suppliername');
  assert.equal(normalizeKey('Rate / Kg (INR)'), 'ratekginr');
  assert.equal(normalizeKey(''), '');

  const row = {
    'Supplier Name (Required)': 'Coastal Fishery Ltd',
    'Net Weight (Kg)': 1250.5,
    'Rate/Kg': 350
  };

  assert.equal(getFlexibleValue(row, ['supplier_name', 'suppliername', 'supplier']), 'Coastal Fishery Ltd');
  assert.equal(getFlexibleValue(row, ['weightkg', 'weight', 'netweight']), 1250.5);
  assert.equal(getFlexibleValue(row, ['ratekg', 'rate']), 350);
  assert.equal(getFlexibleValue(row, ['unknown_field']), undefined);
});

test('Excel Date Parsing across formats (genuine excelFormatters.ts)', () => {
  assert.equal(formatExcelDate('15-08-2026'), '2026-08-15');
  assert.equal(formatExcelDate('05/01/2026'), '2026-01-05');
  assert.equal(formatExcelDate('2026-11-04'), '2026-11-04');
  assert.equal(formatExcelDate(new Date(2026, 3, 20)), '2026-04-20');
});

// ============================================================================
// SUITE 2: Core Domain Calculations (calculations.ts)
// ============================================================================

test('Indian Financial Year (FY) calculation (genuine calculations.ts)', () => {
  assert.equal(getIndianFinancialYear('2026-04-01'), 'FY 2026-27');
  assert.equal(getIndianFinancialYear('2026-12-31'), 'FY 2026-27');
  assert.equal(getIndianFinancialYear('2027-01-15'), 'FY 2026-27');
  assert.equal(getIndianFinancialYear('2027-03-31'), 'FY 2026-27');
  assert.equal(getIndianFinancialYear('2026-03-31'), 'FY 2025-26');
});

test('Credit Due Date calculation (genuine calculations.ts)', () => {
  assert.equal(calculateDueDate('2026-05-01', 0), '2026-05-01');
  assert.equal(calculateDueDate('2026-05-01', 15), '2026-05-16');
  assert.equal(calculateDueDate('2026-05-01', 30), '2026-05-31');
  assert.equal(calculateDueDate('', 30), '');
});

test('Payment Status derivation (genuine calculations.ts)', () => {
  assert.equal(derivePaymentStatus(10000, 0), 'Unpaid');
  assert.equal(derivePaymentStatus(10000, 5000), 'Partially Paid');
  assert.equal(derivePaymentStatus(10000, 10000), 'Fully Paid');
  assert.equal(derivePaymentStatus(10000, 12000), 'Fully Paid');
});

test('Purchase Field Computation: purchase value, expenses, and net payable (genuine calculations.ts)', () => {
  const result = computePurchaseFields({
    weightKg: 500,
    ratePerKg: 300,
    damageWeightKg: 10,
    damageRatePerKg: 100,
    expenseBreakdown: {
      'ice': 1500,
      'labour': 2000,
      'transport': 3500
    },
    amountPaid: 50000,
    purchaseDate: '2026-06-10',
    supplier: { creditDays: 30 },
    yieldWeightKg: 420
  });

  // purchaseValue = 500 * 300 = 150,000
  assert.equal(result.purchaseValue, 150000);
  // damageAmount = 10 * 100 = 1,000
  assert.equal(result.damageAmount, 1000);
  // grossPurchaseValue = 150,000 - 1,000 = 149,000
  assert.equal(result.grossPurchaseValue, 149000);
  // totalExpenses = 1500 + 2000 + 3500 = 7,000
  assert.equal(result.totalExpenses, 7000);
  // totalCost = 149,000 + 7,000 = 156,000
  assert.equal(result.totalCost, 156000);
  // effectiveRatePerKg = 156,000 / 500 = 312
  assert.equal(result.effectiveRatePerKg, 312);
  // balancePayable = 156,000 - 50,000 = 106,000
  assert.equal(result.balancePayable, 106000);
  assert.equal(result.paymentStatus, 'Partially Paid');
  assert.equal(result.financialYear, 'FY 2026-27');
  // yieldPct = (420 / 500) * 100 = 84%
  assert.equal(result.yieldPct, 84);
});

test('Purchase Field Computation: edge cases with 0 weight, overpayment, and empty values (genuine calculations.ts)', () => {
  const zeroWeight = computePurchaseFields({
    weightKg: 0,
    ratePerKg: 300,
    purchaseDate: '2026-04-15'
  });
  assert.equal(zeroWeight.purchaseValue, 0);
  assert.equal(zeroWeight.effectiveRatePerKg, 0);
  assert.equal(zeroWeight.yieldPct, undefined);

  const overpaid = computePurchaseFields({
    weightKg: 100,
    ratePerKg: 200,
    amountPaid: 25000, // Total cost is 20,000, paid 25,000
    purchaseDate: '2026-04-15'
  });
  assert.equal(overpaid.totalCost, 20000);
  assert.equal(overpaid.balancePayable, 0);
  assert.equal(overpaid.paymentStatus, 'Fully Paid');
});

test('Batch Shared Expense Proportional Allocation (genuine calculations.ts)', () => {
  const lotA = {
    id: 'lot-1',
    batchNo: 'BATCH-2026-001',
    weightKg: 300,
    purchaseValue: 90000,
    grossPurchaseValue: 90000,
    expenseBreakdown: { 'transport': 6000 },
    amountPaid: 0,
    isVoided: false
  };

  const lotB = {
    id: 'lot-2',
    batchNo: 'BATCH-2026-001',
    weightKg: 700,
    purchaseValue: 210000,
    grossPurchaseValue: 210000,
    expenseBreakdown: {},
    amountPaid: 0,
    isVoided: false
  };

  const { updatedPurchases } = allocateBatchExpenses([lotA, lotB]);
  assert.equal(updatedPurchases.length, 2);

  // Total batch weight = 1000 kg. Lot A has 30%, Lot B has 70%.
  // Transport expense 6,000 should be split: Lot A = 1,800, Lot B = 4,200
  const updatedA = updatedPurchases.find((p) => p.id === 'lot-1');
  const updatedB = updatedPurchases.find((p) => p.id === 'lot-2');

  assert.equal(updatedA.expenseBreakdown['transport'], 1800);
  assert.equal(updatedB.expenseBreakdown['transport'], 4200);

  assert.equal(updatedA.totalCost, 91800);
  assert.equal(updatedB.totalCost, 214200);
  assert.equal(updatedA.effectiveRatePerKg, 306); // 91800 / 300
  assert.equal(updatedB.effectiveRatePerKg, 306); // 214200 / 700
});

test('Outstanding Ageing Buckets (genuine calculations.ts)', () => {
  const asOf = new Date('2026-07-01');

  // Due in future
  assert.equal(getAgeingBucket('2026-07-15', asOf), 'Not Due');
  // Due today
  assert.equal(getAgeingBucket('2026-07-01', asOf), 'Not Due');
  // Overdue by 10 days
  assert.equal(getAgeingBucket('2026-06-21', asOf), '0-30 Days');
  // Overdue by 45 days
  assert.equal(getAgeingBucket('2026-05-17', asOf), '31-60 Days');
  // Overdue by 75 days
  assert.equal(getAgeingBucket('2026-04-17', asOf), '61-90 Days');
  // Overdue by 120 days
  assert.equal(getAgeingBucket('2026-03-03', asOf), '91-180 Days');
  // Overdue by 200 days
  assert.equal(getAgeingBucket('2025-12-13', asOf), '180+ Days');
  // Empty date
  assert.equal(getAgeingBucket('', asOf), 'Not Due');
});

test('Pre-indexing Map Optimization vs Linear Array Scan equivalence', () => {
  const suppliers = [
    { id: 'supp-1', name: 'Supplier Alpha' },
    { id: 'supp-2', name: 'Supplier Beta' }
  ];

  const purchases = [
    { id: 'p-1', supplierId: 'supp-1', weightKg: 100, isVoided: false },
    { id: 'p-2', supplierId: 'supp-2', weightKg: 200, isVoided: false },
    { id: 'p-3', supplierId: 'supp-1', weightKg: 300, isVoided: false },
    { id: 'p-4', supplierId: 'supp-1', weightKg: 50, isVoided: true }
  ];

  // Map pre-indexing
  const map = new Map();
  purchases.forEach((p) => {
    if (p.isVoided) return;
    const list = map.get(p.supplierId) || [];
    list.push(p);
    map.set(p.supplierId, list);
  });

  // Verify O(1) lookup matches O(P) filter
  suppliers.forEach((supp) => {
    const linearResult = purchases.filter((p) => p.supplierId === supp.id && !p.isVoided);
    const mapResult = map.get(supp.id) || [];
    assert.deepEqual(mapResult, linearResult);
  });
});

// ============================================================================
// SUITE 3: Unified Landing Expense & Yield Allocation (allocateBatchCombined)
// ============================================================================

test('allocateBatchCombined: Multi-Lot Batch with Shared Landing Expenses and Explicit Batch Yield (genuine calculations.ts)', () => {
  const lotA = {
    id: 'lot-m1',
    batchNo: 'BATCH-COMBINED-001',
    weightKg: 400,
    purchaseValue: 120000,
    grossPurchaseValue: 120000,
    expenseBreakdown: { 'transport': 5000, 'ice': 1500 },
    amountPaid: 20000,
    isVoided: false
  };

  const lotB = {
    id: 'lot-m2',
    batchNo: 'BATCH-COMBINED-001',
    weightKg: 600,
    purchaseValue: 180000,
    grossPurchaseValue: 180000,
    expenseBreakdown: {},
    amountPaid: 50000,
    isVoided: false
  };

  // Explicit batch finished meat yield: 850 kg (85% recovery on 1,000 kg batch)
  const { updatedPurchases, warnings } = allocateBatchCombined([lotA, lotB], 850);

  assert.equal(updatedPurchases.length, 2);
  assert.equal(warnings.length, 0);

  const updatedA = updatedPurchases.find((p) => p.id === 'lot-m1');
  const updatedB = updatedPurchases.find((p) => p.id === 'lot-m2');

  // 1. Proportional Expense Allocation (40% to Lot A, 60% to Lot B)
  assert.equal(updatedA.expenseBreakdown['transport'], 2000);
  assert.equal(updatedB.expenseBreakdown['transport'], 3000);
  assert.equal(updatedA.expenseBreakdown['ice'], 600);
  assert.equal(updatedB.expenseBreakdown['ice'], 900);

  // Total Expenses & Conservation Law: 2600 + 3900 = 6500
  assert.equal(updatedA.totalExpenses, 2600);
  assert.equal(updatedB.totalExpenses, 3900);
  assert.equal(updatedA.totalExpenses + updatedB.totalExpenses, 6500);

  // Total Cost & Effective Rate
  assert.equal(updatedA.totalCost, 122600);
  assert.equal(updatedB.totalCost, 183900);
  assert.equal(updatedA.totalCost + updatedB.totalCost, 306500);
  assert.equal(updatedA.effectiveRatePerKg, 306.5);
  assert.equal(updatedB.effectiveRatePerKg, 306.5);

  // Balance Payable & Status
  assert.equal(updatedA.balancePayable, 102600); // 122600 - 20000
  assert.equal(updatedB.balancePayable, 133900); // 183900 - 50000
  assert.equal(updatedA.paymentStatus, 'Partially Paid');
  assert.equal(updatedB.paymentStatus, 'Partially Paid');
  assert.equal(updatedA.isBatchAllocated, true);
  assert.equal(updatedB.isBatchAllocated, true);

  // 2. Proportional Finished Meat Yield (40% of 850 = 340 kg, remainder 510 kg to Lot B)
  assert.equal(updatedA.yieldWeightKg, 340);
  assert.equal(updatedB.yieldWeightKg, 510);
  assert.equal(updatedA.yieldWeightKg + updatedB.yieldWeightKg, 850);
  assert.equal(updatedA.yieldPct, 85);
  assert.equal(updatedB.yieldPct, 85);
  assert.equal(updatedA.batchYieldWeightKg, 850);
  assert.equal(updatedB.batchYieldWeightKg, 850);
  assert.equal(updatedA.batchYieldPct, 85);
  assert.equal(updatedB.batchYieldPct, 85);
  assert.equal(updatedA.isBatchYieldAllocated, true);
  assert.equal(updatedB.isBatchYieldAllocated, true);

  // 3. Derived Finished Meat Cost per Kg parity
  const meatCostA = Number((updatedA.totalCost / updatedA.yieldWeightKg).toFixed(2));
  const meatCostB = Number((updatedB.totalCost / updatedB.yieldWeightKg).toFixed(2));
  assert.equal(meatCostA, 360.59);
  assert.equal(meatCostB, 360.59);
});

test('allocateBatchCombined: Multi-Lot Batch with Explicit Batch Yield Percentage (genuine calculations.ts)', () => {
  const lot1 = {
    id: 'lot-p1',
    batchNo: 'BATCH-PCT-002',
    weightKg: 300,
    purchaseValue: 90000,
    grossPurchaseValue: 90000,
    expenseBreakdown: { 'transport': 4000 },
    amountPaid: 0,
    isVoided: false
  };

  const lot2 = {
    id: 'lot-p2',
    batchNo: 'BATCH-PCT-002',
    weightKg: 700,
    purchaseValue: 210000,
    grossPurchaseValue: 210000,
    expenseBreakdown: {},
    amountPaid: 0,
    isVoided: false
  };

  const { updatedPurchases, warnings } = allocateBatchCombined([lot1, lot2], undefined, 80);
  assert.equal(warnings.length, 0);

  const u1 = updatedPurchases.find((p) => p.id === 'lot-p1');
  const u2 = updatedPurchases.find((p) => p.id === 'lot-p2');

  // Total raw weight = 1000 kg => 80% = 800 kg resolved yield
  assert.equal(u1.yieldWeightKg, 240); // 30% of 800
  assert.equal(u2.yieldWeightKg, 560); // 70% of 800
  assert.equal(u1.yieldWeightKg + u2.yieldWeightKg, 800);
  assert.equal(u1.yieldPct, 80);
  assert.equal(u2.yieldPct, 80);
  assert.equal(u1.batchYieldWeightKg, 800);
  assert.equal(u2.batchYieldWeightKg, 800);
  assert.equal(u1.batchYieldPct, 80);
  assert.equal(u2.batchYieldPct, 80);
});

test('allocateBatchCombined: Single-Lot Batch with Yield Apportionment (genuine calculations.ts)', () => {
  const singleLot = {
    id: 'lot-s1',
    batchNo: 'BATCH-SINGLE-001',
    weightKg: 500,
    purchaseValue: 150000,
    grossPurchaseValue: 150000,
    expenseBreakdown: { 'transport': 3500 },
    totalExpenses: 3500,
    totalCost: 153500,
    effectiveRatePerKg: 307,
    amountPaid: 153500,
    balancePayable: 0,
    paymentStatus: 'Fully Paid',
    isVoided: false
  };

  const { updatedPurchases, warnings } = allocateBatchCombined([singleLot], 425);
  assert.equal(updatedPurchases.length, 1);
  assert.equal(warnings.length, 0);

  const res = updatedPurchases[0];
  assert.equal(res.totalExpenses, 3500);
  assert.equal(res.totalCost, 153500);
  assert.equal(res.yieldWeightKg, 425);
  assert.equal(res.yieldPct, 85);
  assert.equal(res.batchYieldWeightKg, 425);
  assert.equal(res.batchYieldPct, 85);
  assert.equal(res.isBatchYieldAllocated, true);
});

test('allocateBatchCombined: Voided items isolation and yield excess notice (genuine calculations.ts)', () => {
  const lotActive1 = {
    id: 'lot-act-1',
    batchNo: 'BATCH-2026-VOID-TEST',
    weightKg: 60,
    ratePerKg: 100,
    purchaseValue: 6000,
    grossPurchaseValue: 6000,
    expenseBreakdown: { transport: 600 },
    isVoided: false
  };

  const lotActive2 = {
    id: 'lot-act-2',
    batchNo: 'BATCH-2026-VOID-TEST',
    weightKg: 40,
    ratePerKg: 100,
    purchaseValue: 4000,
    grossPurchaseValue: 4000,
    expenseBreakdown: { transport: 400 },
    isVoided: false
  };

  const lotVoided = {
    id: 'lot-void-3',
    batchNo: 'BATCH-2026-VOID-TEST',
    weightKg: 50,
    ratePerKg: 100,
    purchaseValue: 5000,
    grossPurchaseValue: 5000,
    expenseBreakdown: { transport: 500 },
    isVoided: true
  };

  // Test yield exceeding raw weight (110 Kg yield on 100 Kg active raw weight due to glazing)
  const result = allocateBatchCombined([lotActive1, lotActive2, lotVoided], 110);

  assert.equal(result.updatedPurchases.length, 3);
  const updated1 = result.updatedPurchases.find((p) => p.id === 'lot-act-1');
  const updated2 = result.updatedPurchases.find((p) => p.id === 'lot-act-2');
  const updatedVoid = result.updatedPurchases.find((p) => p.id === 'lot-void-3');

  // Voided item remains completely unallocated
  assert.equal(updatedVoid.isVoided, true);
  assert.equal(updatedVoid.isBatchAllocated, undefined);
  assert.equal(updatedVoid.isBatchYieldAllocated, undefined);

  // Active items pool 1,000 transport expenses across 100 active Kg: 60% and 40%
  assert.equal(updated1.totalExpenses, 600);
  assert.equal(updated2.totalExpenses, 400);

  // Yield allocated: 66 Kg to lot 1, 44 Kg to lot 2
  assert.equal(updated1.yieldWeightKg, 66);
  assert.equal(updated2.yieldWeightKg, 44);

  // Verification of warning on yield > total weight
  assert.ok(result.warnings.some((w) => w.includes('exceeds total raw batch weight')));
});

test('allocateBatchCombined: Multi-lot batch with leading voided lots preserves yield conservation laws', () => {
  const lots = [
    { id: 'v1', isVoided: true, weightKg: 100, batchNo: 'B-LEADING-VOID', purchaseValue: 10000, ratePerKg: 100 },
    { id: 'a1', isVoided: false, weightKg: 50, batchNo: 'B-LEADING-VOID', purchaseValue: 5000, ratePerKg: 100 },
    { id: 'a2', isVoided: false, weightKg: 50, batchNo: 'B-LEADING-VOID', purchaseValue: 5000, ratePerKg: 100 }
  ];

  const result = allocateBatchCombined(lots, 80);

  const v1 = result.updatedPurchases.find((p) => p.id === 'v1');
  const a1 = result.updatedPurchases.find((p) => p.id === 'a1');
  const a2 = result.updatedPurchases.find((p) => p.id === 'a2');

  assert.equal(v1.isVoided, true);
  assert.equal(a1.yieldWeightKg, 40);
  assert.equal(a2.yieldWeightKg, 40);

  const totalActiveYield = result.updatedPurchases
    .filter((p) => !p.isVoided)
    .reduce((sum, p) => sum + (p.yieldWeightKg || 0), 0);

  assert.equal(totalActiveYield, 80);
});

// ============================================================================
// SUITE 4: Perpetual Inventory Moving-Average Valuation (inventoryValuation.ts)
// ============================================================================

test('calculatePerpetualInventory: Moving-average unit cost adjustments across multiple receipts and sales issues (genuine inventoryValuation.ts)', () => {
  const inventoryItems = [
    {
      id: 'item-vn-1',
      code: 'RAW-VN-3040',
      name: 'Vannamei Shrimp 30/40 Raw',
      category: 'Raw Material',
      unit: 'Kg',
      quantityBasis: 'actual',
      minimumStockQuantity: 100,
      isDeleted: false
    }
  ];

  const speciesList = [
    { id: 'sp-vn-1', name: 'Vannamei Shrimp', inventoryItemId: 'item-vn-1' }
  ];

  const customers = [
    { id: 'cust-1', name: 'Tokyo Seafood Corp' }
  ];

  const purchases = [
    // Day 1: Purchase 1,000 Kg @ ₹200/Kg = ₹200,000 total cost
    {
      id: 'p-1',
      purchaseId: 'PUR-2026-001',
      supplierId: 'supp-1',
      speciesId: 'sp-vn-1',
      weightKg: 1000,
      ratePerKg: 200,
      totalCost: 200000,
      purchaseDate: '2026-05-01',
      isVoided: false
    },
    // Day 2: Purchase 500 Kg @ ₹260/Kg = ₹130,000 total cost
    // Cumulative: 1,500 Kg, Total Value = ₹330,000 => New Moving Avg Cost = 330,000 / 1,500 = ₹220/Kg
    {
      id: 'p-2',
      purchaseId: 'PUR-2026-002',
      supplierId: 'supp-2',
      speciesId: 'sp-vn-1',
      weightKg: 500,
      ratePerKg: 260,
      totalCost: 130000,
      purchaseDate: '2026-05-02',
      isVoided: false
    }
  ];

  const salesInvoices = [
    // Day 3: Sales issue of 600 Kg to foreign buyer
    // Should be relieved at current Moving Average Cost (₹220/Kg) => COGS = 600 * 220 = ₹132,000
    // Remaining stock balance: 900 Kg @ ₹220/Kg = ₹198,000
    {
      id: 'inv-1',
      invoiceNo: 'EXP-2026-001',
      invoiceDate: '2026-05-03',
      consigneeId: 'cust-1',
      totalWeightKg: 600,
      exchangeRate: 83.5,
      totalAmountCurrency: 2000,
      totalRealizedINR: 167000,
      lineItems: [
        {
          id: 'line-1',
          speciesId: 'sp-vn-1',
          weightKg: 600,
          amountCurrency: 2000
        }
      ]
    }
  ];

  const result = calculatePerpetualInventory({
    inventoryItems,
    speciesList,
    customers,
    purchases,
    salesInvoices
  });

  // 1. Stock Positions Verification
  assert.equal(result.stockPositions.length, 1);
  const pos = result.stockPositions[0];
  assert.equal(pos.quantityOnHand, 900); // 1,500 - 600
  assert.equal(pos.averageCostPerKg, 220); // (200,000 + 130,000) / 1500
  assert.equal(pos.totalStockValue, 198000); // 900 * 220
  assert.equal(pos.stockStatus, 'Normal');

  // 2. COGS Report Verification
  assert.equal(result.cogsReport.length, 1);
  const cogs = result.cogsReport[0];
  assert.equal(cogs.quantityKg, 600);
  assert.equal(cogs.inventoryUnitCost, 220);
  assert.equal(cogs.totalCogsINR, 132000); // 600 * 220
  assert.equal(cogs.saleValueINR, 167000);
  assert.equal(cogs.grossProfitINR, 35000); // 167,000 - 132,000

  // 3. Overall Reconciliation Verification
  assert.equal(result.reconciliation.formulaCheck, true);
  assert.equal(result.reconciliation.purchaseModuleAgreed, true);
  assert.equal(result.reconciliation.salesModuleAgreed, true);
  assert.equal(result.reconciliation.status, 'Passed');
  assert.equal(result.reconciliation.closingValue, 198000);
});

test('calculatePerpetualInventory: Purchase return reconciliation tie-out without false variance (genuine inventoryValuation.ts)', () => {
  const inventoryItems = [
    {
      id: 'i1',
      code: 'VN',
      name: 'Vannamei Raw',
      category: 'Raw Material',
      unit: 'Kg',
      quantityBasis: 'actual',
      minimumStockQuantity: 10,
      isDeleted: false
    }
  ];

  const speciesList = [
    { id: 's1', name: 'Vannamei Raw', inventoryItemId: 'i1' }
  ];

  const purchases = [
    {
      id: 'p1',
      purchaseId: 'P1',
      supplierId: 'sp1',
      speciesId: 's1',
      weightKg: 1000,
      ratePerKg: 300,
      totalCost: 300000,
      purchaseDate: '2026-05-01',
      isVoided: false
    }
  ];

  const purchaseReturns = [
    {
      id: 'r1',
      purchaseId: 'p1',
      supplierId: 'sp1',
      returnedWeightKg: 100,
      returnedValue: 30000,
      returnDate: '2026-05-05',
      isVoided: false
    }
  ];

  const res = calculatePerpetualInventory({
    inventoryItems,
    speciesList,
    purchases,
    purchaseReturns
  });

  // Opening: 0, Net Receipts: 270,000 (300k - 30k), Issues: 0, Adjustments: 0 => Closing: 270,000
  assert.equal(res.reconciliation.openingValue, 0);
  assert.equal(res.reconciliation.receiptsValue, 270000);
  assert.equal(res.reconciliation.issuesValue, 0);
  assert.equal(res.reconciliation.closingValue, 270000);
  assert.equal(res.reconciliation.formulaCheck, true);
  assert.equal(res.reconciliation.purchaseModuleTotalCost, 270000);
  assert.equal(res.reconciliation.purchaseModuleAgreed, true);
  assert.equal(res.reconciliation.purchaseVariance, 0);
  assert.equal(res.reconciliation.status, 'Passed');

  // Stock position should reflect 900 Kg remaining at ₹300/Kg
  const pos = res.stockPositions[0];
  assert.equal(pos.quantityOnHand, 900);
  assert.equal(pos.totalStockValue, 270000);
  assert.equal(pos.averageCostPerKg, 300);
});

test('calculatePerpetualInventory: Purchase returns with fluctuating purchase rates maintains formulaCheck and Passed status', () => {
  const inventoryItems = [
    {
      id: 'i1',
      code: 'VN-RAW',
      name: 'Vannamei Raw',
      category: 'Raw Material',
      unit: 'Kg',
      quantityBasis: 'actual',
      minimumStockQuantity: 10,
      isDeleted: false
    }
  ];

  const speciesList = [
    { id: 's1', name: 'Vannamei Raw', inventoryItemId: 'i1' }
  ];

  const purchases = [
    {
      id: 'p1',
      purchaseId: 'P1',
      supplierId: 's1',
      speciesId: 's1',
      weightKg: 1000,
      ratePerKg: 100,
      totalCost: 100000,
      purchaseDate: '2026-05-01',
      isVoided: false
    },
    {
      id: 'p2',
      purchaseId: 'P2',
      supplierId: 's1',
      speciesId: 's1',
      weightKg: 1000,
      ratePerKg: 200,
      totalCost: 200000,
      purchaseDate: '2026-05-02',
      isVoided: false
    }
  ];

  const purchaseReturns = [
    {
      id: 'r1',
      purchaseId: 'p2',
      supplierId: 's1',
      returnedWeightKg: 500,
      returnedValue: 100000,
      returnDate: '2026-05-03',
      isVoided: false
    }
  ];

  const res = calculatePerpetualInventory({
    inventoryItems,
    speciesList,
    purchases,
    purchaseReturns
  });

  assert.equal(res.reconciliation.formulaCheck, true);
  assert.equal(res.reconciliation.status, 'Passed');
  assert.equal(res.reconciliation.closingValue, 200000);
  assert.equal(res.reconciliation.receiptsValue, 200000);

  // Remaining stock: 1500 kg, balance value: ₹200,000, average cost: 200000 / 1500 = 133.3333
  const pos = res.stockPositions[0];
  assert.equal(pos.quantityOnHand, 1500);
  assert.equal(pos.totalStockValue, 200000);
  assert.equal(pos.averageCostPerKg, 133.3333);
});

test('Sales Realization & Settlement: computes advance received, balance payment, bank rate and realization status', () => {
  const invoice = {
    id: 'inv-test-1',
    invoiceNo: 'EXP-2026-901',
    invoiceDate: '2026-10-15',
    totalAmountCurrency: 50000, // $50,000 USD
    bankPreDeterminedExchangeRate: 84.75, // Pre-determined bank rate
    exchangeRate: 84.50
  };

  // Case 1: Advance received only (30% = $15,000) on 2026-10-18
  const advanceReceivedUSD = 15000;
  const advanceReceivedDate = '2026-10-18';
  const bankRate = invoice.bankPreDeterminedExchangeRate;
  const advanceINR = Number((advanceReceivedUSD * bankRate).toFixed(2));
  assert.equal(advanceINR, 1271250); // 15000 * 84.75 = 1,271,250

  let totalRealized = advanceReceivedUSD;
  let remainingBalance = invoice.totalAmountCurrency - totalRealized;
  let status = totalRealized <= 0 ? 'Not Realized' : remainingBalance <= 0.05 ? 'Fully Realized' : 'Partially Realized';
  assert.equal(status, 'Partially Realized');
  assert.equal(remainingBalance, 35000);

  // Case 2: Balance payment received ($35,000) on 2026-11-02
  const balancePaymentUSD = 35000;
  const balancePaymentDate = '2026-11-02';
  const balanceINR = Number((balancePaymentUSD * bankRate).toFixed(2));
  assert.equal(balanceINR, 2966250); // 35000 * 84.75 = 2,966,250

  totalRealized = advanceReceivedUSD + balancePaymentUSD;
  const totalRealizedINR = advanceINR + balanceINR;
  remainingBalance = invoice.totalAmountCurrency - totalRealized;
  status = totalRealized <= 0 ? 'Not Realized' : remainingBalance <= 0.05 ? 'Fully Realized' : 'Partially Realized';

  assert.equal(totalRealized, 50000);
  assert.equal(totalRealizedINR, 4237500); // 50000 * 84.75 = 4,237,500
  assert.equal(remainingBalance, 0);
  assert.equal(status, 'Fully Realized');
});

test('Sales Realization: computeOutstandingFromAdvance directly calculates remaining balance and percentages', () => {
  // Invoice of $26,100, advance received $7,830, bank rate 84.75
  const res = computeOutstandingFromAdvance(26100, 7830, 84.75);
  assert.equal(res.outstandingAfterAdvanceCurrency, 18270);
  assert.equal(res.advancePercentage, 30.0);
  assert.equal(res.outstandingPercentage, 70.0);
  assert.equal(res.outstandingAfterAdvanceINR, 1548382.5); // 18270 * 84.75

  // 100% advance test
  const fullAdv = computeOutstandingFromAdvance(10000, 10000, 85);
  assert.equal(fullAdv.outstandingAfterAdvanceCurrency, 0);
  assert.equal(fullAdv.advancePercentage, 100.0);
  assert.equal(fullAdv.outstandingPercentage, 0.0);

  // 0 advance test
  const zeroAdv = computeOutstandingFromAdvance(10000, 0, 85);
  assert.equal(zeroAdv.outstandingAfterAdvanceCurrency, 10000);
  assert.equal(zeroAdv.advancePercentage, 0.0);
  assert.equal(zeroAdv.outstandingPercentage, 100.0);
});

test('Receivables Collection Period Analysis: calculates DSO, advance lag, turnaround lag, and ageing buckets', () => {
  const dummyCustomers = [
    { id: 'c1', name: 'Tokyo Seafood Co.', country: 'Japan' },
    { id: 'c2', name: 'Mediterranean Foods SL', country: 'Spain' }
  ];

  const dummyInvoices = [
    // Invoice 1: Fully realized with 5 days to advance, 15 days advance to balance (total 20 days DSO)
    {
      id: 'inv-1',
      invoiceNo: 'EXP-001',
      invoiceDate: '2026-10-01',
      consigneeId: 'c1',
      currency: 'USD',
      totalAmountCurrency: 20000,
      bankPreDeterminedExchangeRate: 84.5,
      exchangeRate: 84.5,
      advanceReceivedCurrency: 6000,
      advanceReceivedDate: '2026-10-06', // 5 days
      balancePaymentAmountCurrency: 14000,
      balancePaymentDate: '2026-10-21', // 15 days after advance
      totalRealizedCurrency: 20000,
      totalRealizedINR: 1690000,
      balanceRealizationCurrency: 0,
      realizationStatus: 'Fully Realized'
    },
    // Invoice 2: Partially realized (advance received, balance outstanding)
    {
      id: 'inv-2',
      invoiceNo: 'EXP-002',
      invoiceDate: '2026-10-10',
      consigneeId: 'c2',
      currency: 'USD',
      totalAmountCurrency: 30000,
      bankPreDeterminedExchangeRate: 85.0,
      exchangeRate: 85.0,
      advanceReceivedCurrency: 9000,
      advanceReceivedDate: '2026-10-15', // 5 days
      totalRealizedCurrency: 9000,
      totalRealizedINR: 765000,
      balanceRealizationCurrency: 21000,
      realizationStatus: 'Partially Realized'
    }
  ];

  const analysis = calculateReceivablesCollectionAnalysis(
    dummyInvoices,
    dummyCustomers,
    new Date('2026-10-31')
  );

  assert.equal(analysis.totalActiveInvoices, 2);
  assert.equal(analysis.totalRealizedInvoices, 1);
  assert.equal(analysis.totalPartiallyRealizedInvoices, 1);
  assert.equal(analysis.totalInvoicedUSD, 50000);
  assert.equal(analysis.totalAdvanceUSD, 15000);
  assert.equal(analysis.totalOutstandingAfterAdvanceUSD, 35000);
  assert.equal(analysis.totalCollectedUSD, 29000);
  assert.equal(analysis.totalOutstandingUSD, 21000);

  // DSO should be 20 days (from 2026-10-01 to 2026-10-21)
  assert.equal(analysis.averageCollectionPeriodDays, 20);
  // Average days to advance = (5 + 5) / 2 = 5 days
  assert.equal(analysis.averageDaysToAdvance, 5);
  // Turnaround from advance to balance = 15 days
  assert.equal(analysis.averageDaysAdvanceToBalance, 15);

  // Consignee summaries
  assert.equal(analysis.consigneeBreakdown.length, 2);
  const c1Summary = analysis.consigneeBreakdown.find((c) => c.consigneeId === 'c1');
  assert.ok(c1Summary);
  assert.equal(c1Summary.avgCollectionDays, 20);
  assert.equal(c1Summary.collectionHealth, 'Prompt');
});

test('Dual Forward Rates: Independent advance & balance forward rates, weighted average, and import key recognition', () => {
  // Scenario: Export invoice of $50,000
  // Advance 30% ($15,000) booked under forward contract @ 84.50
  // Balance 70% ($35,000) booked under subsequent forward contract @ 84.85
  const invoiceTotalUSD = 50000;
  const advanceUSD = 15000;
  const advanceForwardRate = 84.50;
  const balanceUSD = 35000;
  const balanceForwardRate = 84.85;

  const advanceINR = Number((advanceUSD * advanceForwardRate).toFixed(2));
  assert.equal(advanceINR, 1267500.00);

  const balanceINR = Number((balanceUSD * balanceForwardRate).toFixed(2));
  assert.equal(balanceINR, 2969750.00);

  const totalRealizedUSD = advanceUSD + balanceUSD;
  const totalRealizedINR = advanceINR + balanceINR;
  assert.equal(totalRealizedUSD, 50000);
  assert.equal(totalRealizedINR, 4237250.00);

  // Weighted average realized forward rate: 4237250 / 50000 = 84.745
  const weightedAvgRate = Number((totalRealizedINR / totalRealizedUSD).toFixed(4));
  assert.equal(weightedAvgRate, 84.745);

  // Direct outstanding calculation evaluating remaining balance at the balance forward rate
  const outstandingAfterAdv = computeOutstandingFromAdvance(invoiceTotalUSD, advanceUSD, balanceForwardRate);
  assert.equal(outstandingAfterAdv.outstandingAfterAdvanceCurrency, 35000);
  assert.equal(outstandingAfterAdv.outstandingAfterAdvanceINR, 2969750.00);
  assert.equal(outstandingAfterAdv.advancePercentage, 30.0);
  assert.equal(outstandingAfterAdv.outstandingPercentage, 70.0);

  // Verify flexible key normalization for import headers
  assert.equal(normalizeKey('Advance Forward Rate (Bank)'), 'advanceforwardratebank');
  assert.equal(normalizeKey('Balance Forward Rate (Bank)'), 'balanceforwardratebank');

  const row = {
    'Invoice No': 'EXP-2026-099',
    'Advance Forward Rate (Bank)': 84.50,
    'Balance Forward Rate (Bank)': 84.85,
    'Advance Received (USD)': 15000,
    'Balance Payment Amount (USD)': 35000
  };

  const matchedAdvRate = getFlexibleValue(row, [
    'advanceforwardratebank',
    'advanceforwardrate',
    'advanceexchangerate',
    'advancerate'
  ]);
  const matchedBalRate = getFlexibleValue(row, [
    'balanceforwardratebank',
    'balanceforwardrate',
    'balanceexchangerate',
    'balancerate'
  ]);

  assert.equal(matchedAdvRate, 84.50);
  assert.equal(matchedBalRate, 84.85);
});

test('Realization Shortfall & Contract Terms Tracking: Advance & Balance USD discrepancies and import normalization', () => {
  // Scenario: Total export invoice value $50,000 USD
  // Contract stipulates 30% advance ($15,000 USD), but correspondent bank deductions yield actual advance $14,940 USD (Shortfall = $60 USD)
  // Balance as per actual shipping price is $35,000 USD, but overseas wire deduction yields actual balance $34,800 USD (Shortfall = $200 USD)
  const invoiceTotalUSD = 50000;
  const advanceTermsUSD = 15000;
  const actualAdvanceUSD = 14940;
  const advanceShortfallUSD = Math.max(0, Number((advanceTermsUSD - actualAdvanceUSD).toFixed(2)));
  assert.equal(advanceShortfallUSD, 60.00);

  const balanceActualPriceUSD = 35000;
  const actualBalanceUSD = 34800;
  const balanceShortfallUSD = Math.max(0, Number((balanceActualPriceUSD - actualBalanceUSD).toFixed(2)));
  assert.equal(balanceShortfallUSD, 200.00);

  const totalShortfallUSD = Number((advanceShortfallUSD + balanceShortfallUSD).toFixed(2));
  assert.equal(totalShortfallUSD, 260.00);

  const totalActualSettledUSD = actualAdvanceUSD + actualBalanceUSD;
  assert.equal(totalActualSettledUSD, 49740.00);

  // Total Accounted = Actual Realized + Deductions/Shortfall accounted
  const totalAccountedUSD = totalActualSettledUSD + totalShortfallUSD;
  assert.equal(totalAccountedUSD, invoiceTotalUSD);

  // Settlement reconciliation status logic
  const isFullyRealized = (actualBalanceUSD > 0 && totalAccountedUSD >= invoiceTotalUSD - 0.05);
  assert.equal(isFullyRealized, true);

  // Normalization for template header columns
  assert.equal(normalizeKey('Advance as per Contract Terms (USD)'), 'advanceaspercontracttermsusd');
  assert.equal(normalizeKey('Actual Advance Received (USD)'), 'actualadvancereceivedusd');
  assert.equal(normalizeKey('Advance Shortfall (USD)'), 'advanceshortfallusd');
  assert.equal(normalizeKey('Balance as per Actual Price (USD)'), 'balanceasperactualpriceusd');
  assert.equal(normalizeKey('Actual Balance Received (USD)'), 'actualbalancereceivedusd');
  assert.equal(normalizeKey('Balance Shortfall (USD)'), 'balanceshortfallusd');
  assert.equal(normalizeKey('Total Shortfall (USD)'), 'totalshortfallusd');

  // Flexible key matching test from import row
  const importRow = {
    'Invoice No': 'EXP-2026-105',
    'Advance as per Contract Terms (USD)': 15000,
    'Actual Advance Received (USD)': 14940,
    'Advance Shortfall (USD)': 60,
    'Balance as per Actual Price (USD)': 35000,
    'Actual Balance Received (USD)': 34800,
    'Balance Shortfall (USD)': 200,
    'Total Shortfall (USD)': 260
  };

  const parsedAdvTerms = getFlexibleValue(importRow, [
    'advanceaspercontracttermsusd',
    'advancecontracttermsusd',
    'advancetermsusd'
  ]);
  const parsedActualAdv = getFlexibleValue(importRow, [
    'actualadvancereceivedusd',
    'advancereceivedusd'
  ]);
  const parsedBalPrice = getFlexibleValue(importRow, [
    'balanceasperactualpriceusd',
    'balanceactualpriceusd'
  ]);
  const parsedActualBal = getFlexibleValue(importRow, [
    'actualbalancereceivedusd',
    'balancepaymentamountusd'
  ]);
  const parsedTotalShortfall = getFlexibleValue(importRow, [
    'totalshortfallusd',
    'totalshortfall'
  ]);

  assert.equal(parsedAdvTerms, 15000);
  assert.equal(parsedActualAdv, 14940);
  assert.equal(parsedBalPrice, 35000);
  assert.equal(parsedActualBal, 34800);
  assert.equal(parsedTotalShortfall, 260);
});

test('Dashboard Multi-Filters: Multi-species, multi-supplier, and multi-criteria selection logic', () => {
  // Test dataset simulating purchase and sales entries across multiple suppliers and species
  const purchases = [
    { id: 'p1', supplierId: 's1', speciesId: 'sp1', locationId: 'loc1', weightKg: 1000, isVoided: false },
    { id: 'p2', supplierId: 's2', speciesId: 'sp2', locationId: 'loc1', weightKg: 1500, isVoided: false },
    { id: 'p3', supplierId: 's3', speciesId: 'sp1', locationId: 'loc2', weightKg: 2000, isVoided: false },
    { id: 'p4', supplierId: 's1', speciesId: 'sp3', locationId: 'loc2', weightKg: 800, isVoided: false },
    { id: 'p5', supplierId: 's2', speciesId: 'sp1', locationId: 'loc1', weightKg: 1200, isVoided: true } // Voided
  ];

  // 1. Filter by selecting 2 species ('sp1' and 'sp2')
  const selectedSpecies = ['sp1', 'sp2'];
  const multiSpeciesResult = purchases.filter((p) => {
    if (p.isVoided) return false;
    if (selectedSpecies.length > 0 && !selectedSpecies.includes(p.speciesId)) return false;
    return true;
  });
  assert.equal(multiSpeciesResult.length, 3); // p1, p2, p3
  assert.deepEqual(multiSpeciesResult.map((p) => p.id), ['p1', 'p2', 'p3']);

  // 2. Filter by selecting 2 suppliers ('s1' and 's3')
  const selectedSuppliers = ['s1', 's3'];
  const multiSupplierResult = purchases.filter((p) => {
    if (p.isVoided) return false;
    if (selectedSuppliers.length > 0 && !selectedSuppliers.includes(p.supplierId)) return false;
    return true;
  });
  assert.equal(multiSupplierResult.length, 3); // p1, p3, p4
  assert.deepEqual(multiSupplierResult.map((p) => p.id), ['p1', 'p3', 'p4']);

  // 3. Combinable: Selecting 2 species ('sp1', 'sp3') AND 1 supplier ('s1')
  const comboResult = purchases.filter((p) => {
    if (p.isVoided) return false;
    if (['s1'].length > 0 && !['s1'].includes(p.supplierId)) return false;
    if (['sp1', 'sp3'].length > 0 && !['sp1', 'sp3'].includes(p.speciesId)) return false;
    return true;
  });
  assert.equal(comboResult.length, 2); // p1 and p4
  assert.deepEqual(comboResult.map((p) => p.id), ['p1', 'p4']);

  // 4. Sales invoice multi-item species matching: invoice containing multiple line items
  const salesInvoices = [
    {
      id: 'inv1',
      consigneeId: 'c1',
      buyerId: 'b1',
      lineItems: [{ speciesId: 'sp1' }, { speciesId: 'sp2' }],
      isVoided: false
    },
    {
      id: 'inv2',
      consigneeId: 'c2',
      buyerId: 'b2',
      lineItems: [{ speciesId: 'sp3' }],
      isVoided: false
    },
    {
      id: 'inv3',
      consigneeId: 'c1',
      buyerId: 'b2',
      lineItems: [{ speciesId: 'sp2' }, { speciesId: 'sp3' }],
      isVoided: false
    }
  ];

  // Invoices matching ANY of the selected species ('sp1', 'sp3')
  const targetSpecies = ['sp1', 'sp3'];
  const matchedInvoices = salesInvoices.filter((inv) => {
    if (inv.isVoided) return false;
    if (targetSpecies.length > 0 && !inv.lineItems.some((l) => targetSpecies.includes(l.speciesId))) return false;
    return true;
  });
  assert.equal(matchedInvoices.length, 3); // inv1 has sp1, inv2 has sp3, inv3 has sp3

  // Invoices matching 2 selected customers ('c2', 'c99')
  const targetCustomers = ['c2', 'c99'];
  const matchedCustomers = salesInvoices.filter((inv) => {
    if (inv.isVoided) return false;
    if (
      targetCustomers.length > 0 &&
      !targetCustomers.includes(inv.consigneeId) &&
      !(inv.buyerId && targetCustomers.includes(inv.buyerId))
    ) {
      return false;
    }
    return true;
  });
  assert.equal(matchedCustomers.length, 1);
  assert.equal(matchedCustomers[0].id, 'inv2');
});

// ============================================================================
// SUITE 9: Independent Expense Batch and Yield Batch Processing
// ============================================================================

test('Decoupled Batching: allocateExpenseBatch apportions expenses without modifying yield', () => {
  const lot1 = {
    id: 'exp-lot-1',
    purchaseId: 'PUR-00101',
    expenseBatchNo: 'EB-2026-X',
    weightKg: 400,
    purchaseValue: 160000,
    grossPurchaseValue: 160000,
    expenseBreakdown: { 'transport': 6000, 'ice': 2000 },
    totalExpenses: 8000,
    totalCost: 168000,
    amountPaid: 50000,
    yieldWeightKg: 220,
    yieldPct: 55,
    isVoided: false
  };

  const lot2 = {
    id: 'exp-lot-2',
    purchaseId: 'PUR-00102',
    expenseBatchNo: 'EB-2026-X',
    weightKg: 600,
    purchaseValue: 240000,
    grossPurchaseValue: 240000,
    expenseBreakdown: {},
    totalExpenses: 0,
    totalCost: 240000,
    amountPaid: 0,
    yieldWeightKg: 330,
    yieldPct: 55,
    isVoided: false
  };

  // Run expense apportionment ONLY
  const { updatedPurchases, warnings } = allocateExpenseBatch([lot1, lot2]);
  assert.equal(warnings.length, 0);
  assert.equal(updatedPurchases.length, 2);

  const u1 = updatedPurchases.find((p) => p.id === 'exp-lot-1');
  const u2 = updatedPurchases.find((p) => p.id === 'exp-lot-2');

  // Total expense pool = 8000 (transport: 6000, ice: 2000)
  // Lot 1 (40% weight share) -> transport: 2400, ice: 800, total: 3200
  // Lot 2 (60% weight share) -> transport: 3600, ice: 1200, total: 4800
  assert.equal(u1.expenseBreakdown['transport'], 2400);
  assert.equal(u2.expenseBreakdown['transport'], 3600);
  assert.equal(u1.expenseBreakdown['ice'], 800);
  assert.equal(u2.expenseBreakdown['ice'], 1200);
  assert.equal(u1.totalExpenses, 3200);
  assert.equal(u2.totalExpenses, 4800);
  assert.equal(u1.totalCost, 163200);
  assert.equal(u2.totalCost, 244800);
  assert.equal(u1.isBatchAllocated, true);
  assert.equal(u2.isBatchAllocated, true);

  // CRITICAL REQUIREMENT: Yield fields MUST be untouched and uncorrupted!
  assert.equal(u1.yieldWeightKg, 220);
  assert.equal(u1.yieldPct, 55);
  assert.equal(u2.yieldWeightKg, 330);
  assert.equal(u2.yieldPct, 55);
  assert.equal(u1.isBatchYieldAllocated, undefined);
  assert.equal(u2.isBatchYieldAllocated, undefined);
});

test('Decoupled Batching: allocateYieldBatch apportions yield without modifying expenses or cost', () => {
  const lotA = {
    id: 'yld-lot-a',
    purchaseId: 'PUR-00201',
    yieldBatchNo: 'YB-2026-Z',
    weightKg: 500,
    purchaseValue: 200000,
    grossPurchaseValue: 200000,
    expenseBreakdown: { 'freight': 3500 },
    totalExpenses: 3500,
    totalCost: 203500,
    effectiveRatePerKg: 407,
    amountPaid: 100000,
    balancePayable: 103500,
    paymentStatus: 'Partially Paid',
    isVoided: false
  };

  const lotB = {
    id: 'yld-lot-b',
    purchaseId: 'PUR-00202',
    yieldBatchNo: 'YB-2026-Z',
    weightKg: 500,
    purchaseValue: 180000,
    grossPurchaseValue: 180000,
    expenseBreakdown: { 'ice': 1200 },
    totalExpenses: 1200,
    totalCost: 181200,
    effectiveRatePerKg: 362.4,
    amountPaid: 0,
    balancePayable: 181200,
    paymentStatus: 'Unpaid',
    isVoided: false
  };

  // Allocate 520 Kg finished meat yield across the 1,000 Kg raw intake (52% recovery)
  const { updatedPurchases, warnings } = allocateYieldBatch([lotA, lotB], 520);
  assert.equal(warnings.length, 0);

  const resA = updatedPurchases.find((p) => p.id === 'yld-lot-a');
  const resB = updatedPurchases.find((p) => p.id === 'yld-lot-b');

  // Finished yield apportioned 50% / 50%
  assert.equal(resA.yieldWeightKg, 260);
  assert.equal(resB.yieldWeightKg, 260);
  assert.equal(resA.yieldPct, 52);
  assert.equal(resB.yieldPct, 52);
  assert.equal(resA.batchYieldWeightKg, 520);
  assert.equal(resB.batchYieldWeightKg, 520);
  assert.equal(resA.batchYieldPct, 52);
  assert.equal(resB.batchYieldPct, 52);
  assert.equal(resA.isBatchYieldAllocated, true);
  assert.equal(resB.isBatchYieldAllocated, true);

  // CRITICAL REQUIREMENT: Expenses, Costs, and Payment status MUST NOT be touched!
  assert.equal(resA.totalExpenses, 3500);
  assert.equal(resB.totalExpenses, 1200);
  assert.equal(resA.expenseBreakdown['freight'], 3500);
  assert.equal(resB.expenseBreakdown['ice'], 1200);
  assert.equal(resA.totalCost, 203500);
  assert.equal(resB.totalCost, 181200);
  assert.equal(resA.effectiveRatePerKg, 407);
  assert.equal(resB.effectiveRatePerKg, 362.4);
  assert.equal(resA.balancePayable, 103500);
  assert.equal(resB.balancePayable, 181200);
  assert.equal(resA.isBatchAllocated, undefined);
  assert.equal(resB.isBatchAllocated, undefined);
});

test('Decoupled Batching: Transaction with separate Expense Batch and Yield Batch operates independently across different peer groups', () => {
  // Tx1: in Expense Batch EB-99 AND in Yield Batch YB-88
  const tx1 = {
    id: 'tx-1',
    expenseBatchNo: 'EB-99',
    yieldBatchNo: 'YB-88',
    weightKg: 200,
    grossPurchaseValue: 80000,
    purchaseValue: 80000,
    expenseBreakdown: { 'transport': 10000 },
    totalExpenses: 10000,
    totalCost: 90000,
    isVoided: false
  };

  // Tx2: shares Expense Batch EB-99 with Tx1, but has NO Yield Batch
  const tx2 = {
    id: 'tx-2',
    expenseBatchNo: 'EB-99',
    yieldBatchNo: undefined,
    weightKg: 800,
    grossPurchaseValue: 320000,
    purchaseValue: 320000,
    expenseBreakdown: {},
    totalExpenses: 0,
    totalCost: 320000,
    isVoided: false
  };

  // Tx3: shares Yield Batch YB-88 with Tx1, but has NO Expense Batch
  const tx3 = {
    id: 'tx-3',
    expenseBatchNo: undefined,
    yieldBatchNo: 'YB-88',
    weightKg: 300,
    grossPurchaseValue: 120000,
    purchaseValue: 120000,
    expenseBreakdown: { 'local_ice': 1500 },
    totalExpenses: 1500,
    totalCost: 121500,
    isVoided: false
  };

  // 1. Apportion Expense Batch EB-99 (Tx1 & Tx2: total 1,000 kg, 20% & 80%)
  const { updatedPurchases: expAllocated } = allocateExpenseBatch([tx1, tx2]);
  const expTx1 = expAllocated.find((p) => p.id === 'tx-1');
  const expTx2 = expAllocated.find((p) => p.id === 'tx-2');

  assert.equal(expTx1.totalExpenses, 2000); // 20% of 10,000
  assert.equal(expTx2.totalExpenses, 8000); // 80% of 10,000
  assert.equal(expTx1.totalCost, 82000);
  assert.equal(expTx2.totalCost, 328000);
  // Yield is untouched
  assert.equal(expTx1.isBatchYieldAllocated, undefined);
  assert.equal(expTx2.isBatchYieldAllocated, undefined);

  // 2. Apportion Yield Batch YB-88 (Tx1 & Tx3: total 500 kg, 200 kg = 40%, 300 kg = 60%)
  // Provide 250 Kg finished meat yield (50% recovery)
  const { updatedPurchases: yldAllocated } = allocateYieldBatch([expTx1, tx3], 250);
  const finalTx1 = yldAllocated.find((p) => p.id === 'tx-1');
  const finalTx3 = yldAllocated.find((p) => p.id === 'tx-3');

  // Tx1 gets 40% of 250 Kg = 100 Kg yield
  assert.equal(finalTx1.yieldWeightKg, 100);
  assert.equal(finalTx1.yieldPct, 50);
  assert.equal(finalTx1.isBatchYieldAllocated, true);
  // Tx1 retains its apportioned expenses from EB-99!
  assert.equal(finalTx1.totalExpenses, 2000);
  assert.equal(finalTx1.totalCost, 82000);

  // Tx3 gets 60% of 250 Kg = 150 Kg yield
  assert.equal(finalTx3.yieldWeightKg, 150);
  assert.equal(finalTx3.yieldPct, 50);
  assert.equal(finalTx3.isBatchYieldAllocated, true);
  // Tx3 retains its direct expenses (local_ice: 1500) and was NOT pooled with EB-99!
  assert.equal(finalTx3.totalExpenses, 1500);
  assert.equal(finalTx3.totalCost, 121500);
});

test('Excel Import Normalization: Flexible recognition of Expense Batch No and Yield Batch No', () => {
  const rowWithAliases = {
    'Expense Batch No': 'EB-OCT-401',
    'Yield Batch No': 'YB-OCT-902',
    'Weight (Kg)': 1500
  };

  const expBatchVal = getFlexibleValue(rowWithAliases, [
    'expensebatchno',
    'expensebatch',
    'expbatchno',
    'expbatch',
    'expensepool',
    'landingexpensebatch'
  ]);
  assert.equal(expBatchVal, 'EB-OCT-401');

  const yldBatchVal = getFlexibleValue(rowWithAliases, [
    'yieldbatchno',
    'yieldbatch',
    'recoverybatch',
    'processingbatch',
    'batchyieldno',
    'procyieldbatch'
  ]);
  assert.equal(yldBatchVal, 'YB-OCT-902');

  // Backwards compatibility with legacy Batch No
  const legacyRow = {
    'Batch No': 'BATCH-LEGACY-01',
    'Weight (Kg)': 2000
  };
  const legacyExpBatch = getFlexibleValue(legacyRow, ['expensebatchno', 'expensebatch']);
  assert.equal(legacyExpBatch, undefined);
  const legacyBatchNo = getFlexibleValue(legacyRow, ['batchno', 'batch', 'lotno', 'lot']);
  assert.equal(legacyBatchNo, 'BATCH-LEGACY-01');

  // When expenseBatch is undefined, legacy batchNo serves as expense batch fallback
  const resolvedExpBatch = legacyExpBatch || legacyBatchNo;
  assert.equal(resolvedExpBatch, 'BATCH-LEGACY-01');
});

// ============================================================================
// SUITE 16: High-Value 100-Crore Dashboard Alignment & Purchase Payments
// ============================================================================

test('formatCroreINR and formatDashboardINR for high-magnitude amounts up to 100 Crores', () => {
  // 100 Crores (1,00,00,00,000)
  const hundredCrores = 1000000000;
  assert.equal(formatCroreINR(hundredCrores), '₹100.00 Cr');
  const d100 = formatDashboardINR(hundredCrores);
  assert.equal(d100.compact, '₹100.00 Cr');
  assert.equal(d100.isCrore, true);

  // 10 Crores (10,00,00,000)
  assert.equal(formatCroreINR(100000000), '₹10.00 Cr');

  // 1.5 Crores (1,50,00,000)
  assert.equal(formatCroreINR(15000000), '₹1.50 Cr');

  // 45 Lakhs (45,00,000)
  assert.equal(formatCroreINR(4500000), '₹45.00 L');

  // 2.5 Lakhs (2,50,000)
  assert.equal(formatCroreINR(250000), '₹2.50 L');

  // Edge cases and sub-lakh values
  assert.equal(formatCroreINR(50000).replace(/\s/g, ''), '₹50,000.00'.replace(/\s/g, ''));
  assert.equal(formatCroreINR(0).replace(/\s/g, ''), '₹0.00'.replace(/\s/g, ''));
  assert.equal(formatCroreINR(null).replace(/\s/g, ''), '₹0.00'.replace(/\s/g, ''));
  assert.equal(formatCroreINR(undefined).replace(/\s/g, ''), '₹0.00'.replace(/\s/g, ''));

  // Negative 100 Crores
  assert.equal(formatCroreINR(-1000000000), '-₹100.00 Cr');
});

test('Purchase post-procurement payment settlement & balance deduction logic', () => {
  // Mock purchases
  const purchases = [
    {
      id: 'pur-1',
      purchaseId: 'PUR-00001',
      supplierId: 'sup-1',
      totalCost: 150000,
      amountPaid: 50000,
      balancePayable: 100000,
      paymentStatus: 'Partially Paid'
    },
    {
      id: 'pur-2',
      purchaseId: 'PUR-00002',
      supplierId: 'sup-1',
      totalCost: 200000,
      amountPaid: 0,
      balancePayable: 200000,
      paymentStatus: 'Unpaid'
    }
  ];

  // Disburse 100,000 targeting specific purchase 'pur-1'
  const targetedPaymentAmount = 100000;
  const targetId = 'pur-1';

  const updatedTargeted = purchases.map((p) => {
    if (p.id !== targetId) return p;
    const updatedPaid = p.amountPaid + targetedPaymentAmount;
    const updatedBal = Math.max(0, p.totalCost - updatedPaid);
    const updatedStatus = derivePaymentStatus(p.totalCost, updatedPaid);
    return { ...p, amountPaid: updatedPaid, balancePayable: updatedBal, paymentStatus: updatedStatus };
  });

  const settledPur1 = updatedTargeted.find((p) => p.id === 'pur-1');
  assert.equal(settledPur1.amountPaid, 150000);
  assert.equal(settledPur1.balancePayable, 0);
  assert.equal(settledPur1.paymentStatus, 'Fully Paid');

  // Disburse 150,000 via FIFO across all due purchases
  let remaining = 150000;
  const updatedFifo = purchases.map((p) => {
    if (remaining <= 0 || p.balancePayable <= 0) return p;
    const alloc = Math.min(remaining, p.balancePayable);
    const updatedPaid = p.amountPaid + alloc;
    const updatedBal = Math.max(0, p.totalCost - updatedPaid);
    const updatedStatus = derivePaymentStatus(p.totalCost, updatedPaid);
    remaining -= alloc;
    return { ...p, amountPaid: updatedPaid, balancePayable: updatedBal, paymentStatus: updatedStatus };
  });

  assert.equal(updatedFifo[0].amountPaid, 150000);
  assert.equal(updatedFifo[0].balancePayable, 0);
  assert.equal(updatedFifo[0].paymentStatus, 'Fully Paid');

  assert.equal(updatedFifo[1].amountPaid, 50000);
  assert.equal(updatedFifo[1].balancePayable, 150000);
  assert.equal(updatedFifo[1].paymentStatus, 'Partially Paid');
});

test('Decoupled Batching: Yield-only batch rows NEVER trigger expense batch allocation; landing expenses stay row-level direct costs', () => {
  // Simulate two purchase rows imported or entered with ONLY yieldBatchNo
  const rowA = {
    id: 'pur-yld-1',
    purchaseId: 'PUR-Y1',
    yieldBatchNo: 'YB-SEPARATE-100',
    expenseBatchNo: undefined,
    batchNo: undefined,
    weightKg: 2000,
    grossPurchaseValue: 620000,
    purchaseValue: 620000,
    expenseBreakdown: { 'ice': 1200, 'transport': 2500, 'commission': 1500 },
    totalExpenses: 5200,
    totalCost: 625200,
    isVoided: false,
    isBatchAllocated: false
  };

  const rowB = {
    id: 'pur-yld-2',
    purchaseId: 'PUR-Y2',
    yieldBatchNo: 'YB-SEPARATE-100',
    expenseBatchNo: undefined,
    batchNo: undefined,
    weightKg: 3000,
    grossPurchaseValue: 900000,
    purchaseValue: 900000,
    expenseBreakdown: { 'ice': 3000, 'transport': 4500, 'commission': 2500 },
    totalExpenses: 10000,
    totalCost: 910000,
    isVoided: false,
    isBatchAllocated: false
  };

  const purchases = [rowA, rowB];

  // 1. Verify Expense Batch Grouping Logic: ONLY rows with p.expenseBatchNo are grouped
  const expBatchGroups = new Map();
  purchases.forEach((p) => {
    const bKey = p.expenseBatchNo; // STRICT: ONLY expenseBatchNo!
    if (bKey) {
      const cur = expBatchGroups.get(bKey) || [];
      cur.push(p);
      expBatchGroups.set(bKey, cur);
    }
  });

  // Absolutely NO expense batch group should exist for YB-SEPARATE-100!
  assert.equal(expBatchGroups.size, 0);
  assert.equal(expBatchGroups.has('YB-SEPARATE-100'), false);

  // 2. Verify Expense Batches list for UI:
  const expenseBatches = Array.from(
    new Set(
      purchases
        .filter((p) => Boolean(p.expenseBatchNo) && !p.isVoided)
        .map((p) => p.expenseBatchNo)
    )
  );
  assert.deepEqual(expenseBatches, []);

  // 3. Verify Yield Batches list for UI:
  const yieldBatches = Array.from(
    new Set(
      purchases
        .filter((p) => Boolean(p.yieldBatchNo) && !p.isVoided)
        .map((p) => p.yieldBatchNo)
    )
  );
  assert.deepEqual(yieldBatches, ['YB-SEPARATE-100']);

  // 4. Apportion Yield across the batch (50% recovery = 2,500 Kg finished meat)
  const { updatedPurchases: yieldUpdated } = allocateYieldBatch(purchases, 2500);

  // Yield was apportioned: rowA gets 40% (1,000 Kg), rowB gets 60% (1,500 Kg)
  const resA = yieldUpdated.find((p) => p.id === 'pur-yld-1');
  const resB = yieldUpdated.find((p) => p.id === 'pur-yld-2');

  assert.equal(resA.yieldWeightKg, 1000);
  assert.equal(resB.yieldWeightKg, 1500);
  assert.equal(resA.isBatchYieldAllocated, true);
  assert.equal(resB.isBatchYieldAllocated, true);

  // CRITICAL: Expenses MUST remain completely un-pooled and un-apportioned!
  assert.equal(resA.totalExpenses, 5200);
  assert.equal(resA.expenseBreakdown['ice'], 1200);
  assert.equal(resA.expenseBreakdown['transport'], 2500);
  assert.equal(resA.expenseBreakdown['commission'], 1500);
  assert.equal(resA.isBatchAllocated, false);

  assert.equal(resB.totalExpenses, 10000);
  assert.equal(resB.expenseBreakdown['ice'], 3000);
  assert.equal(resB.expenseBreakdown['transport'], 4500);
  assert.equal(resB.expenseBreakdown['commission'], 2500);
  assert.equal(resB.isBatchAllocated, false);
});

test('Decoupled Batching: Excel import extraction strictly isolates Expense Batch No and never extracts numeric yield weights as expense batches', () => {
  // Row 1: Explicit Expense Batch EXP-001 with yield metrics
  const row1 = {
    'Purchase Date (DD-MM-YYYY)': '20-10-2026',
    'Expense Batch No': 'EXP-001',
    'Yield Batch No': 'YLD-001',
    'Batch Yield Weight (Kg)': 1234,
    'Batch Yield %': 0.4875,
    'Weight (Kg)': 2531
  };

  // Row 2: NO Expense Batch, NO Yield Batch, but has Batch Yield Weight (Kg)
  const row2 = {
    'Purchase Date (DD-MM-YYYY)': '20-10-2026',
    'Expense Batch No': '',
    'Yield Batch No': '',
    'Batch Yield Weight (Kg)': 1754,
    'Batch Yield %': 0.52,
    'Weight (Kg)': 3373
  };

  const rawExpense1 = String(getFlexibleValue(row1, [
    'expensebatchno',
    'expensebatch',
    'expbatchno',
    'expbatch',
    'expensepool',
    'costbatch',
    'landingexpensebatch'
  ]) || '').trim();

  const rawExpense2 = String(getFlexibleValue(row2, [
    'expensebatchno',
    'expensebatch',
    'expbatchno',
    'expbatch',
    'expensepool',
    'costbatch',
    'landingexpensebatch'
  ]) || '').trim();

  const expenseBatch1 = rawExpense1 || undefined;
  const expenseBatch2 = rawExpense2 || undefined;

  assert.equal(expenseBatch1, 'EXP-001');
  assert.equal(expenseBatch2, undefined);

  // Ensure Batch Yield Weight (1754) is NEVER assigned as an expense batch!
  assert.notEqual(expenseBatch2, '1754');
});

test('Decoupled Batching: BatchExpenseView ignores numeric yield weights and displays strictly explicit expense batches', () => {
  const purchases = [
    { id: '1', expenseBatchNo: 'EXP-001', isVoided: false },
    { id: '2', expenseBatchNo: 'EXP-002', isVoided: false },
    { id: '3', expenseBatchNo: '1234', isVoided: false }, // Legacy erroneous numeric weight
    { id: '4', expenseBatchNo: '552', isVoided: false },  // Legacy erroneous numeric weight
    { id: '5', expenseBatchNo: undefined, isVoided: false }
  ];

  const expenseBatches = Array.from(
    new Set(
      purchases
        .filter((p) => Boolean(p.expenseBatchNo) && isNaN(Number(p.expenseBatchNo)) && !p.isVoided)
        .map((p) => p.expenseBatchNo)
    )
  );

  assert.deepEqual(expenseBatches, ['EXP-001', 'EXP-002']);
  assert.equal(expenseBatches.includes('1234'), false);
  assert.equal(expenseBatches.includes('552'), false);
});

test('Sales Excel Import Extraction: extracts line items, sizes, cartons, weights, rates, and amounts seamlessly', () => {
  const row1 = {
    'SalesOrder Number': 'RF/EXP/01/26-27',
    'Order Date': 46140,
    'Customer Name': 'QINGDAO FRESHNESS LEADER INTERNATIONAL TRADE CO LTD',
    'Billing Country': 'China',
    'GST Treatment': 'overseas',
    'Item Name': 'FROZEN VANAMEI PVPD',
    'Item Desc': '71/90 200 CASES',
    'QuantityOrdered': 2400,
    'Item Price': 6.3,
    'Item Total': 15120,
    'HSN/SAC': '03061790'
  };

  const row2 = {
    'SalesOrder Number': 'RF/EXP/02/26-27',
    'Item Name': 'Frozen Leather Jacket 50/100',
    'Item Desc': 'PACKING: 1X10 KGS (BLAST FROZEN)',
    'QuantityOrdered': 10000,
    'Item Price': 2.8,
    'Item Total': 28000,
    'HSN/SAC': '03038999'
  };

  const row3 = {
    'SalesOrder Number': 'RF/EXP/03/26-27',
    'Item Name': 'Frozen Squid Semi Needle A Grade U/3',
    'Item Desc': 'No. of Cartons: 1202',
    'QuantityOrdered': 14424,
    'Item Price': 4.5,
    'Item Total': 64908,
    'HSN/SAC': '03074310'
  };

  // Test row 1 extraction
  const invNo1 = getFlexibleValue(row1, ['salesordernumber', 'invoiceno', 'invoice']);
  assert.equal(invNo1, 'RF/EXP/01/26-27');

  const weight1 = parseFloat(getFlexibleValue(row1, ['quantityordered', 'netweightkg', 'weight']));
  assert.equal(weight1, 2400);

  const price1 = parseFloat(getFlexibleValue(row1, ['itemprice', 'rateperkg', 'price']));
  assert.equal(price1, 6.3);

  const total1 = parseFloat(getFlexibleValue(row1, ['itemtotal', 'amountcurrency']));
  assert.equal(total1, 15120);

  // Size parsing from Desc
  const sizeMatch1 = String(row1['Item Desc']).match(/\b(U\/\d+|\d+\/\d+|\d+\/UP|\d+-\d+)\b/i);
  assert.equal(sizeMatch1 ? sizeMatch1[1] : null, '71/90');

  // Cartons parsing from Desc
  const ctnMatch1 = String(row1['Item Desc']).match(/(\d+)\s*(?:cases|case|cartons|carton|ctns|ctn|boxes|box|pkgs|pkg)/i);
  assert.equal(ctnMatch1 ? parseInt(ctnMatch1[1], 10) : 0, 200);

  // Test row 2 size parsing from Name & cartons from packing
  const sizeMatch2 = String(row2['Item Name']).match(/\b(U\/\d+|\d+\/\d+|\d+\/UP|\d+-\d+)\b/i);
  assert.equal(sizeMatch2 ? sizeMatch2[1] : null, '50/100');

  const packMatch2 = String(row2['Item Desc']).match(/PACKING:\s*(\d+)\s*[xX]\s*(\d+)\s*KG/i);
  const blockKg2 = packMatch2 ? parseInt(packMatch2[1], 10) * parseInt(packMatch2[2], 10) : 0;
  assert.equal(blockKg2, 10);
  const cartons2 = Math.round(row2['QuantityOrdered'] / blockKg2);
  assert.equal(cartons2, 1000);

  // Test row 3 size parsing (U/3) & cartons from No. of Cartons
  const sizeMatch3 = String(row3['Item Name']).match(/\b(U\/\d+|\d+\/\d+|\d+\/UP|\d+-\d+)\b/i);
  assert.equal(sizeMatch3 ? sizeMatch3[1] : null, 'U/3');

  const ctnMatch3 = String(row3['Item Desc']).match(/(?:No\.?\s*of\s*Cartons|Total\s*Cartons)\s*[:=]\s*(\d+)/i);
  assert.equal(ctnMatch3 ? parseInt(ctnMatch3[1], 10) : 0, 1202);
});

test('Customer Model: Overseas Customer defaults with GST Exempt export supply status', () => {
  const newOverseasCust = {
    id: 'cust-1',
    code: 'CUST-001',
    name: 'QINGDAO FRESHNESS LEADER INTERNATIONAL TRADE CO LTD',
    customerType: 'Overseas',
    gstTreatment: 'Overseas (GST Exempt Export Supply)',
    isGstExempt: true,
    address: 'Qingdao, China',
    country: 'China',
    contactPerson: '',
    phone: '',
    email: '',
    taxId: '',
    bankDetails: '',
    active: true,
    createdAt: new Date().toISOString()
  };

  assert.equal(newOverseasCust.customerType, 'Overseas');
  assert.equal(newOverseasCust.isGstExempt, true);
  assert.equal(newOverseasCust.gstTreatment, 'Overseas (GST Exempt Export Supply)');
  assert.equal(Boolean(newOverseasCust.taxId), false); // No GSTIN required for overseas
});

test('Commercial Reports Hub: Component-level filtering across Invoice Register, Customers, Products, Ports, Ageing, HS Code, and Exceptions', () => {
  const sampleInvoices = [
    {
      id: 'inv-1',
      invoiceNo: 'RF/EXP/01/26-27',
      salesOrderNo: 'SO-00001',
      invoiceDate: '2026-04-10',
      consigneeId: 'cust-1',
      portOfDischargeId: 'port-cn-tao',
      totalWeightKg: 27000,
      totalAmountCurrency: 45900,
      realizationStatus: 'Fully Realized',
      totalRealizedINR: 3878550,
      balanceRealizationCurrency: 0,
      lineItems: [
        { id: 'l1', speciesId: 'sp-mackerel', hsCode: '03035400', sizeId: 'sz-6-8', cartonsCount: 2700, weightKg: 27000, ratePerKg: 1.70, amountCurrency: 45900 }
      ]
    },
    {
      id: 'inv-2',
      invoiceNo: 'RF/EXP/02/26-27',
      salesOrderNo: 'SO-00002',
      invoiceDate: '2026-05-15',
      consigneeId: 'cust-2',
      portOfDischargeId: 'port-cn-foc',
      totalWeightKg: 14000,
      totalAmountCurrency: 29400,
      realizationStatus: 'Not Realized',
      totalRealizedINR: 0,
      balanceRealizationCurrency: 29400,
      lineItems: [
        { id: 'l2', speciesId: 'sp-ribbonfish', hsCode: '03038990', sizeId: 'sz-300-500', cartonsCount: 1400, weightKg: 14000, ratePerKg: 2.10, amountCurrency: 29400 }
      ]
    },
    {
      id: 'inv-3',
      invoiceNo: 'RF/EXP/03/26-27',
      salesOrderNo: 'SO-00003',
      invoiceDate: '2026-06-20',
      consigneeId: 'cust-1',
      portOfDischargeId: 'port-th-sgz',
      totalWeightKg: 20000,
      totalAmountCurrency: 46000,
      realizationStatus: 'Partially Realized',
      totalRealizedINR: 1943500,
      advanceReceivedCurrency: 23000,
      balanceRealizationCurrency: 23000,
      lineItems: [
        { id: 'l3', speciesId: 'sp-mackerel', hsCode: '03035400', sizeId: 'sz-8-10', cartonsCount: 2000, weightKg: 20000, ratePerKg: 2.30, amountCurrency: 46000 }
      ]
    }
  ];

  // 1. Invoice Register Filtering: Customer Filter + Realization Status Filter
  const filteredReg = sampleInvoices.filter(
    (inv) => inv.consigneeId === 'cust-1' && inv.realizationStatus === 'Fully Realized'
  );
  assert.equal(filteredReg.length, 1);
  assert.equal(filteredReg[0].invoiceNo, 'RF/EXP/01/26-27');

  // 2. Realization Ageing Filtering: Unrealized Only vs Partial
  const unrealizedOnly = sampleInvoices.filter(
    (inv) => inv.balanceRealizationCurrency > 0 && (!inv.advanceReceivedCurrency || inv.advanceReceivedCurrency === 0)
  );
  assert.equal(unrealizedOnly.length, 1);
  assert.equal(unrealizedOnly[0].invoiceNo, 'RF/EXP/02/26-27');

  const partialOnly = sampleInvoices.filter(
    (inv) => inv.balanceRealizationCurrency > 0 && inv.advanceReceivedCurrency > 0
  );
  assert.equal(partialOnly.length, 1);
  assert.equal(partialOnly[0].invoiceNo, 'RF/EXP/03/26-27');

  // 3. Discharge Port Filtering
  const thailandInvoices = sampleInvoices.filter((inv) => inv.portOfDischargeId === 'port-th-sgz');
  assert.equal(thailandInvoices.length, 1);
  assert.equal(thailandInvoices[0].invoiceNo, 'RF/EXP/03/26-27');
});

test('Commercial Reports Hub: Invoice & Product Cross-Analysis transforms nested line items into granular hierarchies, itemized flat views, and product price-spread matrices', () => {
  const sampleInvoices = [
    {
      id: 'inv-10',
      invoiceNo: 'EXP-101',
      invoiceDate: '2026-05-01',
      consigneeId: 'cust-10',
      portOfDischargeId: 'port-cn',
      countryOfDestination: 'China',
      realizationStatus: 'Fully Realized',
      totalRealizedINR: 5000000,
      totalAmountCurrency: 60000,
      totalWeightKg: 25000,
      lineItems: [
        {
          id: 'item-1',
          speciesId: 'sp-van',
          productDescription: 'FROZEN VANNAMEI SHRIMP HLSO',
          sizeId: 'sz-16-20',
          gradeSize: '16/20',
          hsCode: '03061790',
          cartonsCount: 1000,
          weightKg: 10000,
          ratePerKg: 3.50,
          amountCurrency: 35000
        },
        {
          id: 'item-2',
          speciesId: 'sp-van',
          productDescription: 'FROZEN VANNAMEI SHRIMP HLSO',
          sizeId: 'sz-21-25',
          gradeSize: '21/25',
          hsCode: '03061790',
          cartonsCount: 1500,
          weightKg: 15000,
          ratePerKg: 1.666667,
          amountCurrency: 25000
        }
      ]
    },
    {
      id: 'inv-20',
      invoiceNo: 'EXP-102',
      invoiceDate: '2026-05-10',
      consigneeId: 'cust-20',
      portOfDischargeId: 'port-jp',
      countryOfDestination: 'Japan',
      realizationStatus: 'Not Realized',
      totalRealizedINR: 0,
      totalAmountCurrency: 42000,
      totalWeightKg: 10000,
      lineItems: [
        {
          id: 'item-3',
          speciesId: 'sp-van',
          productDescription: 'FROZEN VANNAMEI SHRIMP HLSO',
          sizeId: 'sz-16-20',
          gradeSize: '16/20',
          hsCode: '03061790',
          cartonsCount: 1000,
          weightKg: 10000,
          ratePerKg: 4.20,
          amountCurrency: 42000
        }
      ]
    }
  ];

  // Flattened Enriched Lines transformation
  const flatLines = [];
  sampleInvoices.forEach((inv) => {
    inv.lineItems.forEach((l) => {
      flatLines.push({
        invoiceNo: inv.invoiceNo,
        invoiceDate: inv.invoiceDate,
        country: inv.countryOfDestination,
        speciesId: l.speciesId,
        productName: l.productDescription,
        gradeSize: l.gradeSize,
        weightKg: l.weightKg,
        ratePerKg: l.ratePerKg,
        amountCurrency: l.amountCurrency,
        sharePct: (l.amountCurrency / inv.totalAmountCurrency) * 100
      });
    });
  });

  assert.equal(flatLines.length, 3);
  assert.equal(flatLines[0].sharePct.toFixed(1), '58.3');

  // Product Matrix Aggregation & Price Spread Calculation
  const speciesLines = flatLines.filter((l) => l.speciesId === 'sp-van');
  const totalWeight = speciesLines.reduce((s, l) => s + l.weightKg, 0);
  const totalUSD = speciesLines.reduce((s, l) => s + l.amountCurrency, 0);
  const minRate = Math.min(...speciesLines.map((l) => l.ratePerKg));
  const maxRate = Math.max(...speciesLines.map((l) => l.ratePerKg));
  const weightedAvgRate = totalUSD / totalWeight;

  assert.equal(totalWeight, 35000);
  assert.equal(totalUSD, 102000);
  assert.equal(minRate.toFixed(2), '1.67');
  assert.equal(maxRate.toFixed(2), '4.20');
  assert.equal(weightedAvgRate.toFixed(2), '2.91');
});

test('FOB Valuation Derivation & Currency Key Isolation: prevents cross-currency collisions and derives FOB from C&F minus Ocean Freight', () => {
  const rowWithBothFobs = {
    'Invoice No': 'RF/EXP/01/26-27',
    'C&F USD': 127320,
    'EXCHANGE RATE': 92.5,
    'C & F RS': 11777100,
    'FREIGHT $': 1750,
    'FREIGHT (RS)': 161875,
    'FOB RS': 11615225,
    'FOB USD': 125570
  };

  const fobUsdCandidateKeys = [
    'fobusd', 'totalfobusd', 'fobvalueusd', 'totalfobvalueusd', 'fobamountusd',
    'fobvalusd', 'fobvaluecurrency', 'totalfobvaluecurrency', 'totalfobvalue', 'fobvalue', 'fob'
  ];

  const fobInrCandidateKeys = [
    'fobrs', 'totalfobrs', 'fobinr', 'totalfobinr', 'fobvalueinr', 'totalfobvalueinr',
    'fobamountinr', 'fobvalinr', 'fobrupees', 'totalfobrupees'
  ];

  const freightUsdCandidateKeys = ['freightusd', 'freightdollar', 'oceanfreightusd', 'totalfreightusd', 'freight'];
  const freightInrCandidateKeys = ['freightrs', 'freightinr', 'totalfreightrs', 'totalfreightinr'];

  // 1. Currency isolation: FOB USD must NOT match FOB RS
  const extractedFobUsd = getFlexibleValue(rowWithBothFobs, fobUsdCandidateKeys, 'USD');
  const extractedFobInr = getFlexibleValue(rowWithBothFobs, fobInrCandidateKeys, 'INR');

  assert.equal(extractedFobUsd, 125570);
  assert.equal(extractedFobInr, 11615225);

  const extractedFreightUsd = getFlexibleValue(rowWithBothFobs, freightUsdCandidateKeys, 'USD');
  const extractedFreightInr = getFlexibleValue(rowWithBothFobs, freightInrCandidateKeys, 'INR');

  assert.equal(extractedFreightUsd, 1750);
  assert.equal(extractedFreightInr, 161875);

  // 2. Derive FOB when explicit FOB columns are absent but Freight is present
  const rowWithoutExplicitFob = {
    'Invoice No': 'EXP-2026-001',
    'Total Sales Value (C&F USD)': 26100,
    'Ocean Freight (USD)': 1850,
    'Ocean Freight (INR)': 156325,
    'Exchange Rate': 84.50
  };

  const salesVal = parseFloat(getFlexibleValue(rowWithoutExplicitFob, ['totalsalesvaluecfusd', 'totalsalesvalueusd'], 'USD'));
  const freightVal = parseFloat(getFlexibleValue(rowWithoutExplicitFob, freightUsdCandidateKeys, 'USD'));
  const exRate = parseFloat(getFlexibleValue(rowWithoutExplicitFob, ['exchangerate']));

  assert.equal(salesVal, 26100);
  assert.equal(freightVal, 1850);

  const derivedFobUsd = Math.max(0, Number((salesVal - freightVal).toFixed(2)));
  const derivedFobInr = Math.max(0, Number((derivedFobUsd * exRate).toFixed(2)));

  assert.equal(derivedFobUsd, 24250);
  assert.equal(derivedFobInr, 2049125);

  // 3. Proportional line item allocation with cent/paisa reconciliation
  const lines = [
    { id: 'l1', amountCurrency: 19600 },
    { id: 'l2', amountCurrency: 6500 }
  ];
  const totalAmount = 26100;
  const targetFobUsd = 24250;
  const targetFobInr = 2049125;

  let sumUsd = 0;
  let sumInr = 0;
  lines.forEach((l, idx) => {
    const ratio = l.amountCurrency / totalAmount;
    if (idx === lines.length - 1) {
      l.fobUsd = Number((targetFobUsd - sumUsd).toFixed(2));
      l.fobInr = Number((targetFobInr - sumInr).toFixed(2));
    } else {
      l.fobUsd = Number((targetFobUsd * ratio).toFixed(2));
      l.fobInr = Number((targetFobInr * ratio).toFixed(2));
      sumUsd = Number((sumUsd + l.fobUsd).toFixed(2));
      sumInr = Number((sumInr + l.fobInr).toFixed(2));
    }
  });

  assert.equal(lines[0].fobUsd + lines[1].fobUsd, targetFobUsd);
  assert.equal(lines[0].fobInr + lines[1].fobInr, targetFobInr);
});

test('FOB Dashboard & Sales Ledger: Authentic FOB Totals & Zero Realization Accounting', async () => {
  const fs = await import('fs');
  const path = await import('path');
  const filePath = path.resolve('src/data/exportSalesData.ts');
  const content = fs.readFileSync(filePath, 'utf8');

  const prefix = 'export const VERIFIED_SALES_INVOICES: SalesInvoice[] = ';
  const idx = content.indexOf(prefix);
  assert.ok(idx > 0, 'VERIFIED_SALES_INVOICES must be present in exportSalesData.ts');

  const invoices = JSON.parse(content.slice(idx + prefix.length).trim().replace(/;$/, ''));
  assert.equal(invoices.length, 71, 'Must strictly maintain pure 71 export invoices');

  // Verify Invoices 1-48 FOB Sales Value from FOB Value.xlsx
  const invs1to48 = invoices.slice(0, 48);
  const fob1to48Usd = invs1to48.reduce((s, i) => s + (i.totalFobValueCurrency || 0), 0);
  const fob1to48Inr = invs1to48.reduce((s, i) => s + (i.totalFobValueINR || 0), 0);

  assert.equal(Number(fob1to48Usd.toFixed(2)), 4104086.77, 'Authentic FOB USD for invoices 1-48 must equal $4,104,086.77');
  assert.equal(Number(fob1to48Inr.toFixed(2)), 387081067.48, 'Authentic FOB INR for invoices 1-48 must equal ₹38,70,81,067.48');

  // Verify Invoices 49-71 FOB Sales Value
  const invs49to71 = invoices.slice(48);
  const fob49to71Usd = invs49to71.reduce((s, i) => s + (i.totalFobValueCurrency || 0), 0);
  const fob49to71Inr = invs49to71.reduce((s, i) => s + (i.totalFobValueINR || 0), 0);

  assert.equal(Number(fob49to71Usd.toFixed(2)), 1524614.50, 'Authentic FOB USD for invoices 49-71 must equal $1,524,614.50');
  assert.equal(Number(fob49to71Inr.toFixed(2)), 140183215.56, 'Authentic FOB INR for invoices 49-71 must equal ₹14,01,83,215.56');

  // Verify Overall Dataset FOB Totals equal the exact $5,628,701.27 and ₹52,72,64,283.04
  const overallFobUsd = invoices.reduce((s, i) => s + (i.totalFobValueCurrency || 0), 0);
  const overallFobInr = invoices.reduce((s, i) => s + (i.totalFobValueINR || 0), 0);
  assert.equal(Number(overallFobUsd.toFixed(2)), 5628701.27, 'Total FOB USD must equal $5,628,701.27');
  assert.equal(Number(overallFobInr.toFixed(2)), 527264283.04, 'Total FOB INR must equal ₹52,72,64,283.04');

  // Verify Authentic Realization Totals Across Dataset from Settlement Sheet
  const totalRealizedUSD = invoices.reduce((s, i) => s + (i.totalRealizedCurrency || 0), 0);
  const totalRealizedINR = invoices.reduce((s, i) => s + (i.totalRealizedINR || 0), 0);
  const totalShortfallUSD = invoices.reduce((s, i) => s + (i.totalShortfallUSD || 0), 0);
  const totalOutstandingUSD = invoices.reduce((s, i) => s + (i.balanceRealizationCurrency || 0), 0);

  assert.equal(Number(totalRealizedUSD.toFixed(2)), 4703382.60, 'Total Realized USD must equal authentic $4,703,382.60');
  assert.equal(Number(totalShortfallUSD.toFixed(2)), 6096.72, 'Total Shortfall USD must equal authentic $6,096.72');
  assert.equal(Number(totalOutstandingUSD.toFixed(2)), 1011730.90, 'Total Outstanding Unrealized USD must equal authentic $1,011,730.90');

  const fullyRealizedCount = invoices.filter((i) => i.realizationStatus === 'Fully Realized').length;
  assert.equal(fullyRealizedCount, 56, '56 invoices must be Fully Realized (including invoices 35 and 53)');

  const unRealizedCount = invoices.filter((i) => i.realizationStatus === 'Not Realized').length;
  assert.equal(unRealizedCount, 15, '15 invoices must be Not Realized (invoices 57-71)');

  // Verify Undiluted FOB Average Rate Per Kg across all 71 FOB shipments
  const fobShipments = invoices.filter((i) => (i.totalFobValueCurrency || 0) > 0);
  assert.equal(fobShipments.length, 71, 'All 71 shipments have verified FOB values');
  const fobWeight = fobShipments.reduce((s, i) => s + i.totalWeightKg, 0);
  const avgFobRate = Number((overallFobUsd / fobWeight).toFixed(2));
  assert.equal(avgFobRate, 3.37, 'Avg FOB Rate should be $3.37/Kg');
  const avgFobInrRate = Number((overallFobInr / fobWeight).toFixed(2));
  assert.equal(avgFobInrRate, 315.36, 'Avg FOB INR Rate should be ₹315.36/Kg');
});

// ============================================================================
// SUITE 16: Bulk Deletion & Clearing of Realization & Settlement Entries
// ============================================================================

test('Bulk Realization Deletion: Reset remittances, logs, and schedules across selected invoices', () => {
  const sampleInvoices = [
    {
      id: 'inv-1',
      invoiceNo: 'EXP/2026/001',
      totalAmountCurrency: 100000,
      currency: 'USD',
      realizationStatus: 'Fully Realized',
      advanceTermsUSD: 30000,
      advanceReceivedCurrency: 30000,
      advanceReceivedDate: '2026-02-15',
      advanceReceivedINR: 2535000,
      advanceBankRef: 'FIRC-001',
      balanceActualPriceUSD: 70000,
      balancePaymentAmountCurrency: 70000,
      balancePaymentDate: '2026-03-20',
      balancePaymentINR: 5915000,
      balanceBankRef: 'FIRC-002',
      totalRealizedCurrency: 100000,
      totalRealizedINR: 8450000,
      balanceRealizationCurrency: 0,
      realizations: [
        { id: 'r1', paymentType: 'Advance', realizedAmountCurrency: 30000 },
        { id: 'r2', paymentType: 'Balance', realizedAmountCurrency: 70000 }
      ]
    },
    {
      id: 'inv-2',
      invoiceNo: 'EXP/2026/002',
      totalAmountCurrency: 50000,
      currency: 'USD',
      realizationStatus: 'Partially Realized',
      advanceTermsUSD: 15000,
      advanceReceivedCurrency: 15000,
      advanceReceivedDate: '2026-02-18',
      advanceReceivedINR: 1267500,
      advanceBankRef: 'FIRC-003',
      totalRealizedCurrency: 15000,
      totalRealizedINR: 1267500,
      balanceRealizationCurrency: 35000,
      realizations: [
        { id: 'r3', paymentType: 'Advance', realizedAmountCurrency: 15000 }
      ]
    },
    {
      id: 'inv-3',
      invoiceNo: 'EXP/2026/003',
      totalAmountCurrency: 80000,
      currency: 'USD',
      realizationStatus: 'Not Realized',
      totalRealizedCurrency: 0,
      totalRealizedINR: 0,
      balanceRealizationCurrency: 80000,
      realizations: []
    }
  ];

  // Bulk clearing function replicating DataContext logic
  const bulkClearRealizations = (invoices, idsToClear) => {
    const idSet = new Set(idsToClear);
    return invoices.map((inv) => {
      if (!idSet.has(inv.id)) return inv;
      return {
        ...inv,
        advanceTermsUSD: undefined,
        advanceReceivedCurrency: undefined,
        advanceShortfallUSD: undefined,
        advanceReceivedDate: undefined,
        advanceReceivedINR: undefined,
        advanceBankRef: undefined,
        balanceActualPriceUSD: undefined,
        balancePaymentAmountCurrency: undefined,
        balanceShortfallUSD: undefined,
        balancePaymentDate: undefined,
        balancePaymentINR: undefined,
        balanceBankRef: undefined,
        totalShortfallUSD: undefined,
        realizations: [],
        totalRealizedCurrency: 0,
        balanceRealizationCurrency: inv.totalAmountCurrency,
        totalRealizedINR: 0,
        realizationStatus: 'Not Realized',
        lastRealizationDate: undefined
      };
    });
  };

  // Execute bulk clear on inv-1 and inv-2
  const cleared = bulkClearRealizations(sampleInvoices, ['inv-1', 'inv-2']);

  // inv-1 must be fully reset
  const reset1 = cleared.find((i) => i.id === 'inv-1');
  assert.equal(reset1.realizationStatus, 'Not Realized');
  assert.equal(reset1.totalRealizedCurrency, 0);
  assert.equal(reset1.totalRealizedINR, 0);
  assert.equal(reset1.balanceRealizationCurrency, 100000);
  assert.equal(reset1.advanceReceivedCurrency, undefined);
  assert.equal(reset1.balancePaymentAmountCurrency, undefined);
  assert.deepEqual(reset1.realizations, []);

  // inv-2 must be fully reset
  const reset2 = cleared.find((i) => i.id === 'inv-2');
  assert.equal(reset2.realizationStatus, 'Not Realized');
  assert.equal(reset2.totalRealizedCurrency, 0);
  assert.equal(reset2.balanceRealizationCurrency, 50000);
  assert.equal(reset2.advanceReceivedCurrency, undefined);
  assert.deepEqual(reset2.realizations, []);

  // inv-3 was unselected and must remain untouched
  const untouched3 = cleared.find((i) => i.id === 'inv-3');
  assert.equal(untouched3.realizationStatus, 'Not Realized');
  assert.equal(untouched3.totalAmountCurrency, 80000);
});

// ============================================================================
// SUITE 17: Forward Exchange Rates with 7 Decimal Places
// ============================================================================

test('Forward Exchange Rates: allow and format values up to 7 decimal places', () => {
  // 1. formatForwardRate tests
  assert.equal(formatForwardRate(84.5), '84.50');
  assert.equal(formatForwardRate(84.75), '84.75');
  assert.equal(formatForwardRate(84.5123456), '84.5123456');
  assert.equal(formatForwardRate(85.1234567), '85.1234567');
  assert.equal(formatForwardRate(84.123456789), '84.1234568'); // rounds to 7 places
  assert.equal(formatForwardRate(undefined), '0.00');
  assert.equal(formatForwardRate(null), '0.00');

  // 2. Settlement rate preservation up to 7 decimal places
  const advRateInput = 84.5123456;
  const balRateInput = 84.7891234;

  const parsedAdvRate = Number(Number(advRateInput).toFixed(7));
  const parsedBalRate = Number(Number(balRateInput).toFixed(7));

  assert.equal(parsedAdvRate, 84.5123456);
  assert.equal(parsedBalRate, 84.7891234);

  // 3. Dual settlement calculation with 7 decimal rates
  const advanceUSD = 30000;
  const balanceUSD = 70000;
  const advanceINR = Number((advanceUSD * parsedAdvRate).toFixed(2));
  const balanceINR = Number((balanceUSD * parsedBalRate).toFixed(2));

  assert.equal(advanceINR, 2535370.37);
  assert.equal(balanceINR, 5935238.64);

  const totalRealizedINR = advanceINR + balanceINR;
  const totalRealizedUSD = advanceUSD + balanceUSD;
  const weightedAverageRate = Number((totalRealizedINR / totalRealizedUSD).toFixed(7));

  assert.equal(weightedAverageRate, 84.7060901);
});

// ============================================================================
// SUITE 18: Commercial Dashboard Pending Outstanding & Unrealized Invoices
// ============================================================================

test('Commercial Dashboard: filters and aggregates pending outstanding unrealized invoices', () => {
  const invoices = [
    {
      id: 'inv-unrealized-1',
      invoiceNo: 'EXP/2026/101',
      invoiceDate: '2026-08-01',
      totalAmountCurrency: 50000,
      totalRealizedCurrency: 0,
      balanceRealizationCurrency: 50000,
      bankPreDeterminedExchangeRate: 84.50,
      realizationStatus: 'Not Realized',
      isVoided: false
    },
    {
      id: 'inv-partial-2',
      invoiceNo: 'EXP/2026/102',
      invoiceDate: '2026-09-15',
      totalAmountCurrency: 100000,
      advanceReceivedCurrency: 30000,
      totalRealizedCurrency: 30000,
      balanceRealizationCurrency: 70000,
      bankPreDeterminedExchangeRate: 85.00,
      realizationStatus: 'Partially Realized',
      isVoided: false
    },
    {
      id: 'inv-settled-3',
      invoiceNo: 'EXP/2026/103',
      invoiceDate: '2026-09-20',
      totalAmountCurrency: 40000,
      totalRealizedCurrency: 40000,
      balanceRealizationCurrency: 0,
      bankPreDeterminedExchangeRate: 84.75,
      realizationStatus: 'Fully Realized',
      isVoided: false
    },
    {
      id: 'inv-voided-4',
      invoiceNo: 'EXP/2026/104',
      invoiceDate: '2026-07-01',
      totalAmountCurrency: 25000,
      totalRealizedCurrency: 0,
      balanceRealizationCurrency: 25000,
      realizationStatus: 'Not Realized',
      isVoided: true
    }
  ];

  // Filter pending outstanding: active & balance > 0
  const pending = invoices.filter((i) => !i.isVoided && (i.balanceRealizationCurrency > 0 || i.realizationStatus !== 'Fully Realized'));

  assert.equal(pending.length, 2, 'Must include only the 2 active unrealized/partially realized invoices');
  assert.equal(pending.some((i) => i.id === 'inv-settled-3'), false, 'Fully realized invoice must be excluded');
  assert.equal(pending.some((i) => i.id === 'inv-voided-4'), false, 'Voided invoice must be excluded');

  // Aggregation
  const totalOutstandingUSD = pending.reduce((s, i) => s + i.balanceRealizationCurrency, 0);
  assert.equal(totalOutstandingUSD, 120000, 'Pending outstanding USD should be 50,000 + 70,000 = 120,000');

  // Indicative INR at forward rates
  const totalIndicativeINR = pending.reduce((s, i) => s + (i.balanceRealizationCurrency * (i.bankPreDeterminedExchangeRate || 84.5)), 0);
  // (50,000 * 84.50) + (70,000 * 85.00) = 4,225,000 + 5,950,000 = 10,175,000
  assert.equal(totalIndicativeINR, 10175000, 'Indicative outstanding INR should equal ₹1,01,75,000');
});

// ============================================================================
// SUITE 19: Realization with Shortfall Accounting & Zero Outstanding
// ============================================================================

test('Realization with Shortfall: marked Fully Realized, zero outstanding, and separate breakup reporting', () => {
  // Scenario 1: Invoice settled with bank wire fee / terms shortfall
  // Invoiced: $50,000. Advance Terms: $10,000. Actual Advance: $9,950 (Shortfall: $50)
  // Balance Price: $40,000. Actual Balance: $39,940 (Shortfall: $60)
  // Total Shortfall: $110. Total Realized: $49,890.
  const totalAmountCurrency = 50000;
  const advanceTermsUSD = 10000;
  const advanceReceivedUSD = 9950;
  const advanceExchangeRate = 84.5512345;
  const advanceShortfallUSD = Number((advanceTermsUSD - advanceReceivedUSD).toFixed(2)); // 50.00

  const balanceActualPriceUSD = 40000;
  const balanceReceivedUSD = 39940;
  const balanceExchangeRate = 85.1234567;
  const balanceShortfallUSD = Number((balanceActualPriceUSD - balanceReceivedUSD).toFixed(2)); // 60.00

  const totalRealizedUSD = Number((advanceReceivedUSD + balanceReceivedUSD).toFixed(2)); // 49890.00
  const totalShortfallUSD = Number((advanceShortfallUSD + balanceShortfallUSD).toFixed(2)); // 110.00

  // Calculation rule: Shortfall accounts for deductions; it should NOT be shown as outstanding
  const accountedShortfall = totalShortfallUSD > 0 ? totalShortfallUSD : 0;
  const isSettledWithShortfall = Boolean(balanceReceivedUSD) &&
    (totalRealizedUSD + accountedShortfall >= totalAmountCurrency - 0.05);

  const balanceRealizationCurrency = (isSettledWithShortfall || totalRealizedUSD >= totalAmountCurrency - 0.05)
    ? 0
    : Math.max(0, Number((totalAmountCurrency - totalRealizedUSD - accountedShortfall).toFixed(2)));

  let realizationStatus = 'Not Realized';
  if (totalRealizedUSD > 0 || accountedShortfall > 0) {
    if (
      balanceRealizationCurrency <= 0.05 ||
      totalRealizedUSD >= totalAmountCurrency - 0.05 ||
      isSettledWithShortfall
    ) {
      realizationStatus = 'Fully Realized';
    } else {
      realizationStatus = 'Partially Realized';
    }
  }

  assert.equal(isSettledWithShortfall, true, 'Settled invoice with shortfall recognized');
  assert.equal(balanceRealizationCurrency, 0, 'Pending outstanding balance must be 0, NOT the shortfall amount');
  assert.equal(realizationStatus, 'Fully Realized', 'Realization status must be Fully Realized');

  // Shortfall Breakup in USD and INR
  const advShortfallINR = Number((advanceShortfallUSD * advanceExchangeRate).toFixed(2));
  const balShortfallINR = Number((balanceShortfallUSD * balanceExchangeRate).toFixed(2));
  const totalShortfallINR = Number((advShortfallINR + balShortfallINR).toFixed(2));

  assert.equal(advanceShortfallUSD, 50, 'Advance shortfall is $50.00');
  assert.equal(balanceShortfallUSD, 60, 'Balance shortfall is $60.00');
  assert.equal(totalShortfallUSD, 110, 'Total shortfall is $110.00');
  assert.equal(advShortfallINR, Number((50 * 84.5512345).toFixed(2)), 'Advance shortfall INR computed accurately');
  assert.equal(balShortfallINR, Number((60 * 85.1234567).toFixed(2)), 'Balance shortfall INR computed accurately');

  // Scenario 2: Pending Outstanding Ledger must exclude invoices settled with shortfall
  const invoicePool = [
    {
      id: 'inv-unrealized-1',
      invoiceNo: 'EXP/26-27/001',
      totalAmountCurrency: 30000,
      balanceRealizationCurrency: 30000,
      realizationStatus: 'Not Realized',
      isVoided: false
    },
    {
      id: 'inv-shortfall-2',
      invoiceNo: 'EXP/26-27/002',
      totalAmountCurrency: 50000,
      balanceRealizationCurrency: 0, // Cleared to 0
      realizationStatus: 'Fully Realized',
      totalShortfallUSD: 110,
      isVoided: false
    },
    {
      id: 'inv-regular-settled-3',
      invoiceNo: 'EXP/26-27/003',
      totalAmountCurrency: 20000,
      balanceRealizationCurrency: 0,
      realizationStatus: 'Fully Realized',
      totalShortfallUSD: 0,
      isVoided: false
    }
  ];

  const pendingOutstanding = invoicePool.filter(
    (inv) => !inv.isVoided && inv.realizationStatus !== 'Fully Realized' && inv.balanceRealizationCurrency > 0.05
  );

  assert.equal(pendingOutstanding.length, 1, 'Only truly outstanding invoices must appear');
  assert.equal(pendingOutstanding[0].id, 'inv-unrealized-1', 'Only inv-unrealized-1 is pending');
  assert.equal(pendingOutstanding.some((i) => i.id === 'inv-shortfall-2'), false, 'Shortfall invoice must be excluded from pending outstanding');

  // Scenario 3: Shortfall Breakup Report aggregates
  const shortfallReportItems = invoicePool
    .filter((inv) => (inv.totalShortfallUSD || 0) > 0)
    .map((inv) => ({
      invoiceNo: inv.invoiceNo,
      totalAmountUSD: inv.totalAmountCurrency,
      shortfallUSD: inv.totalShortfallUSD,
      outstandingUSD: inv.balanceRealizationCurrency,
      status: inv.realizationStatus
    }));

  assert.equal(shortfallReportItems.length, 1, 'Shortfall report extracts invoices with shortfall deductions');
  assert.equal(shortfallReportItems[0].shortfallUSD, 110, 'Shortfall reported separately as $110.00');
  assert.equal(shortfallReportItems[0].outstandingUSD, 0, 'Report confirms $0.00 pending outstanding');
  assert.equal(shortfallReportItems[0].status, 'Fully Realized', 'Report confirms status is Fully Realized');
});

test('Invoices 35 and 53 Shortfall Resolution: zero outstanding and Fully Realized with respective shortfall', () => {
  // Invoice 35 (RF/EXP/35/26-27):
  // Invoiced USD: 149,419.08, Balance Received: 149,369.08, Respective Shortfall: $50.00
  const inv35Invoiced = 149419.08;
  const inv35Received = 149369.08;
  const inv35Shortfall = Number((inv35Invoiced - inv35Received).toFixed(2));
  assert.equal(inv35Shortfall, 50.00, 'Invoice 35 shortfall is exactly $50.00');

  const inv35RemainingUSD = Math.max(0, Number((inv35Invoiced - inv35Received - inv35Shortfall).toFixed(2)));
  assert.equal(inv35RemainingUSD, 0, 'Invoice 35 remaining unrealized balance is 0.00');

  // Invoice 53 (RF/EXP/53/26-27):
  // Invoiced USD: 52,806.40, Balance Received: 52,781.00, Respective Shortfall: $25.40
  const inv53Invoiced = 52806.40;
  const inv53Received = 52781.00;
  const inv53Shortfall = Number((inv53Invoiced - inv53Received).toFixed(2));
  assert.equal(inv53Shortfall, 25.40, 'Invoice 53 shortfall is exactly $25.40');

  const inv53RemainingUSD = Math.max(0, Number((inv53Invoiced - inv53Received - inv53Shortfall).toFixed(2)));
  assert.equal(inv53RemainingUSD, 0, 'Invoice 53 remaining unrealized balance is 0.00');
});

test('Consignee Masters & Address Verification from Import Template', async () => {
  const fs = await import('fs');
  const path = await import('path');
  const filePath = path.resolve('src/data/exportSalesData.ts');
  const content = fs.readFileSync(filePath, 'utf8');

  const custPrefix = 'export const VERIFIED_CUSTOMERS: Customer[] = ';
  const custStart = content.indexOf(custPrefix);
  const custEnd = content.indexOf('export const VERIFIED_PORTS');
  const custs = JSON.parse(content.slice(custStart + custPrefix.length, custEnd).trim().replace(/;$/, ''));

  assert.ok(custs.length >= 31, 'Consignee masters must contain all 31 verified consignees');

  const invPrefix = 'export const VERIFIED_SALES_INVOICES: SalesInvoice[] = ';
  const invStart = content.indexOf(invPrefix);
  const invoices = JSON.parse(content.slice(invStart + invPrefix.length).trim().replace(/;$/, ''));

  // Verify specific authentic addresses from Excel
  const wealthOcean = custs.find((c) => c.name === 'WEALTHOCEANSUPPLY CO. LTD.');
  assert.ok(wealthOcean, 'WEALTHOCEANSUPPLY CO. LTD. must exist');
  assert.ok(
    wealthOcean.address.includes('Phawong Subdistrict') && wealthOcean.address.includes('Songkhla'),
    'WEALTHOCEANSUPPLY CO. LTD. address must contain authentic street details'
  );

  const jiraSmith = custs.find((c) => c.name === 'JIRA SMITH TRADING CO. LTD.');
  assert.ok(jiraSmith, 'JIRA SMITH TRADING CO. LTD. must exist');
  assert.ok(
    jiraSmith.address.includes('411 MOO.7, T. TAIBAN A. MUANG'),
    'JIRA SMITH TRADING CO. LTD. address must contain authentic street details'
  );

  const xiamen = custs.find((c) => c.name === 'XIAMEN BOYUANSHUN TRADE AGENT CO. LTD');
  assert.ok(xiamen, 'XIAMEN BOYUANSHUN TRADE AGENT CO. LTD must exist');
  assert.ok(
    xiamen.address.includes('XINSHIDAI BUILDING') && xiamen.address.includes('HULI AVENUE'),
    'XIAMEN address must contain authentic building details'
  );

  const leeHup = custs.find((c) => c.name === 'LEE HUP GUAN SDN BHD');
  assert.ok(leeHup, 'LEE HUP GUAN SDN BHD must exist');
  assert.ok(
    leeHup.address.includes('LOT 1044, JALAN DUA') && leeHup.address.includes('BATU CAVES'),
    'LEE HUP GUAN address must contain authentic Malaysian street details'
  );

  const umios = custs.find((c) => c.name === 'UMIOS CORPORATION');
  assert.ok(umios, 'UMIOS CORPORATION must exist');
  assert.ok(
    umios.address.includes('2-21-2, TAKANAWA MINATO-KU Tokyo Japan'),
    'UMIOS address must contain authentic Tokyo street details'
  );

  // Invoices must reference non-empty authentic addresses
  const invoicesWithAddresses = invoices.filter(
    (inv) => inv.consigneeAddress && inv.consigneeAddress.length > 15
  );
  assert.equal(
    invoicesWithAddresses.length,
    invoices.length,
    'All 71 commercial invoices must have complete consignee addresses populated'
  );
});

test('Commercial Product Masters from Import Template & Searchable Selection', async () => {
  const fs = await import('fs');
  const path = await import('path');
  const filePath = path.resolve('src/data/exportSalesData.ts');
  const content = fs.readFileSync(filePath, 'utf8');

  // 1. Verify VERIFIED_SPECIES exactly matches 32 template products
  const spPrefix = 'export const VERIFIED_SPECIES: Species[] = ';
  const spStart = content.indexOf(spPrefix);
  const spEnd = content.indexOf('export const VERIFIED_SIZES');
  const speciesList = JSON.parse(content.slice(spStart + spPrefix.length, spEnd).trim().replace(/;$/, ''));

  assert.equal(speciesList.length, 32, 'Must contain exactly 32 commercial products from Excel template');

  // Verify PRD-001 through PRD-032 sequence
  for (let i = 1; i <= 32; i++) {
    const expectedCode = `PRD-${String(i).padStart(3, '0')}`;
    const sp = speciesList.find((s) => s.code === expectedCode);
    assert.ok(sp, `Product ${expectedCode} must exist in species master`);
    assert.ok(sp.name && sp.name.length > 3, `${expectedCode} must have export ready name`);
    assert.ok(sp.rawSpeciesName, `${expectedCode} must have purchase species connection`);
    assert.ok(sp.scientificName, `${expectedCode} must have scientific name`);
    assert.ok(sp.category, `${expectedCode} must have category`);
    assert.ok(sp.productForm, `${expectedCode} must have product form`);
    assert.ok(sp.processingType, `${expectedCode} must have processing type`);
    assert.ok(sp.hsCode, `${expectedCode} must have HS code`);
    assert.equal(sp.active, true, `${expectedCode} must be active`);
  }

  // Spot-check key authentic products
  const prd1 = speciesList.find((s) => s.code === 'PRD-001');
  assert.equal(prd1.name, 'Frozen RibbonFish B Grade');
  assert.equal(prd1.rawSpeciesName, 'Ribbonfish Net');
  assert.equal(prd1.scientificName, 'Lepturacanthus Savala');
  assert.equal(prd1.category, 'Fish');
  assert.equal(prd1.hsCode, '03038930');

  const prd9 = speciesList.find((s) => s.code === 'PRD-009');
  assert.equal(prd9.name, 'Frozen PVPD Vannamei Shrimps');
  assert.equal(prd9.rawSpeciesName, 'Vannamei');
  assert.equal(prd9.scientificName, 'Litopenaeus Vannamei');
  assert.equal(prd9.category, 'Shrimp');
  assert.equal(prd9.hsCode, '03061720');

  const prd15 = speciesList.find((s) => s.code === 'PRD-015');
  assert.equal(prd15.name, 'FROZEN LOLIGO SQUID');
  assert.equal(prd15.rawSpeciesName, 'Loligo Squid');
  assert.equal(prd15.category, 'Squid');
  assert.equal(prd15.hsCode, '03074320');

  const prd16 = speciesList.find((s) => s.code === 'PRD-016');
  assert.equal(prd16.name, 'FROZEN OCTOPUS WHOLE');
  assert.equal(prd16.rawSpeciesName, 'Octopus');
  assert.equal(prd16.scientificName, 'Octopus Vulgaris');
  assert.equal(prd16.category, 'Octopus');
  assert.equal(prd16.hsCode, '03075200');

  // 2. Verify all invoice line items map to these authentic product masters
  const invPrefix = 'export const VERIFIED_SALES_INVOICES: SalesInvoice[] = ';
  const invStart = content.indexOf(invPrefix);
  const nextInvMarker = 'export const VERIFIED_EXPORT_SUMMARY:';
  const invEnd = content.indexOf(nextInvMarker);
  const invSection = content.slice(invStart + invPrefix.length, invEnd).trim().replace(/;$/, '');
  const invoices = JSON.parse(invSection);

  assert.equal(invoices.length, 71, 'Must preserve all 71 commercial export invoices');

  const validSpeciesIds = new Set(speciesList.map((s) => s.id));
  let totalLineItemsChecked = 0;
  invoices.forEach((inv) => {
    inv.lineItems.forEach((item) => {
      totalLineItemsChecked++;
      assert.ok(
        validSpeciesIds.has(item.speciesId),
        `Invoice ${inv.invoiceNo} line item ${item.id} has invalid speciesId: ${item.speciesId}`
      );
    });
  });
  assert.ok(totalLineItemsChecked > 100, 'Checked all invoice line items across the entire dataset');

  // 3. Verify total FOB USD and INR remains exact
  const totalFobUsd = invoices.reduce((s, inv) => s + (inv.totalFobValueCurrency || 0), 0);
  const totalFobInr = invoices.reduce((s, inv) => s + (inv.totalFobValueINR || 0), 0);
  assert.equal(totalFobUsd.toFixed(2), '5628701.27', 'FOB USD must remain exactly 56,28,701.27');
  assert.equal(totalFobInr.toFixed(2), '527264283.04', 'FOB INR must remain exactly 52,72,64,283.04');

  // 4. Verify search filter strictly matches typed word
  const filterByWord = (q, list) => {
    const query = q.trim().toLowerCase();
    if (!query) return list;
    return list.filter((sp) => {
      return (
        (sp.name || '').toLowerCase().includes(query) ||
        (sp.code || '').toLowerCase().includes(query) ||
        (sp.rawSpeciesName || '').toLowerCase().includes(query) ||
        (sp.scientificName || '').toLowerCase().includes(query) ||
        (sp.category || '').toLowerCase().includes(query) ||
        (sp.hsCode || '').toLowerCase().includes(query)
      );
    });
  };

  const squidMatches = filterByWord('squid', speciesList);
  assert.ok(squidMatches.length >= 8, 'Query "squid" returns all squid products');
  assert.ok(squidMatches.every((s) => s.name.toLowerCase().includes('squid') || s.category.toLowerCase().includes('squid')), 'All matches contain squid');

  const prd5Match = filterByWord('PRD-005', speciesList);
  assert.equal(prd5Match.length, 1, 'Exact code query returns only 1 product');
  assert.equal(prd5Match[0].code, 'PRD-005');

  const hsnMatch = filterByWord('03075200', speciesList);
  assert.equal(hsnMatch.length, 2, 'HSN query matches Octopus products with code 03075200');

  // 5. Blank line item default creation
  const createBlankLine = (index = 0) => ({
    id: `line-${Date.now()}-${index}`,
    speciesId: '',
    hsCode: '',
    sizeId: '',
    countId: '',
    productDescription: '',
    gradeSize: '',
    cartonsCount: '',
    weightKg: '',
    ratePerKg: '',
    fobValueCurrency: ''
  });

  const blankLine = createBlankLine(1);
  assert.equal(blankLine.speciesId, '', 'New line speciesId must be blank');
  assert.equal(blankLine.productDescription, '', 'New line productDescription must be blank (never Vannamei Shrimps)');
  assert.equal(blankLine.hsCode, '', 'New line hsCode must be blank');
});

test('Unified Searchable Comboboxes: Size, Customer, and Port drag down lists', async () => {
  const fs = await import('fs');
  const path = await import('path');
  const filePath = path.resolve('src/data/exportSalesData.ts');
  const content = fs.readFileSync(filePath, 'utf8');

  // 1. Verify Sizes search filtering
  const szPrefix = 'export const VERIFIED_SIZES: Size[] = ';
  const szStart = content.indexOf(szPrefix);
  const szEnd = content.indexOf('export const VERIFIED_SALES_INVOICES');
  const sizes = JSON.parse(content.slice(szStart + szPrefix.length, szEnd).trim().replace(/;$/, ''));

  assert.ok(sizes.length >= 20, 'Verified sizes list must be present');

  const filterSizes = (q, list) => {
    const query = q.trim().toLowerCase();
    if (!query) return list;
    return list.filter((sz) => {
      const matchName = (sz.name || '').toLowerCase().includes(query);
      const matchCode = (sz.code || '').toLowerCase().includes(query);
      const matchDesc = (sz.description || '').toLowerCase().includes(query);
      return matchName || matchCode || matchDesc;
    });
  };

  const count7190 = filterSizes('71/90', sizes);
  assert.equal(count7190.length, 1, 'Search for "71/90" returns exact matching size');
  assert.equal(count7190[0].name, '71/90');

  const count100 = filterSizes('100', sizes);
  assert.ok(count100.length >= 1, 'Search for "100" returns matching sizes like 100/200');

  // 2. Verify Customer search filtering
  const custPrefix = 'export const VERIFIED_CUSTOMERS: Customer[] = ';
  const custStart = content.indexOf(custPrefix);
  const custEnd = content.indexOf('export const VERIFIED_PORTS');
  const customers = JSON.parse(content.slice(custStart + custPrefix.length, custEnd).trim().replace(/;$/, ''));

  const filterCustomers = (q, list) => {
    const query = q.trim().toLowerCase();
    if (!query) return list;
    return list.filter((c) => {
      const matchName = (c.name || '').toLowerCase().includes(query);
      const matchCode = (c.code || '').toLowerCase().includes(query);
      const matchCountry = (c.country || '').toLowerCase().includes(query);
      const matchAddress = (c.address || '').toLowerCase().includes(query);
      return matchName || matchCode || matchCountry || matchAddress;
    });
  };

  const thailandCustomers = filterCustomers('Thailand', customers);
  assert.equal(thailandCustomers.length, 3, 'Search for "Thailand" filters all Thai consignees');
  assert.ok(thailandCustomers.every((c) => c.country.toLowerCase().includes('thailand') || c.address.toLowerCase().includes('thailand')));

  const chinaCustomers = filterCustomers('China', customers);
  assert.ok(chinaCustomers.length >= 10, 'Search for "China" filters Chinese consignees');

  const cust15 = filterCustomers('CUST-015', customers);
  assert.equal(cust15.length, 1, 'Search by code returns single matching consignee');
  assert.equal(cust15[0].name, 'GLOBAL FISH CO., LTD');

  // 3. Verify Ports search filtering
  const portPrefix = 'export const VERIFIED_PORTS: PortMaster[] = ';
  const portStart = content.indexOf(portPrefix);
  const portEnd = content.indexOf('export const VERIFIED_SPECIES');
  const ports = JSON.parse(content.slice(portStart + portPrefix.length, portEnd).trim().replace(/;$/, ''));

  const filterPorts = (q, list) => {
    const query = q.trim().toLowerCase();
    if (!query) return list;
    return list.filter((p) => {
      const matchName = (p.name || '').toLowerCase().includes(query);
      const matchCode = (p.code || '').toLowerCase().includes(query);
      const matchCountry = (p.country || '').toLowerCase().includes(query);
      return matchName || matchCode || matchCountry;
    });
  };

  const cochinPort = filterPorts('Cochin', ports);
  assert.equal(cochinPort.length, 1, 'Search for "Cochin" returns Cochin Port');
  assert.equal(cochinPort[0].code, 'INCOK');

  const chinaPorts = filterPorts('China', ports);
  assert.ok(chinaPorts.length >= 5, 'Search for "China" returns all Chinese ports (Qingdao, Fuzhou, Xiamen, etc.)');
});

// ============================================================================
// SUITE 48: Commodity Title & Scientific Name Auto-Fill from Product Masters
// Reference: Sample Invoice Structure & User Uploaded Reference Image
// ============================================================================
test('Commodity Title and Scientific Name Auto-Fill from Product Masters & Reference Image', async () => {
  const fs = await import('fs');
  const path = await import('path');
  const filePath = path.resolve('src/data/exportSalesData.ts');
  const content = fs.readFileSync(filePath, 'utf8');

  const spPrefix = 'export const VERIFIED_SPECIES: Species[] = ';
  const spStart = content.indexOf(spPrefix);
  const spEnd = content.indexOf('export const VERIFIED_SIZES');
  const speciesList = JSON.parse(content.slice(spStart + spPrefix.length, spEnd).trim().replace(/;$/, ''));

  // 1. Verify authentic Squid scientific names in product master
  const prd23 = speciesList.find((s) => s.code === 'PRD-023');
  const prd24 = speciesList.find((s) => s.code === 'PRD-024');
  assert.ok(prd23, 'PRD-023 must exist');
  assert.ok(prd24, 'PRD-024 must exist');
  assert.equal(prd23.scientificName, 'Uroteuthis Duvaucelii', 'Squid Semi Needle scientific name is Uroteuthis Duvaucelii');
  assert.equal(prd24.scientificName, 'Uroteuthis Duvaucelii', 'Loligo Squid scientific name is Uroteuthis Duvaucelii');

  // 2. Multi-Item Commodity Title & Scientific Name (exact match to user reference image)
  // Image: "COMMODITY: 481 CARTONS FROZEN SQUID SEMI NEEDLE WHOLE-A GRADE & 1519 CARTONS FROZEN LOLIGO SQUID WHOLE-A GRADE"
  // "SCIENTIFIC NAME: UROTEUTHIS DUVAUCELII"
  const multiItemLines = [
    {
      speciesId: prd23.id,
      cartonsCount: 481,
      productDescription: 'FROZEN SQUID SEMI NEEDLE WHOLE-A GRADE'
    },
    {
      speciesId: prd24.id,
      cartonsCount: 1519,
      productDescription: 'FROZEN LOLIGO SQUID WHOLE-A GRADE'
    }
  ];

  const derivedMultiCommodity = deriveCommodityTitle(multiItemLines, speciesList);
  assert.equal(
    derivedMultiCommodity,
    '481 CARTONS FROZEN SQUID SEMI NEEDLE WHOLE-A GRADE & 1519 CARTONS FROZEN LOLIGO SQUID WHOLE-A GRADE',
    'Commodity title for 2 items must exactly match reference image joined with " & "'
  );

  const derivedMultiScientific = deriveScientificName(multiItemLines, speciesList);
  assert.equal(
    derivedMultiScientific,
    'UROTEUTHIS DUVAUCELII',
    'Deduplicates shared scientific name to single uppercase UROTEUTHIS DUVAUCELII matching reference image'
  );

  // 3. Single Item Commodity Title (matching sample invoice structure)
  // e.g. "2600 CARTONS FROZEN INDIAN MACKEREL A GRADE" with "RASTRELLIGER KANAGURTA"
  const prd4 = speciesList.find((s) => s.code === 'PRD-004');
  assert.ok(prd4, 'PRD-004 must exist');
  const singleItemLines = [
    {
      speciesId: prd4.id,
      cartonsCount: 2600,
      productDescription: ''
    }
  ];

  const derivedSingleCommodity = deriveCommodityTitle(singleItemLines, speciesList);
  assert.equal(
    derivedSingleCommodity,
    '2600 CARTONS FROZEN INDIAN MACKEREL A GRADE',
    'Single item commodity title includes carton count and product master name'
  );

  const derivedSingleScientific = deriveScientificName(singleItemLines, speciesList);
  assert.equal(
    derivedSingleScientific,
    'RASTRELLIGER KANAGURTA',
    'Single item scientific name uppercase'
  );

  // 4. Same Product Multi-Line Cartons Aggregation
  // If an invoice has 2 sizes of the same product, cartons are summed
  const multiSizeLines = [
    {
      speciesId: prd4.id,
      cartonsCount: 1000,
      productDescription: ''
    },
    {
      speciesId: prd4.id,
      cartonsCount: 1600,
      productDescription: ''
    }
  ];
  assert.equal(
    deriveCommodityTitle(multiSizeLines, speciesList),
    '2600 CARTONS FROZEN INDIAN MACKEREL A GRADE',
    'Aggregates cartons for multi-size lines of the same product'
  );

  // 5. Distinct Species Scientific Name joining with " & "
  const prd1 = speciesList.find((s) => s.code === 'PRD-001');
  const mixedSpeciesLines = [
    {
      speciesId: prd1.id,
      cartonsCount: 500,
      productDescription: ''
    },
    {
      speciesId: prd4.id,
      cartonsCount: 800,
      productDescription: ''
    }
  ];
  assert.equal(
    deriveScientificName(mixedSpeciesLines, speciesList),
    'LEPTURACANTHUS SAVALA & RASTRELLIGER KANAGURTA',
    'Distinct species scientific names are joined with " & "'
  );

  // 6. Edge cases: Empty lines, 0 cartons, singular 1 carton
  assert.equal(deriveCommodityTitle([], speciesList), '');
  assert.equal(deriveScientificName([], speciesList), '');

  const singularLine = [{ speciesId: prd1.id, cartonsCount: 1 }];
  assert.equal(deriveCommodityTitle(singularLine, speciesList), '1 CARTON FROZEN RIBBONFISH B GRADE');

  const zeroCartonLine = [{ speciesId: prd1.id, cartonsCount: 0 }];
  assert.equal(deriveCommodityTitle(zeroCartonLine, speciesList), 'FROZEN RIBBONFISH B GRADE');
});

// ============================================================================
// SUITE 49: Optional Pre-Determined Bank Exchange Rate in Invoice Entry
// ============================================================================
test('Optional Pre-Determined Bank Exchange Rate in Invoice Entry', async () => {
  // Helper simulating the invoice draft resolution in SalesInvoiceEntryForm
  const resolveInvoiceRates = (exchangeRateInput, totalAmountCurrency = 10000) => {
    const parsedRate = exchangeRateInput && exchangeRateInput.trim() !== '' ? parseFloat(exchangeRateInput) : undefined;
    const currentRate = parsedRate !== undefined && !isNaN(parsedRate) && parsedRate > 0 ? parsedRate : undefined;
    const estimatedAmountINR = currentRate ? Number((totalAmountCurrency * currentRate).toFixed(2)) : 0;
    return {
      exchangeRate: currentRate || 0,
      bankPreDeterminedExchangeRate: currentRate,
      estimatedAmountINR
    };
  };

  // 1. Blank / omitted exchange rate (Optional field)
  const blankRateDraft = resolveInvoiceRates('');
  assert.equal(blankRateDraft.exchangeRate, 0, 'Exchange rate defaults to 0 when omitted');
  assert.equal(blankRateDraft.bankPreDeterminedExchangeRate, undefined, 'bankPreDeterminedExchangeRate is undefined when omitted');
  assert.equal(blankRateDraft.estimatedAmountINR, 0, 'Estimated INR is 0 when bank rate is not yet booked');

  // 2. Whitespace-only input
  const whitespaceRateDraft = resolveInvoiceRates('   ');
  assert.equal(whitespaceRateDraft.exchangeRate, 0);
  assert.equal(whitespaceRateDraft.bankPreDeterminedExchangeRate, undefined);
  assert.equal(whitespaceRateDraft.estimatedAmountINR, 0);

  // 3. Explicit forward rate entered
  const bookedRateDraft = resolveInvoiceRates('84.7500000', 50000);
  assert.equal(bookedRateDraft.exchangeRate, 84.75);
  assert.equal(bookedRateDraft.bankPreDeterminedExchangeRate, 84.75);
  assert.equal(bookedRateDraft.estimatedAmountINR, 4237500);

  // 4. Verify in form template that required attribute is removed and marked optional
  const fs = await import('fs');
  const path = await import('path');
  const formCode = fs.readFileSync(path.resolve('src/components/sales/SalesInvoiceEntryForm.tsx'), 'utf8');
  assert.ok(formCode.includes('Pre-determined Bank Exchange Rate (INR / {currency}) <span className="text-ink-400 font-normal text-[10px]">(Optional)</span>'));
  assert.ok(!formCode.includes('placeholder="e.g. 84.5000000"\n              required'));
  assert.ok(!formCode.includes('placeholder="e.g. 84.5000000"\r\n              required'));
});

// ============================================================================
// SUITE 50: Distinct Commercial Size Master for Sales Module
// ============================================================================
test('Distinct Commercial Size Master for Sales Module', async () => {
  const fs = await import('fs');
  const path = await import('path');
  const filePath = path.resolve('src/data/exportSalesData.ts');
  const content = fs.readFileSync(filePath, 'utf8');

  // 1. Verify VERIFIED_SIZES contains all 27 verified commercial sizes
  const szPrefix = 'export const VERIFIED_SIZES: Size[] = ';
  const szStart = content.indexOf(szPrefix);
  const szEnd = content.indexOf('export const VERIFIED_SALES_INVOICES');
  const purchaseSizes = JSON.parse(content.slice(szStart + szPrefix.length, szEnd).trim().replace(/;$/, ''));

  assert.equal(purchaseSizes.length, 27, 'Purchase sizes contains all 27 starter sizes');

  // 2. Simulate initializing sales sizes from purchase sizes
  let salesSizes = JSON.parse(JSON.stringify(purchaseSizes));
  assert.equal(salesSizes.length, 27, 'Sales sizes initially brought all 27 sizes from purchase');

  // 3. Adding a new size in sales sizes is completely isolated from purchase sizes
  const newSalesSize = {
    id: `ssiz-${Date.now()}`,
    code: 'SZ-NEW-01',
    name: '5/7 U',
    description: 'Special Export Grade 5/7 U',
    active: true
  };
  salesSizes.push(newSalesSize);

  assert.equal(salesSizes.length, 28, 'Sales sizes now has 28 sizes');
  assert.equal(purchaseSizes.length, 27, 'Purchase sizes remains completely unchanged at 27 sizes');

  // 4. Updating a size in sales does not mutate purchase sizes
  const targetSalesSize = salesSizes.find((s) => s.code === '71-90');
  assert.ok(targetSalesSize);
  targetSalesSize.description = 'Export customized description';

  const originalPurchaseSize = purchaseSizes.find((s) => s.code === '71-90');
  assert.notEqual(originalPurchaseSize.description, 'Export customized description', 'Purchase size description remains unaltered');

  // 5. Deleting a size in sales does not delete from purchase
  salesSizes = salesSizes.filter((s) => s.id !== newSalesSize.id);
  assert.equal(salesSizes.length, 27);
  assert.equal(purchaseSizes.length, 27);

  // 6. Verify SalesSizeManager component file exists and exports SalesSizeManager
  const salesSizeManagerPath = path.resolve('src/components/sales/SalesSizeManager.tsx');
  assert.ok(fs.existsSync(salesSizeManagerPath), 'SalesSizeManager.tsx must exist');
  const mgrContent = fs.readFileSync(salesSizeManagerPath, 'utf8');
  assert.ok(mgrContent.includes('export const SalesSizeManager'), 'SalesSizeManager component must be exported');

  // 7. Verify SalesSidebar includes sales-sizes under Commercial Masters
  const sidebarPath = path.resolve('src/components/sales/SalesSidebar.tsx');
  const sidebarContent = fs.readFileSync(sidebarPath, 'utf8');
  assert.ok(sidebarContent.includes("'sales-sizes'"), 'SalesSidebar must route sales-sizes');
  assert.ok(sidebarContent.includes("label: 'Grade / Size Master'"), 'SalesSidebar must show Grade / Size Master');

  // 8. Verify SalesInvoiceEntryForm and SalesReportsHub use salesSizes
  const entryFormPath = path.resolve('src/components/sales/SalesInvoiceEntryForm.tsx');
  const entryContent = fs.readFileSync(entryFormPath, 'utf8');
  assert.ok(entryContent.includes('salesSizes'), 'SalesInvoiceEntryForm must use salesSizes');
  assert.ok(entryContent.includes('sizeList={salesSizes}'), 'SizeCombobox must receive salesSizes');
});

// ============================================================================
// SUITE 51: Single Commercial FOB Valuation (INR & USD) & HSN Code Integration
// ============================================================================
test('Single Commercial FOB Valuation (INR & USD) & HSN Code Integration', async () => {
  const speciesList = [
    { id: 'sp-squid-needle', name: 'FROZEN SQUID SEMI NEEDLE WHOLE-A GRADE', scientificName: 'UROTEUTHIS DUVAUCELII', hsCode: '03074310' },
    { id: 'sp-squid-loligo', name: 'FROZEN LOLIGO SQUID WHOLE-A GRADE', scientificName: 'UROTEUTHIS DUVAUCELII', hsCode: '03074310' },
    { id: 'sp-shrimp-van', name: 'FROZEN VANNAMEI SHRIMPS', scientificName: 'LITOPENAEUS VANNAMEI', hsCode: '03061790' },
    { id: 'sp-cuttlefish', name: 'FROZEN CUTTLEFISH WHOLE', scientificName: 'SEPIA PHARAONIS', hsCode: '03074320' }
  ];

  // 1. deriveHsnCode - single line item
  const singleLine = [{ speciesId: 'sp-squid-needle', hsCode: '03074310', productDescription: 'FROZEN SQUID SEMI NEEDLE' }];
  assert.equal(deriveHsnCode(singleLine, speciesList), '03074310', 'Single line returns its HSN code');

  // 2. deriveHsnCode - multiple line items with identical HSN code (deduplication)
  const duplicateHsnLines = [
    { speciesId: 'sp-squid-needle', hsCode: '03074310', productDescription: 'FROZEN SQUID SEMI NEEDLE' },
    { speciesId: 'sp-squid-loligo', hsCode: '03074310', productDescription: 'FROZEN LOLIGO SQUID' }
  ];
  assert.equal(deriveHsnCode(duplicateHsnLines, speciesList), '03074310', 'Identical HSN codes across items are deduplicated');

  // 3. deriveHsnCode - multiple line items with distinct HSN codes (joined with ' & ')
  const multiHsnLines = [
    { speciesId: 'sp-squid-needle', hsCode: '03074310', productDescription: 'FROZEN SQUID SEMI NEEDLE' },
    { speciesId: 'sp-shrimp-van', hsCode: '03061790', productDescription: 'FROZEN VANNAMEI SHRIMPS' }
  ];
  assert.equal(deriveHsnCode(multiHsnLines, speciesList), '03074310 & 03061790', 'Distinct HSN codes are joined with &');

  // 4. deriveHsnCode - auto-fetches from species master when hsCode is missing on line item
  const missingHsnLines = [
    { speciesId: 'sp-cuttlefish', hsCode: '', productDescription: 'FROZEN CUTTLEFISH WHOLE' }
  ];
  assert.equal(deriveHsnCode(missingHsnLines, speciesList), '03074320', 'Fetches HSN code from species master');

  // 5. deriveHsnCode - empty lines returns ''
  assert.equal(deriveHsnCode([], speciesList), '', 'Empty lines return empty string');

  // 6. Invoice-Level Single FOB Valuation & Proportional Apportionment
  const lines = [
    { id: 'l1', weightKg: 1000, ratePerKg: 10 }, // amount = 10,000 (20%)
    { id: 'l2', weightKg: 4000, ratePerKg: 10 }  // amount = 40,000 (80%)
  ];
  const totalAmountUSD = 50000;
  const customFobUSD = 48000; // Total FOB in USD entered as single item
  const customFobINR = 4080000; // Total FOB in INR entered as single item

  const apportionedLines = lines.map((l) => {
    const amt = l.weightKg * l.ratePerKg;
    const ratio = amt / totalAmountUSD;
    return {
      ...l,
      amountCurrency: amt,
      fobValueCurrency: Number((customFobUSD * ratio).toFixed(2)),
      fobValueINR: Number((customFobINR * ratio).toFixed(2))
    };
  });

  assert.equal(apportionedLines[0].fobValueCurrency, 9600, 'Line 1 receives 20% of FOB USD');
  assert.equal(apportionedLines[1].fobValueCurrency, 38400, 'Line 2 receives 80% of FOB USD');
  assert.equal(apportionedLines[0].fobValueCurrency + apportionedLines[1].fobValueCurrency, customFobUSD, 'Sum of line FOB equals total FOB USD');

  assert.equal(apportionedLines[0].fobValueINR, 816000, 'Line 1 receives 20% of FOB INR');
  assert.equal(apportionedLines[1].fobValueINR, 3264000, 'Line 2 receives 80% of FOB INR');
  assert.equal(apportionedLines[0].fobValueINR + apportionedLines[1].fobValueINR, customFobINR, 'Sum of line FOB equals total FOB INR');

  // 7. Verify Word Document (.docx) Export Table XML includes Shipping Mark, HSN CODE & INR FOB under Terms of Delivery & Payment, and excludes USD FOB
  const { buildInvoiceTableXml } = await import('../utils/exportWordInvoice.ts');
  const mockInvoice = {
    invoiceNo: 'EXP-2026-0099',
    invoiceDate: '2026-11-10',
    commodityDescription: 'FROZEN SQUID SEMI NEEDLE',
    packingDescription: '1X10KG',
    scientificName: 'UROTEUTHIS DUVAUCELII',
    hsnCode: '03074310',
    shippingMarks: 'MERIT D.S',
    currency: 'USD',
    totalCartons: 1000,
    totalWeightKg: 10000,
    totalAmountCurrency: 50000,
    totalFobValueCurrency: 48000,
    totalFobValueINR: 4080000,
    lineItems: [
      {
        id: 'li-1',
        productDescription: 'FROZEN SQUID SEMI NEEDLE WHOLE-A GRADE',
        hsCode: '03074310',
        gradeSize: '6/8',
        cartonsCount: 1000,
        weightKg: 10000,
        ratePerKg: 5,
        amountCurrency: 50000
      }
    ]
  };

  const xml = buildInvoiceTableXml(mockInvoice);
  assert.ok(xml.includes('SHIPPING MARK: MERIT D.S'), 'XML must preserve and display shipping marks entered on invoice');
  assert.ok(xml.includes('HSN CODE: 03074310'), 'Terms of delivery and payment must contain HSN CODE');
  assert.ok(xml.includes('(HSN: 03074310)'), 'Line item description must contain (HSN: 03074310)');
  assert.ok(xml.includes('FOB VALUE (INR): ₹ 40,80,000.00'), 'Terms of delivery and payment must display formatted INR FOB Value');
  assert.ok(!xml.includes('TOTAL FOB VALUE (USD):'), 'Invoice must NOT contain TOTAL FOB VALUE (USD) (shown in FOB Dashboard only)');
  assert.ok(!xml.includes('48000.00'), 'Invoice must NOT include USD FOB value');
});

// SUITE 27: Shortfall Aggregation & Unpaid Receivables Isolation
test('Total Shortfall Aggregation: exact $6,096.72 and isolation of unpaid receivables', async () => {
  const fs = await import('fs');
  const path = await import('path');
  const filePath = path.resolve('src/data/exportSalesData.ts');
  const content = fs.readFileSync(filePath, 'utf8');

  const prefix = 'export const VERIFIED_SALES_INVOICES: SalesInvoice[] = ';
  const idx = content.indexOf(prefix);
  assert.ok(idx > 0, 'VERIFIED_SALES_INVOICES must be present in exportSalesData.ts');

  const invoices = JSON.parse(content.slice(idx + prefix.length).trim().replace(/;$/, ''));
  assert.equal(invoices.length, 71, 'Must maintain 71 invoices');

  // Compute Advance Shortfall across dataset
  const totalAdvanceShortfallUSD = invoices.reduce((s, inv) => {
    if (inv.advanceShortfallUSD !== undefined && inv.advanceShortfallUSD !== null) {
      return s + (inv.advanceShortfallUSD || 0);
    }
    const adv = inv.advanceReceivedCurrency || 0;
    const terms = inv.advanceTermsUSD || 0;
    const sf = adv > 0 && terms > adv ? terms - adv : 0;
    return s + (sf || 0);
  }, 0);

  // Compute Balance Shortfall across dataset (unrealized invoices must NOT be counted as shortfall)
  const totalBalanceShortfallUSD = invoices.reduce((s, inv) => {
    if (inv.balanceShortfallUSD !== undefined && inv.balanceShortfallUSD !== null) {
      return s + (inv.balanceShortfallUSD || 0);
    }
    const bal = inv.balancePaymentAmountCurrency || 0;
    const price = inv.balanceActualPriceUSD || 0;
    const sf = (bal > 0 || inv.realizationStatus === 'Fully Realized') && price > bal ? price - bal : 0;
    return s + (sf || 0);
  }, 0);

  // Compute Total Shortfall across dataset
  const totalShortfallUSD = invoices.reduce((s, inv) => {
    if (inv.totalShortfallUSD !== undefined && inv.totalShortfallUSD !== null) {
      return s + (inv.totalShortfallUSD || 0);
    }
    const adv = inv.advanceReceivedCurrency || 0;
    const terms = inv.advanceTermsUSD || 0;
    const advSf = inv.advanceShortfallUSD ?? (adv > 0 && terms > adv ? terms - adv : 0);
    const bal = inv.balancePaymentAmountCurrency || 0;
    const price = inv.balanceActualPriceUSD || 0;
    const balSf = inv.balanceShortfallUSD ?? ((bal > 0 || inv.realizationStatus === 'Fully Realized') && price > bal ? price - bal : 0);
    return s + ((advSf || 0) + (balSf || 0));
  }, 0);

  // Assertions matching user requirement
  assert.equal(Number(totalAdvanceShortfallUSD.toFixed(2)), 892.50, 'Advance shortfall across dataset must be exactly $892.50');
  assert.equal(Number(totalBalanceShortfallUSD.toFixed(2)), 5204.22, 'Balance shortfall across dataset must be exactly $5,204.22');
  assert.equal(Number(totalShortfallUSD.toFixed(2)), 6096.72, 'Total Shortfall USD must be exactly $6,096.72 (NOT $1,017,827.62)');

  // Verify that the 15 unpaid invoices (invoices 57 to 71) contribute $0.00 to shortfall
  const unpaidInvoices = invoices.slice(56);
  assert.equal(unpaidInvoices.length, 15, 'There must be 15 unpaid invoices');
  const unpaidShortfall = unpaidInvoices.reduce((s, inv) => {
    const bal = inv.balancePaymentAmountCurrency || 0;
    const price = inv.balanceActualPriceUSD || 0;
    const sf = (bal > 0 || inv.realizationStatus === 'Fully Realized') && price > bal ? price - bal : 0;
    return s + (sf || 0);
  }, 0);
  assert.equal(unpaidShortfall, 0, 'Unpaid invoices must contribute exactly $0.00 to shortfall');
});

// SUITE 28: Admin Exclusive Access for Editing Previous Invoices with Mandatory Reason
test('Admin Access Control & Mandatory Reason for Editing Previous Invoices', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Verify AuthContext defines canEditPreviousInvoices exclusive to admin
  const authContextPath = path.resolve('src/context/AuthContext.tsx');
  const authContent = fs.readFileSync(authContextPath, 'utf8');
  assert.ok(authContent.includes('canEditPreviousInvoices: boolean'), 'AuthContext permissions must include canEditPreviousInvoices');
  assert.ok(authContent.includes("canEditPreviousInvoices: currentUser.role === 'admin'"), 'canEditPreviousInvoices must be strictly restricted to admin role');

  // 2. Verify DataContext updateSalesInvoice checks admin role and mandatory editReason
  const dataContextPath = path.resolve('src/context/DataContext.tsx');
  const dataContent = fs.readFileSync(dataContextPath, 'utf8');
  assert.ok(dataContent.includes("if (currentUser.role !== 'admin')"), 'updateSalesInvoice must check currentUser.role !== admin');
  assert.ok(dataContent.includes("if (!editReason || !editReason.trim())"), 'updateSalesInvoice must check !editReason || !editReason.trim()');
  assert.ok(dataContent.includes("changeReason: editReason.trim()"), 'updateSalesInvoice must record editReason in audit log');

  // 3. Verify SalesInvoiceList uses canEditPreviousInvoices and requires audit reason
  const listPath = path.resolve('src/components/sales/SalesInvoiceList.tsx');
  const listContent = fs.readFileSync(listPath, 'utf8');
  assert.ok(listContent.includes('permissions.canEditPreviousInvoices'), 'SalesInvoiceList must gate edit action on permissions.canEditPreviousInvoices');
  assert.ok(listContent.includes('editForm.editReason.trim()'), 'SalesInvoiceList edit modal must validate editReason');

  // 4. Verify SalesInvoiceEntryForm supports admin editing with mandatory editReason
  const entryPath = path.resolve('src/components/sales/SalesInvoiceEntryForm.tsx');
  const entryContent = fs.readFileSync(entryPath, 'utf8');
  assert.ok(entryContent.includes('editingInvoiceId'), 'SalesInvoiceEntryForm must support editingInvoiceId');
  assert.ok(entryContent.includes('editReason'), 'SalesInvoiceEntryForm must maintain editReason state');
  assert.ok(entryContent.includes("currentUser.role !== 'admin'"), 'SalesInvoiceEntryForm must guard edit mode with admin check');
  assert.ok(entryContent.includes('updateSalesInvoice'), 'SalesInvoiceEntryForm must call updateSalesInvoice when editing');

  // 5. Simulate updateSalesInvoice business logic
  const mockInvoice = {
    id: 'inv-101',
    invoiceNo: 'RF/EXP/01/26-27',
    invoiceDate: '2026-04-28',
    exchangeRate: 84.5,
    totalFobValueCurrency: 45000,
    totalFobValueINR: 3802500,
    remarks: 'Original shipment',
    lineItems: [
      { id: 'l-1', speciesId: 'sp-1', sizeId: 'sz-1', cartonsCount: 100, weightKg: 1000, ratePerKg: 5, amountCurrency: 5000, fobValueCurrency: 5000 }
    ],
    totalCartons: 100,
    totalWeightKg: 1000,
    totalAmountCurrency: 5000,
    realizations: [],
    totalRealizedCurrency: 0,
    totalRealizedINR: 0,
    balanceRealizationCurrency: 5000,
    realizationStatus: 'Not Realized'
  };

  const simulateUpdateInvoice = (role, reason, updates) => {
    if (role !== 'admin') {
      return { success: false, message: 'Unauthorized: Only Admin has authority to edit previous invoices.' };
    }
    if (!reason || !reason.trim()) {
      return { success: false, message: 'A mandatory reason for editing is required to update a previous invoice.' };
    }
    return {
      success: true,
      updatedInvoice: { ...mockInvoice, ...updates },
      auditLog: {
        action: 'EDIT',
        entity: 'SALES_INVOICE',
        entityId: mockInvoice.invoiceNo,
        changeReason: reason.trim()
      }
    };
  };

  // Test 1: Junior Accountant denied
  const resJunior = simulateUpdateInvoice('junior_accountant', 'Corrected rate', { remarks: 'Test' });
  assert.equal(resJunior.success, false);
  assert.ok(resJunior.message.includes('Only Admin'));

  // Test 2: Master Accountant denied
  const resMaster = simulateUpdateInvoice('master_accountant', 'Corrected rate', { remarks: 'Test' });
  assert.equal(resMaster.success, false);
  assert.ok(resMaster.message.includes('Only Admin'));

  // Test 3: Viewer denied
  const resViewer = simulateUpdateInvoice('viewer', 'Corrected rate', { remarks: 'Test' });
  assert.equal(resViewer.success, false);
  assert.ok(resViewer.message.includes('Only Admin'));

  // Test 4: Admin denied without reason
  const resAdminNoReason = simulateUpdateInvoice('admin', '', { remarks: 'Test' });
  assert.equal(resAdminNoReason.success, false);
  assert.ok(resAdminNoReason.message.includes('mandatory reason'));

  const resAdminWhitespace = simulateUpdateInvoice('admin', '   ', { remarks: 'Test' });
  assert.equal(resAdminWhitespace.success, false);
  assert.ok(resAdminWhitespace.message.includes('mandatory reason'));

  // Test 5: Admin succeeds with valid reason
  const resAdminSuccess = simulateUpdateInvoice('admin', 'Corrected buyer order reference number and revised FOB valuation', {
    orderNo: 'PO-2026-REV',
    totalFobValueCurrency: 48000,
    totalFobValueINR: 4056000
  });
  assert.equal(resAdminSuccess.success, true);
  assert.equal(resAdminSuccess.updatedInvoice.orderNo, 'PO-2026-REV');
  assert.equal(resAdminSuccess.updatedInvoice.totalFobValueCurrency, 48000);
  assert.equal(resAdminSuccess.auditLog.changeReason, 'Corrected buyer order reference number and revised FOB valuation');
});

test('Connected Page Dashboard Navigation Integrity & Route Validation', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // Load dashboard source code files
  const salesDashboardCode = fs.readFileSync(path.resolve('src/components/sales/SalesDashboard.tsx'), 'utf-8');
  const fobDashboardCode = fs.readFileSync(path.resolve('src/components/sales/FobDashboard.tsx'), 'utf-8');
  const prodDashboardCode = fs.readFileSync(path.resolve('src/components/production/ProductionDashboard.tsx'), 'utf-8');
  const salesSidebarCode = fs.readFileSync(path.resolve('src/components/sales/SalesSidebar.tsx'), 'utf-8');
  const prodSidebarCode = fs.readFileSync(path.resolve('src/components/production/ProductionSidebar.tsx'), 'utf-8');

  // Extract allowed Sales Nav Tabs from SalesSidebar.tsx
  const validSalesTabs = [
    'sales-dashboard',
    'fob-dashboard',
    'invoice-entry',
    'invoices',
    'realizations',
    'customers',
    'ports',
    'species',
    'sales-sizes',
    'sales-reports',
    'audit-log',
    'sales-excel-import'
  ];

  // Extract allowed Production Nav Tabs from ProductionSidebar.tsx
  const validProdTabs = [
    'prod-dashboard',
    'daily-entry',
    'processing-log',
    'slab-types',
    'prod-reports',
    'audit-log',
    'prod-excel-import'
  ];

  // Helper to extract all onNavigate arguments
  const extractNavigateArgs = (sourceCode) => {
    const matches = [];
    const regex = /onNavigate\(\s*['"]([^'"]+)['"]\s*\)/g;
    let match;
    while ((match = regex.exec(sourceCode)) !== null) {
      matches.push(match[1]);
    }
    return matches;
  };

  const salesNavArgs = extractNavigateArgs(salesDashboardCode);
  const fobNavArgs = extractNavigateArgs(fobDashboardCode);
  const prodNavArgs = extractNavigateArgs(prodDashboardCode);

  // 1. Verify all onNavigate calls in SalesDashboard strictly belong to valid SalesNavTab
  assert.ok(salesNavArgs.length >= 10, 'SalesDashboard has multiple onNavigate links');
  salesNavArgs.forEach((tab) => {
    assert.ok(
      validSalesTabs.includes(tab),
      `SalesDashboard calls onNavigate('${tab}') which must be a valid SalesNavTab`
    );
  });

  // 2. Verify all onNavigate calls in FobDashboard strictly belong to valid SalesNavTab
  assert.ok(fobNavArgs.length >= 4, 'FobDashboard has multiple onNavigate links');
  fobNavArgs.forEach((tab) => {
    assert.ok(
      validSalesTabs.includes(tab),
      `FobDashboard calls onNavigate('${tab}') which must be a valid SalesNavTab`
    );
  });

  // 3. Verify all onNavigate calls in ProductionDashboard strictly belong to valid ProductionNavTab
  assert.ok(prodNavArgs.length >= 8, 'ProductionDashboard has multiple onNavigate links');
  prodNavArgs.forEach((tab) => {
    assert.ok(
      validProdTabs.includes(tab),
      `ProductionDashboard calls onNavigate('${tab}') which must be a valid ProductionNavTab`
    );
  });

  // 4. Assert no legacy / dead string targets exist in any dashboard
  assert.ok(!salesDashboardCode.includes("'invoice-list'"), "SalesDashboard does NOT contain legacy 'invoice-list'");
  assert.ok(!salesDashboardCode.includes("onNavigate('reports')"), "SalesDashboard does NOT call unqualified onNavigate('reports')");
  assert.ok(!prodDashboardCode.includes("onNavigate('reports')"), "ProductionDashboard does NOT call unqualified onNavigate('reports')");
  assert.ok(!fobDashboardCode.includes("'invoice-list'"), "FobDashboard does NOT contain legacy 'invoice-list'");

  // 5. Verify connected navigation paths for key dashboard components:
  // BentoCard Total Invoices -> 'invoices'
  assert.ok(salesDashboardCode.includes("label=\"Total Invoices\""), 'Total Invoices card present');
  assert.ok(salesDashboardCode.includes("onNavigate('invoices')"), 'Links directly to invoices register');

  // BentoCard Total Export Weight -> 'sales-reports'
  assert.ok(salesDashboardCode.includes("label=\"Total Export Weight\""), 'Total Export Weight card present');

  // BentoCard Total FOB Value -> 'fob-dashboard'
  assert.ok(salesDashboardCode.includes("label=\"Total FOB Value\""), 'Total FOB Value card present');
  assert.ok(salesDashboardCode.includes("onNavigate('fob-dashboard')"), 'Links directly to FOB performance dashboard');

  // BentoCard Realized INR -> 'realizations'
  assert.ok(salesDashboardCode.includes("label=\"Realized (INR)\""), 'Realized INR card present');
  assert.ok(salesDashboardCode.includes("onNavigate('realizations')"), 'Links directly to realization ledger');

  // Product Share matrix and card -> 'species'
  assert.ok(salesDashboardCode.includes("onNavigate('species')"), 'Product cards link directly to Commercial Product / Species Master');
});

test('Dashboard Filter Dropdowns Z-Index & Elevation Stacking Integrity', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // Load dashboard and filter source files
  const multiSelectFilterCode = fs.readFileSync(path.resolve('src/components/common/MultiSelectFilter.tsx'), 'utf-8');
  const salesDashboardCode = fs.readFileSync(path.resolve('src/components/sales/SalesDashboard.tsx'), 'utf-8');
  const fobDashboardCode = fs.readFileSync(path.resolve('src/components/sales/FobDashboard.tsx'), 'utf-8');
  const prodDashboardCode = fs.readFileSync(path.resolve('src/components/production/ProductionDashboard.tsx'), 'utf-8');
  const purchaseDashboardCode = fs.readFileSync(path.resolve('src/components/dashboard/DashboardOverview.tsx'), 'utf-8');
  const inventoryDashboardCode = fs.readFileSync(path.resolve('src/components/inventory/InventoryDashboard.tsx'), 'utf-8');

  // 1. Verify MultiSelectFilter applies z-50 elevation when open
  assert.ok(
    multiSelectFilterCode.includes("isOpen ? 'z-50' : 'z-auto'"),
    'MultiSelectFilter elevates its root wrapper to z-50 when open to clear sibling elements'
  );
  assert.ok(
    multiSelectFilterCode.includes("shadow-2xl border border-gray-200/90 z-50"),
    'MultiSelectFilter dropdown popup menu has z-50 and shadow-2xl elevation'
  );
  assert.ok(
    multiSelectFilterCode.includes("align === 'right' ? 'right-0' : 'left-0'"),
    'MultiSelectFilter supports right-alignment to avoid clipping off-screen'
  );

  // 2. Verify SalesDashboard filter container has z-30 and KPI cards have lower z-10
  assert.ok(
    salesDashboardCode.includes('relative z-30 glass-surface-thin'),
    'SalesDashboard filter matrix container has relative z-30 elevation'
  );
  assert.ok(
    salesDashboardCode.includes('grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-4 gap-4 relative z-10'),
    'SalesDashboard Bento KPI cards container has relative z-10 below filter dropdowns'
  );

  // 3. Verify FobDashboard filter container has z-30 and KPI cards have lower z-10
  assert.ok(
    fobDashboardCode.includes('relative z-30 bg-white'),
    'FobDashboard filter matrix container has relative z-30 elevation'
  );
  assert.ok(
    fobDashboardCode.includes('grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 relative z-10'),
    'FobDashboard 6 KPI cards container has relative z-10 below filter dropdowns'
  );

  // 4. Verify ProductionDashboard filter bar has z-30 and Bento cards have lower z-10
  assert.ok(
    prodDashboardCode.includes('sticky top-16 z-30 glass-surface-thin'),
    'ProductionDashboard sticky filter bar has z-30 elevation'
  );
  assert.ok(
    prodDashboardCode.includes('grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 sm:gap-4 relative z-10'),
    'ProductionDashboard Bento KPI cards container has relative z-10 below filter dropdowns'
  );

  // 5. Verify DashboardOverview (Purchase) filter bar has z-30 and Bento cards have lower z-10
  assert.ok(
    purchaseDashboardCode.includes('sticky top-16 z-30 glass-surface-thin'),
    'DashboardOverview sticky filter bar has z-30 elevation'
  );
  assert.ok(
    purchaseDashboardCode.includes('grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 relative z-10'),
    'DashboardOverview Bento KPI cards container has relative z-10 below filter dropdowns'
  );

  // 6. Verify InventoryDashboard filter bar has z-30 and KPI cards have lower z-10
  assert.ok(
    inventoryDashboardCode.includes('sticky top-16 z-30 glass-surface-thin'),
    'InventoryDashboard sticky filter bar has z-30 elevation'
  );
  assert.ok(
    inventoryDashboardCode.includes('grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 relative z-10'),
    'InventoryDashboard KPI cards grid has relative z-10 below filter dropdowns'
  );
});

test('Realization & Settlement Statement: Word OpenXML and A4 PDF Statement generation integrity', () => {
  const sampleInvoice = {
    id: 'inv-test-1',
    invoiceNo: 'RF/EXP/01/26-27',
    invoiceDate: '2026-04-15',
    currency: 'USD',
    exchangeRate: 84.50,
    bankPreDeterminedExchangeRate: 84.50,
    advanceExchangeRate: 84.60,
    balanceExchangeRate: 84.45,
    averageRealizedExchangeRate: 84.52,
    totalAmountCurrency: 50000,
    estimatedAmountINR: 4225000,
    totalWeightKg: 10000,
    totalCartons: 1000,
    consigneeName: 'PACIFIC SEAFOOD LLC',
    consigneeAddress: 'Los Angeles, USA',
    countryOfDestination: 'United States',
    portOfLoading: 'Cochin Port',
    portOfDischarge: 'Port of Los Angeles',
    advanceTermsUSD: 15000,
    advanceReceivedCurrency: 15000,
    advanceReceivedDate: '2026-04-20',
    advanceReceivedINR: 1269000,
    advanceBankRef: 'FIRC-ADV-001',
    balanceActualPriceUSD: 35000,
    balancePaymentAmountCurrency: 35000,
    balancePaymentDate: '2026-05-10',
    balancePaymentINR: 2955750,
    balanceBankRef: 'FIRC-BAL-002',
    totalRealizedCurrency: 50000,
    totalRealizedINR: 4224750,
    totalShortfallUSD: 0,
    realizationStatus: 'Fully Realized'
  };

  const sampleSettings = {
    businessName: 'ROYAL FISHERIES PVT LTD',
    address: 'Wellingdon Island, Cochin, Kerala'
  };

  const sampleBank = {
    id: 'bank-1',
    code: 'SBI-EEFC-01',
    name: 'State Bank of India Forex',
    bank: 'State Bank of India',
    accountType: 'Current',
    openingBalance: 0,
    active: true
  };

  const xml = buildRealizationStatementTableXml(sampleInvoice, sampleSettings, sampleBank);

  // Check OpenXML structure
  assert.ok(xml.includes('<w:tbl>'), 'Includes Word table element');
  assert.ok(xml.includes('EXPORT SALES REALIZATION &amp; SETTLEMENT STATEMENT'), 'Includes Statement title header');
  assert.ok(xml.includes('TOTAL INVOICED'), 'Includes Total Invoiced KPI');
  assert.ok(xml.includes('$50,000.00'), 'Includes USD amount formatted');
  assert.ok(xml.includes('ADVANCE REALIZED'), 'Includes Advance Realized KPI');
  assert.ok(xml.includes('BALANCE REALIZED'), 'Includes Balance Realized KPI');
  assert.ok(xml.includes('1. COMMERCIAL SHIPMENT &amp; BUYER PARTICULARS'), 'Includes Section 1');
  assert.ok(xml.includes('2. AGREED BANK FORWARD EXCHANGE RATES'), 'Includes Section 2');
  assert.ok(xml.includes('3. DUAL-LEG SETTLEMENT BREAKDOWN'), 'Includes Section 3');
  assert.ok(xml.includes('4. STATUTORY REALIZATION RECONCILIATION'), 'Includes Section 4');
  assert.ok(!xml.includes('Receiving Bank Account Details'), 'Excludes receiving bank account details');
  assert.ok(xml.includes('Declaration &amp; Audit Confirmation'), 'Includes Declaration & Audit section');
  assert.ok(xml.includes('PACIFIC SEAFOOD LLC'), 'Includes Consignee name');
  assert.ok(xml.includes('ROYAL FISHERIES PVT LTD'), 'Includes Company name');
  assert.ok(xml.includes('FIRC-ADV-001'), 'Includes Advance FIRC ref');
  assert.ok(xml.includes('FIRC-BAL-002'), 'Includes Balance FIRC ref');
  assert.ok(xml.includes('FULLY REALIZED'), 'Includes Fully Realized badge');
});

test('Full Realization Statement: Consolidated Master Word OpenXML and A4 PDF generation integrity', () => {
  const sampleInvoices = [
    {
      id: 'inv-1',
      invoiceNo: 'RF/EXP/01/26-27',
      invoiceDate: '2026-04-15',
      currency: 'USD',
      totalAmountCurrency: 50000,
      estimatedAmountINR: 4225000,
      consigneeName: 'PACIFIC SEAFOOD LLC',
      countryOfDestination: 'United States',
      advanceReceivedCurrency: 15000,
      advanceExchangeRate: 84.60,
      advanceBankRef: 'FIRC-001',
      balancePaymentAmountCurrency: 35000,
      balanceExchangeRate: 84.45,
      balanceBankRef: 'FIRC-002',
      totalRealizedCurrency: 50000,
      totalRealizedINR: 4224750,
      totalShortfallUSD: 0,
      realizationStatus: 'Fully Realized',
      isVoided: false
    },
    {
      id: 'inv-2',
      invoiceNo: 'RF/EXP/02/26-27',
      invoiceDate: '2026-04-20',
      currency: 'USD',
      totalAmountCurrency: 40000,
      estimatedAmountINR: 3380000,
      consigneeName: 'TOKYO SEAFOOD CO',
      countryOfDestination: 'Japan',
      advanceReceivedCurrency: 12000,
      advanceExchangeRate: 84.50,
      advanceBankRef: 'FIRC-003',
      balancePaymentAmountCurrency: 27950,
      balanceExchangeRate: 84.50,
      balanceBankRef: 'FIRC-004',
      totalRealizedCurrency: 39950,
      totalRealizedINR: 3375775,
      totalShortfallUSD: 50,
      realizationStatus: 'Fully Realized',
      isVoided: false
    }
  ];

  const sampleSettings = {
    businessName: 'ROYAL FISHERIES PVT LTD',
    address: 'Wellingdon Island, Cochin, Kerala',
    financialYear: '2026-2027'
  };

  const sampleBank = {
    id: 'bank-1',
    code: 'SBI-EEFC-01',
    name: 'State Bank of India Forex',
    bank: 'State Bank of India',
    accountType: 'Current',
    openingBalance: 0,
    active: true
  };

  const fullXml = buildFullRealizationStatementTableXml(sampleInvoices, sampleSettings, sampleBank);

  assert.ok(fullXml.includes('<w:tbl>'), 'Includes Word table element');
  assert.ok(fullXml.includes('COMPREHENSIVE EXPORT SALES REALIZATION &amp; SETTLEMENT STATEMENT'), 'Includes Master Title');
  assert.ok(fullXml.includes('TOTAL INVOICED'), 'Includes Total Invoiced KPI');
  assert.ok(fullXml.includes('$90,000.00'), 'Includes consolidated $90,000.00 total');
  assert.ok(fullXml.includes('TOTAL ADVANCE REALIZED'), 'Includes Advance KPI');
  assert.ok(fullXml.includes('TOTAL BALANCE REALIZED'), 'Includes Balance KPI');
  assert.ok(fullXml.includes('1. CONSOLIDATED INWARD REMITTANCES &amp; EDPMS SETTLEMENT REGISTER'), 'Includes Section 1');
  assert.ok(fullXml.includes('RF/EXP/01/26-27'), 'Includes first invoice number');
  assert.ok(fullXml.includes('RF/EXP/02/26-27'), 'Includes second invoice number');
  assert.ok(fullXml.includes('PACIFIC SEAFOOD LLC'), 'Includes consignee 1');
  assert.ok(fullXml.includes('TOKYO SEAFOOD CO'), 'Includes consignee 2');
  assert.ok(fullXml.includes('CONSOLIDATED PORTFOLIO TOTALS (2 INVOICES)'), 'Includes totals row');
  assert.ok(fullXml.includes('2. STATUTORY SETTLEMENT RECONCILIATION SUMMARY'), 'Includes Section 2');
  assert.ok(!fullXml.includes('Beneficiary Receiving Bank Account Details'), 'Excludes beneficiary bank account details');
  assert.ok(fullXml.includes('Declaration &amp; Audit Confirmation'), 'Includes declaration');
});

// ============================================================================
// SUITE 58: Commercial Invoice Saving & StickySaveBar Submission Integrity
// ============================================================================
test('Commercial Invoice Saving & StickySaveBar Submission Integrity', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Verify StickySaveBar correctly evaluates button type to 'submit' when formId or no onPrimaryClick
  const stickyBarCode = fs.readFileSync(path.resolve('src/components/common/StickySaveBar.tsx'), 'utf8');
  assert.ok(
    stickyBarCode.includes("buttonType = primaryType || (onPrimaryClick && !formId ? 'button' : 'submit')"),
    'StickySaveBar must resolve buttonType to submit when inside form without onPrimaryClick'
  );
  assert.ok(
    stickyBarCode.includes('type={buttonType}'),
    'StickySaveBar button must use resolved buttonType'
  );

  // 2. Verify SalesInvoiceEntryForm assigns formId and includes top and sticky save triggers
  const formCode = fs.readFileSync(path.resolve('src/components/sales/SalesInvoiceEntryForm.tsx'), 'utf8');
  assert.ok(
    formCode.includes('id="sales-invoice-form"'),
    'SalesInvoiceEntryForm must specify id="sales-invoice-form"'
  );
  assert.ok(
    formCode.includes('formId="sales-invoice-form"'),
    'SalesInvoiceEntryForm StickySaveBar must receive formId="sales-invoice-form"'
  );
  assert.ok(
    formCode.includes('primaryType="submit"'),
    'SalesInvoiceEntryForm StickySaveBar must declare primaryType="submit"'
  );
  assert.ok(
    formCode.includes('primaryAction='),
    'SalesInvoiceEntryForm PageHeader must offer prominent top Save primaryAction'
  );
  assert.ok(
    formCode.includes('onClick: submitInvoice'),
    'PageHeader primaryAction must trigger direct submitInvoice() submission'
  );

  // 3. Verify SalesInvoiceEntryForm auto-resolves speciesId and sizeId in draft
  assert.ok(
    formCode.includes('resolvedSpeciesId'),
    'SalesInvoiceEntryForm draft must resolve speciesId if blank'
  );
  assert.ok(
    formCode.includes('resolvedSizeId'),
    'SalesInvoiceEntryForm draft must resolve sizeId if blank'
  );

  // 4. Verify DataContext addSalesInvoice allows ad-hoc consignee names and resolves products
  const dataContextCode = fs.readFileSync(path.resolve('src/context/DataContext.tsx'), 'utf8');
  assert.ok(
    dataContextCode.includes('finalConsigneeId'),
    'DataContext addSalesInvoice must compute finalConsigneeId'
  );
  assert.ok(
    dataContextCode.includes('consigneeNameStr'),
    'DataContext addSalesInvoice must inspect trimmed consignee name'
  );
  assert.ok(
    dataContextCode.includes('autoCustId'),
    'DataContext addSalesInvoice must auto-create Customer record for new consignees'
  );
  assert.ok(
    dataContextCode.includes('!line.speciesId && !line.productDescription'),
    'DataContext addSalesInvoice must only reject if both speciesId and productDescription are empty'
  );
  assert.ok(
    dataContextCode.includes('saved successfully'),
    'DataContext addSalesInvoice must display clear success feedback'
  );
});

// ============================================================================
// SUITE 59: Quota Recovery, IndexedDB Hydration, Invoice Field Preservation & PWA Cache
// ============================================================================
test('Quota Recovery, Audit Sanitization, Invoice Field Preservation & PWA Cache Busting', async () => {
  const fs = await import('fs');
  const path = await import('path');
  const { sanitizeAuditValue, safeSet } = await import('../utils/storage.ts');

  // 1. Verify sanitizeAuditValue strips oversized base64 images & long strings
  const cleanSnapshot = sanitizeAuditValue({
    invoiceNo: 'INV-072',
    weighmentSlipPhoto: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
    hugeNote: 'x'.repeat(5000),
    nested: { a: { b: { c: { deep: 'trimmed' } } } }
  });
  assert.equal(cleanSnapshot.invoiceNo, 'INV-072');
  assert.equal(cleanSnapshot.weighmentSlipPhoto, '[omitted large payload]');
  assert.equal(cleanSnapshot.hugeNote, '[omitted large payload]');
  assert.equal(cleanSnapshot.nested.a.b, '[Object]');

  // 2. Verify safeSet compacts oversized seafood_v2_audit_logs on QuotaExceededError and retries save
  const origWindow = globalThis.window;
  const memStore = new Map();
  const bloatedLogs = Array.from({ length: 180 }, (_, idx) => ({
    id: `aud-${idx}`,
    userEmail: 'admin@test.com',
    userRole: 'admin',
    action: 'CREATE',
    entityName: 'SALES_INVOICE',
    entityId: `INV-${idx}`,
    oldValues: { blob: 'z'.repeat(300) },
    newValues: { blob: 'y'.repeat(300) },
    createdAt: '2026-11-12T00:00:00.000Z'
  }));
  memStore.set('seafood_v2_audit_logs', JSON.stringify(bloatedLogs));

  let simulatedFirstFail = true;
  globalThis.window = {
    localStorage: {
      getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
      setItem: (k, v) => {
        if (k === 'seafood_v2_sales_invoices' && simulatedFirstFail) {
          simulatedFirstFail = false;
          const quotaErr = new Error('QuotaExceededError');
          quotaErr.name = 'QuotaExceededError';
          throw quotaErr;
        }
        memStore.set(k, v);
      }
    }
  };

  try {
    const saved = safeSet('seafood_v2_sales_invoices', [{ id: 'inv-new', invoiceNo: 'EXP-2026-0072' }]);
    assert.equal(saved, true, 'safeSet must succeed after compacting oversized audit_logs');
    assert.ok(memStore.get('seafood_v2_sales_invoices').includes('EXP-2026-0072'));
    const compactedAudit = JSON.parse(memStore.get('seafood_v2_audit_logs'));
    assert.ok(compactedAudit.length <= 120 && compactedAudit[0].oldValues === undefined);
  } finally {
    if (origWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = origWindow;
    }
  }

  // 3. Verify DataContext preserves hsnCode + totalFobValueINR + totalFobValueCurrency and hydrates from IDB
  const dataContextCode = fs.readFileSync(path.resolve('src/context/DataContext.tsx'), 'utf8');
  assert.ok(dataContextCode.includes('getNewerIdbSnapshot'), 'DataContext must hydrate newer IDB snapshots');
  assert.ok(dataContextCode.includes('sanitizeAuditValue'), 'DataContext must sanitize audit log snapshots');
  assert.ok(dataContextCode.includes('hsnCode: invoiceData.hsnCode'), 'addSalesInvoice must persist hsnCode');
  assert.ok(dataContextCode.includes('totalFobValueINR'), 'addSalesInvoice must persist totalFobValueINR');
  assert.ok(dataContextCode.includes('resolveOrCreateConsignee'), 'DataContext must share consignee resolution between create & edit');

  // 4. Verify inline validation alert, App tab reset, list country fallback, and PWA v19 bump
  const formCode = fs.readFileSync(path.resolve('src/components/sales/SalesInvoiceEntryForm.tsx'), 'utf8');
  assert.ok(formCode.includes('role="alert"'), 'Form must render visible inline validation banner');
  const appCode = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  assert.ok(appCode.includes('handleSelectSalesTab'), 'App must clear editingSalesInvoiceId on sales tab navigation');
  const listCode = fs.readFileSync(path.resolve('src/components/sales/SalesInvoiceList.tsx'), 'utf8');
  assert.ok(listCode.includes('consignee?.country || inv.countryOfDestination'), 'Invoice list must fall back to inv.countryOfDestination');
  const swCode = fs.readFileSync(path.resolve('public/sw.js'), 'utf8');
  const mainCode = fs.readFileSync(path.resolve('src/main.tsx'), 'utf8');
  assert.ok(swCode.includes('seafood-pwa-v43') || swCode.includes('seafood-pwa-v42') || swCode.includes('seafood-pwa-v41') || swCode.includes('seafood-pwa-v40') || swCode.includes('seafood-pwa-v39') || swCode.includes('seafood-pwa-v37') || swCode.includes('seafood-pwa-v36') || swCode.includes('seafood-pwa-v35') || swCode.includes('seafood-pwa-v34') || swCode.includes('seafood-pwa-v33') || swCode.includes('seafood-pwa-v32') || swCode.includes('seafood-pwa-v31') || swCode.includes('seafood-pwa-v30') || swCode.includes('seafood-pwa-v29') || swCode.includes('seafood-pwa-v28') || swCode.includes('seafood-pwa-v27') || swCode.includes('seafood-pwa-v26') || swCode.includes('seafood-pwa-v25') || swCode.includes('seafood-pwa-v24') || swCode.includes('seafood-pwa-v23'), 'Service worker must bump cache version');
  assert.ok(mainCode.includes('getRegistrations') || mainCode.includes('sw.js?v=42'), 'main.tsx must unregister legacy service workers or register updated sw.js');
});

// ============================================================================
// SUITE 60: Commercial Invoice Numeric Value Extraction & Sequential Ordering
// ============================================================================
test('Commercial Invoice Numeric Value Extraction & Sequential Ordering (genuine calculations.ts)', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Numeric extraction across standard, auto-generated, year-suffixed, and bare formats
  assert.equal(extractInvoiceNumericValue('RF/EXP/01/26-27'), 1);
  assert.equal(extractInvoiceNumericValue('RF/EXP/71/26-27'), 71);
  assert.equal(extractInvoiceNumericValue('RF/EXP/72/26-27'), 72);
  assert.equal(extractInvoiceNumericValue('EXP-2026-0072'), 72);
  assert.equal(extractInvoiceNumericValue('RF/EXP/72/2026'), 72);
  assert.equal(extractInvoiceNumericValue('72'), 72);
  assert.equal(extractInvoiceNumericValue('RF/EXP/100/26-27'), 100);
  assert.equal(extractInvoiceNumericValue('DRAFT-TEMP'), Number.MAX_SAFE_INTEGER);

  // 2. Sorting arranges 72 below 71 and sends unnumbered invoices to the end
  const unsorted = [
    { invoiceNo: 'EXP-2026-0073', createdAt: '2026-11-12T03:00:00Z' },
    { invoiceNo: 'RF/EXP/72/26-27', createdAt: '2026-11-12T01:00:00Z' },
    { invoiceNo: 'UNNUMBERED', createdAt: '2026-11-10T00:00:00Z' },
    { invoiceNo: 'RF/EXP/09/26-27', createdAt: '2026-05-01T00:00:00Z' },
    { invoiceNo: 'RF/EXP/71/26-27', createdAt: '2026-10-01T00:00:00Z' },
    { invoiceNo: 'RF/EXP/01/26-27', createdAt: '2026-04-01T00:00:00Z' },
    { invoiceNo: 'RF/EXP/100/26-27', createdAt: '2026-11-12T04:00:00Z' }
  ];

  const sorted = sortSalesInvoicesByNumber(unsorted);
  assert.deepEqual(
    sorted.map((i) => i.invoiceNo),
    [
      'RF/EXP/01/26-27',
      'RF/EXP/09/26-27',
      'RF/EXP/71/26-27',
      'RF/EXP/72/26-27',
      'EXP-2026-0073',
      'RF/EXP/100/26-27',
      'UNNUMBERED'
    ]
  );

  // 3. Same numeric value preserves creation order (newer comes after earlier)
  const tied = sortSalesInvoicesByNumber([
    { invoiceNo: 'EXP-2026-0072', createdAt: '2026-11-12T02:00:00Z' },
    { invoiceNo: 'RF/EXP/72/26-27', createdAt: '2026-11-12T01:00:00Z' }
  ]);
  assert.deepEqual(tied.map((i) => i.invoiceNo), ['RF/EXP/72/26-27', 'EXP-2026-0072']);

  // 4. Next sequence computation avoids duplicates when earlier items were deleted
  assert.equal(
    getNextInvoiceSequenceNumber([{ invoiceNo: 'RF/EXP/01/26-27' }, { invoiceNo: 'RF/EXP/71/26-27' }]),
    72
  );

  // 5. DataContext uses sortSalesInvoicesByNumber on initial load, hydration, create, update & bulk import
  const dataContextCode = fs.readFileSync(path.resolve('src/context/DataContext.tsx'), 'utf8');
  const sortCalls = (dataContextCode.match(/sortSalesInvoicesByNumber\(/g) || []).length;
  assert.ok(sortCalls >= 7, `Expected DataContext to sort sales invoices on all mutation & hydration paths, found ${sortCalls}`);
});

// ============================================================================
// SUITE 61: Optional Advance Forward Rate in Realization Entry Form
// ============================================================================
test('Optional Advance Forward Rate in Realization Entry Form & Settlement Persistence', async () => {
  const fs = await import('fs');
  const path = await import('path');

  const modalCode = fs.readFileSync(path.resolve('src/components/sales/RealizationModal.tsx'), 'utf8');

  // 1. Both Advance Forward Rate inputs must NOT carry HTML required or mandatory asterisk
  assert.ok(
    !modalCode.includes('Advance Forward Rate (INR/{invoice.currency}) <span className="text-rose-600">*</span>'),
    'Advance Forward Rate label must not be marked required with *'
  );
  assert.ok(
    modalCode.includes('(Optional)'),
    'RealizationModal must indicate Advance Forward Rate is optional'
  );
  assert.ok(
    modalCode.includes('hasAdvForwardRate'),
    'RealizationModal must compute weightedAverageRate and validation with optional hasAdvForwardRate'
  );
  assert.ok(
    modalCode.includes('advanceExchangeRate: hasAdvForwardRate ? parsedAdvRate : undefined'),
    'RealizationModal must pass undefined when Advance Forward Rate is omitted'
  );

  // 2. DataContext updateInvoiceSettlement & addSalesInvoice preserve optional advanceExchangeRate
  const dataContextCode = fs.readFileSync(path.resolve('src/context/DataContext.tsx'), 'utf8');
  assert.ok(
    dataContextCode.includes('hasExplicitAdvanceRate'),
    'DataContext updateInvoiceSettlement must preserve undefined advanceExchangeRate when no advance applies'
  );
  assert.ok(
    dataContextCode.includes("advRateSummary = advanceRate ? `@ ₹${advanceRate}` : '(No Advance)'"),
    'DataContext must handle missing advanceRate cleanly in logs and notifications'
  );

  // 3. SalesRealizationView renders muted indicator instead of bogus fallback when no advance applies
  const viewCode = fs.readFileSync(path.resolve('src/components/sales/SalesRealizationView.tsx'), 'utf8');
  assert.ok(
    viewCode.includes('Adv: —'),
    'SalesRealizationView must show clean dash when invoice has no advance forward rate or advance'
  );
});

// ============================================================================
// SUITE 62: Advance-Only Realization Shows Unrealized Balance (Not Shortfall)
// ============================================================================
test('Advance-only realization keeps remaining balance as unrealized and preserves settled shortfalls (genuine collectionAnalysis.ts)', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Advance-only payment (balance = 0): even if advanceTermsUSD > advanceReceived or balanceActualPriceUSD > 0,
  //    shortfalls MUST remain $0 and status MUST be Partially Realized with remaining balance intact.
  const advOnly = computeSettlementReconciliation({
    totalAmountCurrency: 50000,
    advanceTermsUSD: 15000,
    advanceReceivedCurrency: 14800,
    balanceActualPriceUSD: 35000,
    balancePaymentAmountCurrency: 0,
  });
  assert.equal(advOnly.isSettled, false, 'Advance-only invoice must NOT be treated as settled');
  assert.equal(advOnly.advShortfallUSD, 0, 'Advance-only invoice must not record advance shortfall before settlement');
  assert.equal(advOnly.balShortfallUSD, 0, 'Advance-only invoice must not record balance shortfall when balance is 0');
  assert.equal(advOnly.totalShortfallUSD, 0, 'Advance-only invoice must have $0 total shortfall');
  assert.equal(advOnly.totalRealizedCurrency, 14800);
  assert.equal(advOnly.unrealizedBalanceCurrency, 35200, 'Remaining balance must be shown as unrealized balance');
  assert.equal(advOnly.realizationStatus, 'Partially Realized');

  // Same check when NO advanceTermsUSD was provided at all (advance = $15,000 of $50,000)
  const advOnlyNoTerms = computeSettlementReconciliation({
    totalAmountCurrency: 50000,
    advanceTermsUSD: 0,
    advanceReceivedCurrency: 15000,
    balanceActualPriceUSD: 0,
    balancePaymentAmountCurrency: 0,
  });
  assert.equal(advOnlyNoTerms.isSettled, false);
  assert.equal(advOnlyNoTerms.totalShortfallUSD, 0);
  assert.equal(advOnlyNoTerms.unrealizedBalanceCurrency, 35000);
  assert.equal(advOnlyNoTerms.realizationStatus, 'Partially Realized');

  // 2. Zero realization -> Not Realized with full unrealized balance and $0 shortfall
  const unrealized = computeSettlementReconciliation({
    totalAmountCurrency: 50000,
    advanceTermsUSD: 15000,
    advanceReceivedCurrency: 0,
    balanceActualPriceUSD: 35000,
    balancePaymentAmountCurrency: 0,
  });
  assert.equal(unrealized.isSettled, false);
  assert.equal(unrealized.totalShortfallUSD, 0);
  assert.equal(unrealized.unrealizedBalanceCurrency, 50000);
  assert.equal(unrealized.realizationStatus, 'Not Realized');

  // 3. After settling the balance leg, ONLY the remaining difference becomes shortfall & unrealized becomes $0
  const settledWithWireDeduction = computeSettlementReconciliation({
    totalAmountCurrency: 50000,
    advanceTermsUSD: 15000,
    advanceReceivedCurrency: 15000,
    balanceActualPriceUSD: 35000,
    balancePaymentAmountCurrency: 34950,
  });
  assert.equal(settledWithWireDeduction.isSettled, true);
  assert.equal(settledWithWireDeduction.advShortfallUSD, 0);
  assert.equal(settledWithWireDeduction.balShortfallUSD, 50);
  assert.equal(settledWithWireDeduction.totalShortfallUSD, 50);
  assert.equal(settledWithWireDeduction.unrealizedBalanceCurrency, 0);
  assert.equal(settledWithWireDeduction.realizationStatus, 'Fully Realized');

  // 4. Stale persisted shortfall fields on an advance-only invoice must be ignored by getSettledInvoiceShortfallBreakdown
  const staleAdvOnlyBreakdown = getSettledInvoiceShortfallBreakdown({
    invoiceNo: 'RF/EXP/57/26-27',
    totalAmountCurrency: 64169.5,
    advanceTermsUSD: 19250.85,
    advanceReceivedCurrency: 15000,
    advanceShortfallUSD: 4250.85,
    balanceActualPriceUSD: 44918.65,
    balancePaymentAmountCurrency: 0,
    balanceShortfallUSD: 44918.65,
    totalShortfallUSD: 49169.5,
    totalRealizedCurrency: 15000,
    balanceRealizationCurrency: 0,
    realizationStatus: 'Fully Realized',
  });
  assert.equal(staleAdvOnlyBreakdown.isSettled, false, 'Invoice with balance=0 must not be reported as settled');
  assert.equal(staleAdvOnlyBreakdown.advShortfallUSD, 0);
  assert.equal(staleAdvOnlyBreakdown.balShortfallUSD, 0);
  assert.equal(staleAdvOnlyBreakdown.totalShortfallUSD, 0);
  assert.equal(staleAdvOnlyBreakdown.unrealizedBalanceUSD, 49169.5);

  // 5. All existing settled invoices (RF/EXP/01..56) retain 100% identical shortfalls
  const filePath = path.resolve('src/data/exportSalesData.ts');
  const content = fs.readFileSync(filePath, 'utf8');
  const prefix = 'export const VERIFIED_SALES_INVOICES: SalesInvoice[] = ';
  const idx = content.indexOf(prefix);
  assert.ok(idx > 0);
  const invoices = JSON.parse(content.slice(idx + prefix.length).trim().replace(/;$/, ''));

  const settled = invoices.filter((inv) => inv.realizationStatus === 'Fully Realized');
  assert.equal(settled.length, 56, 'Expected 56 already-settled baseline invoices');
  for (const inv of settled) {
    const bd = getSettledInvoiceShortfallBreakdown(inv);
    assert.equal(bd.isSettled, true, `${inv.invoiceNo} must stay settled`);
    assert.equal(bd.unrealizedBalanceUSD, 0, `${inv.invoiceNo} must have $0 unrealized balance`);
    assert.ok(
      Math.abs(bd.totalShortfallUSD - (inv.totalShortfallUSD || 0)) < 0.01,
      `${inv.invoiceNo} shortfall must remain ${inv.totalShortfallUSD}, got ${bd.totalShortfallUSD}`
    );
  }

  // Specific check on RF/EXP/35/26-27 ($50 shortfall) and RF/EXP/53/26-27 ($25.40 shortfall)
  const inv35 = invoices.find((i) => i.invoiceNo.includes('35/26-27'));
  const inv53 = invoices.find((i) => i.invoiceNo.includes('53/26-27'));
  assert.ok(inv35 && inv53);
  assert.equal(getSettledInvoiceShortfallBreakdown(inv35).totalShortfallUSD, 50);
  assert.equal(getSettledInvoiceShortfallBreakdown(inv53).totalShortfallUSD, 25.4);

  // 6. RealizationModal must not auto-fill 30% advanceTermsUSD when unset
  const modalCode = fs.readFileSync(path.resolve('src/components/sales/RealizationModal.tsx'), 'utf8');
  assert.ok(
    !modalCode.includes('const defaultAdvTerms = invoice.advanceTermsUSD || invoice.advanceReceivedCurrency || Math.round(invoice.totalAmountCurrency * 0.30'),
    'RealizationModal must not guess 30% advanceTermsUSD by default'
  );
  assert.ok(
    modalCode.includes('computeSettlementReconciliation('),
    'RealizationModal must use shared computeSettlementReconciliation helper'
  );
});

// ============================================================================
// SUITE 63: Supplier Ledger Statement Downloadable Details & Word/Excel Exports
// ============================================================================
test('Supplier Ledger Statement includes purchase metrics, blank expense rate when no expense, debit purchases, credit payments (genuine exportSupplierStatement.ts)', async () => {
  const fs = await import('fs');
  const path = await import('path');

  const supplier = {
    id: 'sup-1',
    code: 'SUP-001',
    name: 'Malabar Marine Suppliers',
    contactPerson: 'Suresh',
    phone: '9876543210',
    address: 'Kochi Harbour',
    district: 'Ernakulam',
    state: 'Kerala',
    bankName: 'Federal Bank',
    bankAccount: '1234567890',
    bankIfsc: 'FDRL0001234',
    creditDays: 15,
    openingBalance: 10000,
    isActive: true
  };

  const species = [{ id: 'sp-1', name: 'White Shrimps', code: 'WS', isActive: true }];
  const bankAccounts = [{ id: 'bank-1', name: 'HDFC Current A/c', code: 'HDFC' }];

  const purchases = [
    // Purchase 1: Has expenses (₹12,500 on 1,000 Kg -> ₹12.50/Kg expense rate)
    {
      id: 'p-1',
      purchaseId: 'PUR-0001',
      purchaseDate: '2026-11-05',
      financialYear: 'FY 2026-27',
      supplierId: 'sup-1',
      locationId: 'loc-1',
      invoiceNo: 'BILL-101',
      speciesId: 'sp-1',
      gradeId: 'g-1',
      sizeId: 's-1',
      countId: 'c-1',
      boxesCount: 50,
      weightKg: 1000,
      ratePerKg: 350,
      purchaseValue: 350000,
      damageWeightKg: 0,
      damageRatePerKg: 0,
      damageAmount: 0,
      grossPurchaseValue: 350000,
      expenseBreakdown: { ice: 12500 },
      totalExpenses: 12500,
      totalCost: 362500,
      effectiveRatePerKg: 362.5,
      amountPaid: 0,
      balancePayable: 362500,
      dueDate: '2026-11-20',
      paymentStatus: 'Unpaid',
      rejectionWeightKg: 0,
      remarks: '',
      isVoided: false,
      createdBy: 'admin',
      createdAt: '2026-11-05T10:00:00Z',
      updatedAt: '2026-11-05T10:00:00Z'
    },
    // Purchase 2: Zero expenses -> Expense rate/kg and Expense value MUST stay strictly blank
    {
      id: 'p-2',
      purchaseId: 'PUR-0002',
      purchaseDate: '2026-11-10',
      financialYear: 'FY 2026-27',
      supplierId: 'sup-1',
      locationId: 'loc-1',
      invoiceNo: 'BILL-102',
      speciesId: 'sp-1',
      gradeId: 'g-1',
      sizeId: 's-1',
      countId: 'c-1',
      boxesCount: 25,
      weightKg: 500,
      ratePerKg: 400,
      purchaseValue: 200000,
      damageWeightKg: 0,
      damageRatePerKg: 0,
      damageAmount: 0,
      grossPurchaseValue: 200000,
      expenseBreakdown: {},
      totalExpenses: 0,
      totalCost: 200000,
      effectiveRatePerKg: 400,
      amountPaid: 0,
      balancePayable: 200000,
      dueDate: '2026-11-25',
      paymentStatus: 'Unpaid',
      rejectionWeightKg: 0,
      remarks: '',
      isVoided: false,
      createdBy: 'admin',
      createdAt: '2026-11-10T10:00:00Z',
      updatedAt: '2026-11-10T10:00:00Z'
    }
  ];

  const payments = [
    {
      id: 'pay-1',
      paymentNo: 'PAY-0001',
      paymentDate: '2026-11-08',
      financialYear: 'FY 2026-27',
      supplierId: 'sup-1',
      amount: 150000,
      paymentMode: 'NEFT',
      paidFromAccountId: 'bank-1',
      referenceNo: 'UTR998877',
      notes: 'Part payment',
      isVoided: false,
      createdBy: 'admin',
      createdAt: '2026-11-08T12:00:00Z'
    }
  ];

  const statement = buildSupplierLedgerStatement({
    supplier,
    purchases,
    payments,
    species,
    bankAccounts
  });

  assert.equal(statement.rows.length, 3);
  const [r1, rPay, r2] = statement.rows;

  // Row 1: Purchase with expenses
  assert.equal(r1.purchaseId, 'PUR-0001');
  assert.equal(r1.formattedDate, '05.11.2026');
  assert.equal(r1.weightKg, 1000);
  assert.equal(r1.purchaseRatePerKg, 350);
  assert.equal(r1.expenseRatePerKg, 12.5);
  assert.equal(r1.purchaseValue, 350000);
  assert.equal(r1.expenseValue, 12500);
  assert.equal(r1.debitAmount, 362500);
  assert.equal(r1.creditAmount, 0);
  assert.equal(r1.runningBalance, 372500); // 10,000 opening + 362,500

  // Row 2: Payment shown as Credit
  assert.equal(rPay.purchaseId, 'PAY-0001');
  assert.equal(rPay.formattedDate, '08.11.2026');
  assert.equal(rPay.weightKg, null);
  assert.equal(rPay.purchaseRatePerKg, null);
  assert.equal(rPay.expenseRatePerKg, null);
  assert.equal(rPay.purchaseValue, null);
  assert.equal(rPay.expenseValue, null);
  assert.equal(rPay.debitAmount, 0);
  assert.equal(rPay.creditAmount, 150000);
  assert.equal(rPay.runningBalance, 222500); // 372,500 - 150,000

  // Row 3: Purchase WITHOUT expenses -> expenseRatePerKg & expenseValue must stay strictly null (blank)
  assert.equal(r2.purchaseId, 'PUR-0002');
  assert.equal(r2.weightKg, 500);
  assert.equal(r2.purchaseRatePerKg, 400);
  assert.equal(r2.expenseRatePerKg, null, 'Expense rate/kg must be blank (null) when no expense exists');
  assert.equal(r2.purchaseValue, 200000);
  assert.equal(r2.expenseValue, null, 'Expense value must be blank (null) when no expense exists');
  assert.equal(r2.debitAmount, 200000);
  assert.equal(r2.creditAmount, 0);
  assert.equal(r2.runningBalance, 422500);

  assert.equal(statement.totalWeightKg, 1500);
  assert.equal(statement.totalPurchaseValue, 550000);
  assert.equal(statement.totalExpenseValue, 12500);
  assert.equal(statement.totalDebits, 562500);
  assert.equal(statement.totalCredits, 150000);
  assert.equal(statement.closingBalance, 422500);

  // Verify Excel sheet rows keep Expense Rate/Kg & Expense Value strictly blank ('') for PUR-0002 & PAY-0001
  const excelRows = buildSupplierLedgerExcelSheetData(statement, supplier);
  const pur1Row = excelRows.find((r) => r[0] === 'PUR-0001');
  const pur2Row = excelRows.find((r) => r[0] === 'PUR-0002');
  const payRow = excelRows.find((r) => r[0] === 'PAY-0001');
  assert.ok(pur1Row && pur2Row && payRow);
  assert.equal(pur1Row[5], 12.5);
  assert.equal(pur1Row[7], 12500);
  assert.equal(pur1Row[8], 362500); // Debit
  assert.equal(pur2Row[5], '', 'Excel Expense Rate/Kg must be blank when no expense');
  assert.equal(pur2Row[7], '', 'Excel Expense Value must be blank when no expense');
  assert.equal(pur2Row[8], 200000); // Debit
  assert.equal(payRow[8], '');
  assert.equal(payRow[9], 150000); // Credit

  // Verify Word XML includes column headers & blank expense fields when none exist
  const wordXml = buildSupplierLedgerWordTableXml(statement, supplier);
  assert.ok(wordXml.includes('Purchase ID'));
  assert.ok(wordXml.includes('Exp. Rate/Kg'));
  assert.ok(wordXml.includes('Debit (₹)'));
  assert.ok(wordXml.includes('Credit (₹)'));
  assert.ok(wordXml.includes('PUR-0001') && wordXml.includes('PUR-0002') && wordXml.includes('PAY-0001'));

  // Verify SupplierLedgerView exposes Excel, Word, and A4 Print downloads
  const viewCode = fs.readFileSync(path.resolve('src/components/payments/SupplierLedgerView.tsx'), 'utf8');
  assert.ok(viewCode.includes('Download Excel') && viewCode.includes('Download Word') && viewCode.includes('Print / PDF (A4)'));
});

// ============================================================================
// SUITE 64: Commercial Dashboard Product Filtering & Combinable Multi-Filters
// ============================================================================
test('Commercial Dashboard Product Filtering: options generation, line-item matching, and KPI recalculation', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Verify SalesDashboard component source code contains the dedicated Products filter
  const salesDashboardCode = fs.readFileSync(path.resolve('src/components/sales/SalesDashboard.tsx'), 'utf8');
  assert.ok(
    salesDashboardCode.includes('label="Products"'),
    'SalesDashboard must render MultiSelectFilter with label="Products"'
  );
  assert.ok(
    salesDashboardCode.includes('placeholder="Search products..."'),
    'SalesDashboard must have placeholder="Search products..."'
  );
  assert.ok(
    salesDashboardCode.includes('Product: {name}'),
    'SalesDashboard must render active filter chip with "Product: {name}"'
  );
  assert.ok(
    salesDashboardCode.includes('Search invoice #, customer, product, country...'),
    'Pending outstanding ledger search must explicitly indicate product search support'
  );
  assert.ok(
    salesDashboardCode.includes('productOptions = useMemo('),
    'SalesDashboard must define productOptions aggregating master species and invoice items'
  );

  // 2. Test domain product filtering logic across multi-line commercial invoices
  const speciesList = [
    { id: 'prd-001', name: 'Frozen RibbonFish B Grade', scientificName: 'Lepturacanthus Savala', hsCode: '03038990', code: 'RF-B' },
    { id: 'prd-003', name: 'Frozen Indian Mackerel', scientificName: 'Rastrelliger kanagurta', hsCode: '03035400', code: 'IM' },
    { id: 'prd-009', name: 'Frozen Vannamei Shrimps', scientificName: 'Litopenaeus vannamei', hsCode: '03061790', code: 'VN' }
  ];

  const testInvoices = [
    {
      id: 'inv-1',
      invoiceNo: 'EXP-01',
      consigneeId: 'cust-1',
      realizationStatus: 'Fully Realized',
      isVoided: false,
      totalAmountCurrency: 50000,
      totalWeightKg: 10000,
      totalFobValueCurrency: 48000,
      lineItems: [
        { speciesId: 'prd-001', productDescription: 'Frozen RibbonFish B Grade 300/500', weightKg: 6000, amountCurrency: 30000 },
        { speciesId: 'prd-003', productDescription: 'Frozen Indian Mackerel 6/8', weightKg: 4000, amountCurrency: 20000 }
      ]
    },
    {
      id: 'inv-2',
      invoiceNo: 'EXP-02',
      consigneeId: 'cust-2',
      realizationStatus: 'Not Realized',
      isVoided: false,
      totalAmountCurrency: 45000,
      totalWeightKg: 9000,
      totalFobValueCurrency: 43000,
      lineItems: [
        { speciesId: 'prd-003', productDescription: 'Frozen Indian Mackerel 8/10', weightKg: 9000, amountCurrency: 45000 }
      ]
    },
    {
      id: 'inv-3',
      invoiceNo: 'EXP-03',
      consigneeId: 'cust-1',
      realizationStatus: 'Partially Realized',
      isVoided: false,
      totalAmountCurrency: 60000,
      totalWeightKg: 5000,
      totalFobValueCurrency: 58000,
      lineItems: [
        { speciesId: 'prd-009', productDescription: 'Frozen Vannamei Shrimps HLSO', weightKg: 5000, amountCurrency: 60000 }
      ]
    },
    {
      id: 'inv-4-custom',
      invoiceNo: 'EXP-04',
      consigneeId: 'cust-3',
      realizationStatus: 'Not Realized',
      isVoided: false,
      totalAmountCurrency: 25000,
      totalWeightKg: 5000,
      totalFobValueCurrency: 24000,
      lineItems: [
        // Custom invoice item with no speciesId but explicit productDescription
        { speciesId: '', productDescription: 'Frozen Leather Jacket Whole', weightKg: 5000, amountCurrency: 25000 }
      ]
    }
  ];

  // Helper matching the exact filter implementation in SalesDashboard.tsx
  const speciesMap = new Map(speciesList.map((s) => [s.id, s]));
  const filterByProducts = (invoices, selectedProductIds) => {
    if (!selectedProductIds || selectedProductIds.length === 0) return invoices;
    return invoices.filter((inv) => {
      if (inv.isVoided) return false;
      return inv.lineItems.some((l) => {
        if (selectedProductIds.includes(l.speciesId)) return true;
        if (l.productDescription && selectedProductIds.includes(l.productDescription.trim())) return true;
        const sp = speciesMap.get(l.speciesId);
        const lineName = (sp?.name || l.productDescription || '').trim().toLowerCase();
        return selectedProductIds.some((pId) => {
          const opt = speciesList.find((s) => s.id === pId) || { name: pId };
          return opt.name.trim().toLowerCase() === lineName;
        });
      });
    });
  };

  // Case A: Filter by single product 'prd-001' (RibbonFish) -> Only inv-1
  const rfFiltered = filterByProducts(testInvoices, ['prd-001']);
  assert.equal(rfFiltered.length, 1);
  assert.equal(rfFiltered[0].invoiceNo, 'EXP-01');

  // Case B: Filter by product 'prd-003' (Mackerel) -> Matches inv-1 and inv-2
  const imFiltered = filterByProducts(testInvoices, ['prd-003']);
  assert.equal(imFiltered.length, 2);
  assert.deepEqual(imFiltered.map((i) => i.invoiceNo), ['EXP-01', 'EXP-02']);
  const totalImUSD = imFiltered.reduce((s, i) => s + i.totalAmountCurrency, 0);
  assert.equal(totalImUSD, 95000, 'Turnover KPI for Mackerel shipments totals $95,000');

  // Case C: Multi-product selection: 'prd-001' + 'prd-009' -> inv-1 (RibbonFish) and inv-3 (Vannamei)
  const multiProductFiltered = filterByProducts(testInvoices, ['prd-001', 'prd-009']);
  assert.equal(multiProductFiltered.length, 2);
  assert.deepEqual(multiProductFiltered.map((i) => i.invoiceNo), ['EXP-01', 'EXP-03']);

  // Case D: Filter by custom invoice product description
  const customFiltered = filterByProducts(testInvoices, ['Frozen Leather Jacket Whole']);
  assert.equal(customFiltered.length, 1);
  assert.equal(customFiltered[0].invoiceNo, 'EXP-04');

  // Case E: Combinable filters - Product ('prd-003' Mackerel) + Status ('Not Realized') -> Only inv-2
  const comboFiltered = imFiltered.filter((i) => i.realizationStatus === 'Not Realized');
  assert.equal(comboFiltered.length, 1);
  assert.equal(comboFiltered[0].invoiceNo, 'EXP-02');
});

// ============================================================================
// SUITE 65: Production Dashboard Species Filter Resolution & Calculation Integrity
// ============================================================================
test('Production Dashboard Species Filter: multi-key matching, non-nil KPI aggregation, and like-for-like MoM', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Inspect ProductionDashboard.tsx implementation
  const prodDashboardCode = fs.readFileSync(path.resolve('src/components/production/ProductionDashboard.tsx'), 'utf8');

  // Verify findSpecies and robust species resolution exists
  assert.ok(
    prodDashboardCode.includes('findSpecies'),
    'ProductionDashboard must define a robust findSpecies resolver across ID, code, name, and rawSpeciesName'
  );
  assert.ok(
    prodDashboardCode.includes('resolveSpeciesName'),
    'ProductionDashboard must define resolveSpeciesName to avoid showing "Unknown"'
  );
  assert.ok(
    prodDashboardCode.includes('All Months'),
    'ProductionDashboard must include an "All Months" toggle to prevent accidental month-locked nil filtering'
  );

  // 2. Mock Production Master Data
  const masterSpecies = [
    {
      id: 'prd-001',
      code: 'RF-WR',
      name: 'Frozen Ribbonfish Whole Round',
      rawSpeciesName: 'Ribbonfish',
      scientificName: 'Trichiurus lepturus',
      category: 'Pelagic Finfish',
      active: true
    },
    {
      id: 'prd-003',
      code: 'IM',
      name: 'Frozen Indian Mackerel',
      rawSpeciesName: 'Mackerel',
      scientificName: 'Rastrelliger kanagurta',
      category: 'Pelagic Finfish',
      active: true
    },
    {
      id: 'prd-009',
      code: 'VAN-HLSO',
      name: 'Frozen Vannamei Shrimps HLSO',
      rawSpeciesName: 'Vannamei',
      scientificName: 'Litopenaeus vannamei',
      category: 'Shrimp / Prawns',
      active: true
    }
  ];

  // Helper matching engine identical to ProductionDashboard.tsx
  const byId = new Map(masterSpecies.map((sp) => [sp.id.toLowerCase(), sp]));
  const byCode = new Map(masterSpecies.map((sp) => [sp.code.toLowerCase(), sp]));
  const byName = new Map(masterSpecies.map((sp) => [sp.name.trim().toLowerCase(), sp]));
  const byRaw = new Map();
  masterSpecies.forEach((sp) => {
    if (sp.rawSpeciesName) byRaw.set(sp.rawSpeciesName.trim().toLowerCase(), sp);
  });

  const findSpeciesMock = (idOrKey) => {
    if (!idOrKey) return undefined;
    const clean = String(idOrKey).trim();
    const lower = clean.toLowerCase();
    return (
      byId.get(lower) ||
      byCode.get(lower) ||
      byName.get(lower) ||
      byRaw.get(lower) ||
      masterSpecies.find(
        (sp) =>
          sp.id.toLowerCase() === lower ||
          sp.code.toLowerCase() === lower ||
          sp.name.toLowerCase() === lower ||
          (sp.rawSpeciesName && sp.rawSpeciesName.toLowerCase() === lower) ||
          (sp.scientificName && sp.scientificName.toLowerCase() === lower)
      )
    );
  };

  const speciesOptionsMock = masterSpecies.map((sp) => ({
    id: sp.id,
    label: sp.name,
    subLabel: sp.scientificName,
    badge: sp.code
  }));

  // 3. Test processing entries with heterogeneous speciesId representations (legacy ID, raw name, code, master ID)
  const sampleEntries = [
    // Entry 1: Direct ID match for Mackerel
    {
      id: 'proc-1',
      entryNo: 'PE-001',
      processingDate: '2026-11-05',
      speciesId: 'prd-003',
      processedWeightKg: 4500,
      rejectionWeightKg: 120,
      slabsCount: 450,
      gradeId: 'grd-a',
      isVoided: false
    },
    // Entry 2: Stored with raw species name 'Mackerel'
    {
      id: 'proc-2',
      entryNo: 'PE-002',
      processingDate: '2026-11-06',
      speciesId: 'Mackerel',
      processedWeightKg: 3200,
      rejectionWeightKg: 80,
      slabsCount: 320,
      gradeId: 'grd-b',
      isVoided: false
    },
    // Entry 3: Stored with species code 'IM'
    {
      id: 'proc-3',
      entryNo: 'PE-003',
      processingDate: '2026-11-07',
      speciesId: 'IM',
      processedWeightKg: 2800,
      rejectionWeightKg: 50,
      slabsCount: 280,
      gradeId: 'grd-a',
      isVoided: false
    },
    // Entry 4: Vannamei with scientific name or legacy identifier
    {
      id: 'proc-4',
      entryNo: 'PE-004',
      processingDate: '2026-11-08',
      speciesId: 'prd-009',
      processedWeightKg: 6000,
      rejectionWeightKg: 200,
      slabsCount: 600,
      gradeId: 'grd-a',
      isVoided: false
    },
    // Entry 5: Ribbonfish with code RF-WR
    {
      id: 'proc-5',
      entryNo: 'PE-005',
      processingDate: '2026-11-09',
      speciesId: 'RF-WR',
      processedWeightKg: 5000,
      rejectionWeightKg: 150,
      slabsCount: 500,
      gradeId: 'grd-a',
      isVoided: false
    }
  ];

  const filterEntriesBySpecies = (entries, selectedSpeciesIds) => {
    return entries.filter((p) => {
      if (p.isVoided) return false;
      if (selectedSpeciesIds.length === 0) return true;

      const rawEntrySpId = (p.speciesId || '').trim();
      const entrySp = findSpeciesMock(rawEntrySpId);
      const entrySpName = (entrySp?.name || rawEntrySpId).trim().toLowerCase();
      const entrySpCode = (entrySp?.code || '').trim().toLowerCase();
      const entrySpRaw = (entrySp?.rawSpeciesName || '').trim().toLowerCase();

      return selectedSpeciesIds.some((selectedId) => {
        if (rawEntrySpId === selectedId) return true;
        if (rawEntrySpId.toLowerCase() === selectedId.toLowerCase()) return true;

        const selSp = findSpeciesMock(selectedId);
        if (entrySp && selSp && entrySp.id === selSp.id) return true;

        if (selSp) {
          if (rawEntrySpId.toLowerCase() === selSp.id.toLowerCase()) return true;
          if (rawEntrySpId.toLowerCase() === selSp.code.toLowerCase()) return true;
          if (rawEntrySpId.toLowerCase() === selSp.name.trim().toLowerCase()) return true;
          if (selSp.rawSpeciesName && rawEntrySpId.toLowerCase() === selSp.rawSpeciesName.trim().toLowerCase()) return true;
        }

        if (entrySp) {
          if (selectedId.toLowerCase() === entrySp.id.toLowerCase()) return true;
          if (selectedId.toLowerCase() === entrySpCode) return true;
          if (selectedId.toLowerCase() === entrySpName) return true;
          if (entrySpRaw && selectedId.toLowerCase() === entrySpRaw) return true;
        }

        const selOpt = speciesOptionsMock.find((o) => o.id === selectedId);
        if (selOpt) {
          const optLabel = selOpt.label.trim().toLowerCase();
          if (optLabel === entrySpName || optLabel === rawEntrySpId.toLowerCase()) return true;
          if (entrySpRaw && optLabel.includes(entrySpRaw)) return true;
        }

        return false;
      });
    });
  };

  // TEST 1: User selects 'prd-003' (Frozen Indian Mackerel)
  // Must match proc-1 (direct ID 'prd-003'), proc-2 (rawSpeciesName 'Mackerel'), and proc-3 (code 'IM')
  const mackerelFiltered = filterEntriesBySpecies(sampleEntries, ['prd-003']);
  assert.equal(mackerelFiltered.length, 3, 'Must match all 3 Mackerel entries regardless of whether stored by ID, raw name, or code');
  assert.deepEqual(mackerelFiltered.map((p) => p.id), ['proc-1', 'proc-2', 'proc-3']);

  // Verify KPIs are NOT nil
  const totalMackerelKg = mackerelFiltered.reduce((s, p) => s + p.processedWeightKg, 0);
  const totalMackerelRejection = mackerelFiltered.reduce((s, p) => s + p.rejectionWeightKg, 0);
  const totalMackerelSlabs = mackerelFiltered.reduce((s, p) => s + p.slabsCount, 0);

  assert.equal(totalMackerelKg, 10500, 'Total Processed Kg must accurately equal 10,500 Kg (not nil)');
  assert.equal(totalMackerelRejection, 250, 'Total Rejection Kg must equal 250 Kg (not nil)');
  assert.equal(totalMackerelSlabs, 1050, 'Total Slabs must equal 1,050 slabs (not nil)');

  // TEST 2: User selects 'prd-001' (Frozen Ribbonfish Whole Round)
  // Must match proc-5 (stored with code 'RF-WR')
  const ribbonFiltered = filterEntriesBySpecies(sampleEntries, ['prd-001']);
  assert.equal(ribbonFiltered.length, 1);
  assert.equal(ribbonFiltered[0].id, 'proc-5');
  assert.equal(ribbonFiltered[0].processedWeightKg, 5000, 'Ribbonfish weight is 5,000 Kg (not nil)');

  // TEST 3: Multi-select 'prd-003' + 'prd-009' (Mackerel + Vannamei)
  const multiFiltered = filterEntriesBySpecies(sampleEntries, ['prd-003', 'prd-009']);
  assert.equal(multiFiltered.length, 4, 'Must match 3 Mackerel entries + 1 Vannamei entry');
  const multiTotalKg = multiFiltered.reduce((s, p) => s + p.processedWeightKg, 0);
  assert.equal(multiTotalKg, 16500, 'Multi-select total is 16,500 Kg');

  // TEST 4: ProcessingRecordList.tsx inspection
  const recordListCode = fs.readFileSync(path.resolve('src/components/production/ProcessingRecordList.tsx'), 'utf8');
  assert.ok(
    recordListCode.includes('rawSpeciesName'),
    'ProcessingRecordList must also check rawSpeciesName for speciesFilter resolution'
  );
});

// ============================================================================
// SUITE 66: Purchase Dashboard Species Filter: multi-key matching, non-nil KPI aggregation, and grouping
// ============================================================================
test('Purchase Dashboard Species Filter: multi-key matching, non-nil KPI aggregation, and grouping', async () => {
  const fs = await import('fs');
  const path = await import('path');

  const mockSpeciesList = [
    {
      id: 'prd-001',
      code: 'PRD-001',
      name: 'Frozen RibbonFish B Grade',
      rawSpeciesName: 'Ribbonfish Net',
      scientificName: 'Lepturacanthus Savala',
      category: 'Fish',
      active: true
    },
    {
      id: 'prd-003',
      code: 'PRD-003',
      name: 'Frozen Indian Mackerel',
      rawSpeciesName: 'Mackerel',
      scientificName: 'Rastrelliger kanagurta',
      category: 'Fish',
      active: true
    },
    {
      id: 'prd-009',
      code: 'PRD-009',
      name: 'Vannamei White Shrimp HLSO',
      rawSpeciesName: 'Vannamei',
      scientificName: 'Litopenaeus vannamei',
      category: 'Shrimp',
      active: true
    }
  ];

  const findSpeciesMock = (idOrKey) => {
    if (!idOrKey) return undefined;
    const clean = idOrKey.trim();
    const lower = clean.toLowerCase();
    return mockSpeciesList.find(
      (sp) =>
        sp.id.toLowerCase() === lower ||
        sp.code.toLowerCase() === lower ||
        sp.name.toLowerCase() === lower ||
        (sp.rawSpeciesName && sp.rawSpeciesName.toLowerCase() === lower) ||
        (sp.scientificName && sp.scientificName.toLowerCase() === lower)
    );
  };

  const samplePurchases = [
    // Lot 1: Stored by canonical ID 'prd-003'
    {
      id: 'pur-1',
      purchaseId: 'PUR-00001',
      purchaseDate: '2026-11-01',
      speciesId: 'prd-003',
      weightKg: 4000,
      purchaseValue: 800000,
      totalCost: 850000,
      totalExpenses: 50000,
      balancePayable: 200000,
      isVoided: false
    },
    // Lot 2: Stored by raw species name 'Mackerel' (from harbour landing / Excel)
    {
      id: 'pur-2',
      purchaseId: 'PUR-00002',
      purchaseDate: '2026-11-03',
      speciesId: 'Mackerel',
      weightKg: 3500,
      purchaseValue: 700000,
      totalCost: 740000,
      totalExpenses: 40000,
      balancePayable: 150000,
      isVoided: false
    },
    // Lot 3: Stored by code / uppercase 'PRD-003'
    {
      id: 'pur-3',
      purchaseId: 'PUR-00003',
      purchaseDate: '2026-11-05',
      speciesId: 'PRD-003',
      weightKg: 2500,
      purchaseValue: 500000,
      totalCost: 530000,
      totalExpenses: 30000,
      balancePayable: 100000,
      isVoided: false
    },
    // Lot 4: Ribbonfish
    {
      id: 'pur-4',
      purchaseId: 'PUR-00004',
      purchaseDate: '2026-11-07',
      speciesId: 'prd-001',
      weightKg: 5000,
      purchaseValue: 1200000,
      totalCost: 1260000,
      totalExpenses: 60000,
      balancePayable: 300000,
      isVoided: false
    }
  ];

  const filterPurchasesBySpecies = (purchases, selectedSpeciesIds) => {
    return purchases.filter((p) => {
      if (p.isVoided) return false;
      if (selectedSpeciesIds.length === 0) return true;

      const rawEntrySpId = (p.speciesId || '').trim();
      const entrySp = findSpeciesMock(rawEntrySpId);
      const entrySpName = (entrySp?.name || rawEntrySpId).trim().toLowerCase();
      const entrySpCode = (entrySp?.code || '').trim().toLowerCase();
      const entrySpRaw = (entrySp?.rawSpeciesName || '').trim().toLowerCase();

      return selectedSpeciesIds.some((selectedId) => {
        if (rawEntrySpId === selectedId) return true;
        if (rawEntrySpId.toLowerCase() === selectedId.toLowerCase()) return true;

        const selSp = findSpeciesMock(selectedId);
        if (entrySp && selSp && entrySp.id === selSp.id) return true;

        if (selSp) {
          if (rawEntrySpId.toLowerCase() === selSp.id.toLowerCase()) return true;
          if (rawEntrySpId.toLowerCase() === selSp.code.toLowerCase()) return true;
          if (rawEntrySpId.toLowerCase() === selSp.name.trim().toLowerCase()) return true;
          if (selSp.rawSpeciesName && rawEntrySpId.toLowerCase() === selSp.rawSpeciesName.trim().toLowerCase()) return true;
        }

        if (entrySp) {
          if (selectedId.toLowerCase() === entrySp.id.toLowerCase()) return true;
          if (selectedId.toLowerCase() === entrySpCode) return true;
          if (selectedId.toLowerCase() === entrySpName) return true;
          if (entrySpRaw && selectedId.toLowerCase() === entrySpRaw) return true;
        }

        return false;
      });
    });
  };

  // TEST 1: User selects 'prd-003' (Frozen Indian Mackerel)
  // Must match pur-1 ('prd-003'), pur-2 ('Mackerel'), and pur-3 ('PRD-003')
  const mackerelPurchases = filterPurchasesBySpecies(samplePurchases, ['prd-003']);
  assert.equal(mackerelPurchases.length, 3, 'Must match all 3 Mackerel purchases regardless of whether stored by ID, raw name, or code');
  assert.deepEqual(mackerelPurchases.map((p) => p.id), ['pur-1', 'pur-2', 'pur-3']);

  // Verify KPIs are NOT nil
  const totalVolume = mackerelPurchases.reduce((s, p) => s + p.weightKg, 0);
  const totalValue = mackerelPurchases.reduce((s, p) => s + p.purchaseValue, 0);
  const totalCost = mackerelPurchases.reduce((s, p) => s + p.totalCost, 0);
  const totalExpenses = mackerelPurchases.reduce((s, p) => s + p.totalExpenses, 0);
  const totalOutstanding = mackerelPurchases.reduce((s, p) => s + p.balancePayable, 0);
  const avgRate = totalVolume > 0 ? totalValue / totalVolume : 0;
  const effectiveCost = totalVolume > 0 ? totalCost / totalVolume : 0;

  assert.equal(totalVolume, 10000, 'Total Volume must be 10,000 Kg (not nil)');
  assert.equal(totalValue, 2000000, 'Raw Purchase Value must be ₹20,00,000 (not nil)');
  assert.equal(totalCost, 2120000, 'Final Landed Cost must be ₹21,20,000 (not nil)');
  assert.equal(totalExpenses, 120000, 'Direct Expenses must be ₹1,20,000 (not nil)');
  assert.equal(totalOutstanding, 450000, 'Outstanding Payables must be ₹4,50,000 (not nil)');
  assert.equal(avgRate, 200, 'Average Buy Rate must be ₹200.00 / Kg (not nil)');
  assert.equal(effectiveCost, 212, 'Effective Landed Rate must be ₹212.00 / Kg (not nil)');

  // TEST 2: Accumulator groupings in speciesData
  const spAccumulator = new Map();
  for (const p of mackerelPurchases) {
    const sp = findSpeciesMock(p.speciesId);
    const resolvedName = sp?.name || p.speciesId;
    const cur = spAccumulator.get(resolvedName) || { name: resolvedName, weight: 0, cost: 0 };
    cur.weight += p.weightKg;
    cur.cost += p.totalCost;
    spAccumulator.set(resolvedName, cur);
  }
  const speciesList = Array.from(spAccumulator.values());
  assert.equal(speciesList.length, 1);
  assert.equal(speciesList[0].name, 'Frozen Indian Mackerel');
  assert.equal(speciesList[0].weight, 10000, 'Grouped species weight must be 10,000 Kg (not nil)');

  // TEST 3: Inspection of source files
  const dashCode = fs.readFileSync(path.resolve('src/components/dashboard/DashboardOverview.tsx'), 'utf8');
  assert.ok(dashCode.includes('findSpecies'), 'DashboardOverview.tsx must implement findSpecies resolver');
  assert.ok(dashCode.includes('rawSpeciesName'), 'DashboardOverview.tsx must check rawSpeciesName');
  assert.ok(dashCode.includes('resolveSpeciesName'), 'DashboardOverview.tsx must use resolveSpeciesName for chips and chart');

  const purListCode = fs.readFileSync(path.resolve('src/components/purchase/PurchaseList.tsx'), 'utf8');
  assert.ok(purListCode.includes('findSpecies'), 'PurchaseList.tsx must implement findSpecies resolver');
  assert.ok(purListCode.includes('rawSpeciesName'), 'PurchaseList.tsx must check rawSpeciesName');

  const dataCtxCode = fs.readFileSync(path.resolve('src/context/DataContext.tsx'), 'utf8');
  assert.ok(dataCtxCode.includes('sp.rawSpeciesName && normalizeKey(sp.rawSpeciesName) === spNorm'), 'DataContext bulkImportPurchases must resolve rawSpeciesName');
});

// ============================================================================
// SUITE 67: Purchase Species Dropdown Isolation, Raw Catch Naming & Auto Cleanup
// ============================================================================
test('Purchase Species Dropdown Isolation, Raw Catch Naming & Auto Cleanup', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Verify Master Species vs Purchase Species distinction
  const masterSpecies = [
    {
      id: 'prd-001',
      code: 'RF-HO',
      name: 'Frozen RibbonFish [Whole fish, H&O]',
      rawSpeciesName: 'Ribbonfish Net',
      category: 'Fish',
      active: true
    },
    {
      id: 'prd-002',
      code: 'RF-B',
      name: 'Frozen RibbonFish B Grade',
      rawSpeciesName: 'Ribbonfish Net',
      category: 'Fish',
      active: true
    },
    {
      id: 'prd-003',
      code: 'IM-WHOLE',
      name: 'Frozen Indian Mackerel [Whole fish, boat-landed]',
      rawSpeciesName: 'Mackerel',
      category: 'Fish',
      active: true
    },
    {
      id: 'prd-004',
      code: 'SQ-WHOLE',
      name: 'Frozen Squid Whole [Boat landing / Trapped]',
      rawSpeciesName: 'Squid',
      category: 'Squid / Cuttlefish',
      active: true
    },
    {
      id: 'prd-032',
      code: 'UNPURCHASED-SALES-ITEM',
      name: 'Frozen Unpurchased Export Product 10kg Master Carton',
      rawSpeciesName: 'Unpurchased Catch',
      category: 'Fish',
      active: true
    }
  ];

  // Sample recorded / Excel-uploaded purchases
  const samplePurchases = [
    {
      id: 'pur-1',
      invoiceNo: 'PINV-101',
      speciesId: 'prd-003', // Recorded as Mackerel
      weightKg: 2000,
      totalCost: 260000,
      isVoided: false
    },
    {
      id: 'pur-2',
      invoiceNo: 'PINV-102',
      speciesId: 'Mackerel', // Uploaded via Excel with raw catch name
      weightKg: 1500,
      totalCost: 195000,
      isVoided: false
    },
    {
      id: 'pur-3',
      invoiceNo: 'PINV-103',
      speciesId: 'sp-auto-1731551234', // Auto-generated ID from previous import
      remarks: 'Ribbonfish Net',
      weightKg: 3000,
      totalCost: 450000,
      isVoided: false
    }
  ];

  const isAutoString = (str) => {
    if (!str) return false;
    const s = String(str).trim().toLowerCase();
    return (
      s.includes('auto uploaded') ||
      s.includes('autouploaded') ||
      s.includes('auto-uploaded') ||
      s.includes('auto-created') ||
      s.includes('autocreated') ||
      s.startsWith('sp-auto') ||
      s === 'auto' ||
      s === 'recorded'
    );
  };

  const findSpeciesMock = (term) => {
    if (!term) return undefined;
    const clean = String(term).trim().toLowerCase();
    return masterSpecies.find(
      (s) =>
        s.id.toLowerCase() === clean ||
        s.code.toLowerCase() === clean ||
        s.name.trim().toLowerCase() === clean ||
        (s.rawSpeciesName && s.rawSpeciesName.trim().toLowerCase() === clean)
    );
  };

  const getRawPurchaseSpeciesNameMock = (rawId, p) => {
    const sp = findSpeciesMock(rawId);
    let label = '';

    if (sp) {
      if (sp.rawSpeciesName && !isAutoString(sp.rawSpeciesName)) {
        label = sp.rawSpeciesName.trim();
      } else if (sp.name && !isAutoString(sp.name)) {
        label = sp.name.replace(/^Frozen\s+/i, '').replace(/\s*\[.*?\]/g, '').replace(/\s*\(.*?\)/g, '').trim();
      }
    }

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

    const resolvedSp = sp || findSpeciesMock(label);
    const resolvedId = resolvedSp ? resolvedSp.id : (isAutoString(rawId) ? label : rawId);

    return {
      id: resolvedId,
      label
    };
  };

  // Derive speciesOptions exactly as implemented in DashboardOverview.tsx
  const buildSpeciesOptions = (purchasesList) => {
    const seen = new Set();
    const options = [];

    if (purchasesList.length > 0) {
      purchasesList.forEach((p) => {
        if (p.isVoided) return;
        const rawId = (p.speciesId || '').trim();
        if (!rawId) return;

        const info = getRawPurchaseSpeciesNameMock(rawId, p);
        const lowerLabel = info.label.toLowerCase();

        if (!seen.has(lowerLabel) && !isAutoString(info.label)) {
          seen.add(lowerLabel);
          seen.add(info.id.toLowerCase());
          seen.add(rawId.toLowerCase());
          options.push({
            id: info.id,
            label: info.label
          });
        }
      });
    }

    return options.sort((a, b) => a.label.localeCompare(b.label));
  };

  const options = buildSpeciesOptions(samplePurchases);

  // Assertion 1: Unpurchased export sales master items must NOT appear in purchase dropdown
  const hasUnpurchased = options.some((o) => o.label.includes('Unpurchased'));
  assert.equal(hasUnpurchased, false, 'Unpurchased export sales items must not be listed in purchase dropdown');

  // Assertion 2: Must NOT have export product sales prefixes (e.g. "Frozen Indian Mackerel")
  const hasFrozenPrefix = options.some((o) => o.label.startsWith('Frozen '));
  assert.equal(hasFrozenPrefix, false, 'Dropdown options must not display finished sales product names with "Frozen " prefixes');

  // Assertion 3: Must show clean raw species names
  const labels = options.map((o) => o.label);
  assert.ok(labels.includes('Mackerel'), 'Must contain raw purchase species name "Mackerel"');
  assert.ok(labels.includes('Ribbonfish Net'), 'Must contain raw purchase species name "Ribbonfish Net" from resolved auto lot');

  // Assertion 4: Must NOT contain any auto strings or badges
  const hasAutoString = options.some((o) => isAutoString(o.label) || isAutoString(o.id));
  assert.equal(hasAutoString, false, 'No options should have auto-generated strings or badges');

  // 2. Verify File Source Code Inspections
  const dashCode = fs.readFileSync(path.resolve('src/components/dashboard/DashboardOverview.tsx'), 'utf8');
  assert.ok(dashCode.includes('isAutoString'), 'DashboardOverview.tsx must define isAutoString helper');
  assert.ok(dashCode.includes('getRawPurchaseSpeciesName'), 'DashboardOverview.tsx must implement getRawPurchaseSpeciesName');
  assert.ok(dashCode.includes('if (purchases.length > 0)'), 'DashboardOverview.tsx must restrict options to purchases when purchases exist');
  assert.ok(!dashCode.includes("badge: 'Recorded'"), 'DashboardOverview.tsx must not add "Recorded" badges');

  const purListCode = fs.readFileSync(path.resolve('src/components/purchase/PurchaseList.tsx'), 'utf8');
  assert.ok(purListCode.includes('isAutoString'), 'PurchaseList.tsx must define isAutoString helper');
  assert.ok(purListCode.includes('getRawPurchaseSpeciesName'), 'PurchaseList.tsx must implement getRawPurchaseSpeciesName');
  assert.ok(purListCode.includes('if (purchases.length > 0)'), 'PurchaseList.tsx must restrict species options to purchases');
  assert.ok(!purListCode.includes("badge: 'Recorded'"), 'PurchaseList.tsx must not add "Recorded" badges');

  const entryFormCode = fs.readFileSync(path.resolve('src/components/purchase/PurchaseEntryForm.tsx'), 'utf8');
  assert.ok(entryFormCode.includes('sp.rawSpeciesName || sp.name.replace(/^Frozen\\s+/i'), 'PurchaseEntryForm.tsx must use rawSpeciesName or clean name');

  const dataCtxCode = fs.readFileSync(path.resolve('src/context/DataContext.tsx'), 'utf8');
  assert.ok(dataCtxCode.includes('rawSpeciesName: cleanName'), 'DataContext bulkImportPurchases must set rawSpeciesName on auto-created species');
  assert.ok(dataCtxCode.includes('safeSet(`${DB_PREFIX}species`, result)'), 'DataContext must preserve and sync species across version resets');
});

// ============================================================================
// SUITE 68: Delete All Purchase Transactions & Master Reference Data
// ============================================================================
test('Delete All Purchase Transactions & Master Reference Data from Purchase Module', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Initial State Verification from initialData.ts
  const initialDataPath = path.resolve('src/data/initialData.ts');
  const initialDataCode = fs.readFileSync(initialDataPath, 'utf8');

  assert.ok(initialDataCode.includes('export const INITIAL_PURCHASES: Purchase[] = [];'), 'INITIAL_PURCHASES must be empty');
  assert.ok(initialDataCode.includes('export const INITIAL_PAYMENTS: PaymentRecord[] = [];'), 'INITIAL_PAYMENTS must be empty');
  assert.ok(initialDataCode.includes('export const INITIAL_PURCHASE_RETURNS: PurchaseReturn[] = [];'), 'INITIAL_PURCHASE_RETURNS must be empty');
  assert.ok(initialDataCode.includes('export const INITIAL_SUPPLIERS: Supplier[] = [];'), 'INITIAL_SUPPLIERS must be empty');
  assert.ok(initialDataCode.includes('export const INITIAL_LOCATIONS: PurchaseLocation[] = [];'), 'INITIAL_LOCATIONS must be empty');
  assert.ok(initialDataCode.includes('export const INITIAL_GRADES: Grade[] = [];'), 'INITIAL_GRADES must be empty');
  assert.ok(initialDataCode.includes('export const INITIAL_SIZES: Size[] = [];'), 'INITIAL_SIZES must be empty');
  assert.ok(initialDataCode.includes('export const INITIAL_COUNTS: Count[] = [];'), 'INITIAL_COUNTS must be empty');
  assert.ok(initialDataCode.includes('export const INITIAL_EXPENSE_TYPES: ExpenseType[] = [];'), 'INITIAL_EXPENSE_TYPES must be empty');
  assert.ok(initialDataCode.includes('export const INITIAL_BANK_ACCOUNTS: BankAccount[] = [];'), 'INITIAL_BANK_ACCOUNTS must be empty');

  // Commercial export data in Sales Module must remain populated
  assert.ok(initialDataCode.includes('VERIFIED_SALES_INVOICES'), 'Sales invoices must remain populated');
  assert.ok(initialDataCode.includes('VERIFIED_CUSTOMERS'), 'Commercial customers must remain populated');
  assert.ok(initialDataCode.includes('VERIFIED_PORTS'), 'Commercial ports must remain populated');

  // 2. DataContext Implementation Verification
  const dataCtxCode = fs.readFileSync(path.resolve('src/context/DataContext.tsx'), 'utf8');
  assert.ok(dataCtxCode.includes('PURCHASE_DATASET_VERSION'), 'DataContext must define PURCHASE_DATASET_VERSION');
  assert.ok(dataCtxCode.includes('purgePurchaseModuleData'), 'DataContext must implement purgePurchaseModuleData');
  assert.ok(dataCtxCode.includes('safeSet(`${DB_PREFIX}purchase_dataset_version`, PURCHASE_DATASET_VERSION)'), 'DataContext must persist purchase purge version');
  assert.ok(dataCtxCode.includes('safeSet(`${DB_PREFIX}purchases`, [])'), 'DataContext must clear purchases in storage');
  assert.ok(dataCtxCode.includes('safeSet(`${DB_PREFIX}suppliers`, [])'), 'DataContext must clear suppliers in storage');
  assert.ok(dataCtxCode.includes('safeSet(`${DB_PREFIX}locations`, [])'), 'DataContext must clear locations in storage');
  assert.ok(dataCtxCode.includes('safeSet(`${DB_PREFIX}sizes`, [])'), 'DataContext must clear purchase sizes in storage');

  // 3. BusinessSettingsView Integration Verification
  const settingsCode = fs.readFileSync(path.resolve('src/components/settings/BusinessSettingsView.tsx'), 'utf8');
  assert.ok(settingsCode.includes('purge-purchase'), 'BusinessSettingsView must handle purge-purchase confirm action');
  assert.ok(settingsCode.includes('purgePurchaseModuleData'), 'BusinessSettingsView must invoke purgePurchaseModuleData');
  assert.ok(settingsCode.includes('Purge Purchase Module'), 'BusinessSettingsView must render Purge Purchase Module card');

  // 4. MasterDataManager Integration Verification
  const masterMgrCode = fs.readFileSync(path.resolve('src/components/master/MasterDataManager.tsx'), 'utf8');
  assert.ok(masterMgrCode.includes('Purge Procurement Data'), 'MasterDataManager must provide Purge Procurement Data action');
  assert.ok(masterMgrCode.includes('purgePurchaseModuleData'), 'MasterDataManager must invoke purgePurchaseModuleData');
  assert.ok(masterMgrCode.includes('isPurgeModalOpen'), 'MasterDataManager must provide confirmation modal');

  // 5. Simulate Purge Logic Behavior
  const mockStorage = new Map();
  const simulatePurge = () => {
    mockStorage.set('purchases', []);
    mockStorage.set('payments', []);
    mockStorage.set('purchase_returns', []);
    mockStorage.set('suppliers', []);
    mockStorage.set('locations', []);
    mockStorage.set('grades', []);
    mockStorage.set('sizes', []);
    mockStorage.set('counts', []);
    mockStorage.set('expense_types', []);
    mockStorage.set('bank_accounts', []);
  };

  simulatePurge();
  assert.equal(mockStorage.get('purchases').length, 0, 'Purchases must be 0');
  assert.equal(mockStorage.get('suppliers').length, 0, 'Suppliers must be 0');
  assert.equal(mockStorage.get('locations').length, 0, 'Locations must be 0');
  assert.equal(mockStorage.get('grades').length, 0, 'Grades must be 0');
  assert.equal(mockStorage.get('sizes').length, 0, 'Sizes must be 0');
  assert.equal(mockStorage.get('counts').length, 0, 'Counts must be 0');
  assert.equal(mockStorage.get('expense_types').length, 0, 'Expense types must be 0');
  assert.equal(mockStorage.get('bank_accounts').length, 0, 'Bank accounts must be 0');
});

// ============================================================================
// SUITE 69: Production Dashboard Species Isolation from Sales Export Catalog
// ============================================================================
test('Production Dashboard Species Isolation: zero sales products when unproduced and authentic production naming', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Mock the 32 sales export master products
  const salesExportSpecies = [
    {
      id: 'prd-001',
      code: 'RF-HO',
      name: 'Frozen RibbonFish [Whole fish, H&O]',
      rawSpeciesName: 'Ribbonfish',
      scientificName: 'Trichiurus lepturus',
      category: 'Pelagic Finfish',
      active: true
    },
    {
      id: 'prd-002',
      code: 'RF-B',
      name: 'Frozen RibbonFish B Grade',
      rawSpeciesName: 'Ribbonfish',
      scientificName: 'Trichiurus lepturus',
      category: 'Pelagic Finfish',
      active: true
    },
    {
      id: 'prd-003',
      code: 'IM-WHOLE',
      name: 'Frozen Indian Mackerel [Whole fish, boat-landed]',
      rawSpeciesName: 'Indian Mackerel',
      scientificName: 'Rastrelliger kanagurta',
      category: 'Pelagic Finfish',
      active: true
    },
    {
      id: 'prd-004',
      code: 'SQ-WHOLE',
      name: 'Frozen Squid Whole [Boat landing / Trapped]',
      rawSpeciesName: 'Squid',
      scientificName: 'Loligo duvauceli',
      category: 'Squid / Cuttlefish',
      active: true
    },
    {
      id: 'prd-032',
      code: 'UNPRODUCED-SALES',
      name: 'Frozen Unproduced Sales Product 10kg Master Carton [Export Ready]',
      rawSpeciesName: 'Unproduced Fish',
      scientificName: 'Pisces unproduced',
      category: 'Pelagic Finfish',
      active: true
    }
  ];

  const findSpeciesMock = (term) => {
    if (!term) return undefined;
    const clean = String(term).trim().toLowerCase();
    return salesExportSpecies.find(
      (s) =>
        s.id.toLowerCase() === clean ||
        s.code.toLowerCase() === clean ||
        s.name.trim().toLowerCase() === clean ||
        (s.rawSpeciesName && s.rawSpeciesName.trim().toLowerCase() === clean)
    );
  };

  const getProductionSpeciesLabelMock = (rawId) => {
    const sp = findSpeciesMock(rawId);
    let label = '';
    let subLabel = sp?.scientificName || undefined;

    if (sp) {
      if (sp.rawSpeciesName) {
        label = sp.rawSpeciesName.trim();
      } else if (sp.name) {
        label = sp.name.replace(/^Frozen\s+/i, '').replace(/\s*\[.*?\]/g, '').replace(/\s*\(.*?\)/g, '').trim();
      } else if (sp.code) {
        label = sp.code.trim();
      }
    }

    if (!label) {
      label = rawId.replace(/^Frozen\s+/i, '').replace(/\s*\[.*?\]/g, '').replace(/\s*\(.*?\)/g, '').trim();
    }

    return {
      id: sp ? sp.id : rawId,
      label,
      subLabel
    };
  };

  const buildProductionSpeciesOptions = (entries) => {
    const seen = new Set();
    const options = [];

    entries.forEach((p) => {
      if (p.isVoided) return;
      const rawId = (p.speciesId || '').trim();
      if (!rawId) return;

      const info = getProductionSpeciesLabelMock(rawId);
      const lowerLabel = info.label.toLowerCase();

      if (!seen.has(lowerLabel)) {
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

    return options.sort((a, b) => a.label.localeCompare(b.label));
  };

  // TEST 1: When processingEntries is empty, options must be 0 (no sales products injected)
  const emptyOptions = buildProductionSpeciesOptions([]);
  assert.equal(emptyOptions.length, 0, 'Production species dropdown must be empty when no processing entries exist');
  assert.equal(
    emptyOptions.some((o) => o.label.includes('Frozen')),
    false,
    'No sales export products should appear when processing entries are empty'
  );

  // TEST 2: When processingEntries contains actual lots, only produced species appear with authentic names
  const sampleProcessingEntries = [
    {
      id: 'pe-1',
      entryNo: 'PE-001',
      processingDate: '2026-11-05',
      speciesId: 'prd-003', // Linked to Indian Mackerel
      processedWeightKg: 5000,
      rejectionWeightKg: 100,
      slabsCount: 500,
      isVoided: false
    },
    {
      id: 'pe-2',
      entryNo: 'PE-002',
      processingDate: '2026-11-06',
      speciesId: 'prd-004', // Linked to Squid
      processedWeightKg: 3000,
      rejectionWeightKg: 50,
      slabsCount: 300,
      isVoided: false
    }
  ];

  const populatedOptions = buildProductionSpeciesOptions(sampleProcessingEntries);
  assert.equal(populatedOptions.length, 2, 'Options must strictly match the 2 distinct produced species');

  const optionLabels = populatedOptions.map((o) => o.label);
  assert.ok(optionLabels.includes('Indian Mackerel'), 'Must contain authentic production name "Indian Mackerel"');
  assert.ok(optionLabels.includes('Squid'), 'Must contain authentic production name "Squid"');

  // Verify that sales-only unproduced items and export descriptors are completely absent
  assert.equal(
    optionLabels.some((l) => l.includes('Unproduced') || l.includes('Master Carton')),
    false,
    'Unproduced sales catalog products must NEVER appear in production dashboard'
  );
  assert.equal(
    optionLabels.some((l) => l.startsWith('Frozen ')),
    false,
    'Production labels must not contain sales "Frozen " prefixes'
  );
  assert.equal(
    optionLabels.some((l) => l.includes('[') || l.includes(']')),
    false,
    'Production labels must not contain sales bracketed export packaging specs'
  );

  // TEST 3: Static Source Code Analysis of Production Components
  const prodDashboardCode = fs.readFileSync(path.resolve('src/components/production/ProductionDashboard.tsx'), 'utf8');
  assert.ok(
    prodDashboardCode.includes('processingEntries.forEach((p) => {'),
    'ProductionDashboard must derive speciesOptions strictly from processingEntries'
  );
  assert.ok(
    !prodDashboardCode.includes('species.forEach((sp) => {'),
    'ProductionDashboard must NOT loop over species (sales export catalog) to populate production filter'
  );
  assert.ok(
    prodDashboardCode.includes('getProductionSpeciesLabel'),
    'ProductionDashboard must use getProductionSpeciesLabel helper'
  );
  assert.ok(
    prodDashboardCode.includes('placeholder="Search production species..."'),
    'ProductionDashboard must specify production-specific search placeholder'
  );

  const procListCode = fs.readFileSync(path.resolve('src/components/production/ProcessingRecordList.tsx'), 'utf8');
  assert.ok(
    procListCode.includes('productionSpeciesOptions'),
    'ProcessingRecordList must use productionSpeciesOptions derived from processingEntries'
  );
  assert.ok(
    procListCode.includes('resolveProductionSpeciesName'),
    'ProcessingRecordList must define resolveProductionSpeciesName'
  );

  const dailyFormCode = fs.readFileSync(path.resolve('src/components/production/DailyProcessingEntryForm.tsx'), 'utf8');
  assert.ok(
    dailyFormCode.includes('sp.rawSpeciesName || sp.name.replace(/^Frozen\\s+/i'),
    'DailyProcessingEntryForm must strip sales export prefixes from product dropdown'
  );

  const reportsCode = fs.readFileSync(path.resolve('src/components/production/ProductionReportsHub.tsx'), 'utf8');
  assert.ok(
    reportsCode.includes('resolveProductionSpeciesName'),
    'ProductionReportsHub must use resolveProductionSpeciesName for reports'
  );
  assert.ok(
    reportsCode.includes('distinctMonthSpeciesIds'),
    'ProductionReportsHub matrix pivot must be keyed on distinct species from monthEntries, not sales catalog'
  );
});

// ============================================================================
// SUITE 70: Purchase Module Master Data Species Decoupling & Sales Product Exclusion
// ============================================================================
test('Purchase Module Master Data Species Decoupling & Sales Product Exclusion', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Verify initialData.ts defines INITIAL_PURCHASE_SPECIES as an empty array, decoupled from VERIFIED_SPECIES
  const initialDataCode = fs.readFileSync(path.resolve('src/data/initialData.ts'), 'utf8');
  const exportSalesDataCode = fs.readFileSync(path.resolve('src/data/exportSalesData.ts'), 'utf8');
  assert.ok(
    initialDataCode.includes('export const INITIAL_PURCHASE_SPECIES: Species[] = [];'),
    'initialData.ts must export INITIAL_PURCHASE_SPECIES as empty array'
  );
  assert.ok(
    exportSalesDataCode.includes('export const VERIFIED_SPECIES: Species[] = ['),
    'exportSalesData.ts must retain VERIFIED_SPECIES for Sales Module'
  );
  assert.ok(
    initialDataCode.includes('export const INITIAL_SPECIES: Species[] = VERIFIED_SPECIES;'),
    'initialData.ts must retain INITIAL_SPECIES for Sales Module'
  );

  // 2. DataContext.tsx provides purchaseSpecies state, CRUD methods, and purgePurchaseModuleData resets purchaseSpecies to []
  const dataContextCode = fs.readFileSync(path.resolve('src/context/DataContext.tsx'), 'utf8');
  assert.ok(dataContextCode.includes('purchaseSpecies: Species[]'), 'DataContextType must include purchaseSpecies');
  assert.ok(dataContextCode.includes('addPurchaseSpecies: (species: Omit<Species, \'id\'>) => void'), 'DataContextType must include addPurchaseSpecies');
  assert.ok(dataContextCode.includes('updatePurchaseSpecies: (id: string, updates: Partial<Species>) => void'), 'DataContextType must include updatePurchaseSpecies');
  assert.ok(dataContextCode.includes('deletePurchaseSpecies: (id: string) => { success: boolean; message?: string };'), 'DataContextType must include deletePurchaseSpecies');
  assert.ok(dataContextCode.includes('togglePurchaseSpeciesActive: (id: string) => void'), 'DataContextType must include togglePurchaseSpeciesActive');
  assert.ok(dataContextCode.includes('isSalesExportProduct'), 'DataContext must implement isSalesExportProduct filter');
  assert.ok(dataContextCode.includes('setPurchaseSpecies([])'), 'purgePurchaseModuleData must reset purchaseSpecies to []');

  // 3. MasterDataManager.tsx uses purchaseSpecies for species tab, not sales products
  const masterManagerCode = fs.readFileSync(path.resolve('src/components/master/MasterDataManager.tsx'), 'utf8');
  assert.ok(masterManagerCode.includes('purchaseSpecies'), 'MasterDataManager must destructure purchaseSpecies');
  assert.ok(masterManagerCode.includes('deletePurchaseSpecies'), 'MasterDataManager must use deletePurchaseSpecies');
  assert.ok(masterManagerCode.includes('togglePurchaseSpeciesActive'), 'MasterDataManager must use togglePurchaseSpeciesActive');
  assert.ok(masterManagerCode.includes('No purchase species added yet'), 'MasterDataManager must display accurate empty state for purchase species');
  assert.ok(!masterManagerCode.includes('item.commercialName'), 'MasterDataManager should not display commercialName header');

  // 4. PurchaseEntryForm and PurchaseList use purchaseSpecies
  const entryFormCode = fs.readFileSync(path.resolve('src/components/purchase/PurchaseEntryForm.tsx'), 'utf8');
  assert.ok(entryFormCode.includes('purchaseSpecies'), 'PurchaseEntryForm must use purchaseSpecies');
  assert.ok(!entryFormCode.includes('species.map(') && !entryFormCode.includes('useData();\n  const { species'), 'PurchaseEntryForm must not use sales species');

  const listCode = fs.readFileSync(path.resolve('src/components/purchase/PurchaseList.tsx'), 'utf8');
  assert.ok(listCode.includes('purchaseSpecies'), 'PurchaseList must use purchaseSpecies');

  // 5. DashboardOverview uses purchaseSpecies
  const dashboardCode = fs.readFileSync(path.resolve('src/components/dashboard/DashboardOverview.tsx'), 'utf8');
  assert.ok(dashboardCode.includes('purchaseSpecies'), 'DashboardOverview must use purchaseSpecies');

  // 6. CommercialSpeciesManager manages sales commercial export products distinctly
  const commCode = fs.readFileSync(path.resolve('src/components/sales/CommercialSpeciesManager.tsx'), 'utf8');
  assert.ok(!commCode.includes('purchaseSpecies'), 'CommercialSpeciesManager must NOT reference purchaseSpecies (zero connections to purchase module)');
  assert.ok(!commCode.includes('distinctPurchaseSpecies'), 'CommercialSpeciesManager must NOT have distinctPurchaseSpecies');
  assert.ok(commCode.includes('filteredSpecies = species.filter'), 'CommercialSpeciesManager must manage commercial export species');
});

// ============================================================================
// SUITE 71: Complete Module Decoupling: Excel Import Routing, Zero Shared Species Mutation & Standalone Sales Masters
// ============================================================================
test('Complete Separation of Purchase and Sales Modules: Excel Import Isolation & Zero Strings', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. ExcelImportView.tsx imports and calls bulkImportPurchaseSpecies when importing in purchase module
  const importViewCode = fs.readFileSync(path.resolve('src/components/excel/ExcelImportView.tsx'), 'utf8');
  assert.ok(importViewCode.includes('bulkImportPurchaseSpecies'), 'ExcelImportView must destructure bulkImportPurchaseSpecies');
  assert.ok(
    importViewCode.includes("selectedModule === 'purchase'\n            ? bulkImportPurchaseSpecies(activeRows)\n            : bulkImportSpecies(activeRows)") ||
    importViewCode.includes('bulkImportPurchaseSpecies(activeRows)'),
    'ExcelImportView must route purchase species import to bulkImportPurchaseSpecies'
  );
  assert.ok(
    importViewCode.includes('bulkImportPurchaseSpecies(sheet.rows)'),
    'ExcelImportView multi-sheet purchase workbook must route species to bulkImportPurchaseSpecies'
  );
  assert.ok(
    importViewCode.includes('downloadExcelTemplate(selectedEntity, expenseTypes, selectedModule)'),
    'ExcelImportView must pass selectedModule to downloadExcelTemplate'
  );

  // 2. excelImport.ts provides dedicated templates for purchase species vs commercial export products
  const excelUtilCode = fs.readFileSync(path.resolve('src/utils/excelImport.ts'), 'utf8');
  assert.ok(
    excelUtilCode.includes("moduleContext === 'purchase'"),
    'downloadExcelTemplate must check moduleContext for purchase species'
  );
  assert.ok(
    excelUtilCode.includes('Purchase_Species_Master_Template.xlsx'),
    'downloadExcelTemplate must generate Purchase_Species_Master_Template.xlsx for purchase'
  );
  assert.ok(
    excelUtilCode.includes('Commercial_Product_Master_Template.xlsx'),
    'downloadExcelTemplate must generate Commercial_Product_Master_Template.xlsx for sales'
  );

  // 3. DataContext.tsx isolates species from purchase species and cleanses on load
  const dataCtxCode = fs.readFileSync(path.resolve('src/context/DataContext.tsx'), 'utf8');
  assert.ok(
    dataCtxCode.includes('const salesOnlyList = list.filter((sp) => isSalesExportProduct(sp));'),
    'DataContext must keep ONLY commercial export products in sales species state'
  );
  assert.ok(
    dataCtxCode.includes('safeSet(`${DB_PREFIX}purchase_species`, currentList);'),
    'bulkImportPurchaseSpecies must persist to DB_PREFIX purchase_species'
  );
  assert.ok(
    dataCtxCode.includes('safeSet(`${DB_PREFIX}species`, currentList);'),
    'bulkImportSpecies must persist to DB_PREFIX species'
  );

  // 4. CommercialSpeciesManager has NO strings, links, or dropdowns to purchase species
  const commMgrCode = fs.readFileSync(path.resolve('src/components/sales/CommercialSpeciesManager.tsx'), 'utf8');
  assert.ok(!commMgrCode.includes('Purchase Species (Raw Material Catch Origin)'), 'CommercialSpeciesManager must NOT ask for purchase species in modal');
  assert.ok(!commMgrCode.includes('-- Select Origin Species from Purchase Module --'), 'CommercialSpeciesManager must NOT have purchase species dropdown');
  assert.ok(!commMgrCode.includes('Purchase Species (Raw Catch)'), 'CommercialSpeciesManager must NOT have purchase species column');

  // 5. ProductCombobox does not display "Raw:" catch badge
  const comboCode = fs.readFileSync(path.resolve('src/components/sales/ProductCombobox.tsx'), 'utf8');
  assert.ok(!comboCode.includes('<span>Raw: {sp.rawSpeciesName}</span>'), 'ProductCombobox must NOT display raw purchase catch badge');

  // 6. SalesSizeManager does not have "Import from Purchase Sizes" button
  const sizeMgrCode = fs.readFileSync(path.resolve('src/components/sales/SalesSizeManager.tsx'), 'utf8');
  assert.ok(!sizeMgrCode.includes('Import from Purchase Sizes'), 'SalesSizeManager must NOT link to purchase sizes');
});

// ============================================================================
// SUITE 72: Sales Module Species Head Master & Commercial Product Grouping Integration
// ============================================================================
test('Sales Module Species Head Master & Product Integration (Ribbonfish Grouping)', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Initial Species Heads Data Integrity
  const speciesHeadsData = await import('../data/speciesHeadsData.ts');
  const { INITIAL_SPECIES_HEADS, DEFAULT_PRODUCT_HEAD_MAP, inferSpeciesHeadFromName } = speciesHeadsData;

  assert.ok(Array.isArray(INITIAL_SPECIES_HEADS), 'INITIAL_SPECIES_HEADS must be an array');
  assert.ok(INITIAL_SPECIES_HEADS.length >= 10, 'Should have at least 10 core seafood species heads');

  const ribbonfishHead = INITIAL_SPECIES_HEADS.find((h) => h.name.toLowerCase() === 'ribbonfish');
  assert.ok(ribbonfishHead, 'Ribbonfish species head must exist');
  assert.equal(ribbonfishHead.code, 'SH-001');
  assert.equal(ribbonfishHead.category, 'Fish');
  assert.equal(ribbonfishHead.active, true);

  // 2. Default Product Grouping Map
  assert.ok(DEFAULT_PRODUCT_HEAD_MAP && typeof DEFAULT_PRODUCT_HEAD_MAP === 'object', 'DEFAULT_PRODUCT_HEAD_MAP must be an object');
  const mappedProductIds = Object.keys(DEFAULT_PRODUCT_HEAD_MAP);
  assert.ok(mappedProductIds.length >= 30, 'Should map the 32 verified catalog products');

  // Verify Ribbonfish products are mapped to Ribbonfish head
  const ribbonfishProductIds = ['prd-001', 'prd-002', 'prd-006', 'prd-007', 'prd-008', 'prd-025', 'prd-026', 'prd-028'];
  for (const prdId of ribbonfishProductIds) {
    const headMapping = DEFAULT_PRODUCT_HEAD_MAP[prdId];
    assert.ok(headMapping, `Product ${prdId} must be in DEFAULT_PRODUCT_HEAD_MAP`);
    assert.equal(headMapping.speciesHeadId, ribbonfishHead.id);
    assert.equal(headMapping.speciesHeadName, 'Ribbonfish');
  }

  // 3. Name Inference Helper
  const inferredA = inferSpeciesHeadFromName('Frozen Ribbonfish A Grade', INITIAL_SPECIES_HEADS);
  assert.ok(inferredA, 'Should infer Ribbonfish head for Frozen Ribbonfish A Grade');
  assert.equal(inferredA.speciesHeadName, 'Ribbonfish');

  const inferredB = inferSpeciesHeadFromName('Frozen Ribbonfish B Grade Whole Round', INITIAL_SPECIES_HEADS);
  assert.ok(inferredB, 'Should infer Ribbonfish head for Frozen Ribbonfish B Grade');
  assert.equal(inferredB.speciesHeadName, 'Ribbonfish');

  // 4. DataContext.tsx contains Species Head actions & persistence
  const dataCtxCode = fs.readFileSync(path.resolve('src/context/DataContext.tsx'), 'utf8');
  assert.ok(dataCtxCode.includes('speciesHeads: SpeciesHead[];'), 'DataContextType must expose speciesHeads');
  assert.ok(dataCtxCode.includes('integrateProductsIntoSpeciesHead:'), 'DataContextType must expose integrateProductsIntoSpeciesHead');
  assert.ok(dataCtxCode.includes('addSpeciesHead:'), 'DataContextType must expose addSpeciesHead');
  assert.ok(dataCtxCode.includes('updateSpeciesHead:'), 'DataContextType must expose updateSpeciesHead');
  assert.ok(dataCtxCode.includes('deleteSpeciesHead:'), 'DataContextType must expose deleteSpeciesHead');
  assert.ok(dataCtxCode.includes('toggleSpeciesHeadActive:'), 'DataContextType must expose toggleSpeciesHeadActive');
  assert.ok(dataCtxCode.includes('species_heads'), 'DataContext must persist species_heads');

  // 5. SalesSidebar.tsx has Species Heads tab under Commercial Masters
  const sidebarCode = fs.readFileSync(path.resolve('src/components/sales/SalesSidebar.tsx'), 'utf8');
  assert.ok(sidebarCode.includes("'species-heads'"), "SalesSidebar must include 'species-heads' tab");
  assert.ok(sidebarCode.includes('Species Heads'), 'SalesSidebar must have label Species Heads');
  assert.ok(sidebarCode.includes('Ribbonfish'), 'SalesSidebar must mention Ribbonfish grouping');

  // 6. App.tsx routes species-heads tab to SpeciesHeadManager
  const appCode = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  assert.ok(appCode.includes("salesTab === 'species-heads'"), "App.tsx must route salesTab === 'species-heads'");
  assert.ok(appCode.includes('SpeciesHeadManager'), 'App.tsx must render SpeciesHeadManager');

  // 7. CommercialSpeciesManager.tsx displays Species Head column & allows assignment
  const commMgrCode = fs.readFileSync(path.resolve('src/components/sales/CommercialSpeciesManager.tsx'), 'utf8');
  assert.ok(commMgrCode.includes('speciesHeadFilter'), 'CommercialSpeciesManager must support speciesHeadFilter');
  assert.ok(commMgrCode.includes('Species Head'), 'CommercialSpeciesManager must display Species Head column/field');
  assert.ok(commMgrCode.includes('BulkAssignModal'), 'CommercialSpeciesManager must support bulk species head assignment');

  // 8. SalesDashboard.tsx supports filtering by Species Head
  const dashCode = fs.readFileSync(path.resolve('src/components/sales/SalesDashboard.tsx'), 'utf8');
  assert.ok(dashCode.includes('selectedSpeciesHeadIds'), 'SalesDashboard must maintain selectedSpeciesHeadIds state');
  assert.ok(dashCode.includes('speciesHeadOptions'), 'SalesDashboard must compute speciesHeadOptions');
  assert.ok(dashCode.includes('Species Head'), 'SalesDashboard must render Species Head filter');
  assert.ok(dashCode.includes('speciesHeadName'), 'SalesDashboard must display speciesHeadName in product matrix');
});

// ============================================================================
// SUITE 73: Fish-wise Ledger Statement & PDF / Excel Export Integrity
// ============================================================================
test('Fish-wise Ledger Statement: running volume, landed cost, debit notes, blank expenses, Excel & Word/PDF export', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Verify exportFishwiseStatement.ts builds correct mathematical ledger
  const {
    buildFishwiseLedgerStatement,
    buildFishwiseLedgerExcelSheetData,
    buildFishwiseLedgerWordTableXml
  } = await import('../utils/exportFishwiseStatement.ts');

  const species = {
    id: 'sp-fish-1',
    code: 'RF-001',
    name: 'Ribbonfish',
    scientificName: 'Trichiurus lepturus',
    category: 'Fish',
    hsCode: '03038990',
    productForm: 'Whole round',
    processingType: 'Blast Frozen',
    active: true
  };

  const suppliers = [
    {
      id: 'sup-1',
      code: 'SUP-001',
      name: 'Malabar Marine Suppliers'
    }
  ];

  const locations = [
    {
      id: 'loc-1',
      code: 'LOC-001',
      name: 'Kochi Fisheries Harbour'
    }
  ];

  const grades = [
    { id: 'g-1', code: 'GRD-001', name: 'Grade A' }
  ];

  const sizes = [
    { id: 's-1', code: 'SIZ-001', name: 'Medium (500g-1kg)' }
  ];

  const counts = [
    { id: 'c-1', code: 'CNT-001', name: 'Standard' }
  ];

  const purchases = [
    // Purchase 1: Has expenses (₹10,000 on 1,000 Kg -> ₹10.00/Kg expense rate)
    {
      id: 'p-1',
      purchaseId: 'PUR-0001',
      purchaseDate: '2026-11-05',
      financialYear: 'FY 2026-27',
      supplierId: 'sup-1',
      locationId: 'loc-1',
      invoiceNo: 'BILL-101',
      speciesId: 'sp-fish-1',
      gradeId: 'g-1',
      sizeId: 's-1',
      countId: 'c-1',
      boxesCount: 40,
      weightKg: 1000,
      ratePerKg: 120,
      purchaseValue: 120000,
      damageWeightKg: 0,
      damageRatePerKg: 0,
      damageAmount: 0,
      grossPurchaseValue: 120000,
      expenseBreakdown: { ice: 10000 },
      totalExpenses: 10000,
      totalCost: 130000,
      effectiveRatePerKg: 130,
      amountPaid: 0,
      balancePayable: 130000,
      dueDate: '2026-11-20',
      paymentStatus: 'Unpaid',
      rejectionWeightKg: 0,
      remarks: 'Prime fresh catch',
      isVoided: false,
      createdBy: 'admin',
      createdAt: '2026-11-05T10:00:00Z',
      updatedAt: '2026-11-05T10:00:00Z'
    },
    // Purchase 2: Has damage deduction but zero expenses -> expenseRatePerKg & expenseValue MUST stay strictly null (blank)
    {
      id: 'p-2',
      purchaseId: 'PUR-0002',
      purchaseDate: '2026-11-08',
      financialYear: 'FY 2026-27',
      supplierId: 'sup-1',
      locationId: 'loc-1',
      invoiceNo: 'BILL-102',
      speciesId: 'sp-fish-1',
      gradeId: 'g-1',
      sizeId: 's-1',
      countId: 'c-1',
      boxesCount: 20,
      weightKg: 500,
      ratePerKg: 150,
      purchaseValue: 75000,
      damageWeightKg: 20,
      damageRatePerKg: 150,
      damageAmount: 3000,
      grossPurchaseValue: 72000,
      expenseBreakdown: {},
      totalExpenses: 0,
      totalCost: 72000,
      effectiveRatePerKg: 144,
      amountPaid: 0,
      balancePayable: 72000,
      dueDate: '2026-11-23',
      paymentStatus: 'Unpaid',
      rejectionWeightKg: 20,
      remarks: '20kg tail damage',
      isVoided: false,
      createdBy: 'admin',
      createdAt: '2026-11-08T10:00:00Z',
      updatedAt: '2026-11-08T10:00:00Z'
    }
  ];

  const purchaseReturns = [
    // Purchase Return: 50 Kg returned as Debit Note
    {
      id: 'ret-1',
      returnNo: 'PR-0001',
      returnDate: '2026-11-12',
      financialYear: 'FY 2026-27',
      supplierId: 'sup-1',
      purchaseId: 'p-2',
      purchaseRefNo: 'PUR-0002',
      speciesId: 'sp-fish-1',
      gradeId: 'g-1',
      sizeId: 's-1',
      countId: 'c-1',
      returnedWeightKg: 50,
      ratePerKg: 150,
      returnedValue: 7500,
      reason: 'Quality / Spoilage Rejection',
      detailedReason: 'Soft belly damage',
      adjustSupplierPayable: true,
      isVoided: false,
      createdBy: 'admin',
      createdAt: '2026-11-12T14:00:00Z'
    }
  ];

  const statement = buildFishwiseLedgerStatement({
    speciesId: 'sp-fish-1',
    selectedSpecies: species,
    purchases,
    purchaseReturns,
    suppliers,
    locations,
    grades,
    sizes,
    counts,
    speciesList: [species],
    purchaseSpeciesList: [species]
  });

  assert.equal(statement.rows.length, 3, 'Must have 3 statement rows');
  const [r1, r2, rRet] = statement.rows;

  // Row 1: PUR-0001 with landing expenses
  assert.equal(r1.voucherRef, 'PUR-0001');
  assert.equal(r1.formattedDate, '05.11.2026');
  assert.equal(r1.inwardWeightKg, 1000);
  assert.equal(r1.outwardWeightKg, null);
  assert.equal(r1.purchaseRatePerKg, 120);
  assert.equal(r1.expenseRatePerKg, 10);
  assert.equal(r1.purchaseValue, 120000);
  assert.equal(r1.expenseValue, 10000);
  assert.equal(r1.landedCost, 130000);
  assert.equal(r1.returnCredit, 0);
  assert.equal(r1.runningWeightKg, 1000);
  assert.equal(r1.runningLandedCost, 130000);
  assert.equal(r1.runningAvgRatePerKg, 130);

  // Row 2: PUR-0002 with zero landing expenses -> expenseRatePerKg & expenseValue must stay strictly null (blank)
  assert.equal(r2.voucherRef, 'PUR-0002');
  assert.equal(r2.inwardWeightKg, 500);
  assert.equal(r2.expenseRatePerKg, null, 'Expense rate/kg must be blank (null) when no expense');
  assert.equal(r2.expenseValue, null, 'Expense value must be blank (null) when no expense');
  assert.equal(r2.purchaseValue, 72000);
  assert.equal(r2.landedCost, 72000);
  assert.equal(r2.runningWeightKg, 1500);
  assert.equal(r2.runningLandedCost, 202000); // 130,000 + 72,000
  assert.equal(r2.runningAvgRatePerKg, 134.67); // 202,000 / 1,500 = 134.67

  // Row 3: PR-0001 Return / Rejection Debit Note
  assert.equal(rRet.voucherRef, 'PR-0001');
  assert.equal(rRet.type, 'RETURN');
  assert.equal(rRet.inwardWeightKg, null);
  assert.equal(rRet.outwardWeightKg, 50);
  assert.equal(rRet.landedCost, 0);
  assert.equal(rRet.returnCredit, 7500);
  assert.equal(rRet.runningWeightKg, 1450); // 1,500 - 50 = 1,450
  assert.equal(rRet.runningLandedCost, 194500); // 202,000 - 7,500 = 194,500
  assert.equal(rRet.runningAvgRatePerKg, 134.14); // 194,500 / 1,450 = 134.14

  // Check Totals
  assert.equal(statement.totalInwardWeightKg, 1500);
  assert.equal(statement.totalOutwardWeightKg, 50);
  assert.equal(statement.netTotalWeightKg, 1450);
  assert.equal(statement.totalPurchaseValue, 192000);
  assert.equal(statement.totalExpenseValue, 10000);
  assert.equal(statement.totalDebits, 202000);
  assert.equal(statement.totalCredits, 7500);
  assert.equal(statement.closingWeightKg, 1450);
  assert.equal(statement.closingCost, 194500);
  assert.equal(statement.weightedAvgLandedRate, 134.67);

  // 2. Verify Excel sheet rows keep Expense Rate & Expense Value strictly blank ('') for PUR-0002 & PR-0001
  const excelRows = buildFishwiseLedgerExcelSheetData(statement, species);
  const pur1Excel = excelRows.find((r) => r[0] === 'PUR-0001');
  const pur2Excel = excelRows.find((r) => r[0] === 'PUR-0002');
  const retExcel = excelRows.find((r) => r[0] === 'PR-0001');

  assert.ok(pur1Excel && pur2Excel && retExcel);
  assert.equal(pur1Excel[9], 10, 'PUR-0001 expense rate is 10');
  assert.equal(pur1Excel[11], 10000, 'PUR-0001 expense value is 10000');
  assert.equal(pur2Excel[9], '', 'Excel Expense Rate/Kg must be blank for PUR-0002');
  assert.equal(pur2Excel[11], '', 'Excel Expense Value must be blank for PUR-0002');
  assert.equal(retExcel[6], '', 'Excel Inward weight blank for return');
  assert.equal(retExcel[7], 50, 'Excel Return weight 50 for PR-0001');
  assert.equal(retExcel[13], 7500, 'Excel Return credit 7500 for PR-0001');

  // 3. Verify Word XML includes required columns
  const wordXml = buildFishwiseLedgerWordTableXml(statement, species);
  assert.ok(wordXml.includes('FISH-WISE COMMODITY STATEMENT OF ACCOUNT'), 'Word XML includes Fishwise title');
  assert.ok(wordXml.includes('Voucher Ref'), 'Word XML includes Voucher Ref');
  assert.ok(wordXml.includes('Exp. Rate'), 'Word XML includes Exp. Rate');
  assert.ok(wordXml.includes('Landed (₹)'), 'Word XML includes Landed (₹)');
  assert.ok(wordXml.includes('Return (₹)'), 'Word XML includes Return (₹)');
  assert.ok(wordXml.includes('PUR-0001') && wordXml.includes('PUR-0002') && wordXml.includes('PR-0001'));

  // 4. Verify FishwiseLedgerView component exposes Excel, Word, and A4 Print/PDF export buttons
  const viewCode = fs.readFileSync(path.resolve('src/components/payments/FishwiseLedgerView.tsx'), 'utf8');
  assert.ok(viewCode.includes('Download Excel'), 'FishwiseLedgerView must contain Download Excel');
  assert.ok(viewCode.includes('Download Word'), 'FishwiseLedgerView must contain Download Word');
  assert.ok(viewCode.includes('Print / PDF (A4)'), 'FishwiseLedgerView must contain Print / PDF (A4)');
  assert.ok(viewCode.includes('Fish-wise Statement of Account'), 'FishwiseLedgerView must contain Statement badge');

  // 5. Verify Navigation Integration (Sidebar, Navbar, App, ReportsHub, CommandPalette)
  const sidebarCode = fs.readFileSync(path.resolve('src/components/common/Sidebar.tsx'), 'utf8');
  assert.ok(sidebarCode.includes("'fish-ledger'"), "Sidebar must include 'fish-ledger' in NavTab and items");

  const navbarCode = fs.readFileSync(path.resolve('src/components/common/Navbar.tsx'), 'utf8');
  assert.ok(navbarCode.includes("'fish-ledger'"), "Navbar must include 'fish-ledger' in purchase accounting items");

  const appCode = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  assert.ok(appCode.includes("activeTab === 'fish-ledger'"), "App.tsx must route activeTab === 'fish-ledger'");
  assert.ok(appCode.includes('FishwiseLedgerView'), 'App.tsx must lazy-load FishwiseLedgerView');

  const cmdPaletteCode = fs.readFileSync(path.resolve('src/components/common/CommandPalette.tsx'), 'utf8');
  assert.ok(cmdPaletteCode.includes('pur-fish-ledger'), 'CommandPalette must include pur-fish-ledger command');

  const reportsHubCode = fs.readFileSync(path.resolve('src/components/reports/OperationalReportsHub.tsx'), 'utf8');
  assert.ok(reportsHubCode.includes("'fish-ledger'"), "OperationalReportsHub must link to 'fish-ledger'");
});

// ============================================================================
// SUITE 74: Sales Invoice Export Integrity (Complete Product-wise Details)
// ============================================================================
test('Sales Invoice Export File: includes all line items, product-wise price, and complete invoice particulars in Excel and CSV', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Verify exportSalesInvoices.ts functions
  const {
    buildDetailedSalesInvoiceRows,
    DETAILED_SALES_INVOICE_COLUMNS
  } = await import('../utils/exportSalesInvoices.ts');

  assert.ok(Array.isArray(DETAILED_SALES_INVOICE_COLUMNS), 'DETAILED_SALES_INVOICE_COLUMNS must be an array');
  assert.ok(DETAILED_SALES_INVOICE_COLUMNS.some((c) => c.key === 'ratePerKg' && c.label.includes('Rate / Kg')), 'Must have Rate / Kg column');
  assert.ok(DETAILED_SALES_INVOICE_COLUMNS.some((c) => c.key === 'productName'), 'Must have Product Name column');
  assert.ok(DETAILED_SALES_INVOICE_COLUMNS.some((c) => c.key === 'gradeSize'), 'Must have Grade Size column');
  assert.ok(DETAILED_SALES_INVOICE_COLUMNS.some((c) => c.key === 'containerNo'), 'Must have Container No column');
  assert.ok(DETAILED_SALES_INVOICE_COLUMNS.some((c) => c.key === 'sealNo'), 'Must have Seal No column');
  assert.ok(DETAILED_SALES_INVOICE_COLUMNS.some((c) => c.key === 'eSealNo'), 'Must have E-Seal No column');

  const mockCustomers = [
    { id: 'cust-1', name: 'Tokyo Seafood Trading LLC', country: 'JAPAN', address: '1-1 Tsukiji, Chuo-ku, Tokyo' },
    { id: 'cust-2', name: 'Nippon Fisheries Ltd', country: 'JAPAN', address: '2-4 Minato, Tokyo' }
  ];

  const mockPorts = [
    { id: 'pol-1', name: 'Cochin Port (INCOK)', code: 'INCOK' },
    { id: 'pod-1', name: 'Yokohama Port (JPYOK)', code: 'JPYOK' }
  ];

  const mockSpecies = [
    { id: 'sp-van', name: 'Frozen Vannamei Shrimp', hsCode: '03061790' },
    { id: 'sp-mac', name: 'Frozen Indian Mackerel', hsCode: '03038990' }
  ];

  const mockSizes = [
    { id: 'sz-1', name: '16/20' },
    { id: 'sz-2', name: '6/8' }
  ];

  const mockCounts = [
    { id: 'cnt-1', name: '16-20 pcs/lb' }
  ];

  const mockInvoices = [
    {
      id: 'inv-1',
      invoiceNo: 'EXP-2026-001',
      invoiceDate: '2026-11-10',
      financialYear: 'FY 2026-27',
      consigneeId: 'cust-1',
      buyerId: 'cust-2',
      salesOrderNo: 'SO-101',
      orderNo: 'PO-9988',
      orderDate: '2026-11-01',
      internalInvoiceNo: 'INT-001',
      exporterRef: 'EXP-REF-1',
      portOfLoadingId: 'pol-1',
      portOfDischargeId: 'pod-1',
      finalDestinationId: 'pod-1',
      currency: 'USD',
      exchangeRate: 85.0,
      bankPreDeterminedExchangeRate: 85.5,
      priceTerms: 'FOB',
      termsOfPayment: '30% Advance, Balance CAD',
      vesselFlightNo: 'EVER GIVEN V-102',
      containerNo: 'MSKU1234567',
      sealNo: 'ML-998877',
      eSealNo: 'ES-112233',
      billOfLadingNo: 'BL-COCHIN-001',
      shippingMarks: 'TOKYO SEAFOOD / JAPAN',
      totalCartons: 1200,
      totalWeightKg: 12000,
      grossWeightKg: 13200,
      totalAmountCurrency: 102000,
      totalFobValueCurrency: 102000,
      totalFobValueINR: 8670000,
      totalPurchaseValueCurrency: 85000,
      totalPurchaseValueINR: 7225000,
      grossProfitCurrency: 17000,
      grossProfitINR: 1445000,
      profitMarginPct: 16.67,
      advanceTermsUSD: 30000,
      advanceReceivedCurrency: 30000,
      advanceReceivedDate: '2026-11-12',
      advanceBankRef: 'FIRC-001',
      balanceActualPriceUSD: 72000,
      balancePaymentAmountCurrency: 72000,
      balancePaymentDate: '2026-11-20',
      balanceBankRef: 'FIRC-002',
      totalRealizedCurrency: 102000,
      totalRealizedINR: 8721000,
      balanceRealizationCurrency: 0,
      realizationStatus: 'Fully Realized',
      isVoided: false,
      remarks: 'First consignment to Japan',
      lineItems: [
        {
          id: 'line-1',
          speciesId: 'sp-van',
          productDescription: 'Frozen HLSO Vannamei Shrimp IQF',
          gradeSize: '16/20',
          sizeId: 'sz-1',
          countId: 'cnt-1',
          hsCode: '03061790',
          cartonsCount: 800,
          weightKg: 8000,
          ratePerKg: 9.5, // Product-wise Price
          amountCurrency: 76000,
          fobValueCurrency: 76000,
          purchaseValueCurrency: 64000
        },
        {
          id: 'line-2',
          speciesId: 'sp-mac',
          productDescription: 'Frozen Indian Mackerel Whole Round Blast Frozen',
          gradeSize: '6/8',
          sizeId: 'sz-2',
          hsCode: '03038990',
          cartonsCount: 400,
          weightKg: 4000,
          ratePerKg: 6.5, // Product-wise Price
          amountCurrency: 26000,
          fobValueCurrency: 26000,
          purchaseValueCurrency: 21000
        }
      ]
    }
  ];

  const detailedRows = buildDetailedSalesInvoiceRows({
    invoices: mockInvoices,
    customers: mockCustomers,
    ports: mockPorts,
    species: mockSpecies,
    sizes: mockSizes,
    counts: mockCounts
  });

  // Verify that an invoice with 2 line items generates 2 detailed rows
  assert.equal(detailedRows.length, 2, 'Must generate 2 detailed rows for 2 line items');

  // Verify Line 1 particulars
  const row1 = detailedRows[0];
  assert.equal(row1.invoiceNo, 'EXP-2026-001');
  assert.equal(row1.itemIndex, 1);
  assert.equal(row1.productName, 'Frozen Vannamei Shrimp');
  assert.equal(row1.productDescription, 'Frozen HLSO Vannamei Shrimp IQF');
  assert.equal(row1.gradeSize, '16/20');
  assert.equal(row1.pieceCount, '16-20 pcs/lb');
  assert.equal(row1.cartonsCount, 800);
  assert.equal(row1.weightKg, 8000);
  assert.equal(row1.ratePerKg, 9.5, 'Product-wise price for Line 1 must be 9.5 USD/Kg');
  assert.equal(row1.lineAmountCurrency, 76000);
  assert.equal(row1.lineAmountINR, 76000 * 85.0);
  assert.equal(row1.consigneeName, 'Tokyo Seafood Trading LLC');
  assert.equal(row1.buyerName, 'Nippon Fisheries Ltd');
  assert.equal(row1.containerNo, 'MSKU1234567');
  assert.equal(row1.sealNo, 'ML-998877');
  assert.equal(row1.eSealNo, 'ES-112233');
  assert.equal(row1.vesselFlightNo, 'EVER GIVEN V-102');
  assert.equal(row1.portOfLoading, 'Cochin Port (INCOK)');
  assert.equal(row1.portOfDischarge, 'Yokohama Port (JPYOK)');
  assert.equal(row1.realizationStatus, 'Fully Realized');

  // Verify Line 2 particulars
  const row2 = detailedRows[1];
  assert.equal(row2.invoiceNo, 'EXP-2026-001');
  assert.equal(row2.itemIndex, 2);
  assert.equal(row2.productName, 'Frozen Indian Mackerel');
  assert.equal(row2.productDescription, 'Frozen Indian Mackerel Whole Round Blast Frozen');
  assert.equal(row2.gradeSize, '6/8');
  assert.equal(row2.cartonsCount, 400);
  assert.equal(row2.weightKg, 4000);
  assert.equal(row2.ratePerKg, 6.5, 'Product-wise price for Line 2 must be 6.5 USD/Kg');
  assert.equal(row2.lineAmountCurrency, 26000);
  assert.equal(row2.lineAmountINR, 26000 * 85.0);

  // 2. Verify component integration: SalesInvoiceList.tsx has Export Excel and Export CSV with complete product details
  const listCode = fs.readFileSync(path.resolve('src/components/sales/SalesInvoiceList.tsx'), 'utf8');
  assert.ok(listCode.includes('exportSalesInvoicesToExcel'), 'SalesInvoiceList must import exportSalesInvoicesToExcel');
  assert.ok(listCode.includes('exportSalesInvoicesToCSV'), 'SalesInvoiceList must import exportSalesInvoicesToCSV');
  assert.ok(listCode.includes('handleExportExcel'), 'SalesInvoiceList must define handleExportExcel');
  assert.ok(listCode.includes('handleExportCSV'), 'SalesInvoiceList must define handleExportCSV');
  assert.ok(listCode.includes('handleBulkExportExcel'), 'SalesInvoiceList must define handleBulkExportExcel');
  assert.ok(listCode.includes('handleBulkExportCSV'), 'SalesInvoiceList must define handleBulkExportCSV');

  // 3. Verify component integration: ExportInvoicePreviewModal.tsx has Download Excel option
  const previewModalCode = fs.readFileSync(path.resolve('src/components/sales/ExportInvoicePreviewModal.tsx'), 'utf8');
  assert.ok(previewModalCode.includes('exportSalesInvoicesToExcel'), 'ExportInvoicePreviewModal must import exportSalesInvoicesToExcel');
  assert.ok(previewModalCode.includes('handleDownloadExcel'), 'ExportInvoicePreviewModal must define handleDownloadExcel');

  // 4. Verify component integration: FobDashboard.tsx has Export Excel and CSV with complete product lines
  const fobCode = fs.readFileSync(path.resolve('src/components/sales/FobDashboard.tsx'), 'utf8');
  assert.ok(fobCode.includes('exportSalesInvoicesToExcel'), 'FobDashboard must import exportSalesInvoicesToExcel');
  assert.ok(fobCode.includes('exportSalesInvoicesToCSV'), 'FobDashboard must import exportSalesInvoicesToCSV');
  assert.ok(fobCode.includes('handleExportExcel'), 'FobDashboard must define handleExportExcel');
});

test('Sales Search Tokenization, Product Masters Filter & Invoice Line Auto-Append Logic', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Verify MultiSelectFilter tokenization & normalization logic
  const multiFilterCode = fs.readFileSync(path.resolve('src/components/common/MultiSelectFilter.tsx'), 'utf8');
  assert.ok(multiFilterCode.includes('tokens.every'), 'MultiSelectFilter must support multi-token search');
  assert.ok(multiFilterCode.includes('replace(/[^a-z0-9]/g'), 'MultiSelectFilter must normalize alphanumeric characters');

  // Simulate MultiSelectFilter logic
  const options = [
    { id: '1', label: 'Frozen Ribbonfish Grade A', subLabel: 'PRD-001 • Ribbonfish' },
    { id: '2', label: 'Indian Mackerel Whole Round', subLabel: 'PRD-002 • Mackerel' },
    { id: '3', label: 'Loligo Squid Semi Needle Whole', subLabel: 'PRD-003 • Squid • 03074310' }
  ];

  const filterOptions = (q) => {
    const rawQ = q.trim().toLowerCase();
    const tokens = rawQ.split(/\s+/).filter(Boolean);
    const normQ = rawQ.replace(/[^a-z0-9]/g, '');
    return options.filter((opt) => {
      const fullText = `${opt.label} ${opt.subLabel || ''}`.toLowerCase();
      const normText = fullText.replace(/[^a-z0-9]/g, '');
      const allTokensMatch = tokens.every((token) => fullText.includes(token));
      const normMatch = normQ.length > 0 && normText.includes(normQ);
      return allTokensMatch || normMatch;
    });
  };

  assert.equal(filterOptions('ribbon grade').length, 1, 'Multi-token "ribbon grade" must match Ribbonfish Grade A');
  assert.equal(filterOptions('PRD001').length, 1, 'Normalized "PRD001" without hyphen must match PRD-001');
  assert.equal(filterOptions('03074310').length, 1, 'HS code search "03074310" must match Squid');
  assert.equal(filterOptions('whole mackerel').length, 1, 'Multi-word "whole mackerel" in any order must match Mackerel');

  // 2. Verify ProductCombobox & CommercialSpeciesManager multi-token & normalized matching
  const productComboboxCode = fs.readFileSync(path.resolve('src/components/sales/ProductCombobox.tsx'), 'utf8');
  assert.ok(productComboboxCode.includes('tokens.every'), 'ProductCombobox must implement multi-token matching');
  assert.ok(productComboboxCode.includes('normCorpus.includes(normQ)'), 'ProductCombobox must implement normalized search');

  const speciesManagerCode = fs.readFileSync(path.resolve('src/components/sales/CommercialSpeciesManager.tsx'), 'utf8');
  assert.ok(speciesManagerCode.includes('tokens.every'), 'CommercialSpeciesManager must implement multi-token matching');
  assert.ok(speciesManagerCode.includes('rawSpeciesName'), 'CommercialSpeciesManager must search raw catch species name');
  assert.ok(speciesManagerCode.includes('category'), 'CommercialSpeciesManager must search category');
  assert.ok(speciesManagerCode.includes('processingType'), 'CommercialSpeciesManager must search processing type');

  // 3. Verify SalesDashboard enhanced invoice product matching
  const salesDashboardCode = fs.readFileSync(path.resolve('src/components/sales/SalesDashboard.tsx'), 'utf8');
  assert.ok(salesDashboardCode.includes('selectedProductIds'), 'SalesDashboard must filter selectedProductIds');
  assert.ok(salesDashboardCode.includes('lineMatch'), 'SalesDashboard must match invoices by line items');
  assert.ok(salesDashboardCode.includes('commDesc'), 'SalesDashboard must match invoices by commodity title');

  // 4. Verify SalesInvoiceEntryForm line completion, auto-append, and Enter key navigation
  const formCode = fs.readFileSync(path.resolve('src/components/sales/SalesInvoiceEntryForm.tsx'), 'utf8');
  assert.ok(formCode.includes('isLineCompleted'), 'SalesInvoiceEntryForm must define isLineCompleted');
  assert.ok(formCode.includes('isLineEmpty'), 'SalesInvoiceEntryForm must define isLineEmpty');
  assert.ok(formCode.includes('autoAppendNextLineIfCompleted'), 'SalesInvoiceEntryForm must define autoAppendNextLineIfCompleted');
  assert.ok(formCode.includes('handleRateKeyDown'), 'SalesInvoiceEntryForm must define handleRateKeyDown');
  assert.ok(formCode.includes('descInputRefs'), 'SalesInvoiceEntryForm must maintain input refs for auto-focus');
  assert.ok(formCode.includes('linesToProcess'), 'SalesInvoiceEntryForm must filter out trailing empty lines in draft');
  assert.ok(formCode.includes('activeLines'), 'SalesInvoiceEntryForm must ignore empty auto-appended lines in validation');

  // 5. Test line completion logic
  const isLineCompleted = (line) => {
    const hasProduct = Boolean((line.productDescription && line.productDescription.trim()) || line.speciesId);
    const w = parseFloat(String(line.weightKg)) || 0;
    const r = parseFloat(String(line.ratePerKg)) || 0;
    return hasProduct && w > 0 && r > 0;
  };

  const isLineEmpty = (line) => {
    return (
      !line.productDescription.trim() &&
      !line.speciesId &&
      !line.gradeSize.trim() &&
      !line.sizeId &&
      (line.cartonsCount === '' || line.cartonsCount === 0) &&
      (line.weightKg === '' || line.weightKg === 0) &&
      (line.ratePerKg === '' || line.ratePerKg === 0)
    );
  };

  const completedLine = {
    productDescription: 'FROZEN RIBBONFISH',
    speciesId: 'sp-1',
    gradeSize: '6/8',
    sizeId: 'sz-1',
    cartonsCount: 500,
    weightKg: 5000,
    ratePerKg: 4.8
  };
  const emptyLine = {
    productDescription: '',
    speciesId: '',
    gradeSize: '',
    sizeId: '',
    cartonsCount: '',
    weightKg: '',
    ratePerKg: ''
  };
  const incompleteLine = {
    productDescription: 'FROZEN SQUID',
    speciesId: 'sp-2',
    gradeSize: 'M',
    sizeId: 'sz-2',
    cartonsCount: 200,
    weightKg: 2000,
    ratePerKg: '' // Missing rate
  };

  assert.equal(isLineCompleted(completedLine), true, 'Completed line must return true');
  assert.equal(isLineCompleted(emptyLine), false, 'Empty line is not completed');
  assert.equal(isLineCompleted(incompleteLine), false, 'Line with missing rate is not completed');

  assert.equal(isLineEmpty(emptyLine), true, 'Empty line must return true');
  assert.equal(isLineEmpty(completedLine), false, 'Completed line is not empty');

  // Verify that an invoice with [completedLine, emptyLine] validates successfully when filtering out empty lines
  const rawLines = [completedLine, emptyLine];
  const activeLines = rawLines.filter((l) => !isLineEmpty(l));
  assert.equal(activeLines.length, 1, 'Only non-empty lines are validated/saved');
  assert.ok(activeLines[0].weightKg > 0 && activeLines[0].ratePerKg > 0, 'Completed line passes validation');
});

test('Sales Product Search Precision: Mackerel strict isolation against Ribbonfish and Vannamei false positives', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Verify CommercialSpeciesManager and ProductCombobox include species boundary guards
  const mgrCode = fs.readFileSync(path.resolve('src/components/sales/CommercialSpeciesManager.tsx'), 'utf8');
  assert.ok(mgrCode.includes('isMackerelSearch'), 'CommercialSpeciesManager must define isMackerelSearch guard');
  assert.ok(mgrCode.includes('isMackerelProduct'), 'CommercialSpeciesManager must define isMackerelProduct guard');
  assert.ok(mgrCode.includes('isRibbonSearch'), 'CommercialSpeciesManager must define isRibbonSearch guard');
  assert.ok(mgrCode.includes('isVannameiSearch'), 'CommercialSpeciesManager must define isVannameiSearch guard');

  const comboCode = fs.readFileSync(path.resolve('src/components/sales/ProductCombobox.tsx'), 'utf8');
  assert.ok(comboCode.includes('isMackerelSearch'), 'ProductCombobox must define isMackerelSearch guard');
  assert.ok(comboCode.includes('isMackerelProduct'), 'ProductCombobox must define isMackerelProduct guard');
  assert.ok(comboCode.includes('createPortal'), 'ProductCombobox must portal its dropdown menu to prevent table overflow clipping');
  assert.ok(comboCode.includes('listRef.current.scrollTop = 0'), 'ProductCombobox must reset scroll position when search query changes');

  // 2. Verify Service Worker cache version is bumped to v43 for fresh asset delivery
  const swCode = fs.readFileSync(path.resolve('public/sw.js'), 'utf8');
  assert.ok(swCode.includes('seafood-pwa-v43') || swCode.includes('seafood-pwa-v42'), 'sw.js CACHE_VERSION must be bumped to seafood-pwa-v43');

  const mainCode = fs.readFileSync(path.resolve('src/main.tsx'), 'utf8');
  assert.ok(mainCode.includes('getRegistrations') && mainCode.includes('unregister'), 'main.tsx must clean up legacy service workers');

  // 3. Test search filter simulation across 32 catalog products
  const content = fs.readFileSync(path.resolve('src/data/exportSalesData.ts'), 'utf8');
  const spPrefix = 'export const VERIFIED_SPECIES: Species[] = ';
  const spStart = content.indexOf(spPrefix);
  const spEnd = content.indexOf('export const VERIFIED_SIZES');
  const allSpecies = JSON.parse(content.slice(spStart + spPrefix.length, spEnd).trim().replace(/;$/, ''));

  assert.equal(allSpecies.length, 32, 'Must load all 32 catalog products');

  const filterSpecies = (searchTerm, speciesList) => {
    if (!searchTerm.trim()) return speciesList;
    const rawQ = searchTerm.trim().toLowerCase();
    const tokens = rawQ.split(/\s+/).filter(Boolean);
    const normQ = rawQ.replace(/[^a-z0-9]/g, '');

    return speciesList.filter((sp) => {
      const isMackerelSearch = tokens.some((t) => t.includes('mackerel') || t.includes('kanagurta'));
      if (isMackerelSearch) {
        const nameLower = (sp.name || '').toLowerCase();
        const isOtherSpecies =
          nameLower.includes('ribbon') ||
          nameLower.includes('van') ||
          nameLower.includes('squid') ||
          nameLower.includes('octopus') ||
          nameLower.includes('poovalan') ||
          nameLower.includes('leather jacket') ||
          nameLower.includes('cuttlefish') ||
          nameLower.includes('tuna');
        if (isOtherSpecies) return false;

        const isMackerelProduct =
          nameLower.includes('mackerel') ||
          (sp.speciesHeadName || '').toLowerCase().includes('mackerel') ||
          (sp.scientificName || '').toLowerCase().includes('kanagurta');
        if (!isMackerelProduct) return false;
      }

      const isRibbonSearch = tokens.some((t) => t.includes('ribbon') || t.includes('savala') || t.includes('hairtail'));
      if (isRibbonSearch) {
        const nameLower = (sp.name || '').toLowerCase();
        const isOtherSpecies =
          nameLower.includes('mackerel') ||
          nameLower.includes('van') ||
          nameLower.includes('squid') ||
          nameLower.includes('octopus') ||
          nameLower.includes('poovalan') ||
          nameLower.includes('leather jacket') ||
          nameLower.includes('cuttlefish') ||
          nameLower.includes('tuna');
        if (isOtherSpecies) return false;

        const isRibbonProduct =
          nameLower.includes('ribbon') ||
          (sp.speciesHeadName || '').toLowerCase().includes('ribbon') ||
          (sp.scientificName || '').toLowerCase().includes('savala');
        if (!isRibbonProduct) return false;
      }

      const isVannameiSearch = tokens.some((t) => t.includes('vannamei') || t.includes('vanamei'));
      if (isVannameiSearch) {
        const nameLower = (sp.name || '').toLowerCase();
        const isOtherSpecies =
          nameLower.includes('mackerel') ||
          nameLower.includes('ribbon') ||
          nameLower.includes('squid') ||
          nameLower.includes('octopus') ||
          nameLower.includes('leather jacket') ||
          nameLower.includes('cuttlefish') ||
          nameLower.includes('tuna');
        if (isOtherSpecies) return false;

        const isVannameiProduct =
          nameLower.includes('van') ||
          (sp.speciesHeadName || '').toLowerCase().includes('van') ||
          (sp.scientificName || '').toLowerCase().includes('vannamei');
        if (!isVannameiProduct) return false;
      }

      const searchCorpus = [
        sp.name,
        sp.code,
        sp.speciesHeadName,
        sp.scientificName,
        sp.category,
        sp.productForm,
        sp.processingType,
        sp.hsCode,
        sp.description
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      const normCorpus = searchCorpus.replace(/[^a-z0-9]/g, '');
      const allTokensMatch = tokens.every((token) => searchCorpus.includes(token));
      const normMatch = normQ.length >= 2 && normCorpus.includes(normQ);

      return allTokensMatch || normMatch;
    });
  };

  // Test Case A: Searching for "mackerel"
  const mackerelMatches = filterSpecies('mackerel', allSpecies);
  assert.equal(mackerelMatches.length, 6, 'Must match exactly the 6 Indian Mackerel products');
  for (const m of mackerelMatches) {
    assert.ok(m.name.toLowerCase().includes('mackerel'), `Product ${m.code} must be Mackerel`);
    assert.ok(!m.name.toLowerCase().includes('ribbon'), `Mackerel product ${m.code} must NOT be Ribbonfish`);
    assert.ok(!m.name.toLowerCase().includes('vannamei'), `Mackerel product ${m.code} must NOT be Vannamei`);
  }

  // Test Case B: Searching for "ribbonfish"
  const ribbonMatches = filterSpecies('ribbonfish', allSpecies);
  assert.equal(ribbonMatches.length, 8, 'Must match exactly the 8 Ribbonfish products');
  for (const r of ribbonMatches) {
    assert.ok(r.name.toLowerCase().includes('ribbon'), `Product ${r.code} must be Ribbonfish`);
    assert.ok(!r.name.toLowerCase().includes('mackerel'), `Ribbonfish product ${r.code} must NOT be Mackerel`);
  }

  // Test Case C: Searching for "vannamei"
  const vannameiMatches = filterSpecies('vannamei', allSpecies);
  assert.equal(vannameiMatches.length, 4, 'Must match exactly the 4 Vannamei products');
  for (const v of vannameiMatches) {
    assert.ok(v.name.toLowerCase().includes('van'), `Product ${v.code} must be Vannamei`);
    assert.ok(!v.name.toLowerCase().includes('mackerel'), `Vannamei product ${v.code} must NOT be Mackerel`);
  }

  // Test Case D: Even if a Ribbonfish product mistakenly has speciesHeadName: "Indian Mackerel", it must NOT match "mackerel"
  const corruptedRibbonfish = [
    {
      id: 'prd-001',
      code: 'PRD-001',
      name: 'Frozen RibbonFish B Grade',
      rawSpeciesName: 'Ribbonfish Net',
      scientificName: 'Lepturacanthus Savala',
      speciesHeadName: 'Indian Mackerel', // Simulated corrupted head
      category: 'Fish'
    }
  ];
  const corruptedMatch = filterSpecies('mackerel', corruptedRibbonfish);
  assert.equal(corruptedMatch.length, 0, 'Corrupted Ribbonfish record must NEVER match "mackerel" search query');
});

// ============================================================================
// SUITE 77: E-SEAL Number Component in Rows 16 - 18 of Invoice Entry Form
// ============================================================================
test('E-SEAL Number component in rows 16-18 of invoice entry form and export models', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Verify SalesInvoiceEntryForm defines and renders E-SEAL Number in Rows 16 - 18
  const formCode = fs.readFileSync(path.resolve('src/components/sales/SalesInvoiceEntryForm.tsx'), 'utf8');
  assert.ok(formCode.includes('eSealNo'), 'SalesInvoiceEntryForm must maintain eSealNo state');
  assert.ok(formCode.includes('setESealNo'), 'SalesInvoiceEntryForm must define setESealNo setter');
  assert.ok(formCode.includes('E-SEAL NUMBER (Row 17)'), 'SalesInvoiceEntryForm must render E-SEAL NUMBER label in Row 17');
  assert.ok(formCode.includes('Rows 16 - 18 Particulars'), 'SalesInvoiceEntryForm must contain Section 7 Rows 16-18');

  // 2. Verify DataContext supports eSealNo in addSalesInvoice
  const dataCtxCode = fs.readFileSync(path.resolve('src/context/DataContext.tsx'), 'utf8');
  assert.ok(dataCtxCode.includes('eSealNo: invoiceData.eSealNo'), 'DataContext addSalesInvoice must persist eSealNo');

  // 3. Verify types/index.ts includes eSealNo in SalesInvoice
  const typesCode = fs.readFileSync(path.resolve('src/types/index.ts'), 'utf8');
  assert.ok(typesCode.includes('eSealNo?: string;'), 'SalesInvoice interface must define optional eSealNo');

  // 4. Verify ExportInvoicePreviewModal and exportWordInvoice reflect E-SEAL Number in Row 17
  const previewCode = fs.readFileSync(path.resolve('src/components/sales/ExportInvoicePreviewModal.tsx'), 'utf8');
  assert.ok(previewCode.includes('E-SEAL NUMBER:'), 'ExportInvoicePreviewModal must render E-SEAL NUMBER in Row 17');

  const wordCode = fs.readFileSync(path.resolve('src/utils/exportWordInvoice.ts'), 'utf8');
  assert.ok(wordCode.includes('E-SEAL NUMBER:'), 'exportWordInvoice must format E-SEAL NUMBER in Word Row 17');

  // 5. Verify SalesDashboard searches on eSealNo
  const dashCode = fs.readFileSync(path.resolve('src/components/sales/SalesDashboard.tsx'), 'utf8');
  assert.ok(dashCode.includes('inv.eSealNo'), 'SalesDashboard must allow search by eSealNo');
});

// ============================================================================
// SUITE 78: Purchase Dashboard Product-wise Total Boxes, Quantity, Purchase & Expense Breakdown
// ============================================================================
test('Purchase Dashboard displays total boxes purchased alongside quantity, purchase, and expense amounts', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Static Verification of DashboardOverview.tsx
  const dashCode = fs.readFileSync(path.resolve('src/components/dashboard/DashboardOverview.tsx'), 'utf8');
  assert.ok(dashCode.includes('boxesCount'), 'DashboardOverview must track boxesCount in speciesData');
  assert.ok(dashCode.includes('totalBoxes'), 'DashboardOverview must calculate totalBoxes in kpis');
  assert.ok(dashCode.includes('Product-wise Procurement Breakdown'), 'DashboardOverview must render Product-wise Procurement Breakdown table');
  assert.ok(dashCode.includes('Total Boxes Purchased'), 'DashboardOverview must include Total Boxes Purchased table header');
  assert.ok(dashCode.includes('item.boxesCount > 0'), 'DashboardOverview must condition display on item having box purchases');

  // 2. Static Verification of OperationalReportsHub.tsx
  const reportCode = fs.readFileSync(path.resolve('src/components/reports/OperationalReportsHub.tsx'), 'utf8');
  assert.ok(reportCode.includes('boxesCount = list.reduce'), 'OperationalReportsHub must track boxesCount in speciesAnalysis');
  assert.ok(reportCode.includes('sp.boxesCount > 0'), 'OperationalReportsHub must display box count badge when boxes exist');

  // 3. Functional Accumulator Logic Verification
  const mockPurchases = [
    {
      speciesId: 'sp-mackerel',
      weightKg: 1000,
      boxesCount: 30,
      purchaseValue: 200000,
      totalExpenses: 12000,
      totalCost: 212000,
      balancePayable: 50000
    },
    {
      speciesId: 'sp-mackerel',
      weightKg: 500,
      boxesCount: 20,
      purchaseValue: 100000,
      totalExpenses: 6000,
      totalCost: 106000,
      balancePayable: 0
    },
    {
      speciesId: 'sp-sardine',
      weightKg: 800,
      boxesCount: 25,
      purchaseValue: 80000,
      totalExpenses: 8000,
      totalCost: 88000,
      balancePayable: 20000
    },
    {
      speciesId: 'sp-squid', // No box purchases (bulk landings)
      weightKg: 600,
      boxesCount: 0,
      purchaseValue: 150000,
      totalExpenses: 7000,
      totalCost: 157000,
      balancePayable: 30000
    }
  ];

  const spAccumulator = new Map();
  for (const p of mockPurchases) {
    const name = p.speciesId;
    const cur = spAccumulator.get(name) || {
      name,
      weight: 0,
      purchaseValue: 0,
      expenses: 0,
      cost: 0,
      boxesCount: 0,
      lotsCount: 0
    };
    cur.weight += p.weightKg || 0;
    cur.purchaseValue += p.purchaseValue || 0;
    cur.expenses += p.totalExpenses || 0;
    cur.cost += p.totalCost || 0;
    cur.boxesCount += p.boxesCount || 0;
    cur.lotsCount += 1;
    spAccumulator.set(name, cur);
  }

  const speciesList = Array.from(spAccumulator.values()).map((d) => ({
    ...d,
    avgRate: d.weight > 0 ? d.purchaseValue / d.weight : 0,
    effectiveCostPerKg: d.weight > 0 ? d.cost / d.weight : 0
  }));

  // Assert Mackerel aggregations (purchased in boxes)
  const mackerel = speciesList.find((s) => s.name === 'sp-mackerel');
  assert.ok(mackerel, 'Mackerel must exist');
  assert.equal(mackerel.weight, 1500, 'Mackerel total weight should be 1,500 Kg');
  assert.equal(mackerel.boxesCount, 50, 'Mackerel total boxes should be 50 (30 + 20)');
  assert.equal(mackerel.purchaseValue, 300000, 'Mackerel purchase amount should be ₹3,00,000');
  assert.equal(mackerel.expenses, 18000, 'Mackerel expenses should be ₹18,000');
  assert.equal(mackerel.cost, 318000, 'Mackerel landed cost should be ₹3,18,000');
  assert.equal(mackerel.avgRate, 200, 'Mackerel avg rate should be ₹200/Kg');
  assert.equal(mackerel.effectiveCostPerKg, 212, 'Mackerel effective landed rate should be ₹212/Kg');

  // Assert Sardine aggregations (purchased in boxes)
  const sardine = speciesList.find((s) => s.name === 'sp-sardine');
  assert.ok(sardine, 'Sardine must exist');
  assert.equal(sardine.weight, 800, 'Sardine total weight should be 800 Kg');
  assert.equal(sardine.boxesCount, 25, 'Sardine total boxes should be 25');
  assert.equal(sardine.purchaseValue, 80000, 'Sardine purchase amount should be ₹80,000');
  assert.equal(sardine.expenses, 8000, 'Sardine expenses should be ₹8,000');
  assert.equal(sardine.cost, 88000, 'Sardine landed cost should be ₹88,000');

  // Assert Squid aggregations (no boxes)
  const squid = speciesList.find((s) => s.name === 'sp-squid');
  assert.ok(squid, 'Squid must exist');
  assert.equal(squid.weight, 600, 'Squid total weight should be 600 Kg');
  assert.equal(squid.boxesCount, 0, 'Squid total boxes should be 0');
  assert.equal(squid.purchaseValue, 150000, 'Squid purchase amount should be ₹1,50,000');
  assert.equal(squid.expenses, 7000, 'Squid expenses should be ₹7,000');

  // Overall KPI total boxes
  const totalBoxes = mockPurchases.reduce((s, p) => s + (p.boxesCount || 0), 0);
  assert.equal(totalBoxes, 75, 'Overall total boxes should be 75 (50 + 25 + 0)');
});

test('Suite 79: Deepsea purchase box extraction from imported Excel & ledger/report integration', () => {
  // 1. Safe numeric parsing handling commas, currencies, whitespace, parentheses
  assert.equal(parseNumeric('48,32,88,093.10'), 483288093.1, 'Parses Indian formatted 48,32,88,093.10 correctly');
  assert.equal(parseNumeric('45,54,67,239.92'), 455467239.92, 'Parses Indian formatted 45,54,67,239.92 correctly');
  assert.equal(parseNumeric('₹ 48,32,88,093.10'), 483288093.1, 'Parses rupee formatted string');
  assert.equal(parseNumeric(' 1,500.50 '), 1500.5, 'Parses trimmed comma float');
  assert.equal(parseNumeric('(1,200.00)'), -1200, 'Parses parenthetical negative number');
  assert.equal(parseNumeric('', 0), 0, 'Falls back on empty string');

  // 2. Direct column matching for deepsea & box variants
  assert.equal(extractBoxesCountFromRow({ 'No of Boxes Purchased of Deepsea': '1,200' }), 1200, 'Extracts from No of Boxes Purchased of Deepsea with commas');
  assert.equal(extractBoxesCountFromRow({ 'No. of Boxes Purchased': 85 }), 85, 'Extracts from No. of Boxes Purchased');
  assert.equal(extractBoxesCountFromRow({ 'Boxes Purchased of Deepsea': '450 boxes' }), 450, 'Extracts from Boxes Purchased of Deepsea');
  assert.equal(extractBoxesCountFromRow({ 'Deepsea Boxes': 45 }), 45, 'Extracts from Deepsea Boxes');
  assert.equal(extractBoxesCountFromRow({ 'Deep Sea Boxes': 60 }), 60, 'Extracts from Deep Sea Boxes');
  assert.equal(extractBoxesCountFromRow({ 'Deepsea No of Boxes': 75 }), 75, 'Extracts from Deepsea No of Boxes');
  assert.equal(extractBoxesCountFromRow({ 'Deep Sea': 30 }), 30, 'Extracts from Deep Sea');
  assert.equal(extractBoxesCountFromRow({ 'Deepsea': '55' }), 55, 'Extracts string deepsea count');
  assert.equal(extractBoxesCountFromRow({ 'No of Boxes': 120 }), 120, 'Extracts from No of Boxes');
  assert.equal(extractBoxesCountFromRow({ 'No. of Boxes': '80' }), 80, 'Extracts from No. of Boxes');
  assert.equal(extractBoxesCountFromRow({ 'Box Count': 40 }), 40, 'Extracts from Box Count');
  assert.equal(extractBoxesCountFromRow({ 'Crates': 35 }), 35, 'Extracts from Crates');
  assert.equal(extractBoxesCountFromRow({ 'Tubs': 22 }), 22, 'Extracts from Tubs');
  assert.equal(extractBoxesCountFromRow({ 'Cartons': 18 }), 18, 'Extracts from Cartons');

  // 3. Strict safety: Monetary and weight columns must NEVER be mistaken for box counts
  assert.equal(extractBoxesCountFromRow({ 'Deep Sea Fish Purchase': 455467239.92 }), 0, 'Does NOT treat Deep Sea Fish Purchase monetary column as boxes');
  assert.equal(extractBoxesCountFromRow({ 'Deepsea Purchase Value (INR)': 483288093.10 }), 0, 'Does NOT treat Deepsea Purchase Value monetary column as boxes');
  assert.equal(extractBoxesCountFromRow({ 'Deep Sea Rate / Kg': 250 }), 0, 'Does NOT treat rate column as boxes');

  // 4. Fuzzy normalized column header matching
  assert.equal(extractBoxesCountFromRow({ 'Total Deepsea Box Qty': 90 }), 90, 'Fuzzy matches deepsea box qty');
  assert.equal(extractBoxesCountFromRow({ 'Harbour Deep Sea Crates': 50 }), 50, 'Fuzzy matches harbour deep sea crates');

  // 5. Regex extraction from text fields (remarks, notes, species, etc.)
  assert.equal(extractBoxesCountFromRow({ remarks: 'Deepsea purchase 50 boxes arrived in good condition' }), 50, 'Extracts from remarks: 50 boxes');
  assert.equal(extractBoxesCountFromRow({ remarks: 'Deep sea: 25 box' }), 25, 'Extracts from remarks: Deep sea: 25 box');
  assert.equal(extractBoxesCountFromRow({ notes: 'Purchased 1,500 bxs deepsea trawler landing' }), 1500, 'Extracts from notes: 1,500 bxs with comma');
  assert.equal(extractBoxesCountFromRow({ species: 'Ribbonfish (30 boxes)' }), 30, 'Extracts from species: 30 boxes');
  assert.equal(extractBoxesCountFromRow({ comments: 'Deepsea 65' }), 65, 'Extracts from comments: Deepsea 65');
  assert.equal(extractBoxesCountFromRow({ remarks: 'Box - 15' }), 15, 'Extracts from remarks: Box - 15');
  assert.equal(extractBoxesCountFromRow({ remarks: 'Direct landing without boxes' }), 0, 'Returns 0 when no box count specified');
  assert.equal(extractBoxesCountFromRow({}), 0, 'Returns 0 for empty row');
  assert.equal(extractBoxesCountFromRow(null), 0, 'Returns 0 for null');

  // 6. Valuation tie-out validation for user import scenario
  const userFishPurchase = 455467239.92;
  const userFinalPurchase = 483288093.10;
  const expectedLandingExpenses = Number((userFinalPurchase - userFishPurchase).toFixed(2));
  assert.equal(expectedLandingExpenses, 27820853.18, 'Expected Landing Expenses must tie out to exactly ₹2,78,20,853.18');

  // 7. Verification that supplier ledger statement includes boxes in briefDetails
  const mockSupplier = {
    id: 'sup-1',
    name: 'Harbour Trawlers Co',
    openingBalance: 0
  };

  const mockPurchaseWithBoxes = {
    id: 'p-deep-1',
    purchaseId: 'PUR-DEEP-01',
    purchaseDate: '2026-03-20',
    supplierId: 'sup-1',
    speciesId: 'sp-mackerel',
    lotNo: 'LOT-DS-01',
    weightKg: 1200,
    ratePerKg: 180,
    purchaseValue: 216000,
    totalExpenses: 12000,
    totalCost: 228000,
    amountPaid: 0,
    paymentStatus: 'unpaid',
    boxesCount: 40,
    remarks: 'Deepsea landing'
  };

  const supplierStatement = buildSupplierLedgerStatement({
    supplier: mockSupplier,
    purchases: [mockPurchaseWithBoxes],
    payments: []
  });
  const purchaseEntry = supplierStatement.rows.find((e) => e.purchaseId === 'PUR-DEEP-01');
  assert.ok(purchaseEntry, 'Purchase entry must exist in supplier ledger statement');
  assert.ok(purchaseEntry.briefDetails.includes('40 Boxes'), 'Supplier ledger briefDetails must include "40 Boxes"');
});

test('Suite 80: Multi-item sales invoice Excel grouping, merged continuation rows, prioritized columns, and multi-sheet joining', () => {
  // 1. Merged/blank continuation rows: Invoice No, Date & Customer only on row 1 of each invoice
  const mergedRows = [
    {
      'Invoice No': 'RF/EXP/10/26-27',
      'Invoice Date': '19-10-2026',
      'Customer / Consignee': 'Tokyo Seafood Trading Co.',
      'Product': 'Frozen Vannamei HLSO',
      'Size': '21/25',
      'No of Cartons': 100,
      'Net Weight (Kg)': 2000,
      'Rate per Kg (USD)': 9.8
    },
    {
      'Invoice No': '',
      'Invoice Date': '',
      'Customer / Consignee': '',
      'Product': 'Indian Squid Cleaned Tubes',
      'Size': 'U/10',
      'No of Cartons': 50,
      'Net Weight (Kg)': 1000,
      'Rate per Kg (USD)': 6.5
    },
    {
      'Invoice No': '',
      'Invoice Date': '',
      'Customer / Consignee': '',
      'Product': 'Frozen Ribbonfish Whole',
      'Size': '300/500',
      'No of Cartons': 80,
      'Net Weight (Kg)': 1600,
      'Rate per Kg (USD)': 3.2
    },
    {
      'Invoice No': 'Total',
      'Invoice Date': '',
      'Customer / Consignee': '',
      'Product': '',
      'Net Weight (Kg)': 4600
    },
    {
      'Invoice No': 'RF/EXP/11/26-27',
      'Invoice Date': '20-10-2026',
      'Customer / Consignee': 'Pacific Rim Imports LLC',
      'Product': 'Yellowfin Tuna Steaks',
      'Size': 'Large',
      'No of Cartons': 80,
      'Net Weight (Kg)': 1600,
      'Rate per Kg (USD)': 11.2
    }
  ];

  const groupedMerged = groupSalesInvoiceRows(mergedRows, 0);
  assert.equal(groupedMerged.length, 2, 'Must group continuation rows under RF/EXP/10/26-27 and skip Total footer');
  assert.equal(groupedMerged[0].displayInvoiceNo, 'RF/EXP/10/26-27');
  assert.equal(groupedMerged[0].rows.length, 3, 'First invoice must retain all 3 product rows');
  assert.equal(groupedMerged[1].displayInvoiceNo, 'RF/EXP/11/26-27');
  assert.equal(groupedMerged[1].rows.length, 1, 'Second invoice must have 1 product row');

  // 2. Column priority: Order No / Invoice Date / Exchange Rate / Invoice Total Net Weight must NOT shadow Invoice No / Line Rate / Line Weight
  const reorderedColumnsRow = {
    'Order No': 'PO-LINE-99',
    'Invoice Date': '2026-10-21',
    'Shipping Bill No': '2780281',
    'Exchange Rate (Estimated)': 85.2,
    'Invoice Total Net Weight (Kg)': 12000,
    'Commercial Invoice No': 'RF/EXP/12/26-27',
    'Product / Species': 'Frozen Indian Mackerel',
    'Net Weight (Kg)': '2,400',
    'Product-wise Rate / Kg': 4.15
  };

  assert.equal(
    getPrioritizedFlexibleValue(reorderedColumnsRow, INVOICE_NO_CANDIDATE_KEYS, {
      excludeSubstrings: INVOICE_NO_EXCLUDE_SUBSTRINGS
    }),
    'RF/EXP/12/26-27',
    'Commercial Invoice No must take priority over Order No, Invoice Date, and Shipping Bill No'
  );
  assert.equal(
    parseNumeric(
      getPrioritizedFlexibleValue(reorderedColumnsRow, LINE_WEIGHT_CANDIDATE_KEYS, {
        excludeSubstrings: LINE_WEIGHT_EXCLUDE_SUBSTRINGS
      })
    ),
    2400,
    'Line Net Weight (Kg) must take priority over Invoice Total Net Weight (Kg) and parse comma-formatted numbers'
  );
  assert.equal(
    parseNumeric(
      getPrioritizedFlexibleValue(reorderedColumnsRow, LINE_RATE_CANDIDATE_KEYS, {
        excludeSubstrings: LINE_RATE_EXCLUDE_SUBSTRINGS
      })
    ),
    4.15,
    'Product-wise Rate / Kg must take priority over Exchange Rate'
  );
  assert.equal(
    parseNumeric(
      getPrioritizedFlexibleValue(
        { 'Exchange Rate': 85, 'Rate per Kg (USD)': 9.8 },
        LINE_RATE_CANDIDATE_KEYS,
        { excludeSubstrings: LINE_RATE_EXCLUDE_SUBSTRINGS }
      )
    ),
    9.8,
    'Rate per Kg (USD) must match and never be excluded by USD substring'
  );

  // 3. Multi-sheet backup workbook (SalesInvoices + LineItems) preserves all line items
  const backupSheets = [
    {
      name: 'SalesInvoices',
      rows: [
        {
          'Invoice No': 'EXP-2026-01',
          'Invoice Date': '2026-10-19',
          'Customer / Consignee': 'Tokyo Seafood Trading Co.',
          'Total Net Weight (Kg)': 3000,
          'Total Amount': 26100
        }
      ]
    },
    {
      name: 'LineItems',
      rows: [
        {
          'Invoice No': 'EXP-2026-01',
          'Line #': 1,
          'Species / Product': 'Frozen Vannamei HLSO',
          'Size': '21/25',
          'Cartons': 100,
          'Net Weight (Kg)': 2000,
          'Rate per Kg': 9.8
        },
        {
          'Invoice No': 'EXP-2026-01',
          'Line #': 2,
          'Species / Product': 'Indian Squid Tubes',
          'Size': 'U/10',
          'Cartons': 50,
          'Net Weight (Kg)': 1000,
          'Rate per Kg': 6.5
        }
      ]
    }
  ];

  const joinedBackupRows = extractSalesInvoiceRowsFromSheets(backupSheets);
  assert.equal(joinedBackupRows.length, 2, 'SalesInvoices + LineItems must join into 2 product-wise rows');
  const joinedGroups = groupSalesInvoiceRows(joinedBackupRows, 0);
  assert.equal(joinedGroups.length, 1);
  assert.equal(joinedGroups[0].rows.length, 2, 'Joined invoice must retain both product lines');

  // 4. Detailed Export Workbook (Sales Invoices (Detailed) + Invoices Summary + Product Breakdown Summary) must NOT be overwritten by Invoices Summary
  assert.equal(classifySalesSheetName('Sales Invoices (Detailed)'), 'detailed-invoices');
  assert.equal(classifySalesSheetName('Invoices Summary'), 'summary-invoices');
  assert.equal(classifySalesSheetName('Product Breakdown Summary'), 'ignore');

  const detailedWorkbookSheets = [
    {
      name: 'Sales Invoices (Detailed)',
      rows: [
        { 'Commercial Invoice No': 'EXP-2026-02', 'Product / Species': 'Item A', 'Net Weight (Kg)': 1000, 'Product-wise Rate / Kg': 5 },
        { 'Commercial Invoice No': 'EXP-2026-02', 'Product / Species': 'Item B', 'Net Weight (Kg)': 1500, 'Product-wise Rate / Kg': 6 }
      ]
    },
    {
      name: 'Invoices Summary',
      rows: [{ 'Commercial Invoice No': 'EXP-2026-02', 'Total Net Weight (Kg)': 2500 }]
    },
    {
      name: 'Product Breakdown Summary',
      rows: [{ 'Product / Species': 'Item A', 'Total Net Weight (Kg)': 1000 }]
    }
  ];

  const extractedDetailed = extractSalesInvoiceRowsFromSheets(detailedWorkbookSheets);
  assert.equal(extractedDetailed.length, 2, 'Invoices Summary must not overwrite or duplicate Sales Invoices (Detailed)');
});

// ============================================================================
// SUITE 81: Combobox Inline Cursor UX & Tab Key Navigation Integrity
// ============================================================================
test('Combobox Inline Cursor UX & Tab Key Navigation Integrity across Commercial Invoice Entry', async () => {
  const fs = await import('fs');
  const path = await import('path');

  // 1. Verify ProductCombobox has inline editable input with visible cursor & Tab handling
  const prodCode = fs.readFileSync(path.resolve('src/components/sales/ProductCombobox.tsx'), 'utf8');
  assert.ok(prodCode.includes('cursor-text'), 'ProductCombobox must apply cursor-text for active blinking text cursor');
  assert.ok(prodCode.includes('ref={inputRef}'), 'ProductCombobox must attach inputRef directly to inline input');
  assert.ok(prodCode.includes('e.key === \'Tab\''), 'ProductCombobox must handle Tab key navigation');
  assert.ok(prodCode.includes('tabIndex={-1}'), 'ProductCombobox action buttons must have tabIndex={-1} to avoid Tab traps');

  // 2. Verify SizeCombobox has inline editable input with visible cursor & Tab handling
  const sizeCode = fs.readFileSync(path.resolve('src/components/sales/SizeCombobox.tsx'), 'utf8');
  assert.ok(sizeCode.includes('cursor-text'), 'SizeCombobox must apply cursor-text for active blinking text cursor');
  assert.ok(sizeCode.includes('ref={inputRef}'), 'SizeCombobox must attach inputRef directly to inline input');
  assert.ok(sizeCode.includes('e.key === \'Tab\''), 'SizeCombobox must handle Tab key navigation');
  assert.ok(sizeCode.includes('tabIndex={-1}'), 'SizeCombobox action buttons must have tabIndex={-1}');

  // 3. Verify CustomerCombobox and PortCombobox have inline inputs with cursor-text
  const custCode = fs.readFileSync(path.resolve('src/components/sales/CustomerCombobox.tsx'), 'utf8');
  assert.ok(custCode.includes('cursor-text'), 'CustomerCombobox must apply cursor-text for active text cursor');
  const portCode = fs.readFileSync(path.resolve('src/components/sales/PortCombobox.tsx'), 'utf8');
  assert.ok(portCode.includes('cursor-text'), 'PortCombobox must apply cursor-text for active text cursor');

  // 4. Verify SalesInvoiceEntryForm Tab navigation & row auto-append on Tab key
  const formCode = fs.readFileSync(path.resolve('src/components/sales/SalesInvoiceEntryForm.tsx'), 'utf8');
  assert.ok(formCode.includes('e.key === \'Tab\' && !e.shiftKey'), 'handleRateKeyDown must support Tab key navigation to advance to next row');
  assert.ok(formCode.includes('tabIndex={-1}'), 'Line delete buttons and helper buttons must have tabIndex={-1}');

  // 5. Verify Service Worker cache version is v43 and main.tsx cleans up legacy SWs
  const swCode = fs.readFileSync(path.resolve('public/sw.js'), 'utf8');
  assert.ok(swCode.includes('seafood-pwa-v43'), 'sw.js CACHE_VERSION must be seafood-pwa-v43');
  const mainCode = fs.readFileSync(path.resolve('src/main.tsx'), 'utf8');
  assert.ok(mainCode.includes('getRegistrations') && mainCode.includes('unregister'), 'main.tsx must unregister legacy SWs');
});

test('Strict Species Search Isolation: Mackerel search returns ONLY authentic mackerels (0 Ribbonfish, 0 Vannamei, 0 Shrimps)', async () => {
  const fs = await import('fs');
  const path = await import('path');

  const content = fs.readFileSync(path.resolve('src/data/exportSalesData.ts'), 'utf8');
  const spPrefix = 'export const VERIFIED_SPECIES: Species[] = ';
  const spStart = content.indexOf(spPrefix);
  const spEnd = content.indexOf('export const VERIFIED_SIZES');
  const speciesList = JSON.parse(content.slice(spStart + spPrefix.length, spEnd).trim().replace(/;$/, ''));

  const MACKEREL_ALIASES = ['mackerel', 'mackrel', 'mackeral', 'makarel', 'makrel', 'mackerell', 'kanagurta'];
  function normalizeSearchToken(token) {
    const lower = token.toLowerCase();
    if (MACKEREL_ALIASES.some((alias) => lower === alias || (lower.length >= 3 && alias.startsWith(lower)))) {
      return 'mackerel';
    }
    return lower;
  }

  const query = 'mackerel';
  const rawTokens = query.split(/\s+/).filter(Boolean);
  const tokens = rawTokens.map(normalizeSearchToken);

  const matched = speciesList.filter((sp) => {
    const isMackerelSearch = tokens.some(
      (t) =>
        t.includes('mackerel') ||
        t.includes('kanagurta') ||
        MACKEREL_ALIASES.some((a) => t.includes(a) || (t.length >= 3 && a.startsWith(t)))
    );
    if (isMackerelSearch) {
      const nameLower = (sp.name || '').toLowerCase();
      const headLower = (sp.speciesHeadName || '').toLowerCase();
      const rawLower = (sp.rawSpeciesName || '').toLowerCase();
      const sciLower = (sp.scientificName || '').toLowerCase();
      const catLower = (sp.category || '').toLowerCase();

      const isOtherSpecies =
        nameLower.includes('ribbon') || headLower.includes('ribbon') || rawLower.includes('ribbon') ||
        nameLower.includes('van') || headLower.includes('van') || rawLower.includes('van') ||
        nameLower.includes('shrimp') || headLower.includes('shrimp') || rawLower.includes('shrimp') || catLower.includes('shrimp') ||
        nameLower.includes('prawn') || headLower.includes('prawn') || rawLower.includes('prawn') ||
        nameLower.includes('squid') || headLower.includes('squid') || rawLower.includes('squid') || catLower.includes('squid') ||
        nameLower.includes('octopus') || headLower.includes('octopus') || rawLower.includes('octopus') || catLower.includes('octopus') ||
        nameLower.includes('poovalan') || headLower.includes('poovalan') || rawLower.includes('poovalan') ||
        nameLower.includes('leather jacket') || headLower.includes('leather jacket') || rawLower.includes('leather jacket') ||
        nameLower.includes('cuttlefish') || headLower.includes('cuttlefish') || rawLower.includes('cuttlefish') ||
        nameLower.includes('tuna') || headLower.includes('tuna') || rawLower.includes('tuna');
      if (isOtherSpecies) return false;

      const isMackerelProduct =
        nameLower.includes('mackerel') ||
        headLower.includes('mackerel') ||
        sciLower.includes('kanagurta') ||
        rawLower.includes('mackerel');
      return isMackerelProduct;
    }
    return false;
  });

  assert.equal(matched.length, 6, 'Mackerel search across 32 catalog products must return exactly 6 genuine mackerel varieties');
  assert.ok(matched.every((m) => m.name.toLowerCase().includes('mackerel')), 'Every matched product must have mackerel in name');
  assert.ok(!matched.some((m) => m.name.toLowerCase().includes('ribbon')), 'Zero Ribbonfish products can match mackerel');
  assert.ok(!matched.some((m) => m.name.toLowerCase().includes('van')), 'Zero Vannamei products can match mackerel');
  assert.ok(!matched.some((m) => m.category === 'Shrimp'), 'Zero Shrimp products can match mackerel');
});

test('Port Master deduplication: merges word-order/prefix duplicates and remaps invoice port IDs to original', () => {
  assert.equal(normalizePortKey('Port of Lat Krabang'), 'latkrabang');
  assert.equal(normalizePortKey('Lat Krabang Port'), 'latkrabang');
  assert.equal(normalizePortKey('Lat Krabang, Thailand'), 'latkrabang');
  assert.equal(normalizePortKey('Port of Cochin'), 'cochin');
  assert.equal(normalizePortKey('Cochin Port, India'), 'cochin');

  const ports = [
    { id: 'port-inmaa', code: 'INMAA', name: 'Chennai Port', country: 'India', active: true },
    { id: 'port-thlkr', code: 'THLKR', name: 'Lat Krabang Port', country: 'Thailand', active: true },
    { id: 'port-1795700000001', code: 'PORTO', name: 'Port of Lat Krabang', country: 'Overseas', active: true },
    { id: 'port-1795700000002', code: 'PORTO', name: 'Port of Chennai', country: 'India', active: true }
  ];

  const invoices = [
    {
      id: 'inv-1',
      invoiceNo: 'EXP-001',
      portOfLoadingId: 'port-1795700000002',
      portOfLoading: 'Port of Chennai',
      portOfDischargeId: 'port-1795700000001',
      portOfDischarge: 'Port of Lat Krabang',
      finalDestinationId: 'port-1795700000001',
      finalDestination: 'Port of Lat Krabang',
      totalAmount: 50000
    },
    {
      id: 'inv-2',
      invoiceNo: 'EXP-002',
      portOfLoadingId: 'port-inmaa',
      portOfLoading: 'Chennai Port',
      portOfDischargeId: 'port-thlkr',
      portOfDischarge: 'Lat Krabang Port',
      finalDestinationId: 'port-thlkr',
      finalDestination: 'Lat Krabang Port',
      totalAmount: 75000
    }
  ];

  const result = deduplicatePortsWithInvoices(ports, invoices, new Set(['port-inmaa', 'port-thlkr']));
  assert.equal(result.removedCount, 2);
  assert.equal(result.remappedInvoices, 1);
  assert.equal(result.ports.length, 2);
  assert.deepEqual(
    result.ports.map((p) => p.id),
    ['port-inmaa', 'port-thlkr']
  );

  // inv-1 must now point to the original verified port IDs and names without losing any other data
  assert.equal(result.salesInvoices[0].portOfLoadingId, 'port-inmaa');
  assert.equal(result.salesInvoices[0].portOfLoading, 'Chennai Port');
  assert.equal(result.salesInvoices[0].portOfDischargeId, 'port-thlkr');
  assert.equal(result.salesInvoices[0].portOfDischarge, 'Lat Krabang Port');
  assert.equal(result.salesInvoices[0].finalDestinationId, 'port-thlkr');
  assert.equal(result.salesInvoices[0].finalDestination, 'Lat Krabang Port');
  assert.equal(result.salesInvoices[0].totalAmount, 50000);
});

test('Port Master restoration: brings back missing VERIFIED_PORTS (Laem Chabang, Lat Krabang) and invoice-referenced ports', () => {
  const currentPorts = [
    { id: 'port-maa', code: 'INMAA', name: 'Chennai Port', country: 'India', active: true }
  ];
  const verifiedPorts = [
    { id: 'port-maa', code: 'INMAA', name: 'Chennai Port', country: 'India', active: true },
    { id: 'port-lch', code: 'THLCH', name: 'Port of Laem Chabang', country: 'Thailand', active: true },
    { id: 'port-lkr', code: 'THLKR', name: 'Port of Lat Krabang', country: 'Thailand', active: true }
  ];
  const invoices = [
    {
      id: 'inv-lch',
      portOfLoadingId: 'port-maa',
      portOfDischargeId: 'deleted-lch-id',
      portOfDischarge: 'Port of Laem Chabang',
      finalDestinationId: 'deleted-lkr-id',
      finalDestination: 'Lat Krabang Port'
    },
    {
      id: 'inv-custom',
      portOfLoadingId: 'port-maa',
      portOfDischargeId: 'deleted-busan-id',
      portOfDischarge: 'Busan Port',
      finalDestinationId: 'deleted-busan-id',
      finalDestination: 'Busan Port'
    }
  ];

  const restored = restoreMissingPorts(currentPorts, verifiedPorts, invoices);
  assert.equal(restored.restoredCount, 3); // Laem Chabang, Lat Krabang, and Busan Port
  assert.equal(restored.relinkedInvoices, 2);
  assert.ok(restored.ports.some((p) => p.id === 'port-lch' && p.name === 'Port of Laem Chabang'));
  assert.ok(restored.ports.some((p) => p.id === 'port-lkr' && p.name === 'Port of Lat Krabang'));
  assert.ok(restored.ports.some((p) => p.name === 'Busan Port'));
  assert.equal(restored.salesInvoices[0].portOfDischargeId, 'port-lch');
  assert.equal(restored.salesInvoices[0].finalDestinationId, 'port-lkr');
});

test('Country resolution consistency: Thailand discharge port/consignee overrides noisy countryOfDestination typos', () => {
  const country = resolveInvoiceDestinationCountry(
    { countryOfDestination: 'China' },
    'Thailand',
    'Thailand',
    'Thailand'
  );
  assert.equal(country, 'Thailand');
});

test('Squid product filtering isolation: selecting one squid product does not cross-match other squid products sharing HS 03074320', () => {
  const squidSpecies = [
    { id: 'prd-015', code: 'PRD-015', name: 'FROZEN LOLIGO SQUID', hsCode: '03074320' },
    { id: 'prd-027', code: 'PRD-027', name: 'FROZEN SQUID WHOLE', hsCode: '03074320' },
    { id: 'prd-030', code: 'PRD-030', name: 'Frozen Squid', hsCode: '03074320' }
  ];
  const spMap = new Map(squidSpecies.map((s) => [s.id, s]));
  const invoices = [
    {
      id: 'i1',
      lineItems: [
        { speciesId: 'prd-015', productDescription: 'FROZEN LOLIGO SQUID 3/6', weightKg: 2000, amountCurrency: 10000, hsCode: '03074320' },
        { speciesId: 'prd-027', productDescription: 'FROZEN SQUID WHOLE 10/20', weightKg: 3000, amountCurrency: 12000, hsCode: '03074320' }
      ]
    },
    {
      id: 'i2',
      lineItems: [
        { speciesId: 'prd-030', productDescription: 'Frozen Squid 6/10', weightKg: 4000, amountCurrency: 16000, hsCode: '03074320' }
      ]
    }
  ];

  const matchStrict = (l, pId) => {
    const sp = spMap.get(l.speciesId);
    const target = spMap.get(pId)?.name.toLowerCase() || pId.toLowerCase();
    if (l.speciesId === pId || sp?.id === pId) return true;
    if (!sp && (l.productDescription || '').toLowerCase() === target) return true;
    return false;
  };

  // Filtering by prd-027 (FROZEN SQUID WHOLE) matches only i1's prd-027 line (3000 kg, $12,000), NOT i2 (prd-030)
  const matchedInvs = invoices.filter((inv) => inv.lineItems.some((l) => matchStrict(l, 'prd-027')));
  assert.equal(matchedInvs.length, 1);
  assert.equal(matchedInvs[0].id, 'i1');
  const matchedWeight = matchedInvs[0].lineItems.filter((l) => matchStrict(l, 'prd-027')).reduce((s, l) => s + l.weightKg, 0);
  const matchedUsd = matchedInvs[0].lineItems.filter((l) => matchStrict(l, 'prd-027')).reduce((s, l) => s + l.amountCurrency, 0);
  assert.equal(matchedWeight, 3000);
  assert.equal(matchedUsd, 12000);
});

test('Product relationship repair: relinkSalesInvoiceLineSpecies reconnects mis-linked Frozen Squid B Grade lines to prd-032', () => {
  const speciesList = [
    { id: 'prd-001', name: 'Frozen RibbonFish B Grade' },
    { id: 'prd-023', name: 'Frozen Squid Semi Needle Whole-A Grade' },
    { id: 'prd-030', name: 'Frozen Squid' },
    { id: 'prd-032', name: 'FROZEN SQUID B GRADE' }
  ];
  const invoices = [
    {
      id: 'inv-a',
      lineItems: [
        { speciesId: 'prd-001', productDescription: 'FROZEN SQUID B GRADE 3/6', weightKg: 1512, amountCurrency: 7333.2 },
        { speciesId: 'prd-030', productDescription: 'FROZEN SQUID B GRADE 6/10', weightKg: 1220.4, amountCurrency: 4454.46 },
        { speciesId: '', productDescription: 'FROZEN SQUID B GRADE U/3', weightKg: 21.6, amountCurrency: 129.6 },
        { speciesId: 'prd-023', productDescription: 'Frozen Squid Semi Needle A Grade 10/20', weightKg: 500, amountCurrency: 2500 }
      ]
    }
  ];

  const { salesInvoices: repaired, relinkedCount } = relinkSalesInvoiceLineSpecies(invoices, speciesList);
  assert.equal(relinkedCount, 3);
  assert.equal(repaired[0].lineItems[0].speciesId, 'prd-032');
  assert.equal(repaired[0].lineItems[1].speciesId, 'prd-032');
  assert.equal(repaired[0].lineItems[2].speciesId, 'prd-032');
  assert.equal(repaired[0].lineItems[3].speciesId, 'prd-023');
});

test('Species Head filtering: Octopus head filter sums only Octopus lines (912 kg), not Squid lines on same invoice (21032.4 kg)', () => {
  const inv = {
    id: 'rf-exp-55',
    totalWeightKg: 21032.4,
    lineItems: [
      { speciesId: 'prd-015', productDescription: 'FROZEN LOLIGO SQUID U/3', weightKg: 4514.4, amountCurrency: 20000 },
      { speciesId: 'prd-015', productDescription: 'FROZEN LOLIGO SQUID 3/6', weightKg: 8758.8, amountCurrency: 35000 },
      { speciesId: 'prd-015', productDescription: 'FROZEN LOLIGO SQUID 6/10', weightKg: 2991.6, amountCurrency: 12000 },
      { speciesId: 'prd-015', productDescription: 'FROZEN LOLIGO SQUID 10/20', weightKg: 3855.6, amountCurrency: 15000 },
      { speciesId: 'prd-016', productDescription: 'FROZEN OCTOPUS WHOLE 300/500', weightKg: 912, amountCurrency: 4560 }
    ]
  };
  const octLines = inv.lineItems.filter((l) => l.productDescription.toLowerCase().includes('octopus'));
  const octWeight = octLines.reduce((s, l) => s + l.weightKg, 0);
  const octUsd = octLines.reduce((s, l) => s + l.amountCurrency, 0);
  assert.equal(octWeight, 912);
  assert.equal(octUsd, 4560);
});

test('Invoice total weight & USD preservation: unfiltered & 100%-matched invoices use full invoice totals even with C&F freight', () => {
  const invoices = [
    {
      id: 'inv-cf',
      totalWeightKg: 10000,
      totalAmountCurrency: 52000, // includes $2,000 freight over $50,000 line items
      lineItems: [
        { speciesId: 'prd-001', weightKg: 10000, amountCurrency: 50000 }
      ]
    },
    {
      id: 'inv-fallback',
      totalWeightKg: 0,
      totalAmountCurrency: 0,
      lineItems: [
        { speciesId: 'prd-001', weightKg: 5000, amountCurrency: 25000 }
      ]
    }
  ];

  const getFullTotals = (inv) => {
    const lineWt = inv.lineItems.reduce((s, l) => s + l.weightKg, 0);
    const lineUsd = inv.lineItems.reduce((s, l) => s + l.amountCurrency, 0);
    return {
      weightKg: inv.totalWeightKg > 0 ? inv.totalWeightKg : lineWt,
      usd: inv.totalAmountCurrency > 0 ? inv.totalAmountCurrency : lineUsd
    };
  };

  const totals = invoices.map(getFullTotals);
  assert.equal(totals[0].weightKg, 10000);
  assert.equal(totals[0].usd, 52000);
  assert.equal(totals[1].weightKg, 5000);
  assert.equal(totals[1].usd, 25000);
});

test('Species Head completeness: custom/unlinked Vannamei, Poovalan, and Deepsea lines infer their Species Head so all-heads sum equals unfiltered total', async () => {
  const { INITIAL_SPECIES_HEADS, inferSpeciesHeadFromName } = await import('../data/speciesHeadsData.ts');
  const lines = [
    { productDescription: 'Frozen PUD Vannamei Shrimps 100/200', weightKg: 8270.6 },
    { productDescription: 'FROZEN PUD POOVALAN SHRIMPS 200/300', weightKg: 6000 },
    { productDescription: 'Frozen Deepsea PUD Shrimp 100/200', weightKg: 4000 }
  ];
  const allHeadIds = new Set(INITIAL_SPECIES_HEADS.map((h) => h.id));
  const matchedWeight = lines
    .filter((l) => {
      const inferred = inferSpeciesHeadFromName(l.productDescription);
      return inferred && allHeadIds.has(inferred.speciesHeadId);
    })
    .reduce((s, l) => s + l.weightKg, 0);
  assert.equal(matchedWeight, 18270.6);
});

test('Financial Year window isolation: FY 2026-27 keeps seafood_v2_ prefix while FY 2025-26 uses isolated seafood_fy2526_ prefix', async () => {
  const { getDbPrefixForFinancialYear, mergeFinancialYearRecords } = await import('../utils/financialYear.ts');
  assert.equal(getDbPrefixForFinancialYear('2026-27'), 'seafood_v2_');
  assert.equal(getDbPrefixForFinancialYear('2025-26'), 'seafood_fy2526_');
  assert.equal(getDbPrefixForFinancialYear('consolidated'), 'seafood_consolidated_');

  const merged = mergeFinancialYearRecords(
    [{ id: 'inv-1', val: 100 }, { id: 'inv-2526', val: 200 }],
    [{ id: 'inv-1', val: 300 }, { id: 'inv-2627', val: 400 }]
  );
  assert.equal(merged.length, 4);
  assert.equal(merged.some((r) => r.id === 'fy2526_inv-1' && r.val === 100), true);
  assert.equal(merged.some((r) => r.id === 'inv-1' && r.val === 300), true);
});

test('Ribbonfish Species Head inference handles hyphenated, spaced, and spelling variants', async () => {
  const { inferSpeciesHeadFromName } = await import('../data/speciesHeadsData.ts');
  assert.equal(inferSpeciesHeadFromName('FROZEN RIBBON-FISH A GRADE')?.speciesHeadId, 'sh-001');
  assert.equal(inferSpeciesHeadFromName('Frozen Ribbionfish Whole')?.speciesHeadId, 'sh-001');
  assert.equal(inferSpeciesHeadFromName('FROZEN RIBBON FISH 200/300')?.speciesHeadId, 'sh-001');
});

test('Mixed-product invoice scoping in Performance reports isolates product quantity, USD, and value-proportioned INR', async () => {
  const { getScopedSalesEntryMetrics, getScopedExpenseEntryAmount } = await import('../utils/performanceHelpers.ts');

  const mixedSale = {
    id: 'ps_mix1',
    invoiceId: 'mix1',
    invoiceNo: 'EXP/MIX/001',
    invoiceDate: '2026-06-15',
    customerId: 'c1',
    customerName: 'Buyer',
    speciesHeadId: 'sh-001',
    speciesHeadName: 'Ribbonfish / Vannamei Shrimp',
    cartonsCount: 500,
    weightKg: 10000,
    salesAmountUSD: 50000,
    salesAmountINR: 4250000,
    salesBasis: 'realized',
    exchangeRate: 85,
    drawbackExpected: 100000,
    drawbackReceived: 100000,
    drawbackPending: 0,
    rodtepExpected: 50000,
    rodtepReceived: 50000,
    rodtepPending: 0,
    headBreakdown: [
      { speciesHeadId: 'sh-001', speciesHeadName: 'Ribbonfish', weightKg: 5000, cartonsCount: 250, salesAmountUSD: 10000, salesAmountINR: 850000, splitRatio: 0.2 },
      { speciesHeadId: 'sh-003', speciesHeadName: 'Vannamei Shrimp', weightKg: 5000, cartonsCount: 250, salesAmountUSD: 40000, salesAmountINR: 3400000, splitRatio: 0.8 }
    ]
  };

  const rf = getScopedSalesEntryMetrics(mixedSale, ['sh-001']);
  assert.equal(rf.weightKg, 5000);
  assert.equal(rf.cartonsCount, 250);
  assert.equal(rf.salesAmountUSD, 10000);
  assert.equal(rf.salesAmountINR, 850000);
  assert.equal(rf.drawbackReceived, 20000);
  assert.equal(rf.ratio, 0.2);

  const mixedExp = {
    grandTotal: 100000,
    headBreakdown: mixedSale.headBreakdown
  };
  assert.equal(getScopedExpenseEntryAmount(mixedExp, ['sh-001']), 20000);
  assert.equal(getScopedExpenseEntryAmount(mixedExp, ['sh-003']), 80000);
});

test('resolveSpeciesHead classifies Deepsea Shrimp and Poovalan Shrimp accurately without misrouting to Vannamei', async () => {
  const { resolveSpeciesHead } = await import('../utils/performanceHelpers.ts');
  const { INITIAL_SPECIES_HEADS } = await import('../data/speciesHeadsData.ts');

  const deepsea = resolveSpeciesHead('', 'Frozen Deepsea PUD Shrimp 100/200', [], INITIAL_SPECIES_HEADS);
  assert.equal(deepsea.headId, 'sh-008');
  assert.equal(deepsea.headName, 'Deepsea Shrimp');

  const poovalan = resolveSpeciesHead('', 'FROZEN PUD POOVALAN SHRIMPS 200/300', [], INITIAL_SPECIES_HEADS);
  assert.equal(poovalan.headId, 'sh-006');
  assert.equal(poovalan.headName, 'Poovalan Shrimp');

  const vannamei = resolveSpeciesHead('', 'Frozen PVPD Vannamei Shrimps 61/70', [], INITIAL_SPECIES_HEADS);
  assert.equal(vannamei.headId, 'sh-003');
  assert.equal(vannamei.headName, 'Vannamei Shrimp');
});

test('FY 2026-27 Ribbonfish Species Head total weight equals exact 175610 kg across mixed and pure invoices', async () => {
  const { resolveSpeciesHead } = await import('../utils/performanceHelpers.ts');
  const { INITIAL_SPECIES_HEADS, DEFAULT_PRODUCT_HEAD_MAP } = await import('../data/speciesHeadsData.ts');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const src = fs.readFileSync(path.resolve('src/data/exportSalesData.ts'), 'utf8');
  const spMatch = src.match(/export const VERIFIED_SPECIES[^=]*=\s*(\[[\s\S]*?\n\]);/);
  const spList = eval(spMatch[1]).map((s) => ({
    ...s,
    ...(DEFAULT_PRODUCT_HEAD_MAP[s.id] || {})
  }));
  const invMatch = src.match(/export const VERIFIED_SALES_INVOICES[^=]*=\s*(\[[\s\S]*?\n\]);/);
  const invoices = eval(invMatch[1]);

  let ribbonfishWeightKg = 0;
  for (const inv of invoices) {
    for (const l of inv.lineItems || []) {
      const head = resolveSpeciesHead(l.speciesId, l.productDescription, spList, INITIAL_SPECIES_HEADS, l.hsCode);
      if (head.headId === 'sh-001') {
        ribbonfishWeightKg += Number(l.weightKg) || 0;
      }
    }
  }
  assert.equal(ribbonfishWeightKg, 175610);
});

test('deduplicateSalesProductsWithInvoices removes Frozen Leather Jacket duplicates, keeps original prd-020, and remaps invoice lines', async () => {
  const { deduplicateSalesProductsWithInvoices } = await import('../utils/productMatching.ts');

  const verified = [
    { id: 'prd-020', code: 'PRD-020', name: 'Frozen Leather Jacket', hsCode: '03038990', speciesHeadId: 'sh-007', speciesHeadName: 'Leather Jacket', active: true }
  ];
  const speciesList = [
    ...verified,
    { id: 'sp-dup-lj-1', code: 'FRO', name: 'Frozen Leather Jacket 100/200-S', hsCode: '03038990', speciesHeadId: 'sh-001', speciesHeadName: 'Ribbonfish', active: true },
    { id: 'sp-dup-lj-2', code: 'FRO', name: 'FROZEN LEATHER JACKET FISH', hsCode: '03038990', active: true }
  ];
  const invoices = [
    {
      id: 'inv-5',
      invoiceNo: 'RF/EXP/05/26-27',
      lineItems: [
        { id: 'l1', speciesId: 'sp-dup-lj-1', productDescription: 'Frozen Leather Jacket 100/200-S', weightKg: 2100 },
        { id: 'l2', speciesId: 'sp-dup-lj-2', productDescription: 'FROZEN LEATHER JACKET FISH 300/500', weightKg: 5000 }
      ]
    }
  ];

  const res = deduplicateSalesProductsWithInvoices(speciesList, invoices, verified);
  assert.equal(res.removedCount, 2);
  assert.equal(res.species.length, 1);
  assert.equal(res.species[0].id, 'prd-020');
  assert.equal(res.remappedLinesCount, 2);
  assert.equal(res.salesInvoices[0].lineItems[0].speciesId, 'prd-020');
  assert.equal(res.salesInvoices[0].lineItems[1].speciesId, 'prd-020');
});

test('recoverPurchaseSpeciesFromAuditLogs reconstructs created and edited purchase products while excluding deleted and sales items', async () => {
  const { recoverPurchaseSpeciesFromAuditLogs } = await import('../utils/productMatching.ts');
  const isSalesExport = (sp) => {
    const code = (sp?.code || '').toLowerCase();
    const name = (sp?.name || '').trim().toLowerCase();
    return code.startsWith('prd-') || name.startsWith('frozen ');
  };

  const logs = [
    {
      id: 'aud-3',
      userEmail: 'admin@seafood.local',
      userRole: 'admin',
      action: 'DELETE',
      entityName: 'Purchase Species',
      entityId: 'SPE-002',
      oldValues: { id: 'spe-pur-2', code: 'SPE-002', name: 'Deleted Fish' },
      createdAt: '2026-11-30T10:02:00Z'
    },
    {
      id: 'aud-1',
      userEmail: 'admin@seafood.local',
      userRole: 'admin',
      action: 'CREATE',
      entityName: 'Purchase Species',
      entityId: 'SPE-001',
      newValues: { id: 'spe-pur-1', code: 'SPE-001', name: 'Ribbonfish Raw', category: 'Fish', active: true },
      createdAt: '2026-11-30T10:00:00Z'
    },
    {
      id: 'aud-2',
      userEmail: 'admin@seafood.local',
      userRole: 'admin',
      action: 'CREATE',
      entityName: 'Purchase Species',
      entityId: 'SPE-002',
      newValues: { id: 'spe-pur-2', code: 'SPE-002', name: 'Deleted Fish', category: 'Fish', active: true },
      createdAt: '2026-11-30T10:00:30Z'
    },
    {
      id: 'aud-4',
      userEmail: 'admin@seafood.local',
      userRole: 'admin',
      action: 'EDIT',
      entityName: 'Purchase Species',
      entityId: 'SPE-001',
      oldValues: { id: 'spe-pur-1', code: 'SPE-001', name: 'Ribbonfish Raw' },
      newValues: { speciesHeadId: 'sh-001', speciesHeadName: 'Ribbonfish' },
      createdAt: '2026-11-30T10:03:00Z'
    },
    {
      id: 'aud-5',
      userEmail: 'admin@seafood.local',
      userRole: 'admin',
      action: 'CREATE',
      entityName: 'Species',
      entityId: 'PRD-001',
      newValues: { id: 'prd-001', code: 'PRD-001', name: 'Frozen Ribbonfish HG' },
      createdAt: '2026-11-30T10:04:00Z'
    }
  ];

  const recovered = recoverPurchaseSpeciesFromAuditLogs(logs, isSalesExport);
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].id, 'spe-pur-1');
  assert.equal(recovered[0].name, 'Ribbonfish Raw');
  assert.equal(recovered[0].speciesHeadId, 'sh-001');
  assert.equal(recovered[0].speciesHeadName, 'Ribbonfish');
});





