import React, { useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useBank } from '../../context/BankContext';
import { FlyoutSidebar, NavSubHeading } from '../common/FlyoutSidebar';
import { computeBankAlerts } from '../../utils/bankCalculations';
import {
  Landmark,
  LayoutDashboard,
  Receipt,
  BookOpen,
  Layers,
  CheckCircle2,
  CreditCard,
  Repeat,
  TrendingUp,
  ShieldAlert,
  Database,
  Lock,
  FileSpreadsheet,
} from 'lucide-react';

export type BankNavTab =
  | 'bank-dashboard'
  | 'bank-transactions'
  | 'bank-ledger'
  | 'head-ledger'
  | 'account-wise-ledger'
  | 'bank-accounts'
  | 'transaction-heads'
  | 'bank-reconciliation'
  | 'cheque-recurring'
  | 'cashflow-alerts'
  | 'bank-import'
  | 'bank-audit';

interface BankSidebarProps {
  activeTab: BankNavTab;
  onTabChange: (tab: BankNavTab) => void;
}

export const BankSidebar: React.FC<BankSidebarProps> = ({ activeTab, onTabChange }) => {
  const { permissions } = useAuth();
  const { bankAccounts, bankTransactions, transactionHeads } = useBank();

  const { unreconciledCount, draftCount, alertCount } = useMemo(() => {
    const active = bankTransactions.filter((t) => t.status === 'Active');
    const unreconciled = active.filter((t) => !t.reconciled).length;
    const drafts = bankTransactions.filter((t) => t.status === 'Draft').length;
    const headsMap = new Map(transactionHeads.map((h) => [h.id, h]));
    const alerts = computeBankAlerts(bankAccounts, bankTransactions, headsMap).length;
    return { unreconciledCount: unreconciled, draftCount: drafts, alertCount: alerts };
  }, [bankAccounts, bankTransactions, transactionHeads]);

  const subHeadings: NavSubHeading<BankNavTab>[] = [
    {
      id: 'bank-overview',
      title: 'Overview & Day Book',
      icon: Landmark,
      items: [
        {
          id: 'bank-dashboard',
          label: 'Bank & Cash Dashboard',
          icon: LayoutDashboard,
          desc: 'Balances, inflows vs outflows, head spend & trends',
        },
        {
          id: 'bank-transactions',
          label: 'Transactions & Day Book',
          icon: Receipt,
          badge: draftCount > 0 ? `${draftCount} draft` : undefined,
          badgeColor: draftCount > 0 ? 'bg-amber-100 text-amber-800' : undefined,
          desc: 'Record Payment, Receipt & Transfer; view Day Book & Vouchers',
        },
        {
          id: 'bank-import',
          label: 'Excel / CSV Import',
          icon: FileSpreadsheet,
          badge: 'Bulk',
          desc: 'Import transactions, bank accounts & heads from Excel/CSV',
          show: permissions.canCreateEditBankTransactions,
        },
      ],
    },
    {
      id: 'bank-ledgers',
      title: 'Ledgers & Statements',
      icon: BookOpen,
      items: [
        {
          id: 'bank-ledger',
          label: 'Bank Account Ledger',
          icon: BookOpen,
          badge: 'Bank Book',
          desc: 'Opening, running balance & as-of-date A4/Excel statements',
        },
        {
          id: 'head-ledger',
          label: 'Transaction Head Ledger',
          icon: Layers,
          badge: 'Reconciled',
          desc: 'Head & group ledgers with monthly/account subtotals & tie-out',
        },
        {
          id: 'account-wise-ledger',
          label: 'Account Wise Ledger',
          icon: BookOpen,
          badge: 'Sub-Ledger',
          desc: 'Create accounts & view per-account running ledgers',
        },
      ],
    },
    {
      id: 'bank-operations',
      title: 'Reconciliation & Controls',
      icon: CheckCircle2,
      items: [
        {
          id: 'bank-reconciliation',
          label: 'Bank Reconciliation',
          icon: CheckCircle2,
          badge: unreconciledCount > 0 ? `${unreconciledCount}` : undefined,
          badgeColor: unreconciledCount > 0 ? 'bg-rose-100 text-rose-800' : undefined,
          desc: 'Import CSV statements, auto-match & mark reconciled',
          show: permissions.canReconcileBank,
        },
        {
          id: 'cheque-recurring',
          label: 'Cheques & Recurring',
          icon: Repeat,
          desc: 'Cheque register (issued/cleared/bounced) & recurring drafts',
        },
        {
          id: 'cashflow-alerts',
          label: 'Cash Flow & Alerts',
          icon: TrendingUp,
          badge: alertCount > 0 ? `${alertCount} alert` : undefined,
          badgeColor: alertCount > 0 ? 'bg-amber-100 text-amber-800' : undefined,
          desc: 'Group & account cash flow summary + low balance / OD alerts',
        },
      ],
    },
    {
      id: 'bank-masters-audit',
      title: 'Masters & Audit',
      icon: Database,
      items: [
        {
          id: 'bank-accounts',
          label: 'Bank & Cash Accounts',
          icon: CreditCard,
          desc: 'Manage bank, OD, CC & cash accounts (shared with Purchase)',
          show: permissions.canManageBankAccounts || permissions.isViewer,
        },
        {
          id: 'transaction-heads',
          label: 'Transaction Heads',
          icon: Database,
          desc: 'Master chart of heads & groups (Payment / Receipt / Both)',
          show: permissions.canManageTransactionHeads || permissions.isViewer,
        },
        {
          id: 'bank-audit',
          label: 'Audit, Period Lock & Rebuild',
          icon: permissions.canViewBankAuditLog ? ShieldAlert : Lock,
          badge: permissions.canViewBankAuditLog ? 'Admin' : 'Period Lock',
          desc: 'Audit trail, month-end period locks, auto-sync & rebuild',
          show: permissions.canViewBankAuditLog || permissions.canPeriodClose,
        },
      ],
    },
  ];

  return (
    <FlyoutSidebar
      moduleTitle="Bank & Transactions"
      moduleBadge="Double-Entry"
      subHeadings={subHeadings}
      activeTab={activeTab}
      onTabChange={onTabChange}
    />
  );
};
