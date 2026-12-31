import React, { useEffect, useMemo } from 'react';
import { useData } from '../../context/DataContext';
import { usePerformance } from '../../context/PerformanceContext';
import { PageHeader } from '../common/PageHeader';
import { BentoCard } from '../common/BentoCard';
import { BarChartVisual, DonutChartVisual } from '../common/charts';
import { formatINR } from '../../utils/performanceHelpers';
import {
  EXPORT_EXPENSE_COMPONENTS,
  ExportExpenseFieldKey,
  getExportExpenseValue,
} from './exportExpenseConstants';
import { ExportExpensesNavTab } from './ExportExpensesSidebar';
import {
  Receipt,
  Ship,
  Users,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  ArrowRight,
} from 'lucide-react';

interface ExportExpensesDashboardProps {
  onNavigate: (tab: ExportExpensesNavTab, componentKey?: ExportExpenseFieldKey) => void;
}

export const ExportExpensesDashboard: React.FC<ExportExpensesDashboardProps> = ({ onNavigate }) => {
  const { salesInvoices, species, speciesHeads, customers } = useData();
  const { performanceExpenses, syncFromInvoices } = usePerformance();

  useEffect(() => {
    syncFromInvoices(salesInvoices, species, speciesHeads, customers);
  }, [salesInvoices, species, speciesHeads, customers, syncFromInvoices]);

  const activeExpenses = useMemo(
    () => performanceExpenses.filter((e) => !e.isDeleted && !e.isVoided),
    [performanceExpenses]
  );

  const summary = useMemo(() => {
    const componentTotals = EXPORT_EXPENSE_COMPONENTS.map((comp) => {
      const total = activeExpenses.reduce((s, e) => s + getExportExpenseValue(e, comp.key), 0);
      const count = activeExpenses.filter((e) => getExportExpenseValue(e, comp.key) > 0).length;
      return { ...comp, total, count };
    });

    const grandTotal = activeExpenses.reduce((s, e) => s + (e.grandTotal || 0), 0);
    const freightTotal = componentTotals.find((c) => c.key === 'freight')?.total || 0;
    const agentCommTotal = componentTotals.find((c) => c.key === 'commissionBuyerAgent')?.total || 0;
    const completedCount = activeExpenses.filter((e) => e.grandTotal > 0).length;
    const pendingCount = activeExpenses.filter((e) => e.grandTotal <= 0).length;

    return {
      componentTotals,
      grandTotal,
      freightTotal,
      agentCommTotal,
      completedCount,
      pendingCount,
    };
  }, [activeExpenses]);

  const chartData = useMemo(
    () =>
      summary.componentTotals
        .filter((c) => c.total > 0)
        .sort((a, b) => b.total - a.total)
        .map((c) => ({
          label: c.label,
          value: c.total,
          formattedValue: formatINR(c.total),
        })),
    [summary.componentTotals]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Export Expenses"
        subtitle="Invoice-wise & component-wise export expenditure tracking across shipments"
        primaryAction={{
          label: 'Fill Invoice Expenses',
          icon: Receipt,
          onClick: () => onNavigate('exp-invoice-entry'),
        }}
        secondaryAction={{
          label: 'Import Excel',
          icon: FileSpreadsheet,
          onClick: () => onNavigate('exp-import'),
        }}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <BentoCard
          label="Total Export Expenses"
          value={formatINR(summary.grandTotal)}
          icon={Receipt}
          variant="highlight"
          caption={`${activeExpenses.length} export invoices`}
          linkText="Invoice-Wise Entry"
          onLinkClick={() => onNavigate('exp-invoice-entry')}
        />
        <BentoCard
          label="Freight Charges"
          value={formatINR(summary.freightTotal)}
          icon={Ship}
          variant="warning"
          caption="Includes Provider, Container & B/L"
          linkText="View Freight"
          onLinkClick={() => onNavigate('exp-by-component', 'freight')}
        />
        <BentoCard
          label="Buyer Agent Commission"
          value={formatINR(summary.agentCommTotal)}
          icon={Users}
          caption="Includes Buyer Agent details"
          linkText="View Commission"
          onLinkClick={() => onNavigate('exp-by-component', 'commissionBuyerAgent')}
        />
        <BentoCard
          label="Invoices Status"
          value={`${summary.completedCount} / ${activeExpenses.length}`}
          icon={summary.pendingCount > 0 ? Clock : CheckCircle2}
          variant={summary.pendingCount > 0 ? 'warning' : 'success'}
          caption={`${summary.pendingCount} invoices pending expense entry`}
          linkText="Fill Pending"
          onLinkClick={() => onNavigate('exp-invoice-entry')}
        />
      </div>

      {/* Component Cards Grid */}
      <div className="glass-surface-regular rounded-2xl border border-white/80 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-ink-900">Expense Components Breakdown</h3>
            <p className="text-xs text-ink-500">Click any component to enter or review invoice-wise details</p>
          </div>
          <button
            onClick={() => onNavigate('exp-by-component')}
            className="text-xs font-bold text-rose-700 hover:text-rose-900 inline-flex items-center gap-1"
          >
            <span>Open Component View</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {summary.componentTotals.map((c) => (
            <button
              key={c.key}
              onClick={() => onNavigate('exp-by-component', c.key)}
              className="text-left p-4 rounded-xl bg-white/80 hover:bg-rose-50/60 border border-gray-200/80 hover:border-rose-300 transition group shadow-2xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-ink-800 group-hover:text-rose-800 truncate">
                  {c.label}
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-ink-600">
                  {c.count} inv
                </span>
              </div>
              <div className="mt-2 text-lg font-black font-mono text-ink-900">
                {formatINR(c.total)}
              </div>
              <p className="mt-1 text-[11px] text-ink-500 line-clamp-1">{c.description}</p>
            </button>
          ))}
        </div>
      </div>

      {chartData.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <BarChartVisual title="Spend by Component" data={chartData} />
          <DonutChartVisual
            title="Component Share"
            data={chartData}
            centerLabel="Total"
            centerValue={formatINR(summary.grandTotal)}
          />
        </div>
      )}
    </div>
  );
};
