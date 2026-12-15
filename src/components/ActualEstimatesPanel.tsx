import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
} from "lucide-react";
import {
  ActualEstimateLineItem,
  ActualWorkshopEstimate,
  BenchmarkInsightReport,
  BenchmarkRecommendation,
  Language,
  PartCatalogItem,
  PartGrade,
  RepairAction,
  WorkshopProfile,
} from "../types/claims";
import { formatMMK, UI_TEXT } from "../i18n/translations";

interface ActualEstimatesPanelProps {
  lang: Language;
  workshops: WorkshopProfile[];
  parts: PartCatalogItem[];
  actualEstimates: ActualWorkshopEstimate[];
  benchmarkReport: BenchmarkInsightReport | null;
  selectedEstimateId: string;
  onSelectEstimateId: (id: string) => void;
  onSaveActualEstimate: (
    estimate: ActualWorkshopEstimate
  ) => Promise<ActualWorkshopEstimate | null>;
  onDeleteActualEstimate: (estimateId: string) => Promise<void>;
  onUpdateBenchmarkReport: React.Dispatch<
    React.SetStateAction<BenchmarkInsightReport | null>
  >;
  onApplyRecommendationsToCatalog: (
    recs: BenchmarkRecommendation[]
  ) => number;
  onTriggerUploadActual: () => void;
  isAdmin: boolean;
  isSignedIn: boolean;
  showBanner: (type: "ok" | "err", text: string) => void;
}

const REPAIR_ACTIONS: RepairAction[] = [
  "Replace",
  "Repair & Spray Paint",
  "Polish / Blend",
  "Inspect / Align",
];

const STANDARD_PANEL_CODES = [
  "PNL-BASE",
  "BMP-FR",
  "BMP-FR-HALF",
  "BMP-RR",
  "BMP-RR-HALF",
  "PNL-FND",
  "PNL-QTR",
  "PNL-DR-FR",
  "PNL-DR-RR",
  "PNL-HOOD",
  "PNL-TRK",
  "PNL-ROOF",
  "PNL-SILL",
  "PNL-PILLAR",
  "PNL-OVERALL",
  "LGT-HL-LED",
  "LGT-HL-HAL",
  "LGT-TL",
  "LGT-BAR",
  "GLS-WSH",
  "COL-RAD-AC",
  "STR-CORE",
  "MIR-SIDE",
  "GRL-FR",
  "CUSTOM",
];

