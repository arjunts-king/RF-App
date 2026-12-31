import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { useData } from '../../context/DataContext';
import { usePerformance, computeExpenseGrandTotal } from '../../context/PerformanceContext';
import { useAuth } from '../../context/AuthContext';
import { PageHeader } from '../common/PageHeader';
import { formatINR, isDateInLockedPeriod } from '../../utils/performanceHelpers';
import {
  EXPORT_EXPENSE_COMPONENTS,
  ExportExpenseComponentMeta,
  compareInvoiceNoAsc,
  getExportExpenseValue,
} from './exportExpenseConstants';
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
  eiaExpense?: number;
  cartonExpense?: number;
  cover?: number;
  freight?: number;
  freightProvider?: string;
  freightContainerNo?: string;
  freightBlNo?: string;
  courier?: number;
  freezingCharge?: number;
  commissionBuyerAgent?: number;
  buyerAgentName?: string;
  cnfChargesJeby?: number;
  containerLoadingExpense?: number;
  containerBata?: number;
  otherExpense?: number;
  rowImportTotal: number;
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

const EXPENSE_HEADER_NORMS = new Set([
  'eiaexpenses',
  'eiaexpense',
  'eia',
  'carton',
  'cartonexpense',
  'cover',
  'freight',
  'courier',
  'freezingcharge',
  'freezing',
  'commissionbuyeragent',
  'buyeragentcommission',
  'cnfchargesjeby',
  'cfchargesjeby',
  'cnfcharges',
  'containerloadingexpense',
  'containerloading',
  'contloading',
  'containerbata',
  'contbata',
  'otherexpense',
  'other',
]);

