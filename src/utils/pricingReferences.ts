import {
  ActualWorkshopEstimate,
  PanelPaintRate,
  PartCatalogItem,
  PartGrade,
  RepairAction,
  WorkshopProfile,
  WorkshopRateItem,
} from "../types/claims";
import { isSameWorkshopName } from "../data/priceDatabase";

export function normalizeCanonicalPanelCode(code: string): string {
  const c = code.trim().toUpperCase();
  switch (c) {
    case "PNL-DR-FR":
    case "PNL-DR-RR":
      return "PNL-DOOR";
    case "PNL-FND":
      return "PNL-FENDER";
    case "PNL-TRK":
      return "PNL-TRUNK";
    case "PNL-SILL":
      return "PNL-SKIRT";
    case "LGT-HL-LED":
    case "LGT-HL-HAL":
      return "LGT-HL";
    case "GLS-WSH":
      return "GLS-WS";
    default:
      return c;
  }
}

export function tokenizeVehicleMakeModel(makeModel: string): string[] {
  return makeModel
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !/^(20\d{2}|19\d{2}|car|auto|vehicle)$/.test(t));
}

function getVehicleMatchScore(
  quoteMakeModel: string,
  targetTokens: string[]
): number {
  if (targetTokens.length === 0 || !quoteMakeModel) return 0;
  const hay = quoteMakeModel.toLowerCase();
  let hits = 0;
  for (const tok of targetTokens) {
    if (hay.includes(tok)) hits += 1;
  }
  return hits;
}

function isSubAccessoryItem(itemNameEn: string): boolean {
  return /\b(bracket|clip|retainer|lining|garnish|emblem|logo|screw|rivet|fastener|sensor|bezel|washer|bolt|nut)\b/i.test(
    itemNameEn
  );
}

export interface ActualPanelBenchmark {
  panelCode: string;
  action: RepairAction;
  sampleCount: number;
  avgPartMMK: number;
  avgLaborMMK: number;
  avgPaintMatMMK: number;
  avgTotalMMK: number;
  minTotalMMK: number;
  maxTotalMMK: number;
  matchedGradeCount: number;
  matchedVehicleCount: number;
}

export interface WorkshopPanelBenchmark {
  panelCode: string;
  workshopCount: number;
  avgPartMMK: number;
  avgLaborMMK: number;
  avgPaintMatMMK: number;
  avgTotalMMK: number;
}

export function matchWorkshopRateItem(
  workshop: WorkshopProfile | null,
  partCode: string,
  itemNameEn: string
): WorkshopRateItem | undefined {
  if (!workshop || !Array.isArray(workshop.items)) return undefined;
  const rawCode = partCode.trim().toUpperCase();
  const canonCode = normalizeCanonicalPanelCode(rawCode);
  const nameLower = itemNameEn.trim().toLowerCase();

  if (rawCode && rawCode !== "CUSTOM") {
    const exactCode = workshop.items.find(
      (w) => w.panelCode.trim().toUpperCase() === rawCode
    );
    if (exactCode) return exactCode;

    const canonMatch = workshop.items.find(
      (w) => normalizeCanonicalPanelCode(w.panelCode) === canonCode
    );
    if (canonMatch) return canonMatch;
  }

  return workshop.items.find(
    (w) => w.itemNameEn.trim().toLowerCase() === nameLower
  );
}

