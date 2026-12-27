import React, { useMemo, useState } from 'react';
import { useBank } from '../../context/BankContext';
import { useAuth } from '../../context/AuthContext';
import { BentoCard } from '../common/BentoCard';
import { BarChartVisual, DonutChartVisual, TrendLineVisual, ComparisonBarVisual } from '../common/charts';
import { computeAccountBalance, generateBankAccountLedger, getTransactionHeadSplits, maskAccountNumber } from '../../utils/bankCalculations';
import { formatCroreINR } from '../../utils/calculations';
import {
  Landmark,
  TrendingUp,
  TrendingDown,
  ArrowRightLeft,
  CheckCircle2,
  PlusCircle,
  CreditCard,
  Layers,
} from 'lucide-react';
import { BankNavTab } from './BankSidebar';
import { TransactionEntryModal } from './TransactionEntryModal';

interface BankDashboardProps {
  onNavigateTab: (tab: BankNavTab) => void;
}

export const BankDashboard: React.FC<BankDashboardProps> = ({ onNavigateTab }) => {
  const {
    bankAccounts,
    transactionHeads,
    bankTransactions,
    accountBalances,
  } = useBank();
  const { permissions } = useAuth();

  const [selectedAccountId, setSelectedAccountId] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [isEntryOpen, setIsEntryOpen] = useState(false);

  const headsMap = useMemo(() => new Map(transactionHeads.map((h) => [h.id, h])), [transactionHeads]);
  const accountsMap = useMemo(() => new Map(bankAccounts.map((a) => [a.id, a])), [bankAccounts]);

  const activeTxns = useMemo(
    () =>
      bankTransactions.filter((t) => {
        if (t.status !== 'Active') return false;
        if (dateFrom && t.date < dateFrom) return false;
        if (dateTo && t.date > dateTo) return false;
        if (selectedAccountId !== 'ALL') {
          if (t.bankAccountId !== selectedAccountId && t.toAccountId !== selectedAccountId) return false;
        }
        return true;
      }),
    [bankTransactions, dateFrom, dateTo, selectedAccountId]
  );

  const { totalBankBalance, moneyIn, moneyOut, netCashFlow, unreconciledCount } = useMemo(() => {
    const relevantAccounts =
      selectedAccountId === 'ALL'
        ? bankAccounts.filter((a) => a.active)
        : bankAccounts.filter((a) => a.id === selectedAccountId);

    const totalBal = relevantAccounts.reduce(
      (s, a) => s + (dateTo ? computeAccountBalance(a, bankTransactions, dateTo) : accountBalances[a.id] ?? a.openingBalance),
      0
    );

    let mIn = 0;
    let mOut = 0;
    for (const t of activeTxns) {
      if (selectedAccountId === 'ALL') {
        if (t.type === 'Receipt') mIn += t.amount;
        else if (t.type === 'Payment') mOut += t.amount;
      } else {
        if (t.type === 'Receipt' && t.bankAccountId === selectedAccountId) mIn += t.amount;
        else if (t.type === 'Payment' && t.bankAccountId === selectedAccountId) mOut += t.amount;
        else if (t.type === 'Transfer') {
          if (t.toAccountId === selectedAccountId) mIn += t.amount;
          if (t.bankAccountId === selectedAccountId) mOut += t.amount;
        }
      }
    }

    const unreconciled = activeTxns.filter((t) => !t.reconciled).length;
    return {
      totalBankBalance: totalBal,
      moneyIn: mIn,
      moneyOut: mOut,
      netCashFlow: mIn - mOut,
      unreconciledCount: unreconciled,
    };
  }, [bankAccounts, selectedAccountId, dateTo, bankTransactions, accountBalances, activeTxns]);

  // Monthly Inflow vs Outflow (Comparison + Bar)
  const monthlyData = useMemo(() => {
    const map = new Map<string, { inAmt: number; outAmt: number }>();
    for (const t of activeTxns) {
      if (t.type === 'Transfer' && selectedAccountId === 'ALL') continue;
      const m = t.date.slice(0, 7);
      const cur = map.get(m) || { inAmt: 0, outAmt: 0 };
      if (t.type === 'Receipt' || (t.type === 'Transfer' && t.toAccountId === selectedAccountId)) {
        cur.inAmt += t.amount;
      } else {
        cur.outAmt += t.amount;
      }
      map.set(m, cur);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-8)
      .map(([month, v]) => ({
        label: month,
        value: Number((v.inAmt - v.outAmt).toFixed(2)),
        formattedValue: formatCroreINR(v.inAmt - v.outAmt),
        secondaryLabel: `In: ${formatCroreINR(v.inAmt)}`,
        secondaryValue: `Out: ${formatCroreINR(v.outAmt)}`,
      }));
  }, [activeTxns, selectedAccountId]);

  // Top Heads by Spend
  const topHeadsBySpend = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of activeTxns) {
      if (t.type !== 'Payment' || !t.headId) continue;
      const { primAmt, secAmt } = getTransactionHeadSplits(t);
      if (primAmt > 0 || secAmt === 0) {
        map.set(t.headId, (map.get(t.headId) || 0) + primAmt);
      }
      if (secAmt > 0 && t.secondaryHeadId) {
        map.set(t.secondaryHeadId, (map.get(t.secondaryHeadId) || 0) + secAmt);
      }
    }
    return Array.from(map.entries())
      .map(([headId, amt]) => ({
        label: headsMap.get(headId)?.name || headId,
        value: amt,
        formattedValue: formatCroreINR(amt),
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 7);
  }, [activeTxns, headsMap]);

  // Spend by Head Group (Donut)
  const spendByGroup = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of activeTxns) {
      if (t.type !== 'Payment' || !t.headId) continue;
      const { primAmt, secAmt } = getTransactionHeadSplits(t);
      if (primAmt > 0 || secAmt === 0) {
        const grp = headsMap.get(t.headId)?.group || 'Other Expenses';
        map.set(grp, (map.get(grp) || 0) + primAmt);
      }
      if (secAmt > 0 && t.secondaryHeadId) {
        const grp2 = headsMap.get(t.secondaryHeadId)?.group || 'Other Expenses';
        map.set(grp2, (map.get(grp2) || 0) + secAmt);
      }
    }
    return Array.from(map.entries())
      .map(([label, value]) => ({
        label,
        value,
        formattedValue: formatCroreINR(value),
      }))
      .sort((a, b) => b.value - a.value);
  }, [activeTxns, headsMap]);

  // Balance Trend (Selected Account or Total)
  const balanceTrendPoints = useMemo(() => {
    const targetAccounts =
      selectedAccountId === 'ALL'
        ? bankAccounts.filter((a) => a.active)
        : bankAccounts.filter((a) => a.id === selectedAccountId);
    if (targetAccounts.length === 0) return [];

    const dates = Array.from(new Set(activeTxns.map((t) => t.date))).sort().slice(-12);
    if (dates.length === 0) {
      return [
        {
          label: 'Current',
          value: totalBankBalance,
          formattedValue: formatCroreINR(totalBankBalance),
        },
      ];
    }

    return dates.map((d) => {
      const bal = targetAccounts.reduce((s, a) => {
        const ledger = generateBankAccountLedger(a, bankTransactions, headsMap, accountsMap, { asOfDate: d });
        return s + ledger.closingBalance;
      }, 0);
      return {
        label: d.slice(5),
        value: bal,
        formattedValue: formatCroreINR(bal),
      };
    });
  }, [selectedAccountId, bankAccounts, activeTxns, totalBankBalance, bankTransactions, headsMap, accountsMap]);

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white/70 backdrop-blur-md p-5 rounded-2xl border border-white/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-xl bg-rose-600 text-white shadow-2xs">
              <Landmark className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-black text-ink-900 tracking-tight">Bank & Transactions Dashboard</h1>
          </div>
          <p className="text-xs text-ink-500 font-medium mt-1">
            Real-time treasury balances, double-entry cash flow, and bank/cash ledgers
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedAccountId}
            onChange={(e) => setSelectedAccountId(e.target.value)}
            className="px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 bg-white text-ink-800"
          >
            <option value="ALL">All Bank & Cash Accounts</option>
            {bankAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.code})
              </option>
            ))}
          </select>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
            title="From Date"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
            title="To Date"
          />
          {permissions.canCreateEditBankTransactions && (
            <button
              onClick={() => setIsEntryOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-xs"
            >
              <PlusCircle className="w-3.5 h-3.5" /> New Transaction
            </button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <BentoCard
          label="Total Bank Balance"
          value={formatCroreINR(totalBankBalance)}
          caption={`${bankAccounts.filter((a) => a.active).length} active accounts`}
          icon={Landmark}
          variant="highlight"
        />
        <BentoCard
          label="Money In (Period)"
          value={formatCroreINR(moneyIn)}
          caption="Receipts & Sales Realizations"
          icon={TrendingUp}
          variant="success"
        />
        <BentoCard
          label="Money Out (Period)"
          value={formatCroreINR(moneyOut)}
          caption="Payments & Supplier Disbursals"
          icon={TrendingDown}
          variant="warning"
        />
        <BentoCard
          label="Net Cash Flow"
          value={formatCroreINR(netCashFlow)}
          caption={netCashFlow >= 0 ? 'Net Surplus' : 'Net Deficit'}
          icon={ArrowRightLeft}
          variant={netCashFlow >= 0 ? 'info' : 'warning'}
        />
        <BentoCard
          label="Unreconciled Items"
          value={String(unreconciledCount)}
          caption="Pending bank statement match"
          linkText="Open Reconciliation"
          onLinkClick={() => onNavigateTab('bank-reconciliation')}
          icon={CheckCircle2}
          variant={unreconciledCount > 0 ? 'warning' : 'success'}
        />
      </div>

      {/* Balance per Account Strip */}
      <div className="bg-white/75 backdrop-blur-md rounded-2xl border border-white/80 p-4 shadow-xs">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
            <CreditCard className="w-4 h-4 text-rose-600" /> Balance per Account
          </h3>
          <button
            onClick={() => onNavigateTab('bank-accounts')}
            className="text-xs font-bold text-rose-600 hover:underline"
          >
            Manage Accounts →
          </button>
        </div>
        {bankAccounts.length === 0 ? (
          <div className="text-xs text-slate-500 py-4 text-center">
            No bank or cash accounts configured yet. Add one in Bank & Cash Accounts.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {bankAccounts.map((acc) => {
              const bal = accountBalances[acc.id] ?? acc.openingBalance;
              return (
                <button
                  key={acc.id}
                  onClick={() => onNavigateTab('bank-ledger')}
                  className={`text-left p-3.5 rounded-xl border transition hover:shadow-sm ${
                    acc.active ? 'bg-white border-slate-200/80' : 'bg-slate-50 border-slate-200 opacity-60'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-800 truncate">{acc.name}</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                      {acc.accountType}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {acc.bank} · {maskAccountNumber(acc.accountNumber)}
                  </div>
                  <div className={`text-base font-black mt-2 ${bal < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                    ₹{bal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <ComparisonBarVisual
          title="Inflow vs Outflow Summary"
          subtitle="Period cash movement comparison"
          metrics={[
            { label: 'Money In (Receipts)', value: moneyIn, formattedValue: formatCroreINR(moneyIn), color: '#10b981' },
            { label: 'Money Out (Payments)', value: moneyOut, formattedValue: formatCroreINR(moneyOut), color: '#f43f5e' },
          ]}
          totalLabel="Gross Movement"
          totalFormatted={formatCroreINR(moneyIn + moneyOut)}
        />

        <TrendLineVisual
          title="Balance Trend"
          subtitle="Closing balance progression across transaction dates"
          points={balanceTrendPoints}
          color="#e11d48"
        />

        <BarChartVisual
          title="Top Transaction Heads by Spend"
          subtitle="Highest payment categories in selected period"
          icon={Layers}
          data={topHeadsBySpend}
          orientation="horizontal"
          emptyMessage="No payment transactions in this period."
        />

        <DonutChartVisual
          title="Spend by Head Group"
          subtitle="Distribution across operating, staff, supplier & tax groups"
          data={spendByGroup}
          centerLabel="Total Spend"
          centerValue={formatCroreINR(moneyOut)}
          emptyMessage="No payment transactions in this period."
        />
      </div>

      {monthlyData.length > 0 && (
        <BarChartVisual
          title="Monthly Net Cash Flow"
          subtitle="Monthly surplus / deficit across active periods"
          data={monthlyData}
          orientation="vertical"
        />
      )}

      <TransactionEntryModal isOpen={isEntryOpen} onClose={() => setIsEntryOpen(false)} />
    </div>
  );
};