export const ExportExpensesImportView: React.FC = () => {
  const { salesInvoices, species, speciesHeads, customers, periodCloseLocks } = useData();
  const { performanceExpenses, upsertExpenseEntry, syncFromInvoices } = usePerformance();
  const { currentUser } = useAuth();

  const [fileName, setFileName] = useState('');
  const [parsedRows, setParsedRows] = useState<ParsedExportExpenseRow[]>([]);
  const [detectedColumns, setDetectedColumns] = useState<string[]>([]);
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

  const sortedSampleExpenses = useMemo(
    () =>
      performanceExpenses
        .filter((e) => !e.isDeleted && !e.isVoided)
        .sort((a, b) => compareInvoiceNoAsc(a.invoiceNo, b.invoiceNo))
        .slice(0, 15),
    [performanceExpenses]
  );

  const handleDownloadCombinedTemplate = () => {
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
    const sampleRows = sortedSampleExpenses.map((e) => [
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
      XLSX.utils.aoa_to_sheet([['Export Expenses - All Components Template'], headers, ...sampleRows]),
      'Export Expenses'
    );
    XLSX.writeFile(wb, 'Export_Expenses_All_Template.xlsx');
  };

  const handleDownloadComponentTemplate = (comp: ExportExpenseComponentMeta) => {
    const headers = comp.hasFreightMeta
      ? ['Inv No.', 'Date', 'Customer', 'Freight', 'Freight Provider', 'Container No.', 'Bill of Lading No.']
      : comp.hasAgentMeta
      ? ['Inv No.', 'Date', 'Customer', 'Commission (Buyer Agent)', 'Buyer Agent Name']
      : ['Inv No.', 'Date', 'Customer', comp.label];

    const sampleRows = sortedSampleExpenses.map((e) => {
      const val = getExportExpenseValue(e, comp.key);
      if (comp.hasFreightMeta) {
        return [
          e.invoiceNo,
          e.invoiceDate,
          e.customerName,
          val,
          e.freightProvider || '',
          e.freightContainerNo || '',
          e.freightBlNo || '',
        ];
      }
      if (comp.hasAgentMeta) {
        return [
          e.invoiceNo,
          e.invoiceDate,
          e.customerName,
          val,
          e.buyerAgentName || '',
        ];
      }
      return [e.invoiceNo, e.invoiceDate, e.customerName, val];
    });

    const wb = XLSX.utils.book_new();
    const safeSheet = comp.shortLabel.replace(/[:\\/?*\[\]]/g, '').slice(0, 31) || 'Template';
    const safeFile = comp.label.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '');
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([[`${comp.label} - Import Template`], headers, ...sampleRows]),
      safeSheet
    );
    XLSX.writeFile(wb, `Export_Expenses_${safeFile}_Template.xlsx`);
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
      const colsDetected = new Set<string>();

      for (const sheetName of wb.SheetNames) {
        const ws = wb.Sheets[sheetName];
        const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
        if (aoa.length === 0) continue;

        let headerRowIdx = -1;
        for (let r = 0; r < Math.min(aoa.length, 15); r++) {
          const norms = aoa[r].map(normHeader);
          if (
            norms.some((h) => h === 'invno' || h === 'invoiceno' || h === 'invoicenumber') &&
            norms.some((h) => EXPENSE_HEADER_NORMS.has(h))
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

        if (eiaCol >= 0) colsDetected.add('EIA Expenses');
        if (cartonCol >= 0) colsDetected.add('Carton');
        if (coverCol >= 0) colsDetected.add('Cover');
        if (freightCol >= 0) colsDetected.add('Freight');
        if (courierCol >= 0) colsDetected.add('Courier');
        if (freezingCol >= 0) colsDetected.add('Freezing Charge');
        if (commAgentCol >= 0) colsDetected.add('Commission (Buyer Agent)');
        if (cnfCol >= 0) colsDetected.add('C&F Charges (Jeby)');
        if (contLoadingCol >= 0) colsDetected.add('Container Loading Expense');
        if (contBataCol >= 0) colsDetected.add('Container Bata');
        if (otherCol >= 0) colsDetected.add('Other Expense');

        for (let r = headerRowIdx + 1; r < aoa.length; r++) {
          const row = aoa[r];
          const invNo = invCol >= 0 ? String(row[invCol] ?? '').trim() : '';
          if (!invNo || invNo.toLowerCase() === 'totals') continue;

          const eiaExpense = eiaCol >= 0 ? parseNum(row[eiaCol]) : undefined;
          const cartonExpense = cartonCol >= 0 ? parseNum(row[cartonCol]) : undefined;
          const cover = coverCol >= 0 ? parseNum(row[coverCol]) : undefined;
          const freight = freightCol >= 0 ? parseNum(row[freightCol]) : undefined;
          const freightProvider = freightProviderCol >= 0 ? String(row[freightProviderCol] ?? '').trim() : undefined;
          const freightContainerNo = containerNoCol >= 0 ? String(row[containerNoCol] ?? '').trim() : undefined;
          const freightBlNo = blNoCol >= 0 ? String(row[blNoCol] ?? '').trim() : undefined;
          const courier = courierCol >= 0 ? parseNum(row[courierCol]) : undefined;
          const freezingCharge = freezingCol >= 0 ? parseNum(row[freezingCol]) : undefined;
          const commissionBuyerAgent = commAgentCol >= 0 ? parseNum(row[commAgentCol]) : undefined;
          const buyerAgentName = agentNameCol >= 0 ? String(row[agentNameCol] ?? '').trim() : undefined;
          const cnfChargesJeby = cnfCol >= 0 ? parseNum(row[cnfCol]) : undefined;
          const containerLoadingExpense = contLoadingCol >= 0 ? parseNum(row[contLoadingCol]) : undefined;
          const containerBata = contBataCol >= 0 ? parseNum(row[contBataCol]) : undefined;
          const otherExpense = otherCol >= 0 ? parseNum(row[otherCol]) : undefined;

          const rowImportTotal = Number(
            (
              (eiaExpense || 0) +
              (cartonExpense || 0) +
              (cover || 0) +
              (freight || 0) +
              (courier || 0) +
              (freezingCharge || 0) +
              (commissionBuyerAgent || 0) +
              (cnfChargesJeby || 0) +
              (containerLoadingExpense || 0) +
              (containerBata || 0) +
              (otherExpense || 0)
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
            rowImportTotal,
            matchedId: match?.id,
            status: !match ? 'unmatched' : locked ? 'locked' : 'matched',
          });
        }
      }

      if (found.length === 0) {
        setErrorMsg('No recognizable Export Expenses rows found. Download any sample template below to verify headers.');
      } else {
        setParsedRows(found);
        setDetectedColumns(Array.from(colsDetected));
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
        eiaExpense: r.eiaExpense !== undefined ? r.eiaExpense : existing.eiaExpense,
        cartonExpense: r.cartonExpense !== undefined ? r.cartonExpense : existing.cartonExpense,
        cover: r.cover !== undefined ? r.cover : existing.cover,
        freight: r.freight !== undefined ? r.freight : existing.freight,
        freightEnteredTotal: r.freight !== undefined ? r.freight : existing.freightEnteredTotal,
        freightProvider: r.freightProvider !== undefined && r.freightProvider !== '' ? r.freightProvider : existing.freightProvider,
        freightContainerNo:
          r.freightContainerNo !== undefined && r.freightContainerNo !== ''
            ? r.freightContainerNo
            : existing.freightContainerNo,
        freightBlNo: r.freightBlNo !== undefined && r.freightBlNo !== '' ? r.freightBlNo : existing.freightBlNo,
        courier: r.courier !== undefined ? r.courier : existing.courier,
        courierEnteredTotal: r.courier !== undefined ? r.courier : existing.courierEnteredTotal,
        freezingCharge: r.freezingCharge !== undefined ? r.freezingCharge : existing.freezingCharge,
        commissionBuyerAgent:
          r.commissionBuyerAgent !== undefined ? r.commissionBuyerAgent : existing.commissionBuyerAgent,
        buyerAgentName:
          r.buyerAgentName !== undefined && r.buyerAgentName !== '' ? r.buyerAgentName : existing.buyerAgentName,
        cnfChargesJeby: r.cnfChargesJeby !== undefined ? r.cnfChargesJeby : existing.cnfChargesJeby,
        containerLoadingExpense:
          r.containerLoadingExpense !== undefined ? r.containerLoadingExpense : existing.containerLoadingExpense,
        containerBata: r.containerBata !== undefined ? r.containerBata : existing.containerBata,
        otherExpense: r.otherExpense !== undefined ? r.otherExpense : existing.otherExpense,
      };
      updated.grandTotal = computeExpenseGrandTotal(updated);
      updated.expensesComplete = updated.grandTotal > 0;
      upsertExpenseEntry(updated, currentUser, `Export Expenses Excel import (${fileName})`);
      count++;
    });

    setImportDoneMsg(
      `Imported ${detectedColumns.join(', ')} for ${count} invoice(s) — synced with Performance Direct Expenses.`
    );
    setParsedRows([]);
    setDetectedColumns([]);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Import Export Expenses"
        subtitle="Download a combined template or a separate sample Excel for any expense head, then upload to sync directly with Performance"
        badge="Synced with Performance"
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Step 1A: Separate Sample Templates per Expense */}
        <div className="lg:col-span-2 glass-surface-regular rounded-2xl border border-white/80 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-ink-900 font-bold text-sm">
              <FileSpreadsheet className="w-4 h-4 text-rose-600" />
              <span>Step 1 · Download Sample Excel (Separate per Expense or Combined)</span>
            </div>
            <button
              onClick={handleDownloadCombinedTemplate}
              className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition shadow-xs"
            >
              <Download className="w-3.5 h-3.5" />
              All Expenses Combined
            </button>
          </div>
          <p className="text-xs text-ink-600">
            Download an individual sample Excel for a single expense head (Freight includes Provider, Container No. &amp; B/L No.; Commission includes Buyer Agent Name). Importing a single-expense sheet updates only that head without overwriting other expenses.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {EXPORT_EXPENSE_COMPONENTS.map((comp) => (
              <button
                key={comp.key}
                onClick={() => handleDownloadComponentTemplate(comp)}
                className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-white hover:bg-rose-50/70 border border-gray-200 hover:border-rose-300 text-left transition group"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-ink-800 group-hover:text-rose-800 truncate">
                    {comp.label}
                  </div>
                  <div className="text-[10px] text-ink-400 truncate">
                    {comp.hasFreightMeta
                      ? '+ Provider, Cont., B/L'
                      : comp.hasAgentMeta
                      ? '+ Buyer Agent Name'
                      : 'Invoice-wise sample'}
                  </div>
                </div>
                <Download className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              </button>
            ))}
          </div>
        </div>

        {/* Step 2: Upload Workbook */}
        <div className="glass-surface-regular rounded-2xl border border-white/80 p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-ink-900 font-bold text-sm">
              <Upload className="w-4 h-4 text-emerald-600" />
              <span>Step 2 · Upload Excel / CSV</span>
            </div>
            <p className="text-xs text-ink-600">
              Upload either a single-expense sample Excel or the combined workbook. Detected columns are previewed and matched by Invoice No.
            </p>
          </div>
          <label className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition shadow-xs">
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
              Preview ({parsedRows.length} rows · {matchedCount} matched) · Columns:{' '}
              <span className="text-rose-700">{detectedColumns.join(', ')}</span>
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
                  {parsedRows.some((r) => r.freight !== undefined) && (
                    <>
                      <th className="p-2.5 text-right">Freight</th>
                      <th className="p-2.5 text-left">Provider / Cont. / B/L</th>
                    </>
                  )}
                  {parsedRows.some((r) => r.commissionBuyerAgent !== undefined) && (
                    <>
                      <th className="p-2.5 text-right">Comm. (Agent)</th>
                      <th className="p-2.5 text-left">Buyer Agent</th>
                    </>
                  )}
                  <th className="p-2.5 text-right">Imported Total</th>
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
                    {parsedRows.some((x) => x.freight !== undefined) && (
                      <>
                        <td className="p-2.5 text-right">{formatINR(r.freight || 0)}</td>
                        <td className="p-2.5 text-ink-600">
                          {[r.freightProvider, r.freightContainerNo, r.freightBlNo].filter(Boolean).join(' · ') || '—'}
                        </td>
                      </>
                    )}
                    {parsedRows.some((x) => x.commissionBuyerAgent !== undefined) && (
                      <>
                        <td className="p-2.5 text-right">{formatINR(r.commissionBuyerAgent || 0)}</td>
                        <td className="p-2.5 text-ink-600">{r.buyerAgentName || '—'}</td>
                      </>
                    )}
                    <td className="p-2.5 text-right font-bold">{formatINR(r.rowImportTotal)}</td>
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