export function findWorkshopPanelBenchmark(
  workshops: WorkshopProfile[],
  partCode: string,
  preferredGrade: PartGrade
): WorkshopPanelBenchmark | null {
  if (!workshops.length) return null;
  const rawCode = partCode.trim().toUpperCase();
  const canonCode = normalizeCanonicalPanelCode(rawCode);
  if (!rawCode || rawCode === "CUSTOM") return null;

  const gradeMatches = workshops.filter((w) => w.grade === preferredGrade);
  const pool = gradeMatches.length > 0 ? gradeMatches : workshops;

  const matchedRows: WorkshopRateItem[] = [];
  for (const ws of pool) {
    const exact = ws.items.find(
      (i) => i.panelCode.trim().toUpperCase() === rawCode
    );
    const hit =
      exact ||
      ws.items.find((i) => normalizeCanonicalPanelCode(i.panelCode) === canonCode);
    if (hit && hit.totalMMK > 0) {
      matchedRows.push(hit);
    }
  }

  if (matchedRows.length === 0) return null;

  const count = matchedRows.length;
  const sumPart = matchedRows.reduce((s, r) => s + (Number(r.partPriceMMK) || 0), 0);
  const sumLabor = matchedRows.reduce(
    (s, r) =>
      s +
      ((Number(r.bodyLaborMMK) || 0) + (Number(r.paintLaborMMK) || 0) ||
        Math.max(
          0,
          (Number(r.totalMMK) || 0) -
            (Number(r.partPriceMMK) || 0) -
            (Number(r.paintMaterialMMK) || 0)
        )),
    0
  );
  const sumPaint = matchedRows.reduce(
    (s, r) => s + (Number(r.paintMaterialMMK) || 0),
    0
  );
  const sumTotal = matchedRows.reduce((s, r) => s + (Number(r.totalMMK) || 0), 0);

  return {
    panelCode: rawCode,
    workshopCount: count,
    avgPartMMK: Math.round(sumPart / count),
    avgLaborMMK: Math.round(sumLabor / count),
    avgPaintMatMMK: Math.round(sumPaint / count),
    avgTotalMMK: Math.round(sumTotal / count),
  };
}

export function findActualPanelBenchmark(
  actualEstimates: ActualWorkshopEstimate[],
  partCode: string,
  action: RepairAction,
  preferredGrade: PartGrade,
  vehicleMakeModel: string,
  selectedWorkshopName?: string
): ActualPanelBenchmark | null {
  if (!actualEstimates.length) return null;
  const rawCode = partCode.trim().toUpperCase();
  const canonCode = normalizeCanonicalPanelCode(rawCode);
  if (!rawCode || rawCode === "CUSTOM") return null;

  const targetTokens = tokenizeVehicleMakeModel(vehicleMakeModel);

  type CandidateQuoteAgg = {
    part: number;
    labor: number;
    paintMat: number;
    total: number;
    gradeMatch: boolean;
    workshopMatch: boolean;
    vehicleScore: number;
    hasExactCode: boolean;
  };

  // Consolidate split dent/paint lines per quote before averaging across quotes
  const candidates: CandidateQuoteAgg[] = [];
  for (const est of actualEstimates) {
    const vScore = getVehicleMatchScore(est.vehicleMakeModel, targetTokens);
    const gradeMatch = est.grade === preferredGrade;
    const workshopMatch = Boolean(
      selectedWorkshopName && isSameWorkshopName(est.workshopName, selectedWorkshopName)
    );

    let partSum = 0;
    let laborSum = 0;
    let paintSum = 0;
    let totalSum = 0;
    let hasExact = false;

    for (const item of est.items || []) {
      if (item.action !== action) continue;
      if (action === "Replace" && isSubAccessoryItem(item.itemNameEn)) continue;

      const itemCode = item.panelCode.trim().toUpperCase();
      const itemCanon = normalizeCanonicalPanelCode(itemCode);
      const isExact = itemCode === rawCode;
      if (!isExact && itemCanon !== canonCode) continue;

      const part = Math.max(0, Number(item.partPriceMMK) || 0);
      const labor = Math.max(
        0,
        (Number(item.bodyLaborMMK) || 0) + (Number(item.paintLaborMMK) || 0)
      );
      const paintMat = Math.max(0, Number(item.paintMaterialMMK) || 0);
      const total = Math.max(0, Number(item.totalMMK) || part + labor + paintMat);
      if (total <= 0) continue;

      partSum += part;
      laborSum += labor;
      paintSum += paintMat;
      totalSum += total;
      if (isExact) hasExact = true;
    }

    if (totalSum > 0) {
      candidates.push({
        part: partSum,
        labor: laborSum,
        paintMat: paintSum,
        total: totalSum,
        gradeMatch,
        workshopMatch,
        vehicleScore: vScore,
        hasExactCode: hasExact,
      });
    }
  }

  if (candidates.length === 0) return null;

  const workshopHits = candidates.filter((c) => c.workshopMatch);
  const vehicleHits = candidates.filter((c) => c.vehicleScore > 0);
  const gradeHits = candidates.filter((c) => c.gradeMatch);
  const exactGradeHits = gradeHits.filter((c) => c.hasExactCode);

  const primaryPool =
    workshopHits.length >= 1
      ? workshopHits
      : vehicleHits.length >= 2
      ? vehicleHits
      : exactGradeHits.length >= 2
      ? exactGradeHits
      : gradeHits.length >= 1
      ? gradeHits
      : candidates;

  const n = primaryPool.length;
  const totals = primaryPool.map((c) => c.total).sort((a, b) => a - b);

  return {
    panelCode: rawCode,
    action,
    sampleCount: candidates.length,
    avgPartMMK: Math.round(primaryPool.reduce((s, c) => s + c.part, 0) / n),
    avgLaborMMK: Math.round(primaryPool.reduce((s, c) => s + c.labor, 0) / n),
    avgPaintMatMMK: Math.round(
      primaryPool.reduce((s, c) => s + c.paintMat, 0) / n
    ),
    avgTotalMMK: Math.round(primaryPool.reduce((s, c) => s + c.total, 0) / n),
    minTotalMMK: totals[0],
    maxTotalMMK: totals[totals.length - 1],
    matchedGradeCount: gradeHits.length,
    matchedVehicleCount: vehicleHits.length,
  };
}

