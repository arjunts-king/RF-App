import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDoubleEntryLines,
  computeAccountBalance,
  generateAccountWiseLedger,
  generateBankAccountLedger,
  generateTransactionHeadLedger,
  verifyBankVsHeadReconciliation,
  parseBankStatementCSV,
  suggestStatementMatch,
  computeBankAlerts,
  runBankRebuildVerification,
  STARTER_TRANSACTION_HEADS,
  maskAccountNumber,
} from '../utils/bankCalculations.ts';

const accounts = [
  {
    id: 'acc-hdfc',
    code: 'ACC-001',
    name: 'HDFC Current',
    bank: 'HDFC Bank',
    accountType: 'Current',
    openingBalance: 100000,
    overdraftLimit: 50000,
    lowBalanceThreshold: 25000,
    active: true,
  },
  {
    id: 'acc-cash',
    code: 'ACC-002',
    name: 'Plant Petty Cash',
    bank: 'Cash-in-Hand',
    accountType: 'Cash Float',
    bankAccountCategory: 'Cash',
    openingBalance: 15000,
    active: true,
  },
];

const testHeads = [
  {
    id: 'head-supplier-payments',
    code: 'HEAD-001',
    name: 'Supplier payments',
    group: 'Supplier Payments',
    nature: 'Payment',
    active: true,
  },
  {
    id: 'head-sales-realization',
    code: 'HEAD-002',
    name: 'Sales realization',
    group: 'Sales Realization',
    nature: 'Receipt',
    active: true,
  },
  {
    id: 'head-salaries-wages',
    code: 'HEAD-003',
    name: 'Salaries and wages',
    group: 'Staff',
    nature: 'Payment',
    active: true,
  },
];

const headsMap = new Map(testHeads.map((h) => [h.id, h]));
const accountsMap = new Map(accounts.map((a) => [a.id, a]));

const txns = [
  {
    id: 't1',
    transactionNo: 'TXN-00001',
    date: '2026-04-05',
    financialYear: 'FY 2026-27',
    type: 'Receipt',
    bankAccountId: 'acc-hdfc',
    headId: 'head-sales-realization',
    amount: 250000,
    paymentMode: 'NEFT',
    reference: 'UTR-101',
    partyType: 'Customer',
    partyId: 'cust-1',
    partyName: 'Ocean Foods Ltd',
    narration: 'Export realization',
    sourceTag: 'from Sales',
    isAutoPosted: true,
    reconciled: false,
    status: 'Active',
    ledgerEntries: buildDoubleEntryLines('t1', 'Receipt', 'acc-hdfc', 'head-sales-realization', undefined, 250000),
    createdBy: 'system',
    createdAt: '2026-04-05T10:00:00Z',
  },
  {
    id: 't2',
    transactionNo: 'TXN-00002',
    date: '2026-04-10',
    financialYear: 'FY 2026-27',
    type: 'Payment',
    bankAccountId: 'acc-hdfc',
    headId: 'head-supplier-payments',
    amount: 80000,
    paymentMode: 'NEFT',
    reference: 'UTR-102',
    partyType: 'Supplier',
    partyId: 'sup-1',
    partyName: 'Coastal Boats',
    narration: 'Supplier settlement',
    sourceTag: 'from Purchase',
    isAutoPosted: true,
    reconciled: false,
    status: 'Active',
    ledgerEntries: buildDoubleEntryLines('t2', 'Payment', 'acc-hdfc', 'head-supplier-payments', undefined, 80000),
    createdBy: 'system',
    createdAt: '2026-04-10T10:00:00Z',
  },
  {
    id: 't3',
    transactionNo: 'TXN-00003',
    date: '2026-04-12',
    financialYear: 'FY 2026-27',
    type: 'Transfer',
    bankAccountId: 'acc-hdfc',
    toAccountId: 'acc-cash',
    amount: 20000,
    paymentMode: 'Cash',
    reference: 'ATM-201',
    narration: 'Cash withdrawal for plant',
    sourceTag: 'manual',
    isAutoPosted: false,
    reconciled: false,
    status: 'Active',
    ledgerEntries: buildDoubleEntryLines('t3', 'Transfer', 'acc-hdfc', undefined, 'acc-cash', 20000),
    createdBy: 'admin@coastalmarine.com',
    createdAt: '2026-04-12T10:00:00Z',
  },
  {
    id: 't4',
    transactionNo: 'TXN-00004',
    date: '2026-04-15',
    financialYear: 'FY 2026-27',
    type: 'Payment',
    bankAccountId: 'acc-cash',
    headId: 'head-salaries-wages',
    amount: 5000,
    paymentMode: 'Cash',
    narration: 'Harbour labour wages',
    sourceTag: 'manual',
    isAutoPosted: false,
    reconciled: false,
    status: 'Active',
    ledgerEntries: buildDoubleEntryLines('t4', 'Payment', 'acc-cash', 'head-salaries-wages', undefined, 5000),
    createdBy: 'admin@coastalmarine.com',
    createdAt: '2026-04-15T10:00:00Z',
  },
];

