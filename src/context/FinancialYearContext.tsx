import React, { createContext, useContext, useState, ReactNode } from 'react';
import {
  ACTIVE_FY_STORAGE_KEY,
  getDbPrefixForFinancialYear,
  mergeFinancialYearRecords,
  type FinancialYearWindow
} from '../utils/financialYear';

export { getDbPrefixForFinancialYear, mergeFinancialYearRecords, type FinancialYearWindow };

interface FinancialYearContextType {
  activeFinancialYear: FinancialYearWindow;
  setActiveFinancialYear: (fy: FinancialYearWindow) => void;
}

const FinancialYearContext = createContext<FinancialYearContextType | undefined>(undefined);

export const FinancialYearProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [activeFinancialYear, setActiveFinancialYearState] = useState<FinancialYearWindow>(() => {
    try {
      const saved = localStorage.getItem(ACTIVE_FY_STORAGE_KEY);
      if (saved === '2025-26' || saved === 'consolidated' || saved === '2026-27') {
        return saved;
      }
      return '2026-27';
    } catch {
      return '2026-27';
    }
  });

  const setActiveFinancialYear = (fy: FinancialYearWindow) => {
    setActiveFinancialYearState(fy);
    try {
      localStorage.setItem(ACTIVE_FY_STORAGE_KEY, fy);
    } catch {
      // ignore storage errors
    }
  };

  return (
    <FinancialYearContext.Provider value={{ activeFinancialYear, setActiveFinancialYear }}>
      {children}
    </FinancialYearContext.Provider>
  );
};

export const useFinancialYear = (): FinancialYearContextType => {
  const ctx = useContext(FinancialYearContext);
  if (!ctx) {
    throw new Error('useFinancialYear must be used inside <FinancialYearProvider>');
  }
  return ctx;
};