export function buildPricingReferencePayload(params: {
  workshops: WorkshopProfile[];
  actualEstimates: ActualWorkshopEstimate[];
  preferredGrade: PartGrade;
  vehicleMakeModel: string;
  selectedWorkshop: WorkshopProfile | null;
}) {
  const {
    workshops,
    actualEstimates,
    preferredGrade,
    vehicleMakeModel,
    selectedWorkshop,
  } = params;

  // 1. Aggregate Workshop Basic Price Lists for the requested Grade (with all-grade fallback)
  const gradeWorkshops = workshops.filter((w) => w.grade === preferredGrade);
  const workshopPool = gradeWorkshops.length > 0 ? gradeWorkshops : workshops;

  const wsAggMap = new Map<
    string,
    { name: string; count: number; part: number; labor: number; paint: number; total: number }
  >();
  for (const ws of workshopPool) {
    for (const item of ws.items || []) {
      const code = item.panelCode.trim().toUpperCase();
      if (!code || code === "CUSTOM" || item.totalMMK <= 0) continue;
      const cur = wsAggMap.get(code) || {
        name: item.itemNameEn,
        count: 0,
        part: 0,
        labor: 0,
        paint: 0,
        total: 0,
      };
      const labor =
        (Number(item.bodyLaborMMK) || 0) + (Number(item.paintLaborMMK) || 0) ||
        Math.max(
          0,
          (Number(item.totalMMK) || 0) -
            (Number(item.partPriceMMK) || 0) -
            (Number(item.paintMaterialMMK) || 0)
        );
      cur.count += 1;
      cur.part += Number(item.partPriceMMK) || 0;
      cur.labor += labor;
      cur.paint += Number(item.paintMaterialMMK) || 0;
      cur.total += Number(item.totalMMK) || 0;
      wsAggMap.set(code, cur);
    }
  }

  const workshopBasicBenchmarks = [...wsAggMap.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 28)
    .map(([code, v]) => ({
      panelCode: code,
      itemNameEn: v.name,
      workshopCount: v.count,
      avgPartMMK: Math.round(v.part / v.count),
      avgLaborMMK: Math.round(v.labor / v.count),
      avgPaintMatMMK: Math.round(v.paint / v.count),
      avgTotalMMK: Math.round(v.total / v.count),
    }));

  // 2. Consolidate Actual Workshop Estimates per (quote, panelCode, action) before averaging
  const actualAggMap = new Map<
    string,
    {
      panelCode: string;
      action: string;
      gradeCount: number;
      gradePart: number;
      gradeLabor: number;
      gradePaint: number;
      gradeTotal: number;
      allCount: number;
      allPart: number;
      allLabor: number;
      allPaint: number;
      allTotal: number;
      minTotal: number;
      maxTotal: number;
    }
  >();

  for (const est of actualEstimates) {
    const isGradeMatch = est.grade === preferredGrade;
    const perQuoteMap = new Map<
      string,
      {
        panelCode: string;
        action: string;
        part: number;
        labor: number;
        paint: number;
        total: number;
      }
    >();

    for (const item of est.items || []) {
      const code = item.panelCode.trim().toUpperCase();
      if (!code || item.totalMMK <= 0) continue;
      if (item.action === "Replace" && isSubAccessoryItem(item.itemNameEn)) {
        continue;
      }
      const key = `${code}::${item.action}`;
      const part = Number(item.partPriceMMK) || 0;
      const labor =
        (Number(item.bodyLaborMMK) || 0) + (Number(item.paintLaborMMK) || 0);
      const paint = Number(item.paintMaterialMMK) || 0;
      const total = Number(item.totalMMK) || part + labor + paint;

      const qCur = perQuoteMap.get(key) || {
        panelCode: code,
        action: item.action,
        part: 0,
        labor: 0,
        paint: 0,
        total: 0,
      };
      qCur.part += part;
      qCur.labor += labor;
      qCur.paint += paint;
      qCur.total += total;
      perQuoteMap.set(key, qCur);
    }

    for (const [key, qVal] of perQuoteMap.entries()) {
      const cur = actualAggMap.get(key) || {
        panelCode: qVal.panelCode,
        action: qVal.action,
        gradeCount: 0,
        gradePart: 0,
        gradeLabor: 0,
        gradePaint: 0,
        gradeTotal: 0,
        allCount: 0,
        allPart: 0,
        allLabor: 0,
        allPaint: 0,
        allTotal: 0,
        minTotal: qVal.total,
        maxTotal: qVal.total,
      };
      cur.allCount += 1;
      cur.allPart += qVal.part;
      cur.allLabor += qVal.labor;
      cur.allPaint += qVal.paint;
      cur.allTotal += qVal.total;
      cur.minTotal = Math.min(cur.minTotal, qVal.total);
      cur.maxTotal = Math.max(cur.maxTotal, qVal.total);
      if (isGradeMatch) {
        cur.gradeCount += 1;
        cur.gradePart += qVal.part;
        cur.gradeLabor += qVal.labor;
        cur.gradePaint += qVal.paint;
        cur.gradeTotal += qVal.total;
      }
      actualAggMap.set(key, cur);
    }
  }

  const actualPanelBenchmarks = [...actualAggMap.values()]
    .sort((a, b) => b.allCount - a.allCount)
    .slice(0, 40)
    .map((v) => {
      const useGrade = v.gradeCount >= 2;
      const n = useGrade ? v.gradeCount : v.allCount;
      const pSum = useGrade ? v.gradePart : v.allPart;
      const lSum = useGrade ? v.gradeLabor : v.allLabor;
      const pmSum = useGrade ? v.gradePaint : v.allPaint;
      const tSum = useGrade ? v.gradeTotal : v.allTotal;
      return {
        panelCode: v.panelCode,
        action: v.action,
        sampleCount: v.allCount,
        gradeMatchedCount: v.gradeCount,
        avgPartMMK: Math.round(pSum / n),
        avgLaborMMK: Math.round(lSum / n),
        avgPaintMatMMK: Math.round(pmSum / n),
        avgTotalMMK: Math.round(tSum / n),
        minTotalMMK: v.minTotal,
        maxTotalMMK: v.maxTotal,
      };
    });

  // 3. Pick Top 12 Individual Real Quotes matching vehicle, workshop, and grade
  const targetTokens = tokenizeVehicleMakeModel(vehicleMakeModel);
  const selectedWsName = selectedWorkshop?.name.trim() || "";

  const topActualQuotes = [...actualEstimates]
    .filter((e) => e.totalMMK > 0 && Array.isArray(e.items) && e.items.length > 0)
    .sort((a, b) => {
      const score = (e: ActualWorkshopEstimate) => {
        const wsHit =
          selectedWsName && isSameWorkshopName(e.workshopName, selectedWsName)
            ? 8
            : 0;
        const vehHit =
          getVehicleMatchScore(e.vehicleMakeModel, targetTokens) * 4;
        const gradeHit = e.grade === preferredGrade ? 2 : 0;
        return wsHit + vehHit + gradeHit;
      };
      return score(b) - score(a);
    })
    .slice(0, 12)
    .map((e) => ({
      workshopName: e.workshopName,
      grade: e.grade,
      vehicleMakeModel: e.vehicleMakeModel,
      totalMMK: e.totalMMK,
      items: e.items.slice(0, 10).map((it) => ({
        panelCode: it.panelCode,
        itemNameEn: it.itemNameEn,
        action: it.action,
        partPriceMMK: it.partPriceMMK,
        laborMMK: (Number(it.bodyLaborMMK) || 0) + (Number(it.paintLaborMMK) || 0),
        paintMaterialMMK: it.paintMaterialMMK,
        totalMMK: it.totalMMK,
      })),
    }));

  return {
    workshopsCount: workshops.length,
    gradeWorkshopsCount: gradeWorkshops.length,
    actualQuotesCount: actualEstimates.length,
    workshopBasicBenchmarks,
    actualPanelBenchmarks,
    topActualQuotes,
  };
}

