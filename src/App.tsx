import React, { useCallback, useEffect, useState } from "react";
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from "firebase/auth";
import {
  Calculator,
  Database,
  FilePlus2,
  FolderArchive,
  Languages,
  LogIn,
  LogOut,
  ScanSearch,
  ShieldCheck,
  User as UserIcon,
} from "lucide-react";
import {
  auth,
  formatCloudErrorMessage,
  googleProvider,
  testConnection,
} from "./firebase";
import {
  checkIsAdminUser,
  deleteActualEstimateFromCloud,
  deleteClaimFromCloud,
  fetchActualEstimatesFromCloud,
  fetchClaimsFromCloud,
  loadSharedPriceConfig,
  publishPriceConfigToCloud,
  saveActualEstimateToCloud,
  saveClaimToCloud,
  updateClaimStatusInCloud,
} from "./services/claimsSync";
import {
  ActualWorkshopEstimate,
  BenchmarkInsightReport,
  ClaimAssessment,
  ClaimFormState,
  EstimateLineItem,
  Language,
  PanelPaintRate,
  PartCatalogItem,
  PartGrade,
  SavedClaimRecord,
  UploadedPhoto,
  VehicleMarketPrice,
  WorkshopProfile,
} from "./types/claims";
import {
  DEFAULT_PANEL_PAINT_RATES,
  DEFAULT_PART_CATALOG,
  DEFAULT_VEHICLE_MARKET_PRICES,
  mergeWithDefaultWorkshops,
} from "./data/priceDatabase";
import { DEFAULT_ACTUAL_ESTIMATES } from "./data/binder2Estimates";
import {
  buildPricingReferencePayload,
  resolveGroundedLineItemPrices,
} from "./utils/pricingReferences";
import { UI_TEXT } from "./i18n/translations";
import { PhotoUploader } from "./components/PhotoUploader";
import { EstimateReport } from "./components/EstimateReport";
import { PriceDatabaseView } from "./components/PriceDatabaseView";
import { SavedClaimsView } from "./components/SavedClaimsView";

type ActiveTab = "estimator" | "database" | "saved";

const STORAGE_KEYS = {
  LANG: "fnig_claims_lang_v1",
  STAFF_NAME: "fnig_claims_staff_name_v1",
  PARTS: "fnig_claims_parts_v7",
  PANELS: "fnig_claims_panels_v6",
  VEHICLES: "fnig_claims_vehicles_v4",
  WORKSHOPS: "fnig_claims_workshops_v1",
  ACTUAL_ESTIMATES: "fnig_claims_actual_estimates_v1",
  BINDER2_SEEDED: "fnig_claims_binder2_seeded_v1",
  BENCHMARK_REPORT: "fnig_claims_benchmark_report_v1",
};

function generateClaimRef(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const rand = String(Math.floor(1000 + Math.random() * 9000));
  return `FNIG-${y}${m}-${rand}`;
}

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function createInitialForm(defaultStaffName = ""): ClaimFormState {
  return {
    claimRef: generateClaimRef(),
    staffName: defaultStaffName,
    insuredName: "",
    vehicleId: "",
    makeModel: "",
    year: "",
    licensePlate: "",
    policyType: "Comprehensive",
    marketValueMMK: 0,
    preferredGrade: "A",
    depreciationPct: 0,
    deductibleMMK: 0,
    includeCommercialTax: false,
    adjusterNotes: "",
  };
}