test('maskAccountNumber masks all but last 4 digits', () => {
  assert.equal(maskAccountNumber('123456789012'), '•••• 9012');
  assert.equal(maskAccountNumber(''), 'Not set');
});

test('Double-entry balance & account balances compute accurately', () => {
  // HDFC: 100,000 + 250,000 - 80,000 - 20,000 = 250,000
  assert.equal(computeAccountBalance(accounts[0], txns), 250000);
  // Cash: 15,000 + 20,000 - 5,000 = 30,000
  assert.equal(computeAccountBalance(accounts[1], txns), 30000);
  // As of 2026-04-10 (before transfer & cash payment): HDFC = 270,000
  assert.equal(computeAccountBalance(accounts[0], txns, '2026-04-10'), 270000);
});

test('Bank Account Ledger rolls pre-period transactions into opening balance', () => {
  const ledger = generateBankAccountLedger(accounts[0], txns, headsMap, accountsMap, {
    dateFrom: '2026-04-10',
    dateTo: '2026-04-30',
  });
  // Opening before 2026-04-10 = 100,000 + 250,000 = 350,000
  assert.equal(ledger.openingBalance, 350000);
  assert.equal(ledger.totalOut, 100000); // 80,000 + 20,000 transfer out
  assert.equal(ledger.totalIn, 0);
  assert.equal(ledger.closingBalance, 250000);
  assert.equal(ledger.rows.length, 2);
});

test('Transaction Head Ledger & Bank-vs-Head Reconciliation tie out with 0 variance', () => {
  const headLedger = generateTransactionHeadLedger(
    { headId: 'head-supplier-payments' },
    txns,
    accountsMap,
    headsMap
  );
  assert.equal(headLedger.totalPayments, 80000);
  assert.equal(headLedger.totalReceipts, 0);
  assert.equal(headLedger.monthlySubtotals.length, 1);
  assert.equal(headLedger.accountSubtotals.length, 1);

  const recon = verifyBankVsHeadReconciliation(accounts, txns, headsMap);
  assert.equal(recon.isReconciled, true);
  assert.equal(recon.variance, 0);
  assert.equal(recon.bankNet, 165000); // 250,000 - 80,000 - 5,000
  assert.equal(recon.headNet, 165000);
});

test('CSV Bank Statement Parser & Auto-Matcher match unreconciled transaction', () => {
  const csv = `Date,Description,Reference,Debit,Credit\n2026-04-10,NEFT Coastal Boats,UTR-102,80000,0\n`;
  const lines = parseBankStatementCSV(csv, 'acc-hdfc');
  assert.equal(lines.length, 1);
  const match = suggestStatementMatch(lines[0], txns);
  assert.ok(match);
  assert.equal(match.id, 't2');
});

test('STARTER_TRANSACTION_HEADS is empty (no pre-loaded heads)', () => {
  assert.equal(STARTER_TRANSACTION_HEADS.length, 0);
});

test('Bank Alerts & Rebuild Verification', () => {
  const rebuild = runBankRebuildVerification(accounts, testHeads, txns);
  assert.equal(rebuild.matchedCleanly, true);
  assert.equal(rebuild.doubleEntryImbalances, 0);
  assert.equal(rebuild.bankVsHeadVariance, 0);

  // Trigger uncleared cheque alert
  const chqTxn = {
    ...txns[3],
    id: 't5',
    transactionNo: 'TXN-00005',
    date: '2026-04-01',
    paymentMode: 'Cheque',
    chequeStatus: 'Issued',
    headId: 'head-supplier-payments',
    partyId: undefined,
    partyName: undefined,
  };
  const alerts = computeBankAlerts(accounts, [...txns, chqTxn], headsMap, {
    unclearedChequeDays: 7,
    referenceDate: '2026-04-20',
  });
  assert.ok(alerts.some((a) => a.category === 'Uncleared Cheque'));
  assert.ok(alerts.some((a) => a.category === 'Missing Party'));
});

