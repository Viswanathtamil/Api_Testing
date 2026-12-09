// src/utils/downloadReport.js
// Export API status results as CSV, Excel (.xlsx), JSON or PDF.
// CSV and JSON need no packages. Excel needs "xlsx"; PDF needs "jspdf" + "jspdf-autotable"
// (they are loaded only when the user clicks, so the app stays light).

const COLUMNS = ["Method", "Path", "Status", "Time (ms)", "Result"];

// Turn one result row into a flat record.
// If your row keys are different, change ONLY this function.
function normalize(r) {
  const time = r.time ?? r.ms ?? r.duration ?? r.elapsed ?? "";
  return {
    Method: String(r.method ?? "").toUpperCase(),
    Path: r.path ?? r.url ?? "",
    // "||" (not "??") so an empty string "" also becomes "-"
    Status: r.status || r.statusCode || "-",
    "Time (ms)": typeof time === "string" ? time.replace(/\s*ms$/i, "") : time,
    Result: r.result ?? r.label ?? r.category ?? r.message ?? "",
  };
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toCsv(records) {
  const esc = (v) => {
    const s = String(v ?? "");
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [COLUMNS.map(esc).join(",")];
  records.forEach((r) => lines.push(COLUMNS.map((c) => esc(r[c])).join(",")));
  return lines.join("\r\n");
}

export const FORMATS = [
  { id: "csv", label: "CSV (.csv)" },
  { id: "xlsx", label: "Excel (.xlsx)" },
  { id: "json", label: "JSON (.json)" },
  { id: "pdf", label: "PDF (.pdf)" },
];

export async function downloadReport(format, rows, baseName = "api-status-report") {
  const records = (rows || []).map(normalize);
  const file = `${baseName}_${stamp()}`;

  if (format === "csv") {
    // BOM so Excel opens UTF-8 correctly
    saveBlob(new Blob(["\ufeff" + toCsv(records)], { type: "text/csv;charset=utf-8" }), `${file}.csv`);
    return;
  }

  if (format === "json") {
    // Same layout as the PDF: title, "Generated" line, total, then the 5-column table
    const payload = {
      title: "API Status Report",
      generated: new Date().toLocaleString(),
      total: records.length,
      columns: COLUMNS,
      results: records.map((r) =>
        Object.fromEntries(COLUMNS.map((c) => [c, String(r[c] ?? "")]))
      ),
    };
    saveBlob(
      new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
      `${file}.json`
    );
    return;
  }

  if (format === "xlsx") {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.json_to_sheet(records, { header: COLUMNS });
    ws["!cols"] = [{ wch: 10 }, { wch: 60 }, { wch: 10 }, { wch: 12 }, { wch: 20 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "API Status");
    XLSX.writeFile(wb, `${file}.xlsx`);
    return;
  }

  if (format === "pdf") {
    const { jsPDF } = await import("jspdf");
    const autoTable = (await import("jspdf-autotable")).default;
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });

    doc.setFontSize(16);
    doc.text("API Status Report", 40, 40);
    doc.setFontSize(10);
    doc.setTextColor(110);
    doc.text(`Generated: ${new Date().toLocaleString()}   |   Total: ${records.length}`, 40, 58);

    autoTable(doc, {
      startY: 74,
      head: [COLUMNS],
      body: records.map((r) => COLUMNS.map((c) => String(r[c] ?? ""))),
      styles: { fontSize: 9, cellPadding: 5 },
      headStyles: { fillColor: [11, 27, 51] },
      columnStyles: { 1: { cellWidth: 330 } },
      margin: { left: 40, right: 40 },
    });

    doc.save(`${file}.pdf`);
    return;
  }

  throw new Error("Unknown format: " + format);
}