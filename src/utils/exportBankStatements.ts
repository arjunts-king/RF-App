import * as XLSX from 'xlsx';
import {
  AccountWiseLedgerResult,
  BankAccount,
  BankAccountLedgerResult,
  BankTransaction,
  BusinessSettings,
  TransactionHead,
  TransactionHeadLedgerResult,
} from '../types';

function fmtINR(val: number): string {
  return `₹${(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function openPrintWindow(title: string, htmlBody: string, business?: BusinessSettings) {
  const win = window.open('', '_blank', 'width=1050,height=800');
  if (!win) {
    window.print();
    return;
  }
  const companyName = business?.businessName || 'Coastal Marine Exports';
  const gstin = business?.gstin ? `GSTIN: ${business.gstin}` : '';
  const address = business?.address || '';

  win.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 24px; font-size: 12px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #e11d48; padding-bottom: 12px; margin-bottom: 16px; }
    .company { font-size: 18px; font-weight: 800; color: #0f172a; }
    .meta { font-size: 11px; color: #475569; margin-top: 2px; }
    .doc-title { text-align: right; }
    .doc-title h1 { margin: 0; font-size: 16px; font-weight: 800; color: #e11d48; text-transform: uppercase; }
    .doc-title p { margin: 2px 0 0; font-size: 11px; color: #64748b; }
    .summary-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
    .summary-card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
    .summary-card .label { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 700; }
    .summary-card .val { font-size: 14px; font-weight: 800; color: #0f172a; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th { background: #f1f5f9; color: #334155; font-size: 10px; text-transform: uppercase; text-align: left; padding: 7px 8px; border-bottom: 1.5px solid #cbd5e1; }
    td { padding: 6px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .out { color: #be123c; font-weight: 600; }
    .in { color: #047857; font-weight: 600; }
    .tfoot-row td { background: #f8fafc; font-weight: 800; border-top: 2px solid #94a3b8; }
    .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 700; background: #f1f5f9; }
    @media print {
      body { margin: 10mm; }
      .no-print { display: none; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="company">${companyName}</div>
      <div class="meta">${address} ${gstin ? `· ${gstin}` : ''}</div>
    </div>
    <div class="doc-title">
      <h1>${title}</h1>
      <p>Generated on ${new Date().toLocaleString('en-IN')}</p>
    </div>
  </div>
  ${htmlBody}
  <script>
    window.onload = function() { setTimeout(function() { window.print(); }, 250); };
  </script>
</body>
</html>`);
  win.document.close();
}

