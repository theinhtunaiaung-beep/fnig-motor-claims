import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

interface IncomingPhoto {
  id: string;
  name: string;
  dataUrl: string;
  angleNote?: string;
}

interface CatalogPartInput {
  code: string;
  nameEn: string;
  nameMy: string;
  category: string;
  gradeA: number;
  gradeALabor: number;
  gradeB: number;
  gradeBLabor: number;
  gradeC: number;
  gradeCLabor: number;
  paintMaterialMMK: number;
  notes?: string;
}

interface PanelRateInput {
  panelCode: string;
  panelNameEn: string;
  panelNameMy: string;
  dentRepairLaborMMK: number;
  sprayPaintingLaborMMK: number;
  paintMaterialMMK: number;
}

interface SelectedWorkshopItemInput {
  panelCode: string;
  itemNameEn: string;
  itemNameMy: string;
  bodyLaborMMK: number;
  paintLaborMMK: number;
  partPriceMMK: number;
  paintMaterialMMK: number;
  totalMMK: number;
  notes?: string;
}

interface EstimateRequestBody {
  photos: IncomingPhoto[];
  vehicle: {
    makeModel: string;
    year: string;
    licensePlate: string;
    policyType: string;
    marketValueMMK: number;
  };
  preferredGrade: "A" | "B" | "C";
  adjusterNotes: string;
  catalogParts: CatalogPartInput[];
  panelRates?: PanelRateInput[];
  selectedWorkshop?: {
    name: string;
    grade: "A" | "B" | "C";
    summaryEn?: string;
    items: SelectedWorkshopItemInput[];
  } | null;
  workshopBasicBenchmarks?: Array<{
    panelCode: string;
    itemNameEn: string;
    workshopCount: number;
    avgPartMMK: number;
    avgLaborMMK: number;
    avgPaintMatMMK: number;
    avgTotalMMK: number;
  }>;
  actualPanelBenchmarks?: Array<{
    panelCode: string;
    action: string;
    sampleCount: number;
    gradeMatchedCount: number;
    avgPartMMK: number;
    avgLaborMMK: number;
    avgPaintMatMMK: number;
    avgTotalMMK: number;
    minTotalMMK: number;
    maxTotalMMK: number;
  }>;
  topActualQuotes?: Array<{
    workshopName: string;
    grade: string;
    vehicleMakeModel: string;
    totalMMK: number;
    items: Array<{
      panelCode: string;
      itemNameEn: string;
      action: string;
      partPriceMMK: number;
      laborMMK: number;
      paintMaterialMMK: number;
      totalMMK: number;
    }>;
  }>;
  pricingReferenceMeta?: {
    workshopsCount: number;
    gradeWorkshopsCount: number;
    actualQuotesCount: number;
  };
  benchmarkHints?: string;
}

interface ExtractPricesRequestBody {
  fileName: string;
  mimeType: string;
  dataBase64: string;
  targetGrade?: "AUTO" | "A" | "B" | "C";
}

interface AnalyzeBenchmarksRequestBody {
  workshops: Array<{
    name: string;
    grade: "A" | "B" | "C";
    items: Array<{
      panelCode: string;
      itemNameEn: string;
      bodyLaborMMK: number;
      paintLaborMMK: number;
      partPriceMMK: number;
      paintMaterialMMK: number;
      totalMMK: number;
    }>;
  }>;
  actualEstimates: Array<{
    workshopName: string;
    grade: "A" | "B" | "C";
    vehicleMakeModel: string;
    totalMMK: number;
    items: Array<{
      panelCode: string;
      itemNameEn: string;
      action: string;
      partPriceMMK: number;
      bodyLaborMMK: number;
      paintLaborMMK: number;
      paintMaterialMMK: number;
      totalMMK: number;
    }>;
  }>;
  catalogParts: Array<{
    code: string;
    nameEn: string;
    gradeA: number;
    gradeALabor: number;
    gradeB: number;
    gradeBLabor: number;
    gradeC: number;
    gradeCLabor: number;
  }>;
}

interface NormalizedLineItem {
  partCode: string;
  itemNameEn: string;
  itemNameMy: string;
  category: string;
  damageDescriptionEn: string;
  damageDescriptionMy: string;
  recommendedAction:
    | "Replace"
    | "Repair & Spray Paint"
    | "Polish / Blend"
    | "Inspect / Align";
  recommendedGrade: "A" | "B" | "C";
  quantity: number;
  partPriceMMK: number;
  paintMaterialMMK: number;
  laborPriceMMK: number;
  photoIndex: number;
}

interface NormalizedAssessment {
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
  lineItems: NormalizedLineItem[];
  surveyorRemarksEn: string;
  surveyorRemarksMy: string;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("SERVER_AI_KEY_MISSING");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(
    dataUrl.trim()
  );
  if (!match) {
    return null;
  }
  return {
    mimeType: match[1],
    data: match[2].replace(/\s+/g, ""),
  };
}

function extractJsonValue(rawText: string): unknown {
  const cleaned = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("INVALID_JSON_RESPONSE");
  }
}

function strOr(val: unknown, fallback = ""): string {
  return typeof val === "string" && val.trim() ? val.trim() : fallback;
}

function nonNegInt(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
}

function strArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim());
}

let hydrogenQuotaCooldownUntil = 0;

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
    ),
  ]);
}

function isFatalGeminiConfigError(msg: string): boolean {
  return (
    msg === "SERVER_AI_KEY_MISSING" ||
    msg.includes("API_KEY_INVALID") ||
    msg.includes("PERMISSION_DENIED")
  );
}

function isDailyQuotaError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    msg.includes("GenerateRequestsPerDay") ||
    lower.includes("per day limit exceeded") ||
    lower.includes("exceeded your current quota")
  );
}

function isTransientGeminiError(msg: string): boolean {
  if (
    msg.includes("INVALID_ARGUMENT") ||
    msg.includes("Unable to process") ||
    msg.includes("400")
  ) {
    return false;
  }
  return (
    msg.includes("503") ||
    msg.includes("502") ||
    msg.includes("504") ||
    msg.includes("500") ||
    msg.includes("INTERNAL") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("DEADLINE_EXCEEDED") ||
    msg.includes("high demand") ||
    msg.includes("429") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("timed out") ||
    msg.includes("EMPTY_AI_RESPONSE") ||
    msg.includes("INVALID_JSON_RESPONSE") ||
    msg.includes("INVALID_ASSESSMENT_STRUCTURE") ||
    msg.includes("INVALID_EXTRACT_STRUCTURE") ||
    msg.includes("INVALID_BENCHMARK_STRUCTURE") ||
    msg.includes("ECONNRESET") ||
    msg.includes("fetch failed")
  );
}

async function executeGeminiWithResilience<T>(
  runModel: (modelName: string) => Promise<T>,
  opts?: { primaryTimeoutMs?: number; fallbackTimeoutMs?: number }
): Promise<T> {
  const primaryTimeout = opts?.primaryTimeoutMs ?? 38000;
  const fallbackTimeout = opts?.fallbackTimeoutMs ?? 42000;

  let lastErr: unknown;

  if (Date.now() >= hydrogenQuotaCooldownUntil) {
    const primaryBackoffMs = [1000, 0];
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await withTimeout(
          runModel("gemini-4-hydrogen"),
          primaryTimeout,
          "gemini-4-hydrogen"
        );
      } catch (firstErr: unknown) {
        lastErr = firstErr;
        const msg =
          firstErr instanceof Error ? firstErr.message : String(firstErr);
        if (isFatalGeminiConfigError(msg)) {
          throw firstErr;
        }
        if (isDailyQuotaError(msg)) {
          hydrogenQuotaCooldownUntil = Date.now() + 30 * 60 * 1000;
          console.warn(
            "gemini-4-hydrogen daily quota reached; routing requests to gemini-3.5-flash-lite for 30m."
          );
          break;
        }
        if (!isTransientGeminiError(msg)) {
          throw firstErr;
        }
        if (attempt === 0) {
          console.warn(
            `gemini-4-hydrogen attempt 1 failed (${msg.slice(0, 140)}), retrying in ${primaryBackoffMs[0]}ms...`
          );
          await new Promise((r) => setTimeout(r, primaryBackoffMs[0]));
        } else {
          console.warn(
            "Primary model unavailable after retry, switching to gemini-3.5-flash-lite:",
            msg.slice(0, 180)
          );
        }
      }
    }
  }

  const backoffMs = [1200, 2600, 5000, 0];
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await withTimeout(
        runModel("gemini-3.5-flash-lite"),
        fallbackTimeout,
        "gemini-3.5-flash-lite"
      );
    } catch (err: unknown) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (
        isFatalGeminiConfigError(msg) ||
        attempt === 3 ||
        !isTransientGeminiError(msg)
      ) {
        throw err;
      }
      console.warn(
        `gemini-3.5-flash-lite attempt ${attempt + 1} failed (${msg.slice(0, 120)}), retrying in ${backoffMs[attempt]}ms...`
      );
      await new Promise((r) => setTimeout(r, backoffMs[attempt]));
    }
  }
  throw lastErr;
}