function canonicalPanelCode(code: string): string {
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

function findMatchingWorkshop(
  workshopName: string,
  workshops: WorkshopProfile[]
): WorkshopProfile | null {
  const q = workshopName.trim().toLowerCase();
  if (!q || workshops.length === 0) return null;
  const exact = workshops.find((w) => w.name.trim().toLowerCase() === q);
  if (exact) return exact;
  return (
    workshops.find((w) => {
      const wn = w.name.trim().toLowerCase();
      return (wn.length >= 3 && q.includes(wn)) || (q.length >= 3 && wn.includes(q));
    }) || null
  );
}

function findBaselineComparisonMMK(
  row: ActualEstimateLineItem,
  grade: PartGrade,
  matchedWorkshop: WorkshopProfile | null,
  parts: PartCatalogItem[]
): { basicMMK: number; sourceLabel: string } | null {
  const rowCodeRaw = row.panelCode.trim().toUpperCase();
  const rowCodeCanon = canonicalPanelCode(rowCodeRaw);
  const rowNameLower = row.itemNameEn.trim().toLowerCase();

  if (matchedWorkshop && matchedWorkshop.items.length > 0) {
    const wsHit = matchedWorkshop.items.find((wi) => {
      const wc = wi.panelCode.trim().toUpperCase();
      if (rowCodeRaw && rowCodeRaw !== "CUSTOM") {
        if (wc === rowCodeRaw || canonicalPanelCode(wc) === rowCodeCanon) {
          return true;
        }
      }
      return Boolean(
        rowNameLower && wi.itemNameEn.trim().toLowerCase() === rowNameLower
      );
    });

    if (wsHit && wsHit.totalMMK > 0) {
      const wsLabor =
        (Number(wsHit.bodyLaborMMK) || 0) + (Number(wsHit.paintLaborMMK) || 0) ||
        Math.max(
          0,
          wsHit.totalMMK - wsHit.partPriceMMK - wsHit.paintMaterialMMK
        );
      if (row.action === "Replace") {
        const ref =
          wsHit.partPriceMMK > 0
            ? wsHit.partPriceMMK + wsLabor + wsHit.paintMaterialMMK
            : wsHit.totalMMK;
        return { basicMMK: ref, sourceLabel: matchedWorkshop.name };
      }
      const refRepair = wsLabor + wsHit.paintMaterialMMK || wsHit.totalMMK;
      return { basicMMK: refRepair, sourceLabel: matchedWorkshop.name };
    }
  }

  // Fallback to FNIG Default Catalog at the quote's grade
  const catHit = parts.find((p) => {
    const pc = p.code.trim().toUpperCase();
    if (rowCodeRaw && rowCodeRaw !== "CUSTOM") {
      if (pc === rowCodeRaw || canonicalPanelCode(pc) === rowCodeCanon) {
        return true;
      }
    }
    return Boolean(
      rowNameLower && p.nameEn.trim().toLowerCase() === rowNameLower
    );
  });

  if (catHit) {
    const partCost =
      grade === "A"
        ? catHit.gradeA
        : grade === "B"
        ? catHit.gradeB
        : catHit.gradeC;
    const laborCost =
      grade === "A"
        ? catHit.gradeALabor
        : grade === "B"
        ? catHit.gradeBLabor
        : catHit.gradeCLabor;
    const ref =
      row.action === "Replace"
        ? partCost + laborCost + catHit.paintMaterialMMK
        : laborCost + catHit.paintMaterialMMK;
    if (ref > 0) {
      return { basicMMK: ref, sourceLabel: `FNIG Grade ${grade}` };
    }
  }

  return null;
}

function computeEstimateVariancePct(
  est: ActualWorkshopEstimate,
  workshops: WorkshopProfile[],
  parts: PartCatalogItem[]
): number | null {
  const matchedWs = findMatchingWorkshop(est.workshopName, workshops);
  let actualMatchedSum = 0;
  let basicMatchedSum = 0;

  for (const row of est.items || []) {
    const baseline = findBaselineComparisonMMK(row, est.grade, matchedWs, parts);
    if (baseline && baseline.basicMMK > 0 && row.totalMMK > 0) {
      actualMatchedSum += row.totalMMK;
      basicMatchedSum += baseline.basicMMK;
    }
  }

  if (basicMatchedSum <= 0) return null;
  return Math.round(((actualMatchedSum - basicMatchedSum) / basicMatchedSum) * 100);
}

function recalculateEstimateTotals(
  est: ActualWorkshopEstimate
): ActualWorkshopEstimate {
  const items = est.items.map((it) => {
    const sum =
      (Number(it.partPriceMMK) || 0) +
      (Number(it.bodyLaborMMK) || 0) +
      (Number(it.paintLaborMMK) || 0) +
      (Number(it.paintMaterialMMK) || 0);
    return {
      ...it,
      totalMMK: sum > 0 ? sum : Number(it.totalMMK) || 0,
    };
  });
  const partsSubtotalMMK = items.reduce(
    (s, it) => s + (Number(it.partPriceMMK) || 0),
    0
  );
  const laborSubtotalMMK = items.reduce(
    (s, it) => s + (Number(it.bodyLaborMMK) || 0) + (Number(it.paintLaborMMK) || 0),
    0
  );
  const paintSubtotalMMK = items.reduce(
    (s, it) => s + (Number(it.paintMaterialMMK) || 0),
    0
  );
  const totalMMK = items.reduce((s, it) => s + (Number(it.totalMMK) || 0), 0);

  return {
    ...est,
    items,
    partsSubtotalMMK,
    laborSubtotalMMK,
    paintSubtotalMMK,
    totalMMK,
  };
}

export const ActualEstimatesPanel: React.FC<ActualEstimatesPanelProps> = ({
  lang,
  workshops,
  parts,
  actualEstimates,
  benchmarkReport,
  selectedEstimateId,
  onSelectEstimateId,
  onSaveActualEstimate,
  onDeleteActualEstimate,
  onUpdateBenchmarkReport,
  onApplyRecommendationsToCatalog,
  onTriggerUploadActual,
  isAdmin,
  isSignedIn,
  showBanner,
}) => {
  const t = UI_TEXT[lang];
  const [searchQuery, setSearchQuery] = useState("");
  const [isRunningAnalysis, setIsRunningAnalysis] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isSyncingLocalCloud, setIsSyncingLocalCloud] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const unsyncedCount = useMemo(
    () => actualEstimates.filter((e) => !e.createdByUid).length,
    [actualEstimates]
  );

  const handleSyncLocalToCloud = async () => {
    if (!isSignedIn || unsyncedCount === 0) return;
    setIsSyncingLocalCloud(true);
    try {
      const targets = actualEstimates.filter((e) => !e.createdByUid);
      let synced = 0;
      for (let i = 0; i < targets.length; i += 5) {
        const batch = targets.slice(i, i + 5);
        const results = await Promise.all(
          batch.map((est) => onSaveActualEstimate(est))
        );
        synced += results.filter((res) => Boolean(res?.createdByUid)).length;
      }
      showBanner(
        "ok",
        lang === "my"
          ? `Estimate (${synced}) စောင်ကို Cloud Database သို့ သိမ်းဆည်းပြီးပါပြီ။`
          : `Synced ${synced} actual repair estimate(s) to Cloud database.`
      );
    } finally {
      setIsSyncingLocalCloud(false);
    }
  };

  const filteredEstimates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return actualEstimates.filter((est) => {
      if (!q) return true;
      return (
        est.workshopName.toLowerCase().includes(q) ||
        est.vehicleMakeModel.toLowerCase().includes(q) ||
        est.quoteRef.toLowerCase().includes(q) ||
        est.sourceFileName.toLowerCase().includes(q)
      );
    });
  }, [actualEstimates, searchQuery]);

  const activeEstimate = useMemo(() => {
    if (actualEstimates.length === 0) return null;
    return (
      actualEstimates.find((e) => e.id === selectedEstimateId) ||
      actualEstimates[0] ||
      null
    );
  }, [actualEstimates, selectedEstimateId]);

  const [draft, setDraft] = useState<ActualWorkshopEstimate | null>(activeEstimate);
  const [isDirty, setIsDirty] = useState(false);

  useEffect(() => {
    setDraft(activeEstimate ? JSON.parse(JSON.stringify(activeEstimate)) : null);
    setIsDirty(false);
  }, [activeEstimate]);

  const kpiStats = useMemo(() => {
    const count = actualEstimates.length;
    if (count === 0) {
      return { count: 0, avgTotalMMK: 0, avgVariancePct: null as number | null };
    }
    const sumTotal = actualEstimates.reduce(
      (s, e) => s + (Number(e.totalMMK) || 0),
      0
    );
    const variances = actualEstimates
      .map((e) => computeEstimateVariancePct(e, workshops, parts))
      .filter((v): v is number => v !== null);
    const avgVar =
      variances.length > 0
        ? Math.round(variances.reduce((s, v) => s + v, 0) / variances.length)
        : benchmarkReport
        ? benchmarkReport.avgVariancePctVsBasic
        : null;

    return {
      count,
      avgTotalMMK: Math.round(sumTotal / count),
      avgVariancePct: avgVar,
    };
  }, [actualEstimates, workshops, parts, benchmarkReport]);

  const handleRunBenchmarkAnalysis = async () => {
    if (actualEstimates.length === 0) return;
    setIsRunningAnalysis(true);
    setAnalysisError(null);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 120000);
    try {
      const response = await fetch("/api/analyze-benchmarks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          workshops: workshops.map((w) => ({
            name: w.name,
            grade: w.grade,
            items: w.items.map((it) => ({
              panelCode: it.panelCode,
              itemNameEn: it.itemNameEn,
              bodyLaborMMK: it.bodyLaborMMK,
              paintLaborMMK: it.paintLaborMMK,
              partPriceMMK: it.partPriceMMK,
              paintMaterialMMK: it.paintMaterialMMK,
              totalMMK: it.totalMMK,
            })),
          })),
          actualEstimates: actualEstimates.map((e) => ({
            workshopName: e.workshopName,
            grade: e.grade,
            vehicleMakeModel: e.vehicleMakeModel,
            totalMMK: e.totalMMK,
            items: e.items.map((it) => ({
              panelCode: it.panelCode,
              itemNameEn: it.itemNameEn,
              action: it.action,
              partPriceMMK: it.partPriceMMK,
              bodyLaborMMK: it.bodyLaborMMK,
              paintLaborMMK: it.paintLaborMMK,
              paintMaterialMMK: it.paintMaterialMMK,
              totalMMK: it.totalMMK,
            })),
          })),
          catalogParts: parts.map((p) => ({
            code: p.code,
            nameEn: p.nameEn,
            gradeA: p.gradeA,
            gradeALabor: p.gradeALabor,
            gradeB: p.gradeB,
            gradeBLabor: p.gradeBLabor,
            gradeC: p.gradeC,
            gradeCLabor: p.gradeCLabor,
          })),
        }),
      });

      const rawText = await response.text();
      let payload: Record<string, unknown> | null = null;
      try {
        payload = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        payload = null;
      }

      if (!response.ok || !payload?.report) {
        const errMsg =
          lang === "my" && typeof payload?.errorMy === "string"
            ? payload.errorMy
            : typeof payload?.error === "string"
            ? payload.error
            : lang === "my"
            ? "ဈေးနှုန်းနှိုင်းယှဉ် သုံးသပ်ချက် ထုတ်ပေး၍မရပါ။"
            : "Could not complete benchmark analysis.";
        throw new Error(errMsg);
      }

      onUpdateBenchmarkReport(payload.report as BenchmarkInsightReport);
      showBanner(
        "ok",
        lang === "my"
          ? "တကယ့်ပြင်ဆင်မှု Estimate များနှင့် အခြေခံဈေးနှုန်း နှိုင်းယှဉ်သုံးသပ်ချက် ထုတ်ပြီးပါပြီ။"
          : "Generated benchmark variance & pricing insight report."
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.name === "AbortError"
          ? lang === "my"
            ? "သုံးသပ်မှု အချိန်ကြာမြင့်သွားပါသည်။ ထပ်မံကြိုးစားကြည့်ပါ။"
            : "Analysis timed out. Please try again."
          : err instanceof Error
          ? err.message
          : "Failed to analyze benchmarks.";
      setAnalysisError(msg);
    } finally {
      window.clearTimeout(timer);
      setIsRunningAnalysis(false);
    }
  };

  const handleAddManualQuote = async () => {
    const nowIso = new Date().toISOString();
    const blank: ActualWorkshopEstimate = {
      id: `ae_manual_${Date.now().toString(36)}`,
      workshopName: workshops[0]?.name || "Partner Workshop",
      grade: workshops[0]?.grade || "A",
      vehicleMakeModel: "Toyota Hilux Revo",
      vehicleYear: "2021",
      quoteDate: nowIso.slice(0, 10),
      quoteRef: `Q-${Math.floor(1000 + Math.random() * 9000)}`,
      sourceFileName: "Manual Entry",
      updatedAt: nowIso,
      partsSubtotalMMK: 0,
      laborSubtotalMMK: 450000,
      paintSubtotalMMK: 0,
      totalMMK: 450000,
      summaryEn: "Actual repair quotation entered manually.",
      summaryMy: "ကိုယ်တိုင်ထည့်သွင်းထားသော တကယ့်ပြင်ဆင်မှု Estimate",
      items: [
        {
          id: `ae-row-${Date.now()}`,
          itemNameEn: "Front Bumper Repair & Spray",
          itemNameMy: "အရှေ့ဘန်ဘာပြင်နှင့် ဆေးမှုတ်",
          panelCode: "BMP-FR",
          category: "Paint & Body",
          action: "Repair & Spray Paint",
          partPriceMMK: 0,
          bodyLaborMMK: 150000,
          paintLaborMMK: 300000,
          paintMaterialMMK: 0,
          totalMMK: 450000,
          notes: "",
        },
      ],
    };
    const saved = await onSaveActualEstimate(blank);
    const targetId = saved?.id || blank.id;
    onSelectEstimateId(targetId);
  };

  const handleSaveDraft = async () => {
    if (!draft) return;
    setIsSavingDraft(true);
    try {
      const normalized = recalculateEstimateTotals({
        ...draft,
        updatedAt: new Date().toISOString(),
      });
      const saved = await onSaveActualEstimate(normalized);
      if (saved) {
        setDraft(saved);
        onSelectEstimateId(saved.id);
      }
      setIsDirty(false);
      showBanner(
        "ok",
        lang === "my"
          ? "Estimate စာရင်း ပြင်ဆင်မှုကို သိမ်းဆည်းပြီးပါပြီ။"
          : "Actual repair estimate saved."
      );
    } finally {
      setIsSavingDraft(false);
    }
  };

  const updateDraftMeta = (patch: Partial<ActualWorkshopEstimate>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    setIsDirty(true);
  };

  const updateDraftItem = (
    itemId: string,
    field: keyof ActualEstimateLineItem,
    value: string | number
  ) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const updatedItems = prev.items.map((it) => {
        if (it.id !== itemId) return it;
        const next = { ...it, [field]: value };
        if (
          field === "partPriceMMK" ||
          field === "bodyLaborMMK" ||
          field === "paintLaborMMK" ||
          field === "paintMaterialMMK"
        ) {
          next.totalMMK =
            (Number(next.partPriceMMK) || 0) +
            (Number(next.bodyLaborMMK) || 0) +
            (Number(next.paintLaborMMK) || 0) +
            (Number(next.paintMaterialMMK) || 0);
        }
        return next;
      });
      return recalculateEstimateTotals({ ...prev, items: updatedItems });
    });
    setIsDirty(true);
  };

  const addDraftRow = () => {
    setDraft((prev) => {
      if (!prev) return prev;
      const newRow: ActualEstimateLineItem = {
        id: `ae-row-${Date.now()}`,
        itemNameEn: "Panel Dent & Spray",
        itemNameMy: "ဘော်ဒီပြင်နှင့် ဆေးမှုတ်",
        panelCode: "PNL-BASE",
        category: "Paint & Body",
        action: "Repair & Spray Paint",
        partPriceMMK: 0,
        bodyLaborMMK: 150000,
        paintLaborMMK: 250000,
        paintMaterialMMK: 0,
        totalMMK: 400000,
        notes: "",
      };
      return recalculateEstimateTotals({
        ...prev,
        items: [newRow, ...prev.items],
      });
    });
    setIsDirty(true);
  };

  const deleteDraftRow = (itemId: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return recalculateEstimateTotals({
        ...prev,
        items: prev.items.filter((it) => it.id !== itemId),
      });
    });
    setIsDirty(true);
  };

  const matchedWsForDraft = draft
    ? findMatchingWorkshop(draft.workshopName, workshops)
    : null;

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200/90 rounded-2xl px-5 py-4 shadow-[0_1px_2px_rgba(11,31,38,0.03)]">
          <div className="text-xs font-medium text-slate-500">
            {lang === "my"
              ? "စုဆောင်းထားသော တကယ့် Estimate ဖိုင်များ"
              : "Collected Actual Repair Quotes"}
          </div>
          <div className="text-2xl font-bold font-mono-tabular text-[#0B2229] mt-1">
            {kpiStats.count}{" "}
            <span className="text-xs font-normal text-slate-500">
              {lang === "my" ? "စောင်" : "quotes"}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl px-5 py-4 shadow-[0_1px_2px_rgba(11,31,38,0.03)]">
          <div className="text-xs font-medium text-slate-500">
            {lang === "my"
              ? "တစ်စီးလျှင် ပျမ်းမျှပြင်ဆင်စရိတ် (Actual)"
              : "Average Actual Repair Total"}
          </div>
          <div className="text-2xl font-bold font-mono-tabular text-[#0F766E] mt-1">
            {formatMMK(kpiStats.avgTotalMMK)}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl px-5 py-4 shadow-[0_1px_2px_rgba(11,31,38,0.03)]">
          <div className="text-xs font-medium text-slate-500">
            {lang === "my"
              ? "အခြေခံဈေးနှုန်းနှင့် ကွာဟချက် (Variance)"
              : "Avg Variance vs Basic Rate Cards"}
          </div>
          <div className="mt-1 flex items-center gap-2">
            {kpiStats.avgVariancePct === null ? (
              <span className="text-sm font-medium text-slate-400">—</span>
            ) : (
              <span
                className={`inline-flex items-center gap-1 text-2xl font-bold font-mono-tabular ${
                  kpiStats.avgVariancePct > 10
                    ? "text-amber-700"
                    : kpiStats.avgVariancePct < 0
                    ? "text-emerald-700"
                    : "text-[#0B2229]"
                }`}
              >
                {kpiStats.avgVariancePct >= 0 ? (
                  <TrendingUp className="w-4 h-4" />
                ) : (
                  <TrendingDown className="w-4 h-4" />
                )}
                {kpiStats.avgVariancePct > 0
                  ? `+${kpiStats.avgVariancePct}%`
                  : `${kpiStats.avgVariancePct}%`}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* AI Variance & Pricing Benchmark Report Card */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 space-y-4 shadow-[0_1px_3px_rgba(11,31,38,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h3 className="text-sm sm:text-base font-semibold text-[#0B2229] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#0E7490] shrink-0" />
              <span>
                {lang === "my"
                  ? "အခြေခံဈေးနှုန်း vs တကယ့် Estimate စျေးနှုန်း နှိုင်းယှဉ်သုံးသပ်ချက်"
                  : "Basic Price Lists vs. Actual Repair Estimates — AI Pricing Review"}
              </span>
            </h3>
            <p className="text-xs sm:text-sm text-slate-600">
              {lang === "my"
                ? "Workshop ၂၈ ခု၏ အခြေခံနှုန်းထားများနှင့် တကယ့်ကားပြင်ဆင်မှု Estimate များကို တိုက်ဆိုင်စစ်ဆေးပြီး သင့်တော်သော FNIG စံနှုန်းသစ်များကို အကြံပြုပေးပါမည်။"
                : "Compare all workshop basic rate cards against collected real repair bills to uncover price markups and generate updated Grade A/B/C catalog rates."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isSignedIn && unsyncedCount > 0 && (
              <button
                type="button"
                disabled={isSyncingLocalCloud}
                onClick={handleSyncLocalToCloud}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
              >
                {isSyncingLocalCloud ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                {lang === "my"
                  ? `Cloud သို့ (${unsyncedCount}) စောင် တင်မည်`
                  : `Sync ${unsyncedCount} to Cloud`}
              </button>
            )}
            <button
              type="button"
              onClick={onTriggerUploadActual}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-[#0B2229] text-xs font-semibold hover:bg-slate-50 cursor-pointer shadow-2xs"
            >
              <Upload className="w-3.5 h-3.5 text-[#0F766E]" />
              {lang === "my"
                ? "Estimate PDF/ပုံ တင်မည်"
                : "Upload Actual Quotes"}
            </button>
            <button
              type="button"
              disabled={actualEstimates.length === 0 || isRunningAnalysis}
              onClick={handleRunBenchmarkAnalysis}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0E7490] text-white text-xs sm:text-sm font-semibold hover:bg-[#0B5E75] disabled:opacity-50 cursor-pointer shadow-xs transition-colors"
            >
              {isRunningAnalysis ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>
                {isRunningAnalysis
                  ? lang === "my"
                    ? "နှိုင်းယှဉ်သုံးသပ်နေသည်..."
                    : "Analyzing Benchmarks..."
                  : lang === "my"
                  ? "AI ဖြင့် ဈေးနှုန်းနှိုင်းယှဉ် သုံးသပ်ချက်ထုတ်မည်"
                  : "Analyze Price Variance & Recommend Rates"}
              </span>
            </button>
          </div>
        </div>

        {analysisError && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{analysisError}</span>
          </div>
        )}

        {benchmarkReport && (
          <div className="border-t border-slate-200/80 pt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#F7F9FA] border border-slate-200/90 rounded-xl p-4">
              <div className="space-y-1 max-w-3xl">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>
                    {lang === "my" ? "သုံးသပ်ထားသော Estimate:" : "Quotes Analyzed:"}{" "}
                    <strong className="text-[#0B2229] font-mono-tabular">
                      {benchmarkReport.totalQuotesAnalyzed}
                    </strong>
                  </span>
                  <span>·</span>
                  <span
                    className={`font-semibold font-mono-tabular ${
                      benchmarkReport.avgVariancePctVsBasic > 10
                        ? "text-amber-700"
                        : "text-[#0F766E]"
                    }`}
                  >
                    {lang === "my" ? "ပျမ်းမျှကွာဟချက်:" : "Avg Variance:"}{" "}
                    {benchmarkReport.avgVariancePctVsBasic > 0
                      ? `+${benchmarkReport.avgVariancePctVsBasic}%`
                      : `${benchmarkReport.avgVariancePctVsBasic}%`}
                  </span>
                  <span>·</span>
                  <span className="font-mono-tabular">
                    {new Date(benchmarkReport.generatedAt).toLocaleDateString()}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[#0B2229] leading-relaxed">
                  {lang === "my"
                    ? benchmarkReport.executiveSummaryMy
                    : benchmarkReport.executiveSummaryEn}
                </p>
              </div>

              {benchmarkReport.recommendations.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const updatedCount = onApplyRecommendationsToCatalog(
                      benchmarkReport.recommendations
                    );
                    showBanner(
                      "ok",
                      lang === "my"
                        ? `အကြံပြုဈေးနှုန်း (${updatedCount}) မျိုးကို FNIG စာရင်းသို့ ထည့်သွင်းပြီးပါပြီ။${
                            isAdmin
                              ? " ရုံးစက်အားလုံးသို့ ဖြန့်ဝေရန် 'Cloud သို့ ဈေးနှုန်းတင်မည်' ကိုနှိပ်ပါ။"
                              : ""
                          }`
                        : `Applied ${updatedCount} recommended rate(s) to the Parts & Panel catalog.`
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D5F59] cursor-pointer shrink-0 shadow-2xs"
                >
                  <Check className="w-3.5 h-3.5" />
                  {lang === "my"
                    ? "အကြံပြုနှုန်းထားများကို စာရင်းသို့ Update လုပ်မည်"
                    : "Apply Recommended Rates to Catalog"}
                </button>
              )}
            </div>

            {(lang === "my"
              ? benchmarkReport.keyFindingsMy
              : benchmarkReport.keyFindingsEn
            ).length > 0 && (
              <ul className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-slate-700">
                {(lang === "my"
                  ? benchmarkReport.keyFindingsMy
                  : benchmarkReport.keyFindingsEn
                ).map((finding, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 bg-[#F8FAFB] border border-slate-200/80 rounded-xl px-3.5 py-2.5"
                  >
                    <span className="font-mono-tabular font-semibold text-[#0E7490]">
                      {idx + 1}.
                    </span>
                    <span>{finding}</span>
                  </li>
                ))}
              </ul>
            )}

            {benchmarkReport.recommendations.length > 0 && (
              <div className="overflow-x-auto border border-slate-200/90 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F7F9FA] border-b border-slate-200/90 font-semibold text-slate-600">
                      <th className="py-2.5 px-2.5">{t.partCode}</th>
                      <th className="py-2.5 px-2.5">
                        {lang === "my" ? "အစိတ်အပိုင်း" : "Item"}
                      </th>
                      <th className="py-2.5 px-2 text-center">
                        {lang === "my" ? "နမူနာ" : "Samples"}
                      </th>
                      <th className="py-2.5 px-2.5 text-right">
                        {lang === "my"
                          ? "ပျမ်းမျှတကယ့်ပစ္စည်း"
                          : "Avg Actual Part"}
                      </th>
                      <th className="py-2.5 px-2.5 text-right">
                        {lang === "my"
                          ? "ပျမ်းမျှတကယ့်လက်ခ"
                          : "Avg Actual Labor"}
                      </th>
                      <th className="py-2.5 px-2.5 text-right text-[#0F766E]">
                        Grade A (P / L)
                      </th>
                      <th className="py-2.5 px-2.5 text-right text-[#0B2229]">
                        Grade B (P / L)
                      </th>
                      <th className="py-2.5 px-2.5 text-right text-amber-800">
                        Grade C (P / L)
                      </th>
                      <th className="py-2.5 px-2.5">
                        {lang === "my" ? "သုံးသပ်ချက်" : "Rationale"}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {benchmarkReport.recommendations.map((rec, idx) => (
                      <tr key={`${rec.panelCode}-${idx}`} className="hover:bg-[#F7F9FA]/80">
                        <td className="py-2 px-2.5 font-mono-tabular font-semibold text-[#0B2229] whitespace-nowrap">
                          {rec.panelCode}
                        </td>
                        <td className="py-2 px-2.5 font-medium text-[#0B2229]">
                          {lang === "my" ? rec.itemNameMy : rec.itemNameEn}
                        </td>
                        <td className="py-2 px-2 text-center font-mono-tabular text-slate-600">
                          {rec.sampleCount}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono-tabular text-slate-700 whitespace-nowrap">
                          {rec.avgActualPartMMK.toLocaleString("en-US")}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono-tabular text-slate-700 whitespace-nowrap">
                          {rec.avgActualLaborMMK.toLocaleString("en-US")}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono-tabular text-[#0F766E] font-medium whitespace-nowrap">
                          {rec.recommendedGradeAPartMMK.toLocaleString("en-US")} /{" "}
                          {rec.recommendedGradeALaborMMK.toLocaleString("en-US")}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono-tabular text-[#0B2229] whitespace-nowrap">
                          {rec.recommendedGradeBPartMMK.toLocaleString("en-US")} /{" "}
                          {rec.recommendedGradeBLaborMMK.toLocaleString("en-US")}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono-tabular text-amber-800 whitespace-nowrap">
                          {rec.recommendedGradeCPartMMK.toLocaleString("en-US")} /{" "}
                          {rec.recommendedGradeCLaborMMK.toLocaleString("en-US")}
                        </td>
                        <td className="py-2 px-2.5 text-slate-600 max-w-xs">
                          {lang === "my" ? rec.rationaleMy : rec.rationaleEn}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Master-Detail Collected Actual Estimates */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left List */}
        <div className="lg:col-span-4 bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(11,31,38,0.04)]">
          <div className="p-3 border-b border-slate-200/80 flex items-center gap-2 bg-[#F7F9FA]">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  lang === "my"
                    ? "ဝပ်ရှော့၊ ကားအမျိုးအစား ရှာရန်..."
                    : "Search workshop or vehicle..."
                }
                className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
              />
            </div>
            <button
              type="button"
              onClick={handleAddManualQuote}
              title={lang === "my" ? "ကိုယ်တိုင် Estimate ထည့်မည်" : "Add quote manually"}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#0B2229] text-white text-xs font-semibold hover:bg-[#12333D] cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{lang === "my" ? "အသစ်" : "Add"}</span>
            </button>
          </div>

          {filteredEstimates.length === 0 ? (
            <div className="p-6 text-center space-y-2 text-xs text-slate-500">
              <p>
                {lang === "my"
                  ? "တကယ့်ကားပြင်ဆင်မှု Estimate ဖိုင်များ မထည့်သွင်းရသေးပါ။"
                  : "No actual repair estimates uploaded yet."}
              </p>
              <p>
                {lang === "my"
                  ? "အပေါ်ရှိ Batch Uploader တွင် 'တကယ့်ပြင်ဆင်မှု Estimate များ' ကိုရွေးပြီး စုထားသမျှ Estimate PDF/ဓာတ်ပုံများကို တင်သွင်းနိုင်ပါသည်။"
                  : "Switch the Batch Uploader above to 'Actual Repair Quotes' and upload all collected workshop quotations at once."}
              </p>
            </div>
          ) : (
            <div className="max-h-[580px] overflow-y-auto divide-y divide-slate-100">
              {filteredEstimates.map((est) => {
                const isActive = draft?.id === est.id;
                const variance = computeEstimateVariancePct(est, workshops, parts);
                return (
                  <div
                    key={est.id}
                    onClick={() => onSelectEstimateId(est.id)}
                    className={`p-3.5 flex items-start justify-between gap-2 cursor-pointer transition-colors ${
                      isActive
                        ? "bg-teal-50/80 ring-1 ring-inset ring-teal-700/20"
                        : "hover:bg-[#F7F9FA]"
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-xs sm:text-sm text-[#0B2229] truncate">
                          {est.vehicleMakeModel || "Vehicle Quote"}
                        </span>
                        <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700">
                          Grade {est.grade}
                        </span>
                        {variance !== null && (
                          <span
                            className={`text-[11px] font-mono-tabular font-semibold px-1.5 py-0.5 rounded-md ${
                              variance > 12
                                ? "bg-amber-100 text-amber-800"
                                : variance < 0
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-teal-100 text-[#0F766E]"
                            }`}
                          >
                            {variance > 0 ? `+${variance}%` : `${variance}%`}
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-medium text-slate-700 truncate">
                        {est.workshopName}
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-2 font-mono-tabular">
                        <span>{est.quoteDate || "-"}</span>
                        <span>·</span>
                        <span className="font-semibold text-[#0B2229]">
                          {formatMMK(est.totalMMK)}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onDeleteActualEstimate(est.id);
                      }}
                      title="Delete estimate"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Detail Editor + Live Basic Rate Comparison */}
        <div className="lg:col-span-8 bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(11,31,38,0.04)]">
          {!draft ? (
            <div className="p-8 text-center text-sm text-slate-500">
              {lang === "my"
                ? "အသေးစိတ်နှင့် ဈေးနှုန်းကွာဟချက် စစ်ဆေးလိုသော Estimate ကို ဘယ်ဘက်မှ ရွေးချယ်ပါ သို့မဟုတ် PDF/ပုံ တင်သွင်းပါ။"
                : "Select an actual repair quote on the left or upload PDF/image quotations to inspect line-item variance against workshop basic rates."}
            </div>
          ) : (
            <div>
              <div className="p-4 border-b border-slate-200/80 space-y-3 bg-[#F7F9FA]/60">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1 min-w-[260px]">
                    <input
                      type="text"
                      value={draft.workshopName}
                      onChange={(e) =>
                        updateDraftMeta({ workshopName: e.target.value })
                      }
                      placeholder="Workshop Name"
                      className="text-sm font-bold text-[#0B2229] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                    />
                    <input
                      type="text"
                      value={draft.vehicleMakeModel}
                      onChange={(e) =>
                        updateDraftMeta({ vehicleMakeModel: e.target.value })
                      }
                      placeholder="Vehicle Make & Model"
                      className="text-sm font-medium text-[#0B2229] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                    />
                    <div className="flex items-center gap-2">
                      <select
                        value={draft.grade}
                        onChange={(e) =>
                          updateDraftMeta({ grade: e.target.value as PartGrade })
                        }
                        className="px-2 py-1.5 text-xs font-semibold border border-slate-200 rounded-xl bg-white text-[#0B2229] focus:outline-none focus:border-[#0F766E]"
                      >
                        <option value="A">Grade A</option>
                        <option value="B">Grade B</option>
                        <option value="C">Grade C</option>
                      </select>
                      <input
                        type="text"
                        value={draft.quoteDate}
                        onChange={(e) =>
                          updateDraftMeta({ quoteDate: e.target.value })
                        }
                        placeholder="YYYY-MM-DD"
                        className="w-28 text-xs font-mono-tabular px-2 py-1.5 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={addDraftRow}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-[#0B2229] text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#0F766E]" />
                      {lang === "my" ? "စာကြောင်းထည့်မည်" : "Add Row"}
                    </button>
                    <button
                      type="button"
                      disabled={isSavingDraft}
                      onClick={handleSaveDraft}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                        isDirty
                          ? "bg-[#0F766E] text-white hover:bg-[#0D5F59]"
                          : "bg-[#0B2229] text-white hover:bg-[#12333D]"
                      }`}
                    >
                      {isSavingDraft ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      {lang === "my"
                        ? isSignedIn
                          ? "ပြင်ဆင်မှု Cloud သို့ သိမ်းမည်"
                          : "ပြင်ဆင်မှု သိမ်းမည်"
                        : isSignedIn
                        ? "Save Changes to Cloud"
                        : "Save Changes"}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>
                      {lang === "my" ? "ပစ္စည်း:" : "Parts:"}{" "}
                      <strong className="font-mono-tabular text-[#0B2229]">
                        {formatMMK(draft.partsSubtotalMMK)}
                      </strong>
                    </span>
                    <span>
                      {lang === "my" ? "လက်ခ:" : "Labor:"}{" "}
                      <strong className="font-mono-tabular text-[#0B2229]">
                        {formatMMK(draft.laborSubtotalMMK)}
                      </strong>
                    </span>
                    <span>
                      {lang === "my" ? "စုစုပေါင်း:" : "Total:"}{" "}
                      <strong className="font-mono-tabular text-[#0F766E]">
                        {formatMMK(draft.totalMMK)}
                      </strong>
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    {matchedWsForDraft
                      ? lang === "my"
                        ? `အခြေခံနှုန်း တိုက်ဆိုင်စစ်ဆေးနေသည်: ${matchedWsForDraft.name}`
                        : `Comparing against basic card: ${matchedWsForDraft.name}`
                      : lang === "my"
                      ? `FNIG Grade ${draft.grade} စံနှုန်းဖြင့် တိုက်ဆိုင်စစ်ဆေးနေသည်`
                      : `Comparing against FNIG Grade ${draft.grade} default rates`}
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F7F9FA] border-b border-slate-200/90 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-2.5">
                        {lang === "my" ? "အမည် (EN / MY)" : "Line Item"}
                      </th>
                      <th className="py-2.5 px-2">{t.partCode}</th>
                      <th className="py-2.5 px-2">{t.colAction}</th>
                      <th className="py-2.5 px-2 text-right">
                        {lang === "my" ? "ပစ္စည်းဖိုး" : "Part"}
                      </th>
                      <th className="py-2.5 px-2 text-right">
                        {lang === "my" ? "ဘော်ဒီ" : "Body"}
                      </th>
                      <th className="py-2.5 px-2 text-right">
                        {lang === "my" ? "ဆေးလက်ခ" : "Paint"}
                      </th>
                      <th className="py-2.5 px-2.5 text-right text-[#0B2229]">
                        {lang === "my" ? "စုစုပေါင်း" : "Total MMK"}
                      </th>
                      <th className="py-2.5 px-2.5 text-right">
                        {lang === "my" ? "အခြေခံနှင့် ကွာဟချက်" : "vs Basic Rate"}
                      </th>
                      <th className="py-2.5 px-2 text-center w-9"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {draft.items.map((row) => {
                      const cmp = findBaselineComparisonMMK(
                        row,
                        draft.grade,
                        matchedWsForDraft,
                        parts
                      );
                      const diffPct =
                        cmp && cmp.basicMMK > 0
                          ? Math.round(
                              ((row.totalMMK - cmp.basicMMK) / cmp.basicMMK) * 100
                            )
                          : null;

                      return (
                        <tr key={row.id} className="hover:bg-[#F7F9FA]/80">
                          <td className="py-2 px-2.5 space-y-1">
                            <input
                              type="text"
                              value={row.itemNameEn}
                              onChange={(e) =>
                                updateDraftItem(row.id, "itemNameEn", e.target.value)
                              }
                              className="w-40 text-xs font-medium text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-0.5 focus:outline-none block"
                            />
                            <input
                              type="text"
                              value={row.itemNameMy}
                              onChange={(e) =>
                                updateDraftItem(row.id, "itemNameMy", e.target.value)
                              }
                              className="w-40 text-[11px] text-slate-600 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-0.5 focus:outline-none block"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <select
                              value={row.panelCode || "CUSTOM"}
                              onChange={(e) =>
                                updateDraftItem(row.id, "panelCode", e.target.value)
                              }
                              className="font-mono-tabular text-[11px] text-[#0B2229] bg-[#FAFBFC] border border-slate-200 rounded-lg px-1.5 py-1 focus:outline-none focus:border-[#0F766E]"
                            >
                              {row.panelCode &&
                                !STANDARD_PANEL_CODES.includes(row.panelCode) && (
                                  <option value={row.panelCode}>
                                    {row.panelCode}
                                  </option>
                                )}
                              {STANDARD_PANEL_CODES.map((code) => (
                                <option key={code} value={code}>
                                  {code}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2 px-2">
                            <select
                              value={row.action}
                              onChange={(e) =>
                                updateDraftItem(
                                  row.id,
                                  "action",
                                  e.target.value as RepairAction
                                )
                              }
                              className="text-[11px] text-[#0B2229] bg-[#FAFBFC] border border-slate-200 rounded-lg px-1.5 py-1 focus:outline-none focus:border-[#0F766E]"
                            >
                              {REPAIR_ACTIONS.map((a) => (
                                <option key={a} value={a}>
                                  {a}
                                </option>
                              ))}
                            </select>
                          </td>
                          {(
                            [
                              "partPriceMMK",
                              "bodyLaborMMK",
                              "paintLaborMMK",
                            ] as const
                          ).map((field) => (
                            <td key={field} className="py-2 px-1.5 text-right">
                              <input
                                type="number"
                                min={0}
                                step={5000}
                                value={row[field]}
                                onChange={(e) =>
                                  updateDraftItem(
                                    row.id,
                                    field,
                                    Math.max(0, Number(e.target.value) || 0)
                                  )
                                }
                                className="w-20 text-right font-mono-tabular text-xs text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                              />
                            </td>
                          ))}
                          <td className="py-2 px-2.5 text-right font-mono-tabular font-semibold text-[#0B2229] whitespace-nowrap">
                            {row.totalMMK.toLocaleString("en-US")}
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono-tabular whitespace-nowrap">
                            {cmp ? (
                              <div className="space-y-0.5">
                                <div
                                  className={`font-semibold ${
                                    (diffPct || 0) > 12
                                      ? "text-amber-700"
                                      : (diffPct || 0) < 0
                                      ? "text-emerald-700"
                                      : "text-[#0F766E]"
                                  }`}
                                >
                                  {(diffPct || 0) > 0
                                    ? `+${diffPct}%`
                                    : `${diffPct}%`}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {lang === "my" ? "အခြေခံ:" : "Basic:"}{" "}
                                  {cmp.basicMMK.toLocaleString("en-US")}
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => deleteDraftRow(row.id)}
                              title="Delete row"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