test('generateAccountWiseLedger computes opening, debit/credit, and closing balance per connected account', () => {
  const ledgerAcc = {
    id: 'lacc-1',
    code: 'LA-001',
    name: 'Coastal Boats',
    category: 'Supplier',
    openingBalance: 10000,
    active: true,
    createdAt: '2026-04-01T00:00:00Z',
  };
  const txnWithAcc = [
    { ...txns[1], ledgerAccountId: 'lacc-1' },
  ];
  const res = generateAccountWiseLedger(ledgerAcc, txnWithAcc, accountsMap, headsMap);
  assert.equal(res.openingBalance, 10000);
  assert.equal(res.totalDebit, 80000);
  assert.equal(res.totalCredit, 0);
  assert.equal(res.closingBalance, -70000);
  assert.equal(res.rows.length, 1);
});

test('drCrFilter filters strictly Dr or Cr transactions in Bank Account Ledger and Head Ledger', () => {
  const drBank = generateBankAccountLedger(accounts[0], txns, headsMap, accountsMap, { drCrFilter: 'Dr' });
  assert.equal(drBank.rows.length, 2);
  assert.ok(drBank.rows.every((r) => r.moneyOut > 0 && r.moneyIn === 0));

  const crBank = generateBankAccountLedger(accounts[0], txns, headsMap, accountsMap, { drCrFilter: 'Cr' });
  assert.equal(crBank.rows.length, 1);
  assert.ok(crBank.rows.every((r) => r.moneyIn > 0 && r.moneyOut === 0));

  const drHead = generateTransactionHeadLedger({}, txns, accountsMap, headsMap, { drCrFilter: 'Dr' });
  assert.ok(drHead.rows.every((r) => r.paymentAmount > 0 && r.receiptAmount === 0));

  const cashHead = generateTransactionHeadLedger({}, txns, accountsMap, headsMap, { bankAccountId: 'acc-cash' });
  assert.equal(cashHead.rows.length, 1);
  assert.equal(cashHead.rows[0].bankAccountId, 'acc-cash');
});

test('Dual head accounts split across two heads without duplicating bank transaction or totals', () => {
  const dualTxn = {
    id: 't-dual',
    transactionNo: 'TXN-00099',
    date: '2026-04-12',
    financialYear: 'FY 2026-27',
    type: 'Payment',
    bankAccountId: accounts[0].id,
    headId: 'head-salaries-wages',
    secondaryHeadId: 'head-supplier-payments',
    secondaryHeadAmount: 3000,
    amount: 10000,
    paymentMode: 'NEFT',
    narration: 'Combined payment across two heads',
    sourceTag: 'manual',
    isAutoPosted: false,
    reconciled: false,
    status: 'Active',
    ledgerEntries: buildDoubleEntryLines('t-dual', 'Payment', accounts[0].id, 'head-salaries-wages', undefined, 10000, 'head-supplier-payments', 3000),
    createdBy: 'owner@test.com',
    createdAt: '2026-04-12T10:00:00Z',
  };

  // Double-entry balances: 7000 + 3000 = 10000
  const drSum = dualTxn.ledgerEntries.filter((e) => e.side === 'Debit').reduce((s, e) => s + e.amount, 0);
  const crSum = dualTxn.ledgerEntries.filter((e) => e.side === 'Credit').reduce((s, e) => s + e.amount, 0);
  assert.equal(drSum, 10000);
  assert.equal(crSum, 10000);

  // Bank Account Ledger shows 1 row only (no duplication)
  const bankLedger = generateBankAccountLedger(accounts[0], [dualTxn], headsMap, accountsMap);
  assert.equal(bankLedger.rows.length, 1);
  assert.equal(bankLedger.totalOut, 10000);
  assert.equal(bankLedger.rows[0].headName, 'Salaries and wages / Supplier payments');

  // Head Ledgers show exact split amounts
  const h1 = generateTransactionHeadLedger({ headId: 'head-salaries-wages' }, [dualTxn], accountsMap, headsMap);
  assert.equal(h1.totalPayments, 7000);
  const h2 = generateTransactionHeadLedger({ headId: 'head-supplier-payments' }, [dualTxn], accountsMap, headsMap);
  assert.equal(h2.totalPayments, 3000);

  // Reconciliation between Bank & Head sums to 0 variance
  const recon = verifyBankVsHeadReconciliation(accounts, [dualTxn], headsMap);
  assert.equal(recon.bankOut, 10000);
  assert.equal(recon.headPayments, 10000);
  assert.equal(recon.variance, 0);
  assert.equal(recon.isReconciled, true);
});