function sendGeminiErrorResponse(
  res: express.Response,
  err: unknown,
  fallbackEn: string,
  fallbackMy: string
): void {
  const message = err instanceof Error ? err.message : fallbackEn;

  if (
    message === "SERVER_AI_KEY_MISSING" ||
    message.includes("API_KEY_INVALID") ||
    message.includes("PERMISSION_DENIED")
  ) {
    res.status(503).json({
      error:
        "AI assessment service is temporarily unavailable. Please check the API key configuration in Settings > Secrets or try again shortly.",
      errorMy:
        "AI စစ်ဆေးတွက်ချက်မှု ဆာဗာ ယာယီချိတ်ဆက်မရပါ။ Settings > Secrets တွင် API Key စစ်ဆေးပါ သို့မဟုတ် ခဏအကြာ ထပ်မံကြိုးစားပါ။",
    });
    return;
  }

  if (isDailyQuotaError(message)) {
    res.status(429).json({
      error:
        "Daily free-tier AI quota is exhausted. Please select or add a billing-enabled GEMINI_API_KEY in Settings > Secrets, or try again later.",
      errorMy:
        "နေ့စဉ် AI အခမဲ့အသုံးပြုခွင့် ပြည့်သွားပါသည်။ Settings > Secrets တွင် Billing ချိတ်ဆက်ထားသော GEMINI_API_KEY ထည့်သွင်းပါ သို့မဟုတ် နောက်မှ ထပ်မံကြိုးစားပါ။",
    });
    return;
  }

  if (
    message.includes("503") ||
    message.includes("UNAVAILABLE") ||
    message.includes("high demand") ||
    message.includes("429") ||
    message.includes("RESOURCE_EXHAUSTED")
  ) {
    res.status(503).json({
      error:
        "AI servers are experiencing temporary high demand. Please try again in a few seconds.",
      errorMy:
        "AI ဆာဗာတွင် ယာယီအသုံးပြုသူများပြားနေပါသည်။ စက္ကန့်အနည်းငယ်အကြာ ထပ်မံနှိပ်ကြည့်ပါ။",
    });
    return;
  }

  if (message.includes("timed out") || message.includes("DEADLINE_EXCEEDED")) {
    res.status(504).json({
      error: "AI analysis took too long. Please retry or split large files.",
      errorMy:
        "AI စစ်ဆေးမှု အချိန်ကြာမြင့်သွားပါသည်။ ထပ်မံနှိပ်၍ စမ်းကြည့်ပါ။",
    });
    return;
  }

  if (
    message === "EMPTY_AI_RESPONSE" ||
    message === "INVALID_JSON_RESPONSE" ||
    message.startsWith("INVALID_")
  ) {
    if (
      message.includes("INVALID_ARGUMENT") ||
      message.includes("Unable to process")
    ) {
      res.status(400).json({
        error: "Could not read this PDF or image format. Please check the file.",
        errorMy: "ဤ PDF / ဓာတ်ပုံဖိုင်ကို ဖတ်၍မရပါ။ ဖိုင်ပုံစံစစ်ဆေးပါ။",
      });
      return;
    }
    res.status(502).json({
      error: "AI service returned an incomplete result. Please retry.",
      errorMy: "AI စနစ်မှ ရလဒ်ပုံစံ မပြည့်စုံသဖြင့် ထပ်မံနှိပ်ကြည့်ပေးပါ။",
    });
    return;
  }

  if (message.includes("Unable to process")) {
    res.status(400).json({
      error: "Could not read this PDF or image format. Please check the file.",
      errorMy: "ဤ PDF / ဓာတ်ပုံဖိုင်ကို ဖတ်၍မရပါ။ ဖိုင်ပုံစံစစ်ဆေးပါ။",
    });
    return;
  }

  res.status(500).json({ error: fallbackEn, errorMy: fallbackMy });
}

