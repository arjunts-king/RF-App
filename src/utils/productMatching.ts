import type { SalesInvoice, Species, SpeciesHead } from '../types/index.ts';
import { inferSpeciesHeadFromName } from '../data/speciesHeadsData.ts';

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

/**
 * Strips trailing size/count tokens from a raw invoice line description to produce a clean product name.
 */
function cleanExportProductName(desc: string): string {
  return String(desc || '')
    .trim()
    .replace(/\s*\b(?:u\/\d+|\d+\s*\/\s*\d+(?:\s*up)?|\d+\s*up)\b\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim() || String(desc || '').trim();
}

/**
 * Analyses all commercial Species and SalesInvoices, ensuring:
 * 1. Every Species (especially custom/imported Ribbonfish products) is linked to its matching SpeciesHead.
 * 2. Every SalesInvoice line item whose description/HS code identifies a SpeciesHead (e.g. Ribbonfish / 03038930)
 *    is connected to a Species under that SpeciesHead (relinking mis-linked/unlinked lines and registering
 *    missing export products under that SpeciesHead).
 */
export function syncSalesProductsAndInvoicesWithSpeciesHeads(
  salesInvoices: SalesInvoice[],
  speciesList: Species[],
  speciesHeads: SpeciesHead[]
): {
  species: Species[];
  salesInvoices: SalesInvoice[];
  syncedProductsCount: number;
  relinkedLinesCount: number;
} {
  const headById = new Map(speciesHeads.map((h) => [h.id, h]));
  const headByName = new Map(speciesHeads.map((h) => [h.name.trim().toLowerCase(), h]));

  const resolveTargetHead = (
    nameOrDesc: string,
    hsCode?: string
  ): { speciesHeadId: string; speciesHeadName: string; scientificName?: string } | null => {
    const inferred = inferSpeciesHeadFromName(nameOrDesc, hsCode);
    if (!inferred) return null;
    const matchedHead =
      headById.get(inferred.speciesHeadId) ||
      headByName.get(inferred.speciesHeadName.trim().toLowerCase());
    return {
      speciesHeadId: matchedHead?.id || inferred.speciesHeadId,
      speciesHeadName: matchedHead?.name || inferred.speciesHeadName,
      scientificName: matchedHead?.scientificName
    };
  };

  let syncedProductsCount = 0;
  const workingSpecies: Species[] = (speciesList || []).map((sp) => {
    const existingHead = sp.speciesHeadId ? headById.get(sp.speciesHeadId) : undefined;
    if (existingHead) {
      if (sp.speciesHeadName !== existingHead.name) {
        syncedProductsCount++;
        return { ...sp, speciesHeadName: existingHead.name };
      }
      return sp;
    }

    const headByNameMatch = sp.speciesHeadName
      ? headByName.get(sp.speciesHeadName.trim().toLowerCase())
      : undefined;
    if (headByNameMatch) {
      syncedProductsCount++;
      return {
        ...sp,
        speciesHeadId: headByNameMatch.id,
        speciesHeadName: headByNameMatch.name
      };
    }

    const inferred = resolveTargetHead(`${sp.name || ''} ${sp.rawSpeciesName || ''}`, sp.hsCode);
    if (inferred) {
      syncedProductsCount++;
      return {
        ...sp,
        speciesHeadId: inferred.speciesHeadId,
        speciesHeadName: inferred.speciesHeadName
      };
    }
    return sp;
  });

  const speciesById = new Map(workingSpecies.map((s) => [s.id, s]));
  const speciesByCollapsedName = new Map<string, Species>();
  for (const sp of workingSpecies) {
    const collapsed = normalizeProductBaseName(sp.name).replace(/\s+/g, '');
    if (collapsed && !speciesByCollapsedName.has(collapsed)) {
      speciesByCollapsedName.set(collapsed, sp);
    }
  }

  let relinkedLinesCount = 0;
  const updatedInvoices = (salesInvoices || []).map((inv) => {
    if (!Array.isArray(inv.lineItems) || inv.lineItems.length === 0) return inv;

    let invChanged = false;
    const nextLines = inv.lineItems.map((line) => {
      const desc = String(line.productDescription || '').trim();
      const currentSp = line.speciesId ? speciesById.get(line.speciesId) : undefined;
      const inferredLineHead = resolveTargetHead(desc, line.hsCode);

      // Keep line if it already points to a valid species matching the inferred head (or no head mismatch)
      if (currentSp && (!inferredLineHead || currentSp.speciesHeadId === inferredLineHead.speciesHeadId)) {
        return line;
      }

      // Try matching an existing species by product description
      const bestSp = desc ? findBestMatchingSpecies(desc, workingSpecies) : undefined;
      if (bestSp && (!inferredLineHead || bestSp.speciesHeadId === inferredLineHead.speciesHeadId)) {
        if (line.speciesId !== bestSp.id) {
          invChanged = true;
          relinkedLinesCount++;
          return { ...line, speciesId: bestSp.id };
        }
        return line;
      }

      if (inferredLineHead) {
        const cleanName = cleanExportProductName(desc) || `${inferredLineHead.speciesHeadName} Export`;
        const collapsedClean = normalizeProductBaseName(cleanName).replace(/\s+/g, '');
        const collapsedMatch = collapsedClean ? speciesByCollapsedName.get(collapsedClean) : undefined;
        if (collapsedMatch && collapsedMatch.speciesHeadId === inferredLineHead.speciesHeadId) {
          if (line.speciesId !== collapsedMatch.id) {
            invChanged = true;
            relinkedLinesCount++;
            return { ...line, speciesId: collapsedMatch.id };
          }
          return line;
        }

        // Fallback: if no specific match, register this exported product under the inferred Species Head
        const slug = (normalizeProductBaseName(cleanName) || inferredLineHead.speciesHeadId)
          .replace(/\s+/g, '-')
          .slice(0, 40);
        const deterministicId = `sp-sync-${slug}`;
        let targetSp = speciesById.get(deterministicId);
        if (!targetSp) {
          targetSp = {
            id: deterministicId,
            code: `PRD-${slug.replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase() || 'EXP'}`,
            name: cleanName,
            scientificName: inferredLineHead.scientificName || '',
            category: 'Export Finish',
            hsCode: line.hsCode || (inferredLineHead.speciesHeadId === 'sh-001' ? '03038930' : ''),
            speciesHeadId: inferredLineHead.speciesHeadId,
            speciesHeadName: inferredLineHead.speciesHeadName,
            active: true
          };
          workingSpecies.push(targetSp);
          speciesById.set(targetSp.id, targetSp);
          if (collapsedClean) speciesByCollapsedName.set(collapsedClean, targetSp);
          syncedProductsCount++;
        }

        if (line.speciesId !== targetSp.id) {
          invChanged = true;
          relinkedLinesCount++;
          return { ...line, speciesId: targetSp.id };
        }
      }

      return line;
    });

    return invChanged ? { ...inv, lineItems: nextLines } : inv;
  });

  return {
    species: workingSpecies,
    salesInvoices: updatedInvoices,
    syncedProductsCount,
    relinkedLinesCount
  };
}
