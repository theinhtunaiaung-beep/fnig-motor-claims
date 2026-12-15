export type Language = "en" | "my";

export type PartGrade = "A" | "B" | "C";

export type PartCategory =
  | "Paint & Body"
  | "Body / Exterior"
  | "Paint Only"
  | "Lighting"
  | "Exterior Trim"
  | "Glass"
  | "Cooling / Mechanical"
  | "Structural"
  | "Suspension / Wheel";

export type RepairAction =
  | "Replace"
  | "Repair & Spray Paint"
  | "Polish / Blend"
  | "Inspect / Align";

export interface PartCatalogItem {
  id: string;
  code: string;
  nameEn: string;
  nameMy: string;
  category: PartCategory;
  gradeA: number;
  gradeALabor: number;
  gradeB: number;
  gradeBLabor: number;
  gradeC: number;
  gradeCLabor: number;
  paintMaterialMMK: number;
  notes?: string;
}

export interface PanelPaintRate {
  id: string;
  panelCode: string;
  panelNameEn: string;
  panelNameMy: string;
  dentRepairLaborMMK: number;
  sprayPaintingLaborMMK: number;
  paintMaterialMMK: number;
}

export interface VehicleMarketPrice {
  id: string;
  make: string;
  model: string;
  yearRange: string;
  bodyType: string;
  marketMinMMK: number;
  marketMaxMMK: number;
  referenceMMK: number;
  suggestedDepreciationPct: number;
}

export interface WorkshopRateItem {
  id: string;
  itemNameEn: string;
  itemNameMy: string;
  panelCode: string;
  category: PartCategory;
  bodyLaborMMK: number;
  paintLaborMMK: number;
  partPriceMMK: number;
  paintMaterialMMK: number;
  totalMMK: number;
  notes?: string;
}

export interface WorkshopProfile {
  id: string;
  name: string;
  grade: PartGrade;
  sourceFileName: string;
  updatedAt: string;
  summaryEn: string;
  summaryMy: string;
  items: WorkshopRateItem[];
}

export interface ActualEstimateLineItem {
  id: string;
  itemNameEn: string;
  itemNameMy: string;
  panelCode: string;
  category: PartCategory;
  action: RepairAction;
  partPriceMMK: number;
  bodyLaborMMK: number;
  paintLaborMMK: number;
  paintMaterialMMK: number;
  totalMMK: number;
  notes?: string;
}

export interface ActualWorkshopEstimate {
  id: string;
  workshopName: string;
  grade: PartGrade;
  vehicleMakeModel: string;
  vehicleYear: string;
  quoteDate: string;
  quoteRef: string;
  sourceFileName: string;
  updatedAt: string;
  partsSubtotalMMK: number;
  laborSubtotalMMK: number;
  paintSubtotalMMK: number;
  totalMMK: number;
  summaryEn: string;
  summaryMy: string;
  items: ActualEstimateLineItem[];
  createdByUid?: string;
}

export interface BenchmarkRecommendation {
  panelCode: string;
  itemNameEn: string;
  itemNameMy: string;
  sampleCount: number;
  avgActualPartMMK: number;
  avgActualLaborMMK: number;
  recommendedGradeAPartMMK: number;
  recommendedGradeALaborMMK: number;
  recommendedGradeBPartMMK: number;
  recommendedGradeBLaborMMK: number;
  recommendedGradeCPartMMK: number;
  recommendedGradeCLaborMMK: number;
  rationaleEn: string;
  rationaleMy: string;
}

export interface BenchmarkInsightReport {
  generatedAt: string;
  totalQuotesAnalyzed: number;
  avgVariancePctVsBasic: number;
  executiveSummaryEn: string;
  executiveSummaryMy: string;
  keyFindingsEn: string[];
  keyFindingsMy: string[];
  recommendations: BenchmarkRecommendation[];
}

export interface UploadedPhoto {
  id: string;
  name: string;
  dataUrl: string;
  originalSizeKB: number;
  compressedSizeKB: number;
  width: number;
  height: number;
  angleNote: string;
}

export interface ClaimFormState {
  claimRef: string;
  staffName: string;
  insuredName: string;
  vehicleId: string;
  makeModel: string;
  year: string;
  licensePlate: string;
  policyType: "Comprehensive" | "Third Party" | "Workshop Cash";
  marketValueMMK: number;
  preferredGrade: PartGrade;
  depreciationPct: number;
  deductibleMMK: number;
  includeCommercialTax: boolean;
  adjusterNotes: string;
}

export interface EstimateLineItem {
  id: string;
  partCode: string;
  itemNameEn: string;
  itemNameMy: string;
  category: string;
  damageDescriptionEn: string;
  damageDescriptionMy: string;
  recommendedAction: RepairAction;
  recommendedGrade: PartGrade;
  quantity: number;
  partPriceMMK: number;
  paintMaterialMMK: number;
  laborPriceMMK: number;
  photoIndex: number;
}

export interface ClaimAssessment {
  detectedVehicle: {
    makeModel: string;
    color: string;
    bodyType: string;
    confidenceNoteEn: string;
    confidenceNoteMy: string;
  };
  impactZoneSummaryEn: string;
  impactZoneSummaryMy: string;
  severityLevel: "Minor" | "Moderate" | "Severe" | "Total Loss Risk";
  safetyFlagsEn: string[];
  safetyFlagsMy: string[];
  lineItems: EstimateLineItem[];
  surveyorRemarksEn: string;
  surveyorRemarksMy: string;
}

export type ClaimRecordStatus = "saved" | "reviewed";

export interface SavedClaimRecord {
  id: string;
  savedAt: string;
  updatedAt?: string;
  staffName: string;
  createdByUid?: string;
  createdByEmail?: string;
  status: ClaimRecordStatus;
  form: ClaimFormState;
  photosCount: number;
  thumbnailDataUrl?: string;
  assessment: ClaimAssessment;
  partsSubtotalMMK: number;
  paintMaterialSubtotalMMK: number;
  laborSubtotalMMK: number;
  netTotalMMK: number;
}
