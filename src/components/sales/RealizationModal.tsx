import React, { useState, useEffect } from 'react';
import { useData } from '../../context/DataContext';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../common/Modal';
import { SalesInvoice, SettlementExpenseItem } from '../../types';
import { formatINR, formatForwardRate } from '../../utils/calculations';
import { computeOutstandingFromAdvance, computeSettlementReconciliation } from '../../utils/collectionAnalysis';
import { exportRealizationToWord } from '../../utils/exportRealizationStatement';
import { RealizationStatementModal } from './RealizationStatementModal';
import {
  Calendar,
  FileCheck,
  CheckCircle2,
  AlertCircle,
  TrendingUp,
  Receipt,
  Sparkles,
  Save,
  Trash2,
  FileDown,
  Printer,
  Plus
} from 'lucide-react';

interface SettlementExpenseDraftRow {
  id: string;
  expense: string;
  charges: string;
  gst: string;
  total: string;
}

const createEmptyExpenseRow = (): SettlementExpenseDraftRow => ({
  id: `settle-exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  expense: '',
  charges: '',
  gst: '',
  total: ''
});

interface RealizationModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: SalesInvoice | null;
}

export const RealizationModal: React.FC<RealizationModalProps> = ({ isOpen, onClose, invoice }) => {
  const { bankAccounts, businessSettings, updateInvoiceSettlement, deleteInvoiceRealization, bulkDeleteInvoiceRealizations } = useData();
  const { permissions } = useAuth();

  const [isStatementOpen, setIsStatementOpen] = useState<boolean>(false);
  const today = new Date().toISOString().split('T')[0];

  // Pre-determined forward exchange rates with bank (advance & balance forward rates are optional)
  const [advanceExchangeRate, setAdvanceExchangeRate] = useState<string>('');
  const [balanceExchangeRate, setBalanceExchangeRate] = useState<string>('');

  // Advance Payment (Terms of Contract vs Actual Received)
  const [advanceTermsUSD, setAdvanceTermsUSD] = useState<string>('');
  const [advanceReceived, setAdvanceReceived] = useState<string>('');
  const [advanceReceivedDate, setAdvanceReceivedDate] = useState<string>('');
  const [advanceBankRef, setAdvanceBankRef] = useState<string>('');

  // Balance Payment (Balance as per Actual Price vs Actual Received — single or 2 parts)
  const [balanceActualPriceUSD, setBalanceActualPriceUSD] = useState<string>('');
  const [isSplitBalance, setIsSplitBalance] = useState<boolean>(false);
  const [balancePaymentAmount, setBalancePaymentAmount] = useState<string>('');
  const [balancePaymentDate, setBalancePaymentDate] = useState<string>('');
  const [balanceBankRef, setBalanceBankRef] = useState<string>('');

  const [balancePart1Amount, setBalancePart1Amount] = useState<string>('');
  const [balancePart1Rate, setBalancePart1Rate] = useState<string>('');
  const [balancePart1Date, setBalancePart1Date] = useState<string>('');
  const [balancePart1BankRef, setBalancePart1BankRef] = useState<string>('');

  const [balancePart2Amount, setBalancePart2Amount] = useState<string>('');
  const [balancePart2Rate, setBalancePart2Rate] = useState<string>('');
  const [balancePart2Date, setBalancePart2Date] = useState<string>('');
  const [balancePart2BankRef, setBalancePart2BankRef] = useState<string>('');

  // Bank & Notes
  const [bankAccountId, setBankAccountId] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [settlementExpenses, setSettlementExpenses] = useState<SettlementExpenseDraftRow[]>([createEmptyExpenseRow()]);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Sync state whenever invoice changes
  useEffect(() => {
    if (invoice) {
      const hasSavedAdvance = Boolean(invoice.advanceReceivedCurrency && invoice.advanceReceivedCurrency > 0);
      const hasSavedBalance = Boolean(invoice.balancePaymentAmountCurrency && invoice.balancePaymentAmountCurrency > 0);
      const hasAnyRealization = hasSavedAdvance || hasSavedBalance || Boolean(invoice.totalRealizedCurrency && invoice.totalRealizedCurrency > 0);

      const initialBankRate = hasAnyRealization ? (invoice.bankPreDeterminedExchangeRate || invoice.exchangeRate || 0) : 0;
      const initialBalRate = hasAnyRealization
        ? (hasSavedBalance
            ? (invoice.balanceExchangeRate || initialBankRate)
            : (invoice.balanceExchangeRate && invoice.balanceExchangeRate !== invoice.advanceExchangeRate ? invoice.balanceExchangeRate : 0))
        : 0;
      const hasExplicitAdvRate = Boolean(
        hasAnyRealization &&
        invoice.advanceExchangeRate &&
        invoice.advanceExchangeRate > 0 &&
        (hasSavedAdvance || invoice.advanceExchangeRate !== initialBalRate)
      );

      setAdvanceExchangeRate(hasExplicitAdvRate ? String(invoice.advanceExchangeRate) : '');
      setBalanceExchangeRate(initialBalRate > 0 ? String(initialBalRate) : '');

      const defaultAdvTerms = invoice.advanceTermsUSD !== undefined
        ? String(invoice.advanceTermsUSD)
        : invoice.advanceReceivedCurrency
        ? String(invoice.advanceReceivedCurrency)
        : '';
      setAdvanceTermsUSD(defaultAdvTerms);

      setAdvanceReceived(invoice.advanceReceivedCurrency ? String(invoice.advanceReceivedCurrency) : '');
      setAdvanceReceivedDate(invoice.advanceReceivedDate || '');
      setAdvanceBankRef(invoice.advanceBankRef || '');

      const advTermsVal = parseFloat(defaultAdvTerms) || invoice.advanceReceivedCurrency || 0;
      const defaultBalPrice = invoice.balanceActualPriceUSD !== undefined
        ? String(invoice.balanceActualPriceUSD)
        : invoice.balancePaymentAmountCurrency
        ? String(invoice.balancePaymentAmountCurrency)
        : invoice.totalAmountCurrency
        ? String(Math.max(0, Number((invoice.totalAmountCurrency - advTermsVal).toFixed(2))))
        : '';
      setBalanceActualPriceUSD(defaultBalPrice);

      setBalancePaymentAmount(invoice.balancePaymentAmountCurrency ? String(invoice.balancePaymentAmountCurrency) : '');
      setBalancePaymentDate(invoice.balancePaymentDate || '');
      setBalanceBankRef(invoice.balanceBankRef || '');

      const splitActive = Boolean(invoice.isSplitBalance || (invoice.balancePart2AmountCurrency && invoice.balancePart2AmountCurrency > 0));
      setIsSplitBalance(splitActive);
      setBalancePart1Amount(invoice.balancePart1AmountCurrency ? String(invoice.balancePart1AmountCurrency) : (invoice.balancePaymentAmountCurrency ? String(invoice.balancePaymentAmountCurrency) : ''));
      setBalancePart1Rate(invoice.balancePart1ExchangeRate ? String(invoice.balancePart1ExchangeRate) : (initialBalRate > 0 ? String(initialBalRate) : ''));
      setBalancePart1Date(invoice.balancePart1Date || invoice.balancePaymentDate || '');
      setBalancePart1BankRef(invoice.balancePart1BankRef || invoice.balanceBankRef || '');

      setBalancePart2Amount(invoice.balancePart2AmountCurrency ? String(invoice.balancePart2AmountCurrency) : '');
      setBalancePart2Rate(invoice.balancePart2ExchangeRate ? String(invoice.balancePart2ExchangeRate) : (initialBalRate > 0 ? String(initialBalRate) : ''));
      setBalancePart2Date(invoice.balancePart2Date || '');
      setBalancePart2BankRef(invoice.balancePart2BankRef || '');

      // Pick receiving bank account
      const firstRealizationAcc = invoice.realizations?.find((r) => r.bankAccountId)?.bankAccountId;
      setBankAccountId(firstRealizationAcc || bankAccounts[0]?.id || '');
      setNotes('');
      if (invoice.settlementExpenses && invoice.settlementExpenses.length > 0) {
        setSettlementExpenses(
          invoice.settlementExpenses.map((item) => ({
            id: item.id,
            expense: item.expense || '',
            charges: item.charges ? String(item.charges) : '',
            gst: item.gst ? String(item.gst) : '',
            total: item.total ? String(item.total) : ''
          }))
        );
      } else {
        setSettlementExpenses([createEmptyExpenseRow()]);
      }
    }
  }, [invoice, bankAccounts]);

  if (!invoice) return null;

  const parsedAdvRate = parseFloat(advanceExchangeRate);
  const hasAdvForwardRate = advanceExchangeRate.trim() !== '' && !isNaN(parsedAdvRate) && parsedAdvRate > 0;
  const parsedBalRate = parseFloat(balanceExchangeRate);
  const hasBalForwardRate = balanceExchangeRate.trim() !== '' && !isNaN(parsedBalRate) && parsedBalRate > 0;
  const currentBalRate = hasBalForwardRate ? parsedBalRate : 0;
  const currentAdvRate = hasAdvForwardRate ? parsedAdvRate : currentBalRate;

  const currentAdvTermsUSD = parseFloat(advanceTermsUSD) || 0;
  const currentAdvUSD = parseFloat(advanceReceived) || 0;
  const currentBalPriceUSD = parseFloat(balanceActualPriceUSD) || 0;

  const part1USD = parseFloat(balancePart1Amount) || 0;
  const part1Rate = parseFloat(balancePart1Rate) || currentBalRate;
  const part2USD = parseFloat(balancePart2Amount) || 0;
  const part2Rate = parseFloat(balancePart2Rate) || currentBalRate;

  const currentBalUSD = isSplitBalance
    ? Number((part1USD + part2USD).toFixed(2))
    : (parseFloat(balancePaymentAmount) || 0);

  // Compute reconciliation: when only advance realization is done (balance not settled yet),
  // remaining amount stays strictly Unrealized Balance — never Shortfall.
  const reconciliation = computeSettlementReconciliation({
    invoiceNo: invoice.invoiceNo,
    totalAmountCurrency: invoice.totalAmountCurrency,
    advanceTermsUSD: currentAdvTermsUSD,
    advanceReceivedCurrency: currentAdvUSD,
    balanceActualPriceUSD: currentBalPriceUSD,
    balancePaymentAmountCurrency: currentBalUSD
  });

  const {
    isSettled,
    advShortfallUSD,
    balShortfallUSD,
    totalShortfallUSD,
    totalRealizedCurrency: totalSettledUSD,
    unrealizedBalanceCurrency: remainingUSD,
    realizationStatus: previewStatus
  } = reconciliation;

  const currentAdvINR = currentAdvUSD * currentAdvRate;
  const part1INR = part1USD * part1Rate;
  const part2INR = part2USD * part2Rate;
  const currentBalINR = isSplitBalance ? (part1INR + part2INR) : (currentBalUSD * currentBalRate);
  const effectiveBalRate = isSplitBalance && currentBalUSD > 0 ? currentBalINR / currentBalUSD : currentBalRate;

  const outstandingAfterAdv = computeOutstandingFromAdvance(
    invoice.totalAmountCurrency,
    currentAdvUSD,
    effectiveBalRate
  );

  const settlementExpenseTotals = settlementExpenses.reduce(
    (acc, row) => ({
      charges: acc.charges + (parseFloat(row.charges) || 0),
      gst: acc.gst + (parseFloat(row.gst) || 0),
      total: acc.total + (parseFloat(row.total) || 0)
    }),
    { charges: 0, gst: 0, total: 0 }
  );

  const grossSettledINR = currentAdvINR + currentBalINR;
  const totalSettledINR = Math.max(0, Number((grossSettledINR - settlementExpenseTotals.total).toFixed(2)));
  const remainingINR = remainingUSD * effectiveBalRate;

  const weightedAverageRate =
    totalSettledUSD > 0
      ? grossSettledINR / totalSettledUSD
      : hasAdvForwardRate
      ? (currentAdvRate + currentBalRate) / 2
      : currentBalRate;

  const previewProgressPct = Math.min(100, Math.round(((totalSettledUSD + totalShortfallUSD) / (invoice.totalAmountCurrency || 1)) * 100));

  const handleSetAdvTerms30Pct = () => {
    const val = Number((invoice.totalAmountCurrency * 0.3).toFixed(2));
    setAdvanceTermsUSD(String(val));
    const balVal = Math.max(0, Number((invoice.totalAmountCurrency - val).toFixed(2)));
    setBalanceActualPriceUSD(String(balVal));
  };

  const handleRecalcBalPrice = () => {
    const balVal = Math.max(0, Number((invoice.totalAmountCurrency - currentAdvTermsUSD).toFixed(2)));
    setBalanceActualPriceUSD(String(balVal));
  };

  const handleFillFullBalance = () => {
    const targetBalance = currentBalPriceUSD > 0 ? currentBalPriceUSD : Math.max(0, Number((invoice.totalAmountCurrency - currentAdvUSD).toFixed(2)));
    setBalancePaymentAmount(String(targetBalance));
    if (!balancePaymentDate) {
      setBalancePaymentDate(today);
    }
    if (!balanceBankRef) {
      setBalanceBankRef(`BAL-${invoice.invoiceNo}`);
    }
  };

  const handleSetAdvanceToday = () => {
    setAdvanceReceivedDate(today);
    if (!advanceBankRef) {
      setAdvanceBankRef(`ADV-${invoice.invoiceNo}`);
    }
  };

  const handleAddExpenseRow = () => {
    setSettlementExpenses((prev) => [...prev, createEmptyExpenseRow()]);
  };

  const handleRemoveExpenseRow = (rowId: string) => {
    setSettlementExpenses((prev) => prev.filter((r) => r.id !== rowId));
  };

  const handleExpenseFieldChange = (
    rowId: string,
    field: 'expense' | 'charges' | 'gst' | 'total',
    value: string
  ) => {
    setSettlementExpenses((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const next = { ...row, [field]: value };
        if (field === 'charges' || field === 'gst') {
          if (next.charges.trim() === '' && next.gst.trim() === '') {
            next.total = '';
          } else {
            const c = parseFloat(next.charges) || 0;
            const g = parseFloat(next.gst) || 0;
            next.total = Number((c + g).toFixed(2)).toString();
          }
        }
        return next;
      })
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (advanceExchangeRate.trim() !== '' && (isNaN(parsedAdvRate) || parsedAdvRate <= 0)) {
      alert('Please enter a valid Advance Forward Rate or leave it blank if this invoice has no advance.');
      return;
    }

    if (currentBalUSD > 0 && currentBalRate <= 0) {
      alert('Please enter a valid Balance Forward Rate.');
      return;
    }

    if (currentAdvUSD > 0 && !advanceReceivedDate) {
      alert('Please select the date of receiving the advance.');
      return;
    }

    if (!isSplitBalance && currentBalUSD > 0 && !balancePaymentDate) {
      alert('Please select the date of receiving the balance payment.');
      return;
    }

    if (isSplitBalance) {
      if (part1USD > 0 && (!balancePart1Date || part1Rate <= 0)) {
        alert('Please enter a valid Date and Forward Rate for Balance Part 1.');
        return;
      }
      if (part2USD > 0 && (!balancePart2Date || part2Rate <= 0)) {
        alert('Please enter a valid Date and Forward Rate for Balance Part 2.');
        return;
      }
    }

    if (totalSettledUSD > invoice.totalAmountCurrency + 1) {
      const confirmOver = confirm(
        `Total realization (${invoice.currency} ${totalSettledUSD.toLocaleString()}) exceeds invoice value (${invoice.currency} ${invoice.totalAmountCurrency.toLocaleString()}). Do you wish to continue?`
      );
      if (!confirmOver) return;
    }

    setIsSubmitting(true);
    const res = updateInvoiceSettlement(invoice.id, {
      bankPreDeterminedExchangeRate: Number(weightedAverageRate.toFixed(7)),
      advanceExchangeRate: hasAdvForwardRate ? parsedAdvRate : undefined,
      balanceExchangeRate: effectiveBalRate > 0 ? Number(effectiveBalRate.toFixed(7)) : undefined,
      advanceTermsUSD: currentAdvTermsUSD > 0 ? currentAdvTermsUSD : undefined,
      advanceReceivedCurrency: currentAdvUSD > 0 ? currentAdvUSD : undefined,
      advanceShortfallUSD: isSettled && advShortfallUSD > 0 ? advShortfallUSD : undefined,
      advanceReceivedDate: currentAdvUSD > 0 ? advanceReceivedDate : undefined,
      advanceBankRef: currentAdvUSD > 0 ? advanceBankRef.trim() : undefined,
      balanceActualPriceUSD: isSettled && currentBalPriceUSD > 0 ? currentBalPriceUSD : undefined,
      balancePaymentAmountCurrency: currentBalUSD > 0 ? currentBalUSD : undefined,
      balanceShortfallUSD: isSettled && balShortfallUSD > 0 ? balShortfallUSD : undefined,
      balancePaymentDate: currentBalUSD > 0 ? (isSplitBalance ? (balancePart2Date || balancePart1Date) : balancePaymentDate) : undefined,
      balanceBankRef: currentBalUSD > 0 ? (isSplitBalance ? [balancePart1BankRef.trim(), balancePart2BankRef.trim()].filter(Boolean).join(' / ') : balanceBankRef.trim()) : undefined,
      isSplitBalance: isSplitBalance && currentBalUSD > 0,
      balancePart1AmountCurrency: isSplitBalance && part1USD > 0 ? part1USD : undefined,
      balancePart1ExchangeRate: isSplitBalance && part1USD > 0 ? part1Rate : undefined,
      balancePart1Date: isSplitBalance && part1USD > 0 ? balancePart1Date : undefined,
      balancePart1BankRef: isSplitBalance && part1USD > 0 ? balancePart1BankRef.trim() : undefined,
      balancePart2AmountCurrency: isSplitBalance && part2USD > 0 ? part2USD : undefined,
      balancePart2ExchangeRate: isSplitBalance && part2USD > 0 ? part2Rate : undefined,
      balancePart2Date: isSplitBalance && part2USD > 0 ? balancePart2Date : undefined,
      balancePart2BankRef: isSplitBalance && part2USD > 0 ? balancePart2BankRef.trim() : undefined,
      totalShortfallUSD: isSettled && totalShortfallUSD > 0 ? totalShortfallUSD : undefined,
      bankAccountId: bankAccountId || undefined,
      notes: notes.trim() || undefined,
      settlementExpenses: settlementExpenses
        .map<SettlementExpenseItem>((row) => ({
          id: row.id,
          expense: row.expense.trim(),
          charges: parseFloat(row.charges) || 0,
          gst: parseFloat(row.gst) || 0,
          total: parseFloat(row.total) || 0
        }))
        .filter((row) => row.expense !== '' || row.charges > 0 || row.gst > 0 || row.total > 0)
    });

    setIsSubmitting(false);
    if (res.success) {
      onClose();
    } else if (res.message) {
      alert(res.message);
    }
  };

  const statusBg =
    previewStatus === 'Fully Realized'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : previewStatus === 'Partially Realized'
      ? 'bg-blue-50 text-blue-800 border-blue-200'
      : 'bg-amber-50 text-amber-800 border-amber-200';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Realization & Settlement — ${invoice.invoiceNo}`}
      subtitle="Record advance received, balance payments, bank realization dates, and pre-determined bank exchange rates"
      maxWidth="max-w-4xl"
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Top Invoice Financial Summary Strip */}
        <div className="p-4 bg-gray-50/90 rounded-2xl border border-gray-200 grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
          <div>
            <span className="text-ink-500 block font-medium">Invoice Value</span>
            <span className="text-base font-extrabold text-ink-900 mt-0.5 block">
              {invoice.currency} {invoice.totalAmountCurrency.toLocaleString()}
            </span>
            <span className="text-[10px] text-ink-500 mt-0.5 block font-mono">
              Net: {invoice.totalWeightKg.toLocaleString()} Kg
            </span>
          </div>

          <div>
            <span className="text-ink-500 block font-medium">Bank Forward Rates</span>
            <div className="flex items-center gap-1.5 mt-0.5 font-mono text-[11px] font-bold">
              {hasAdvForwardRate || currentAdvUSD > 0 ? (
                <span className="text-blue-700 bg-blue-50 px-1 py-0.5 rounded border border-blue-200" title="Advance Forward Rate">
                  Adv: ₹{currentAdvRate.toFixed(2)}
                </span>
              ) : (
                <span className="text-ink-500 bg-gray-100 px-1 py-0.5 rounded border border-gray-200" title="Advance Forward Rate (Optional — No Advance)">
                  Adv: N/A
                </span>
              )}
              {effectiveBalRate > 0 ? (
                <span className="text-emerald-700 bg-emerald-50 px-1 py-0.5 rounded border border-emerald-200" title="Balance Forward Rate">
                  Bal: ₹{effectiveBalRate.toFixed(2)}
                </span>
              ) : (
                <span className="text-ink-500 bg-gray-100 px-1 py-0.5 rounded border border-gray-200" title="Balance Forward Rate (Nil — Only Advance Received)">
                  Bal: Nil
                </span>
              )}
            </div>
            <span className="text-[10px] text-ink-500 mt-0.5 block">
              Avg: ₹{weightedAverageRate.toFixed(2)} / {invoice.currency}
            </span>
          </div>

          <div>
            <span className="text-ink-500 block font-medium">Actual Realized</span>
            <span className="text-base font-extrabold text-emerald-700 mt-0.5 block">
              {invoice.currency} {totalSettledUSD.toLocaleString()}
            </span>
            <span className="text-[10px] text-emerald-800 mt-0.5 block font-semibold">
              Credited: {formatINR(totalSettledINR)}
            </span>
          </div>

          <div>
            <span className="text-ink-500 block font-medium">Realization Shortfall</span>
            <span
              className={`text-base font-extrabold mt-0.5 block ${
                totalShortfallUSD > 0 ? 'text-amber-700' : 'text-ink-600'
              }`}
            >
              {invoice.currency} {totalShortfallUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </span>
            <span className="text-[10px] text-ink-500 mt-0.5 block">
              {totalShortfallUSD > 0 ? 'Bank fees / deductions' : 'Zero Shortfall'}
            </span>
          </div>

          <div>
            <span className="text-ink-500 block font-medium">Unrealized Balance</span>
            <span
              className={`text-base font-extrabold mt-0.5 block ${
                remainingUSD > 0.05 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {invoice.currency} {remainingUSD.toLocaleString()}
            </span>
            <span className="text-[10px] text-ink-500 mt-0.5 block">
              {remainingUSD > 0.05 ? 'Outstanding Wire' : '100% Accounted'}
            </span>
          </div>

          <div>
            <span className="text-ink-500 block font-medium">Settlement Status</span>
            <span className={`inline-block px-2.5 py-1 rounded-lg font-bold text-xs border mt-1 ${statusBg}`}>
              {previewStatus}
            </span>
            <span className="text-[10px] text-ink-500 block mt-1">{previewProgressPct}% settled</span>
          </div>
        </div>

        {/* Realization Progress Bar */}
        <div className="space-y-1">
          <div className="flex justify-between text-[11px] font-semibold text-ink-600">
            <span>Settlement Progress: {previewProgressPct}%</span>
            <span>
              {invoice.currency} {totalSettledUSD.toLocaleString()} of {invoice.currency}{' '}
              {invoice.totalAmountCurrency.toLocaleString()}
            </span>
          </div>
          <div className="w-full h-2.5 bg-gray-200 rounded-full overflow-hidden flex">
            {currentAdvUSD > 0 && (
              <div
                style={{
                  width: `${Math.min(100, (currentAdvUSD / (invoice.totalAmountCurrency || 1)) * 100)}%`
                }}
                className="bg-blue-500 h-full transition-all duration-300"
                title={`Advance: ${invoice.currency} ${currentAdvUSD.toLocaleString()}`}
              />
            )}
            {currentBalUSD > 0 && (
              <div
                style={{
                  width: `${Math.min(
                    100 - (currentAdvUSD / (invoice.totalAmountCurrency || 1)) * 100,
                    (currentBalUSD / (invoice.totalAmountCurrency || 1)) * 100
                  )}%`
                }}
                className="bg-emerald-500 h-full transition-all duration-300"
                title={`Balance: ${invoice.currency} ${currentBalUSD.toLocaleString()}`}
              />
            )}
          </div>
          <div className="flex items-center gap-4 text-[10px] text-ink-500 pt-0.5">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-blue-500 inline-block" /> Advance Remittance
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" /> Balance Settlement
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-gray-300 inline-block" /> Outstanding Balance
            </span>
          </div>
        </div>

        {/* SECTION 1: PRE-DETERMINED FORWARD EXCHANGE RATES WITH BANK */}
        <div className="p-4 bg-rose-50/50 rounded-2xl border border-rose-200 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-rose-900 flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-rose-600" />
              1. Forward Exchange Rates of Invoice (Pre-determined with Bank)
            </h4>
            <span className="text-[11px] font-semibold text-rose-700 bg-rose-100/70 px-2.5 py-0.5 rounded-md">
              Dual Forward Bookings Supported
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-bold text-blue-900 mb-1">
                Advance Forward Rate (INR/{invoice.currency}) <span className="text-ink-400 font-medium">(Optional)</span>
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-ink-500">₹</span>
                <input
                  type="number"
                  step="any"
                  min="0.0000001"
                  value={advanceExchangeRate}
                  onChange={(e) => setAdvanceExchangeRate(e.target.value)}
                  placeholder="Optional (if advance applies, e.g. 84.50)"
                  disabled={!permissions.canManageSalesRealization}
                  className="w-full pl-8 pr-3 py-2 bg-white border border-blue-200 rounded-xl font-bold text-xs outline-none focus:border-blue-600"
                />
              </div>
              <p className="text-[10px] text-ink-500 mt-1">
                Optional — leave blank if this invoice has no advance (up to 7 decimals when applicable).
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                Balance Forward Rate (INR/{invoice.currency})
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-ink-500">₹</span>
                <input
                  type="number"
                  step="any"
                  min="0.0000001"
                  value={balanceExchangeRate}
                  onChange={(e) => setBalanceExchangeRate(e.target.value)}
                  placeholder="Optional — leave blank if only advance received"
                  disabled={!permissions.canManageSalesRealization}
                  className="w-full pl-8 pr-3 py-2 bg-white border border-emerald-200 rounded-xl font-bold text-xs outline-none focus:border-emerald-600"
                />
              </div>
              <p className="text-[10px] text-ink-500 mt-1">
                Optional — forward contract booking rate agreed with bank for remaining balance (up to 7 decimals).
              </p>
            </div>

            <div className="p-3 bg-white rounded-xl border border-rose-100 flex flex-col justify-center text-xs">
              <span className="text-[10px] font-bold uppercase text-ink-500">Expected Total INR Realization</span>
              <span className="text-base font-black text-rose-950 mt-0.5">
                {formatINR(currentAdvINR + (invoice.totalAmountCurrency - currentAdvUSD) * currentBalRate)}
              </span>
              <span className="text-[10px] text-ink-500 mt-0.5">
                Adv: {formatINR(currentAdvINR)} + Bal: {formatINR((invoice.totalAmountCurrency - currentAdvUSD) * currentBalRate)}
              </span>
            </div>
          </div>
        </div>

        {/* SECTION 2: ADVANCE PAYMENT (CONTRACT TERMS VS ACTUAL RECEIVED) */}
        <div className="p-4 bg-blue-50/40 rounded-2xl border border-blue-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-blue-900 flex items-center gap-1.5">
                <Receipt className="w-4 h-4 text-blue-600" />
                2. Advance Payment Received &amp; Contract Terms
              </h4>
              <p className="text-[11px] text-ink-500 mt-0.5">
                Compare advance as per terms of contract against actual advance credited into bank account (both in USD)
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSetAdvTerms30Pct}
                className="text-[11px] font-bold px-2 py-1 bg-white border border-blue-200 hover:bg-blue-100 text-blue-800 rounded-lg transition"
                title="Calculate 30% contract advance"
              >
                Set 30% Contract
              </button>
              <button
                type="button"
                onClick={handleSetAdvanceToday}
                className="text-[11px] font-bold px-2 py-1 bg-blue-100 hover:bg-blue-200 text-blue-800 rounded-lg transition"
              >
                Set Today
              </button>
              {currentAdvUSD > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAdvanceReceived('');
                    setAdvanceReceivedDate('');
                    setAdvanceBankRef('');
                  }}
                  className="text-[11px] font-medium text-rose-600 hover:underline"
                >
                  Clear Advance
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-bold text-ink-700 mb-1">
                Advance as per Terms of Contract (USD)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-ink-500">$</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={advanceTermsUSD}
                  onChange={(e) => setAdvanceTermsUSD(e.target.value)}
                  placeholder="e.g. 15000"
                  disabled={!permissions.canManageSalesRealization}
                  className="w-full pl-7 pr-3 py-2 bg-white border border-blue-200 rounded-xl font-bold text-xs outline-none focus:border-blue-500"
                />
              </div>
              <div className="flex items-center justify-between text-[10px] text-ink-500 mt-1">
                <span>Contractual agreed</span>
                {currentAdvTermsUSD > 0 && (
                  <button
                    type="button"
                    onClick={() => setAdvanceReceived(String(currentAdvTermsUSD))}
                    className="text-blue-700 font-bold hover:underline"
                  >
                    Match to Actual
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-blue-900 mb-1">
                Actual Advance Received (USD) {currentAdvUSD > 0 && <span className="text-rose-600">*</span>}
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-blue-600">$</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={advanceReceived}
                  onChange={(e) => setAdvanceReceived(e.target.value)}
                  placeholder="e.g. 14950"
                  disabled={!permissions.canManageSalesRealization}
                  className="w-full pl-7 pr-3 py-2 bg-white border border-blue-300 rounded-xl font-bold text-xs outline-none focus:border-blue-600 text-blue-900"
                />
              </div>
              <span className="text-[10px] text-blue-700 font-medium block mt-1">
                {currentAdvUSD > 0 ? `${((currentAdvUSD / invoice.totalAmountCurrency) * 100).toFixed(1)}% of total invoice` : 'Net bank credit'}
              </span>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-ink-700 mb-1">
                Date of Receiving Advance {currentAdvUSD > 0 && <span className="text-rose-600">*</span>}
              </label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
                <input
                  type="date"
                  value={advanceReceivedDate}
                  onChange={(e) => setAdvanceReceivedDate(e.target.value)}
                  required={currentAdvUSD > 0}
                  disabled={!permissions.canManageSalesRealization}
                  className="w-full pl-9 pr-3 py-2 bg-white border border-gray-200 rounded-xl font-semibold text-xs outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-blue-900 mb-1">
                Advance Forward Rate (INR/{invoice.currency}) <span className="text-ink-400 font-medium">(Optional)</span>
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-ink-500">₹</span>
                <input
                  type="number"
                  step="any"
                  min="0.0000001"
                  value={advanceExchangeRate}
                  onChange={(e) => setAdvanceExchangeRate(e.target.value)}
                  placeholder="Optional (if advance)"
                  disabled={!permissions.canManageSalesRealization}
                  className="w-full pl-8 pr-3 py-2 bg-white border border-blue-200 rounded-xl font-bold text-xs outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-ink-700 mb-1">Advance Bank Ref / FIRC #</label>
              <input
                type="text"
                value={advanceBankRef}
                onChange={(e) => setAdvanceBankRef(e.target.value)}
                placeholder="e.g. FIRC-HDFC-ADV-9921"
                disabled={!permissions.canManageSalesRealization}
                className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl font-medium text-xs outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Advance Shortfall Alert if actual < contract terms */}
          {advShortfallUSD > 0 && (
            <div className="p-2.5 bg-amber-50 rounded-xl border border-amber-300 text-xs text-amber-900 flex items-center justify-between">
              <span className="font-semibold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                Shortfall in Advance Received: ${advShortfallUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD
                <span className="text-[10px] text-amber-700 font-normal ml-1">
                  (Terms: ${currentAdvTermsUSD.toLocaleString()} vs Actual: ${currentAdvUSD.toLocaleString()} — bank wire fees / deductions)
                </span>
              </span>
              <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                Deduction: -${advShortfallUSD.toFixed(2)}
              </span>
            </div>
          )}

          {/* DIRECT OUTSTANDING COMPUTATION BASED ON TOTAL INVOICE AMOUNT */}
          <div className="p-3.5 bg-gradient-to-r from-blue-50/90 via-indigo-50/80 to-blue-50/90 rounded-xl border border-blue-200/90 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-blue-950 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                Direct Outstanding Balance Calculation
              </span>
              <span className="text-[10px] font-semibold text-blue-800 bg-white/90 px-2 py-0.5 rounded-md border border-blue-200">
                Total Invoice Value: {invoice.currency} {invoice.totalAmountCurrency.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="p-2.5 bg-white/90 rounded-xl border border-blue-100 flex flex-col justify-center">
                <span className="text-[10px] font-medium text-ink-500">Actual Advance Received</span>
                <span className="text-sm font-bold text-blue-700">
                  {invoice.currency} {currentAdvUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </span>
                <span className="text-[10px] text-blue-600 mt-0.5">
                  {outstandingAfterAdv.advancePercentage}% of total invoice
                </span>
              </div>

              <div className="p-2.5 bg-white/90 rounded-xl border border-blue-300 sm:col-span-2 flex flex-col justify-center shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600">
                    Direct Outstanding Balance Remaining
                  </span>
                  <span className="text-[10px] font-bold text-ink-600">
                    {formatINR(outstandingAfterAdv.outstandingAfterAdvanceINR)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between mt-0.5">
                  <span className="text-base font-black text-rose-700 tabular-nums">
                    {invoice.currency} {outstandingAfterAdv.outstandingAfterAdvanceCurrency.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                    {outstandingAfterAdv.outstandingPercentage}% outstanding
                  </span>
                </div>
              </div>
            </div>

            {currentAdvUSD > 0 && currentBalUSD <= 0 && outstandingAfterAdv.outstandingAfterAdvanceCurrency > 0 && (
              <div className="flex flex-wrap items-center justify-between pt-1 border-t border-blue-200/60 text-[11px] gap-2">
                <span className="text-ink-600">
                  Recording advance now? Settle full remaining balance upon document release:
                </span>
                <button
                  type="button"
                  onClick={handleFillFullBalance}
                  className="px-2.5 py-1 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 font-bold rounded-lg transition text-[11px] flex items-center gap-1 shadow-xs"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  Auto-fill Balance = {invoice.currency} {outstandingAfterAdv.outstandingAfterAdvanceCurrency.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </button>
              </div>
            )}
          </div>

          {currentAdvUSD > 0 && (
            <div className="p-2.5 bg-blue-100/60 rounded-xl flex items-center justify-between text-xs text-blue-900 font-semibold">
              <span>Actual Advance Credited in Indian Rupees (₹) @ ₹{currentAdvRate.toFixed(2)}:</span>
              <span className="text-sm font-black">{formatINR(currentAdvINR)}</span>
            </div>
          )}
        </div>

        {/* SECTION 3: BALANCE PAYMENT (ACTUAL PRICE VS ACTUAL RECEIVED) */}
        <div className="p-4 bg-emerald-50/40 rounded-2xl border border-emerald-200 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-900 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                3. Balance Payment Amount &amp; Actual Price (USD)
              </h4>
              <p className="text-[11px] text-ink-500 mt-0.5">
                Compare balance as per actual price against actual balance credited into bank account (both in USD)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const nextSplit = !isSplitBalance;
                  setIsSplitBalance(nextSplit);
                  if (nextSplit && !balancePart1Amount && balancePaymentAmount) {
                    setBalancePart1Amount(balancePaymentAmount);
                    setBalancePart1Date(balancePaymentDate || today);
                    setBalancePart1Rate(balanceExchangeRate);
                    setBalancePart1BankRef(balanceBankRef);
                  } else if (!nextSplit && (part1USD > 0 || part2USD > 0)) {
                    setBalancePaymentAmount(String(Number((part1USD + part2USD).toFixed(2))));
                    setBalancePaymentDate(balancePart2Date || balancePart1Date || today);
                    setBalanceBankRef([balancePart1BankRef, balancePart2BankRef].filter(Boolean).join(' / '));
                  }
                }}
                className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border transition ${
                  isSplitBalance
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-white text-indigo-800 border-indigo-200 hover:bg-indigo-50'
                }`}
                title="Toggle between single balance settlement and 2-part balance settlement with separate forward rates"
              >
                {isSplitBalance ? '✓ 2-Part Balance Active' : 'Split Balance (2 Parts)'}
              </button>
              <button
                type="button"
                onClick={handleRecalcBalPrice}
                className="text-[11px] font-bold px-2 py-1 bg-white border border-emerald-200 hover:bg-emerald-100 text-emerald-800 rounded-lg transition"
                title="Recalculate balance price from contract terms"
              >
                Recalc Bal Price
              </button>
              {!isSplitBalance && (
                <button
                  type="button"
                  onClick={handleFillFullBalance}
                  className="text-[11px] font-bold px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition shadow-xs flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Fill Remaining Balance</span>
                </button>
              )}
              {currentBalUSD > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setBalancePaymentAmount('');
                    setBalancePaymentDate('');
                    setBalanceBankRef('');
                    setBalancePart1Amount('');
                    setBalancePart1Date('');
                    setBalancePart1BankRef('');
                    setBalancePart2Amount('');
                    setBalancePart2Date('');
                    setBalancePart2BankRef('');
                  }}
                  className="text-[11px] font-medium text-rose-600 hover:underline"
                >
                  Clear Balance
                </button>
              )}
            </div>
          </div>

          {!isSplitBalance ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-ink-700 mb-1">
                  Balance as per Actual Price (USD)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-ink-500">$</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={balanceActualPriceUSD}
                    onChange={(e) => setBalanceActualPriceUSD(e.target.value)}
                    placeholder="e.g. 35000"
                    disabled={!permissions.canManageSalesRealization}
                    className="w-full pl-7 pr-3 py-2 bg-white border border-emerald-200 rounded-xl font-bold text-xs outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-ink-500 mt-1">
                  <span>Shipping price balance</span>
                  {currentBalPriceUSD > 0 && (
                    <button
                      type="button"
                      onClick={() => setBalancePaymentAmount(String(currentBalPriceUSD))}
                      className="text-emerald-700 font-bold hover:underline"
                    >
                      Match to Actual
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                  Actual Balance Received (USD) {currentBalUSD > 0 && <span className="text-rose-600">*</span>}
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-emerald-600">$</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={balancePaymentAmount}
                    onChange={(e) => setBalancePaymentAmount(e.target.value)}
                    placeholder="e.g. 34800"
                    disabled={!permissions.canManageSalesRealization}
                    className="w-full pl-7 pr-3 py-2 bg-white border border-emerald-300 rounded-xl font-bold text-xs outline-none focus:border-emerald-600 text-emerald-900"
                  />
                </div>
                {currentBalUSD > 0 && (
                  <span className="text-[10px] text-emerald-700 font-medium block mt-1">
                    {((currentBalUSD / invoice.totalAmountCurrency) * 100).toFixed(1)}% of invoice value
                  </span>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-ink-700 mb-1">
                  Date of Receiving Balance {currentBalUSD > 0 && <span className="text-rose-600">*</span>}
                </label>
                <div className="relative">
                  <Calendar className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
                  <input
                    type="date"
                    value={balancePaymentDate}
                    onChange={(e) => setBalancePaymentDate(e.target.value)}
                    required={currentBalUSD > 0}
                    disabled={!permissions.canManageSalesRealization}
                    className="w-full pl-9 pr-3 py-2 bg-white border border-gray-200 rounded-xl font-semibold text-xs outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-emerald-900 mb-1">
                  Balance Forward Rate (INR/USD)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-ink-500">₹</span>
                  <input
                    type="number"
                    step="any"
                    min="0.0000001"
                    value={balanceExchangeRate}
                    onChange={(e) => setBalanceExchangeRate(e.target.value)}
                    placeholder="e.g. 84.7500000"
                    disabled={!permissions.canManageSalesRealization}
                    className="w-full pl-8 pr-3 py-2 bg-white border border-emerald-200 rounded-xl font-bold text-xs outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-ink-700 mb-1">Balance Bank Ref / FIRC / Wire #</label>
                <input
                  type="text"
                  value={balanceBankRef}
                  onChange={(e) => setBalanceBankRef(e.target.value)}
                  placeholder="e.g. FIRC-HDFC-BAL-9934"
                  disabled={!permissions.canManageSalesRealization}
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl font-medium text-xs outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Balance Actual Price Reference */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-white/80 p-3 rounded-xl border border-emerald-200">
                <div>
                  <label className="block text-[11px] font-bold text-ink-700 mb-1">
                    Balance as per Actual Price (USD)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-ink-500">$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={balanceActualPriceUSD}
                      onChange={(e) => setBalanceActualPriceUSD(e.target.value)}
                      placeholder="e.g. 35000"
                      disabled={!permissions.canManageSalesRealization}
                      className="w-full pl-7 pr-3 py-1.5 bg-white border border-emerald-200 rounded-xl font-bold text-xs outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
                <div className="flex flex-col justify-center">
                  <span className="text-[10px] font-bold text-ink-500 uppercase">Combined Balance Received</span>
                  <span className="text-sm font-black text-emerald-800">
                    {invoice.currency} {currentBalUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex flex-col justify-center">
                  <span className="text-[10px] font-bold text-ink-500 uppercase">Weighted Balance Forward Rate</span>
                  <span className="text-sm font-black text-indigo-800">
                    ₹{effectiveBalRate.toFixed(4)} / {invoice.currency}
                  </span>
                </div>
              </div>

              {/* Part 1 */}
              <div className="p-3 bg-white rounded-xl border border-emerald-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold text-emerald-900 uppercase tracking-wider">
                    Balance Part 1 (Tranche 1)
                  </span>
                  <span className="text-[11px] font-bold text-emerald-700">
                    Credited: {formatINR(part1INR)}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                  <div>
                    <label className="block text-[10px] font-bold text-ink-600 mb-1">Part 1 Amount (USD)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={balancePart1Amount}
                      onChange={(e) => setBalancePart1Amount(e.target.value)}
                      placeholder="e.g. 20000"
                      disabled={!permissions.canManageSalesRealization}
                      className="w-full px-2.5 py-1.5 bg-white border border-emerald-200 rounded-lg font-bold text-xs outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-ink-600 mb-1">Part 1 Forward Rate (₹)</label>
                    <input
                      type="number"
                      step="any"
                      min="0.0000001"
                      value={balancePart1Rate}
                      onChange={(e) => setBalancePart1Rate(e.target.value)}
                      placeholder="e.g. 84.50"
                      disabled={!permissions.canManageSalesRealization}
                      className="w-full px-2.5 py-1.5 bg-white border border-emerald-200 rounded-lg font-bold text-xs outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-ink-600 mb-1">Part 1 Date</label>
                    <input
                      type="date"
                      value={balancePart1Date}
                      onChange={(e) => setBalancePart1Date(e.target.value)}
                      disabled={!permissions.canManageSalesRealization}
                      className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg font-semibold text-xs outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-ink-600 mb-1">Part 1 Bank Ref / FIRC</label>
                    <input
                      type="text"
                      value={balancePart1BankRef}
                      onChange={(e) => setBalancePart1BankRef(e.target.value)}
                      placeholder={`BAL1-${invoice.invoiceNo}`}
                      disabled={!permissions.canManageSalesRealization}
                      className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg font-medium text-xs outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
              </div>

              {/* Part 2 */}
              <div className="p-3 bg-white rounded-xl border border-indigo-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold text-indigo-900 uppercase tracking-wider">
                    Balance Part 2 (Tranche 2)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const targetTotal = currentBalPriceUSD > 0 ? currentBalPriceUSD : Math.max(0, invoice.totalAmountCurrency - currentAdvUSD);
                        const rem = Math.max(0, Number((targetTotal - part1USD).toFixed(2)));
                        setBalancePart2Amount(String(rem));
                        if (!balancePart2Date) setBalancePart2Date(today);
                        if (!balancePart2BankRef) setBalancePart2BankRef(`BAL2-${invoice.invoiceNo}`);
                      }}
                      className="text-[10px] font-bold px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded"
                    >
                      Fill Remaining
                    </button>
                    <span className="text-[11px] font-bold text-indigo-700">
                      Credited: {formatINR(part2INR)}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                  <div>
                    <label className="block text-[10px] font-bold text-ink-600 mb-1">Part 2 Amount (USD)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={balancePart2Amount}
                      onChange={(e) => setBalancePart2Amount(e.target.value)}
                      placeholder="e.g. 15000"
                      disabled={!permissions.canManageSalesRealization}
                      className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-lg font-bold text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-ink-600 mb-1">Part 2 Forward Rate (₹)</label>
                    <input
                      type="number"
                      step="any"
                      min="0.0000001"
                      value={balancePart2Rate}
                      onChange={(e) => setBalancePart2Rate(e.target.value)}
                      placeholder="e.g. 85.10"
                      disabled={!permissions.canManageSalesRealization}
                      className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-lg font-bold text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-ink-600 mb-1">Part 2 Date</label>
                    <input
                      type="date"
                      value={balancePart2Date}
                      onChange={(e) => setBalancePart2Date(e.target.value)}
                      disabled={!permissions.canManageSalesRealization}
                      className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg font-semibold text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-ink-600 mb-1">Part 2 Bank Ref / FIRC</label>
                    <input
                      type="text"
                      value={balancePart2BankRef}
                      onChange={(e) => setBalancePart2BankRef(e.target.value)}
                      placeholder={`BAL2-${invoice.invoiceNo}`}
                      disabled={!permissions.canManageSalesRealization}
                      className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg font-medium text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Balance Shortfall Alert if actual < actual balance price */}
          {balShortfallUSD > 0 && (
            <div className="p-2.5 bg-amber-50 rounded-xl border border-amber-300 text-xs text-amber-900 flex items-center justify-between">
              <span className="font-semibold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                Shortfall in Balance Received: ${balShortfallUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD
                <span className="text-[10px] text-amber-700 font-normal ml-1">
                  (Price: ${currentBalPriceUSD.toLocaleString()} vs Actual: ${currentBalUSD.toLocaleString()} — bank wire fees / deductions)
                </span>
              </span>
              <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                Deduction: -${balShortfallUSD.toFixed(2)}
              </span>
            </div>
          )}

          {currentBalUSD > 0 && (
            <div className="p-2.5 bg-emerald-100/60 rounded-xl flex items-center justify-between text-xs text-emerald-900 font-semibold">
              <span>
                Actual Balance Credited in Indian Rupees (₹) @ ₹{effectiveBalRate.toFixed(4)}
                {isSplitBalance ? ' (2-Part Weighted)' : ''}:
              </span>
              <span className="text-sm font-black">{formatINR(currentBalINR)}</span>
            </div>
          )}
        </div>

        {/* SECTION 4: SETTLEMENT EXPENSES (OPTIONAL) */}
        <div className="p-4 rounded-2xl bg-slate-50/70 border border-slate-200 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                <Receipt className="w-4 h-4 text-slate-600" />
                4. Settlement Expenses (Optional)
              </h4>
              <p className="text-[11px] text-ink-500 mt-0.5">
                Record bank charges, SWIFT/wire fees, GST, or other settlement expenses. All fields are optional.
              </p>
            </div>
            {permissions.canManageSalesRealization && (
              <button
                type="button"
                onClick={handleAddExpenseRow}
                className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-xl text-[11px] font-bold flex items-center gap-1 shadow-2xs transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-rose-600" />
                <span>Add Expense Row</span>
              </button>
            )}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100/80 text-[11px] font-bold text-ink-600 uppercase border-b border-slate-200">
                  <th className="py-2 px-3 w-10 text-center">#</th>
                  <th className="py-2 px-3 min-w-[200px]">Expenses</th>
                  <th className="py-2 px-3 w-32 text-right">Charges (₹)</th>
                  <th className="py-2 px-3 w-28 text-right">GST (₹)</th>
                  <th className="py-2 px-3 w-32 text-right">Total (₹)</th>
                  {permissions.canManageSalesRealization && (
                    <th className="py-2 px-2 w-12 text-center">Action</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {settlementExpenses.length === 0 ? (
                  <tr>
                    <td
                      colSpan={permissions.canManageSalesRealization ? 6 : 5}
                      className="py-4 px-3 text-center text-ink-400 text-[11px]"
                    >
                      No settlement expenses added. Click &quot;Add Expense Row&quot; to record expenses.
                    </td>
                  </tr>
                ) : (
                  settlementExpenses.map((row, idx) => (
                    <tr key={row.id} className="hover:bg-slate-50/60">
                      <td className="py-1.5 px-3 text-center text-ink-400 font-mono text-[11px]">
                        {idx + 1}
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="text"
                          value={row.expense}
                          onChange={(e) => handleExpenseFieldChange(row.id, 'expense', e.target.value)}
                          placeholder="e.g. Bank Wire / SWIFT / Commission"
                          disabled={!permissions.canManageSalesRealization}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium outline-none focus:border-rose-500"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={row.charges}
                          onChange={(e) => handleExpenseFieldChange(row.id, 'charges', e.target.value)}
                          placeholder="0.00"
                          disabled={!permissions.canManageSalesRealization}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono text-right outline-none focus:border-rose-500"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={row.gst}
                          onChange={(e) => handleExpenseFieldChange(row.id, 'gst', e.target.value)}
                          placeholder="0.00"
                          disabled={!permissions.canManageSalesRealization}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono text-right outline-none focus:border-rose-500"
                        />
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={row.total}
                          onChange={(e) => handleExpenseFieldChange(row.id, 'total', e.target.value)}
                          placeholder="0.00"
                          disabled={!permissions.canManageSalesRealization}
                          className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold text-right text-ink-900 outline-none focus:border-rose-500"
                        />
                      </td>
                      {permissions.canManageSalesRealization && (
                        <td className="py-1.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveExpenseRow(row.id)}
                            title="Remove expense row"
                            className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
              {settlementExpenses.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-100/70 border-t border-slate-200 font-bold text-ink-800 text-[11px]">
                    <td colSpan={2} className="py-2 px-3 text-right uppercase tracking-wide text-ink-600">
                      Total Settlement Expenses
                    </td>
                    <td className="py-2 px-3 text-right font-mono">
                      {formatINR(settlementExpenseTotals.charges)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono">
                      {formatINR(settlementExpenseTotals.gst)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-rose-800 font-extrabold">
                      {formatINR(settlementExpenseTotals.total)}
                    </td>
                    {permissions.canManageSalesRealization && <td />}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>

        {/* SECTION 5: INTERNAL NOTES */}
        <div className="text-xs">
          <div>
            <label className="block text-[11px] font-bold text-ink-700 mb-1">Settlement Notes / Advice Remarks</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Advance 30% received at booking; balance settled against BL release"
              disabled={!permissions.canManageSalesRealization}
              className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl font-medium text-xs outline-none focus:border-rose-600"
            />
          </div>
        </div>

        {/* Live Settlement Reconciliation Banner */}
        <div className="p-4 bg-gradient-to-r from-rose-50 via-white to-emerald-50 rounded-2xl border border-rose-200/80 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-ink-700">Total Actual Remittance:</span>
              <span className="font-black text-ink-950 text-sm">
                {invoice.currency} {totalSettledUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </span>
              <span className="text-ink-400">→</span>
              <span className="font-black text-rose-800 text-sm">{formatINR(totalSettledINR)}</span>
              {totalShortfallUSD > 0 && (
                <span className="px-2.5 py-0.5 rounded-lg bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-bold flex items-center gap-1 shadow-xs">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                  Shortfall: ${totalShortfallUSD.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD
                  {advShortfallUSD > 0 && balShortfallUSD > 0 && (
                    <span className="font-normal text-[10px] text-amber-800">
                      (Adv: -${advShortfallUSD.toFixed(2)}, Bal: -${balShortfallUSD.toFixed(2)})
                    </span>
                  )}
                </span>
              )}
            </div>
            <p className="text-[11px] text-ink-500">
              Actual Adv: {invoice.currency} {currentAdvUSD.toLocaleString()} @ ₹{currentAdvRate.toFixed(2)} + Actual Bal: {invoice.currency}{' '}
              {currentBalUSD.toLocaleString()} @ ₹{currentBalRate.toFixed(2)} | Unrealized:{' '}
              <span className={remainingUSD > 0.05 ? 'text-rose-700 font-bold' : 'text-emerald-700 font-bold'}>
                {invoice.currency} {remainingUSD.toLocaleString()} ({formatINR(remainingINR)})
              </span>
            </p>
          </div>

          {permissions.canManageSalesRealization ? (
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl font-bold text-xs flex items-center gap-2 shadow-sm transition"
            >
              <Save className="w-4 h-4" />
              <span>{isSubmitting ? 'Saving Settlement...' : 'Save Realization & Settlement'}</span>
            </button>
          ) : (
            <div className="p-2 bg-amber-50 text-amber-800 rounded-xl border border-amber-200 text-[11px] font-semibold flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
              <span>Editing restricted to Master Accountant and Admin.</span>
            </div>
          )}
        </div>

        {/* Historical Realization Log */}
        {invoice.realizations && invoice.realizations.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-gray-100">
            <h4 className="text-xs font-bold uppercase tracking-wider text-ink-900 flex items-center gap-1.5">
              <FileCheck className="w-4 h-4 text-rose-600" />
              Recorded Realizations &amp; FIRC History ({invoice.realizations.length})
            </h4>

            <div className="overflow-x-auto rounded-xl border border-gray-200">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-gray-50 text-[11px] font-bold text-ink-500 uppercase border-b border-gray-200">
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3 text-right">Realized ({invoice.currency})</th>
                    <th className="py-2.5 px-3 text-right">Bank Rate</th>
                    <th className="py-2.5 px-3 text-right">Amount in INR</th>
                    <th className="py-2.5 px-3">Bank Ref / FIRC</th>
                    <th className="py-2.5 px-3">Operator</th>
                    {permissions.canManageSalesRealization && (
                      <th className="py-2.5 px-3 text-center">Action</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 font-medium">
                  {invoice.realizations.map((r) => (
                    <tr key={r.id} className="hover:bg-rose-50/20">
                      <td className="py-2 px-3 font-semibold">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                            r.paymentType === 'Advance'
                              ? 'bg-blue-100 text-blue-800'
                              : r.paymentType === 'Balance'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-gray-100 text-ink-700'
                          }`}
                        >
                          {r.paymentType || 'Remittance'}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-ink-900 whitespace-nowrap">{r.settlementDate}</td>
                      <td className="py-2 px-3 text-right font-extrabold text-emerald-700">
                        {invoice.currency} {r.realizedAmountCurrency.toLocaleString()}
                      </td>
                      <td className="py-2 px-3 text-right font-semibold text-ink-700 font-mono">
                        ₹{formatForwardRate(r.exchangeRateRealized)}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-ink-900">
                        {formatINR(r.amountINR)}
                      </td>
                      <td className="py-2 px-3 text-ink-700 font-mono text-[11px]">{r.bankRefNo}</td>
                      <td className="py-2 px-3 text-ink-500 text-[10px]">{r.createdBy}</td>
                      {permissions.canManageSalesRealization && (
                        <td className="py-2 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm(`Reverse realization remittance of ${invoice.currency} ${r.realizedAmountCurrency}?`)) {
                                deleteInvoiceRealization(invoice.id, r.id);
                              }
                            }}
                            title="Reverse Realization Entry"
                            className="p-1 text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-lg transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Modal Footer */}
        <div className="flex items-center justify-between pt-2 border-t border-gray-100">
          {permissions.canManageSalesRealization &&
          ((invoice.realizations && invoice.realizations.length > 0) ||
            (invoice.totalRealizedCurrency && invoice.totalRealizedCurrency > 0) ||
            Boolean(invoice.advanceReceivedCurrency) ||
            Boolean(invoice.balancePaymentAmountCurrency) ||
            invoice.realizationStatus !== 'Not Realized') ? (
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    `Are you sure you want to delete and reset all realization and settlement entries for invoice ${invoice.invoiceNo}?`
                  )
                ) {
                  bulkDeleteInvoiceRealizations([invoice.id]);
                  onClose();
                }
              }}
              className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              title="Delete all realization records and reset settlement fields"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Realizations</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  const targetBank = bankAccounts.find((b) => b.id === bankAccountId) || bankAccounts[0];
                  await exportRealizationToWord(invoice, businessSettings, targetBank);
                } catch (err: any) {
                  alert(`Word export error: ${err.message || 'Unknown error'}`);
                }
              }}
              className="px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              title="Download Realization & Settlement Statement in Word (.docx)"
            >
              <FileDown className="w-3.5 h-3.5 text-blue-600" />
              <span>Download Word (.docx)</span>
            </button>

            <button
              type="button"
              onClick={() => setIsStatementOpen(true)}
              className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              title="View & Download Realization & Settlement Statement in PDF (A4)"
            >
              <Printer className="w-3.5 h-3.5 text-indigo-600" />
              <span>Statement &amp; PDF (A4)</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-ink-800 rounded-xl text-xs font-bold transition cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </form>

      {/* Realization & Settlement Statement Modal */}
      {isStatementOpen && (
        <RealizationStatementModal
          isOpen={isStatementOpen}
          onClose={() => setIsStatementOpen(false)}
          invoice={invoice}
          settings={businessSettings}
          bankAccounts={bankAccounts}
        />
      )}
    </Modal>
  );
};
