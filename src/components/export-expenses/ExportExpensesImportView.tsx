import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { useData } from '../../context/DataContext';
import { usePerformance, computeExpenseGrandTotal } from '../../context/PerformanceContext';
import { useAuth } from '../../context/AuthContext';
import { PageHeader } from '../common/PageHeader';
import { formatINR, isDateInLockedPeriod } from '../../utils/performanceHelpers';
import { compareInvoiceNoAsc } from './exportExpenseConstants';
import {
  FileSpreadsheet,
  Upload,
  Download,
  CheckCircle2,
  AlertTriangle,
  Lock,
  RefreshCw,
} from 'lucide-react';

interface ParsedExportExpenseRow {
  rowIndex: number;
  invoiceNo: string;
  eiaExpense: number;
  cartonExpense: number;
  cover: number;
  freight: number;
  freightProvider: string;
  freightContainerNo: string;
  freightBlNo: string;
  courier: number;
  freezingCharge: number;
  commissionBuyerAgent: number;
  buyerAgentName: string;
  cnfChargesJeby: number;
  containerLoadingExpense: number;
  containerBata: number;
  otherExpense: number;
  grandTotal: number;
  matchedId?: string;
  status: 'matched' | 'unmatched' | 'locked';
}

function normHeader(h: unknown): string {
  return String(h ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function parseNum(v: unknown): number {
  if (typeof v === 'number') return isNaN(v) ? 0 : v;
  const cleaned = String(v ?? '').replace(/[₹$,\s]/g, '');
  const n = parseFloat(cleaned);
  return isNaN(n) ? 0 : n;
}

export const ExportExpensesImportView: React.FC = () => {
  const { salesInvoices, species, speciesHeads, customers, periodCloseLocks } = useData();
  const { performanceExpenses, upsertExpenseEntry, syncFromInvoices } = usePerformance();
  const { currentUser } = useAuth();

  const [fileName, setFileName] = useState('');
  const [parsedRows, setParsedRows] = useState<ParsedExportExpenseRow[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [importDoneMsg, setImportDoneMsg] = useState('');

  useEffect(() => {
    syncFromInvoices(salesInvoices, species, speciesHeads, customers);
  }, [salesInvoices, species, speciesHeads, customers, syncFromInvoices]);

  const expenseByInvNo = useMemo(() => {
    const map = new Map<string, (typeof performanceExpenses)[0]>();
    performanceExpenses
      .filter((e) => !e.isDeleted && !e.isVoided)
      .forEach((e) => map.set(e.invoiceNo.trim().toLowerCase(), e));
    return map;
  }, [performanceExpenses]);

  const handleDownloadTemplate = () => {
    const headers = [
      'Inv No.',
      'Date',
      'Customer',
      'EIA Expenses',
      'Carton',
      'Cover',
      'Freight',
      'Freight Provider',
      'Container No.',
      'Bill of Lading No.',
      'Courier',
      'Freezing Charge',
      'Commission (Buyer Agent)',
      'Buyer Agent Name',
      'C&F Charges (Jeby)',
      'Container Loading Expense',
      'Container Bata',
      'Other Expense',
      'Grand Total',
    ];
    const sampleRows = performanceExpenses
      .filter((e) => !e.isDeleted && !e.isVoided)
      .sort((a, b) => compareInvoiceNoAsc(a.invoiceNo, b.invoiceNo))
      .slice(0, 10)
      .map((e) => [
        e.invoiceNo,
        e.invoiceDate,
        e.customerName,
        e.eiaExpense || 0,
        e.cartonExpense || 0,
        e.cover || 0,
        e.freight || 0,
        e.freightProvider || '',
        e.freightContainerNo || '',
        e.freightBlNo || '',
        e.courier || 0,
        e.freezingCharge || 0,
        e.commissionBuyerAgent || 0,
        e.buyerAgentName || '',
        e.cnfChargesJeby || 0,
        e.containerLoadingExpense || 0,
        e.containerBata || 0,
        e.otherExpense || 0,
        e.grandTotal || 0,
      ]);

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([['Export Expenses Import Template'], headers, ...sampleRows]),
      'Export Expenses'
    );
    XLSX.writeFile(wb, 'Export_Expenses_Import_Template.xlsx');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setImportDoneMsg('');
    setFileName(file.name);

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const found: ParsedExportExpenseRow[] = [];

      for (const sheetName of wb.SheetNames) {
        const ws = wb.Sheets[sheetName];
        const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
        if (aoa.length === 0) continue;

        let headerRowIdx = -1;
        for (let r = 0; r < Math.min(aoa.length, 15); r++) {
          const norms = aoa[r].map(normHeader);
          if (
            norms.some((h) => h === 'invno' || h === 'invoiceno' || h === 'invoicenumber') &&
            (norms.includes('eiaexpenses') || norms.includes('eiaexpense') || norms.includes('freight'))
          ) {
            headerRowIdx = r;
            break;
          }
        }
        if (headerRowIdx === -1) continue;

        const normHeaders = aoa[headerRowIdx].map(normHeader);
        const invCol = normHeaders.findIndex((h) => h === 'invno' || h === 'invoiceno' || h === 'invoicenumber');
        const eiaCol = normHeaders.findIndex((h) => h === 'eiaexpenses' || h === 'eiaexpense' || h === 'eia');
        const cartonCol = normHeaders.findIndex((h) => h === 'carton' || h === 'cartonexpense');
        const coverCol = normHeaders.findIndex((h) => h === 'cover');
        const freightCol = normHeaders.findIndex((h) => h === 'freight');
        const freightProviderCol = normHeaders.findIndex(
          (h) => h === 'freightprovider' || h === 'freightprovidername' || h === 'shippingline'
        );
        const containerNoCol = normHeaders.findIndex((h) => h === 'containerno' || h === 'containernumber');
        const blNoCol = normHeaders.findIndex(
          (h) => h === 'billofladingno' || h === 'billoflading' || h === 'blno' || h === 'blnumber'
        );
        const courierCol = normHeaders.findIndex((h) => h === 'courier');
        const freezingCol = normHeaders.findIndex((h) => h === 'freezingcharge' || h === 'freezing');
        const commAgentCol = normHeaders.findIndex(
          (h) => h === 'commissionbuyeragent' || h === 'buyeragentcommission'
        );
        const agentNameCol = normHeaders.findIndex(
          (h) => h === 'buyeragentname' || h === 'buyeragent' || h === 'agentname'
        );
        const cnfCol = normHeaders.findIndex(
          (h) => h === 'cnfchargesjeby' || h === 'cfchargesjeby' || h === 'cnfcharges'
        );
        const contLoadingCol = normHeaders.findIndex(
          (h) => h === 'containerloadingexpense' || h === 'containerloading' || h === 'contloading'
        );
        const contBataCol = normHeaders.findIndex(
          (h) => h === 'containerbata' || h === 'contbata'
        );
        const otherCol = normHeaders.findIndex((h) => h === 'otherexpense' || h === 'other');

        for (let r = headerRowIdx + 1; r < aoa.length; r++) {
          const row = aoa[r];
          const invNo = invCol >= 0 ? String(row[invCol] ?? '').trim() : '';
          if (!invNo || invNo.toLowerCase() === 'totals') continue;

          const eiaExpense = eiaCol >= 0 ? parseNum(row[eiaCol]) : 0;
          const cartonExpense = cartonCol >= 0 ? parseNum(row[cartonCol]) : 0;
          const cover = coverCol >= 0 ? parseNum(row[coverCol]) : 0;
          const freight = freightCol >= 0 ? parseNum(row[freightCol]) : 0;
          const freightProvider = freightProviderCol >= 0 ? String(row[freightProviderCol] ?? '').trim() : '';
          const freightContainerNo = containerNoCol >= 0 ? String(row[containerNoCol] ?? '').trim() : '';
          const freightBlNo = blNoCol >= 0 ? String(row[blNoCol] ?? '').trim() : '';
          const courier = courierCol >= 0 ? parseNum(row[courierCol]) : 0;
          const freezingCharge = freezingCol >= 0 ? parseNum(row[freezingCol]) : 0;
          const commissionBuyerAgent = commAgentCol >= 0 ? parseNum(row[commAgentCol]) : 0;
          const buyerAgentName = agentNameCol >= 0 ? String(row[agentNameCol] ?? '').trim() : '';
          const cnfChargesJeby = cnfCol >= 0 ? parseNum(row[cnfCol]) : 0;
          const containerLoadingExpense = contLoadingCol >= 0 ? parseNum(row[contLoadingCol]) : 0;
          const containerBata = contBataCol >= 0 ? parseNum(row[contBataCol]) : 0;
          const otherExpense = otherCol >= 0 ? parseNum(row[otherCol]) : 0;
          const grandTotal = Number(
            (
              eiaExpense +
              cartonExpense +
              cover +
              freight +
              courier +
              freezingCharge +
              commissionBuyerAgent +
              cnfChargesJeby +
              containerLoadingExpense +
              containerBata +
              otherExpense
            ).toFixed(2)
          );

          const match = expenseByInvNo.get(invNo.toLowerCase());
          const locked = match ? Boolean(isDateInLockedPeriod(match.invoiceDate, periodCloseLocks)) : false;

          found.push({
            rowIndex: r + 1,
            invoiceNo: invNo,
            eiaExpense,
            cartonExpense,
            cover,
            freight,
            freightProvider,
            freightContainerNo,
            freightBlNo,
            courier,
            freezingCharge,
            commissionBuyerAgent,
            buyerAgentName,
            cnfChargesJeby,
            containerLoadingExpense,
            containerBata,
            otherExpense,
            grandTotal,
            matchedId: match?.id,
            status: !match ? 'unmatched' : locked ? 'locked' : 'matched',
          });
        }
      }

      if (found.length === 0) {
        setErrorMsg('No recognizable Export Expenses rows found. Download the sample template to verify headers.');
      } else {
        setParsedRows(found);
      }
    } catch (err: any) {
      setErrorMsg(`Failed to read workbook: ${err?.message || 'Invalid file'}`);
    }
    e.target.value = '';
  };

  const matchedCount = parsedRows.filter((r) => r.status === 'matched').length;

  const handleCommit = () => {
    let count = 0;
    parsedRows.forEach((r) => {
      if (r.status !== 'matched' || !r.matchedId) return;
      const existing = performanceExpenses.find((e) => e.id === r.matchedId);
      if (!existing) return;

      const updated = {
        ...existing,
        eiaExpense: r.eiaExpense,
        cartonExpense: r.cartonExpense,
        cover: r.cover,
        freight: r.freight,
        freightEnteredTotal: r.freight,
        freightProvider: r.freightProvider || existing.freightProvider,
        freightContainerNo: r.freightContainerNo || existing.freightContainerNo,
        freightBlNo: r.freightBlNo || existing.freightBlNo,
        courier: r.courier,
        courierEnteredTotal: r.courier,
        freezingCharge: r.freezingCharge,
        commissionBuyerAgent: r.commissionBuyerAgent,
        buyerAgentName: r.buyerAgentName || existing.buyerAgentName,
        cnfChargesJeby: r.cnfChargesJeby,
        containerLoadingExpense: r.containerLoadingExpense,
        containerBata: r.containerBata,
        otherExpense: r.otherExpense,
      };
      updated.grandTotal = computeExpenseGrandTotal(updated);
      updated.expensesComplete = updated.grandTotal > 0;
      upsertExpenseEntry(updated, currentUser, `Export Expenses Excel import (${fileName})`);
      count++;
    });

    setImportDoneMsg(`Imported export expenses for ${count} invoice(s).`);
    setParsedRows([]);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Import Export Expenses"
        subtitle="Upload Excel/CSV data for all Export Expense heads, Freight Provider / Container / B/L, and Buyer Agent Name"
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="glass-surface-regular rounded-2xl border border-white/80 p-5 space-y-3">
          <div className="flex items-center gap-2 text-ink-900 font-bold text-sm">
            <FileSpreadsheet className="w-4 h-4 text-rose-600" />
            <span>Step 1 · Download Template</span>
          </div>
          <p className="text-xs text-ink-600">
            Includes EIA Expenses, Carton, Cover, Freight (+ Provider, Container No., B/L No.), Courier, Freezing Charge, Commission (Buyer Agent + Agent Name), C&amp;F Charges (Jeby), Container Loading Expense, Container Bata, and Other Expense.
          </p>
          <button
            onClick={handleDownloadTemplate}
            className="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <Download className="w-4 h-4" />
            Download Export Expenses Template
          </button>
        </div>

        <div className="glass-surface-regular rounded-2xl border border-white/80 p-5 space-y-3">
          <div className="flex items-center gap-2 text-ink-900 font-bold text-sm">
            <Upload className="w-4 h-4 text-emerald-600" />
            <span>Step 2 · Upload Workbook</span>
          </div>
          <p className="text-xs text-ink-600">
            Select your completed `.xlsx`, `.xls`, or `.csv` file to preview and match against export invoices.
          </p>
          <label className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition">
            <Upload className="w-4 h-4" />
            <span>Choose Excel / CSV File</span>
            <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileUpload} className="hidden" />
          </label>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" />
          <span>{errorMsg}</span>
        </div>
      )}

      {importDoneMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{importDoneMsg}</span>
        </div>
      )}

      {parsedRows.length > 0 && (
        <div className="glass-surface-regular rounded-2xl border border-white/80 overflow-hidden shadow-xs">
          <div className="p-4 border-b bg-gray-50/80 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-bold text-ink-800">
              Preview ({parsedRows.length} rows · {matchedCount} matched)
            </div>
            <button
              onClick={handleCommit}
              disabled={matchedCount === 0}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Commit {matchedCount} Matched Row(s)
            </button>
          </div>
          <div className="overflow-x-auto max-h-[420px]">
            <table className="w-full text-xs border-collapse bg-white">
              <thead className="bg-gray-50 sticky top-0 border-b text-ink-700 font-bold">
                <tr>
                  <th className="p-2.5 text-left">Status</th>
                  <th className="p-2.5 text-left">Inv No.</th>
                  <th className="p-2.5 text-right">Freight</th>
                  <th className="p-2.5 text-left">Provider / Cont. / B/L</th>
                  <th className="p-2.5 text-right">Comm. (Agent)</th>
                  <th className="p-2.5 text-left">Buyer Agent</th>
                  <th className="p-2.5 text-right">Grand Total</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {parsedRows.map((r) => (
                  <tr key={r.rowIndex} className={r.status === 'matched' ? '' : 'bg-amber-50/40'}>
                    <td className="p-2.5">
                      {r.status === 'matched' ? (
                        <span className="text-emerald-700 font-bold">✓ Matched</span>
                      ) : r.status === 'locked' ? (
                        <span className="text-amber-700 font-bold inline-flex items-center gap-1">
                          <Lock className="w-3 h-3" /> Locked
                        </span>
                      ) : (
                        <span className="text-red-700 font-bold">✗ No Invoice</span>
                      )}
                    </td>
                    <td className="p-2.5 font-mono font-bold text-rose-800">{r.invoiceNo}</td>
                    <td className="p-2.5 text-right">{formatINR(r.freight)}</td>
                    <td className="p-2.5 text-ink-600">
                      {[r.freightProvider, r.freightContainerNo, r.freightBlNo].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="p-2.5 text-right">{formatINR(r.commissionBuyerAgent)}</td>
                    <td className="p-2.5 text-ink-600">{r.buyerAgentName || '—'}</td>
                    <td className="p-2.5 text-right font-bold">{formatINR(r.grandTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
