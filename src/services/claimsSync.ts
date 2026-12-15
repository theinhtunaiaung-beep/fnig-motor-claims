import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { User } from "firebase/auth";
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from "../firebase";
import {
  ActualEstimateLineItem,
  ActualWorkshopEstimate,
  BenchmarkInsightReport,
  ClaimAssessment,
  ClaimFormState,
  EstimateLineItem,
  PanelPaintRate,
  PartCatalogItem,
  PartCategory,
  PartGrade,
  SavedClaimRecord,
  VehicleMarketPrice,
  WorkshopProfile,
  WorkshopRateItem,
} from "../types/claims";

function clampStr(value: unknown, maxLen: number): string {
  const s = typeof value === "string" ? value.trim() : "";
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function safeNonNegNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

export function makeSafeDocId(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 120);
  return cleaned || `claim_${Date.now()}`;
}

function sanitizeFormForFirestore(form: ClaimFormState): ClaimFormState {
  return {
    claimRef: clampStr(form.claimRef, 60) || `FNIG-${Date.now()}`,
    staffName: clampStr(form.staffName, 100) || "FNIG Staff",
    insuredName: clampStr(form.insuredName, 120),
    vehicleId: clampStr(form.vehicleId, 80),
    makeModel: clampStr(form.makeModel, 120),
    year: clampStr(form.year, 20),
    licensePlate: clampStr(form.licensePlate, 40),
    policyType:
      form.policyType === "Third Party" || form.policyType === "Workshop Cash"
        ? form.policyType
        : "Comprehensive",
    marketValueMMK: safeNonNegNumber(form.marketValueMMK),
    preferredGrade:
      form.preferredGrade === "B" || form.preferredGrade === "C"
        ? form.preferredGrade
        : "A",
    depreciationPct: Math.min(100, safeNonNegNumber(form.depreciationPct)),
    deductibleMMK: safeNonNegNumber(form.deductibleMMK),
    includeCommercialTax: Boolean(form.includeCommercialTax),
    adjusterNotes: clampStr(form.adjusterNotes, 1500),
  };
}

function sanitizeFormWithoutStaffName(form: ClaimFormState) {
  const clean = sanitizeFormForFirestore(form);
  return {
    claimRef: clean.claimRef,
    insuredName: clean.insuredName,
    vehicleId: clean.vehicleId,
    makeModel: clean.makeModel,
    year: clean.year,
    licensePlate: clean.licensePlate,
    policyType: clean.policyType,
    marketValueMMK: clean.marketValueMMK,
    preferredGrade: clean.preferredGrade,
    depreciationPct: clean.depreciationPct,
    deductibleMMK: clean.deductibleMMK,
    includeCommercialTax: clean.includeCommercialTax,
    adjusterNotes: clean.adjusterNotes,
  };
}

function sanitizeLineItem(item: EstimateLineItem, idx: number): EstimateLineItem {
  const validAction =
    item.recommendedAction === "Repair & Spray Paint" ||
    item.recommendedAction === "Polish / Blend" ||
    item.recommendedAction === "Inspect / Align"
      ? item.recommendedAction
      : "Replace";

  const validGrade =
    item.recommendedGrade === "B" || item.recommendedGrade === "C"
      ? item.recommendedGrade
      : "A";

  return {
    id: clampStr(item.id, 80) || `line_${idx + 1}`,
    partCode: clampStr(item.partCode, 40) || "CUSTOM",
    itemNameEn: clampStr(item.itemNameEn, 160) || "Part / Panel",
    itemNameMy: clampStr(item.itemNameMy, 240) || "အစိတ်အပိုင်း",
    category: clampStr(item.category, 80) || "Body / Exterior",
    damageDescriptionEn: clampStr(item.damageDescriptionEn, 300),
    damageDescriptionMy: clampStr(item.damageDescriptionMy, 450),
    recommendedAction: validAction,
    recommendedGrade: validGrade,
    quantity: Math.min(50, Math.max(1, safeNonNegNumber(item.quantity) || 1)),
    partPriceMMK: safeNonNegNumber(item.partPriceMMK),
    paintMaterialMMK: safeNonNegNumber(item.paintMaterialMMK),
    laborPriceMMK: safeNonNegNumber(item.laborPriceMMK),
    photoIndex: Math.min(8, Math.max(0, safeNonNegNumber(item.photoIndex))),
  };
}

