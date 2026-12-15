import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileCheck2,
  FolderOpen,
  LogIn,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
} from "lucide-react";
import { Language, SavedClaimRecord } from "../types/claims";
import { formatLakhs, formatMMK, UI_TEXT } from "../i18n/translations";
import {
  downloadClaimReportHtml,
  printClaimReport,
} from "../utils/reportPrint";

interface SavedClaimsViewProps {
  lang: Language;
  records: SavedClaimRecord[];
  isSignedIn: boolean;
  isAdmin: boolean;
  isSyncing: boolean;
  userEmail: string | null;
  onSignIn: () => void;
  onRefresh: () => void;
  onOpenRecord: (record: SavedClaimRecord) => void;
  onToggleReviewed: (id: string, nextStatus: "saved" | "reviewed") => void;
  onDeleteRecord: (id: string) => void;
}

function buildTotalsForPrint(rec: SavedClaimRecord) {
  const grossTotal =
    rec.partsSubtotalMMK +
    (rec.paintMaterialSubtotalMMK || 0) +
    rec.laborSubtotalMMK;
  const depreciationAmount = Math.round(
    rec.partsSubtotalMMK * (Math.max(0, rec.form.depreciationPct) / 100)
  );
  const afterDepAndDeductible = Math.max(
    0,
    grossTotal - depreciationAmount - Math.max(0, rec.form.deductibleMMK)
  );
  const taxAmount = rec.form.includeCommercialTax
    ? Math.round(afterDepAndDeductible * 0.05)
    : 0;
  const repairRatioPct =
    rec.form.marketValueMMK > 0
      ? Math.min(999, Math.round((grossTotal / rec.form.marketValueMMK) * 100))
      : 0;

  return {
    partsSubtotal: rec.partsSubtotalMMK,
    paintMaterialSubtotal: rec.paintMaterialSubtotalMMK || 0,
    laborSubtotal: rec.laborSubtotalMMK,
    grossTotal,
    depreciationAmount,
    taxAmount,
    netTotal: rec.netTotalMMK,
    repairRatioPct,
  };
}

