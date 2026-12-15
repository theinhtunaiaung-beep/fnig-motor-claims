import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  BookmarkCheck,
  Check,
  Copy,
  Download,
  FileText,
  Loader2,
  Plus,
  Printer,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import {
  ActualWorkshopEstimate,
  ClaimAssessment,
  ClaimFormState,
  EstimateLineItem,
  Language,
  PanelPaintRate,
  PartCatalogItem,
  PartGrade,
  RepairAction,
  UploadedPhoto,
  WorkshopProfile,
} from "../types/claims";
import { resolveGroundedLineItemPrices } from "../utils/pricingReferences";
import { formatLakhs, formatMMK, UI_TEXT } from "../i18n/translations";
import {
  downloadClaimReportHtml,
  printClaimReport,
} from "../utils/reportPrint";

interface EstimateReportProps {
  lang: Language;
  form: ClaimFormState;
  photos: UploadedPhoto[];
  assessment: ClaimAssessment | null;
  isLoading: boolean;
  errorMsg: string | null;
  partsCatalog: PartCatalogItem[];
  panelRates: PanelPaintRate[];
  workshops?: WorkshopProfile[];
  selectedWorkshop?: WorkshopProfile | null;
  actualEstimates?: ActualWorkshopEstimate[];
  isSignedIn: boolean;
  onRequireSignIn: () => void;
  onUpdateAssessment: (updated: ClaimAssessment) => void;
  onSaveClaim: (totals: {
    partsSubtotal: number;
    paintMaterialSubtotal: number;
    laborSubtotal: number;
    netTotal: number;
  }) => Promise<{ ok: boolean; error?: string }>;
}

const REPAIR_ACTIONS: RepairAction[] = [
  "Replace",
  "Repair & Spray Paint",
  "Polish / Blend",
  "Inspect / Align",
];

function getPartRatesForGrade(item: PartCatalogItem, grade: PartGrade) {
  if (grade === "A") {
    return { part: item.gradeA, labor: item.gradeALabor };
  }
  if (grade === "B") {
    return { part: item.gradeB, labor: item.gradeBLabor };
  }
  return { part: item.gradeC, labor: item.gradeCLabor };
}