function sanitizeAssessmentForFirestore(
  assessment: ClaimAssessment
): ClaimAssessment {
  const severity =
    assessment.severityLevel === "Moderate" ||
    assessment.severityLevel === "Severe" ||
    assessment.severityLevel === "Total Loss Risk"
      ? assessment.severityLevel
      : "Minor";

  return {
    detectedVehicle: {
      makeModel: clampStr(assessment.detectedVehicle?.makeModel, 120),
      color: clampStr(assessment.detectedVehicle?.color, 60),
      bodyType: clampStr(assessment.detectedVehicle?.bodyType, 60),
      confidenceNoteEn: clampStr(
        assessment.detectedVehicle?.confidenceNoteEn,
        400
      ),
      confidenceNoteMy: clampStr(
        assessment.detectedVehicle?.confidenceNoteMy,
        600
      ),
    },
    impactZoneSummaryEn: clampStr(assessment.impactZoneSummaryEn, 1000),
    impactZoneSummaryMy: clampStr(assessment.impactZoneSummaryMy, 1500),
    severityLevel: severity,
    safetyFlagsEn: (assessment.safetyFlagsEn || [])
      .slice(0, 20)
      .map((s) => clampStr(s, 250))
      .filter(Boolean),
    safetyFlagsMy: (assessment.safetyFlagsMy || [])
      .slice(0, 20)
      .map((s) => clampStr(s, 350))
      .filter(Boolean),
    lineItems: (assessment.lineItems || [])
      .slice(0, 40)
      .map((li, i) => sanitizeLineItem(li, i)),
    surveyorRemarksEn: clampStr(assessment.surveyorRemarksEn, 1500),
    surveyorRemarksMy: clampStr(assessment.surveyorRemarksMy, 2200),
  };
}

function timestampToIso(ts: unknown): string {
  if (ts instanceof Timestamp) {
    return ts.toDate().toISOString();
  }
  if (typeof ts === "string") {
    return ts;
  }
  return new Date().toISOString();
}

