import React, { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  FileWarning,
  History,
  Play,
  RotateCcw,
  Trash2,
  UploadCloud,
  XCircle,
} from "lucide-react";
import { useProcurement } from "../../context/ProcurementContext";
import {
  CanonicalColumnKey,
  ColumnMappingEntry,
  DatasetCategory,
  UploadedDatasetRecord,
} from "../../types/procurement";
import {
  buildColumnMappings,
  CANONICAL_COLUMN_LABELS,
  processUploadedRecords,
  readUploadedTabularFile,
  SAMPLE_SUPPLIERS_CSV,
  SAMPLE_TRANSACTIONS_CSV,
} from "../../utils/datasetParser";
import { formatDateTime, formatNumber } from "../../utils/formatters";

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function downloadRawCsv(filename: string, content: string): void {
  const blob = new Blob(["\uFEFF" + content], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const ALL_CANONICAL_KEYS = Object.keys(
  CANONICAL_COLUMN_LABELS
) as CanonicalColumnKey[];

export const DataUploadCenterView: React.FC = () => {
  const {
    activeDatasetId,
    activeDataset,
    uploadHistory,
    activateDataset,
    registerUploadedDataset,
    registerFailedUpload,
    remapUploadedDataset,
    deleteUploadedDataset,
    navigateTo,
  } = useProcurement();

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [preferredCategory, setPreferredCategory] = useState<
    "auto" | DatasetCategory
  >("auto");

  // Draft dataset staged for review before/after activation
  const [stagedRecord, setStagedRecord] =
    useState<UploadedDatasetRecord | null>(() => activeDataset.record);
  const [rowFilter, setRowFilter] = useState<"ALL" | "ISSUES" | "VALID">("ALL");
  const [activeTab, setActiveTab] = useState<"upload" | "history">("upload");

  const inspectedRecord = useMemo(() => {
    if (stagedRecord) {
      const updated = uploadHistory.find((u) => u.id === stagedRecord.id);
      return updated ?? stagedRecord;
    }
    return activeDataset.record;
  }, [stagedRecord, uploadHistory, activeDataset.record]);

  const filteredPreviewRows = useMemo(() => {
    if (!inspectedRecord) return [];
    return inspectedRecord.previewRows.filter((row) => {
      if (rowFilter === "ISSUES") return row.status !== "valid";
      if (rowFilter === "VALID") return row.status === "valid";
      return true;
    });
  }, [inspectedRecord, rowFilter]);

  const handleFile = async (file: File) => {
    setUploadError(null);
    setUploadSuccess(null);
    setIsProcessing(true);
    setUploadProgress(18);

    const ext = file.name.toLowerCase().split(".").pop() ?? "";
    const fileType: "csv" | "xlsx" | "xls" | "unknown" =
      ext === "csv" || ext === "tsv" || ext === "txt"
        ? "csv"
        : ext === "xlsx"
        ? "xlsx"
        : ext === "xls"
        ? "xls"
        : "unknown";

    try {
      setUploadProgress(45);
      const parsed = await readUploadedTabularFile(file);
      setUploadProgress(75);

      const mappings = buildColumnMappings(parsed.headers, parsed.rawRows);
      const processed = processUploadedRecords({
        fileName: file.name,
        fileSizeBytes: file.size,
        fileType: parsed.fileType,
        headers: parsed.headers,
        rawRows: parsed.rawRows,
        columnMappings: mappings,
        datasetCategory:
          preferredCategory === "auto" ? undefined : preferredCategory,
      });

      setUploadProgress(100);
      registerUploadedDataset(processed, true);
      setStagedRecord(processed);
      setRowFilter("ALL");
      setUploadSuccess(
        `Processed "${file.name}" (${formatBytes(file.size)}): ${processed.totalRecords} record(s) parsed — ${processed.validRecords} valid, ${processed.flaggedRecords} flagged/warnings. Dataset is now active across the workspace.`
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Unable to parse uploaded file. Please verify format and contents.";
      setUploadError(message);
      setUploadProgress(0);
      registerFailedUpload({
        fileName: file.name,
        fileSizeBytes: file.size,
        fileType,
        errorMessage: message,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleColumnRemap = (
    sourceColumn: string,
    newTarget: CanonicalColumnKey | ""
  ) => {
    if (!inspectedRecord) return;
    const updatedMappings: ColumnMappingEntry[] =
      inspectedRecord.columnMappings.map((m) => {
        if (m.sourceColumn === sourceColumn) {
          return {
            ...m,
            recognizedAs: newTarget === "" ? null : newTarget,
            confidence: newTarget === "" ? "unmapped" : "manual",
          };
        }
        // Clear duplicate mapping on another column if user reassigned target
        if (newTarget !== "" && m.recognizedAs === newTarget) {
          return {
            ...m,
            recognizedAs: null,
            confidence: "unmapped",
          };
        }
        return m;
      });

    const result = remapUploadedDataset(inspectedRecord.id, updatedMappings);
    if (!result.ok) {
      setUploadError(result.error ?? "Failed to update column mapping.");
    } else {
      setUploadError(null);
      setUploadSuccess(
        `Updated column mapping for "${inspectedRecord.fileName}" and re-validated all ${inspectedRecord.totalRecords} records.`
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Dataset Context & Tab Switcher */}
      <section className="bg-white rounded-xl border border-[#CEDBE5] shadow-sm p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#345875]/12 flex items-center justify-center shrink-0">
            <Database className="w-5 h-5 text-[#345875]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[16px] font-semibold text-[#172D46]">
                Active Dataset:{" "}
                <span className="text-[#345875]">{activeDataset.label}</span>
              </h2>
            </div>
            <p className="text-[12.5px] text-[#5B6F82] mt-0.5">
              {activeDataset.isDemo
                ? "Using built-in 47-record sample procurement suite. Upload your own CSV or Excel (.xlsx) file below to analyze custom datasets."
                : `Live uploaded ${activeDataset.record?.datasetCategory ?? "procurement"} dataset · ${activeDataset.record?.totalRecords ?? 0} records · Uploaded ${formatDateTime(activeDataset.record?.uploadedAt ?? "")}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {!activeDataset.isDemo && (
            <button
              type="button"
              onClick={() => activateDataset("demo")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[12.5px] font-medium text-[#172D46] bg-[#EAF0F4] border border-[#C2D2DF] hover:bg-[#D4E0E8] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#345875]" />
              <span>Switch to Demo Data</span>
            </button>
          )}
          <div
            role="tablist"
            aria-label="Data Upload Center sections"
            className="inline-flex p-1 bg-[#EAF0F4] rounded-lg border border-[#C2D2DF]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "upload"}
              onClick={() => setActiveTab("upload")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12.5px] font-medium transition-colors cursor-pointer ${
                activeTab === "upload"
                  ? "bg-[#345875] text-white shadow-xs"
                  : "text-[#5B6F82] hover:text-[#172D46]"
              }`}
            >
              <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Upload & Validate</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "history"}
              onClick={() => setActiveTab("history")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12.5px] font-medium transition-colors cursor-pointer ${
                activeTab === "history"
                  ? "bg-[#345875] text-white shadow-xs"
                  : "text-[#5B6F82] hover:text-[#172D46]"
              }`}
            >
              <History className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Upload History ({uploadHistory.length})</span>
            </button>
          </div>
        </div>
      </section>

      {activeTab === "upload" ? (
        <>
          {/* Upload Dropzone & Template Downloads */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 bg-white rounded-xl border border-[#CEDBE5] shadow-sm p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-[15.5px] font-semibold text-[#172D46]">
                    Upload Procurement, Supplier, or Invoice Dataset
                  </h3>
                  <p className="text-[12.5px] text-[#5B6F82]">
                    Supports CSV (.csv) and Excel (.xlsx, text/XML .xls) up to 15 MB
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="dataset-category-select"
                    className="text-[12px] text-[#5B6F82] whitespace-nowrap"
                  >
                    Dataset Type:
                  </label>
                  <select
                    id="dataset-category-select"
                    value={preferredCategory}
                    onChange={(e) =>
                      setPreferredCategory(
                        e.target.value as "auto" | DatasetCategory
                      )
                    }
                    className="px-2.5 py-1.5 text-[12.5px] bg-[#EAF0F4] border border-[#C2D2DF] rounded-lg text-[#172D46] focus:outline-none focus:border-[#345875]"
                  >
                    <option value="auto">Auto-Detect Columns</option>
                    <option value="procurement">Procurement (PO / Inv / GRN)</option>
                    <option value="transaction">Transaction Ledger</option>
                    <option value="invoice">Invoice Audit Dataset</option>
                    <option value="supplier">Supplier Master Roster</option>
                  </select>
                </div>
              </div>

              {/* Drag and Drop Box */}
              <div
                role="region"
                aria-label="Spreadsheet file upload dropzone"
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) {
                    void handleFile(dropped);
                  }
                }}
                className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
                  isDragging
                    ? "border-[#345875] bg-[#EAF0F4]"
                    : "border-[#B9CBD8] bg-[#F5F8FA] hover:border-[#345875]/70"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.xls,.tsv,.txt"
                  aria-label="Select CSV or Excel procurement dataset file"
                  className="hidden"
                  onChange={(e) => {
                    const selected = e.target.files?.[0];
                    if (selected) {
                      void handleFile(selected);
                      e.target.value = "";
                    }
                  }}
                />
                <div className="w-11 h-11 rounded-full bg-[#345875]/12 flex items-center justify-center mx-auto mb-3">
                  <UploadCloud className="w-5.5 h-5.5 text-[#345875]" aria-hidden="true" />
                </div>
                <p className="text-[14px] font-semibold text-[#172D46]">
                  Drag and drop your CSV or Excel file here
                </p>
                <p className="text-[12.5px] text-[#5B6F82] mt-1">
                  Columns for Supplier ID, Supplier Name, PO, Invoice, GRN, Quantity, Unit Price, Date, and Payment Status are mapped automatically.
                </p>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium text-white bg-[#345875] hover:bg-[#294760] disabled:opacity-50 shadow-xs transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                  <span>{isProcessing ? "Processing File..." : "Browse Files"}</span>
                </button>
              </div>

              {/* Upload Progress */}
              {isProcessing && (
                <div role="status" aria-live="polite" className="space-y-1.5">
                  <div className="flex items-center justify-between text-[12px] text-[#5B6F82]">
                    <span>Parsing and validating dataset records...</span>
                    <span className="font-mono tabular-nums">{uploadProgress}%</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={uploadProgress}
                    className="w-full h-2 bg-[#E6EDF2] rounded-full overflow-hidden"
                  >
                    <div
                      className="h-full bg-[#397F78] transition-all duration-200"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Success / Error Feedback */}
              {uploadSuccess && (
                <div
                  role="status"
                  aria-live="polite"
                  className="p-3.5 rounded-lg bg-[#397F78]/12 border border-[#397F78]/35 flex items-start gap-2.5 text-[13px] text-[#172D46]"
                >
                  <CheckCircle2 className="w-4.5 h-4.5 text-[#397F78] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="flex-1">
                    <p className="font-medium text-[#2A635D]">{uploadSuccess}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => navigateTo("dashboard")}
                        className="text-[12px] font-semibold text-[#345875] hover:underline cursor-pointer"
                      >
                        View Live Dashboard →
                      </button>
                      <button
                        type="button"
                        onClick={() => navigateTo("suppliers")}
                        className="text-[12px] font-semibold text-[#345875] hover:underline cursor-pointer"
                      >
                        Inspect Supplier Risk →
                      </button>
                      <button
                        type="button"
                        onClick={() => navigateTo("copilot")}
                        className="text-[12px] font-semibold text-[#345875] hover:underline cursor-pointer"
                      >
                        View AI Recommendations →
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {uploadError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg bg-[#B9656D]/12 border border-[#B9656D]/40 flex items-start gap-2.5 text-[13px] text-[#964950]"
                >
                  <XCircle className="w-4.5 h-4.5 text-[#B9656D] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Upload Validation Error</p>
                    <p className="mt-0.5 text-[#172D46]">{uploadError}</p>
                  </div>
                </div>
              )}
            </div>

            {/* Right Sidebar: Sample Templates & Quick Dataset Selector */}
            <div className="lg:col-span-4 space-y-5">
              <div className="bg-white rounded-xl border border-[#CEDBE5] shadow-sm p-5 space-y-3">
                <h3 className="text-[15px] font-semibold text-[#172D46]">
                  Sample CSV Templates
                </h3>
                <p className="text-[12.5px] text-[#5B6F82]">
                  Download formatted templates to test multi-supplier 3-way matching or supplier roster risk evaluation.
                </p>
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      downloadRawCsv(
                        "procureproof-sample-transactions.csv",
                        SAMPLE_TRANSACTIONS_CSV
                      )
                    }
                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-[12.5px] font-medium text-[#172D46] bg-[#EAF0F4] border border-[#C2D2DF] hover:bg-[#D4E0E8] transition-colors cursor-pointer"
                  >
                    <span>3-Way Transaction Audit CSV (8 rows)</span>
                    <Download className="w-4 h-4 text-[#345875]" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadRawCsv(
                        "procureproof-sample-suppliers.csv",
                        SAMPLE_SUPPLIERS_CSV
                      )
                    }
                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-[12.5px] font-medium text-[#172D46] bg-[#EAF0F4] border border-[#C2D2DF] hover:bg-[#D4E0E8] transition-colors cursor-pointer"
                  >
                    <span>Supplier Master Roster CSV (4 suppliers)</span>
                    <Download className="w-4 h-4 text-[#345875]" />
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-[#CEDBE5] shadow-sm p-5 space-y-3">
                <h3 className="text-[15px] font-semibold text-[#172D46]">
                  Available Datasets ({uploadHistory.filter((u) => u.processingStatus !== "Failed").length + 1})
                </h3>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => {
                      activateDataset("demo");
                      setStagedRecord(null);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                      activeDatasetId === "demo"
                        ? "bg-[#345875] text-white border-[#345875]"
                        : "bg-[#F5F8FA] text-[#172D46] border-[#CEDBE5] hover:bg-[#EAF0F4]"
                    }`}
                  >
                    <div className="text-[13px] font-semibold">
                      DEMO DATA (Built-in Suite)
                    </div>
                    <div
                      className={`text-[11.5px] ${
                        activeDatasetId === "demo" ? "text-[#D4E0E8]" : "text-[#5B6F82]"
                      }`}
                    >
                      3 Suppliers · 47 Transactions · Pre-Payment Audit
                    </div>
                  </button>

                  {uploadHistory
                    .filter((u) => u.processingStatus !== "Failed")
                    .map((item) => {
                      const isActive = activeDatasetId === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            activateDataset(item.id);
                            setStagedRecord(item);
                          }}
                          className={`w-full text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                            isActive
                              ? "bg-[#345875] text-white border-[#345875]"
                              : "bg-[#F5F8FA] text-[#172D46] border-[#CEDBE5] hover:bg-[#EAF0F4]"
                          }`}
                        >
                          <div className="text-[13px] font-semibold truncate">
                            {item.fileName}
                          </div>
                          <div
                            className={`text-[11.5px] ${
                              isActive ? "text-[#D4E0E8]" : "text-[#5B6F82]"
                            }`}
                          >
                            {item.datasetCategory} · {item.totalRecords} rows ·{" "}
                            {item.flaggedRecords} flagged
                          </div>
                        </button>
                      );
                    })}
                </div>
              </div>
            </div>
          </section>

          {/* Validation Summary, Column Recognition & Pre-Analysis Record Review */}
          {inspectedRecord && inspectedRecord.processingStatus !== "Failed" && (
            <div className="space-y-6">
              {/* Validation Summary Metrics */}
              <section className="bg-white rounded-xl border border-[#CEDBE5] shadow-sm p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#ECF2F7]">
                  <div>
                    <h3 className="text-[16px] font-semibold text-[#172D46]">
                      Validation Summary: {inspectedRecord.fileName}
                    </h3>
                    <p className="text-[12.5px] text-[#5B6F82]">
                      {formatBytes(inspectedRecord.fileSizeBytes)} ·{" "}
                      {inspectedRecord.fileType.toUpperCase()} · Detected Category:{" "}
                      <span className="font-semibold text-[#172D46] capitalize">
                        {inspectedRecord.datasetCategory}
                      </span>{" "}
                      · Zero records silently modified or deleted
                    </p>
                  </div>
                  {activeDatasetId !== inspectedRecord.id ? (
                    <button
                      type="button"
                      onClick={() => activateDataset(inspectedRecord.id)}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium text-white bg-[#397F78] hover:bg-[#2D6862] shadow-xs transition-colors cursor-pointer"
                    >
                      <Play className="w-4 h-4" />
                      <span>Analyze This Dataset Across App</span>
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#2A635D]">
                      <CheckCircle2 className="w-4 h-4 text-[#397F78]" />
                      <span>Active Across All 8 Modules</span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                  <div>
                    <div className="text-[11.5px] text-[#5B6F82]">Uploaded Rows</div>
                    <div className="text-[20px] font-semibold text-[#172D46] tabular-nums">
                      {formatNumber(inspectedRecord.validationSummary.totalRows)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-[#5B6F82]">Valid Rows</div>
                    <div className="text-[20px] font-semibold text-[#2A635D] tabular-nums">
                      {formatNumber(inspectedRecord.validationSummary.validRows)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-[#5B6F82]">Warnings / Flagged</div>
                    <div className="text-[20px] font-semibold text-[#964950] tabular-nums">
                      {formatNumber(
                        inspectedRecord.validationSummary.warningRows +
                          inspectedRecord.validationSummary.flaggedRows
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-[#5B6F82]">Missing Fields</div>
                    <div className="text-[20px] font-semibold text-[#8C6A34] tabular-nums">
                      {formatNumber(
                        inspectedRecord.validationSummary.missingFieldCount
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-[#5B6F82]">Duplicate Records</div>
                    <div className="text-[20px] font-semibold text-[#964950] tabular-nums">
                      {formatNumber(
                        inspectedRecord.validationSummary.duplicateCount
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-[#5B6F82]">Invalid / Inconsistent</div>
                    <div className="text-[20px] font-semibold text-[#964950] tabular-nums">
                      {formatNumber(
                        inspectedRecord.validationSummary.invalidEntryCount +
                          inspectedRecord.validationSummary.inconsistentEntryCount
                      )}
                    </div>
                  </div>
                </div>
              </section>

              {/* Column Recognition & Manual Remapping */}
              <section className="bg-white rounded-xl border border-[#CEDBE5] shadow-sm overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E3ECF3]">
                  <h3 className="text-[15.5px] font-semibold text-[#172D46]">
                    Column Recognition & Schema Mapping (
                    {inspectedRecord.validationSummary.recognizedColumns.length}{" "}
                    Recognized ·{" "}
                    {inspectedRecord.validationSummary.unmappedColumns.length}{" "}
                    Unmapped)
                  </h3>
                  <p className="text-[12.5px] text-[#5B6F82]">
                    Verify auto-detected fields or adjust any mapping to immediately re-validate and recalculate risk metrics.
                  </p>
                </div>

                <div className="overflow-x-auto max-h-72 overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 bg-[#EAF0F4] border-b border-[#DCE6EE] text-[11.5px] font-semibold text-[#5B6F82]">
                      <tr>
                        <th className="py-2.5 px-4">Uploaded Column</th>
                        <th className="py-2.5 px-4">Sample Values</th>
                        <th className="py-2.5 px-4">Recognition</th>
                        <th className="py-2.5 px-4">Mapped Field</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF2F7] text-[12.5px]">
                      {inspectedRecord.columnMappings.map((col) => (
                        <tr key={col.sourceColumn} className="hover:bg-[#F5F8FA]">
                          <td className="py-2.5 px-4 font-mono font-medium text-[#172D46]">
                            {col.sourceColumn}
                          </td>
                          <td className="py-2.5 px-4 text-[#5B6F82] max-w-[260px] truncate">
                            {col.sampleValues.join(" · ") || "—"}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            {col.recognizedAs ? (
                              <span className="text-[#2A635D] font-semibold capitalize">
                                {col.confidence}
                              </span>
                            ) : (
                              <span className="text-[#8C6A34]">Unmapped</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4">
                            <select
                              aria-label={`Map column ${col.sourceColumn}`}
                              value={col.recognizedAs ?? ""}
                              onChange={(e) =>
                                handleColumnRemap(
                                  col.sourceColumn,
                                  e.target.value as CanonicalColumnKey | ""
                                )
                              }
                              className="px-2.5 py-1 text-[12.5px] bg-[#EAF0F4] border border-[#C2D2DF] rounded-md text-[#172D46] focus:outline-none focus:border-[#345875]"
                            >
                              <option value="">— Ignore / Unmapped —</option>
                              {ALL_CANONICAL_KEYS.map((key) => (
                                <option key={key} value={key}>
                                  {CANONICAL_COLUMN_LABELS[key]}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Record-Level Validation Review & Raw Data Preview */}
              <section className="bg-white rounded-xl border border-[#CEDBE5] shadow-sm overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E3ECF3] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-[15.5px] font-semibold text-[#172D46]">
                      Record Review & Validation Preview (
                      {filteredPreviewRows.length} of{" "}
                      {inspectedRecord.previewRows.length} rows)
                    </h3>
                    <p className="text-[12.5px] text-[#5B6F82]">
                      Inspect raw uploaded values alongside detected missing fields, duplicates, and arithmetic/date warnings.
                    </p>
                  </div>
                  <div className="inline-flex p-1 bg-[#EAF0F4] rounded-lg border border-[#C2D2DF] text-[12px]">
                    {(["ALL", "ISSUES", "VALID"] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setRowFilter(f)}
                        className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                          rowFilter === f
                            ? "bg-[#345875] text-white"
                            : "text-[#5B6F82] hover:text-[#172D46]"
                        }`}
                      >
                        {f === "ALL"
                          ? "All Rows"
                          : f === "ISSUES"
                          ? "Flagged & Warnings"
                          : "Valid Only"}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto max-h-96 overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 bg-[#EAF0F4] border-b border-[#DCE6EE] text-[11.5px] font-semibold text-[#5B6F82]">
                      <tr>
                        <th className="py-2.5 px-3">Row</th>
                        <th className="py-2.5 px-3">Validation</th>
                        {inspectedRecord.headers.slice(0, 7).map((h) => (
                          <th key={h} className="py-2.5 px-3 whitespace-nowrap">
                            {h}
                          </th>
                        ))}
                        <th className="py-2.5 px-3">Validation Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF2F7] text-[12px]">
                      {filteredPreviewRows.slice(0, 100).map((row) => (
                        <tr key={row.rowNumber} className="hover:bg-[#F5F8FA]">
                          <td className="py-2.5 px-3 font-mono text-[#5B6F82]">
                            #{row.rowNumber}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {row.status === "valid" ? (
                              <span className="inline-flex items-center gap-1 text-[#2A635D] font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#397F78]" />
                                Valid
                              </span>
                            ) : row.status === "warning" ? (
                              <span className="inline-flex items-center gap-1 text-[#8C6A34] font-semibold">
                                <AlertTriangle className="w-3.5 h-3.5 text-[#C39A59]" />
                                Warning
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[#964950] font-semibold">
                                <FileWarning className="w-3.5 h-3.5 text-[#B9656D]" />
                                Flagged
                              </span>
                            )}
                          </td>
                          {inspectedRecord.headers.slice(0, 7).map((h) => (
                            <td
                              key={h}
                              className="py-2.5 px-3 text-[#172D46] max-w-[160px] truncate"
                            >
                              {row.raw[h] || (
                                <span className="text-[#964950] italic">blank</span>
                              )}
                            </td>
                          ))}
                          <td className="py-2.5 px-3 text-[#5B6F82] min-w-[220px]">
                            {row.issues.length === 0
                              ? "Passed schema and value validation"
                              : row.issues.map((i) => i.message).join(" · ")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </>
      ) : (
        /* Data History & Audit Trail Tab */
        <section className="bg-white rounded-xl border border-[#CEDBE5] shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E3ECF3] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-[16px] font-semibold text-[#172D46]">
                Data Processing History & Audit Trail ({uploadHistory.length} Uploads)
              </h3>
              <p className="text-[12.5px] text-[#5B6F82]">
                Complete immutable log of uploaded datasets, validation counts, processing statuses, and error records.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("upload")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[12.5px] font-medium text-white bg-[#345875] hover:bg-[#294760] cursor-pointer"
            >
              <UploadCloud className="w-4 h-4" />
              <span>Upload New File</span>
            </button>
          </div>

          {uploadHistory.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <History className="w-8 h-8 text-[#5B6F82] mx-auto" />
              <p className="text-[14px] font-medium text-[#172D46]">
                No uploaded dataset runs recorded yet
              </p>
              <p className="text-[12.5px] text-[#5B6F82]">
                Upload a CSV or Excel workbook in the Upload & Validate tab to begin tracking dataset audit history.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#DCE6EE] bg-[#EAF0F4] text-[11.5px] font-semibold text-[#5B6F82]">
                    <th className="py-2.5 px-4">Dataset ID / File Name</th>
                    <th className="py-2.5 px-4">Uploaded At</th>
                    <th className="py-2.5 px-4">Category</th>
                    <th className="py-2.5 px-4 text-right">Records</th>
                    <th className="py-2.5 px-4 text-right">Valid</th>
                    <th className="py-2.5 px-4 text-right">Flagged</th>
                    <th className="py-2.5 px-4">Processing Status</th>
                    <th className="py-2.5 px-4">Analysis Status</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF2F7] text-[12.5px]">
                  {uploadHistory.map((item) => (
                    <tr key={item.id} className="hover:bg-[#F5F8FA]">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#172D46]">
                          {item.fileName}
                        </div>
                        <div className="text-[11px] font-mono text-[#5B6F82]">
                          {item.id} · {formatBytes(item.fileSizeBytes)}
                        </div>
                        {item.errorMessage && (
                          <div className="text-[11.5px] text-[#964950] mt-1">
                            Error: {item.errorMessage}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-[#5B6F82]">
                        {formatDateTime(item.uploadedAt)}
                      </td>
                      <td className="py-3 px-4 capitalize text-[#172D46]">
                        {item.datasetCategory}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#172D46]">
                        {formatNumber(item.totalRecords)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#2A635D]">
                        {formatNumber(item.validRecords)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#964950]">
                        {formatNumber(item.flaggedRecords)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {item.processingStatus === "Completed" ? (
                          <span className="inline-flex items-center gap-1 text-[#2A635D] font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#397F78]" />
                            Completed
                          </span>
                        ) : item.processingStatus === "Completed with Warnings" ? (
                          <span className="inline-flex items-center gap-1 text-[#8C6A34] font-medium">
                            <AlertTriangle className="w-3.5 h-3.5 text-[#C39A59]" />
                            With Warnings
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#964950] font-medium">
                            <XCircle className="w-3.5 h-3.5 text-[#B9656D]" />
                            Failed
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-medium text-[#172D46]">
                        {activeDatasetId === item.id ? (
                          <span className="text-[#2A635D] font-semibold">
                            Active in Dashboard
                          </span>
                        ) : (
                          item.analysisStatus
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        {item.processingStatus !== "Failed" && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                activateDataset(item.id);
                                setStagedRecord(item);
                                setActiveTab("upload");
                              }}
                              className="text-[#345875] hover:underline font-semibold cursor-pointer"
                            >
                              {activeDatasetId === item.id ? "Inspect" : "Activate"}
                            </button>
                            <span className="text-[#BDCEDB]">|</span>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (stagedRecord?.id === item.id) {
                              setStagedRecord(null);
                            }
                            deleteUploadedDataset(item.id);
                          }}
                          aria-label={`Delete ${item.fileName}`}
                          className="inline-flex items-center text-[#964950] hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
