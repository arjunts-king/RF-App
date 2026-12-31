import React from 'react';
import { FlyoutSidebar, NavSubHeading } from '../common/FlyoutSidebar';
import {
  LayoutDashboard,
  Receipt,
  Layers,
  FileSpreadsheet,
} from 'lucide-react';

export type ExportExpensesNavTab =
  | 'exp-dashboard'
  | 'exp-invoice-entry'
  | 'exp-by-component'
  | 'exp-import';

interface ExportExpensesSidebarProps {
  activeTab: ExportExpensesNavTab;
  onTabChange: (tab: ExportExpensesNavTab) => void;
}

export const ExportExpensesSidebar: React.FC<ExportExpensesSidebarProps> = ({
  activeTab,
  onTabChange,
}) => {
  const subHeadings: NavSubHeading<ExportExpensesNavTab>[] = [
    {
      id: 'export-exp-overview',
      title: 'Overview',
      icon: LayoutDashboard,
      items: [
        {
          id: 'exp-dashboard',
          label: 'Export Expenses Dashboard',
          icon: LayoutDashboard,
        },
      ],
    },
    {
      id: 'export-exp-entry',
      title: 'Invoice & Components',
      icon: Receipt,
      items: [
        {
          id: 'exp-invoice-entry',
          label: 'Invoice-Wise Expenses',
          icon: Receipt,
        },
        {
          id: 'exp-by-component',
          label: 'Component-Wise Breakdown',
          icon: Layers,
        },
      ],
    },
    {
      id: 'export-exp-data',
      title: 'Excel Migration',
      icon: FileSpreadsheet,
      items: [
        {
          id: 'exp-import',
          label: 'Import Export Expenses',
          icon: FileSpreadsheet,
        },
      ],
    },
  ];

  return (
    <FlyoutSidebar
      moduleTitle="Export Expenses"
      subHeadings={subHeadings}
      activeTab={activeTab}
      onTabChange={onTabChange}
    />
  );
};