function normalizeServerAssessment(
  parsed: unknown,
  fallbackMakeModel: string,
  preferredGrade: "A" | "B" | "C"
): NormalizedAssessment | null {
  let root: unknown = parsed;
  if (Array.isArray(root) && root.length > 0) {
    root = root[0];
  }
  if (!root || typeof root !== "object" || Array.isArray(root)) {
    return null;
  }

  let obj = root as Record<string, unknown>;
  if (
    !Array.isArray(obj.lineItems) &&
    obj.assessment &&
    typeof obj.assessment === "object" &&
    !Array.isArray(obj.assessment)
  ) {
    obj = obj.assessment as Record<string, unknown>;
  }

  if (!Array.isArray(obj.lineItems)) {
    return null;
  }

  const dvRaw =
    obj.detectedVehicle && typeof obj.detectedVehicle === "object"
      ? (obj.detectedVehicle as Record<string, unknown>)
      : {};

  const severityRaw = strOr(obj.severityLevel, "Moderate");
  const severityLevel: NormalizedAssessment["severityLevel"] =
    severityRaw === "Minor" ||
    severityRaw === "Moderate" ||
    severityRaw === "Severe" ||
    severityRaw === "Total Loss Risk"
      ? severityRaw
      : "Moderate";

  const lineItems: NormalizedLineItem[] = obj.lineItems
    .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === "object"))
    .map((row) => {
      const actionRaw = strOr(row.recommendedAction, "Repair & Spray Paint");
      const recommendedAction: NormalizedLineItem["recommendedAction"] =
        actionRaw === "Replace" ||
        actionRaw === "Repair & Spray Paint" ||
        actionRaw === "Polish / Blend" ||
        actionRaw === "Inspect / Align"
          ? actionRaw
          : "Repair & Spray Paint";

      const gradeRaw = strOr(row.recommendedGrade, preferredGrade);
      const recommendedGrade: "A" | "B" | "C" =
        gradeRaw === "A" || gradeRaw === "B" || gradeRaw === "C"
          ? gradeRaw
          : preferredGrade;

      return {
        partCode: strOr(row.partCode, "CUSTOM"),
        itemNameEn: strOr(row.itemNameEn, "Damaged Part / Panel"),
        itemNameMy: strOr(row.itemNameMy, strOr(row.itemNameEn, "ထိခိုက်ပျက်စီးသည့် အစိတ်အပိုင်း")),
        category: strOr(row.category, "Body / Exterior"),
        damageDescriptionEn: strOr(row.damageDescriptionEn, "Visible impact damage"),
        damageDescriptionMy: strOr(
          row.damageDescriptionMy,
          strOr(row.damageDescriptionEn, "ထိခိုက်ပျက်စီးမှု တွေ့ရှိရသည်")
        ),
        recommendedAction,
        recommendedGrade,
        quantity: Math.max(1, nonNegInt(row.quantity, 1)),
        partPriceMMK: nonNegInt(row.partPriceMMK, 0),
        paintMaterialMMK: nonNegInt(row.paintMaterialMMK, 0),
        laborPriceMMK: nonNegInt(row.laborPriceMMK, 0),
        photoIndex: Math.max(1, nonNegInt(row.photoIndex, 1)),
      };
    });

  return {
    detectedVehicle: {
      makeModel: strOr(dvRaw.makeModel, fallbackMakeModel || "Motor Vehicle"),
      color: strOr(dvRaw.color, "-"),
      bodyType: strOr(dvRaw.bodyType, "-"),
      confidenceNoteEn: strOr(
        dvRaw.confidenceNoteEn,
        "Assessed from uploaded damage photos."
      ),
      confidenceNoteMy: strOr(
        dvRaw.confidenceNoteMy,
        "တင်သွင်းထားသော ဓာတ်ပုံများမှ စစ်ဆေးတွေ့ရှိချက် ဖြစ်ပါသည်။"
      ),
    },
    impactZoneSummaryEn: strOr(
      obj.impactZoneSummaryEn,
      "Exterior impact damage identified in uploaded vehicle photos."
    ),
    impactZoneSummaryMy: strOr(
      obj.impactZoneSummaryMy,
      "တင်သွင်းထားသော ဓာတ်ပုံများအရ ယာဉ်ထိခိုက်မှုများကို စစ်ဆေးတွေ့ရှိပါသည်။"
    ),
    severityLevel,
    safetyFlagsEn: strArray(obj.safetyFlagsEn),
    safetyFlagsMy: strArray(obj.safetyFlagsMy),
    lineItems,
    surveyorRemarksEn: strOr(
      obj.surveyorRemarksEn,
      `Estimated according to FNIG Grade ${preferredGrade} workshop pricing guidelines.`
    ),
    surveyorRemarksMy: strOr(
      obj.surveyorRemarksMy,
      `FNIG Grade ${preferredGrade} ဝပ်ရှော့ နှုန်းထားစံနှုန်းများနှင့်အညီ ခန့်မှန်းတွက်ချက်ထားပါသည်။`
    ),
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "35mb" }));

  app.get("/favicon.ico", (_req, res) => {
    res.status(204).end();
  });

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "FNIG Motor Claims AI Studio" });
  });

  app.post("/api/estimate", async (req, res) => {
    try {
      const body = req.body as EstimateRequestBody;

      if (!body || !Array.isArray(body.photos) || body.photos.length === 0) {
        res.status(400).json({
          error: "At least one vehicle damage photo is required.",
          errorMy: "ယာဉ်ထိခိုက်မှု ဓာတ်ပုံ အနည်းဆုံး (၁) ပုံ တင်သွင်းရန် လိုအပ်ပါသည်။",
        });
        return;
      }

      if (body.photos.length > 8) {
        res.status(400).json({
          error: "Maximum 8 photos are allowed per claim assessment.",
          errorMy: "အမှုတွဲတစ်ခုလျှင် ဓာတ်ပုံ အများဆုံး (၈) ပုံသာ တင်သွင်းနိုင်ပါသည်။",
        });
        return;
      }

      const imageParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
      for (const photo of body.photos) {
        const parsed = parseDataUrl(photo.dataUrl || "");
        if (!parsed) {
          res.status(400).json({
            error: `Invalid image encoding for "${photo.name || "photo"}".`,
            errorMy: `ဓာတ်ပုံဖိုင် "${photo.name || "photo"}" ဖတ်ရှု၍မရပါ။`,
          });
          return;
        }
        imageParts.push({ inlineData: parsed });
      }

      const ai = getGeminiClient();

      const grade: "A" | "B" | "C" =
        body.preferredGrade === "B" || body.preferredGrade === "C"
          ? body.preferredGrade
          : "A";

      const catalogSummary = (body.catalogParts || [])
        .slice(0, 60)
        .map((p) => {
          const partCost =
            grade === "A" ? p.gradeA : grade === "B" ? p.gradeB : p.gradeC;
          const laborCost =
            grade === "A"
              ? p.gradeALabor
              : grade === "B"
              ? p.gradeBLabor
              : p.gradeCLabor;
          return `${p.code} | ${p.nameEn} (${p.nameMy}) | Grade${grade}(Part:${partCost}, Labor:${laborCost}, PaintMat:${p.paintMaterialMMK})`;
        })
        .join("\n");

      const photoNotes = body.photos
        .map(
          (p, idx) =>
            `Photo ${idx + 1}: ${p.name}${p.angleNote ? ` (${p.angleNote})` : ""}`
        )
        .join("\n");

      const selectedWsSection =
        body.selectedWorkshop &&
        Array.isArray(body.selectedWorkshop.items) &&
        body.selectedWorkshop.items.length > 0
          ? `\nSelected Partner Workshop Basic Price List (${body.selectedWorkshop.name} — Grade ${body.selectedWorkshop.grade}):\n` +
            body.selectedWorkshop.items
              .slice(0, 50)
              .map(
                (w) =>
                  `${w.panelCode} | ${w.itemNameEn} (${w.itemNameMy}) | Part:${w.partPriceMMK}, BodyLabor:${w.bodyLaborMMK}, PaintLabor:${w.paintLaborMMK}, PaintMat:${w.paintMaterialMMK}, Total:${w.totalMMK}`
              )
              .join("\n")
          : "";

      const workshopBasicBenchSection =
        Array.isArray(body.workshopBasicBenchmarks) &&
        body.workshopBasicBenchmarks.length > 0
          ? `\nPartner Workshops Basic Price List Averages (Grade ${grade} across ${body.pricingReferenceMeta?.gradeWorkshopsCount || body.pricingReferenceMeta?.workshopsCount || "uploaded"} workshop rate card(s)):\n` +
            body.workshopBasicBenchmarks
              .slice(0, 28)
              .map(
                (b) =>
                  `${b.panelCode} | ${b.itemNameEn} (n=${b.workshopCount}) | AvgPart:${b.avgPartMMK}, AvgLabor:${b.avgLaborMMK}, AvgPaintMat:${b.avgPaintMatMMK}, AvgTotal:${b.avgTotalMMK}`
              )
              .join("\n")
          : "";

      const actualBenchSection =
        Array.isArray(body.actualPanelBenchmarks) &&
        body.actualPanelBenchmarks.length > 0
          ? `\nCollected Actual Workshop Repair Estimates — Per-Panel Real Market Benchmarks (Total ${body.pricingReferenceMeta?.actualQuotesCount || "collected"} actual quotes):\n` +
            body.actualPanelBenchmarks
              .slice(0, 40)
              .map(
                (a) =>
                  `${a.panelCode} [${a.action}] (totalSamples=${a.sampleCount}, grade${grade}Samples=${a.gradeMatchedCount}) | AvgPart:${a.avgPartMMK}, AvgLabor:${a.avgLaborMMK}, AvgPaintMat:${a.avgPaintMatMMK}, AvgTotal:${a.avgTotalMMK} (Range ${a.minTotalMMK}-${a.maxTotalMMK})`
              )
              .join("\n")
          : "";

      const topQuotesSection =
        Array.isArray(body.topActualQuotes) && body.topActualQuotes.length > 0
          ? `\nMost Relevant Actual Workshop Repair Bills (Real Vehicle Quotes):\n` +
            body.topActualQuotes
              .slice(0, 12)
              .map(
                (q) =>
                  `- ${q.workshopName} [Grade ${q.grade} | ${q.vehicleMakeModel} | Total ${q.totalMMK}]: ` +
                  q.items
                    .slice(0, 8)
                    .map(
                      (i) =>
                        `${i.panelCode} ${i.itemNameEn} (${i.action}: Part=${i.partPriceMMK}, Labor=${i.laborMMK}, PaintMat=${i.paintMaterialMMK}, Total=${i.totalMMK})`
                    )
                    .join("; ")
              )
              .join("\n")
          : "";

      const panelRatesSection =
        Array.isArray(body.panelRates) && body.panelRates.length > 0
          ? `\nPer-Panel Dent Repair & Spray Painting Reference Rates:\n` +
            body.panelRates
              .slice(0, 24)
              .map(
                (pr) =>
                  `${pr.panelCode} | ${pr.panelNameEn} | DentLabor:${pr.dentRepairLaborMMK}, SprayLabor:${pr.sprayPaintingLaborMMK}, PaintMat:${pr.paintMaterialMMK}`
              )
              .join("\n")
          : "";

      const legacyBenchmarkSection =
        !actualBenchSection && strOr(body.benchmarkHints, "")
          ? `\nCollected Real-World Actual Workshop Estimate Benchmarks:\n${strOr(body.benchmarkHints, "").slice(0, 2500)}\n`
          : "";

      const promptText = `Analyze the attached ${body.photos.length} motor vehicle damage photo(s) for an insurance claim & workshop estimate at FNIG Motor Claims AI Studio (Myanmar market, currency in MMK).

Claim Vehicle Info:
- Make & Model: ${body.vehicle?.makeModel || "Not specified (identify from photos)"}
- Year: ${body.vehicle?.year || "Not specified"}
- License Plate: ${body.vehicle?.licensePlate || "Not specified"}
- Policy Type: ${body.vehicle?.policyType || "Comprehensive"}
- Reference Market Value (MMK): ${body.vehicle?.marketValueMMK || 0}
- Requested Grade: Grade ${grade}${body.selectedWorkshop?.name ? `\n- Selected Workshop: ${body.selectedWorkshop.name}` : ""}
- Adjuster / Workshop Notes: ${body.adjusterNotes || "None provided"}

Photo Manifest:
${photoNotes}
${selectedWsSection}${workshopBasicBenchSection}${actualBenchSection}${topQuotesSection}${legacyBenchmarkSection}${panelRatesSection}

FNIG Default Fallback Price Database (MMK — Grade ${grade}):
${catalogSummary}

Instructions:
1. Inspect every visible photo carefully. Identify the vehicle make/model/color/body type if visible.
2. List every visibly damaged part/panel and necessary workshop operation.
3. Match each damaged item directly to standard \`partCode\`s (\`PNL-BASE\`, \`BMP-FR\`, \`BMP-FR-HALF\`, \`BMP-RR\`, \`BMP-RR-HALF\`, \`PNL-FND\`, \`PNL-QTR\`, \`PNL-DR-FR\`, \`PNL-DR-RR\`, \`PNL-HOOD\`, \`PNL-TRK\`, \`PNL-ROOF\`, \`LGT-HL-LED\`, \`LGT-HL-HAL\`, \`LGT-TL\`, \`LGT-BAR\`, \`GLS-WSH\`, \`MIR-SIDE\`, \`GRL-FR\`, etc.). Only use \`CUSTOM\` if no standard item applies.
4. PRICING HIERARCHY & GRADE A / EV-SUV CALIBRATION (CRITICAL — FOLLOW STRICTLY):
   - Priority 1 (Selected Workshop): If a Selected Partner Workshop Basic Price List is provided above and contains the damaged panel/item, use its exact body + paint labor & paint material MMK rates. If \`recommendedAction\` is "Replace" and that basic rate card shows \`Part:0\`, use the matching Actual Workshop Repair Estimate benchmark or real vehicle quote for \`partPriceMMK\`.
   - Priority 2 (Partner Workshop Basic Lists + Collected Actual Workshop Estimates + Grade Floor):
     * Ground \`partPriceMMK\`, \`laborPriceMMK\`, and \`paintMaterialMMK\` in the Partner Workshops Basic Price List Averages AND the Collected Actual Workshop Repair Estimates / Real Vehicle Quotes for Grade ${grade} (prioritizing quotes from the same or similar vehicle class/model when listed!).
     * GRADE A FLOOR & VEHICLE CLASS RULE: Grade A is the Premium / Authorized Bodyshop tier (APEX / Prestige / Authorized EV & SUV workshops). NEVER price Grade A repairs below the Grade A Basic Rate in the FNIG Price Database below (e.g., Grade A Panel Paint & Body = 750,000+ MMK, Front Fender Repair & Spray = 750,000+ MMK, Front Bumper Full = 850,000+ MMK, Half Bumper = 425,000–550,000 MMK, Doors = 850,000+ MMK, Quarter Panel = 950,000+ MMK, Hood = 1,000,000+ MMK).
     * Some collected benchmark entries include small economy vehicles (e.g., Suzuki Swift/Ertiga) or accessory clips — DO NOT let economy-car averages drag Grade A or modern EV/SUV repairs (such as Kia EV5, BYD, Lexus, BMW, Mercedes, Fortuner, Land Cruiser) below the Grade A Basic Rate! Use the Grade A Basic Rate as the floor and scale UP to reflect real EV/SUV replacement parts, pearl/2K oven paint, and sensor/ADAS calibration costs seen in the real quotes.
   - Priority 3 (Default Fallback Catalog): Use FNIG Official Price Database & Per-Panel Rates whenever Workshop Basic or Actual Estimates lack coverage or show lower economy-car averages for Grade A.
5. BUMPER PRICING RULE (Front & Rear Bumpers):
   - Half / One-Side Bumper Damage Only (Left OR Right corner/side only, not center, repairable without replacement):
     * Use \`BMP-FR-HALF\` (Front Bumper Half) or \`BMP-RR-HALF\` (Rear Bumper Half).
     * Set \`recommendedAction\` to "Repair & Spray Paint" (or "Polish / Blend"), \`partPriceMMK: 0\`, and \`laborPriceMMK\` to ~50% of the full bumper repair/paint labor rate (Grade A: >= 425,000 MMK; higher for EV/SUV with sensors).
     * Clearly note which side (Left/LH or Right/RH) in the damage description.
   - Center Impact OR Both Sides Damaged OR Full Bumper Replacement Required:
     * Use \`BMP-FR\` or \`BMP-RR\` with the Full Bumper Paint & Body Labor (Grade A: >= 850,000 MMK, plus \`partPriceMMK\` if Replace).
6. For "Repair & Spray Paint" on non-bumper body panels (Fender \`PNL-FND\`, Door \`PNL-DR-FR\`/\`PNL-DR-RR\`, Quarter \`PNL-QTR\`, Hood \`PNL-HOOD\`, etc.), set \`partPriceMMK: 0\` and ground \`laborPriceMMK\` + \`paintMaterialMMK\` at or above the Grade ${grade} Basic Rate (e.g., Grade A Fender \`PNL-FND\` >= 750,000 MMK).
7. Provide accurate, natural, professional Burmese (Myanmar Unicode) AND English text for all bilingual fields. In \`surveyorRemarksEn\` and \`surveyorRemarksMy\`, explicitly state how many Workshop Basic Rate Cards and Actual Repair Estimates were referenced for this calculation.
8. Set \`photoIndex\` (1-based) to the primary photo showing each line item's damage.`;

      const runModel = async (modelName: string): Promise<NormalizedAssessment> => {
        const config: Record<string, unknown> = {
          systemInstruction:
            "You are a senior certified Motor Insurance Claims Assessor and Automotive Bodyshop Estimator in Myanmar. Produce accurate, conservative, fraud-aware repair vs. replace assessments grounded strictly in what is visible in the uploaded photos, matching the provided FNIG Price Database MMK rates closely and using clear Burmese and English terminology.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detectedVehicle: {
                type: Type.OBJECT,
                properties: {
                  makeModel: { type: Type.STRING },
                  color: { type: Type.STRING },
                  bodyType: { type: Type.STRING },
                  confidenceNoteEn: { type: Type.STRING },
                  confidenceNoteMy: { type: Type.STRING },
                },
                required: [
                  "makeModel",
                  "color",
                  "bodyType",
                  "confidenceNoteEn",
                  "confidenceNoteMy",
                ],
              },
              impactZoneSummaryEn: { type: Type.STRING },
              impactZoneSummaryMy: { type: Type.STRING },
              severityLevel: {
                type: Type.STRING,
                description:
                  "One of: Minor, Moderate, Severe, Total Loss Risk",
              },
              safetyFlagsEn: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              safetyFlagsMy: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              lineItems: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    partCode: { type: Type.STRING },
                    itemNameEn: { type: Type.STRING },
                    itemNameMy: { type: Type.STRING },
                    category: { type: Type.STRING },
                    damageDescriptionEn: { type: Type.STRING },
                    damageDescriptionMy: { type: Type.STRING },
                    recommendedAction: {
                      type: Type.STRING,
                      description:
                        "One of: Replace, Repair & Spray Paint, Polish / Blend, Inspect / Align",
                    },
                    recommendedGrade: {
                      type: Type.STRING,
                      description: "One of: A, B, C",
                    },
                    quantity: { type: Type.INTEGER },
                    partPriceMMK: { type: Type.INTEGER },
                    paintMaterialMMK: { type: Type.INTEGER },
                    laborPriceMMK: { type: Type.INTEGER },
                    photoIndex: { type: Type.INTEGER },
                  },
                  required: [
                    "partCode",
                    "itemNameEn",
                    "itemNameMy",
                    "category",
                    "damageDescriptionEn",
                    "damageDescriptionMy",
                    "recommendedAction",
                    "recommendedGrade",
                    "quantity",
                    "partPriceMMK",
                    "paintMaterialMMK",
                    "laborPriceMMK",
                    "photoIndex",
                  ],
                },
              },
              surveyorRemarksEn: { type: Type.STRING },
              surveyorRemarksMy: { type: Type.STRING },
            },
            required: [
              "detectedVehicle",
              "impactZoneSummaryEn",
              "impactZoneSummaryMy",
              "severityLevel",
              "safetyFlagsEn",
              "safetyFlagsMy",
              "lineItems",
              "surveyorRemarksEn",
              "surveyorRemarksMy",
            ],
          },
        };

        if (modelName === "gemini-4-hydrogen") {
          config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
        }

        const aiResponse = await ai.models.generateContent({
          model: modelName,
          contents: {
            parts: [...imageParts, { text: promptText }],
          },
          config,
        });

        const rawText = (aiResponse.text ?? "").trim();
        if (!rawText) {
          throw new Error("EMPTY_AI_RESPONSE");
        }

        const parsedJson = extractJsonValue(rawText);
        const normalized = normalizeServerAssessment(
          parsedJson,
          body.vehicle?.makeModel || "",
          grade
        );
        if (!normalized) {
          throw new Error("INVALID_ASSESSMENT_STRUCTURE");
        }
        return normalized;
      };

      const normalizedAssessment = await executeGeminiWithResilience(runModel, {
        primaryTimeoutMs: 38000,
        fallbackTimeoutMs: 42000,
      });

      res.json({ assessment: normalizedAssessment });
    } catch (err: unknown) {
      console.error("Estimate API error:", err);
      sendGeminiErrorResponse(
        res,
        err,
        "Could not complete photo analysis. Please try again.",
        "ဓာတ်ပုံစစ်ဆေးတွက်ချက်ရာတွင် ယာယီအခက်အခဲ ဖြစ်ပွားပါသည်။ ထပ်မံနှိပ်ကြည့်ပါ။"
      );
    }

  });

  app.post("/api/extract-prices", async (req, res) => {
    try {
      const body = req.body as ExtractPricesRequestBody;
      const fileName = strOr(body?.fileName, "workshop.pdf");
      const mimeType = strOr(body?.mimeType, "");
      const dataBase64 = typeof body?.dataBase64 === "string"
        ? body.dataBase64.replace(/\s+/g, "")
        : "";
      const targetGrade = body?.targetGrade || "AUTO";

      const allowedMime =
        mimeType === "application/pdf" || mimeType.startsWith("image/");
      if (!allowedMime || !dataBase64) {
        res.status(400).json({
          error: "Please upload a valid PDF or image file.",
          errorMy: "မှန်ကန်သော PDF သို့မဟုတ် ဓာတ်ပုံဖိုင် တင်သွင်းပေးပါ။",
        });
        return;
      }

      if (dataBase64.length > 22 * 1024 * 1024) {
        res.status(413).json({
          error: `File "${fileName}" is too large (max ~15MB per PDF).`,
          errorMy: `"${fileName}" ဖိုင်ဆိုဒ် ကြီးမားလွန်းပါသည် (၁၅MB အောက်သာ တင်နိုင်ပါသည်)။`,
        });
        return;
      }

      const ai = getGeminiClient();
      const baseWorkshopName = fileName.replace(/\.(pdf|jpe?g|png|webp)$/i, "").trim() || "Partner Workshop";

      const extractPrompt = `Extract EVERY motor workshop repair / paint / body / spare part basic rate row from this attached workshop price list document (File: "${fileName}").

Context:
- Myanmar automotive insurance & bodyshop pricing (convert all Lakhs / သိန်း numbers into full MMK integers, e.g., 3.5 Lakhs = 350000, 8.5 သိန်း = 850000).
- Requested Grade Override: ${targetGrade} (if "AUTO", classify as "A" for authorized dealer / premium Grade A workshops like BMW, Toyota, Apex, Autoverse; "B" for standard mid-tier workshops; "C" for economy workshops).
- Map each row's \`panelCode\` cleanly to one of these standard codes whenever applicable:
  BMP-FR (Front Bumper Full), BMP-FR-HALF (Front Bumper Half / One-Side), BMP-RR (Rear Bumper Full), BMP-RR-HALF (Rear Bumper Half / One-Side),
  PNL-BASE (Standard Door / Fender / Panel Dent + Paint), PNL-HOOD (Bonnet/Hood), PNL-ROOF (Roof), PNL-TRUNK (Trunk/Tailgate),
  PNL-DOOR (Door), PNL-FENDER (Fender), PNL-SKIRT (Side Skirt / Rocker), PNL-PILLAR (A/B/C Pillar), PNL-OVERALL (Full Car Overall Paint),
  LGT-HL (Headlamp), LGT-TL (Taillight), GLS-WS (Windshield), CUSTOM (for any other part/service such as Coolant, Gas, Alignment, Polish, Radiator, etc.).
- If the document only gives a single combined Paint & Body price per panel/item without splitting body vs paint labor, put body repair ~40% in \`bodyLaborMMK\` and paint/spray ~60% in \`paintLaborMMK\` (or all labor in \`paintLaborMMK\` if paint-only), ensuring \`totalMMK = bodyLaborMMK + paintLaborMMK + partPriceMMK + paintMaterialMMK\`.
- Provide clear English AND Myanmar Unicode (Burmese) item names and workshop summary notes.`;

      const runExtractModel = async (modelName: string) => {
        const config: Record<string, unknown> = {
          systemInstruction:
            "You are a precision data-extraction assistant for a Myanmar motor insurance claims system. Read PDF and image workshop price tables accurately, convert all Lakhs or MMK amounts cleanly into integer MMK, and never invent rows that are not present in the document.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              workshopName: { type: Type.STRING },
              suggestedGrade: {
                type: Type.STRING,
                description: "One of: A, B, C",
              },
              summaryEn: { type: Type.STRING },
              summaryMy: { type: Type.STRING },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    itemNameEn: { type: Type.STRING },
                    itemNameMy: { type: Type.STRING },
                    panelCode: { type: Type.STRING },
                    category: {
                      type: Type.STRING,
                      description:
                        "One of: Paint & Body, Body / Exterior, Paint Only, Lighting, Exterior Trim, Glass, Cooling / Mechanical, Structural, Suspension / Wheel",
                    },
                    bodyLaborMMK: { type: Type.INTEGER },
                    paintLaborMMK: { type: Type.INTEGER },
                    partPriceMMK: { type: Type.INTEGER },
                    paintMaterialMMK: { type: Type.INTEGER },
                    totalMMK: { type: Type.INTEGER },
                    notes: { type: Type.STRING },
                  },
                  required: [
                    "itemNameEn",
                    "itemNameMy",
                    "panelCode",
                    "category",
                    "bodyLaborMMK",
                    "paintLaborMMK",
                    "partPriceMMK",
                    "paintMaterialMMK",
                    "totalMMK",
                  ],
                },
              },
            },
            required: [
              "workshopName",
              "suggestedGrade",
              "summaryEn",
              "summaryMy",
              "items",
            ],
          },
        };

        if (modelName === "gemini-4-hydrogen") {
          config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
        }

        const aiResp = await ai.models.generateContent({
          model: modelName,
          contents: {
            parts: [
              { inlineData: { mimeType, data: dataBase64 } },
              { text: extractPrompt },
            ],
          },
          config,
        });

        const rawText = (aiResp.text ?? "").trim();
        if (!rawText) {
          throw new Error("EMPTY_AI_RESPONSE");
        }
        const parsed = extractJsonValue(rawText);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("INVALID_EXTRACT_STRUCTURE");
        }

        const obj = parsed as Record<string, unknown>;
        const rawItems = Array.isArray(obj.items) ? obj.items : [];
        const VALID_CATS = new Set([
          "Paint & Body",
          "Body / Exterior",
          "Paint Only",
          "Lighting",
          "Exterior Trim",
          "Glass",
          "Cooling / Mechanical",
          "Structural",
          "Suspension / Wheel",
        ]);

        const normalizedItems = rawItems
          .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
          .slice(0, 60)
          .map((r, idx) => {
            const bodyLabor = nonNegInt(r.bodyLaborMMK, 0);
            const paintLabor = nonNegInt(r.paintLaborMMK, 0);
            const partPrice = nonNegInt(r.partPriceMMK, 0);
            const paintMat = nonNegInt(r.paintMaterialMMK, 0);
            const sum = bodyLabor + paintLabor + partPrice + paintMat;
            const total = nonNegInt(r.totalMMK, 0) || sum;
            const cat = strOr(r.category, "Paint & Body");
            return {
              id: `ws-${Date.now()}-${idx}`,
              itemNameEn: strOr(r.itemNameEn, "Panel / Service"),
              itemNameMy: strOr(r.itemNameMy, strOr(r.itemNameEn, "ဝန်ဆောင်မှု")),
              panelCode: strOr(r.panelCode, "CUSTOM"),
              category: VALID_CATS.has(cat) ? cat : "Paint & Body",
              bodyLaborMMK: bodyLabor,
              paintLaborMMK: paintLabor === 0 && sum === 0 && total > 0 ? total : paintLabor,
              partPriceMMK: partPrice,
              paintMaterialMMK: paintMat,
              totalMMK: total,
              notes: strOr(r.notes, ""),
            };
          });

        const suggestedRaw = strOr(obj.suggestedGrade, "A");
        const resolvedGrade: "A" | "B" | "C" =
          targetGrade === "A" || targetGrade === "B" || targetGrade === "C"
            ? targetGrade
            : suggestedRaw === "B" || suggestedRaw === "C"
            ? suggestedRaw
            : "A";

        return {
          id: `workshop-${baseWorkshopName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`,
          name: strOr(obj.workshopName, baseWorkshopName),
          grade: resolvedGrade,
          sourceFileName: fileName,
          updatedAt: new Date().toISOString(),
          summaryEn: strOr(
            obj.summaryEn,
            `Extracted ${normalizedItems.length} rate items from ${fileName}.`
          ),
          summaryMy: strOr(
            obj.summaryMy,
            `${fileName} မှ ဈေးနှုန်းစာရင်း (${normalizedItems.length}) မျိုးကို ဖတ်သွင်းပြီးပါပြီ။`
          ),
          items: normalizedItems,
        };
      };

      const workshop = await executeGeminiWithResilience(runExtractModel, {
        primaryTimeoutMs: 45000,
        fallbackTimeoutMs: 45000,
      });

      res.json({ workshop });
    } catch (err: unknown) {
      console.error("Extract prices API error:", err);
      sendGeminiErrorResponse(
        res,
        err,
        "Could not extract rates from this document. Please retry.",
        "စာရွက်စာတမ်းမှ ဈေးနှုန်းဖတ်ရှု၍မရပါ။ ထပ်မံကြိုးစားကြည့်ပါ။"
      );
    }
  });

  app.post("/api/extract-actual-estimate", async (req, res) => {
    try {
      const body = req.body as ExtractPricesRequestBody;
      const fileName = strOr(body?.fileName, "actual-estimate.pdf");
      const mimeType = strOr(body?.mimeType, "");
      const dataBase64 = typeof body?.dataBase64 === "string"
        ? body.dataBase64.replace(/\s+/g, "")
        : "";
      const targetGrade = body?.targetGrade || "AUTO";

      const allowedMime =
        mimeType === "application/pdf" || mimeType.startsWith("image/");
      if (!allowedMime || !dataBase64) {
        res.status(400).json({
          error: "Please upload a valid PDF or image file.",
          errorMy: "မှန်ကန်သော PDF သို့မဟုတ် ဓာတ်ပုံဖိုင် တင်သွင်းပေးပါ။",
        });
        return;
      }

      if (dataBase64.length > 22 * 1024 * 1024) {
        res.status(413).json({
          error: `File "${fileName}" is too large (max ~15MB per file).`,
          errorMy: `"${fileName}" ဖိုင်ဆိုဒ် ကြီးမားလွန်းပါသည် (၁၅MB အောက်သာ တင်နိုင်ပါသည်)။`,
        });
        return;
      }

      const ai = getGeminiClient();
      const baseTitle =
        fileName.replace(/\.(pdf|jpe?g|png|webp)$/i, "").trim() ||
        "Partner Workshop Estimate";

      const extractPrompt = `Extract EVERY real vehicle repair estimate / quotation / voucher found in this attached document (File: "${fileName}").
Note: If this PDF contains multiple separate vehicle repair vouchers (different voucher numbers, license plates, or workshops across pages), return each distinct estimate as a separate entry in \`estimates[]\`. If a single vehicle quote spans 2 consecutive pages (e.g. continuation voucher), combine its line items into one estimate for that vehicle.

Context:
- Myanmar automotive workshop actual repair quotation (currency MMK; convert Lakhs / သိန်း to full integers, e.g., 3.5 Lakhs = 350000). Read Burmese handwritten and printed text carefully!
- Identify the Workshop Name, Vehicle Make & Model (e.g., Toyota Caldina, Toyota Hilux Revo, Honda Civic, BYD Atto 3), Model Year, Quote Date, and Quote Reference / Voucher No. if shown.
- Grade Override: ${targetGrade} (if "AUTO", classify as "A" for authorized/premium Grade A workshops like BMW, Toyota, Apex, Autoverse; "B" for standard mid-tier workshops like Smile Auto, New Yangon Auto, etc.; "C" for economy workshops).
- Map each line's \`panelCode\` cleanly whenever applicable:
  BMP-FR, BMP-FR-HALF, BMP-RR, BMP-RR-HALF, PNL-BASE, PNL-HOOD, PNL-ROOF, PNL-TRK, PNL-DR-FR, PNL-DR-RR, PNL-FND, PNL-QTR, PNL-SILL, LGT-HL-LED, LGT-HL-HAL, LGT-TL, LGT-BAR, GLS-WSH, COL-RAD-AC, STR-CORE, MIR-SIDE, GRL-FR, or CUSTOM.
- Classify \`action\` accurately as one of: "Replace", "Repair & Spray Paint", "Polish / Blend", "Inspect / Align".
- Split part price vs body/dent labor vs paint/spray labor vs paint material clearly so \`totalMMK = partPriceMMK + bodyLaborMMK + paintLaborMMK + paintMaterialMMK\` (do NOT invent lines that are not on the quote).
- Provide clear English AND Myanmar Unicode (Burmese) translations for item names and summary.`;

      const estimateObjectSchema = {
        type: Type.OBJECT,
        properties: {
          workshopName: { type: Type.STRING },
          suggestedGrade: {
            type: Type.STRING,
            description: "One of: A, B, C",
          },
          vehicleMakeModel: { type: Type.STRING },
          vehicleYear: { type: Type.STRING },
          quoteDate: { type: Type.STRING },
          quoteRef: { type: Type.STRING },
          summaryEn: { type: Type.STRING },
          summaryMy: { type: Type.STRING },
          partsSubtotalMMK: { type: Type.INTEGER },
          laborSubtotalMMK: { type: Type.INTEGER },
          paintSubtotalMMK: { type: Type.INTEGER },
          totalMMK: { type: Type.INTEGER },
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                itemNameEn: { type: Type.STRING },
                itemNameMy: { type: Type.STRING },
                panelCode: { type: Type.STRING },
                category: { type: Type.STRING },
                action: {
                  type: Type.STRING,
                  description:
                    "One of: Replace, Repair & Spray Paint, Polish / Blend, Inspect / Align",
                },
                partPriceMMK: { type: Type.INTEGER },
                bodyLaborMMK: { type: Type.INTEGER },
                paintLaborMMK: { type: Type.INTEGER },
                paintMaterialMMK: { type: Type.INTEGER },
                totalMMK: { type: Type.INTEGER },
                notes: { type: Type.STRING },
              },
              required: [
                "itemNameEn",
                "itemNameMy",
                "panelCode",
                "category",
                "action",
                "partPriceMMK",
                "bodyLaborMMK",
                "paintLaborMMK",
                "paintMaterialMMK",
                "totalMMK",
              ],
            },
          },
        },
        required: [
          "workshopName",
          "suggestedGrade",
          "vehicleMakeModel",
          "summaryEn",
          "summaryMy",
          "totalMMK",
          "items",
        ],
      };

      const runActualExtract = async (modelName: string) => {
        const config: Record<string, unknown> = {
          systemInstruction:
            "You are an expert Myanmar motor insurance claims auditor extracting itemized actual repair quotations (Burmese handwritten & printed vouchers, parts, labor, paint, total MMK) from PDFs and photos accurately.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              estimates: {
                type: Type.ARRAY,
                items: estimateObjectSchema,
              },
            },
            required: ["estimates"],
          },
        };

        if (modelName === "gemini-4-hydrogen") {
          config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
        }

        const aiResp = await ai.models.generateContent({
          model: modelName,
          contents: {
            parts: [
              { inlineData: { mimeType, data: dataBase64 } },
              { text: extractPrompt },
            ],
          },
          config,
        });

        const rawText = (aiResp.text ?? "").trim();
        if (!rawText) throw new Error("EMPTY_AI_RESPONSE");
        const parsed = extractJsonValue(rawText);
        if (!parsed || typeof parsed !== "object") {
          throw new Error("INVALID_EXTRACT_STRUCTURE");
        }

        const parsedList: Array<Record<string, unknown>> = Array.isArray(parsed)
          ? parsed.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
          : Array.isArray((parsed as Record<string, unknown>).estimates)
          ? ((parsed as Record<string, unknown>).estimates as unknown[]).filter(
              (x): x is Record<string, unknown> => Boolean(x && typeof x === "object")
            )
          : [parsed as Record<string, unknown>];

        const VALID_CATS = new Set([
          "Paint & Body",
          "Body / Exterior",
          "Paint Only",
          "Lighting",
          "Exterior Trim",
          "Glass",
          "Cooling / Mechanical",
          "Structural",
          "Suspension / Wheel",
        ]);

        const normalizedEstimates = parsedList
          .slice(0, 10)
          .map((obj, estIdx) => {
            const rawItems = Array.isArray(obj.items) ? obj.items : [];
            const normalizedItems = rawItems
              .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
              .slice(0, 80)
              .map((r, idx) => {
                const partPrice = nonNegInt(r.partPriceMMK, 0);
                const bodyLabor = nonNegInt(r.bodyLaborMMK, 0);
                const paintLabor = nonNegInt(r.paintLaborMMK, 0);
                const paintMat = nonNegInt(r.paintMaterialMMK, 0);
                const sum = partPrice + bodyLabor + paintLabor + paintMat;
                const total = nonNegInt(r.totalMMK, 0) || sum;
                const actionRaw = strOr(r.action, "Repair & Spray Paint");
                const action =
                  actionRaw === "Replace" ||
                  actionRaw === "Polish / Blend" ||
                  actionRaw === "Inspect / Align"
                    ? actionRaw
                    : "Repair & Spray Paint";
                const cat = strOr(r.category, "Paint & Body");
                return {
                  id: `ae-${Date.now()}-${estIdx}-${idx}`,
                  itemNameEn: strOr(r.itemNameEn, "Repair / Part Item"),
                  itemNameMy: strOr(r.itemNameMy, strOr(r.itemNameEn, "ပြင်ဆင်မှု")),
                  panelCode: strOr(r.panelCode, "CUSTOM"),
                  category: VALID_CATS.has(cat) ? cat : "Paint & Body",
                  action,
                  partPriceMMK: partPrice,
                  bodyLaborMMK: bodyLabor,
                  paintLaborMMK: paintLabor === 0 && sum === 0 && total > 0 ? total : paintLabor,
                  paintMaterialMMK: paintMat,
                  totalMMK: total,
                  notes: strOr(r.notes, ""),
                };
              });

            const partsSub =
              nonNegInt(obj.partsSubtotalMMK, 0) ||
              normalizedItems.reduce((s, it) => s + it.partPriceMMK, 0);
            const laborSub =
              nonNegInt(obj.laborSubtotalMMK, 0) ||
              normalizedItems.reduce((s, it) => s + it.bodyLaborMMK + it.paintLaborMMK, 0);
            const paintSub =
              nonNegInt(obj.paintSubtotalMMK, 0) ||
              normalizedItems.reduce((s, it) => s + it.paintMaterialMMK, 0);
            const grandTotal =
              nonNegInt(obj.totalMMK, 0) ||
              normalizedItems.reduce((s, it) => s + it.totalMMK, 0);

            const suggestedRaw = strOr(obj.suggestedGrade, "B");
            const resolvedGrade: "A" | "B" | "C" =
              targetGrade === "A" || targetGrade === "B" || targetGrade === "C"
                ? targetGrade
                : suggestedRaw === "A" || suggestedRaw === "C"
                ? suggestedRaw
                : "B";

            return {
              id: `ae_${baseTitle.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 34)}_${estIdx}_${Date.now().toString(36)}`,
              workshopName: strOr(obj.workshopName, baseTitle),
              grade: resolvedGrade,
              vehicleMakeModel: strOr(obj.vehicleMakeModel, "Vehicle Quotation"),
              vehicleYear: strOr(obj.vehicleYear, ""),
              quoteDate: strOr(obj.quoteDate, new Date().toISOString().slice(0, 10)),
              quoteRef: strOr(obj.quoteRef, ""),
              sourceFileName: fileName,
              updatedAt: new Date().toISOString(),
              partsSubtotalMMK: partsSub,
              laborSubtotalMMK: laborSub,
              paintSubtotalMMK: paintSub,
              totalMMK: grandTotal,
              summaryEn: strOr(
                obj.summaryEn,
                `Extracted ${normalizedItems.length} repair line(s) from ${fileName}.`
              ),
              summaryMy: strOr(
                obj.summaryMy,
                `${fileName} မှ တကယ့်ပြင်ဆင်မှု စာရင်း (${normalizedItems.length}) မျိုးကို ဖတ်သွင်းပြီးပါပြီ။`
              ),
              items: normalizedItems,
            };
          })
          .filter((est) => est.items.length > 0 || est.totalMMK > 0);

        if (normalizedEstimates.length === 0) {
          throw new Error("INVALID_EXTRACT_STRUCTURE");
        }
        return normalizedEstimates;
      };

      const estimates = await executeGeminiWithResilience(runActualExtract, {
        primaryTimeoutMs: 48000,
        fallbackTimeoutMs: 48000,
      });

      res.json({ estimate: estimates[0], estimates });
    } catch (err: unknown) {
      console.error("Extract actual estimate API error:", err);
      sendGeminiErrorResponse(
        res,
        err,
        "Could not extract repair estimate. Please retry.",
        "Estimate စာရွက်ဖတ်ရှု၍မရပါ။ ထပ်မံကြိုးစားကြည့်ပါ။"
      );
    }
  });

  app.post("/api/analyze-benchmarks", async (req, res) => {
    try {
      const body = req.body as AnalyzeBenchmarksRequestBody;
      const workshops = Array.isArray(body?.workshops) ? body.workshops : [];
      const actualEstimates = Array.isArray(body?.actualEstimates)
        ? body.actualEstimates
        : [];
      const catalogParts = Array.isArray(body?.catalogParts)
        ? body.catalogParts
        : [];

      if (actualEstimates.length === 0) {
        res.status(400).json({
          error: "Please upload at least one actual repair estimate before running analysis.",
          errorMy: "နှိုင်းယှဉ်သုံးသပ်ရန် တကယ့်ပြင်ဆင်မှု Estimate ဖိုင် အနည်းဆုံး (၁) ခု ထည့်သွင်းပါ။",
        });
        return;
      }

      const ai = getGeminiClient();

      const basicDigest = workshops
        .slice(0, 35)
        .map(
          (w) =>
            `${w.name} [Grade ${w.grade}]: ` +
            w.items
              .slice(0, 20)
              .map(
                (i) =>
                  `${i.panelCode}(${i.itemNameEn}: Part=${i.partPriceMMK}, Labor=${i.bodyLaborMMK + i.paintLaborMMK}, Total=${i.totalMMK})`
              )
              .join("; ")
        )
        .join("\n");

      const actualDigest = actualEstimates
        .slice(0, 60)
        .map(
          (e) =>
            `Quote [${e.workshopName} | Grade ${e.grade} | Vehicle: ${e.vehicleMakeModel} | Total: ${e.totalMMK}]: ` +
            e.items
              .slice(0, 25)
              .map(
                (i) =>
                  `${i.panelCode} ${i.itemNameEn} [${i.action}](Part=${i.partPriceMMK}, Labor=${i.bodyLaborMMK + i.paintLaborMMK}, PaintMat=${i.paintMaterialMMK}, Total=${i.totalMMK})`
              )
              .join("; ")
        )
        .join("\n");

      const catalogDigest = catalogParts
        .slice(0, 35)
        .map(
          (c) =>
            `${c.code} ${c.nameEn}: GradeA(${c.gradeA}/${c.gradeALabor}), GradeB(${c.gradeB}/${c.gradeBLabor}), GradeC(${c.gradeC}/${c.gradeCLabor})`
        )
        .join("\n");

      const promptText = `You are a Chief Motor Claims Pricing Analyst for FNIG Insurance (Myanmar).
Analyze and compare:
1) Workshop BASIC Price Lists (${workshops.length} workshops)
2) COLLECTED ACTUAL REPAIR ESTIMATES (${actualEstimates.length} real quotations from damaged cars)
3) Current FNIG Default Catalog Rates

Workshop Basic Price Cards:
${basicDigest || "None loaded yet"}

Collected Actual Repair Estimates:
${actualDigest}

Current FNIG Catalog (Part/Labor):
${catalogDigest}

Produce a data-backed Variance & Pricing Review report in JSON:
- Calculate realistic \`avgVariancePctVsBasic\` (integer % showing how much actual workshop quotes run above or below basic rate cards/catalog, e.g., +22 or -5).
- Summarize in clear professional English AND Myanmar Unicode (Burmese) why actual repair bills differ from basic rates (e.g., extra R&I, pearl/metallic paint, luxury/SUV/EV markups, OEM parts volatility vs basic list).
- Provide 4 to 7 clear \`keyFindingsEn\` & \`keyFindingsMy\` bullets referencing actual patterns from the quotes above.
- Produce recommended updated Grade A / B / C Part & Labor MMK rates in \`recommendations[]\` for up to 12 major \`panelCode\`s seen across the quotes (\`PNL-BASE\`, \`BMP-FR\`, \`BMP-RR\`, \`PNL-HOOD\`, \`PNL-FND\`, \`PNL-DR-FR\`, \`PNL-DR-RR\`, \`PNL-QTR\`, \`PNL-TRK\`, \`LGT-HL-LED\`, \`GLS-WSH\`, etc.).`;

      const runAnalysisModel = async (modelName: string) => {
        const config: Record<string, unknown> = {
          systemInstruction:
            "You are a senior Motor Insurance Actuarial & Claims Pricing Manager in Myanmar. Ground every variance statistic and rate recommendation strictly in the submitted workshop basic lists and actual repair quotes.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              avgVariancePctVsBasic: { type: Type.INTEGER },
              executiveSummaryEn: { type: Type.STRING },
              executiveSummaryMy: { type: Type.STRING },
              keyFindingsEn: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              keyFindingsMy: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              recommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    panelCode: { type: Type.STRING },
                    itemNameEn: { type: Type.STRING },
                    itemNameMy: { type: Type.STRING },
                    sampleCount: { type: Type.INTEGER },
                    avgActualPartMMK: { type: Type.INTEGER },
                    avgActualLaborMMK: { type: Type.INTEGER },
                    recommendedGradeAPartMMK: { type: Type.INTEGER },
                    recommendedGradeALaborMMK: { type: Type.INTEGER },
                    recommendedGradeBPartMMK: { type: Type.INTEGER },
                    recommendedGradeBLaborMMK: { type: Type.INTEGER },
                    recommendedGradeCPartMMK: { type: Type.INTEGER },
                    recommendedGradeCLaborMMK: { type: Type.INTEGER },
                    rationaleEn: { type: Type.STRING },
                    rationaleMy: { type: Type.STRING },
                  },
                  required: [
                    "panelCode",
                    "itemNameEn",
                    "itemNameMy",
                    "sampleCount",
                    "avgActualPartMMK",
                    "avgActualLaborMMK",
                    "recommendedGradeAPartMMK",
                    "recommendedGradeALaborMMK",
                    "recommendedGradeBPartMMK",
                    "recommendedGradeBLaborMMK",
                    "recommendedGradeCPartMMK",
                    "recommendedGradeCLaborMMK",
                    "rationaleEn",
                    "rationaleMy",
                  ],
                },
              },
            },
            required: [
              "avgVariancePctVsBasic",
              "executiveSummaryEn",
              "executiveSummaryMy",
              "keyFindingsEn",
              "keyFindingsMy",
              "recommendations",
            ],
          },
        };

        if (modelName === "gemini-4-hydrogen") {
          config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
        }

        const aiResp = await ai.models.generateContent({
          model: modelName,
          contents: promptText,
          config,
        });

        const rawText = (aiResp.text ?? "").trim();
        if (!rawText) throw new Error("EMPTY_AI_RESPONSE");
        const parsed = extractJsonValue(rawText);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("INVALID_BENCHMARK_STRUCTURE");
        }
        const obj = parsed as Record<string, unknown>;
        const rawRecs = Array.isArray(obj.recommendations)
          ? obj.recommendations
          : [];
        const recs = rawRecs
          .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
          .slice(0, 15)
          .map((r) => ({
            panelCode: strOr(r.panelCode, "PNL-BASE"),
            itemNameEn: strOr(r.itemNameEn, "Panel / Part"),
            itemNameMy: strOr(r.itemNameMy, strOr(r.itemNameEn, "အစိတ်အပိုင်း")),
            sampleCount: Math.max(1, nonNegInt(r.sampleCount, 1)),
            avgActualPartMMK: nonNegInt(r.avgActualPartMMK, 0),
            avgActualLaborMMK: nonNegInt(r.avgActualLaborMMK, 0),
            recommendedGradeAPartMMK: nonNegInt(r.recommendedGradeAPartMMK, 0),
            recommendedGradeALaborMMK: nonNegInt(r.recommendedGradeALaborMMK, 0),
            recommendedGradeBPartMMK: nonNegInt(r.recommendedGradeBPartMMK, 0),
            recommendedGradeBLaborMMK: nonNegInt(r.recommendedGradeBLaborMMK, 0),
            recommendedGradeCPartMMK: nonNegInt(r.recommendedGradeCPartMMK, 0),
            recommendedGradeCLaborMMK: nonNegInt(r.recommendedGradeCLaborMMK, 0),
            rationaleEn: strOr(r.rationaleEn, ""),
            rationaleMy: strOr(r.rationaleMy, ""),
          }));

        return {
          generatedAt: new Date().toISOString(),
          totalQuotesAnalyzed: actualEstimates.length,
          avgVariancePctVsBasic: Number.isFinite(Number(obj.avgVariancePctVsBasic))
            ? Math.round(Number(obj.avgVariancePctVsBasic))
            : 0,
          executiveSummaryEn: strOr(
            obj.executiveSummaryEn,
            `Analyzed ${actualEstimates.length} actual repair estimates against ${workshops.length} workshop basic rate cards.`
          ),
          executiveSummaryMy: strOr(
            obj.executiveSummaryMy,
            `တကယ့်ပြင်ဆင်မှု Estimate (${actualEstimates.length}) ခုနှင့် Workshop အခြေခံဈေးနှုန်း (${workshops.length}) ခုကို နှိုင်းယှဉ်သုံးသပ်ထားပါသည်။`
          ),
          keyFindingsEn: strArray(obj.keyFindingsEn).slice(0, 10),
          keyFindingsMy: strArray(obj.keyFindingsMy).slice(0, 10),
          recommendations: recs,
        };
      };

      const report = await executeGeminiWithResilience(runAnalysisModel, {
        primaryTimeoutMs: 42000,
        fallbackTimeoutMs: 45000,
      });

      res.json({ report });
    } catch (err: unknown) {
      console.error("Benchmark analysis error:", err);
      sendGeminiErrorResponse(
        res,
        err,
        "Could not complete benchmark pricing analysis. Please try again.",
        "ဈေးနှုန်းနှိုင်းယှဉ်သုံးသပ်ချက် ထုတ်ပေးရာတွင် ယာယီအခက်အခဲ ဖြစ်ပွားပါသည်။ ထပ်မံနှိပ်ကြည့်ပါ။"
      );
    }
  });

  // Never let unknown /api/* paths fall through to HTML SPA fallback (Express 4 wildcard)
  app.all("/api/*", (_req, res) => {
    res.status(404).json({
      error: "API endpoint not found.",
      errorMy: "တောင်းဆိုသော API လမ်းကြောင်း မတွေ့ရှိပါ။",
    });
  });

  // Always return JSON (never HTML) if express.json() rejects oversized or malformed payloads
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith("/api/")) {
        const status =
          typeof (err as { status?: unknown })?.status === "number"
            ? (err as { status: number }).status
            : 400;
        if (status === 413) {
          res.status(413).json({
            error: "Uploaded photos are too large. Please upload fewer or smaller photos.",
            errorMy:
              "တင်သွင်းသော ဓာတ်ပုံဖိုင်ဆိုဒ် ကြီးမားလွန်းပါသည်။ ဓာတ်ပုံအရေအတွက် လျှော့၍ တင်သွင်းပါ။",
          });
          return;
        }
        res.status(status).json({
          error: "Invalid request payload.",
          errorMy: "ပေးပို့သော အချက်အလက် ပုံစံမမှန်ကန်ပါ။",
        });
        return;
      }
      next(err);
    }
  );

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`FNIG Motor Claims AI Studio server running on port ${PORT}`);
  });
}

startServer();
