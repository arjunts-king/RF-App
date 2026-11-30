import type { AuditLog, SalesInvoice, Species, SpeciesHead } from '../types/index.ts';
import { inferSpeciesHeadFromName } from '../data/speciesHeadsData.ts';

/**
 * Strips trailing size/count tokens (e.g. "10/20", "3/6", "U/3", "200/300", "100/200-S", "100/200 UP", "(6/10)")
 * and normalizes punctuation/whitespace for product-name matching.
 */
export function normalizeProductBaseName(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(?:u\/\d+|\d+\s*\/\s*\d+(?:\s*[-_]?\s*(?:up|[a-z]))?|\d+\s*up)\b/gi, ' ')
    .replace(/[-_]+/g, ' ')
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

function getProductDedupeKey(name: string): string {
  let base = normalizeProductBaseName(name);
  if (!base) return '';
  // Normalize "frozen leather jacket fish" / "leather jacket" variants to canonical "frozen leather jacket"
  if (base.includes('leather jacket') || base.includes('leatherjacket')) {
    return 'frozen leather jacket';
  }
  return base;
}

/**
 * Deduplicates commercial Sales Product Master entries (e.g. duplicate "Frozen Leather Jacket" variants),
 * keeping canonical VERIFIED_SPECIES originals first, repairing any conflicting Species Head assignments,
 * and remapping SalesInvoice lineItem.speciesId references from removed duplicates to the kept original.
 */
export function deduplicateSalesProductsWithInvoices(
  speciesList: Species[],
  salesInvoices: SalesInvoice[],
  verifiedSpecies: Species[] = []
): {
  species: Species[];
  salesInvoices: SalesInvoice[];
  removedCount: number;
  remappedLinesCount: number;
  repairedHeadsCount: number;
} {
  if (!Array.isArray(speciesList) || speciesList.length === 0) {
    return { species: [], salesInvoices: salesInvoices || [], removedCount: 0, remappedLinesCount: 0, repairedHeadsCount: 0 };
  }

  const verifiedIds = new Set(verifiedSpecies.map((v) => v.id));
  const canonicalByKey = new Map<string, Species>();
  const kept: Species[] = [];
  const remapId = new Map<string, string>();
  let removedCount = 0;
  let repairedHeadsCount = 0;

  // Process canonical verified species first so they always win as the original
  const ordered = [
    ...speciesList.filter((s) => verifiedIds.has(s.id)),
    ...speciesList.filter((s) => !verifiedIds.has(s.id))
  ];

  for (const sp of ordered) {
    const key = getProductDedupeKey(sp.name);
    if (!key) {
      kept.push(sp);
      continue;
    }

    const existing = canonicalByKey.get(key);
    if (existing) {
      if (sp.id !== existing.id) {
        remapId.set(sp.id, existing.id);
        removedCount++;
      }
      continue;
    }

    // Repair conflicting canonical Species Head if needed (e.g. Leather Jacket assigned to Ribbonfish)
    const inferred = inferSpeciesHeadFromName(`${sp.name || ''} ${sp.rawSpeciesName || ''}`, sp.hsCode);
    let finalSp = sp;
    if (inferred && sp.speciesHeadId && sp.speciesHeadId !== inferred.speciesHeadId) {
      finalSp = {
        ...sp,
        speciesHeadId: inferred.speciesHeadId,
        speciesHeadName: inferred.speciesHeadName
      };
      repairedHeadsCount++;
    } else if (inferred && !sp.speciesHeadId) {
      finalSp = {
        ...sp,
        speciesHeadId: inferred.speciesHeadId,
        speciesHeadName: inferred.speciesHeadName
      };
      repairedHeadsCount++;
    }

    canonicalByKey.set(key, finalSp);
    kept.push(finalSp);
  }

  let remappedLinesCount = 0;
  const updatedInvoices =
    remapId.size > 0 && Array.isArray(salesInvoices)
      ? salesInvoices.map((inv) => {
          if (!Array.isArray(inv.lineItems) || inv.lineItems.length === 0) return inv;
          let invChanged = false;
          const nextLines = inv.lineItems.map((line) => {
            const targetId = line.speciesId ? remapId.get(line.speciesId) : undefined;
            if (targetId && targetId !== line.speciesId) {
              invChanged = true;
              remappedLinesCount++;
              return { ...line, speciesId: targetId };
            }
            return line;
          });
          return invChanged ? { ...inv, lineItems: nextLines } : inv;
        })
      : salesInvoices || [];

  return {
    species: kept,
    salesInvoices: updatedInvoices,
    removedCount,
    remappedLinesCount,
    repairedHeadsCount
  };
}