export function resolveGroundedLineItemPrices(params: {
  partCode: string;
  itemNameEn: string;
  recommendedAction: RepairAction;
  grade: PartGrade;
  aiPartPrice: number;
  aiPaintMaterial: number;
  aiLaborPrice: number;
  selectedWorkshop: WorkshopProfile | null;
  workshops: WorkshopProfile[];
  actualEstimates: ActualWorkshopEstimate[];
  partsCatalog: PartCatalogItem[];
  panelRates: PanelPaintRate[];
  vehicleMakeModel: string;
}): {
  partPriceMMK: number;
  paintMaterialMMK: number;
  laborPriceMMK: number;
} {
  const {
    partCode,
    itemNameEn,
    recommendedAction,
    grade,
    aiPartPrice,
    aiPaintMaterial,
    aiLaborPrice,
    selectedWorkshop,
    workshops,
    actualEstimates,
    partsCatalog,
    panelRates,
    vehicleMakeModel,
  } = params;

  const rawCode = partCode.trim().toUpperCase();
  const canonCode = normalizeCanonicalPanelCode(rawCode);

  const inferCatalogCodeByName = (name: string): string | null => {
    const n = name.toLowerCase();
    if (n.includes("bumper")) {
      const isRear = n.includes("rear") || n.includes("back");
      const isHalf = n.includes("half") || n.includes("corner") || n.includes("one-side");
      if (isRear) return isHalf ? "BMP-RR-HALF" : "BMP-RR";
      return isHalf ? "BMP-FR-HALF" : "BMP-FR";
    }
    if (n.includes("fender") || n.includes("wing")) return "PNL-FND";
    if (n.includes("quarter")) return "PNL-QTR";
    if (n.includes("door")) return n.includes("rear") ? "PNL-DR-RR" : "PNL-DR-FR";
    if (n.includes("hood") || n.includes("bonnet")) return "PNL-HOOD";
    if (n.includes("trunk") || n.includes("tailgate") || n.includes("boot")) return "PNL-TRK";
    if (n.includes("roof")) return "PNL-ROOF";
    if (n.includes("skirt") || n.includes("sill") || n.includes("rocker")) return "PNL-SILL";
    if (n.includes("headlamp") || n.includes("headlight")) return "LGT-HL-LED";
    if (n.includes("taillamp") || n.includes("tail lamp") || n.includes("taillight")) return "LGT-TL";
    if (n.includes("grille") || n.includes("grill")) return "GRL-FR";
    if (n.includes("mirror")) return "MIR-SIDE";
    if (n.includes("windshield")) return n.includes("rear") ? "GLS-RR" : "GLS-WSH";
    return null;
  };

  const inferredCode = inferCatalogCodeByName(itemNameEn);

  const catalogMatch =
    partsCatalog.find((p) => {
      const pc = p.code.trim().toUpperCase();
      return (
        pc === rawCode ||
        normalizeCanonicalPanelCode(pc) === canonCode ||
        p.nameEn.trim().toLowerCase() === itemNameEn.trim().toLowerCase()
      );
    }) ||
    (inferredCode
      ? partsCatalog.find((p) => p.code.trim().toUpperCase() === inferredCode)
      : undefined);

  const panelRateMatch = panelRates.find((pr) => {
    const prc = pr.panelCode.trim().toUpperCase();
    return prc === rawCode || normalizeCanonicalPanelCode(prc) === canonCode;
  });

  const baselinePanel = partsCatalog.find((p) => p.code === "PNL-BASE");
  const isBumperCatalog = Boolean(
    catalogMatch?.code.startsWith("BMP-") || rawCode.startsWith("BMP-")
  );

  const getGradeCatalogPart = (item: PartCatalogItem | undefined, g: PartGrade) =>
    item ? (g === "A" ? item.gradeA : g === "B" ? item.gradeB : item.gradeC) : 0;

  const getGradeCatalogLabor = (item: PartCatalogItem | undefined, g: PartGrade) =>
    item
      ? g === "A"
        ? item.gradeALabor
        : g === "B"
        ? item.gradeBLabor
        : item.gradeCLabor
      : 0;

  const catPart = getGradeCatalogPart(catalogMatch, grade);
  const rawCatLabor = getGradeCatalogLabor(catalogMatch, grade);
  const baselinePanelLabor = getGradeCatalogLabor(baselinePanel, grade);
  const catRepairLabor =
    catalogMatch && !isBumperCatalog && catalogMatch.gradeA > 0
      ? Math.max(rawCatLabor, baselinePanelLabor)
      : rawCatLabor;

  const catPaintMat = catalogMatch ? catalogMatch.paintMaterialMMK : 0;

  const actualBench = findActualPanelBenchmark(
    actualEstimates,
    rawCode,
    recommendedAction,
    grade,
    vehicleMakeModel,
    selectedWorkshop?.name
  );
  const wsAvgBench = findWorkshopPanelBenchmark(workshops, rawCode, grade);
  const wsMatch = matchWorkshopRateItem(selectedWorkshop, rawCode, itemNameEn);

  let partPrice = Math.max(0, Math.round(aiPartPrice));
  let paintMaterial = Math.max(0, Math.round(aiPaintMaterial));
  let laborPrice = Math.max(0, Math.round(aiLaborPrice));

  // Tier 1: Specific Partner Workshop Rate Card selected by staff
  if (wsMatch) {
    const wsLabor =
      (Number(wsMatch.bodyLaborMMK) || 0) + (Number(wsMatch.paintLaborMMK) || 0) ||
      Math.max(
        0,
        (Number(wsMatch.totalMMK) || 0) -
          (Number(wsMatch.partPriceMMK) || 0) -
          (Number(wsMatch.paintMaterialMMK) || 0)
      );

    if (recommendedAction === "Replace") {
      if (wsMatch.partPriceMMK > 0) {
        partPrice = wsMatch.partPriceMMK;
      } else if (actualBench && actualBench.avgPartMMK > 0) {
        partPrice =
          grade === "A"
            ? Math.max(actualBench.avgPartMMK, catPart)
            : actualBench.avgPartMMK;
      } else if (partPrice === 0 && catPart > 0) {
        partPrice = catPart;
      }
      if (wsLabor > 0) {
        laborPrice = wsLabor;
      } else if (laborPrice === 0) {
        laborPrice = actualBench?.avgLaborMMK || rawCatLabor;
      }
    } else if (recommendedAction === "Repair & Spray Paint") {
      partPrice = 0;
      if (wsLabor > 0) {
        laborPrice = wsLabor;
      } else if (laborPrice === 0) {
        laborPrice = actualBench?.avgLaborMMK || catRepairLabor;
      }
    } else {
      partPrice = 0;
      if (laborPrice === 0 && wsLabor > 0) {
        laborPrice = Math.round(wsLabor * 0.45);
      }
    }

    if (wsMatch.paintMaterialMMK > 0) {
      paintMaterial = wsMatch.paintMaterialMMK;
    } else if (paintMaterial === 0) {
      paintMaterial = actualBench?.avgPaintMatMMK || catPaintMat;
    }

    return {
      partPriceMMK: partPrice,
      paintMaterialMMK: paintMaterial,
      laborPriceMMK: laborPrice,
    };
  }

  // Tier 2: Grounded in Workshop Basic Rate Lists + Actual Workshop Estimates + Grade Floor
  const baselinePart =
    (wsAvgBench?.avgPartMMK || 0) > 0 ? wsAvgBench!.avgPartMMK : catPart;
  const baselineLaborReplace =
    (wsAvgBench?.avgLaborMMK || 0) > 0 ? wsAvgBench!.avgLaborMMK : rawCatLabor;
  const baselineLaborRepair =
    (wsAvgBench?.avgLaborMMK || 0) > 0
      ? wsAvgBench!.avgLaborMMK
      : catRepairLabor ||
        (panelRateMatch
          ? panelRateMatch.dentRepairLaborMMK + panelRateMatch.sprayPaintingLaborMMK
          : 0);

  if (recommendedAction === "Replace") {
    const resolvedPartCandidate =
      partPrice > 0
        ? partPrice
        : actualBench?.avgPartMMK || baselinePart;
    const resolvedLaborCandidate =
      laborPrice > 0
        ? laborPrice
        : wsAvgBench?.avgLaborMMK || actualBench?.avgLaborMMK || baselineLaborReplace;

    // For Grade A (and Grade B when a catalog/workshop baseline exists), enforce Grade floor
    if (grade === "A") {
      partPrice = Math.max(resolvedPartCandidate, baselinePart);
      laborPrice = Math.max(resolvedLaborCandidate, baselineLaborReplace);
    } else if (grade === "B") {
      partPrice =
        baselinePart > 0
          ? Math.max(resolvedPartCandidate, Math.round(baselinePart * 0.85))
          : resolvedPartCandidate;
      laborPrice =
        baselineLaborReplace > 0
          ? Math.max(resolvedLaborCandidate, Math.round(baselineLaborReplace * 0.85))
          : resolvedLaborCandidate;
    } else {
      partPrice = resolvedPartCandidate;
      laborPrice = resolvedLaborCandidate;
    }

    if (paintMaterial === 0) {
      paintMaterial =
        wsAvgBench?.avgPaintMatMMK ||
        actualBench?.avgPaintMatMMK ||
        catPaintMat;
    }

    return {
      partPriceMMK: partPrice,
      paintMaterialMMK: paintMaterial,
      laborPriceMMK: laborPrice,
    };
  }

  if (recommendedAction === "Repair & Spray Paint") {
    partPrice = 0;
    const resolvedLaborCandidate =
      laborPrice > 0
        ? laborPrice
        : wsAvgBench?.avgLaborMMK || actualBench?.avgLaborMMK || baselineLaborRepair;

    if (grade === "A") {
      // Grade A panel/fender/bumper repair must never drop below Grade A Basic Rate
      laborPrice = Math.max(resolvedLaborCandidate, baselineLaborRepair);
    } else if (grade === "B") {
      laborPrice =
        baselineLaborRepair > 0
          ? Math.max(resolvedLaborCandidate, Math.round(baselineLaborRepair * 0.9))
          : resolvedLaborCandidate;
    } else {
      const gradeBCap = getGradeCatalogLabor(catalogMatch || baselinePanel, "B");
      laborPrice =
        resolvedLaborCandidate > 0
          ? gradeBCap > 0 && aiLaborPrice === 0
            ? Math.min(resolvedLaborCandidate, Math.round(gradeBCap * 0.9))
            : resolvedLaborCandidate
          : baselineLaborRepair;
    }

    if (paintMaterial === 0) {
      paintMaterial =
        wsAvgBench?.avgPaintMatMMK ||
        actualBench?.avgPaintMatMMK ||
        panelRateMatch?.paintMaterialMMK ||
        catPaintMat;
    }

    return {
      partPriceMMK: 0,
      paintMaterialMMK: paintMaterial,
      laborPriceMMK: laborPrice,
    };
  }

  // Polish / Blend or Inspect / Align
  partPrice = 0;
  if (laborPrice === 0) {
    const refLabor =
      wsAvgBench?.avgLaborMMK || actualBench?.avgLaborMMK || baselineLaborRepair;
    if (refLabor > 0) {
      laborPrice = Math.round(refLabor * 0.4);
    }
  }

  return {
    partPriceMMK: 0,
    paintMaterialMMK: paintMaterial,
    laborPriceMMK: laborPrice,
  };
}
