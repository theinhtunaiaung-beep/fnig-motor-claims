import React, { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CloudUpload,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { PDFDocument } from "pdf-lib";
import {
  ActualWorkshopEstimate,
  BenchmarkInsightReport,
  BenchmarkRecommendation,
  Language,
  PanelPaintRate,
  PartCatalogItem,
  PartCategory,
  PartGrade,
  VehicleMarketPrice,
  WorkshopProfile,
  WorkshopRateItem,
} from "../types/claims";
import { formatLakhs, formatMMK, UI_TEXT } from "../i18n/translations";
import { ActualEstimatesPanel } from "./ActualEstimatesPanel";

interface PriceDatabaseViewProps {
  lang: Language;
  parts: PartCatalogItem[];
  panelRates: PanelPaintRate[];
  vehicles: VehicleMarketPrice[];
  workshops: WorkshopProfile[];
  actualEstimates: ActualWorkshopEstimate[];
  benchmarkReport: BenchmarkInsightReport | null;
  isAdmin?: boolean;
  isSignedIn?: boolean;
  isPublishingCloud?: boolean;
  onPublishCloud?: () => Promise<boolean>;
  onUpdateParts: React.Dispatch<React.SetStateAction<PartCatalogItem[]>>;
  onUpdatePanelRates: React.Dispatch<React.SetStateAction<PanelPaintRate[]>>;
  onUpdateVehicles: React.Dispatch<React.SetStateAction<VehicleMarketPrice[]>>;
  onUpdateWorkshops: React.Dispatch<React.SetStateAction<WorkshopProfile[]>>;
  onSaveActualEstimate: (
    estimate: ActualWorkshopEstimate
  ) => Promise<ActualWorkshopEstimate | null>;
  onDeleteActualEstimate: (estimateId: string) => Promise<void>;
  onUpdateBenchmarkReport: React.Dispatch<
    React.SetStateAction<BenchmarkInsightReport | null>
  >;
  onResetDefaults: () => void;
}

interface PdfQueueEntry {
  id: string;
  file: File;
  fileName: string;
  mimeType: string;
  targetGrade: "AUTO" | PartGrade;
  mode: "basic" | "actual";
  status: "queued" | "processing" | "done" | "error";
  errorMsg?: string;
  itemsCount?: number;
  workshopName?: string;
}

const PART_CATEGORIES: PartCategory[] = [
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

const STANDARD_PANEL_CODES = [
  "PNL-BASE",
  "BMP-FR",
  "BMP-FR-HALF",
  "BMP-RR",
  "BMP-RR-HALF",
  "PNL-FND",
  "PNL-FENDER",
  "PNL-QTR",
  "PNL-DR-FR",
  "PNL-DR-RR",
  "PNL-DOOR",
  "PNL-HOOD",
  "PNL-TRK",
  "PNL-TRUNK",
  "PNL-ROOF",
  "PNL-SILL",
  "PNL-SKIRT",
  "PNL-PILLAR",
  "PNL-OVERALL",
  "LGT-HL-LED",
  "LGT-HL-HAL",
  "LGT-HL",
  "LGT-TL",
  "LGT-BAR",
  "GLS-WSH",
  "GLS-WS",
  "CUSTOM",
];

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(current.trim());
      current = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && next === "\n") {
        i += 1;
      }
      row.push(current.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      current = "";
    } else {
      current += ch;
    }
  }

  if (current.length > 0 || row.length > 0) {
    row.push(current.trim());
    if (row.some((cell) => cell.length > 0)) {
      rows.push(row);
    }
  }

  return rows;
}

function splitBilingualName(raw: string): { nameEn: string; nameMy: string } {
  const match = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(raw.trim());
  if (match && /[\u1000-\u109F]/.test(match[2])) {
    return {
      nameEn: match[1].trim(),
      nameMy: match[2].trim(),
    };
  }
  return {
    nameEn: raw.trim(),
    nameMy: raw.trim(),
  };
}

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? "");
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function resolveMimeType(file: File): string {
  if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
    return "application/pdf";
  }
  if (file.type && file.type.startsWith("image/")) {
    return file.type;
  }
  return "image/jpeg";
}

async function readUploadFileAsBase64(
  file: File,
  mimeType: string
): Promise<{ mimeType: string; dataBase64: string }> {
  if (mimeType.startsWith("image/") && file.size > 3 * 1024 * 1024) {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("IMAGE_LOAD_FAILED"));
        el.src = objectUrl;
      });
      const maxDim = 1800;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const jpegUrl = canvas.toDataURL("image/jpeg", 0.88);
        return {
          mimeType: "image/jpeg",
          dataBase64: jpegUrl.split(",")[1] || "",
        };
      }
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("FILE_READ_FAILED"));
    reader.onload = () => {
      const res = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = res.indexOf(",");
      if (commaIdx === -1) {
        reject(new Error("EMPTY_FILE_ENCODING"));
        return;
      }
      resolve({
        mimeType,
        dataBase64: res.slice(commaIdx + 1),
      });
    };
    reader.readAsDataURL(file);
  });
}

async function splitLargePdfIntoChunks(file: File): Promise<File[]> {
  try {
    const bytes = await file.arrayBuffer();
    const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const totalPages = srcDoc.getPageCount();
    if (totalPages <= 3 && file.size <= 5 * 1024 * 1024) {
      return [file];
    }

    const baseName = file.name.replace(/\.pdf$/i, "");
    const chunks: File[] = [];
    const pagesPerChunk = file.size > 15 * 1024 * 1024 ? 2 : 3;

    for (let start = 0; start < totalPages; start += pagesPerChunk) {
      const end = Math.min(totalPages, start + pagesPerChunk);
      const indices: number[] = [];
      for (let p = start; p < end; p += 1) {
        indices.push(p);
      }

      const chunkDoc = await PDFDocument.create();
      const copied = await chunkDoc.copyPages(srcDoc, indices);
      copied.forEach((page) => chunkDoc.addPage(page));
      const chunkBytes = await chunkDoc.save();

      // If a multi-page chunk still exceeds 8MB, split it page-by-page
      if (chunkBytes.byteLength > 8 * 1024 * 1024 && indices.length > 1) {
        for (const pIdx of indices) {
          const singleDoc = await PDFDocument.create();
          const [singlePage] = await singleDoc.copyPages(srcDoc, [pIdx]);
          singleDoc.addPage(singlePage);
          const singleBytes = await singleDoc.save();
          const singleArr = new Uint8Array(singleBytes);
          chunks.push(
            new File([singleArr], `${baseName}_p${pIdx + 1}.pdf`, {
              type: "application/pdf",
            })
          );
        }
      } else {
        const label =
          start + 1 === end ? `p${start + 1}` : `p${start + 1}-${end}`;
        const chunkArr = new Uint8Array(chunkBytes);
        chunks.push(
          new File([chunkArr], `${baseName}_${label}.pdf`, {
            type: "application/pdf",
          })
        );
      }
    }

    return chunks.length > 0 ? chunks : [file];
  } catch {
    return [file];
  }
}

function mapPanelCodeToCatalogTargets(panelCode: string): string[] {
  const code = panelCode.trim().toUpperCase();
  switch (code) {
    case "PNL-DOOR":
      return ["PNL-DR-FR", "PNL-DR-RR"];
    case "PNL-FENDER":
      return ["PNL-FND"];
    case "PNL-TRUNK":
      return ["PNL-TRK"];
    case "PNL-SKIRT":
      return ["PNL-SILL"];
    case "LGT-HL":
      return ["LGT-HL-LED", "LGT-HL-HAL"];
    case "GLS-WS":
      return ["GLS-WSH"];
    default:
      return [code];
  }
}