export const SavedClaimsView: React.FC<SavedClaimsViewProps> = ({
  lang,
  records,
  isSignedIn,
  isAdmin,
  isSyncing,
  userEmail,
  onSignIn,
  onRefresh,
  onOpenRecord,
  onToggleReviewed,
  onDeleteRecord,
}) => {
  const t = UI_TEXT[lang];
  const [searchQuery, setSearchQuery] = useState("");
  const [staffFilter, setStaffFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "saved" | "reviewed">(
    "ALL"
  );

  const staffOptions = useMemo(() => {
    const names = new Set<string>();
    for (const r of records) {
      if (r.staffName) names.add(r.staffName);
    }
    return Array.from(names).sort();
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      if (staffFilter !== "ALL" && rec.staffName !== staffFilter) return false;
      if (statusFilter !== "ALL" && rec.status !== statusFilter) return false;
      if (!q) return true;
      return (
        rec.form.claimRef.toLowerCase().includes(q) ||
        rec.staffName.toLowerCase().includes(q) ||
        (rec.form.insuredName || "").toLowerCase().includes(q) ||
        (rec.form.makeModel || "").toLowerCase().includes(q) ||
        (rec.form.licensePlate || "").toLowerCase().includes(q) ||
        (rec.createdByEmail || "").toLowerCase().includes(q)
      );
    });
  }, [records, searchQuery, staffFilter, statusFilter]);

  const aggregateStats = useMemo(() => {
    const totalMMK = filteredRecords.reduce((s, r) => s + r.netTotalMMK, 0);
    const contributors = new Set(
      filteredRecords.map((r) => r.createdByEmail || r.staffName)
    ).size;
    return {
      count: filteredRecords.length,
      totalMMK,
      contributors,
    };
  }, [filteredRecords]);

  if (!isSignedIn) {
    return (
      <div className="bg-white border border-slate-200/90 rounded-2xl p-8 sm:p-12 text-center flex flex-col items-center justify-center min-h-[380px] space-y-4 shadow-[0_1px_3px_rgba(11,31,38,0.04)]">
        <div className="w-12 h-12 rounded-2xl bg-teal-50/80 border border-teal-700/15 flex items-center justify-center">
          <ShieldCheck className="w-6 h-6 text-[#0F766E]" />
        </div>
        <div className="max-w-md space-y-1.5">
          <h3 className="text-base font-semibold text-[#0B2229]">
            {t.signInPromptTitle}
          </h3>
          <p className="text-sm text-slate-500 leading-relaxed">
            {t.signInPromptBody}
          </p>
        </div>
        <button
          type="button"
          onClick={onSignIn}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D5F59] transition-colors shadow-xs cursor-pointer"
        >
          <LogIn className="w-4 h-4" />
          {t.btnSignInGoogle}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Role Status + KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(11,31,38,0.03)]">
          <div className="text-xs font-medium text-slate-500">
            {lang === "my" ? "စုစုပေါင်း တွက်ချက်မှုအရေအတွက်" : "Total Saved Estimates"}
          </div>
          <div className="text-2xl font-bold text-[#0B2229] font-mono-tabular mt-1.5">
            {aggregateStats.count}
          </div>
          <div className="text-xs text-slate-500 mt-1.5 flex items-center gap-1.5">
            <UserCheck className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
            <span className="truncate">
              {isAdmin ? t.adminBadge : t.staffBadge}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(11,31,38,0.03)]">
          <div className="text-xs font-medium text-slate-500">
            {lang === "my" ? "စုစုပေါင်း ခန့်မှန်းတန်ဖိုး (MMK)" : "Combined Estimated Value"}
          </div>
          <div className="text-2xl font-bold text-[#0F766E] font-mono-tabular mt-1.5 truncate">
            {formatMMK(aggregateStats.totalMMK)}
          </div>
          <div className="text-xs text-slate-500 font-mono-tabular mt-1.5">
            ≈ {formatLakhs(aggregateStats.totalMMK, lang)}
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 flex flex-col justify-between shadow-[0_1px_2px_rgba(11,31,38,0.03)]">
          <div>
            <div className="text-xs font-medium text-slate-500">
              {lang === "my" ? "တွက်ချက်ထားသည့် ဝန်ထမ်းဦးရေ" : "Contributors"}
            </div>
            <div className="text-2xl font-bold text-[#0B2229] font-mono-tabular mt-1.5">
              {aggregateStats.contributors}
            </div>
          </div>
          <div className="text-xs text-slate-500 truncate mt-1.5">
            {userEmail}
          </div>
        </div>
      </div>

      {/* Filter & Cloud Sync Toolbar */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex flex-wrap items-center gap-3 shadow-[0_1px_2px_rgba(11,31,38,0.03)]">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              lang === "my"
                ? "အမှုတွဲ၊ ဝန်ထမ်းအမည်၊ ကားမော်ဒယ် သို့မဟုတ် လိုင်စင်နံပါတ် ရှာရန်..."
                : "Search ref, staff name, vehicle, plate, or insured..."
            }
            className="w-full pl-9 pr-3 py-2 text-sm bg-[#FAFBFC] focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700/15 focus:border-[#0F766E]"
          />
        </div>

        {staffOptions.length > 0 && (
          <select
            value={staffFilter}
            onChange={(e) => setStaffFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-xl bg-[#FAFBFC] focus:bg-white text-[#0B2229] focus:outline-none focus:border-[#0F766E]"
          >
            <option value="ALL">{t.allStaffFilter}</option>
            {staffOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        )}

        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as "ALL" | "saved" | "reviewed")
          }
          className="px-3 py-2 text-sm border border-slate-200 rounded-xl bg-[#FAFBFC] focus:bg-white text-[#0B2229] focus:outline-none focus:border-[#0F766E]"
        >
          <option value="ALL">{t.statusAll}</option>
          <option value="saved">{t.statusSaved}</option>
          <option value="reviewed">{t.statusReviewed}</option>
        </select>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isSyncing}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-[#0B2229] text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer shadow-2xs"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 text-[#0F766E] ${isSyncing ? "animate-spin" : ""}`}
          />
          {t.syncRefresh}
        </button>
      </div>

      {/* Empty State vs Records Grid */}
      {filteredRecords.length === 0 ? (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-12 text-center flex flex-col items-center justify-center min-h-[300px] shadow-[0_1px_2px_rgba(11,31,38,0.03)]">
          <div className="w-12 h-12 rounded-2xl bg-[#F3F5F7] border border-slate-200 flex items-center justify-center mb-4">
            <FileCheck2 className="w-6 h-6 text-[#0F766E]" />
          </div>
          <h3 className="text-base font-semibold text-[#0B2229]">
            {t.noSavedTitle}
          </h3>
          <p className="text-sm text-slate-500 max-w-md mt-1.5 leading-relaxed">
            {t.noSavedBody}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredRecords.map((rec) => {
            const totalsForPrint = buildTotalsForPrint(rec);
            return (
              <div
                key={rec.id}
                className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden flex flex-col justify-between shadow-[0_1px_2px_rgba(11,31,38,0.03)] hover:border-slate-300 transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-100 bg-[#F7F9FA]">
                    <span className="font-mono-tabular text-xs font-semibold text-[#0B2229] truncate">
                      {rec.form.claimRef}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                          rec.status === "reviewed"
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : "bg-slate-100 text-slate-700 border-slate-200"
                        }`}
                      >
                        {rec.status === "reviewed"
                          ? t.statusReviewed
                          : t.statusSaved}
                      </span>
                      <span className="text-xs text-slate-500 font-mono-tabular">
                        {new Date(rec.updatedAt || rec.savedAt).toLocaleDateString(
                          "en-GB"
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="p-4 space-y-3">
                    <div className="space-y-1">
                      <div className="text-sm font-bold text-[#0B2229] truncate">
                        {rec.form.makeModel ||
                          rec.assessment?.detectedVehicle?.makeModel ||
                          "-"}
                      </div>
                      <div className="text-xs text-slate-600 truncate">
                        {rec.staffName}
                        {rec.createdByEmail ? ` (${rec.createdByEmail})` : ""}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        <span className="font-mono-tabular">{rec.form.licensePlate || "-"}</span> · {rec.form.policyType} ·{" "}
                        {rec.photosCount} {t.photosSuffix} ·{" "}
                        {rec.assessment?.severityLevel || "-"}
                      </div>
                    </div>

                    <div className="border-t border-slate-100 pt-3 space-y-1 text-xs">
                      <div className="flex justify-between text-slate-600 gap-2">
                        <span>{t.partsCostSummary}</span>
                        <span className="font-mono-tabular whitespace-nowrap">
                          {formatMMK(rec.partsSubtotalMMK)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600 gap-2">
                        <span>{t.paintMaterialSummary}</span>
                        <span className="font-mono-tabular whitespace-nowrap">
                          {formatMMK(rec.paintMaterialSubtotalMMK || 0)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600 gap-2">
                        <span>{t.paintLaborSummary}</span>
                        <span className="font-mono-tabular whitespace-nowrap">
                          {formatMMK(rec.laborSubtotalMMK)}
                        </span>
                      </div>
                      <div className="flex justify-between font-bold text-[#0B2229] pt-2 border-t border-slate-100 gap-2">
                        <span>{t.netTotal}</span>
                        <span className="font-mono-tabular text-[#0F766E] whitespace-nowrap">
                          {formatMMK(rec.netTotalMMK)} (
                          {formatLakhs(rec.netTotalMMK, lang)})
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="px-3.5 py-3 border-t border-slate-100 bg-[#F8FAFB] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenRecord(rec)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#0B2229] text-white text-xs font-semibold hover:bg-[#12333D] transition-colors cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      {t.openReport}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        printClaimReport({
                          lang,
                          form: rec.form,
                          assessment: rec.assessment,
                          totals: totalsForPrint,
                        })
                      }
                      title={t.btnPrint}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-[#0B2229] text-xs font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5 text-slate-500" />
                      PDF
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        downloadClaimReportHtml({
                          lang,
                          form: rec.form,
                          assessment: rec.assessment,
                          totals: totalsForPrint,
                        })
                      }
                      title={t.btnDownloadReport}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl border border-slate-200 bg-white text-[#0B2229] text-xs font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-slate-500" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() =>
                          onToggleReviewed(
                            rec.id,
                            rec.status === "reviewed" ? "saved" : "reviewed"
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {rec.status === "reviewed"
                          ? t.reopenSaved
                          : t.markReviewed}
                      </button>
                    )}

                    {(isAdmin || rec.status === "saved") && (
                      <button
                        type="button"
                        onClick={() => onDeleteRecord(rec.id)}
                        aria-label={t.deleteRecord}
                        className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl border border-slate-200 text-slate-500 text-xs font-medium hover:text-red-700 hover:border-red-200 hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