export function exportBankAccountLedgerExcel(
  ledgers: BankAccountLedgerResult[],
  _periodLabel: string
) {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  for (const l of ledgers) {
    const baseName = (l.account.code || l.account.name || 'Account').replace(/[\\/?*[\]:]/g, '').slice(0, 26);
    let sheetName = baseName || 'Account';
    let idx = 1;
    while (usedNames.has(sheetName)) {
      sheetName = `${baseName.slice(0, 22)}_${idx++}`;
    }
    usedNames.add(sheetName);

    const rows: any[][] = [
      ['Total', '', '', l.totalOut, l.totalIn],
      [`${l.account.name} ${l.account.accountNumber || l.account.code}`],
      ['Date', 'Transaction Head Account', 'Account', 'Dr', 'Cr'],
    ];

    for (const r of l.rows) {
      const headOrAccount =
        r.transaction.headId || r.transaction.type === 'Transfer'
          ? r.headName
          : r.partyDisplay !== '—'
          ? r.partyDisplay
          : r.headName;
      rows.push([
        r.date,
        headOrAccount,
        r.narration,
        r.moneyOut || '',
        r.moneyIn || '',
      ]);
    }

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [
      { wch: 12 }, { wch: 24 }, { wch: 30 }, { wch: 14 }, { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  }

  XLSX.writeFile(wb, `Bank_Account_Ledger_${new Date().toISOString().split('T')[0]}.xlsx`);
}

export function printBankAccountLedgerPDF(
  ledgers: BankAccountLedgerResult[],
  periodLabel: string,
  business?: BusinessSettings
) {
  const sections = ledgers
    .map((l) => {
      const rowsHtml = l.rows
        .map((r) => {
          const headOrAccount =
            r.transaction.headId || r.transaction.type === 'Transfer'
              ? r.headName
              : r.partyDisplay !== '—'
              ? r.partyDisplay
              : r.headName;
          return `
        <tr>
          <td>${r.date}</td>
          <td>${headOrAccount}</td>
          <td>${r.narration}</td>
          <td class="num out">${r.moneyOut > 0 ? r.moneyOut.toLocaleString('en-IN') : ''}</td>
          <td class="num in">${r.moneyIn > 0 ? r.moneyIn.toLocaleString('en-IN') : ''}</td>
        </tr>`;
        })
        .join('');

      return `
      <div style="margin-bottom: 28px; page-break-inside: avoid;">
        <h2 style="margin: 0 0 6px; font-size: 14px;">${l.account.name} ${l.account.accountNumber || l.account.code}</h2>
        <div style="font-size: 11px; color: #64748b; margin-bottom: 8px;">Period: ${periodLabel} · Opening: ${fmtINR(l.openingBalance)} · Closing: ${fmtINR(l.closingBalance)}</div>
        <table>
          <thead>
            <tr>
              <th>Date</th><th>Transaction Head Account</th><th>Account</th><th class="num">Dr</th><th class="num">Cr</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="5" style="text-align:center;color:#64748b;">No transactions in selected period</td></tr>'}
            <tr class="tfoot-row">
              <td colspan="3">Total</td>
              <td class="num out">${l.totalOut.toLocaleString('en-IN')}</td>
              <td class="num in">${l.totalIn.toLocaleString('en-IN')}</td>
            </tr>
          </tbody>
        </table>
      </div>`;
    })
    .join('');

  openPrintWindow('Bank Account Ledger (Bank Book)', sections, business);
}

export function exportTransactionHeadLedgerExcel(
  ledger: TransactionHeadLedgerResult,
  title: string,
  periodLabel: string
) {
  const wb = XLSX.utils.book_new();
  const rows: any[][] = [
    ['Total', '', '', ledger.totalPayments, ledger.totalReceipts],
    [`${title} (${periodLabel})`],
    ['Date', 'Bank Account', 'Account', 'Dr', 'Cr'],
  ];

  for (const r of ledger.rows) {
    rows.push([
      r.date,
      r.bankAccountName,
      r.partyDisplay !== '—' ? r.partyDisplay : r.narration,
      r.paymentAmount || '',
      r.receiptAmount || '',
    ]);
  }

  const ws1 = XLSX.utils.aoa_to_sheet(rows);
  ws1['!cols'] = [{ wch: 12 }, { wch: 24 }, { wch: 30 }, { wch: 14 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, ws1, 'Head Ledger');

  const subRows: any[][] = [
    ['Monthly Subtotals'],
    ['Month', 'Count', 'Payments (₹)', 'Receipts (₹)', 'Net (₹)'],
    ...ledger.monthlySubtotals.map((m) => [m.month, m.count, m.payments, m.receipts, m.net]),
    [],
    ['Bank Account Subtotals'],
    ['Bank Account', 'Count', 'Payments (₹)', 'Receipts (₹)', 'Net (₹)'],
    ...ledger.accountSubtotals.map((a) => [a.bankAccountName, a.count, a.payments, a.receipts, a.net]),
  ];
  const ws2 = XLSX.utils.aoa_to_sheet(subRows);
  XLSX.utils.book_append_sheet(wb, ws2, 'Subtotals');

  XLSX.writeFile(wb, `Transaction_Head_Ledger_${new Date().toISOString().split('T')[0]}.xlsx`);
}

export function printTransactionHeadLedgerPDF(
  ledger: TransactionHeadLedgerResult,
  title: string,
  periodLabel: string,
  business?: BusinessSettings
) {
  const rowsHtml = ledger.rows
    .map(
      (r) => `
    <tr>
      <td>${r.date}</td>
      <td>${r.bankAccountName}</td>
      <td>${r.partyDisplay !== '—' ? r.partyDisplay : r.narration}</td>
      <td class="num out">${r.paymentAmount > 0 ? r.paymentAmount.toLocaleString('en-IN') : ''}</td>
      <td class="num in">${r.receiptAmount > 0 ? r.receiptAmount.toLocaleString('en-IN') : ''}</td>
    </tr>`
    )
    .join('');

  const html = `
    <div style="margin-bottom: 12px; font-size: 13px;"><strong>${title}</strong> · Period: ${periodLabel}</div>
    <table>
      <thead>
        <tr>
          <th>Date</th><th>Bank Account</th><th>Account</th><th class="num">Dr</th><th class="num">Cr</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml || '<tr><td colspan="5" style="text-align:center;color:#64748b;">No transactions found</td></tr>'}
        <tr class="tfoot-row">
          <td colspan="3">Total</td>
          <td class="num out">${ledger.totalPayments.toLocaleString('en-IN')}</td>
          <td class="num in">${ledger.totalReceipts.toLocaleString('en-IN')}</td>
        </tr>
      </tbody>
    </table>`;

  openPrintWindow('Transaction Head Ledger', html, business);
}

export function exportTransactionRegisterExcel(
  transactions: BankTransaction[],
  accountsMap: Map<string, BankAccount>,
  headsMap: Map<string, TransactionHead>
) {
  const wb = XLSX.utils.book_new();
  const rows: any[][] = [
    ['Transaction Register (Day Book)'],
    [`Exported: ${new Date().toLocaleString('en-IN')}`],
    [],
    ['Txn ID', 'Date', 'Type', 'Bank Account', 'To Account', 'Transaction Head', 'Mode', 'Reference', 'Party', 'Narration', 'Amount (₹)', 'Source', 'Reconciled', 'Status'],
  ];
  for (const t of transactions) {
    const acc = accountsMap.get(t.bankAccountId);
    const toAcc = t.toAccountId ? accountsMap.get(t.toAccountId) : undefined;
    const head = t.headId ? headsMap.get(t.headId) : undefined;
    rows.push([
      t.transactionNo,
      t.date,
      t.type,
      acc ? `${acc.name} (${acc.code})` : t.bankAccountId,
      toAcc ? `${toAcc.name} (${toAcc.code})` : '',
      head ? head.name : t.type === 'Transfer' ? 'Internal Transfer' : '',
      t.paymentMode,
      t.reference || '',
      t.partyName || '',
      t.narration,
      t.amount,
      t.sourceTag,
      t.reconciled ? 'Yes' : 'No',
      t.status,
    ]);
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Day Book');
  XLSX.writeFile(wb, `Transaction_Register_${new Date().toISOString().split('T')[0]}.xlsx`);
}

export function printTransactionVoucherPDF(
  txn: BankTransaction,
  accountsMap: Map<string, BankAccount>,
  headsMap: Map<string, TransactionHead>,
  business?: BusinessSettings
) {
  const acc = accountsMap.get(txn.bankAccountId);
  const toAcc = txn.toAccountId ? accountsMap.get(txn.toAccountId) : undefined;
  const head = txn.headId ? headsMap.get(txn.headId) : undefined;

  const resolveEntryLabel = (entityType: string, refId: string) => {
    if (entityType === 'BankAccount') {
      const a = accountsMap.get(refId);
      return a ? `${a.name} (${a.code})` : refId;
    }
    const h = headsMap.get(refId);
    return h ? `${h.name} (${h.group})` : refId;
  };

  const entryRows = txn.ledgerEntries
    .map(
      (e) => `
      <tr>
        <td>${e.side}</td>
        <td>${e.entityType === 'BankAccount' ? 'Bank / Cash Account' : 'Transaction Head'}</td>
        <td>${resolveEntryLabel(e.entityType, e.refId)}</td>
        <td class="num">${e.side === 'Debit' ? fmtINR(e.amount) : '—'}</td>
        <td class="num">${e.side === 'Credit' ? fmtINR(e.amount) : '—'}</td>
      </tr>`
    )
    .join('');

  const html = `
    <div class="summary-grid">
      <div class="summary-card"><div class="label">Voucher No</div><div class="val">${txn.transactionNo}</div></div>
      <div class="summary-card"><div class="label">Date</div><div class="val">${txn.date}</div></div>
      <div class="summary-card"><div class="label">Type / Mode</div><div class="val">${txn.type} · ${txn.paymentMode}</div></div>
      <div class="summary-card"><div class="label">Amount</div><div class="val">${fmtINR(txn.amount)}</div></div>
    </div>
    <table style="margin-bottom: 16px;">
      <tbody>
        <tr><td><strong>Bank Account</strong></td><td>${acc ? `${acc.name} (${acc.code})` : txn.bankAccountId}</td><td><strong>Reference</strong></td><td>${txn.reference || '—'}</td></tr>
        <tr><td><strong>${txn.type === 'Transfer' ? 'To Account' : 'Transaction Head'}</strong></td><td>${txn.type === 'Transfer' ? (toAcc ? `${toAcc.name} (${toAcc.code})` : '—') : (head?.name || '—')}</td><td><strong>Party</strong></td><td>${txn.partyName || '—'}</td></tr>
        <tr><td><strong>Narration</strong></td><td colspan="3">${txn.narration}</td></tr>
        <tr><td><strong>Source / Status</strong></td><td>${txn.sourceTag} · ${txn.status}</td><td><strong>Reconciled</strong></td><td>${txn.reconciled ? `Yes (${txn.clearedDate || txn.reconciledAt?.slice(0, 10) || ''})` : 'Unreconciled'}</td></tr>
      </tbody>
    </table>
    <h3 style="font-size: 13px; margin-bottom: 6px;">Double-Entry Ledger Posting</h3>
    <table>
      <thead><tr><th>Side</th><th>Ledger Type</th><th>Account / Head</th><th class="num">Debit (₹)</th><th class="num">Credit (₹)</th></tr></thead>
      <tbody>${entryRows}</tbody>
    </table>`;

  openPrintWindow(`Transaction Voucher — ${txn.transactionNo}`, html, business);
}

export function exportAccountWiseLedgerExcel(
  ledgers: AccountWiseLedgerResult[],
  _periodLabel: string
) {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  for (const l of ledgers) {
    const baseName = (l.account.code || l.account.name || 'Account').replace(/[\\/?*[\]:]/g, '').slice(0, 26);
    let sheetName = baseName || 'Account';
    let idx = 1;
    while (usedNames.has(sheetName)) {
      sheetName = `${baseName.slice(0, 22)}_${idx++}`;
    }
    usedNames.add(sheetName);

    const rows: any[][] = [
      ['Total', '', '', l.totalDebit, l.totalCredit],
      [`${l.account.name} (${l.account.code}) — ${l.account.category}`],
      ['Date', 'Bank Account', 'Account', 'Dr', 'Cr'],
    ];

    for (const r of l.rows) {
      rows.push([
        r.date,
        r.bankAccountName,
        r.narration,
        r.debitAmount || '',
        r.creditAmount || '',
      ]);
    }

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{ wch: 12 }, { wch: 24 }, { wch: 30 }, { wch: 14 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  }

  XLSX.writeFile(wb, `Account_Wise_Ledger_${new Date().toISOString().split('T')[0]}.xlsx`);
}

export function printAccountWiseLedgerPDF(
  ledgers: AccountWiseLedgerResult[],
  periodLabel: string,
  business?: BusinessSettings
) {
  const sections = ledgers
    .map((l) => {
      const rowsHtml = l.rows
        .map(
          (r) => `
        <tr>
          <td>${r.date}</td>
          <td>${r.bankAccountName}</td>
          <td>${r.narration}</td>
          <td class="num out">${r.debitAmount > 0 ? r.debitAmount.toLocaleString('en-IN') : ''}</td>
          <td class="num in">${r.creditAmount > 0 ? r.creditAmount.toLocaleString('en-IN') : ''}</td>
        </tr>`
        )
        .join('');

      return `
      <div style="margin-bottom: 28px; page-break-inside: avoid;">
        <h2 style="margin: 0 0 6px; font-size: 14px;">${l.account.name} (${l.account.code}) — ${l.account.category}</h2>
        <div style="font-size: 11px; color: #64748b; margin-bottom: 8px;">Period: ${periodLabel} · Opening: ${fmtINR(l.openingBalance)} · Closing: ${fmtINR(l.closingBalance)}</div>
        <table>
          <thead>
            <tr>
              <th>Date</th><th>Bank Account</th><th>Account</th><th class="num">Dr</th><th class="num">Cr</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="5" style="text-align:center;color:#64748b;">No transactions in selected period</td></tr>'}
            <tr class="tfoot-row">
              <td colspan="3">Total</td>
              <td class="num out">${l.totalDebit.toLocaleString('en-IN')}</td>
              <td class="num in">${l.totalCredit.toLocaleString('en-IN')}</td>
            </tr>
          </tbody>
        </table>
      </div>`;
    })
    .join('');

  openPrintWindow('Account Wise Ledger', sections, business);
}