function computeTotalsFromAssessment(
  assessment: ClaimAssessment,
  form: ClaimFormState
) {
  const safeItems = Array.isArray(assessment?.lineItems)
    ? assessment.lineItems
    : [];
  const partsSubtotal = safeItems.reduce(
    (sum, item) => sum + (Number(item.partPriceMMK) || 0) * (Number(item.quantity) || 1),
    0
  );
  const paintMaterialSubtotal = safeItems.reduce(
    (sum, item) =>
      sum + (Number(item.paintMaterialMMK) || 0) * (Number(item.quantity) || 1),
    0
  );
  const laborSubtotal = safeItems.reduce(
    (sum, item) => sum + (Number(item.laborPriceMMK) || 0) * (Number(item.quantity) || 1),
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
  return {
    partsSubtotal,
    paintMaterialSubtotal,
    laborSubtotal,
    netTotal: afterDepAndDeductible + taxAmount,
  };
}

export default function App() {
  const [lang, setLang] = useState<Language>(() =>
    loadFromStorage<Language>(STORAGE_KEYS.LANG, "my")
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>("estimator");

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSyncingClaims, setIsSyncingClaims] = useState(false);
  const [isPublishingPrices, setIsPublishingPrices] = useState(false);

  const [partsCatalog, setPartsCatalog] = useState<PartCatalogItem[]>(() =>
    loadFromStorage<PartCatalogItem[]>(STORAGE_KEYS.PARTS, DEFAULT_PART_CATALOG)
  );
  const [panelRates, setPanelRates] = useState<PanelPaintRate[]>(() =>
    loadFromStorage<PanelPaintRate[]>(
      STORAGE_KEYS.PANELS,
      DEFAULT_PANEL_PAINT_RATES
    )
  );
  const [vehiclePrices, setVehiclePrices] = useState<VehicleMarketPrice[]>(() =>
    loadFromStorage<VehicleMarketPrice[]>(
      STORAGE_KEYS.VEHICLES,
      DEFAULT_VEHICLE_MARKET_PRICES
    )
  );
  const [workshops, setWorkshops] = useState<WorkshopProfile[]>(() =>
    mergeWithDefaultWorkshops(
      loadFromStorage<WorkshopProfile[]>(STORAGE_KEYS.WORKSHOPS, [])
    )
  );
  const [actualEstimates, setActualEstimates] = useState<
    ActualWorkshopEstimate[]
  >(() => {
    const saved = loadFromStorage<ActualWorkshopEstimate[]>(
      STORAGE_KEYS.ACTUAL_ESTIMATES,
      []
    );
    try {
      const alreadySeeded =
        localStorage.getItem(STORAGE_KEYS.BINDER2_SEEDED) === "1";
      if (!alreadySeeded || saved.length === 0) {
        const existingIds = new Set(saved.map((item) => item.id));
        const merged = [
          ...saved,
          ...DEFAULT_ACTUAL_ESTIMATES.filter(
            (seed) =>
              !existingIds.has(seed.id) &&
              !saved.some((s) => s.id.startsWith(`ae_${seed.id}_`))
          ),
        ];
        localStorage.setItem(STORAGE_KEYS.BINDER2_SEEDED, "1");
        return merged;
      }
    } catch {
      // Ignore storage read/write errors
    }
    return saved;
  });
  const [benchmarkReport, setBenchmarkReport] =
    useState<BenchmarkInsightReport | null>(() =>
      loadFromStorage<BenchmarkInsightReport | null>(
        STORAGE_KEYS.BENCHMARK_REPORT,
        null
      )
    );
  const [selectedWorkshopId, setSelectedWorkshopId] = useState<string>("");
  const [savedClaims, setSavedClaims] = useState<SavedClaimRecord[]>([]);

  const [form, setForm] = useState<ClaimFormState>(() =>
    createInitialForm(loadFromStorage<string>(STORAGE_KEYS.STAFF_NAME, ""))
  );
  const [activeCloudDocId, setActiveCloudDocId] = useState<string | null>(null);
  const [activeCloudStatus, setActiveCloudStatus] = useState<
    "saved" | "reviewed" | null
  >(null);
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [assessment, setAssessment] = useState<ClaimAssessment | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const refreshCloudData = useCallback(
    async (currentUser: User | null, adminFlag: boolean) => {
      if (!currentUser || !currentUser.emailVerified) {
        setSavedClaims([]);
        return;
      }
      setIsSyncingClaims(true);
      try {
        const [claimsList, sharedPrices, cloudActuals] = await Promise.all([
          fetchClaimsFromCloud(currentUser, adminFlag),
          loadSharedPriceConfig().catch(() => null),
          fetchActualEstimatesFromCloud(currentUser, adminFlag).catch(() => null),
        ]);
        setSavedClaims(claimsList);

        if (sharedPrices) {
          if (sharedPrices.parts && sharedPrices.parts.length > 0) {
            setPartsCatalog(sharedPrices.parts);
          }
          if (sharedPrices.panelRates && sharedPrices.panelRates.length > 0) {
            setPanelRates(sharedPrices.panelRates);
          }
          if (sharedPrices.vehicles && sharedPrices.vehicles.length > 0) {
            setVehiclePrices(sharedPrices.vehicles);
          }
          if (Array.isArray(sharedPrices.workshops)) {
            setWorkshops(mergeWithDefaultWorkshops(sharedPrices.workshops));
          }
          if (sharedPrices.benchmarkReport) {
            setBenchmarkReport(sharedPrices.benchmarkReport);
          }
        }

        if (Array.isArray(cloudActuals)) {
          setActualEstimates((prev) => {
            const localUnsynced = prev.filter(
              (item) =>
                !item.createdByUid &&
                !cloudActuals.some(
                  (c) => c.id === item.id || c.id.startsWith(`ae_${item.id}_`)
                )
            );
            const combined = [...cloudActuals, ...localUnsynced];
            combined.sort(
              (a, b) =>
                new Date(b.updatedAt).getTime() -
                new Date(a.updatedAt).getTime()
            );
            return combined;
          });
        }
      } catch (err) {
        console.error("Cloud sync error:", err);
      } finally {
        setIsSyncingClaims(false);
      }
    },
    []
  );

  useEffect(() => {
    void getRedirectResult(auth).catch(() => null);
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser && nextUser.emailVerified) {
        setAuthError(null);
        void testConnection();
        const defaultName =
          nextUser.displayName || nextUser.email?.split("@")[0] || "";
        setForm((prev) => ({
          ...prev,
          staffName: prev.staffName || defaultName,
        }));
        try {
          const adminFlag = await checkIsAdminUser(nextUser);
          setIsAdmin(adminFlag);
          await refreshCloudData(nextUser, adminFlag);
        } catch (err) {
          console.error("Auth/Cloud initialization failed:", err);
          setIsAdmin(false);
        }
      } else {
        setIsAdmin(false);
        setSavedClaims([]);
      }
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, [refreshCloudData]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.LANG, JSON.stringify(lang));
    } catch {
      // Ignore storage quota errors
    }
  }, [lang]);

  useEffect(() => {
    try {
      if (form.staffName) {
        localStorage.setItem(
          STORAGE_KEYS.STAFF_NAME,
          JSON.stringify(form.staffName)
        );
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [form.staffName]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.PARTS, JSON.stringify(partsCatalog));
    } catch {
      // Ignore storage quota errors
    }
  }, [partsCatalog]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.PANELS, JSON.stringify(panelRates));
    } catch {
      // Ignore storage quota errors
    }
  }, [panelRates]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.VEHICLES,
        JSON.stringify(vehiclePrices)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [vehiclePrices]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.WORKSHOPS, JSON.stringify(workshops));
    } catch {
      // Ignore storage quota errors
    }
  }, [workshops]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.ACTUAL_ESTIMATES,
        JSON.stringify(actualEstimates.slice(0, 250))
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [actualEstimates]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.BENCHMARK_REPORT,
        JSON.stringify(benchmarkReport)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [benchmarkReport]);

  const t = UI_TEXT[lang];

  const handleSignInGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code =
        typeof (err as { code?: unknown })?.code === "string"
          ? (err as { code: string }).code
          : "";
      if (
        code === "auth/popup-blocked" ||
        code === "auth/operation-not-supported-in-this-environment"
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch {
          // Fall through to readable notice
        }
      }
      if (
        code === "auth/popup-closed-by-user" ||
        code === "auth/cancelled-popup-request"
      ) {
        return;
      }
      setAuthError(
        lang === "my"
          ? "Google ဖြင့် ဝင်ရောက်ခြင်း မပြီးဆုံးပါ။ Browser Pop-up ခွင့်ပြုပြီး ထပ်မံကြိုးစားပါ (တွက်ချက်မှုများကို Sign-in မလုပ်ဘဲလည်း ဆက်လက်သုံးနိုင်ပါသည်)။"
          : "Google sign-in did not complete. Please allow pop-ups and try again."
      );
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      setActiveCloudDocId(null);
      setActiveCloudStatus(null);
    } catch {
      // Ignore sign-out errors
    }
  };

  const handleNewClaim = () => {
    setForm((prev) => createInitialForm(prev.staffName));
    setActiveCloudDocId(null);
    setActiveCloudStatus(null);
    setPhotos([]);
    setAssessment(null);
    setApiError(null);
    setActiveTab("estimator");
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setApiError(null);

    if (photos.length === 0) {
      setApiError(t.needPhotoError);
      return;
    }

    setIsAnalyzing(true);
    const selectedWorkshop =
      workshops.find((w) => w.id === selectedWorkshopId) || null;

    let benchmarkHints = "";
    if (actualEstimates.length > 0 || benchmarkReport) {
      const targetModel = form.makeModel.trim().toLowerCase();
      const targetWs = selectedWorkshop?.name.trim().toLowerCase() || "";
      const prioritized = [...actualEstimates]
        .sort((a, b) => {
          const score = (e: ActualWorkshopEstimate) =>
            (targetWs && e.workshopName.toLowerCase().includes(targetWs) ? 2 : 0) +
            (targetModel && e.vehicleMakeModel.toLowerCase().includes(targetModel) ? 2 : 0);
          return score(b) - score(a);
        })
        .slice(0, 6);

      const quoteLines = prioritized.map(
        (e) =>
          `${e.workshopName} [${e.vehicleMakeModel}, Total ${e.totalMMK}]: ` +
          e.items
            .slice(0, 8)
            .map(
              (i) =>
                `${i.panelCode}(${i.action}: Part=${i.partPriceMMK}, Labor=${i.bodyLaborMMK + i.paintLaborMMK}, Total=${i.totalMMK})`
            )
            .join("; ")
      );

      const summaryNote = benchmarkReport
        ? `Variance Summary (${benchmarkReport.avgVariancePctVsBasic > 0 ? `+${benchmarkReport.avgVariancePctVsBasic}%` : `${benchmarkReport.avgVariancePctVsBasic}%`} vs basic cards): ${benchmarkReport.executiveSummaryEn}`
        : "";
      benchmarkHints = [summaryNote, ...quoteLines].filter(Boolean).join("\n");
    }

    const pricingRef = buildPricingReferencePayload({
      workshops,
      actualEstimates,
      preferredGrade: form.preferredGrade,
      vehicleMakeModel: form.makeModel,
      selectedWorkshop,
    });

    const controller = new AbortController();
    const requestTimeout = window.setTimeout(() => controller.abort(), 95000);
    const requestPayload = JSON.stringify({
      photos: photos.map((p) => ({
        id: p.id,
        name: p.name,
        dataUrl: p.dataUrl,
        angleNote: p.angleNote,
      })),
      vehicle: {
        makeModel: form.makeModel,
        year: form.year,
        licensePlate: form.licensePlate,
        policyType: form.policyType,
        marketValueMMK: form.marketValueMMK,
      },
      preferredGrade: form.preferredGrade,
      adjusterNotes: form.adjusterNotes,
      benchmarkHints,
      workshopBasicBenchmarks: pricingRef.workshopBasicBenchmarks,
      actualPanelBenchmarks: pricingRef.actualPanelBenchmarks,
      topActualQuotes: pricingRef.topActualQuotes,
      pricingReferenceMeta: {
        workshopsCount: pricingRef.workshopsCount,
        gradeWorkshopsCount: pricingRef.gradeWorkshopsCount,
        actualQuotesCount: pricingRef.actualQuotesCount,
      },
      selectedWorkshop: selectedWorkshop
        ? {
            name: selectedWorkshop.name,
            grade: selectedWorkshop.grade,
            summaryEn: selectedWorkshop.summaryEn,
            items: selectedWorkshop.items.map((w) => ({
              panelCode: w.panelCode,
              itemNameEn: w.itemNameEn,
              itemNameMy: w.itemNameMy,
              bodyLaborMMK: w.bodyLaborMMK,
              paintLaborMMK: w.paintLaborMMK,
              partPriceMMK: w.partPriceMMK,
              paintMaterialMMK: w.paintMaterialMMK,
              totalMMK: w.totalMMK,
              notes: w.notes,
            })),
          }
        : null,
      catalogParts: partsCatalog.map((p) => ({
        code: p.code,
        nameEn: p.nameEn,
        nameMy: p.nameMy,
        category: p.category,
        gradeA: p.gradeA,
        gradeALabor: p.gradeALabor,
        gradeB: p.gradeB,
        gradeBLabor: p.gradeBLabor,
        gradeC: p.gradeC,
        gradeCLabor: p.gradeCLabor,
        paintMaterialMMK: p.paintMaterialMMK,
        notes: p.notes,
      })),
      panelRates: panelRates.map((pr) => ({
        panelCode: pr.panelCode,
        panelNameEn: pr.panelNameEn,
        panelNameMy: pr.panelNameMy,
        dentRepairLaborMMK: pr.dentRepairLaborMMK,
        sprayPaintingLaborMMK: pr.sprayPaintingLaborMMK,
        paintMaterialMMK: pr.paintMaterialMMK,
      })),
    });

    try {
      let response!: Response;
      let payload: Record<string, unknown> | null = null;

      for (let attempt = 0; attempt < 2; attempt += 1) {
        response = await fetch("/api/estimate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: requestPayload,
        });

        const rawResponseText = await response.text();
        payload = null;
        try {
          const parsedPayload = rawResponseText
            ? JSON.parse(rawResponseText)
            : null;
          if (parsedPayload && typeof parsedPayload === "object") {
            payload = parsedPayload as Record<string, unknown>;
          }
        } catch {
          payload = null;
        }

        const shouldRetryClient =
          attempt === 0 &&
          (response.status === 502 ||
            response.status === 503 ||
            response.status === 504 ||
            (response.ok && !payload?.assessment));
        if (!shouldRetryClient) break;
        await new Promise((r) => setTimeout(r, 900));
      }

      if (!response.ok) {
        const msg =
          lang === "my" && typeof payload?.errorMy === "string"
            ? payload.errorMy
            : typeof payload?.error === "string"
            ? payload.error
            : lang === "my"
            ? `စစ်ဆေးတွက်ချက်မှု မအောင်မြင်ပါ (${response.status})။ ထပ်မံနှိပ်ကြည့်ပါ။`
            : `Assessment failed (${response.status}). Please try again.`;
        setApiError(msg);
        return;
      }

      const rawAssessmentCandidate = payload?.assessment;
      if (
        !rawAssessmentCandidate ||
        typeof rawAssessmentCandidate !== "object" ||
        Array.isArray(rawAssessmentCandidate)
      ) {
        setApiError(
          lang === "my"
            ? "ဆာဗာမှ စစ်ဆေးမှုအချက်အလက် မပြည့်စုံသဖြင့် တွက်ချက်ခလုတ်ကို ထပ်မံနှိပ်ကြည့်ပေးပါ။"
            : "Received an incomplete assessment from the server. Please try again."
        );
        return;
      }

      const rawObj = rawAssessmentCandidate as Record<string, unknown>;
      const rawLineItems = Array.isArray(rawObj.lineItems)
        ? rawObj.lineItems
        : [];

      const normalizedItems: EstimateLineItem[] = rawLineItems
        .filter((item): item is Record<string, unknown> =>
          Boolean(item && typeof item === "object")
        )
        .map((item, idx) => {
          const partCodeStr =
            typeof item.partCode === "string" ? item.partCode : "CUSTOM";
          const itemNameEnStr =
            typeof item.itemNameEn === "string" && item.itemNameEn.trim()
              ? item.itemNameEn.trim()
              : "Damaged Part / Panel";
          const itemNameMyStr =
            typeof item.itemNameMy === "string" && item.itemNameMy.trim()
              ? item.itemNameMy.trim()
              : itemNameEnStr;

          const grade: PartGrade =
            item.recommendedGrade === "A" ||
            item.recommendedGrade === "B" ||
            item.recommendedGrade === "C"
              ? item.recommendedGrade
              : form.preferredGrade;

          const recommendedAction =
            item.recommendedAction === "Replace" ||
            item.recommendedAction === "Repair & Spray Paint" ||
            item.recommendedAction === "Polish / Blend" ||
            item.recommendedAction === "Inspect / Align"
              ? item.recommendedAction
              : "Repair & Spray Paint";

          const grounded = resolveGroundedLineItemPrices({
            partCode: partCodeStr,
            itemNameEn: itemNameEnStr,
            recommendedAction,
            grade,
            aiPartPrice: Math.max(0, Number(item.partPriceMMK) || 0),
            aiPaintMaterial: Math.max(0, Number(item.paintMaterialMMK) || 0),
            aiLaborPrice: Math.max(0, Number(item.laborPriceMMK) || 0),
            selectedWorkshop,
            workshops,
            actualEstimates,
            partsCatalog,
            panelRates,
            vehicleMakeModel: form.makeModel,
          });

          return {
            id: `item-${Date.now()}-${idx}`,
            partCode: partCodeStr,
            itemNameEn: itemNameEnStr,
            itemNameMy: itemNameMyStr,
            category:
              typeof item.category === "string" && item.category.trim()
                ? item.category.trim()
                : "Body / Exterior",
            damageDescriptionEn:
              typeof item.damageDescriptionEn === "string"
                ? item.damageDescriptionEn
                : "",
            damageDescriptionMy:
              typeof item.damageDescriptionMy === "string"
                ? item.damageDescriptionMy
                : "",
            recommendedAction,
            recommendedGrade: grade,
            quantity: Math.max(1, Number(item.quantity) || 1),
            partPriceMMK: grounded.partPriceMMK,
            paintMaterialMMK: grounded.paintMaterialMMK,
            laborPriceMMK: grounded.laborPriceMMK,
            photoIndex: Math.max(1, Number(item.photoIndex) || 1),
          };
        });

      const dvObj =
        rawObj.detectedVehicle && typeof rawObj.detectedVehicle === "object"
          ? (rawObj.detectedVehicle as Record<string, unknown>)
          : {};

      const severityRaw = rawObj.severityLevel;
      const severityLevel: ClaimAssessment["severityLevel"] =
        severityRaw === "Minor" ||
        severityRaw === "Moderate" ||
        severityRaw === "Severe" ||
        severityRaw === "Total Loss Risk"
          ? severityRaw
          : "Moderate";

      const completedAssessment: ClaimAssessment = {
        detectedVehicle: {
          makeModel:
            typeof dvObj.makeModel === "string" && dvObj.makeModel.trim()
              ? dvObj.makeModel.trim()
              : form.makeModel || "Motor Vehicle",
          color: typeof dvObj.color === "string" ? dvObj.color : "-",
          bodyType: typeof dvObj.bodyType === "string" ? dvObj.bodyType : "-",
          confidenceNoteEn:
            typeof dvObj.confidenceNoteEn === "string"
              ? dvObj.confidenceNoteEn
              : "",
          confidenceNoteMy:
            typeof dvObj.confidenceNoteMy === "string"
              ? dvObj.confidenceNoteMy
              : "",
        },
        impactZoneSummaryEn:
          typeof rawObj.impactZoneSummaryEn === "string"
            ? rawObj.impactZoneSummaryEn
            : "",
        impactZoneSummaryMy:
          typeof rawObj.impactZoneSummaryMy === "string"
            ? rawObj.impactZoneSummaryMy
            : "",
        severityLevel,
        safetyFlagsEn: Array.isArray(rawObj.safetyFlagsEn)
          ? rawObj.safetyFlagsEn.filter(
              (s): s is string => typeof s === "string"
            )
          : [],
        safetyFlagsMy: Array.isArray(rawObj.safetyFlagsMy)
          ? rawObj.safetyFlagsMy.filter(
              (s): s is string => typeof s === "string"
            )
          : [],
        lineItems: normalizedItems,
        surveyorRemarksEn:
          typeof rawObj.surveyorRemarksEn === "string"
            ? rawObj.surveyorRemarksEn
            : "",
        surveyorRemarksMy:
          typeof rawObj.surveyorRemarksMy === "string"
            ? rawObj.surveyorRemarksMy
            : "",
      };

      const nextMakeModel =
        form.makeModel || completedAssessment.detectedVehicle?.makeModel || "";
      const nextForm: ClaimFormState = {
        ...form,
        makeModel: nextMakeModel,
      };

      setAssessment(completedAssessment);
      if (!form.makeModel && nextMakeModel) {
        setForm(nextForm);
      }

      // Auto-save newly generated calculation to Cloud if staff is signed in
      if (user && user.emailVerified) {
        const computedTotals = computeTotalsFromAssessment(
          completedAssessment,
          nextForm
        );
        const targetExistingId =
          activeCloudStatus === "reviewed" && !isAdmin
            ? null
            : activeCloudDocId;
        try {
          const savedId = await saveClaimToCloud({
            user,
            existingDocId: targetExistingId,
            form: nextForm,
            photosCount: photos.length,
            assessment: completedAssessment,
            totals: computedTotals,
          });
          setActiveCloudDocId(savedId);
          setActiveCloudStatus("saved");
          void refreshCloudData(user, isAdmin);
        } catch {
          // Allow user to inspect & save manually if auto-save encountered a transient error
        }
      }
    } catch (err: unknown) {
      const isAbort = err instanceof Error && err.name === "AbortError";
      const msg = isAbort
        ? lang === "my"
          ? "AI စစ်ဆေးမှု အချိန်ကြာမြင့်သွားပါသည်။ ဓာတ်ပုံအရေအတွက် လျှော့၍ သို့မဟုတ် ထပ်မံနှိပ်ကြည့်ပါ။"
          : "AI request timed out. Please try again."
        : lang === "my"
        ? "ကွန်ရက်ချိတ်ဆက်မှု အမှားအယွင်း ဖြစ်ပွားပါသည်။ ထပ်မံနှိပ်ကြည့်ပါ။"
        : err instanceof Error
        ? err.message
        : "Network error while contacting estimator server.";
      setApiError(msg);
    } finally {
      window.clearTimeout(requestTimeout);
      setIsAnalyzing(false);
    }
  };

  const handleSaveClaim = async (totals: {
    partsSubtotal: number;
    paintMaterialSubtotal: number;
    laborSubtotal: number;
    netTotal: number;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!assessment) {
      return {
        ok: false,
        error:
          lang === "my"
            ? "သိမ်းဆည်းရန် ခန့်မှန်းအစီရင်ခံစာ မရှိသေးပါ။"
            : "No assessment report available to save.",
      };
    }
    if (!user || !user.emailVerified) {
      return {
        ok: false,
        error:
          lang === "my"
            ? "Cloud သို့ သိမ်းဆည်းရန် Verified Google အကောင့်ဖြင့် ဝင်ရောက်ထားရန် လိုအပ်ပါသည်။"
            : "Please sign in with a verified Google account to save to cloud.",
      };
    }
    const targetExistingId =
      activeCloudStatus === "reviewed" && !isAdmin ? null : activeCloudDocId;
    try {
      const savedId = await saveClaimToCloud({
        user,
        existingDocId: targetExistingId,
        form,
        photosCount: photos.length,
        assessment,
        totals,
      });
      setActiveCloudDocId(savedId);
      setActiveCloudStatus("saved");
      await refreshCloudData(user, isAdmin);
      return { ok: true };
    } catch (err) {
      console.error("Save claim failed:", err);
      return {
        ok: false,
        error: formatCloudErrorMessage(err, lang),
      };
    }
  };

  const handleOpenSavedRecord = (rec: SavedClaimRecord) => {
    setForm(rec.form);
    setActiveCloudDocId(rec.id);
    setActiveCloudStatus(rec.status);
    setAssessment(rec.assessment);
    setPhotos([]);
    setApiError(null);
    setActiveTab("estimator");
  };

  const handleToggleReviewed = async (
    id: string,
    nextStatus: "saved" | "reviewed"
  ) => {
    try {
      await updateClaimStatusInCloud(id, nextStatus);
      await refreshCloudData(user, isAdmin);
    } catch (err) {
      console.error("Failed to update status:", err);
    }
  };

  const handleDeleteRecord = async (id: string) => {
    try {
      await deleteClaimFromCloud(id);
      if (activeCloudDocId === id) setActiveCloudDocId(null);
      await refreshCloudData(user, isAdmin);
    } catch (err) {
      console.error("Failed to delete record:", err);
    }
  };

  const handleSaveActualEstimate = async (
    estimate: ActualWorkshopEstimate
  ): Promise<ActualWorkshopEstimate | null> => {
    let finalEstimate = estimate;
    if (user && user.emailVerified) {
      try {
        finalEstimate = await saveActualEstimateToCloud({ user, estimate });
      } catch (err) {
        console.error("Cloud save actual estimate failed:", err);
      }
    }
    setActualEstimates((prev) => {
      const filtered = prev.filter(
        (e) => e.id !== estimate.id && e.id !== finalEstimate.id
      );
      return [finalEstimate, ...filtered];
    });
    return finalEstimate;
  };

  const handleDeleteActualEstimate = async (estimateId: string) => {
    setActualEstimates((prev) => prev.filter((e) => e.id !== estimateId));
    if (user && user.emailVerified) {
      try {
        await deleteActualEstimateFromCloud(estimateId);
      } catch (err) {
        console.error("Delete actual estimate failed:", err);
      }
    }
  };

  const handlePublishPricesCloud = async (): Promise<boolean> => {
    if (!user || !isAdmin) return false;
    setIsPublishingPrices(true);
    try {
      await publishPriceConfigToCloud({
        user,
        parts: partsCatalog,
        panelRates,
        vehicles: vehiclePrices,
        workshops,
        benchmarkReport,
      });
      return true;
    } catch (err) {
      console.error("Failed to publish prices:", err);
      return false;
    } finally {
      setIsPublishingPrices(false);
    }
  };

  const handleResetDatabase = () => {
    setPartsCatalog(DEFAULT_PART_CATALOG);
    setPanelRates(DEFAULT_PANEL_PAINT_RATES);
    setVehiclePrices(DEFAULT_VEHICLE_MARKET_PRICES);
  };

  const pageMeta =
    activeTab === "estimator"
      ? { title: t.pageTitleEstimator, sub: t.pageSubtitleEstimator }
      : activeTab === "database"
      ? { title: t.pageTitleDatabase, sub: t.pageSubtitleDatabase }
      : { title: t.pageTitleSaved, sub: t.pageSubtitleSaved };

  return (
    <div className="min-h-screen bg-[#F3F5F7] text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="no-print sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 sm:gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab("estimator");
          }}
          className="text-sm sm:text-lg font-bold tracking-tight text-[#0B2229] whitespace-nowrap shrink-0"
        >
          {t.brandName}
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveTab("estimator")}
            className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === "estimator"
                ? "border-[#0F766E] text-[#0B2229] font-semibold"
                : "border-transparent text-slate-500 hover:text-[#0B2229]"
            }`}
          >
            {t.navEstimator}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("database")}
            className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === "database"
                ? "border-[#0F766E] text-[#0B2229] font-semibold"
                : "border-transparent text-slate-500 hover:text-[#0B2229]"
            }`}
          >
            {t.navDatabase}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("saved")}
            className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === "saved"
                ? "border-[#0F766E] text-[#0B2229] font-semibold"
                : "border-transparent text-slate-500 hover:text-[#0B2229]"
            }`}
          >
            {t.navSaved} ({savedClaims.length})
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleNewClaim}
            className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl bg-[#0B2229] text-white text-xs sm:text-sm font-semibold hover:bg-[#12333D] active:scale-[0.99] transition-all shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FilePlus2 className="w-4 h-4" />
            <span>{t.newClaim}</span>
          </button>
        </div>
      </header>

      {/* Mobile Navigation Bar */}
      <div className="no-print md:hidden bg-white border-b border-slate-200/80 px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab("estimator")}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            activeTab === "estimator"
              ? "bg-[#0B2229] text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Calculator className="w-3.5 h-3.5" />
          {t.navEstimator}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("database")}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            activeTab === "database"
              ? "bg-[#0B2229] text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Database className="w-3.5 h-3.5" />
          {t.navDatabase}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("saved")}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            activeTab === "saved"
              ? "bg-[#0B2229] text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <FolderArchive className="w-3.5 h-3.5" />
          {t.navSaved} ({savedClaims.length})
        </button>
      </div>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-5 sm:space-y-6">
        {/* Workspace Title, Cloud Account Status & Bilingual Switcher */}
        <div className="no-print flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#0B2229] tracking-tight">
              {pageMeta.title}
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">{pageMeta.sub}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Cloud Auth Control */}
            {authReady && (
              user ? (
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200/90 bg-white shadow-2xs text-xs">
                  {isAdmin ? (
                    <ShieldCheck className="w-4 h-4 text-[#0F766E] shrink-0" />
                  ) : (
                    <UserIcon className="w-4 h-4 text-slate-600 shrink-0" />
                  )}
                  <span className="font-medium text-slate-800 max-w-[160px] truncate">
                    {user.email}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="text-[#0F766E] font-semibold whitespace-nowrap">
                    {isAdmin ? "Admin" : "Staff"}
                  </span>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    title={t.btnSignOut}
                    className="ml-1 p-1 text-slate-400 hover:text-red-600 rounded-md transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleSignInGoogle}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-teal-700/25 bg-teal-50/80 text-[#0F766E] text-xs font-semibold hover:bg-teal-100/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  {t.btnSignInGoogle}
                </button>
              )
            )}

            <div className="flex items-center gap-2">
              <Languages className="w-4 h-4 text-slate-400" />
              <div className="inline-flex items-center p-1 bg-[#E5EAEE] rounded-xl">
                <button
                  type="button"
                  onClick={() => setLang("my")}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    lang === "my"
                      ? "bg-white text-[#0B2229] shadow-xs"
                      : "text-slate-600 hover:text-[#0B2229]"
                  }`}
                >
                  {t.langToggleMy}
                </button>
                <button
                  type="button"
                  onClick={() => setLang("en")}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    lang === "en"
                      ? "bg-white text-[#0B2229] shadow-xs"
                      : "text-slate-600 hover:text-[#0B2229]"
                  }`}
                >
                  {t.langToggleEn}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Optional Sign-In Hint Banner when Signed Out */}
        {authReady && !user && (
          <div className="no-print bg-white border border-teal-700/20 rounded-2xl px-4 py-3 shadow-[0_1px_2px_rgba(11,31,38,0.03)] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm text-slate-700">
              <ShieldCheck className="w-4 h-4 text-[#0F766E] shrink-0" />
              <span>{t.signInPromptBody}</span>
            </div>
            <button
              type="button"
              onClick={handleSignInGoogle}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D5F59] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              {t.btnSignInGoogle}
            </button>
          </div>
        )}

        {authError && (
          <div className="no-print bg-red-50 border border-red-200 rounded-2xl px-4 py-2.5 text-xs text-red-700">
            {authError}
          </div>
        )}

        {/* Tab 1: Estimator Workspace */}
        {activeTab === "estimator" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Photos + Claim Details Form */}
            <form
              onSubmit={handleAnalyze}
              className="no-print lg:col-span-4 space-y-5"
            >
              <PhotoUploader
                lang={lang}
                photos={photos}
                onChange={setPhotos}
                maxPhotos={8}
              />

              <section className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-[0_1px_3px_rgba(11,31,38,0.04)] space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h2 className="text-base font-semibold text-[#0B2229]">
                    {t.claimDetailsHeading}
                  </h2>
                  <span className="text-[11px] font-mono-tabular font-medium text-slate-400">
                    {form.claimRef}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {t.claimRef}
                    </label>
                    <input
                      type="text"
                      value={form.claimRef}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, claimRef: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono-tabular bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {t.staffNameLabel}
                    </label>
                    <input
                      type="text"
                      value={form.staffName}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, staffName: e.target.value }))
                      }
                      placeholder={t.staffNamePlaceholder}
                      className="w-full px-3 py-2 text-sm bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {t.policyType}
                    </label>
                    <select
                      value={form.policyType}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          policyType: e.target
                            .value as ClaimFormState["policyType"],
                        }))
                      }
                      className="w-full px-3 py-2 text-sm bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                    >
                      <option value="Comprehensive">
                        {lang === "my"
                          ? "Comprehensive (အလုံးစုံအာမခံ)"
                          : "Comprehensive"}
                      </option>
                      <option value="Third Party">
                        {lang === "my"
                          ? "Third Party (သူတစ်ပါးထိခိုက်မှု)"
                          : "Third Party"}
                      </option>
                      <option value="Workshop Cash">
                        {lang === "my"
                          ? "Workshop Cash (ဝပ်ရှော့ငွေသား)"
                          : "Workshop Cash"}
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {t.insuredName}
                    </label>
                    <input
                      type="text"
                      value={form.insuredName}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, insuredName: e.target.value }))
                      }
                      placeholder={t.insuredPlaceholder}
                      className="w-full px-3 py-2 text-sm bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {t.workshopSelectLabel}
                  </label>
                  <select
                    value={selectedWorkshopId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedWorkshopId(nextId);
                      const chosen = workshops.find((w) => w.id === nextId);
                      if (chosen) {
                        setForm((p) => ({
                          ...p,
                          preferredGrade: chosen.grade,
                        }));
                      }
                    }}
                    className="w-full px-3 py-2 text-sm bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                  >
                    <option value="">{t.workshopDefaultOption}</option>
                    {[...workshops]
                      .sort(
                        (a, b) =>
                          a.grade.localeCompare(b.grade) ||
                          a.name.localeCompare(b.name)
                      )
                      .map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.items.length > 0
                            ? `${w.name} (Grade ${w.grade} · ${w.items.length} ${lang === "my" ? "မျိုး" : "items"})`
                            : `${w.name} (Grade ${w.grade} · MOU)`}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {t.makeModel}
                    </label>
                    <input
                      type="text"
                      value={form.makeModel}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, makeModel: e.target.value }))
                      }
                      placeholder={t.makeModelPlaceholder}
                      className="w-full px-3 py-2 text-sm bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {t.year}
                    </label>
                    <input
                      type="text"
                      value={form.year}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, year: e.target.value }))
                      }
                      placeholder="2020"
                      className="w-full px-3 py-2 text-sm font-mono-tabular bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {t.licensePlate}
                    </label>
                    <input
                      type="text"
                      value={form.licensePlate}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, licensePlate: e.target.value }))
                      }
                      placeholder="YGN 7P/4821"
                      className="w-full px-3 py-2 text-sm font-mono-tabular bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {t.marketValue}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={500000}
                      value={form.marketValueMMK}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          marketValueMMK: Math.max(
                            0,
                            Number(e.target.value) || 0
                          ),
                        }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono-tabular bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                    />
                  </div>
                </div>

                {/* Preferred Parts Grade Selector */}
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    {t.preferredGrade}
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(["A", "B", "C"] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() =>
                          setForm((p) => ({ ...p, preferredGrade: g }))
                        }
                        className={`px-3 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                          form.preferredGrade === g
                            ? "bg-[#0B2229] text-white border-[#0B2229] shadow-xs"
                            : "bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        Grade {g}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1.5">
                    {form.preferredGrade === "A"
                      ? t.gradeADesc
                      : form.preferredGrade === "B"
                      ? t.gradeBDesc
                      : t.gradeCDesc}
                  </p>
                  <p className="text-[11px] text-[#0F766E] bg-teal-50/70 border border-teal-700/15 rounded-xl px-3 py-2 mt-2">
                    {lang === "my"
                      ? `ကိုးကားတွက်ချက်မည့် စာရင်းများ — MOU Workshop (${workshops.length}) ခု · တကယ့်ပြင်ဆင်မှု Estimate (${actualEstimates.length}) စောင်`
                      : `Pricing references active — ${workshops.length} MOU workshop(s) · ${actualEstimates.length} actual repair quote(s)`}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {t.depreciationPct}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={80}
                      value={form.depreciationPct}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          depreciationPct: Math.min(
                            80,
                            Math.max(0, Number(e.target.value) || 0)
                          ),
                        }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono-tabular bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {t.deductibleMMK}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={50000}
                      value={form.deductibleMMK}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          deductibleMMK: Math.max(
                            0,
                            Number(e.target.value) || 0
                          ),
                        }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono-tabular bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={form.includeCommercialTax}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        includeCommercialTax: e.target.checked,
                      }))
                    }
                    className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                  />
                  <span>{t.commercialTax}</span>
                </label>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {t.adjusterNotes}
                  </label>
                  <textarea
                    rows={2}
                    value={form.adjusterNotes}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, adjusterNotes: e.target.value }))
                    }
                    placeholder={t.adjusterNotesPlaceholder}
                    className="w-full px-3 py-2 text-sm bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isAnalyzing}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D5F59] active:scale-[0.99] transition-all shadow-xs disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ScanSearch className="w-4 h-4 shrink-0" />
                  <span>{isAnalyzing ? t.btnAnalyzing : t.btnAnalyze}</span>
                </button>
              </section>
            </form>

            {/* Right Column: Assessment & Part + Spray Labor + Net Total Report */}
            <div className="lg:col-span-8">
              <EstimateReport
                lang={lang}
                form={form}
                photos={photos}
                assessment={assessment}
                isLoading={isAnalyzing}
                errorMsg={apiError}
                partsCatalog={partsCatalog}
                panelRates={panelRates}
                workshops={workshops}
                selectedWorkshop={
                  workshops.find((w) => w.id === selectedWorkshopId) || null
                }
                actualEstimates={actualEstimates}
                isSignedIn={Boolean(user && user.emailVerified)}
                onRequireSignIn={handleSignInGoogle}
                onUpdateAssessment={setAssessment}
                onSaveClaim={handleSaveClaim}
              />
            </div>
          </div>
        )}

        {/* Tab 2: Price Database */}
        {activeTab === "database" && (
          <PriceDatabaseView
            lang={lang}
            parts={partsCatalog}
            panelRates={panelRates}
            vehicles={vehiclePrices}
            workshops={workshops}
            actualEstimates={actualEstimates}
            benchmarkReport={benchmarkReport}
            isAdmin={isAdmin}
            isSignedIn={Boolean(user && user.emailVerified)}
            isPublishingCloud={isPublishingPrices}
            onPublishCloud={handlePublishPricesCloud}
            onUpdateParts={setPartsCatalog}
            onUpdatePanelRates={setPanelRates}
            onUpdateVehicles={setVehiclePrices}
            onUpdateWorkshops={setWorkshops}
            onSaveActualEstimate={handleSaveActualEstimate}
            onDeleteActualEstimate={handleDeleteActualEstimate}
            onUpdateBenchmarkReport={setBenchmarkReport}
            onResetDefaults={handleResetDatabase}
          />
        )}

        {/* Tab 3: Saved Claims & Team Calculations */}
        {activeTab === "saved" && (
          <SavedClaimsView
            lang={lang}
            records={savedClaims}
            isSignedIn={Boolean(user && user.emailVerified)}
            isAdmin={isAdmin}
            isSyncing={isSyncingClaims}
            userEmail={user?.email || null}
            onSignIn={handleSignInGoogle}
            onRefresh={() => refreshCloudData(user, isAdmin)}
            onOpenRecord={handleOpenSavedRecord}
            onToggleReviewed={handleToggleReviewed}
            onDeleteRecord={handleDeleteRecord}
          />
        )}
      </main>
    </div>
  );
}
