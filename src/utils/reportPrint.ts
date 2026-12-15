import { ClaimAssessment, ClaimFormState, Language } from "../types/claims";
import { formatLakhs, formatMMK, UI_TEXT } from "../i18n/translations";

function escapeHtml(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface PrintableReportTotals {
  partsSubtotal: number;
  paintMaterialSubtotal: number;
  laborSubtotal: number;
  grossTotal: number;
  depreciationAmount: number;
  taxAmount: number;
  netTotal: number;
  repairRatioPct: number;
}

export function buildPrintableReportHtml(params: {
  lang: Language;
  form: ClaimFormState;
  assessment: ClaimAssessment;
  totals: PrintableReportTotals;
}): string {
  const { lang, form, assessment, totals } = params;
  const t = UI_TEXT[lang];
  const dateStr = new Date().toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const vehicleName =
    form.makeModel || assessment.detectedVehicle?.makeModel || "-";
  const safetyFlags =
    lang === "my" ? assessment.safetyFlagsMy : assessment.safetyFlagsEn;
  const impactSummary =
    lang === "my"
      ? assessment.impactZoneSummaryMy
      : assessment.impactZoneSummaryEn;
  const remarks =
    lang === "my"
      ? assessment.surveyorRemarksMy
      : assessment.surveyorRemarksEn;

  const safeLineItems = Array.isArray(assessment.lineItems)
    ? assessment.lineItems
    : [];

  const rowsHtml = safeLineItems
    .map((item, idx) => {
      const partName = lang === "my" ? item.itemNameMy : item.itemNameEn;
      const desc =
        lang === "my" ? item.damageDescriptionMy : item.damageDescriptionEn;
      const subtotal =
        (item.partPriceMMK +
          (item.paintMaterialMMK || 0) +
          item.laborPriceMMK) *
        item.quantity;
      return `
        <tr>
          <td class="c-num">${idx + 1}</td>
          <td>
            <div class="item-name">${escapeHtml(partName)}</div>
            <div class="item-desc">${escapeHtml(desc)}</div>
          </td>
          <td>${escapeHtml(item.recommendedAction)}</td>
          <td class="c-center">${escapeHtml(item.recommendedGrade)}</td>
          <td class="c-center">${item.quantity}</td>
          <td class="c-num">${(item.partPriceMMK * item.quantity).toLocaleString("en-US")}</td>
          <td class="c-num">${((item.paintMaterialMMK || 0) * item.quantity).toLocaleString("en-US")}</td>
          <td class="c-num">${(item.laborPriceMMK * item.quantity).toLocaleString("en-US")}</td>
          <td class="c-num bold">${subtotal.toLocaleString("en-US")}</td>
        </tr>
      `;
    })
    .join("");

  return `<!doctype html>
<html lang="${lang === "my" ? "my" : "en"}">
<head>
  <meta charset="UTF-8" />
  <title>FNIG Estimate - ${escapeHtml(form.claimRef)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600&family=Noto+Sans+Myanmar:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px;
      font-family: "Plus Jakarta Sans", "Noto Sans Myanmar", sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-size: 12px;
      line-height: 1.5;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 12px;
      margin-bottom: 16px;
    }
    .brand { font-size: 18px; font-weight: 700; color: #0f172a; }
    .sub { font-size: 11px; color: #475569; margin-top: 2px; }
    .meta-right { text-align: right; font-size: 11px; }
    .badge {
      display: inline-block;
      padding: 3px 8px;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      font-weight: 600;
      background: #f8fafc;
      margin-bottom: 4px;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 14px;
    }
    .box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 10px 12px;
      background: #f8fafc;
    }
    .box-label {
      font-size: 10px;
      font-weight: 600;
      color: #475569;
      text-transform: uppercase;
      margin-bottom: 4px;
    }
    .box-title { font-size: 13px; font-weight: 600; color: #0f172a; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8px;
      margin-bottom: 16px;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 6px 8px;
      vertical-align: top;
      font-size: 11px;
    }
    th {
      background: #f1f5f9;
      font-weight: 600;
      color: #334155;
      text-align: left;
    }
    .c-num {
      text-align: right;
      font-family: "JetBrains Mono", "Noto Sans Myanmar", monospace;
      white-space: nowrap;
    }
    .c-center { text-align: center; }
    .bold { font-weight: 700; }
    .item-name { font-weight: 600; color: #0f172a; }
    .item-desc { font-size: 10px; color: #475569; margin-top: 2px; }
    .bottom-grid {
      display: grid;
      grid-template-columns: 1fr 1.15fr;
      gap: 14px;
    }
    .summary-row {
      display: flex;
      justify-content: space-between;
      padding: 4px 0;
      font-size: 11.5px;
    }
    .summary-total {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      border-top: 2px solid #0f172a;
      margin-top: 8px;
      padding-top: 8px;
      font-size: 15px;
      font-weight: 700;
      color: #1d4ed8;
    }
    .sigs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 40px;
      margin-top: 32px;
      padding-top: 12px;
    }
    .sig-line {
      border-top: 1px solid #64748b;
      padding-top: 6px;
      font-size: 11px;
      color: #475569;
    }
    @media print {
      body { padding: 0; }
      .no-print-toolbar { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">FNIG Motor Claims AI Studio</div>
      <div class="sub">${escapeHtml(t.reportHeading)}</div>
      <div class="sub">Ref: <strong>${escapeHtml(form.claimRef)}</strong> · Date: ${escapeHtml(dateStr)} · Policy: ${escapeHtml(form.policyType)}</div>
    </div>
    <div class="meta-right">
      <div class="badge">${escapeHtml(t.severityLabel)}: ${escapeHtml(assessment.severityLevel)}</div>
      <div>${escapeHtml(t.staffNameLabel)}: <strong>${escapeHtml(form.staffName || "-")}</strong></div>
      <div>${escapeHtml(t.insuredName)}: ${escapeHtml(form.insuredName || "-")}</div>
    </div>
  </div>

  <div class="grid-2">
    <div class="box">
      <div class="box-label">${escapeHtml(t.detectedVehicleLabel)}</div>
      <div class="box-title">${escapeHtml(vehicleName)} ${form.year ? `(${escapeHtml(form.year)})` : ""}</div>
      <div class="sub">Plate: ${escapeHtml(form.licensePlate || "-")} · ${escapeHtml(assessment.detectedVehicle?.color || "")} ${escapeHtml(assessment.detectedVehicle?.bodyType || "")}</div>
      ${form.marketValueMMK > 0 ? `<div class="sub">Market Value: ${escapeHtml(formatMMK(form.marketValueMMK))} (${totals.repairRatioPct}%)</div>` : ""}
    </div>
    <div class="box">
      <div class="box-label">${escapeHtml(t.impactZoneLabel)}</div>
      <div>${escapeHtml(impactSummary)}</div>
    </div>
  </div>

  ${
    safetyFlags && safetyFlags.length > 0
      ? `<div class="box" style="margin-bottom: 12px; background:#fffbeb; border-color:#fcd34d;">
           <div class="box-label" style="color:#92400e;">${escapeHtml(t.safetyFlagsLabel)}</div>
           <ul style="margin:4px 0 0 18px; padding:0;">
             ${safetyFlags.map((f) => `<li>${escapeHtml(f)}</li>`).join("")}
           </ul>
         </div>`
      : ""
  }

  <table>
    <thead>
      <tr>
        <th style="width:28px;text-align:center;">${escapeHtml(t.colNo)}</th>
        <th>${escapeHtml(t.colItem)}</th>
        <th>${escapeHtml(t.colAction)}</th>
        <th style="text-align:center;">${escapeHtml(t.colGrade)}</th>
        <th style="text-align:center;">${escapeHtml(t.colQty)}</th>
        <th style="text-align:right;">${escapeHtml(t.colPartCost)}</th>
        <th style="text-align:right;">${escapeHtml(t.colPaintMaterial)}</th>
        <th style="text-align:right;">${escapeHtml(t.colPaintLabor)}</th>
        <th style="text-align:right;">${escapeHtml(t.colSubtotal)}</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="bottom-grid">
    <div class="box">
      <div class="box-label">${escapeHtml(t.surveyorRemarksLabel)}</div>
      <div style="white-space:pre-line;">${escapeHtml(remarks)}</div>
    </div>
    <div class="box">
      <div class="summary-row">
        <span>${escapeHtml(t.partsCostSummary)}</span>
        <span class="c-num">${escapeHtml(formatMMK(totals.partsSubtotal))}</span>
      </div>
      ${
        totals.paintMaterialSubtotal > 0
          ? `<div class="summary-row">
               <span>${escapeHtml(t.paintMaterialSummary)}</span>
               <span class="c-num">${escapeHtml(formatMMK(totals.paintMaterialSubtotal))}</span>
             </div>`
          : ""
      }
      <div class="summary-row">
        <span>${escapeHtml(t.paintLaborSummary)}</span>
        <span class="c-num">${escapeHtml(formatMMK(totals.laborSubtotal))}</span>
      </div>
      <div class="summary-row" style="border-top:1px solid #cbd5e1; margin-top:4px; padding-top:6px; font-weight:600;">
        <span>${escapeHtml(t.grossTotal)}</span>
        <span class="c-num">${escapeHtml(formatMMK(totals.grossTotal))}</span>
      </div>
      ${
        form.depreciationPct > 0
          ? `<div class="summary-row" style="color:#b91c1c;">
               <span>${escapeHtml(t.lessDepreciation)} (${form.depreciationPct}%)</span>
               <span class="c-num">- ${escapeHtml(formatMMK(totals.depreciationAmount))}</span>
             </div>`
          : ""
      }
      ${
        form.deductibleMMK > 0
          ? `<div class="summary-row" style="color:#b91c1c;">
               <span>${escapeHtml(t.lessDeductible)}</span>
               <span class="c-num">- ${escapeHtml(formatMMK(form.deductibleMMK))}</span>
             </div>`
          : ""
      }
      ${
        form.includeCommercialTax
          ? `<div class="summary-row">
               <span>${escapeHtml(t.plusTax)}</span>
               <span class="c-num">+ ${escapeHtml(formatMMK(totals.taxAmount))}</span>
             </div>`
          : ""
      }
      <div class="summary-total">
        <span>${escapeHtml(t.netTotal)}</span>
        <span class="c-num">${escapeHtml(formatMMK(totals.netTotal))} (${escapeHtml(formatLakhs(totals.netTotal, lang))})</span>
      </div>
    </div>
  </div>

  <div class="sigs">
    <div class="sig-line">${escapeHtml(t.staffNameLabel)}: ${escapeHtml(form.staffName || "-")}</div>
    <div class="sig-line">${lang === "my" ? "စစ်ဆေးအတည်ပြုသူ (Supervisor / Manager)" : "Verified By (Supervisor / Manager)"}</div>
  </div>
</body>
</html>`;
}

export function printClaimReport(params: {
  lang: Language;
  form: ClaimFormState;
  assessment: ClaimAssessment;
  totals: PrintableReportTotals;
}): void {
  const html = buildPrintableReportHtml(params);

  try {
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.setAttribute("aria-hidden", "true");
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      document.body.removeChild(iframe);
      window.print();
      return;
    }

    doc.open();
    doc.write(html);
    doc.close();

    const trigger = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        window.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        }, 1500);
      }
    };

    const fontsReady = (doc as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready;
    if (fontsReady) {
      fontsReady.then(() => setTimeout(trigger, 150)).catch(() => setTimeout(trigger, 250));
    } else {
      setTimeout(trigger, 300);
    }
  } catch {
    window.print();
  }
}

export function downloadClaimReportHtml(params: {
  lang: Language;
  form: ClaimFormState;
  assessment: ClaimAssessment;
  totals: PrintableReportTotals;
}): void {
  const html = buildPrintableReportHtml(params);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeRef = (params.form.claimRef || "FNIG-Claim").replace(/[^a-zA-Z0-9_-]/g, "_");
  a.href = url;
  a.download = `${safeRef}-Estimate-Report.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
