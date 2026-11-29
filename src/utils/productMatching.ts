import type { SalesInvoice, Species } from '../types/index.ts';

/**
 * Strips trailing size/count tokens (e.g. "10/20", "3/6", "U/3", "200/300", "100/200 UP", "(6/10)")
 * and normalizes punctuation/whitespace for product-name matching.
 */
export function normalizeProductBaseName(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[-_]+/g, ' ')
    .replace(/\b(?:u\/\d+|\d+\s*\/\s*\d+(?:\s*up)?|\d+\s*up)\b/gi, ' ')
    .replace(/\b(?:kgs?|gr|gms?)\b/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Finds the most specific matching Species master for a line item's productDescription.
 * Prefers exact normalized base-name matches, then longest whole-phrase match.
 */
export function findBestMatchingSpecies(
  productDescription: string,
  speciesList: Species[]
): Species | undefined {
  const baseDesc = normalizeProductBaseName(productDescription);
  if (!baseDesc) return undefined;

  let exactMatch: Species | undefined;
  let longestPrefixMatch: Species | undefined;
  let longestPrefixLen = 0;

  for (const sp of speciesList) {
    const baseSp = normalizeProductBaseName(sp.name);
    if (!baseSp) continue;

    if (baseSp === baseDesc) {
      exactMatch = sp;
      break;
    }

    // Whole-word containment: e.g. line is "frozen squid b grade 10 20 extra" -> matches "frozen squid b grade"
    if (
      baseSp.length > longestPrefixLen &&
      (baseDesc.startsWith(baseSp + ' ') || baseDesc.endsWith(' ' + baseSp) || baseDesc.includes(' ' + baseSp + ' '))
    ) {
      longestPrefixMatch = sp;
      longestPrefixLen = baseSp.length;
    }
  }

  return exactMatch || longestPrefixMatch;
}

/**
 * Re-establishes relationships between SalesInvoice line items and Species master records
 * when a line item has a missing/invalid speciesId or was mis-linked to a generic/wrong species
 * despite its productDescription clearly matching a specific Species master.
 */
export function relinkSalesInvoiceLineSpecies(
  salesInvoices: SalesInvoice[],
  speciesList: Species[]
): { salesInvoices: SalesInvoice[]; relinkedCount: number } {
  if (!Array.isArray(salesInvoices) || salesInvoices.length === 0 || !Array.isArray(speciesList) || speciesList.length === 0) {
    return { salesInvoices: salesInvoices || [], relinkedCount: 0 };
  }

  const speciesById = new Map(speciesList.map((s) => [s.id, s]));
  let relinkedCount = 0;

  const updated = salesInvoices.map((inv) => {
    if (!Array.isArray(inv.lineItems) || inv.lineItems.length === 0) return inv;

    let invChanged = false;
    const nextLines = inv.lineItems.map((line) => {
      const desc = String(line.productDescription || '').trim();
      if (!desc) return line;

      const currentSp = line.speciesId ? speciesById.get(line.speciesId) : undefined;
      const bestSp = findBestMatchingSpecies(desc, speciesList);
      if (!bestSp) return line;

      if (!currentSp) {
        invChanged = true;
        relinkedCount++;
        return { ...line, speciesId: bestSp.id };
      }

      if (currentSp.id !== bestSp.id) {
        const baseDesc = normalizeProductBaseName(desc);
        const descTokens = new Set(baseDesc.split(' ').filter(Boolean));
        const currentBase = normalizeProductBaseName(currentSp.name);
        const bestBase = normalizeProductBaseName(bestSp.name);
        const currentOverlap = currentBase.split(' ').filter((t) => descTokens.has(t)).length;
        const bestOverlap = bestBase.split(' ').filter((t) => descTokens.has(t)).length;

        // Only re-link an existing speciesId if bestSp has strictly better token match with the description
        if (bestOverlap > currentOverlap || (bestOverlap === currentOverlap && bestBase.length > currentBase.length)) {
          invChanged = true;
          relinkedCount++;
          return { ...line, speciesId: bestSp.id };
        }
      }

      return line;
    });

    return invChanged ? { ...inv, lineItems: nextLines } : inv;
  });

  return { salesInvoices: updated, relinkedCount };
}
