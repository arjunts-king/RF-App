import JSZip from 'jszip';
import type { BusinessSettings } from '../types/index.ts';
import { SAMPLE_DOCX_TEMPLATE_BASE64 } from './sampleDocxTemplateBase64.ts';
import { formatDDMMYYYY } from './exportWordInvoice.ts';

export interface ProductPurchaseSummaryRow {
  productName: string;
  speciesHeadName?: string;
  lotsCount: number;
  boxesCount?: number;
  totalQtyKg: number;
  totalPurchaseValue: number;
}

function escapeXml(str: unknown): string {
  if (str === undefined || str === null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function randId(): string {
  return Math.floor(Math.random() * 0xffffff + 0x100000).toString(16).toUpperCase();
}

function formatINRNum(num: number): string {
  return '₹' + Number(num || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatKgNum(num: number): string {
  return Number(num || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Kg';
}

function buildCell(
  widthDxa: number,
  bgHex: string,
  text: string,
  opts: { bold?: boolean; align?: 'left' | 'right' | 'center'; colorHex?: string; sizeHalfPt?: number } = {}
): string {
  const { bold = false, align = 'left', colorHex = '0F172A', sizeHalfPt = 18 } = opts;
  return `
    <w:tc>
      <w:tcPr>
        <w:tcW w:w="${widthDxa}" w:type="dxa"/>
        <w:shd w:val="clear" w:color="auto" w:fill="${bgHex}"/>
        <w:vAlign w:val="center"/>
      </w:tcPr>
      <w:p w14:paraId="${randId()}" w14:textId="77777777" w:rsidR="00687369">
        <w:pPr>
          <w:spacing w:before="40" w:after="40"/>
          <w:jc w:val="${align}"/>
          <w:rPr>
            ${bold ? '<w:b/>' : ''}
            <w:color w:val="${colorHex}"/>
            <w:sz w:val="${sizeHalfPt}"/>
            <w:szCs w:val="${sizeHalfPt}"/>
          </w:rPr>
        </w:pPr>
        <w:r>
          <w:rPr>
            ${bold ? '<w:b/>' : ''}
            <w:color w:val="${colorHex}"/>
            <w:sz w:val="${sizeHalfPt}"/>
            <w:szCs w:val="${sizeHalfPt}"/>
          </w:rPr>
          <w:t xml:space="preserve">${escapeXml(text)}</w:t>
        </w:r>
      </w:p>
    </w:tc>
  `;
}

export async function exportProductPurchaseSummaryToWord(params: {
  rows: ProductPurchaseSummaryRow[];
  totalQtyKg: number;
  totalPurchaseValue: number;
  businessSettings?: BusinessSettings;
  filterSummary?: string;
}): Promise<void> {
  const { rows, totalQtyKg, totalPurchaseValue, businessSettings, filterSummary } = params;
  const companyName = businessSettings?.businessName || 'Seafood Purchase & Export';
  const todayStr = formatDDMMYYYY(new Date().toISOString().split('T')[0]);
  const W = [4200, 2300, 2526];

  const headerCells = [
    buildCell(W[0], '0F172A', 'Product', { bold: true, colorHex: 'FFFFFF', sizeHalfPt: 18 }),
    buildCell(W[1], '0F172A', 'Qty (Kg)', { bold: true, align: 'right', colorHex: 'FFFFFF', sizeHalfPt: 18 }),
    buildCell(W[2], '0F172A', 'Purchase Value (₹)', { bold: true, align: 'right', colorHex: 'FFFFFF', sizeHalfPt: 18 }),
  ].join('');

  const totalsRow = `
    <w:tr w:rsidR="00687369">
      ${buildCell(W[0], 'F1F5F9', `TOTALS (${rows.length} Products)`, { bold: true, colorHex: '0F172A', sizeHalfPt: 18 })}
      ${buildCell(W[1], 'F1F5F9', formatKgNum(totalQtyKg), { bold: true, align: 'right', colorHex: '0369A1', sizeHalfPt: 18 })}
      ${buildCell(W[2], 'FFF1F2', formatINRNum(totalPurchaseValue), { bold: true, align: 'right', colorHex: '9F1239', sizeHalfPt: 18 })}
    </w:tr>
  `;

  const dataRows = rows
    .map((r, idx) => {
      const bg = idx % 2 === 0 ? 'FFFFFF' : 'F8FAFC';
      const isDeepsea = r.productName.toLowerCase().includes('deepsea');
      const qtyText =
        isDeepsea && r.boxesCount && r.boxesCount > 0
          ? `${formatKgNum(r.totalQtyKg)} (${r.boxesCount.toLocaleString('en-IN')} Boxes)`
          : formatKgNum(r.totalQtyKg);
      return `
        <w:tr w:rsidR="00687369">
          ${buildCell(W[0], bg, r.productName, { bold: true, colorHex: '0F172A', sizeHalfPt: 17 })}
          ${buildCell(W[1], bg, qtyText, { align: 'right', colorHex: '0F172A', sizeHalfPt: 17 })}
          ${buildCell(W[2], bg, formatINRNum(r.totalPurchaseValue), { bold: true, align: 'right', colorHex: '0F172A', sizeHalfPt: 17 })}
        </w:tr>
      `;
    })
    .join('');

  const tableXml = `
  <w:tbl>
    <w:tblPr>
      <w:tblW w:w="9026" w:type="dxa"/>
      <w:jc w:val="center"/>
      <w:tblBorders>
        <w:top w:val="single" w:sz="8" w:space="0" w:color="0F172A"/>
        <w:left w:val="single" w:sz="8" w:space="0" w:color="0F172A"/>
        <w:bottom w:val="single" w:sz="8" w:space="0" w:color="0F172A"/>
        <w:right w:val="single" w:sz="8" w:space="0" w:color="0F172A"/>
        <w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
        <w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
      </w:tblBorders>
      <w:tblCellMar>
        <w:top w:w="80" w:type="dxa"/>
        <w:bottom w:w="80" w:type="dxa"/>
        <w:left w:w="100" w:type="dxa"/>
        <w:right w:w="100" w:type="dxa"/>
      </w:tblCellMar>
    </w:tblPr>
    <w:tr w:rsidR="00687369">
      <w:tc>
        <w:tcPr>
          <w:tcW w:w="9026" w:type="dxa"/><w:gridSpan w:val="3"/>
          <w:shd w:val="clear" w:color="auto" w:fill="0369A1"/>
        </w:tcPr>
        <w:p w14:paraId="${randId()}" w14:textId="77777777" w:rsidR="00687369">
          <w:pPr><w:jc w:val="center"/><w:rPr><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:pPr>
          <w:r><w:rPr><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr><w:t>${escapeXml(companyName.toUpperCase())}</w:t></w:r>
        </w:p>
        <w:p w14:paraId="${randId()}" w14:textId="77777777" w:rsidR="00687369">
          <w:pPr><w:jc w:val="center"/><w:rPr><w:color w:val="E0F2FE"/><w:sz w:val="17"/><w:szCs w:val="17"/></w:rPr></w:pPr>
          <w:r><w:rPr><w:color w:val="E0F2FE"/><w:sz w:val="17"/><w:szCs w:val="17"/></w:rPr><w:t>PRODUCT-WISE PURCHASE SUMMARY (${escapeXml(filterSummary || 'All Purchases')} · Generated: ${todayStr})</w:t></w:r>
        </w:p>
      </w:tc>
    </w:tr>
    <w:tr w:rsidR="00687369">
      <w:trPr><w:tblHeader/></w:trPr>
      ${headerCells}
    </w:tr>
    ${totalsRow}
    ${dataRows}
  </w:tbl>
  `;

  const zip = await JSZip.loadAsync(SAMPLE_DOCX_TEMPLATE_BASE64, { base64: true });
  const origXml = await zip.file('word/document.xml')?.async('string');
  if (!origXml) throw new Error('Invalid Word template: word/document.xml not found.');

  const firstTable = origXml.indexOf('<w:tbl');
  const lastTable = origXml.lastIndexOf('</w:tbl>') + 8;
  if (firstTable === -1 || lastTable <= firstTable) {
    throw new Error('Unable to locate table boundaries in Word template.');
  }

  const newXml = origXml.substring(0, firstTable) + tableXml + origXml.substring(lastTable);
  zip.file('word/document.xml', newXml);
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Product_Purchase_Summary_${new Date().toISOString().split('T')[0]}.docx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