export async function checkIsAdminUser(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (
    user.email &&
    user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  ) {
    return true;
  }
  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, "admins", user.uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchClaimsFromCloud(
  user: User,
  isAdmin: boolean
): Promise<SavedClaimRecord[]> {
  const path = "claims";
  try {
    const q = isAdmin
      ? query(
          collection(db, path),
          orderBy("updatedAt", "desc"),
          limit(60)
        )
      : query(
          collection(db, path),
          where("createdByUid", "==", user.uid),
          limit(60)
        );

    const snapshot = await getDocs(q);
    const rows: SavedClaimRecord[] = snapshot.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const rawForm = (data.form || {}) as Record<string, unknown>;
      const rawAssessment = (data.assessment || {}) as Partial<ClaimAssessment>;
      const safeAssessment = sanitizeAssessmentForFirestore({
        detectedVehicle: rawAssessment.detectedVehicle || {
          makeModel: clampStr(rawForm.makeModel ?? data.makeModel, 120),
          color: "-",
          bodyType: "-",
          confidenceNoteEn: "",
          confidenceNoteMy: "",
        },
        impactZoneSummaryEn: rawAssessment.impactZoneSummaryEn || "",
        impactZoneSummaryMy: rawAssessment.impactZoneSummaryMy || "",
        severityLevel: rawAssessment.severityLevel || "Moderate",
        safetyFlagsEn: Array.isArray(rawAssessment.safetyFlagsEn)
          ? rawAssessment.safetyFlagsEn
          : [],
        safetyFlagsMy: Array.isArray(rawAssessment.safetyFlagsMy)
          ? rawAssessment.safetyFlagsMy
          : [],
        lineItems: Array.isArray(rawAssessment.lineItems)
          ? rawAssessment.lineItems
          : [],
        surveyorRemarksEn: rawAssessment.surveyorRemarksEn || "",
        surveyorRemarksMy: rawAssessment.surveyorRemarksMy || "",
      });
      const staffName =
        clampStr(data.staffName, 100) ||
        clampStr(data.createdByEmail, 100) ||
        "FNIG Staff";

      return {
        id: d.id,
        savedAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
        staffName,
        createdByUid: clampStr(data.createdByUid, 128),
        createdByEmail: clampStr(data.createdByEmail, 160),
        status: data.status === "reviewed" ? "reviewed" : "saved",
        form: {
          claimRef: clampStr(rawForm.claimRef ?? data.claimRef, 60),
          staffName,
          insuredName: clampStr(rawForm.insuredName, 120),
          vehicleId: clampStr(rawForm.vehicleId, 80),
          makeModel: clampStr(rawForm.makeModel, 120),
          year: clampStr(rawForm.year, 20),
          licensePlate: clampStr(rawForm.licensePlate, 40),
          policyType:
            rawForm.policyType === "Third Party" ||
            rawForm.policyType === "Workshop Cash"
              ? rawForm.policyType
              : "Comprehensive",
          marketValueMMK: safeNonNegNumber(rawForm.marketValueMMK),
          preferredGrade:
            rawForm.preferredGrade === "B" || rawForm.preferredGrade === "C"
              ? rawForm.preferredGrade
              : "A",
          depreciationPct: safeNonNegNumber(rawForm.depreciationPct),
          deductibleMMK: safeNonNegNumber(rawForm.deductibleMMK),
          includeCommercialTax: Boolean(rawForm.includeCommercialTax),
          adjusterNotes: clampStr(rawForm.adjusterNotes, 1500),
        },
        photosCount: safeNonNegNumber(data.photosCount),
        assessment: safeAssessment,
        partsSubtotalMMK: safeNonNegNumber(data.partsSubtotalMMK),
        paintMaterialSubtotalMMK: safeNonNegNumber(
          data.paintMaterialSubtotalMMK
        ),
        laborSubtotalMMK: safeNonNegNumber(data.laborSubtotalMMK),
        netTotalMMK: safeNonNegNumber(data.netTotalMMK),
      };
    });

    rows.sort((a, b) => {
      const ta = new Date(a.updatedAt || a.savedAt).getTime();
      const tb = new Date(b.updatedAt || b.savedAt).getTime();
      return tb - ta;
    });

    return rows;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveClaimToCloud(params: {
  user: User;
  existingDocId?: string | null;
  form: ClaimFormState;
  photosCount: number;
  assessment: ClaimAssessment;
  totals: {
    partsSubtotal: number;
    paintMaterialSubtotal: number;
    laborSubtotal: number;
    netTotal: number;
  };
}): Promise<string> {
  const { user, existingDocId, form, photosCount, assessment, totals } = params;
  const cleanForm = sanitizeFormForFirestore(form);
  const cleanAssessment = sanitizeAssessmentForFirestore(assessment);

  const staffName =
    cleanForm.staffName ||
    clampStr(user.displayName, 100) ||
    clampStr(user.email, 100) ||
    "FNIG Staff";

  const hasExistingId = Boolean(
    existingDocId && /^[a-zA-Z0-9_-]{1,128}$/.test(existingDocId)
  );
  const docId = hasExistingId
    ? (existingDocId as string)
    : makeSafeDocId(
        `${cleanForm.claimRef}_${user.uid.slice(0, 8)}_${Date.now().toString(36)}`
      );

  const docRef = doc(db, "claims", docId);
  const path = `claims/${docId}`;

  const payloadFields = {
    claimRef: cleanForm.claimRef,
    staffName,
    photosCount: Math.min(8, Math.max(0, safeNonNegNumber(photosCount))),
    makeModel: clampStr(
      cleanForm.makeModel || cleanAssessment.detectedVehicle?.makeModel,
      120
    ),
    licensePlate: cleanForm.licensePlate,
    insuredName: cleanForm.insuredName,
    policyType: cleanForm.policyType,
    preferredGrade: cleanForm.preferredGrade,
    severityLevel: cleanAssessment.severityLevel,
    partsSubtotalMMK: safeNonNegNumber(totals.partsSubtotal),
    paintMaterialSubtotalMMK: safeNonNegNumber(totals.paintMaterialSubtotal),
    laborSubtotalMMK: safeNonNegNumber(totals.laborSubtotal),
    netTotalMMK: safeNonNegNumber(totals.netTotal),
    form: sanitizeFormWithoutStaffName(cleanForm),
    assessment: cleanAssessment,
  };

  const createNewDoc = async (targetRef: ReturnType<typeof doc>) => {
    await setDoc(targetRef, {
      ...payloadFields,
      createdByUid: user.uid,
      createdByEmail: clampStr(user.email, 160) || "staff@fnig.local",
      status: "saved",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  };

  try {
    if (hasExistingId) {
      try {
        await updateDoc(docRef, {
          ...payloadFields,
          updatedAt: serverTimestamp(),
        });
      } catch (updateErr: unknown) {
        const code =
          typeof (updateErr as { code?: unknown })?.code === "string"
            ? (updateErr as { code: string }).code
            : "";
        const msg =
          updateErr instanceof Error ? updateErr.message.toLowerCase() : "";
        if (code === "not-found" || msg.includes("no document to update")) {
          await createNewDoc(docRef);
        } else {
          throw updateErr;
        }
      }
    } else {
      await createNewDoc(docRef);
    }
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateClaimStatusInCloud(
  claimId: string,
  status: "saved" | "reviewed"
): Promise<void> {
  const path = `claims/${claimId}`;
  try {
    await updateDoc(doc(db, "claims", claimId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteClaimFromCloud(claimId: string): Promise<void> {
  const path = `claims/${claimId}`;
  try {
    await deleteDoc(doc(db, "claims", claimId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const VALID_CATEGORIES: PartCategory[] = [
  "Paint & Body",
  "Body / Exterior",
  "Paint Only",
  "Lighting",
  "Exterior Trim",
  "Glass",
  "Cooling / Mechanical",
  "Structural",
  "Suspension / Wheel",
];

function sanitizeWorkshopItem(
  item: WorkshopRateItem,
  idx: number
): WorkshopRateItem {
  const cat = VALID_CATEGORIES.includes(item.category)
    ? item.category
    : "Paint & Body";
  const bodyLabor = safeNonNegNumber(item.bodyLaborMMK);
  const paintLabor = safeNonNegNumber(item.paintLaborMMK);
  const partPrice = safeNonNegNumber(item.partPriceMMK);
  const paintMat = safeNonNegNumber(item.paintMaterialMMK);
  const sum = bodyLabor + paintLabor + partPrice + paintMat;
  const totalMMK = safeNonNegNumber(item.totalMMK) || sum;

  return {
    id: clampStr(item.id, 60) || `ws-item-${idx + 1}`,
    itemNameEn: clampStr(item.itemNameEn, 120) || "Panel / Part",
    itemNameMy: clampStr(item.itemNameMy, 180) || "အစိတ်အပိုင်း",
    panelCode: clampStr(item.panelCode, 32) || "CUSTOM",
    category: cat,
    bodyLaborMMK: bodyLabor,
    paintLaborMMK: paintLabor,
    partPriceMMK: partPrice,
    paintMaterialMMK: paintMat,
    totalMMK,
    notes: clampStr(item.notes, 160),
  };
}

function sanitizeWorkshopsForFirestore(
  workshops: WorkshopProfile[]
): WorkshopProfile[] {
  return workshops.slice(0, 50).map((w, wIdx) => ({
    id: clampStr(w.id, 80) || `ws-${Date.now()}-${wIdx}`,
    name: clampStr(w.name, 100) || `Workshop ${wIdx + 1}`,
    grade: w.grade === "B" || w.grade === "C" ? w.grade : "A",
    sourceFileName: clampStr(w.sourceFileName, 140),
    updatedAt: clampStr(w.updatedAt, 40) || new Date().toISOString(),
    summaryEn: clampStr(w.summaryEn, 300),
    summaryMy: clampStr(w.summaryMy, 450),
    items: (Array.isArray(w.items) ? w.items : [])
      .slice(0, 60)
      .map((it, idx) => sanitizeWorkshopItem(it, idx)),
  }));
}

export async function loadSharedPriceConfig(): Promise<{
  parts?: PartCatalogItem[];
  panelRates?: PanelPaintRate[];
  vehicles?: VehicleMarketPrice[];
  workshops?: WorkshopProfile[];
  benchmarkReport?: BenchmarkInsightReport | null;
  updatedByEmail?: string;
  updatedAt?: string;
} | null> {
  const path = "priceConfigs/default";
  try {
    const snap = await getDoc(doc(db, "priceConfigs", "default"));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      parts: Array.isArray(data.parts)
        ? (data.parts as PartCatalogItem[])
        : undefined,
      panelRates: Array.isArray(data.panelRates)
        ? (data.panelRates as PanelPaintRate[])
        : undefined,
      vehicles: Array.isArray(data.vehicles)
        ? (data.vehicles as VehicleMarketPrice[])
        : undefined,
      workshops: Array.isArray(data.workshops)
        ? sanitizeWorkshopsForFirestore(data.workshops as WorkshopProfile[])
        : undefined,
      benchmarkReport:
        data.benchmarkReport && typeof data.benchmarkReport === "object"
          ? (data.benchmarkReport as BenchmarkInsightReport)
          : null,
      updatedByEmail: clampStr(data.updatedByEmail, 160),
      updatedAt: timestampToIso(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function publishPriceConfigToCloud(params: {
  user: User;
  parts: PartCatalogItem[];
  panelRates: PanelPaintRate[];
  vehicles: VehicleMarketPrice[];
  workshops?: WorkshopProfile[];
  benchmarkReport?: BenchmarkInsightReport | null;
}): Promise<void> {
  const {
    user,
    parts,
    panelRates,
    vehicles,
    workshops = [],
    benchmarkReport = null,
  } = params;
  const path = "priceConfigs/default";
  try {
    await setDoc(doc(db, "priceConfigs", "default"), {
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
      updatedByEmail: clampStr(user.email, 160) || BOOTSTRAPPED_ADMIN_EMAIL,
      parts: parts.slice(0, 200),
      panelRates: panelRates.slice(0, 60),
      vehicles: vehicles.slice(0, 150),
      workshops: sanitizeWorkshopsForFirestore(workshops),
      benchmarkReport,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function sanitizeActualEstimateItem(
  item: ActualEstimateLineItem,
  idx: number
): ActualEstimateLineItem {
  const cat = VALID_CATEGORIES.includes(item.category)
    ? item.category
    : "Paint & Body";
  const validAction =
    item.action === "Replace" ||
    item.action === "Polish / Blend" ||
    item.action === "Inspect / Align"
      ? item.action
      : "Repair & Spray Paint";
  const partPrice = safeNonNegNumber(item.partPriceMMK);
  const bodyLabor = safeNonNegNumber(item.bodyLaborMMK);
  const paintLabor = safeNonNegNumber(item.paintLaborMMK);
  const paintMat = safeNonNegNumber(item.paintMaterialMMK);
  const sum = partPrice + bodyLabor + paintLabor + paintMat;
  const totalMMK = safeNonNegNumber(item.totalMMK) || sum;

  return {
    id: clampStr(item.id, 80) || `ae-item-${idx + 1}`,
    itemNameEn: clampStr(item.itemNameEn, 160) || "Repair Line Item",
    itemNameMy: clampStr(item.itemNameMy, 240) || "ပြင်ဆင်မှု အစိတ်အပိုင်း",
    panelCode: clampStr(item.panelCode, 40) || "CUSTOM",
    category: cat,
    action: validAction,
    partPriceMMK: partPrice,
    bodyLaborMMK: bodyLabor,
    paintLaborMMK: paintLabor,
    paintMaterialMMK: paintMat,
    totalMMK,
    notes: clampStr(item.notes, 200),
  };
}

export async function fetchActualEstimatesFromCloud(
  user: User,
  isAdmin: boolean
): Promise<ActualWorkshopEstimate[]> {
  const path = "actualEstimates";
  try {
    const q = isAdmin
      ? query(
          collection(db, path),
          orderBy("updatedAt", "desc"),
          limit(200)
        )
      : query(
          collection(db, path),
          where("createdByUid", "==", user.uid),
          limit(200)
        );
    const snap = await getDocs(q);
    const list: ActualWorkshopEstimate[] = snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const rawItems = Array.isArray(data.items)
        ? (data.items as ActualEstimateLineItem[])
        : [];
      return {
        id: d.id,
        workshopName: clampStr(data.workshopName, 120) || "Partner Workshop",
        grade: data.grade === "B" || data.grade === "C" ? data.grade : "A",
        vehicleMakeModel: clampStr(data.vehicleMakeModel, 120),
        vehicleYear: clampStr(data.vehicleYear, 20),
        quoteDate: clampStr(data.quoteDate, 40),
        quoteRef: clampStr(data.quoteRef, 60),
        sourceFileName: clampStr(data.sourceFileName, 160),
        updatedAt: timestampToIso(data.updatedAt),
        partsSubtotalMMK: safeNonNegNumber(data.partsSubtotalMMK),
        laborSubtotalMMK: safeNonNegNumber(data.laborSubtotalMMK),
        paintSubtotalMMK: safeNonNegNumber(data.paintSubtotalMMK),
        totalMMK: safeNonNegNumber(data.totalMMK),
        summaryEn: clampStr(data.summaryEn, 400),
        summaryMy: clampStr(data.summaryMy, 600),
        items: rawItems.slice(0, 80).map((it, i) => sanitizeActualEstimateItem(it, i)),
        createdByUid: clampStr(data.createdByUid, 128),
      };
    });
    list.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveActualEstimateToCloud(params: {
  user: User;
  estimate: ActualWorkshopEstimate;
}): Promise<ActualWorkshopEstimate> {
  const { user, estimate } = params;
  const isUpdate = Boolean(
    estimate.createdByUid && /^[a-zA-Z0-9_-]{1,128}$/.test(estimate.id)
  );
  const docId = isUpdate
    ? estimate.id
    : makeSafeDocId(
        `ae_${estimate.id}_${Date.now().toString(36)}`
      );
  const docRef = doc(db, "actualEstimates", docId);
  const path = `actualEstimates/${docId}`;

  const cleanItems = (Array.isArray(estimate.items) ? estimate.items : [])
    .slice(0, 80)
    .map((it, idx) => sanitizeActualEstimateItem(it, idx));

  const validGrade: PartGrade =
    estimate.grade === "B" || estimate.grade === "C" ? estimate.grade : "A";

  const fields = {
    workshopName: clampStr(estimate.workshopName, 120) || "Partner Workshop",
    grade: validGrade,
    vehicleMakeModel: clampStr(estimate.vehicleMakeModel, 120) || "-",
    vehicleYear: clampStr(estimate.vehicleYear, 20),
    quoteDate: clampStr(estimate.quoteDate, 40),
    quoteRef: clampStr(estimate.quoteRef, 60),
    sourceFileName: clampStr(estimate.sourceFileName, 160),
    partsSubtotalMMK: safeNonNegNumber(estimate.partsSubtotalMMK),
    laborSubtotalMMK: safeNonNegNumber(estimate.laborSubtotalMMK),
    paintSubtotalMMK: safeNonNegNumber(estimate.paintSubtotalMMK),
    totalMMK: safeNonNegNumber(estimate.totalMMK),
    summaryEn: clampStr(estimate.summaryEn, 400),
    summaryMy: clampStr(estimate.summaryMy, 600),
    items: cleanItems,
  };

  const createActualDoc = async () => {
    await setDoc(docRef, {
      ...fields,
      createdByUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  };

  try {
    if (isUpdate) {
      try {
        await updateDoc(docRef, {
          ...fields,
          updatedAt: serverTimestamp(),
        });
      } catch (updateErr: unknown) {
        const code =
          typeof (updateErr as { code?: unknown })?.code === "string"
            ? (updateErr as { code: string }).code
            : "";
        const msg =
          updateErr instanceof Error ? updateErr.message.toLowerCase() : "";
        if (code === "not-found" || msg.includes("no document to update")) {
          await createActualDoc();
        } else {
          throw updateErr;
        }
      }
    } else {
      await createActualDoc();
    }
    return {
      ...estimate,
      ...fields,
      id: docId,
      createdByUid: estimate.createdByUid || user.uid,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteActualEstimateFromCloud(
  estimateId: string
): Promise<void> {
  const path = `actualEstimates/${estimateId}`;
  try {
    await deleteDoc(doc(db, "actualEstimates", estimateId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