/**
 * Shared Species Head line-item matcher used by both the Sales Module Dashboard
 * and the Performance Module Species-wise Sales Ledger so their Species Head
 * distributions are 100% in parity.
 */
export function doesSalesLineMatchSpeciesHead(
  line: SalesInvoice['lineItems'][number],
  headIds: string[],
  speciesList: Species[],
  speciesHeads: SpeciesHead[]
): boolean {
  if (headIds.length === 0) return true;

  const speciesMap = new Map(speciesList.map((s) => [s.id, s]));
  const headNameSet = new Set(
    headIds
      .map((id) => speciesHeads.find((h) => h.id === id)?.name.trim().toLowerCase())
      .filter(Boolean) as string[]
  );
  const headProducts = speciesList.filter(
    (s) =>
      (s.speciesHeadId && headIds.includes(s.speciesHeadId)) ||
      (s.speciesHeadName && headNameSet.has(s.speciesHeadName.trim().toLowerCase()))
  );
  const headProductIdSet = new Set(headProducts.map((s) => s.id));

  const sp = speciesMap.get(line.speciesId);
  const lineDesc = (line.productDescription || '').trim().toLowerCase();
  const lineBase = normalizeProductBaseName(lineDesc);
  const spBase = sp ? normalizeProductBaseName(sp.name) : '';
  const spMatchesLine =
    Boolean(spBase) &&
    (spBase === lineBase || lineBase.startsWith(spBase + ' ') || lineBase.includes(' ' + spBase + ' '));
  const bestSp = lineDesc ? findBestMatchingSpecies(lineDesc, speciesList) : undefined;

  // 1. Direct product match (respecting bestSp when line was unlinked or mis-linked)
  if (sp && spMatchesLine && headProductIdSet.has(sp.id)) return true;
  if ((!sp || !spMatchesLine) && bestSp && headProductIdSet.has(bestSp.id)) return true;
  if (sp && !lineDesc && headProductIdSet.has(sp.id)) return true;

  // 2. If sp matches the line and explicitly has a different speciesHeadId, do not cross-match
  if (sp && spMatchesLine && sp.speciesHeadId && !headIds.includes(sp.speciesHeadId)) {
    return false;
  }

  // 3. Fallback inference by description, species name, collapsed base name, or HSN
  const effectiveSp = spMatchesLine ? sp : bestSp || sp;
  const lineHs = (line.hsCode || effectiveSp?.hsCode || '').trim();
  const inferred = inferSpeciesHeadFromName(`${line.productDescription || ''} ${effectiveSp?.name || ''}`, lineHs);
  const spHeadId = effectiveSp?.speciesHeadId || inferred?.speciesHeadId;
  const spHeadName = (effectiveSp?.speciesHeadName || inferred?.speciesHeadName || '').toLowerCase();
  const spNameLower = (effectiveSp?.name || '').toLowerCase();
  const spNorm = spNameLower.replace(/[^a-z0-9]/g, '');
  const descNorm = lineDesc.replace(/[^a-z0-9]/g, '');
  const lineCollapsed = lineBase.replace(/\s+/g, '');

  if (
    !effectiveSp?.speciesHeadId &&
    lineCollapsed &&
    headProducts.some((hp) => {
      const hpCollapsed = normalizeProductBaseName(hp.name).replace(/\s+/g, '');
      return Boolean(hpCollapsed) && lineCollapsed === hpCollapsed;
    })
  ) {
    return true;
  }

  return headIds.some((selectedHeadId) => {
    const headObj = speciesHeads.find((h) => h.id === selectedHeadId);
    const headNameLower = headObj ? headObj.name.toLowerCase() : '';
    const headNorm = headNameLower.replace(/[^a-z0-9]/g, '');
    const hsRibbonfishMatch = (selectedHeadId === 'sh-001' || headNameLower.includes('ribbon')) && lineHs === '03038930';
    return (
      spHeadId === selectedHeadId ||
      hsRibbonfishMatch ||
      (spHeadName && headNameLower && spHeadName === headNameLower) ||
      (headNameLower && (lineDesc.includes(headNameLower) || spNameLower.includes(headNameLower))) ||
      (headNorm.length >= 4 && (descNorm.includes(headNorm) || spNorm.includes(headNorm)))
    );
  });
}