export const EstimateReport: React.FC<EstimateReportProps> = ({
  lang,
  form,
  photos,
  assessment,
  isLoading,
  errorMsg,
  partsCatalog,
  panelRates,
  workshops = [],
  selectedWorkshop = null,
  actualEstimates = [],
  isSignedIn,
  onRequireSignIn,
  onUpdateAssessment,
  onSaveClaim,
}) => {
  const t = UI_TEXT[lang];
  const [isSaving, setIsSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);

  const totals = useMemo(() => {
    if (!assessment) {
      return {
        partsSubtotal: 0,
        paintMaterialSubtotal: 0,
        laborSubtotal: 0,
        grossTotal: 0,
        depreciationAmount: 0,
        taxAmount: 0,
        netTotal: 0,
        repairRatioPct: 0,
      };
    }

    const lineItems = Array.isArray(assessment.lineItems)
      ? assessment.lineItems
      : [];

    const partsSubtotal = lineItems.reduce(
      (sum, item) => sum + item.partPriceMMK * item.quantity,
      0
    );
    const paintMaterialSubtotal = lineItems.reduce(
      (sum, item) => sum + (item.paintMaterialMMK || 0) * item.quantity,
      0
    );
    const laborSubtotal = lineItems.reduce(
      (sum, item) => sum + item.laborPriceMMK * item.quantity,
      0
    );
    const grossTotal = partsSubtotal + paintMaterialSubtotal + laborSubtotal;
    const depreciationAmount = Math.round(
      partsSubtotal * (Math.max(0, form.depreciationPct) / 100)
    );
    const afterDepAndDeductible = Math.max(
      0,
      grossTotal - depreciationAmount - Math.max(0, form.deductibleMMK)
    );
    const taxAmount = form.includeCommercialTax
      ? Math.round(afterDepAndDeductible * 0.05)
      : 0;
    const netTotal = afterDepAndDeductible + taxAmount;
    const repairRatioPct =
      form.marketValueMMK > 0
        ? Math.min(999, Math.round((grossTotal / form.marketValueMMK) * 100))
        : 0;

    return {
      partsSubtotal,
      paintMaterialSubtotal,
      laborSubtotal,
      grossTotal,
      depreciationAmount,
      taxAmount,
      netTotal,
      repairRatioPct,
    };
  }, [
    assessment,
    form.depreciationPct,
    form.deductibleMMK,
    form.includeCommercialTax,
    form.marketValueMMK,
  ]);

  const updateLineItem = (
    itemId: string,
    patch: Partial<EstimateLineItem>
  ) => {
    if (!assessment) return;
    const nextItems = assessment.lineItems.map((item) =>
      item.id === itemId ? { ...item, ...patch } : item
    );
    onUpdateAssessment({ ...assessment, lineItems: nextItems });
  };

  const findCatalogMatch = (item: EstimateLineItem): PartCatalogItem | undefined =>
    partsCatalog.find(
      (p) =>
        p.code.toLowerCase() === item.partCode.toLowerCase() ||
        p.nameEn.toLowerCase() === item.itemNameEn.toLowerCase()
    );

  const isBumperRow = (item: EstimateLineItem): boolean =>
    item.partCode.startsWith("BMP-") ||
    item.itemNameEn.toLowerCase().includes("bumper") ||
    item.itemNameMy.includes("ဘန်ဘာ");

  const isRearBumperRow = (item: EstimateLineItem): boolean =>
    item.partCode.startsWith("BMP-RR") ||
    item.itemNameEn.toLowerCase().includes("rear bumper") ||
    item.itemNameMy.includes("နောက်ဘန်ဘာ");

  const isHalfBumperRow = (item: EstimateLineItem): boolean =>
    item.partCode.endsWith("-HALF");

  const handleBumperScopeChange = (
    item: EstimateLineItem,
    scope: "half" | "full"
  ) => {
    if (!assessment) return;
    const isRear = isRearBumperRow(item);
    const fullCode = isRear ? "BMP-RR" : "BMP-FR";
    const halfCode = isRear ? "BMP-RR-HALF" : "BMP-FR-HALF";

    const fullCatalog = partsCatalog.find((p) => p.code === fullCode);
    const halfCatalog = partsCatalog.find((p) => p.code === halfCode);

    if (scope === "half") {
      const nextAction: RepairAction =
        item.recommendedAction === "Replace"
          ? "Repair & Spray Paint"
          : item.recommendedAction;

      const groundedHalf = resolveGroundedLineItemPrices({
        partCode: halfCode,
        itemNameEn: halfCatalog?.nameEn || "Front Bumper - Half",
        recommendedAction: nextAction,
        grade: item.recommendedGrade,
        aiPartPrice: 0,
        aiPaintMaterial: 0,
        aiLaborPrice: 0,
        selectedWorkshop,
        workshops,
        actualEstimates,
        partsCatalog,
        panelRates,
        vehicleMakeModel:
          form.makeModel || assessment.detectedVehicle?.makeModel || "",
      });

      const groundedFull = resolveGroundedLineItemPrices({
        partCode: fullCode,
        itemNameEn: fullCatalog?.nameEn || "Front Bumper Cover",
        recommendedAction: "Repair & Spray Paint",
        grade: item.recommendedGrade,
        aiPartPrice: 0,
        aiPaintMaterial: 0,
        aiLaborPrice: 0,
        selectedWorkshop,
        workshops,
        actualEstimates,
        partsCatalog,
        panelRates,
        vehicleMakeModel:
          form.makeModel || assessment.detectedVehicle?.makeModel || "",
      });

      const labor =
        groundedHalf.laborPriceMMK > 0
          ? groundedHalf.laborPriceMMK
          : groundedFull.laborPriceMMK > 0
          ? Math.round(groundedFull.laborPriceMMK / 2)
          : Math.round(item.laborPriceMMK / 2);

      updateLineItem(item.id, {
        partCode: halfCode,
        itemNameEn: halfCatalog
          ? halfCatalog.nameEn
          : isRear
          ? "Rear Bumper - Half / One-Side (LH or RH)"
          : "Front Bumper - Half / One-Side (LH or RH)",
        itemNameMy: halfCatalog
          ? halfCatalog.nameMy
          : isRear
          ? "နောက်ဘန်ဘာ တစ်ပိုင်း (ဘယ် သို့မဟုတ် ညာ)"
          : "ရှေ့ဘန်ဘာ တစ်ပိုင်း (ဘယ် သို့မဟုတ် ညာ)",
        recommendedAction: nextAction,
        partPriceMMK: 0,
        laborPriceMMK: labor,
      });
    } else {
      const groundedFull = resolveGroundedLineItemPrices({
        partCode: fullCode,
        itemNameEn: fullCatalog?.nameEn || "Front Bumper Cover",
        recommendedAction: item.recommendedAction,
        grade: item.recommendedGrade,
        aiPartPrice: 0,
        aiPaintMaterial: 0,
        aiLaborPrice: 0,
        selectedWorkshop,
        workshops,
        actualEstimates,
        partsCatalog,
        panelRates,
        vehicleMakeModel:
          form.makeModel || assessment.detectedVehicle?.makeModel || "",
      });

      updateLineItem(item.id, {
        partCode: fullCode,
        itemNameEn: fullCatalog
          ? fullCatalog.nameEn
          : isRear
          ? "Rear Bumper Cover (Full Bumper)"
          : "Front Bumper Cover (Full Bumper)",
        itemNameMy: fullCatalog
          ? fullCatalog.nameMy
          : isRear
          ? "နောက်ဘန်ဘာ (တစ်ချောင်း)"
          : "ရှေ့ဘန်ဘာ (တစ်ချောင်း)",
        partPriceMMK:
          item.recommendedAction === "Replace"
            ? groundedFull.partPriceMMK
            : 0,
        paintMaterialMMK:
          groundedFull.paintMaterialMMK || item.paintMaterialMMK,
        laborPriceMMK:
          groundedFull.laborPriceMMK || item.laborPriceMMK * 2,
      });
    }
  };

  const handleGradeChange = (item: EstimateLineItem, newGrade: PartGrade) => {
    if (!assessment) return;
    const grounded = resolveGroundedLineItemPrices({
      partCode: item.partCode,
      itemNameEn: item.itemNameEn,
      recommendedAction: item.recommendedAction,
      grade: newGrade,
      aiPartPrice: 0,
      aiPaintMaterial: 0,
      aiLaborPrice: 0,
      selectedWorkshop,
      workshops,
      actualEstimates,
      partsCatalog,
      panelRates,
      vehicleMakeModel:
        form.makeModel || assessment.detectedVehicle?.makeModel || "",
    });

    updateLineItem(item.id, {
      recommendedGrade: newGrade,
      partPriceMMK:
        item.recommendedAction === "Replace"
          ? grounded.partPriceMMK || item.partPriceMMK
          : 0,
      paintMaterialMMK: grounded.paintMaterialMMK || item.paintMaterialMMK,
      laborPriceMMK: grounded.laborPriceMMK || item.laborPriceMMK,
    });
  };

  const handleActionChange = (
    item: EstimateLineItem,
    newAction: RepairAction
  ) => {
    if (!assessment) return;
    const matchedCatalog = findCatalogMatch(item);
    const nextPartCode =
      newAction === "Replace" && item.partCode.endsWith("-HALF")
        ? isRearBumperRow(item)
          ? "BMP-RR"
          : "BMP-FR"
        : item.partCode;

    const grounded = resolveGroundedLineItemPrices({
      partCode: nextPartCode,
      itemNameEn: item.itemNameEn,
      recommendedAction: newAction,
      grade: item.recommendedGrade,
      aiPartPrice: 0,
      aiPaintMaterial: 0,
      aiLaborPrice: 0,
      selectedWorkshop,
      workshops,
      actualEstimates,
      partsCatalog,
      panelRates,
      vehicleMakeModel:
        form.makeModel || assessment.detectedVehicle?.makeModel || "",
    });

    let nextLabor = grounded.laborPriceMMK || item.laborPriceMMK;
    if (
      newAction !== "Replace" &&
      newAction !== "Repair & Spray Paint" &&
      grounded.laborPriceMMK === 0 &&
      matchedCatalog
    ) {
      nextLabor = Math.round(
        getPartRatesForGrade(matchedCatalog, item.recommendedGrade).labor * 0.4
      );
    }

    updateLineItem(item.id, {
      partCode: nextPartCode,
      recommendedAction: newAction,
      partPriceMMK: newAction === "Replace" ? grounded.partPriceMMK : 0,
      paintMaterialMMK: grounded.paintMaterialMMK || item.paintMaterialMMK,
      laborPriceMMK: nextLabor,
    });
  };

  const handleAddLineItem = () => {
    if (!assessment) return;
    const baseline = partsCatalog.find((p) => p.code === "PNL-BASE");
    const baselineLabor = baseline
      ? getPartRatesForGrade(baseline, form.preferredGrade).labor
      : 140000;

    const newItem: EstimateLineItem = {
      id: `line-${Date.now()}`,
      partCode: "CUSTOM",
      itemNameEn: "Additional Panel / Part",
      itemNameMy: "ထပ်တိုးပြင်ဆင်မှု / အပိုပစ္စည်း",
      category: "Body / Exterior",
      damageDescriptionEn: "Workshop added item",
      damageDescriptionMy: "ဝပ်ရှော့မှ ထပ်တိုးထည့်သွင်းချက်",
      recommendedAction: "Replace",
      recommendedGrade: form.preferredGrade,
      quantity: 1,
      partPriceMMK: 150000,
      paintMaterialMMK: 0,
      laborPriceMMK: baselineLabor,
      photoIndex: 1,
    };
    onUpdateAssessment({
      ...assessment,
      lineItems: [...assessment.lineItems, newItem],
    });
  };

  const handleDeleteLineItem = (itemId: string) => {
    if (!assessment) return;
    onUpdateAssessment({
      ...assessment,
      lineItems: assessment.lineItems.filter((i) => i.id !== itemId),
    });
  };

  const handleSave = async () => {
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    setSaveError(null);
    setIsSaving(true);
    try {
      const result = await onSaveClaim({
        partsSubtotal: totals.partsSubtotal,
        paintMaterialSubtotal: totals.paintMaterialSubtotal,
        laborSubtotal: totals.laborSubtotal,
        netTotal: totals.netTotal,
      });
      if (result.ok) {
        setSavedNotice(true);
        setTimeout(() => setSavedNotice(false), 2600);
      } else {
        setSaveError(
          result.error ||
            (lang === "my"
              ? "Cloud သို့ သိမ်းဆည်း၍မရပါ။ ထပ်မံကြိုးစားပါ။"
              : "Could not save claim to cloud. Please try again.")
        );
      }
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : lang === "my"
          ? "Cloud သို့ သိမ်းဆည်း၍မရပါ။ ထပ်မံကြိုးစားပါ။"
          : "Could not save claim to cloud. Please try again."
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handlePrintPdf = () => {
    if (!assessment) return;
    printClaimReport({
      lang,
      form,
      assessment,
      totals,
    });
  };

  const handleDownloadReport = () => {
    if (!assessment) return;
    downloadClaimReportHtml({
      lang,
      form,
      assessment,
      totals,
    });
  };

  const handleCopySummary = async () => {
    if (!assessment) return;
    const itemLines = assessment.lineItems.map((it, idx) => {
      const sub =
        (it.partPriceMMK + (it.paintMaterialMMK || 0) + it.laborPriceMMK) *
        it.quantity;
      const name = lang === "my" ? it.itemNameMy : it.itemNameEn;
      return `${idx + 1}. ${name} (${it.recommendedAction} · Grade ${
        it.recommendedGrade
      }) — Part: ${formatMMK(
        it.partPriceMMK * it.quantity
      )} | Paint+Spray Labor: ${formatMMK(
        ((it.paintMaterialMMK || 0) + it.laborPriceMMK) * it.quantity
      )} | Subtotal: ${formatMMK(sub)}`;
    });

    const lines = [
      `FNIG Motor Claims AI Studio — ${form.claimRef}`,
      `Staff: ${form.staffName || "-"} | Insured: ${form.insuredName || "-"}`,
      `Vehicle: ${form.makeModel || assessment.detectedVehicle?.makeModel || "-"} (${
        form.year || "-"
      }) | Plate: ${form.licensePlate || "-"} | Severity: ${
        assessment.severityLevel || "-"
      }`,
      "---",
      ...itemLines,
      "---",
      `Parts Cost: ${formatMMK(totals.partsSubtotal)}`,
      totals.paintMaterialSubtotal > 0
        ? `Paint Material Cost (ကားဆေးဖိုး): ${formatMMK(
            totals.paintMaterialSubtotal
          )}`
        : null,
      `Paint & Spray Labor Cost (ဆေးမှုတ်လက်ခ): ${formatMMK(
        totals.laborSubtotal
      )}`,
      `Gross Subtotal: ${formatMMK(totals.grossTotal)}`,
      form.depreciationPct > 0
        ? `Depreciation (${form.depreciationPct}%): -${formatMMK(
            totals.depreciationAmount
          )}`
        : null,
      form.deductibleMMK > 0
        ? `Excess / Deductible: -${formatMMK(form.deductibleMMK)}`
        : null,
      form.includeCommercialTax
        ? `Commercial Tax (5%): +${formatMMK(totals.taxAmount)}`
        : null,
      `Net Estimated Total: ${formatMMK(totals.netTotal)} (${formatLakhs(
        totals.netTotal,
        lang
      )})`,
    ]
      .filter(Boolean)
      .join("\n");

    try {
      await navigator.clipboard.writeText(lines);
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 2200);
    } catch {
      // Ignore clipboard failure silently
    }
  };

  const severityStyle = (level: ClaimAssessment["severityLevel"]) => {
    switch (level) {
      case "Minor":
        return "text-emerald-800 bg-emerald-50 border-emerald-200";
      case "Moderate":
        return "text-amber-800 bg-amber-50 border-amber-200";
      case "Severe":
      case "Total Loss Risk":
        return "text-red-800 bg-red-50 border-red-200";
      default:
        return "text-slate-800 bg-slate-50 border-slate-200";
    }
  };

  if (isLoading) {
    return (
      <div className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5 animate-pulse shadow-[0_1px_3px_rgba(11,31,38,0.04)]">
        <div className="flex items-center justify-between border-b border-slate-200/80 pb-4">
          <div className="space-y-2">
            <div className="h-5 w-64 bg-slate-200 rounded-lg" />
            <div className="h-3.5 w-44 bg-slate-100 rounded-lg" />
          </div>
          <div className="h-8 w-28 bg-slate-200 rounded-xl" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="h-20 bg-slate-100 rounded-xl" />
          <div className="h-20 bg-slate-100 rounded-xl" />
          <div className="h-20 bg-slate-100 rounded-xl" />
        </div>
        <div className="space-y-2.5">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="h-11 bg-slate-100 rounded-xl" />
          ))}
        </div>
        <p className="text-xs text-slate-500 text-center pt-2">
          {t.analyzingHint}
        </p>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="bg-white border border-red-200 rounded-2xl p-6 shadow-[0_1px_3px_rgba(11,31,38,0.04)]">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div>
            <h3 className="text-sm font-semibold text-red-900">
              {lang === "my"
                ? "AI စစ်ဆေးတွက်ချက်မှု မအောင်မြင်ပါ"
                : "Assessment Request Failed"}
            </h3>
            <p className="text-sm text-red-700 mt-1">{errorMsg}</p>
          </div>
        </div>
      </div>
    );
  }

  if (!assessment) {
    return (
      <div className="bg-white border border-slate-200/90 rounded-2xl p-10 text-center flex flex-col items-center justify-center min-h-[480px] shadow-[0_1px_3px_rgba(11,31,38,0.04)]">
        <div className="w-12 h-12 rounded-2xl bg-teal-50/80 border border-teal-700/15 flex items-center justify-center mb-4">
          <FileText className="w-6 h-6 text-[#0F766E]" />
        </div>
        <h3 className="text-base font-semibold text-[#0B2229]">
          {t.reportEmptyTitle}
        </h3>
        <p className="text-sm text-slate-500 max-w-md mt-1.5 leading-relaxed">
          {t.reportEmptyBody}
        </p>
      </div>
    );
  }

  const safetyFlags =
    lang === "my" ? assessment.safetyFlagsMy : assessment.safetyFlagsEn;

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(11,31,38,0.04)] print-container">
      {/* Top Action Toolbar (Hidden in print) */}
      <div className="no-print px-4 sm:px-5 py-3.5 bg-[#F7F9FA] border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs font-semibold text-slate-600 tracking-wide">
          {t.reportHeading}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopySummary}
            className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl border border-slate-200 bg-white text-[#0B2229] text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-2xs"
          >
            {copiedNotice ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-slate-500" />
            )}
            {copiedNotice ? t.copiedToast : t.btnCopySummary}
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl border border-teal-700/25 bg-teal-50/80 text-[#0F766E] text-xs font-semibold hover:bg-teal-100/80 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : savedNotice ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <BookmarkCheck className="w-3.5 h-3.5 text-[#0F766E]" />
            )}
            {isSaving
              ? t.btnSavingClaim
              : savedNotice
              ? t.savedToast
              : t.btnSaveClaim}
          </button>

          <button
            type="button"
            onClick={handleDownloadReport}
            className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl border border-slate-200 bg-white text-[#0B2229] text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-2xs"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            {t.btnDownloadReport}
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 sm:py-1.5 rounded-xl bg-[#0B2229] text-white text-xs font-semibold hover:bg-[#12333D] transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-2xs"
          >
            <Printer className="w-3.5 h-3.5" />
            {t.btnPrint}
          </button>
        </div>
      </div>

      {saveError && (
        <div className="no-print px-5 py-2.5 bg-red-50 border-b border-red-200 text-xs text-red-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}

      {/* Report Document Body */}
      <div className="p-5 sm:p-6 space-y-6">
        {/* Official Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200/80 pb-5">
          <div>
            <div className="text-lg font-bold text-[#0B2229] tracking-tight">
              FNIG Motor Claims AI Studio
            </div>
            <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-2">
              <span className="font-mono-tabular font-semibold text-[#0F766E]">
                {form.claimRef}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">
                {new Date().toLocaleDateString("en-GB")}
              </span>
              <span aria-hidden="true">·</span>
              <span>{form.policyType}</span>
            </div>
          </div>

          <div className="text-left sm:text-right">
            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border text-xs font-semibold ${severityStyle(
                assessment.severityLevel
              )}`}
            >
              <span>{t.severityLabel}:</span>
              <span>{assessment.severityLevel}</span>
            </div>
            <div className="text-xs text-slate-500 mt-1.5">
              {form.staffName || "Staff"} · {form.insuredName || "-"} ·{" "}
              <span className="font-mono-tabular">{form.licensePlate || "-"}</span>
            </div>
          </div>
        </div>

        {/* Vehicle & Impact Overview Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="border border-slate-200/90 rounded-xl p-4 bg-[#F8FAFB]">
            <div className="text-xs font-semibold text-slate-500 mb-1">
              {t.detectedVehicleLabel}
            </div>
            <div className="text-sm font-bold text-[#0B2229]">
              {form.makeModel || assessment.detectedVehicle?.makeModel || "-"}
              {form.year ? ` (${form.year})` : ""}
            </div>
            <div className="text-xs text-slate-600 mt-1">
              {assessment.detectedVehicle?.color || "-"} ·{" "}
              {assessment.detectedVehicle?.bodyType || "-"}
            </div>
            <p className="text-xs text-slate-500 mt-2 leading-relaxed">
              {lang === "my"
                ? assessment.detectedVehicle?.confidenceNoteMy
                : assessment.detectedVehicle?.confidenceNoteEn}
            </p>
          </div>

          <div className="border border-slate-200/90 rounded-xl p-4 bg-[#F8FAFB]">
            <div className="text-xs font-semibold text-slate-500 mb-1">
              {t.impactZoneLabel}
            </div>
            <p className="text-sm text-slate-800 leading-relaxed">
              {lang === "my"
                ? assessment.impactZoneSummaryMy
                : assessment.impactZoneSummaryEn}
            </p>
            {form.marketValueMMK > 0 && (
              <div className="mt-3 pt-3 border-t border-slate-200/80">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-slate-600">{t.repairToValueLabel}</span>
                  <span className="font-mono-tabular font-semibold text-[#0B2229]">
                    {totals.repairRatioPct}% ({formatMMK(form.marketValueMMK)})
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      totals.repairRatioPct >= 70
                        ? "bg-red-600"
                        : totals.repairRatioPct >= 40
                        ? "bg-amber-500"
                        : "bg-[#0F766E]"
                    }`}
                    style={{ width: `${Math.min(100, totals.repairRatioPct)}%` }}
                  />
                </div>
                {totals.repairRatioPct >= 70 && (
                  <p className="text-xs text-red-700 font-medium mt-1.5">
                    {t.totalLossAlert}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Safety Flags */}
        {safetyFlags && safetyFlags.length > 0 && (
          <div className="border border-amber-200/90 bg-amber-50/75 rounded-xl p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 mb-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
              <span>{t.safetyFlagsLabel}</span>
            </div>
            <ul className="list-disc list-inside space-y-1 text-xs text-amber-900">
              {safetyFlags.map((flag, i) => (
                <li key={i}>{flag}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Itemized Part Cost + Paint Material + Paint & Spray Labor + Subtotal Table */}
        <div>
          <div className="flex items-center justify-between mb-3 gap-2">
            <h3 className="text-sm font-semibold text-[#0B2229]">
              {lang === "my"
                ? "ပျက်စီးမှုအစိတ်အပိုင်း၊ ကားဆေးဖိုးနှင့် ဆေးမှုတ်လက်ခ အသေးစိတ်"
                : "Itemized Part Cost, Paint Material & Spray Labor Schedule"}
            </h3>
            <button
              type="button"
              onClick={handleAddLineItem}
              className="no-print inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[#0B2229] text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-2xs"
            >
              <Plus className="w-3.5 h-3.5 text-[#0F766E]" />
              {t.btnAddLine}
            </button>
          </div>

          <div className="overflow-x-auto border border-slate-200/90 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F7F9FA] border-b border-slate-200/90 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-2 w-8 text-center">{t.colNo}</th>
                  <th className="py-2.5 px-2.5 min-w-[180px]">{t.colItem}</th>
                  <th className="py-2.5 px-2">{t.colAction}</th>
                  <th className="py-2.5 px-2">{t.colGrade}</th>
                  <th className="py-2.5 px-2 text-center w-12">{t.colQty}</th>
                  <th className="py-2.5 px-2 text-right">{t.colPartCost}</th>
                  <th className="py-2.5 px-2 text-right">
                    {t.colPaintMaterial}
                  </th>
                  <th className="py-2.5 px-2 text-right">{t.colPaintLabor}</th>
                  <th className="py-2.5 px-2.5 text-right text-[#0B2229]">
                    {t.colSubtotal}
                  </th>
                  <th className="no-print py-2.5 px-1.5 w-8"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {(Array.isArray(assessment.lineItems) ? assessment.lineItems : []).map((item, idx) => {
                  const subtotal =
                    (item.partPriceMMK +
                      (item.paintMaterialMMK || 0) +
                      item.laborPriceMMK) *
                    item.quantity;
                  return (
                    <tr key={item.id} className="align-top hover:bg-[#F7F9FA]/80 transition-colors">
                      <td className="py-2.5 px-2 text-center font-mono-tabular text-xs text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-2.5">
                        <input
                          type="text"
                          value={
                            lang === "my" ? item.itemNameMy : item.itemNameEn
                          }
                          onChange={(e) =>
                            updateLineItem(
                              item.id,
                              lang === "my"
                                ? { itemNameMy: e.target.value }
                                : { itemNameEn: e.target.value }
                            )
                          }
                          className="w-full font-semibold text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-0.5 text-sm focus:outline-none"
                        />
                        <div className="text-xs text-slate-500 px-1.5 mt-0.5">
                          {lang === "my"
                            ? item.damageDescriptionMy
                            : item.damageDescriptionEn}
                          {item.photoIndex > 0 && photos[item.photoIndex - 1] && (
                            <span className="ml-1.5 font-mono-tabular text-[11px] text-slate-400">
                              · Photo #{item.photoIndex}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 space-y-1.5">
                        <select
                          value={item.recommendedAction}
                          onChange={(e) =>
                            handleActionChange(
                              item,
                              e.target.value as RepairAction
                            )
                          }
                          className="text-xs text-[#0B2229] bg-[#FAFBFC] border border-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:border-[#0F766E]"
                        >
                          {REPAIR_ACTIONS.map((act) => (
                            <option key={act} value={act}>
                              {act}
                            </option>
                          ))}
                        </select>
                        {isBumperRow(item) && (
                          <div className="no-print inline-flex items-center rounded-lg border border-slate-200 bg-[#F3F5F7] p-0.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() =>
                                handleBumperScopeChange(item, "half")
                              }
                              className={`px-2 py-0.5 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                                isHalfBumperRow(item)
                                  ? "bg-[#0F766E] text-white font-semibold"
                                  : "text-slate-600 hover:text-[#0B2229]"
                              }`}
                            >
                              {lang === "my" ? "တစ်ပိုင်း" : "Half"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleBumperScopeChange(item, "full")
                              }
                              className={`px-2 py-0.5 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                                !isHalfBumperRow(item)
                                  ? "bg-[#0B2229] text-white font-semibold"
                                  : "text-slate-600 hover:text-[#0B2229]"
                              }`}
                            >
                              {lang === "my" ? "တစ်ချောင်း" : "Full"}
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-2">
                        <select
                          value={item.recommendedGrade}
                          onChange={(e) =>
                            handleGradeChange(item, e.target.value as PartGrade)
                          }
                          className="text-xs font-mono-tabular font-semibold text-[#0B2229] bg-[#FAFBFC] border border-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:border-[#0F766E]"
                        >
                          <option value="A">A</option>
                          <option value="B">B</option>
                          <option value="C">C</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-2 text-center">
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={item.quantity}
                          onChange={(e) =>
                            updateLineItem(item.id, {
                              quantity: Math.max(
                                1,
                                Number(e.target.value) || 1
                              ),
                            })
                          }
                          className="w-11 text-center font-mono-tabular text-xs bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-lg py-1 focus:outline-none focus:border-[#0F766E]"
                        />
                      </td>
                      <td className="py-2.5 px-2 text-right">
                        <input
                          type="number"
                          min={0}
                          step={5000}
                          value={item.partPriceMMK}
                          onChange={(e) =>
                            updateLineItem(item.id, {
                              partPriceMMK: Math.max(
                                0,
                                Number(e.target.value) || 0
                              ),
                            })
                          }
                          className="w-24 text-right font-mono-tabular text-xs bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:border-[#0F766E]"
                        />
                      </td>
                      <td className="py-2.5 px-2 text-right">
                        <input
                          type="number"
                          min={0}
                          step={5000}
                          value={item.paintMaterialMMK || 0}
                          onChange={(e) =>
                            updateLineItem(item.id, {
                              paintMaterialMMK: Math.max(
                                0,
                                Number(e.target.value) || 0
                              ),
                            })
                          }
                          className="w-20 text-right font-mono-tabular text-xs bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:border-[#0F766E]"
                        />
                      </td>
                      <td className="py-2.5 px-2 text-right">
                        <input
                          type="number"
                          min={0}
                          step={5000}
                          value={item.laborPriceMMK}
                          onChange={(e) =>
                            updateLineItem(item.id, {
                              laborPriceMMK: Math.max(
                                0,
                                Number(e.target.value) || 0
                              ),
                            })
                          }
                          className="w-24 text-right font-mono-tabular text-xs bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-lg px-2 py-1 focus:outline-none focus:border-[#0F766E]"
                        />
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono-tabular font-bold text-[#0B2229] whitespace-nowrap">
                        {subtotal.toLocaleString("en-US")}
                      </td>
                      <td className="no-print py-2.5 px-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteLineItem(item.id)}
                          aria-label="Remove line"
                          className="p-1 text-slate-400 hover:text-red-600 rounded-md transition-colors cursor-pointer"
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

        {/* Bottom Split: Surveyor Remarks + Executive Summary Box */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2">
          <div className="lg:col-span-5 border border-slate-200/90 rounded-2xl p-4 bg-[#F8FAFB]">
            <div className="text-xs font-semibold text-slate-500 mb-1.5">
              {t.surveyorRemarksLabel}
            </div>
            <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">
              {lang === "my"
                ? assessment.surveyorRemarksMy
                : assessment.surveyorRemarksEn}
            </p>
          </div>

          <div className="lg:col-span-7 border border-slate-200/90 rounded-2xl overflow-hidden bg-[#F8FAFB] flex flex-col justify-between">
            <div className="p-4 sm:p-5 space-y-2.5">
              <div className="flex items-center justify-between text-sm text-slate-700 gap-2">
                <span>{t.partsCostSummary}</span>
                <span className="font-mono-tabular font-semibold text-[#0B2229] whitespace-nowrap">
                  {formatMMK(totals.partsSubtotal)}
                </span>
              </div>

              {totals.paintMaterialSubtotal > 0 && (
                <div className="flex items-center justify-between text-sm text-slate-700 gap-2">
                  <span>{t.paintMaterialSummary}</span>
                  <span className="font-mono-tabular font-medium text-[#0B2229] whitespace-nowrap">
                    {formatMMK(totals.paintMaterialSubtotal)}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between text-sm text-slate-700 gap-2">
                <span>{t.paintLaborSummary}</span>
                <span className="font-mono-tabular font-semibold text-[#0B2229] whitespace-nowrap">
                  {formatMMK(totals.laborSubtotal)}
                </span>
              </div>

              <div className="flex items-center justify-between text-sm font-semibold text-[#0B2229] border-t border-slate-200/90 pt-2.5 gap-2">
                <span>{t.grossTotal}</span>
                <span className="font-mono-tabular whitespace-nowrap">
                  {formatMMK(totals.grossTotal)}
                </span>
              </div>

              {form.depreciationPct > 0 && (
                <div className="flex items-center justify-between text-xs text-slate-600 gap-2">
                  <span>
                    {t.lessDepreciation} ({form.depreciationPct}%)
                  </span>
                  <span className="font-mono-tabular text-red-700 whitespace-nowrap">
                    - {formatMMK(totals.depreciationAmount)}
                  </span>
                </div>
              )}

              {form.deductibleMMK > 0 && (
                <div className="flex items-center justify-between text-xs text-slate-600 gap-2">
                  <span>{t.lessDeductible}</span>
                  <span className="font-mono-tabular text-red-700 whitespace-nowrap">
                    - {formatMMK(form.deductibleMMK)}
                  </span>
                </div>
              )}

              {form.includeCommercialTax && (
                <div className="flex items-center justify-between text-xs text-slate-600 gap-2">
                  <span>{t.plusTax}</span>
                  <span className="font-mono-tabular text-slate-800 whitespace-nowrap">
                    + {formatMMK(totals.taxAmount)}
                  </span>
                </div>
              )}
            </div>

            <div className="bg-[#0B2229] text-white print:bg-white print:text-slate-900 print:border-t-2 print:border-slate-900 px-5 py-4 flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-slate-100 print:text-slate-900">
                  {t.netTotal}
                </div>
                <div className="text-xs text-teal-200/90 print:text-slate-600 font-mono-tabular mt-0.5">
                  ≈ {formatLakhs(totals.netTotal, lang)}
                </div>
              </div>
              <div className="text-xl sm:text-2xl font-bold text-[#5EEAD4] print:text-slate-900 font-mono-tabular whitespace-nowrap">
                {formatMMK(totals.netTotal)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