export const PriceDatabaseView: React.FC<PriceDatabaseViewProps> = ({
  lang,
  parts,
  panelRates,
  vehicles,
  workshops,
  actualEstimates,
  benchmarkReport,
  isAdmin = false,
  isSignedIn = false,
  isPublishingCloud = false,
  onPublishCloud,
  onUpdateParts,
  onUpdatePanelRates,
  onUpdateVehicles,
  onUpdateWorkshops,
  onSaveActualEstimate,
  onDeleteActualEstimate,
  onUpdateBenchmarkReport,
  onResetDefaults,
}) => {
  const t = UI_TEXT[lang];
  const csvInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const isProcessingQueueRef = useRef(false);

  const [subtab, setSubtab] = useState<
    "parts" | "panels" | "vehicles" | "workshops" | "benchmarks"
  >("parts");
  const [uploadMode, setUploadMode] = useState<"basic" | "actual">("basic");
  const [partQuery, setPartQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [panelQuery, setPanelQuery] = useState("");
  const [vehicleQuery, setVehicleQuery] = useState("");
  const [workshopQuery, setWorkshopQuery] = useState("");
  const [selectedWorkshopId, setSelectedWorkshopId] = useState<string>(
    () => workshops[0]?.id || ""
  );
  const [selectedEstimateId, setSelectedEstimateId] = useState<string>(
    () => actualEstimates[0]?.id || ""
  );
  const [importTargetGrade, setImportTargetGrade] = useState<
    "AUTO" | PartGrade
  >("AUTO");
  const [pdfQueue, setPdfQueue] = useState<PdfQueueEntry[]>([]);
  const [statusBanner, setStatusBanner] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const showBanner = (type: "ok" | "err", text: string) => {
    setStatusBanner({ type, text });
    setTimeout(() => setStatusBanner(null), 4000);
  };

  const filteredParts = useMemo(() => {
    const q = partQuery.trim().toLowerCase();
    return parts.filter((item) => {
      const matchesCat =
        categoryFilter === "ALL" || item.category === categoryFilter;
      const matchesQuery =
        !q ||
        item.code.toLowerCase().includes(q) ||
        item.nameEn.toLowerCase().includes(q) ||
        item.nameMy.toLowerCase().includes(q) ||
        (item.notes || "").toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [parts, partQuery, categoryFilter]);

  const filteredPanels = useMemo(() => {
    const q = panelQuery.trim().toLowerCase();
    return panelRates.filter((p) => {
      if (!q) return true;
      return (
        p.panelCode.toLowerCase().includes(q) ||
        p.panelNameEn.toLowerCase().includes(q) ||
        p.panelNameMy.toLowerCase().includes(q)
      );
    });
  }, [panelRates, panelQuery]);

  const filteredVehicles = useMemo(() => {
    const q = vehicleQuery.trim().toLowerCase();
    return vehicles.filter((v) => {
      if (!q) return true;
      return (
        v.make.toLowerCase().includes(q) ||
        v.model.toLowerCase().includes(q) ||
        v.bodyType.toLowerCase().includes(q) ||
        v.yearRange.toLowerCase().includes(q)
      );
    });
  }, [vehicles, vehicleQuery]);

  const filteredWorkshops = useMemo(() => {
    const q = workshopQuery.trim().toLowerCase();
    return workshops.filter((w) => {
      if (!q) return true;
      return (
        w.name.toLowerCase().includes(q) ||
        w.sourceFileName.toLowerCase().includes(q) ||
        w.grade.toLowerCase().includes(q)
      );
    });
  }, [workshops, workshopQuery]);

  const activeWorkshop = useMemo(() => {
    if (workshops.length === 0) return null;
    return (
      workshops.find((w) => w.id === selectedWorkshopId) || workshops[0] || null
    );
  }, [workshops, selectedWorkshopId]);

  const upsertWorkshopProfile = (incoming: WorkshopProfile) => {
    let savedId = incoming.id;
    onUpdateWorkshops((prev) => {
      const normName = incoming.name.trim().toLowerCase();
      const normFile = incoming.sourceFileName.trim().toLowerCase();
      const existingIdx = prev.findIndex(
        (w) =>
          (normFile && w.sourceFileName.trim().toLowerCase() === normFile) ||
          (normName && w.name.trim().toLowerCase() === normName)
      );
      if (existingIdx >= 0) {
        savedId = prev[existingIdx].id;
        const copy = [...prev];
        copy[existingIdx] = {
          ...incoming,
          id: savedId,
        };
        return copy;
      }
      return [incoming, ...prev];
    });
    setSelectedWorkshopId(savedId);
    setSubtab("workshops");
  };

  const extractSingleQueueItem = async (entry: PdfQueueEntry) => {
    setPdfQueue((prev) =>
      prev.map((q) =>
        q.id === entry.id
          ? { ...q, status: "processing", errorMsg: undefined }
          : q
      )
    );

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 120000);
    try {
      const { mimeType, dataBase64 } = await readUploadFileAsBase64(
        entry.file,
        entry.mimeType
      );

      const endpoint =
        entry.mode === "actual"
          ? "/api/extract-actual-estimate"
          : "/api/extract-prices";

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          fileName: entry.fileName,
          mimeType,
          dataBase64,
          targetGrade: entry.targetGrade,
        }),
      });

      const rawText = await response.text();
      let payload: Record<string, unknown> | null = null;
      try {
        payload = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        payload = null;
      }

      if (entry.mode === "actual") {
        const extractedList: ActualWorkshopEstimate[] = Array.isArray(
          payload?.estimates
        )
          ? (payload.estimates as ActualWorkshopEstimate[])
          : payload?.estimate
          ? [payload.estimate as ActualWorkshopEstimate]
          : [];

        if (!response.ok || extractedList.length === 0) {
          const errMsg =
            (lang === "my" && typeof payload?.errorMy === "string"
              ? payload.errorMy
              : typeof payload?.error === "string"
              ? payload.error
              : lang === "my"
              ? `Estimate ဖတ်ရှုမှု မအောင်မြင်ပါ (${response.status})`
              : `Failed to extract estimate (${response.status})`);
          throw new Error(errMsg);
        }

        let lastSavedId = extractedList[0].id;
        let totalItems = 0;
        for (const est of extractedList) {
          const saved = await onSaveActualEstimate(est);
          lastSavedId = saved?.id || est.id;
          totalItems += Array.isArray(est.items) ? est.items.length : 0;
        }
        setSelectedEstimateId(lastSavedId);
        setSubtab("benchmarks");

        const summaryLabel =
          extractedList.length > 1
            ? `${extractedList.length} quotes (${extractedList[0].workshopName})`
            : `${extractedList[0].workshopName} · ${extractedList[0].vehicleMakeModel}`;

        setPdfQueue((prev) =>
          prev.map((q) =>
            q.id === entry.id
              ? {
                  ...q,
                  status: "done",
                  workshopName: summaryLabel,
                  itemsCount: totalItems,
                }
              : q
          )
        );
      } else {
        if (!response.ok || !payload?.workshop) {
          const errMsg =
            (lang === "my" && typeof payload?.errorMy === "string"
              ? payload.errorMy
              : typeof payload?.error === "string"
              ? payload.error
              : lang === "my"
              ? `ဖတ်ရှုမှု မအောင်မြင်ပါ (${response.status})`
              : `Failed to extract (${response.status})`);
          throw new Error(errMsg);
        }

        const workshop = payload.workshop as WorkshopProfile;
        upsertWorkshopProfile(workshop);

        setPdfQueue((prev) =>
          prev.map((q) =>
            q.id === entry.id
              ? {
                  ...q,
                  status: "done",
                  workshopName: workshop.name,
                  itemsCount: Array.isArray(workshop.items)
                    ? workshop.items.length
                    : 0,
                }
              : q
          )
        );
      }
    } catch (err: unknown) {
      const isAbort = err instanceof Error && err.name === "AbortError";
      const message = isAbort
        ? lang === "my"
          ? "ဖတ်ရှုမှု အချိန်ကြာမြင့်သွားပါသည်။ Retry နှိပ်၍ ထပ်စမ်းပါ။"
          : "Timed out. Click Retry to process again."
        : err instanceof Error
        ? err.message
        : lang === "my"
        ? "ဖိုင်ဖတ်ရှု၍မရပါ။"
        : "Extraction failed.";

      setPdfQueue((prev) =>
        prev.map((q) =>
          q.id === entry.id ? { ...q, status: "error", errorMsg: message } : q
        )
      );
    } finally {
      window.clearTimeout(timeoutId);
    }
  };

  const runQueueSequentially = async (initialEntries: PdfQueueEntry[]) => {
    if (isProcessingQueueRef.current) return;
    isProcessingQueueRef.current = true;
    try {
      const modeUsed = initialEntries[0]?.mode || "basic";
      for (const entry of initialEntries) {
        await extractSingleQueueItem(entry);
      }
      showBanner(
        "ok",
        modeUsed === "actual"
          ? lang === "my"
            ? "တကယ့်ပြင်ဆင်မှု Estimate ဖိုင်များ ဖတ်သွင်းမှု ပြီးစီးပါပြီ။ 'AI ဖြင့် ဈေးနှုန်းနှိုင်းယှဉ် သုံးသပ်ချက်ထုတ်မည်' ကိုနှိပ်၍ စစ်ဆေးနိုင်ပါပြီ။"
            : "Finished importing actual repair estimates. Run benchmark analysis below to review variance."
          : lang === "my"
          ? "Workshop ဈေးနှုန်းဖိုင်များ ဖတ်သွင်းမှု ပြီးစီးပါပြီ။ စစ်ဆေးပြီးပါက Cloud သို့ တင်ပေးပါ။"
          : "Finished importing workshop files. Review rates and publish to Cloud."
      );
    } finally {
      isProcessingQueueRef.current = false;
    }
  };

  const handleSelectWorkshopFiles = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (fileList.length === 0) return;

    const validEntries: PdfQueueEntry[] = [];
    let skipped = 0;

    for (let i = 0; i < fileList.length; i += 1) {
      const file = fileList[i];
      const mimeType = resolveMimeType(file);
      const isPdf = mimeType === "application/pdf";
      const isImage =
        mimeType.startsWith("image/") ||
        /\.(jpe?g|png|webp|heic)$/i.test(file.name);
      if (!isPdf && !isImage) {
        skipped += 1;
        continue;
      }

      if (isPdf) {
        const chunkFiles = await splitLargePdfIntoChunks(file);
        chunkFiles.forEach((chunkFile, cIdx) => {
          validEntries.push({
            id: `pdfq-${Date.now()}-${i}-${cIdx}-${Math.random().toString(36).slice(2, 6)}`,
            file: chunkFile,
            fileName: chunkFile.name,
            mimeType: "application/pdf",
            targetGrade: importTargetGrade,
            mode: uploadMode,
            status: "queued",
          });
        });
      } else {
        validEntries.push({
          id: `pdfq-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          file,
          fileName: file.name,
          mimeType,
          targetGrade: importTargetGrade,
          mode: uploadMode,
          status: "queued",
        });
      }
    }

    if (skipped > 0) {
      showBanner(
        "err",
        lang === "my"
          ? `PDF သို့မဟုတ် ဓာတ်ပုံမဟုတ်သော ဖိုင် (${skipped}) ခုကို ကျော်လွှားလိုက်ပါသည်။`
          : `Skipped ${skipped} non-PDF/image file(s).`
      );
    }

    if (validEntries.length === 0) return;

    setPdfQueue((prev) => [...prev, ...validEntries]);
    void runQueueSequentially(validEntries);
  };

  const handleRetryQueueItem = async (id: string) => {
    const target = pdfQueue.find((q) => q.id === id);
    if (!target || isProcessingQueueRef.current) return;
    isProcessingQueueRef.current = true;
    try {
      await extractSingleQueueItem(target);
    } finally {
      isProcessingQueueRef.current = false;
    }
  };

  const handleImportCsv = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const reader = new FileReader();
    reader.onerror = () => showBanner("err", t.csvImportError);
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      const rows = parseCsvRows(text);
      if (rows.length < 2) {
        showBanner("err", t.csvImportError);
        return;
      }

      const header = rows[0].map((h) => h.toLowerCase().replace(/\s+/g, "_"));
      const idxName = header.indexOf("part_name");
      const idxCat = header.indexOf("category");
      const idxAPart = header.indexOf("grade_a_part");
      const idxALabor = header.indexOf("grade_a_labor");
      const idxBPart = header.indexOf("grade_b_part");
      const idxBLabor = header.indexOf("grade_b_labor");
      const idxCPart = header.indexOf("grade_c_part");
      const idxCLabor = header.indexOf("grade_c_labor");
      const idxNotes = header.indexOf("notes");

      if (
        idxName === -1 ||
        idxAPart === -1 ||
        idxALabor === -1 ||
        idxBPart === -1 ||
        idxBLabor === -1 ||
        idxCPart === -1 ||
        idxCLabor === -1
      ) {
        showBanner("err", t.csvImportError);
        return;
      }

      const parsedItems: PartCatalogItem[] = [];
      for (let i = 1; i < rows.length; i += 1) {
        const r = rows[i];
        const rawName = r[idxName] || "";
        if (!rawName) continue;
        const { nameEn, nameMy } = splitBilingualName(rawName);
        const rawCat = (idxCat >= 0 ? r[idxCat] : "") || "Body / Exterior";
        const matchedCat =
          PART_CATEGORIES.find(
            (c) => c.toLowerCase() === rawCat.toLowerCase()
          ) || "Body / Exterior";

        const parseNum = (val: string | undefined) => {
          const n = Number(String(val || "0").replace(/[^0-9.-]/g, ""));
          return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
        };

        parsedItems.push({
          id: `csv-imp-${Date.now()}-${i}`,
          code: `FNIG-${String(i).padStart(2, "0")}`,
          nameEn,
          nameMy,
          category: matchedCat,
          gradeA: parseNum(r[idxAPart]),
          gradeALabor: parseNum(r[idxALabor]),
          gradeB: parseNum(r[idxBPart]),
          gradeBLabor: parseNum(r[idxBLabor]),
          gradeC: parseNum(r[idxCPart]),
          gradeCLabor: parseNum(r[idxCLabor]),
          paintMaterialMMK: 0,
          notes: idxNotes >= 0 ? r[idxNotes] || "" : "",
        });
      }

      if (parsedItems.length === 0) {
        showBanner("err", t.csvImportError);
        return;
      }

      onUpdateParts(parsedItems);
      setSubtab("parts");
      showBanner("ok", `${t.csvImportSuccess} (${parsedItems.length})`);
    };
    reader.readAsText(file);
  };

  const handleExportCsv = () => {
    const header = [
      "Part_Name",
      "Category",
      "Grade_A_Part",
      "Grade_A_Labor",
      "Grade_B_Part",
      "Grade_B_Labor",
      "Grade_C_Part",
      "Grade_C_Labor",
      "Notes",
    ].join(",");

    const lines = parts.map((p) => {
      const combinedName =
        p.nameMy && p.nameMy !== p.nameEn
          ? `${p.nameEn} (${p.nameMy})`
          : p.nameEn;
      return [
        escapeCsvCell(combinedName),
        escapeCsvCell(p.category),
        p.gradeA,
        p.gradeALabor,
        p.gradeB,
        p.gradeBLabor,
        p.gradeC,
        p.gradeCLabor,
        escapeCsvCell(p.notes || ""),
      ].join(",");
    });

    const csvContent = "\uFEFF" + [header, ...lines].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `FNIG_Price_Database_${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const updatePartField = (
    id: string,
    field: keyof PartCatalogItem,
    value: string | number
  ) => {
    onUpdateParts((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const addNewPart = () => {
    const newItem: PartCatalogItem = {
      id: `prt-${Date.now()}`,
      code: `CST-${String(parts.length + 1).padStart(2, "0")}`,
      nameEn: "New Spare Part",
      nameMy: "အပိုပစ္စည်းအသစ်",
      category: "Body / Exterior",
      gradeA: 500000,
      gradeALabor: 100000,
      gradeB: 320000,
      gradeBLabor: 80000,
      gradeC: 200000,
      gradeCLabor: 60000,
      paintMaterialMMK: 0,
      notes: "",
    };
    onUpdateParts((prev) => [newItem, ...prev]);
  };

  const deletePart = (id: string) => {
    onUpdateParts((prev) => prev.filter((p) => p.id !== id));
  };

  const updatePanelField = (
    id: string,
    field: keyof PanelPaintRate,
    value: string | number
  ) => {
    onUpdatePanelRates((prev) =>
      prev.map((p) => (p.id === id ? { ...p, [field]: value } : p))
    );
  };

  const addNewPanel = () => {
    const newPanel: PanelPaintRate = {
      id: `pan-${Date.now()}`,
      panelCode: `PNL-RATE-${String(panelRates.length + 1).padStart(2, "0")}`,
      panelNameEn: "Custom Panel Repair & Spray",
      panelNameMy: "ဘော်ဒီပြင်နှင့် ဆေးမှုတ်နှုန်းထားအသစ်",
      dentRepairLaborMMK: 80000,
      sprayPaintingLaborMMK: 100000,
      paintMaterialMMK: 0,
    };
    onUpdatePanelRates((prev) => [newPanel, ...prev]);
  };

  const deletePanel = (id: string) => {
    onUpdatePanelRates((prev) => prev.filter((p) => p.id !== id));
  };

  const updateVehicleField = (
    id: string,
    field: keyof VehicleMarketPrice,
    value: string | number
  ) => {
    onUpdateVehicles((prev) =>
      prev.map((v) => (v.id === id ? { ...v, [field]: value } : v))
    );
  };

  const addNewVehicle = () => {
    const newVeh: VehicleMarketPrice = {
      id: `veh-${Date.now()}`,
      make: "Toyota",
      model: "New Model",
      yearRange: "2020–2024",
      bodyType: "Sedan",
      marketMinMMK: 70000000,
      marketMaxMMK: 95000000,
      referenceMMK: 82000000,
      suggestedDepreciationPct: 10,
    };
    onUpdateVehicles((prev) => [newVeh, ...prev]);
  };

  const deleteVehicle = (id: string) => {
    onUpdateVehicles((prev) => prev.filter((v) => v.id !== id));
  };

  const addNewWorkshop = () => {
    const newWs: WorkshopProfile = {
      id: `workshop-custom-${Date.now()}`,
      name:
        lang === "my"
          ? `ဝပ်ရှော့အသစ် (${workshops.length + 1})`
          : `New Workshop (${workshops.length + 1})`,
      grade: "A",
      sourceFileName: "Manual Entry",
      updatedAt: new Date().toISOString(),
      summaryEn: "Custom workshop basic price list.",
      summaryMy: "ကိုယ်တိုင်ထည့်သွင်းထားသော ဝပ်ရှော့ဈေးနှုန်းစာရင်း",
      items: [
        {
          id: `ws-item-${Date.now()}`,
          itemNameEn: "Standard Panel Paint & Body",
          itemNameMy: "ဆေးဘော်ဒီ တစ်ကွက်နှုန်း",
          panelCode: "PNL-BASE",
          category: "Paint & Body",
          bodyLaborMMK: 300000,
          paintLaborMMK: 450000,
          partPriceMMK: 0,
          paintMaterialMMK: 0,
          totalMMK: 750000,
          notes: "",
        },
      ],
    };
    onUpdateWorkshops((prev) => [newWs, ...prev]);
    setSelectedWorkshopId(newWs.id);
    setSubtab("workshops");
  };

  const updateWorkshopMeta = (
    workshopId: string,
    patch: Partial<WorkshopProfile>
  ) => {
    onUpdateWorkshops((prev) =>
      prev.map((w) =>
        w.id === workshopId
          ? { ...w, ...patch, updatedAt: new Date().toISOString() }
          : w
      )
    );
  };

  const deleteWorkshop = (workshopId: string) => {
    onUpdateWorkshops((prev) => {
      const next = prev.filter((w) => w.id !== workshopId);
      if (selectedWorkshopId === workshopId) {
        setSelectedWorkshopId(next[0]?.id || "");
      }
      return next;
    });
  };

  const updateWorkshopItemField = (
    workshopId: string,
    itemId: string,
    field: keyof WorkshopRateItem,
    value: string | number
  ) => {
    onUpdateWorkshops((prev) =>
      prev.map((w) => {
        if (w.id !== workshopId) return w;
        return {
          ...w,
          updatedAt: new Date().toISOString(),
          items: w.items.map((it) => {
            if (it.id !== itemId) return it;
            const nextItem = { ...it, [field]: value };
            if (
              field === "bodyLaborMMK" ||
              field === "paintLaborMMK" ||
              field === "partPriceMMK" ||
              field === "paintMaterialMMK"
            ) {
              nextItem.totalMMK =
                (Number(nextItem.bodyLaborMMK) || 0) +
                (Number(nextItem.paintLaborMMK) || 0) +
                (Number(nextItem.partPriceMMK) || 0) +
                (Number(nextItem.paintMaterialMMK) || 0);
            }
            return nextItem;
          }),
        };
      })
    );
  };

  const addWorkshopRateRow = (workshopId: string) => {
    const newRow: WorkshopRateItem = {
      id: `ws-row-${Date.now()}`,
      itemNameEn: "Body / Paint Item",
      itemNameMy: "ဆေးဘော်ဒီ လုပ်ငန်း",
      panelCode: "PNL-BASE",
      category: "Paint & Body",
      bodyLaborMMK: 150000,
      paintLaborMMK: 250000,
      partPriceMMK: 0,
      paintMaterialMMK: 0,
      totalMMK: 400000,
      notes: "",
    };
    onUpdateWorkshops((prev) =>
      prev.map((w) =>
        w.id === workshopId
          ? { ...w, updatedAt: new Date().toISOString(), items: [newRow, ...w.items] }
          : w
      )
    );
  };

  const deleteWorkshopRateRow = (workshopId: string, itemId: string) => {
    onUpdateWorkshops((prev) =>
      prev.map((w) =>
        w.id === workshopId
          ? {
              ...w,
              updatedAt: new Date().toISOString(),
              items: w.items.filter((it) => it.id !== itemId),
            }
          : w
      )
    );
  };

  const handleApplyWorkshopToDefaultGrade = (workshop: WorkshopProfile) => {
    if (!workshop || workshop.items.length === 0) return;

    let updatedCatalogCount = 0;
    const grade = workshop.grade;

    const mappedRates = new Map<
      string,
      { part: number; labor: number; paintMat: number; bodyLabor: number; paintLabor: number }
    >();

    for (const item of workshop.items) {
      const targets = mapPanelCodeToCatalogTargets(item.panelCode);
      const labor =
        (Number(item.bodyLaborMMK) || 0) + (Number(item.paintLaborMMK) || 0) ||
        Math.max(
          0,
          (Number(item.totalMMK) || 0) -
            (Number(item.partPriceMMK) || 0) -
            (Number(item.paintMaterialMMK) || 0)
        );
      for (const code of targets) {
        if (code === "CUSTOM") continue;
        mappedRates.set(code, {
          part: Number(item.partPriceMMK) || 0,
          labor,
          paintMat: Number(item.paintMaterialMMK) || 0,
          bodyLabor: Number(item.bodyLaborMMK) || 0,
          paintLabor: Number(item.paintLaborMMK) || 0,
        });
      }
    }

    onUpdateParts((prev) =>
      prev.map((p) => {
        const hit = mappedRates.get(p.code.toUpperCase());
        if (!hit) return p;
        updatedCatalogCount += 1;
        if (grade === "A") {
          return {
            ...p,
            gradeA: hit.part > 0 ? hit.part : p.gradeA,
            gradeALabor: hit.labor > 0 ? hit.labor : p.gradeALabor,
            paintMaterialMMK: hit.paintMat > 0 ? hit.paintMat : p.paintMaterialMMK,
          };
        }
        if (grade === "B") {
          return {
            ...p,
            gradeB: hit.part > 0 ? hit.part : p.gradeB,
            gradeBLabor: hit.labor > 0 ? hit.labor : p.gradeBLabor,
            paintMaterialMMK: hit.paintMat > 0 ? hit.paintMat : p.paintMaterialMMK,
          };
        }
        return {
          ...p,
          gradeC: hit.part > 0 ? hit.part : p.gradeC,
          gradeCLabor: hit.labor > 0 ? hit.labor : p.gradeCLabor,
          paintMaterialMMK: hit.paintMat > 0 ? hit.paintMat : p.paintMaterialMMK,
        };
      })
    );

    const baseItem = mappedRates.get("PNL-BASE");
    if (baseItem) {
      const targetPanelCode = `PNL-BASE-${grade}`;
      onUpdatePanelRates((prev) =>
        prev.map((pr) =>
          pr.panelCode === targetPanelCode
            ? {
                ...pr,
                dentRepairLaborMMK:
                  baseItem.bodyLabor > 0 ? baseItem.bodyLabor : pr.dentRepairLaborMMK,
                sprayPaintingLaborMMK:
                  baseItem.paintLabor > 0 ? baseItem.paintLabor : pr.sprayPaintingLaborMMK,
                paintMaterialMMK:
                  baseItem.paintMat > 0 ? baseItem.paintMat : pr.paintMaterialMMK,
              }
            : pr
        )
      );
    }

    showBanner(
      "ok",
      lang === "my"
        ? `"${workshop.name}" ၏ Grade ${grade} နှုန်းထား (${updatedCatalogCount}) မျိုးကို မူလစာရင်းသို့ Update လုပ်ပြီးပါပြီ။`
        : `Applied ${updatedCatalogCount} matched Grade ${grade} rate(s) from "${workshop.name}" to default catalog.`
    );
  };

  const applyBenchmarkRecommendationsToCatalog = (
    recs: BenchmarkRecommendation[]
  ): number => {
    if (!recs || recs.length === 0) return 0;
    const mapped = new Map<string, BenchmarkRecommendation>();
    for (const r of recs) {
      const targets = mapPanelCodeToCatalogTargets(r.panelCode);
      for (const tCode of targets) {
        if (tCode !== "CUSTOM") mapped.set(tCode, r);
      }
    }
    let updatedCount = 0;
    onUpdateParts((prev) =>
      prev.map((p) => {
        const hit = mapped.get(p.code.toUpperCase());
        if (!hit) return p;
        updatedCount += 1;
        return {
          ...p,
          gradeA:
            hit.recommendedGradeAPartMMK > 0
              ? hit.recommendedGradeAPartMMK
              : p.gradeA,
          gradeALabor:
            hit.recommendedGradeALaborMMK > 0
              ? hit.recommendedGradeALaborMMK
              : p.gradeALabor,
          gradeB:
            hit.recommendedGradeBPartMMK > 0
              ? hit.recommendedGradeBPartMMK
              : p.gradeB,
          gradeBLabor:
            hit.recommendedGradeBLaborMMK > 0
              ? hit.recommendedGradeBLaborMMK
              : p.gradeBLabor,
          gradeC:
            hit.recommendedGradeCPartMMK > 0
              ? hit.recommendedGradeCPartMMK
              : p.gradeC,
          gradeCLabor:
            hit.recommendedGradeCLaborMMK > 0
              ? hit.recommendedGradeCLaborMMK
              : p.gradeCLabor,
        };
      })
    );
    return updatedCount;
  };

  const handleReset = () => {
    onResetDefaults();
    showBanner("ok", t.resetConfirmNote);
  };

  const handleAddAction = () => {
    if (subtab === "parts") addNewPart();
    else if (subtab === "panels") addNewPanel();
    else if (subtab === "vehicles") addNewVehicle();
    else if (subtab === "workshops") addNewWorkshop();
    else {
      setUploadMode("actual");
      pdfInputRef.current?.click();
    }
  };

  const addLabel =
    subtab === "parts"
      ? t.btnAddPart
      : subtab === "panels"
      ? t.btnAddPanel
      : subtab === "vehicles"
      ? t.btnAddVehicle
      : subtab === "workshops"
      ? lang === "my"
        ? "ဝပ်ရှော့အသစ်ထည့်မည်"
        : "Add Workshop"
      : lang === "my"
      ? "Estimate PDF/ပုံ တင်မည်"
      : "Upload Estimate PDF";

  const queueDoneCount = pdfQueue.filter((q) => q.status === "done").length;
  const queueErrorCount = pdfQueue.filter((q) => q.status === "error").length;
  const queueBusy = pdfQueue.some(
    (q) => q.status === "queued" || q.status === "processing"
  );

  return (
    <div className="space-y-5">
      {/* Hidden File Inputs triggered cleanly by buttons */}
      <input
        ref={csvInputRef}
        type="file"
        accept=".csv,text/csv"
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={handleImportCsv}
      />
      <input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf,image/*"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={handleSelectWorkshopFiles}
      />

      {/* Batch Workshop Basic Price Cards & Actual Estimates Importer */}
      <div
        className={`bg-white border rounded-2xl p-4 sm:p-5 space-y-4 shadow-[0_1px_3px_rgba(11,31,38,0.04)] ${
          uploadMode === "actual" ? "border-cyan-800/20" : "border-teal-700/20"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="inline-flex items-center p-1 bg-[#E5EAEE] rounded-xl">
            <button
              type="button"
              disabled={queueBusy}
              onClick={() => setUploadMode("basic")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                uploadMode === "basic"
                  ? "bg-white text-[#0F766E] shadow-xs"
                  : "text-slate-600 hover:text-[#0B2229]"
              }`}
            >
              {lang === "my"
                ? "၁. Workshop အခြေခံဈေးနှုန်းများ (Basic Rate Cards)"
                : "1. Workshop Basic Rate Cards"}
            </button>
            <button
              type="button"
              disabled={queueBusy}
              onClick={() => setUploadMode("actual")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                uploadMode === "actual"
                  ? "bg-white text-[#0E7490] shadow-xs"
                  : "text-slate-600 hover:text-[#0B2229]"
              }`}
            >
              {lang === "my"
                ? "၂. တကယ့်ပြင်ဆင်မှု Estimate များ (Actual Quotes)"
                : "2. Actual Vehicle Repair Estimates"}
            </button>
          </div>
          <span className="text-[11px] font-medium text-slate-500">
            {lang === "my"
              ? "PDF သို့မဟုတ် ဓာတ်ပုံ ဖိုင် ၂၈+ ဖိုင်အထိ တစ်ခါတည်း ရွေးချယ်တင်နိုင်သည်"
              : "Supports batch selection of 28+ PDFs or quotation screenshots"}
          </span>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-[#0B2229]">
              <FileText
                className={`w-4 h-4 shrink-0 ${
                  uploadMode === "actual" ? "text-[#0E7490]" : "text-[#0F766E]"
                }`}
              />
              <span>
                {uploadMode === "actual"
                  ? lang === "my"
                    ? "တကယ့်ကားပြင်ဆင်မှု Estimate / Quotation ဖိုင်များ တင်သွင်းရန်"
                    : "Batch Import Actual Vehicle Repair Estimates (Real Quotes)"
                  : lang === "my"
                  ? "Workshop PDF / ဓာတ်ပုံ အခြေခံဈေးနှုန်းစာရင်းများ ဖတ်သွင်းရန်"
                  : "Batch Import Workshop Basic Price Lists (Rate Cards)"}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600">
              {uploadMode === "actual"
                ? lang === "my"
                  ? "ကားရောက်လို့ ဝပ်ရှော့မှ ထွက်လာသည့် တကယ့်ပြင်ဆင်မှု Estimate ဖိုင်များ (PDF/Photo) ကို တင်သွင်းပါ။ စနစ်မှ Workshop ၏ အခြေခံနှုန်းထားများနှင့် အလိုအလျောက် နှိုင်းယှဉ်၍ % ကွာဟချက်နှင့် စံနှုန်းအကြံပြုချက် ထုတ်ပေးပါမည်။"
                  : "Upload real vehicle repair quotations from workshops. Every line item is extracted, saved, and compared automatically against workshop basic rate cards."
                : lang === "my"
                ? "Apex, Aung Th Khun, Auto Life, Autoverse, BMW စသည့် Workshop အခြေခံဈေးနှုန်း PDF ဖိုင် ၂၈ ဖိုင်လုံးကို တစ်ခါတည်း Ctrl+A ဖြင့် ရွေးချယ်တင်နိုင်ပါသည်။"
                : "Select all workshop basic price card PDFs or screenshots at once. The sequential extractor reads each file cleanly into editable MMK rates."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-slate-600">
                {lang === "my" ? "Grade:" : "Target Grade:"}
              </span>
              <select
                value={importTargetGrade}
                onChange={(e) =>
                  setImportTargetGrade(e.target.value as "AUTO" | PartGrade)
                }
                disabled={queueBusy}
                className="px-2.5 py-2 text-xs font-medium border border-slate-200 rounded-xl bg-[#FAFBFC] focus:bg-white text-[#0B2229] focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
              >
                <option value="AUTO">
                  {lang === "my" ? "Auto (အလိုအလျောက်)" : "Auto-Detect Grade"}
                </option>
                <option value="A">Grade A</option>
                <option value="B">Grade B</option>
                <option value="C">Grade C</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => pdfInputRef.current?.click()}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs ${
                uploadMode === "actual"
                  ? "bg-[#0E7490] hover:bg-[#0B5E75]"
                  : "bg-[#0F766E] hover:bg-[#0D5F59]"
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>
                {uploadMode === "actual"
                  ? lang === "my"
                    ? "တကယ့် Estimate ဖိုင်များ တင်သွင်းမည်"
                    : "Upload Actual Estimate PDFs"
                  : lang === "my"
                  ? "အခြေခံ PDF / ဓာတ်ပုံများ တင်သွင်းမည်"
                  : "Upload Basic Rate PDFs"}
              </span>
            </button>
          </div>
        </div>

        {/* Live Queue Status */}
        {pdfQueue.length > 0 && (
          <div className="border border-slate-200/90 rounded-xl bg-[#F7F9FA] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-semibold text-[#0B2229]">
                {lang === "my"
                  ? `ဖိုင်ဖတ်သွင်းမှု အခြေအနေ - ${queueDoneCount}/${pdfQueue.length} ဖိုင် ပြီးစီး${
                      queueErrorCount > 0 ? ` (${queueErrorCount} ဖိုင် Error)` : ""
                    }`
                  : `Extraction Queue: ${queueDoneCount}/${pdfQueue.length} completed${
                      queueErrorCount > 0 ? ` (${queueErrorCount} failed)` : ""
                    }`}
              </div>
              {!queueBusy && (
                <button
                  type="button"
                  onClick={() => setPdfQueue([])}
                  className="text-xs font-medium text-slate-600 hover:text-[#0B2229] underline cursor-pointer"
                >
                  {lang === "my" ? "စာရင်းရှင်းလင်းမည်" : "Clear Finished"}
                </button>
              )}
            </div>

            <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0F766E] transition-all duration-300"
                style={{
                  width: `${Math.round(
                    ((queueDoneCount + queueErrorCount) / pdfQueue.length) * 100
                  )}%`,
                }}
              />
            </div>

            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 bg-white border border-slate-200/90 rounded-xl">
              {pdfQueue.map((item) => (
                <div
                  key={item.id}
                  className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {item.status === "processing" ? (
                      <Loader2 className="w-3.5 h-3.5 text-[#0F766E] animate-spin shrink-0" />
                    ) : item.status === "done" ? (
                      <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    ) : item.status === "error" ? (
                      <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                    ) : (
                      <FileSpreadsheet className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                    <span className="font-medium text-[#0B2229] truncate max-w-[240px]">
                      {item.fileName}
                    </span>
                    {item.workshopName && (
                      <span className="text-slate-500 truncate">
                        → {item.workshopName} ({item.itemsCount || 0} items)
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.status === "queued" && (
                      <span className="text-slate-500">
                        {lang === "my" ? "စောင့်ဆိုင်းနေသည်" : "Queued"}
                      </span>
                    )}
                    {item.status === "processing" && (
                      <span className="text-[#0F766E] font-medium">
                        {lang === "my" ? "ဖတ်နေသည်..." : "Extracting..."}
                      </span>
                    )}
                    {item.status === "done" && (
                      <span className="text-emerald-700 font-medium">
                        {lang === "my" ? "ပြီးစီး" : "Done"}
                      </span>
                    )}
                    {item.status === "error" && (
                      <>
                        <span
                          className="text-red-600 max-w-[200px] truncate"
                          title={item.errorMsg}
                        >
                          {item.errorMsg}
                        </span>
                        <button
                          type="button"
                          disabled={queueBusy}
                          onClick={() => handleRetryQueueItem(item.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-red-200 bg-red-50 text-red-700 font-medium hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Retry
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Sub-navigation & Monthly CSV / Reset Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_1px_2px_rgba(11,31,38,0.03)]">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#E5EAEE] rounded-xl">
          <button
            type="button"
            onClick={() => setSubtab("parts")}
            className={`px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              subtab === "parts"
                ? "bg-white text-[#0B2229] shadow-xs"
                : "text-slate-600 hover:text-[#0B2229]"
            }`}
          >
            {t.subtabParts} ({parts.length})
          </button>
          <button
            type="button"
            onClick={() => setSubtab("panels")}
            className={`px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              subtab === "panels"
                ? "bg-white text-[#0B2229] shadow-xs"
                : "text-slate-600 hover:text-[#0B2229]"
            }`}
          >
            {t.subtabPanels} ({panelRates.length})
          </button>
          <button
            type="button"
            onClick={() => setSubtab("vehicles")}
            className={`px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              subtab === "vehicles"
                ? "bg-white text-[#0B2229] shadow-xs"
                : "text-slate-600 hover:text-[#0B2229]"
            }`}
          >
            {t.subtabVehicles} ({vehicles.length})
          </button>
          <button
            type="button"
            onClick={() => setSubtab("workshops")}
            className={`px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              subtab === "workshops"
                ? "bg-white text-[#0B2229] shadow-xs"
                : "text-slate-600 hover:text-[#0B2229]"
            }`}
          >
            {t.subtabWorkshops} ({workshops.length})
          </button>
          <button
            type="button"
            onClick={() => setSubtab("benchmarks")}
            className={`px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              subtab === "benchmarks"
                ? "bg-[#0E7490] text-white shadow-xs"
                : "text-[#0E7490] hover:bg-white/70"
            }`}
          >
            {t.subtabActualEstimates} ({actualEstimates.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {statusBanner && (
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                statusBanner.type === "ok"
                  ? "text-emerald-700"
                  : "text-red-700"
              }`}
            >
              {statusBanner.type === "ok" ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5" />
              )}
              {statusBanner.text}
            </span>
          )}

          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-teal-700/25 bg-teal-50/80 text-[#0F766E] text-xs font-semibold hover:bg-teal-100/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            {t.btnImportCsv}
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-[#0B2229] text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            {t.btnExportCsv}
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-[#0B2229] text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
            {t.btnResetDb}
          </button>

          {isAdmin && onPublishCloud && (
            <button
              type="button"
              disabled={isPublishingCloud}
              onClick={async () => {
                const ok = await onPublishCloud();
                showBanner(
                  ok ? "ok" : "err",
                  ok
                    ? t.pricesPublishedToast
                    : lang === "my"
                    ? "Cloud သို့ ဈေးနှုန်းတင်၍မရပါ။"
                    : "Failed to publish prices to cloud."
                );
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D5F59] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer shadow-2xs"
            >
              {isPublishingCloud ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudUpload className="w-3.5 h-3.5" />
              )}
              {t.publishPricesCloud}
            </button>
          )}

          <button
            type="button"
            onClick={handleAddAction}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B2229] text-white text-xs font-semibold hover:bg-[#12333D] transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-2xs"
          >
            <Plus className="w-3.5 h-3.5" />
            {addLabel}
          </button>
        </div>
      </div>

      {/* Grade Legend Strip */}
      {subtab === "parts" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="bg-white border border-slate-200/90 rounded-2xl px-4 py-3 shadow-[0_1px_2px_rgba(11,31,38,0.03)]">
            <div className="text-xs font-semibold text-[#0F766E]">
              {t.gradeADesc}
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              {lang === "my"
                ? "စက်ရုံထုတ် မူရင်းအစိတ်အပိုင်းအသစ်နှင့် ထိပ်တန်းဝပ်ရှော့ လက်ခနှုန်း"
                : "Factory-new Genuine parts & top-tier workshop labor rates."}
            </p>
          </div>
          <div className="bg-white border border-slate-200/90 rounded-2xl px-4 py-3 shadow-[0_1px_2px_rgba(11,31,38,0.03)]">
            <div className="text-xs font-semibold text-[#0B2229]">
              {t.gradeBDesc}
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              {lang === "my"
                ? "OEM / Used A Grade အပိုပစ္စည်းနှင့် စံနှုန်းမီဝပ်ရှော့ လက်ခနှုန်း"
                : "OEM / Used Grade A parts & standard bodyshop labor rates."}
            </p>
          </div>
          <div className="bg-white border border-slate-200/90 rounded-2xl px-4 py-3 shadow-[0_1px_2px_rgba(11,31,38,0.03)]">
            <div className="text-xs font-semibold text-amber-700">
              {t.gradeCDesc}
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              {lang === "my"
                ? "ထိုင်ဝမ် / Aftermarket အပိုပစ္စည်းနှင့် သက်သာသောဝပ်ရှော့ လက်ခနှုန်း"
                : "Taiwan / Aftermarket parts & economy workshop labor rates."}
            </p>
          </div>
        </div>
      )}

      {/* Subtab 1: Spare Parts & Grade A/B/C Part + Labor Rates */}
      {subtab === "parts" && (
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(11,31,38,0.04)]">
          <div className="p-4 border-b border-slate-200/80 flex flex-wrap items-center gap-3 bg-[#F7F9FA]/60">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={partQuery}
                onChange={(e) => setPartQuery(e.target.value)}
                placeholder={t.searchPartsPlaceholder}
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white text-[#0B2229] focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
            >
              <option value="ALL">{t.allCategories}</option>
              {PART_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F7F9FA] border-b border-slate-200/90 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-2.5">{t.partCode}</th>
                  <th className="py-2.5 px-2.5">{t.partNameEn}</th>
                  <th className="py-2.5 px-2.5">{t.partNameMy}</th>
                  <th className="py-2.5 px-2.5">{t.category}</th>
                  <th className="py-2.5 px-2 text-right text-[#0F766E]">
                    {t.gradeACol}
                  </th>
                  <th className="py-2.5 px-2 text-right text-[#0F766E]">
                    {t.gradeALaborCol}
                  </th>
                  <th className="py-2.5 px-2 text-right text-[#0B2229]">
                    {t.gradeBCol}
                  </th>
                  <th className="py-2.5 px-2 text-right text-[#0B2229]">
                    {t.gradeBLaborCol}
                  </th>
                  <th className="py-2.5 px-2 text-right text-amber-800">
                    {t.gradeCCol}
                  </th>
                  <th className="py-2.5 px-2 text-right text-amber-800">
                    {t.gradeCLaborCol}
                  </th>
                  <th className="py-2.5 px-2.5">{t.notesCol}</th>
                  <th className="py-2.5 px-2 text-center w-9"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredParts.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F7F9FA]/80">
                    <td className="py-2 px-2.5">
                      <input
                        type="text"
                        value={item.code}
                        onChange={(e) =>
                          updatePartField(item.id, "code", e.target.value)
                        }
                        className="w-22 font-mono-tabular text-xs font-medium text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-2.5">
                      <input
                        type="text"
                        value={item.nameEn}
                        onChange={(e) =>
                          updatePartField(item.id, "nameEn", e.target.value)
                        }
                        className="w-44 text-xs sm:text-sm text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-2.5">
                      <input
                        type="text"
                        value={item.nameMy}
                        onChange={(e) =>
                          updatePartField(item.id, "nameMy", e.target.value)
                        }
                        className="w-40 text-xs sm:text-sm text-slate-800 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-2.5">
                      <select
                        value={item.category}
                        onChange={(e) =>
                          updatePartField(
                            item.id,
                            "category",
                            e.target.value as PartCategory
                          )
                        }
                        className="text-xs text-slate-600 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                      >
                        {PART_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </td>
                    {(
                      [
                        "gradeA",
                        "gradeALabor",
                        "gradeB",
                        "gradeBLabor",
                        "gradeC",
                        "gradeCLabor",
                      ] as const
                    ).map((field) => (
                      <td key={field} className="py-2 px-1.5 text-right">
                        <input
                          type="number"
                          min={0}
                          step={5000}
                          value={item[field]}
                          onChange={(e) =>
                            updatePartField(
                              item.id,
                              field,
                              Math.max(0, Number(e.target.value) || 0)
                            )
                          }
                          className="w-22 text-right font-mono-tabular text-xs text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                        />
                      </td>
                    ))}
                    <td className="py-2 px-2.5">
                      <input
                        type="text"
                        value={item.notes || ""}
                        onChange={(e) =>
                          updatePartField(item.id, "notes", e.target.value)
                        }
                        className="w-44 text-xs text-slate-600 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-2 text-center">
                      <button
                        type="button"
                        onClick={() => deletePart(item.id)}
                        title="Delete part"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subtab 2: Per-Panel Paint & Body Rates */}
      {subtab === "panels" && (
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(11,31,38,0.04)]">
          <div className="p-4 border-b border-slate-200/80 bg-[#F7F9FA]/60">
            <div className="relative max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={panelQuery}
                onChange={(e) => setPanelQuery(e.target.value)}
                placeholder={t.searchPanelsPlaceholder}
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F7F9FA] border-b border-slate-200/90 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3">{t.panelCodeCol}</th>
                  <th className="py-2.5 px-3">{t.panelNameEnCol}</th>
                  <th className="py-2.5 px-3">{t.panelNameMyCol}</th>
                  <th className="py-2.5 px-3 text-right">{t.dentLaborCol}</th>
                  <th className="py-2.5 px-3 text-right">{t.sprayLaborCol}</th>
                  <th className="py-2.5 px-3 text-right">
                    {t.panelPaintMatCol}
                  </th>
                  <th className="py-2.5 px-3 text-right text-[#0B2229]">{t.panelTotalCol}</th>
                  <th className="py-2.5 px-3 text-center w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredPanels.map((panel) => {
                  const total =
                    panel.dentRepairLaborMMK +
                    panel.sprayPaintingLaborMMK +
                    panel.paintMaterialMMK;
                  return (
                    <tr key={panel.id} className="hover:bg-[#F7F9FA]/80">
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          value={panel.panelCode}
                          onChange={(e) =>
                            updatePanelField(
                              panel.id,
                              "panelCode",
                              e.target.value
                            )
                          }
                          className="w-32 font-mono-tabular text-xs font-medium text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          value={panel.panelNameEn}
                          onChange={(e) =>
                            updatePanelField(
                              panel.id,
                              "panelNameEn",
                              e.target.value
                            )
                          }
                          className="w-56 text-sm text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          value={panel.panelNameMy}
                          onChange={(e) =>
                            updatePanelField(
                              panel.id,
                              "panelNameMy",
                              e.target.value
                            )
                          }
                          className="w-56 text-sm text-slate-800 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                        />
                      </td>
                      {(
                        [
                          "dentRepairLaborMMK",
                          "sprayPaintingLaborMMK",
                          "paintMaterialMMK",
                        ] as const
                      ).map((field) => (
                        <td key={field} className="py-2 px-3 text-right">
                          <input
                            type="number"
                            min={0}
                            step={5000}
                            value={panel[field]}
                            onChange={(e) =>
                              updatePanelField(
                                panel.id,
                                field,
                                Math.max(0, Number(e.target.value) || 0)
                              )
                            }
                            className="w-28 text-right font-mono-tabular text-sm text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                          />
                        </td>
                      ))}
                      <td className="py-2 px-3 text-right font-mono-tabular font-semibold text-[#0B2229] whitespace-nowrap">
                        {formatMMK(total)}
                      </td>
                      <td className="py-2 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => deletePanel(panel.id)}
                          title="Delete panel rate"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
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

      {/* Subtab 3: Vehicle Market Prices Table */}
      {subtab === "vehicles" && (
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(11,31,38,0.04)]">
          <div className="p-4 border-b border-slate-200/80 bg-[#F7F9FA]/60">
            <div className="relative max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={vehicleQuery}
                onChange={(e) => setVehicleQuery(e.target.value)}
                placeholder={t.searchVehiclesPlaceholder}
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F7F9FA] border-b border-slate-200/90 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3">{t.makeCol}</th>
                  <th className="py-2.5 px-3">{t.modelCol}</th>
                  <th className="py-2.5 px-3">{t.yearRangeCol}</th>
                  <th className="py-2.5 px-3">{t.bodyTypeCol}</th>
                  <th className="py-2.5 px-3">{t.marketRangeCol}</th>
                  <th className="py-2.5 px-3 text-right text-[#0B2229]">
                    {t.referenceValueCol}
                  </th>
                  <th className="py-2.5 px-3 text-right">{t.depCol}</th>
                  <th className="py-2.5 px-3 text-center w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredVehicles.map((v) => (
                  <tr key={v.id} className="hover:bg-[#F7F9FA]/80">
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={v.make}
                        onChange={(e) =>
                          updateVehicleField(v.id, "make", e.target.value)
                        }
                        className="w-24 font-medium text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={v.model}
                        onChange={(e) =>
                          updateVehicleField(v.id, "model", e.target.value)
                        }
                        className="w-48 text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={v.yearRange}
                        onChange={(e) =>
                          updateVehicleField(v.id, "yearRange", e.target.value)
                        }
                        className="w-24 font-mono-tabular text-xs text-slate-600 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={v.bodyType}
                        onChange={(e) =>
                          updateVehicleField(v.id, "bodyType", e.target.value)
                        }
                        className="w-24 text-xs text-slate-600 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-3 text-xs text-slate-600 font-mono-tabular whitespace-nowrap">
                      {formatLakhs(v.marketMinMMK, lang)} –{" "}
                      {formatLakhs(v.marketMaxMMK, lang)}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <div className="inline-flex flex-col items-end">
                        <input
                          type="number"
                          min={0}
                          step={500000}
                          value={v.referenceMMK}
                          onChange={(e) =>
                            updateVehicleField(
                              v.id,
                              "referenceMMK",
                              Math.max(0, Number(e.target.value) || 0)
                            )
                          }
                          className="w-36 text-right font-mono-tabular text-sm font-semibold text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                        />
                        <span className="text-[11px] text-slate-500 font-mono-tabular pr-1.5">
                          {formatMMK(v.referenceMMK)}
                        </span>
                      </div>
                    </td>
                    <td className="py-2 px-3 text-right">
                      <input
                        type="number"
                        min={0}
                        max={80}
                        value={v.suggestedDepreciationPct}
                        onChange={(e) =>
                          updateVehicleField(
                            v.id,
                            "suggestedDepreciationPct",
                            Math.min(
                              80,
                              Math.max(0, Number(e.target.value) || 0)
                            )
                          )
                        }
                        className="w-16 text-right font-mono-tabular text-sm text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => deleteVehicle(v.id)}
                        title="Delete vehicle"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subtab 4: Workshop Rate Profiles (Extracted from 28 PDFs / Images) */}
      {subtab === "workshops" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left List of Workshops */}
          <div className="lg:col-span-4 bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(11,31,38,0.04)]">
            <div className="p-3 border-b border-slate-200/80 bg-[#F7F9FA]">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={workshopQuery}
                  onChange={(e) => setWorkshopQuery(e.target.value)}
                  placeholder={
                    lang === "my"
                      ? "ဝပ်ရှော့အမည် သို့မဟုတ် PDF ဖိုင်အမည် ရှာရန်..."
                      : "Search workshop or source PDF name..."
                  }
                  className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                />
              </div>
            </div>

            {filteredWorkshops.length === 0 ? (
              <div className="p-6 text-center space-y-2 text-xs text-slate-500">
                <p>
                  {lang === "my"
                    ? "Workshop PDF ဈေးနှုန်းစာရင်း မထည့်သွင်းရသေးပါ။"
                    : "No workshop price profiles imported yet."}
                </p>
                <p>
                  {lang === "my"
                    ? "အပေါ်ရှိ 'PDF / ဓာတ်ပုံများ ရွေးချယ်တင်သွင်းမည်' ခလုတ်ကိုနှိပ်ပြီး ၂၈ ဖိုင်လုံးကို တစ်ခါတည်း ထည့်သွင်းနိုင်ပါသည်။"
                    : "Click 'Upload Workshop PDFs / Images' above to extract all 28 workshop rate cards automatically."}
                </p>
              </div>
            ) : (
              <div className="max-h-[540px] overflow-y-auto divide-y divide-slate-100">
                {filteredWorkshops.map((w) => {
                  const isActive = activeWorkshop?.id === w.id;
                  return (
                    <div
                      key={w.id}
                      onClick={() => setSelectedWorkshopId(w.id)}
                      className={`p-3.5 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        isActive
                          ? "bg-teal-50/80 ring-1 ring-inset ring-teal-700/20"
                          : "hover:bg-[#F7F9FA]"
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-xs sm:text-sm text-[#0B2229] truncate">
                            {w.name}
                          </span>
                          <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 shrink-0">
                            Grade {w.grade}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {w.sourceFileName} · {w.items.length}{" "}
                          {lang === "my" ? "မျိုး" : "items"}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteWorkshop(w.id);
                        }}
                        title="Delete workshop"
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

          {/* Right Detail Editor for Selected Workshop */}
          <div className="lg:col-span-8 bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(11,31,38,0.04)]">
            {!activeWorkshop ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {lang === "my"
                  ? "ကြည့်ရှုပြင်ဆင်လိုသော Workshop ကို ဘယ်ဘက်မှ ရွေးချယ်ပါ သို့မဟုတ် PDF ဖိုင်များ တင်သွင်းပါ။"
                  : "Select a workshop on the left or upload PDFs above to inspect and edit extracted MMK rates."}
              </div>
            ) : (
              <div className="space-y-0">
                <div className="p-4 border-b border-slate-200/80 space-y-3 bg-[#F7F9FA]/60">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                      <input
                        type="text"
                        value={activeWorkshop.name}
                        onChange={(e) =>
                          updateWorkshopMeta(activeWorkshop.id, {
                            name: e.target.value,
                          })
                        }
                        className="font-bold text-base text-[#0B2229] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl flex-1 min-w-[180px] focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
                      />
                      <select
                        value={activeWorkshop.grade}
                        onChange={(e) =>
                          updateWorkshopMeta(activeWorkshop.id, {
                            grade: e.target.value as PartGrade,
                          })
                        }
                        className="px-2.5 py-1.5 text-xs font-semibold border border-slate-200 rounded-xl bg-white text-[#0B2229] focus:outline-none focus:border-[#0F766E]"
                      >
                        <option value="A">Grade A</option>
                        <option value="B">Grade B</option>
                        <option value="C">Grade C</option>
                      </select>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleApplyWorkshopToDefaultGrade(activeWorkshop)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-teal-700/25 bg-teal-50/80 text-[#0F766E] text-xs font-semibold hover:bg-teal-100/80 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        {lang === "my"
                          ? `Grade ${activeWorkshop.grade} မူလစာရင်းသို့ ထည့်မည်`
                          : `Sync to Grade ${activeWorkshop.grade} Defaults`}
                      </button>
                      <button
                        type="button"
                        onClick={() => addWorkshopRateRow(activeWorkshop.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B2229] text-white text-xs font-semibold hover:bg-[#12333D] cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {lang === "my" ? "စာကြောင်းထည့်မည်" : "Add Row"}
                      </button>
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {lang === "my" ? "မူရင်းဖိုင်:" : "Source:"}{" "}
                      <span className="font-medium text-[#0B2229]">
                        {activeWorkshop.sourceFileName}
                      </span>
                    </span>
                    {isAdmin && onPublishCloud && (
                      <span className="text-[#0F766E] font-medium">
                        {lang === "my"
                          ? "* စာရင်းပြင်ပြီးပါက အပေါ်ရှိ 'Cloud သို့ ဈေးနှုန်းတင်မည်' ကိုနှိပ်ပါ။"
                          : "* Click 'Publish Prices to Office Cloud' above to share with all staff."}
                      </span>
                    )}
                  </div>

                  <input
                    type="text"
                    value={
                      lang === "my"
                        ? activeWorkshop.summaryMy
                        : activeWorkshop.summaryEn
                    }
                    onChange={(e) =>
                      updateWorkshopMeta(
                        activeWorkshop.id,
                        lang === "my"
                          ? { summaryMy: e.target.value }
                          : { summaryEn: e.target.value }
                      )
                    }
                    className="w-full px-3 py-1.5 text-xs text-slate-700 border border-slate-200 rounded-xl bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#F7F9FA] border-b border-slate-200/90 text-xs font-semibold text-slate-600">
                        <th className="py-2.5 px-2.5">
                          {lang === "my" ? "အမည် (EN / MY)" : "Item Name"}
                        </th>
                        <th className="py-2.5 px-2">{t.partCode}</th>
                        <th className="py-2.5 px-2 text-right">
                          {lang === "my" ? "ဘော်ဒီလက်ခ" : "Body Labor"}
                        </th>
                        <th className="py-2.5 px-2 text-right">
                          {lang === "my" ? "ဆေးမှုတ်လက်ခ" : "Paint Labor"}
                        </th>
                        <th className="py-2.5 px-2 text-right">
                          {lang === "my" ? "ပစ္စည်းဖိုး" : "Part Cost"}
                        </th>
                        <th className="py-2.5 px-2 text-right">
                          {lang === "my" ? "ကားဆေးဖိုး" : "Paint Mat."}
                        </th>
                        <th className="py-2.5 px-2.5 text-right text-[#0B2229]">
                          {lang === "my" ? "စုစုပေါင်း" : "Total MMK"}
                        </th>
                        <th className="py-2.5 px-2 text-center w-9"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                      {activeWorkshop.items.map((row) => (
                        <tr key={row.id} className="hover:bg-[#F7F9FA]/80">
                          <td className="py-2 px-2.5 space-y-1">
                            <input
                              type="text"
                              value={row.itemNameEn}
                              onChange={(e) =>
                                updateWorkshopItemField(
                                  activeWorkshop.id,
                                  row.id,
                                  "itemNameEn",
                                  e.target.value
                                )
                              }
                              className="w-44 text-xs font-medium text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-0.5 focus:outline-none block"
                            />
                            <input
                              type="text"
                              value={row.itemNameMy}
                              onChange={(e) =>
                                updateWorkshopItemField(
                                  activeWorkshop.id,
                                  row.id,
                                  "itemNameMy",
                                  e.target.value
                                )
                              }
                              className="w-44 text-[11px] text-slate-600 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-0.5 focus:outline-none block"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <select
                              value={
                                STANDARD_PANEL_CODES.includes(row.panelCode)
                                  ? row.panelCode
                                  : "CUSTOM"
                              }
                              onChange={(e) =>
                                updateWorkshopItemField(
                                  activeWorkshop.id,
                                  row.id,
                                  "panelCode",
                                  e.target.value
                                )
                              }
                              className="font-mono-tabular text-[11px] text-[#0B2229] bg-[#FAFBFC] border border-slate-200 rounded-lg px-1.5 py-1 focus:outline-none focus:border-[#0F766E]"
                            >
                              {STANDARD_PANEL_CODES.map((code) => (
                                <option key={code} value={code}>
                                  {code}
                                </option>
                              ))}
                            </select>
                          </td>
                          {(
                            [
                              "bodyLaborMMK",
                              "paintLaborMMK",
                              "partPriceMMK",
                              "paintMaterialMMK",
                            ] as const
                          ).map((field) => (
                            <td key={field} className="py-2 px-1.5 text-right">
                              <input
                                type="number"
                                min={0}
                                step={5000}
                                value={row[field]}
                                onChange={(e) =>
                                  updateWorkshopItemField(
                                    activeWorkshop.id,
                                    row.id,
                                    field,
                                    Math.max(0, Number(e.target.value) || 0)
                                  )
                                }
                                className="w-22 text-right font-mono-tabular text-xs text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                              />
                            </td>
                          ))}
                          <td className="py-2 px-2.5 text-right">
                            <input
                              type="number"
                              min={0}
                              step={5000}
                              value={row.totalMMK}
                              onChange={(e) =>
                                updateWorkshopItemField(
                                  activeWorkshop.id,
                                  row.id,
                                  "totalMMK",
                                  Math.max(0, Number(e.target.value) || 0)
                                )
                              }
                              className="w-24 text-right font-mono-tabular text-xs font-semibold text-[#0B2229] bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded-lg px-1.5 py-1 focus:outline-none"
                            />
                          </td>
                          <td className="py-2 px-2 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                deleteWorkshopRateRow(activeWorkshop.id, row.id)
                              }
                              title="Delete row"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Subtab 5: Actual Repair Estimates & Price Variance Benchmark Review */}
      {subtab === "benchmarks" && (
        <ActualEstimatesPanel
          lang={lang}
          workshops={workshops}
          parts={parts}
          actualEstimates={actualEstimates}
          benchmarkReport={benchmarkReport}
          selectedEstimateId={selectedEstimateId}
          onSelectEstimateId={setSelectedEstimateId}
          onSaveActualEstimate={onSaveActualEstimate}
          onDeleteActualEstimate={onDeleteActualEstimate}
          onUpdateBenchmarkReport={onUpdateBenchmarkReport}
          onApplyRecommendationsToCatalog={
            applyBenchmarkRecommendationsToCatalog
          }
          onTriggerUploadActual={() => {
            setUploadMode("actual");
            pdfInputRef.current?.click();
          }}
          isAdmin={isAdmin}
          isSignedIn={isSignedIn}
          showBanner={showBanner}
        />
      )}
    </div>
  );
};