/**
 * Reconstructs active purchase species from audit log history (CREATE/EDIT/DELETE)
 * so accidentally purged purchase_species lists can be automatically restored.
 */
export function recoverPurchaseSpeciesFromAuditLogs(
  auditLogs: AuditLog[],
  isSalesProductFn: (sp: { id?: string; code?: string; name?: string; category?: string }) => boolean
): Species[] {
  if (!Array.isArray(auditLogs) || auditLogs.length === 0) return [];

  // Sort oldest -> newest so edits and deletes replay in chronological order
  const chronological = [...auditLogs].sort((a, b) => {
    const ta = a?.createdAt ? Date.parse(a.createdAt) : 0;
    const tb = b?.createdAt ? Date.parse(b.createdAt) : 0;
    return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
  });

  const byId = new Map<string, Species>();

  for (const log of chronological) {
    if (!log) continue;
    const entity = (log.entityName || '').trim();
    if (entity !== 'Purchase Species' && entity !== 'Species') continue;

    const ov = (log.oldValues && typeof log.oldValues === 'object' ? log.oldValues : {}) as Partial<Species>;
    const nv = (log.newValues && typeof log.newValues === 'object' ? log.newValues : {}) as Partial<Species>;

    if (log.action === 'CREATE') {
      if (nv.id && nv.name && !isSalesProductFn(nv)) {
        byId.set(nv.id, {
          ...nv,
          id: nv.id,
          code: nv.code || '',
          name: nv.name,
          rawSpeciesName: nv.rawSpeciesName || nv.name,
          category: nv.category || 'Fish',
          active: nv.active !== undefined ? nv.active : true
        } as Species);
      }
    } else if (log.action === 'EDIT') {
      const targetId = nv.id || ov.id;
      if (!targetId) continue;
      const prev = byId.get(targetId) || (ov.id ? ov : {});
      const merged = { ...prev, ...nv, id: targetId } as Partial<Species>;
      if (merged.name && !isSalesProductFn(merged)) {
        byId.set(targetId, {
          ...merged,
          id: targetId,
          code: merged.code || '',
          name: merged.name,
          rawSpeciesName: merged.rawSpeciesName || merged.name,
          category: merged.category || 'Fish',
          active: merged.active !== undefined ? merged.active : true
        } as Species);
      }
    } else if (log.action === 'DELETE') {
      const targetId = ov.id || nv.id;
      if (targetId) byId.delete(targetId);
    }
  }

  // Deduplicate by normalized name keeping the latest reconstructed entry
  const byName = new Map<string, Species>();
  for (const sp of byId.values()) {
    const key = sp.name.trim().toLowerCase();
    if (key) byName.set(key, sp);
  }
  return Array.from(byName.values());
}
