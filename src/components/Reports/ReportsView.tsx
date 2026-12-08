import React, { useMemo } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { useProcurement } from "../../context/ProcurementContext";
import {
  downloadCsvFile,
  formatDateShort,
  formatINR,
  formatNumber,
  formatPercent,
} from "../../utils/formatters";
import { StatusLabel } from "../Common/StatusIndicator";

export const ReportsView: React.FC = () => {
  const {
    activeDataset,
    activeValidationSummary,
    uploadHistory,
    transactions,
    supplierRiskDna,
    portfolioSnapshot,
  } = useProcurement();

  const datasetLabel = activeDataset.isDemo ? "DEMO DATA" : activeDataset.label;
  const datasetSlug = activeDataset.isDemo
    ? "demo"
    : activeDataset.label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 32) || "uploaded";

  const flaggedTransactions = useMemo(
    () =>
      transactions
        .filter((t) => t.analysis.isFlagged)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [transactions]
  );

  const totalPoValue = useMemo(
    () => transactions.reduce((sum, t) => sum + t.analysis.poAmount, 0),
    [transactions]
  );

  const totalInvoicedValue = useMemo(
    () => transactions.reduce((sum, t) => sum + t.analysis.invoicedAmount, 0),
    [transactions]
  );

  const exportTransactionSummaryCsv = () => {
    const rows: Array<Array<string | number>> = [
      [`ProcureProof AI — Transaction Summary Report (${datasetLabel})`],
      [
        "Transaction ID",
        "Date",
        "Supplier",
        "Department",
        "PO Number",
        "Invoice Number",
        "GRN Number",
        "PO Amount (INR)",
        "Invoiced Amount (INR)",
        "Benchmark Payable (INR)",
        "Active Potential Exposure (INR)",
        "Confirmed Loss (INR)",
        "Payment Status",
        "Status",
      ],
      ...transactions.map((t) => [
        t.id,
        t.date,
        t.supplier.name,
        t.department,
        t.po?.number ?? "MISSING",
        t.invoice?.number ?? "MISSING",
        t.grn?.number ?? "MISSING",
        t.analysis.poAmount,
        t.analysis.invoicedAmount,
        t.analysis.expectedPayableAtPoPrice,
        t.activeExposure,
        t.confirmedLoss,
        t.paymentStatus ?? "—",
        t.resolutionStatus,
      ]),
    ];
    downloadCsvFile(`procureproof-transaction-summary-${datasetSlug}.csv`, rows);
  };

  const exportSupplierDiscrepancyCsv = () => {
    const rows: Array<Array<string | number>> = [
      [`ProcureProof AI — Supplier Risk & Discrepancy Report (${datasetLabel})`],
      [
        "Supplier Code",
        "Supplier Name",
        "City",
        "Risk Score (/100)",
        "Risk Category",
        "Total Spend (INR)",
        "Spend Concentration (%)",
        "Total Transactions",
        "Matched Transactions",
        "Flagged Transactions",
        "Open Exceptions",
        "Discrepancy Rate (%)",
        "Recurring Patterns",
        "Potential Exposure (INR)",
        "Confirmed Loss (INR)",
        "Review Priority",
      ],
      ...supplierRiskDna.map((s) => [
        s.supplier.code,
        s.supplier.name,
        s.supplier.city,
        s.riskScore,
        s.riskCategory,
        s.totalSpend,
        s.concentrationSharePercent.toFixed(1),
        s.totalTransactions,
        s.matchedTransactions,
        s.flaggedTransactions,
        s.openFlaggedTransactions,
        s.discrepancyRate.toFixed(1),
        s.recurringPatterns.map((p) => `${p.label} (${p.count})`).join("; ") ||
          "None",
        s.potentialExposure,
        s.confirmedLoss,
        s.reviewPriority,
      ]),
    ];
    downloadCsvFile(`procureproof-supplier-risk-${datasetSlug}.csv`, rows);
  };

  const exportFinancialExposureCsv = () => {
    const rows: Array<Array<string | number>> = [
      [`ProcureProof AI — Financial Exposure Report (${datasetLabel})`],
      ["Metric", "Amount (INR)", "Classification"],
      [
        "Potential Overbilling (Qty & Price Variances)",
        portfolioSnapshot.overbillingExposure,
        "Pre-Payment Potential Exposure",
      ],
      [
        "Duplicate Invoice Amounts",
        portfolioSnapshot.duplicateInvoiceExposure,
        "Pre-Payment Potential Exposure",
      ],
      [
        "Disputed / Unverified Documentation Amounts",
        portfolioSnapshot.disputedUnverifiedExposure,
        "Pre-Payment Potential Exposure",
      ],
      [
        "Total Active Potential Financial Exposure",
        portfolioSnapshot.totalPotentialExposure,
        "Total Pre-Payment Exposure (No Double-Counting)",
      ],
      [
        "Confirmed Financial Loss",
        portfolioSnapshot.confirmedLoss,
        "Confirmed Loss",
      ],
      [
        "Prevented Exposure (Resolved Cases)",
        portfolioSnapshot.preventedExposure,
        "Avoided Leakage",
      ],
      [],
      [
        "Supplier",
        "Active Potential Exposure (INR)",
        "Confirmed Financial Loss (INR)",
      ],
      ...supplierRiskDna.map((s) => [
        s.supplier.name,
        s.potentialExposure,
        s.confirmedLoss,
      ]),
    ];
    downloadCsvFile(`procureproof-financial-exposure-${datasetSlug}.csv`, rows);
  };

  const exportFlaggedTransactionsCsv = () => {
    const rows: Array<Array<string | number>> = [
      [`ProcureProof AI — Flagged Transaction Report (${datasetLabel})`],
      [
        "Transaction ID",
        "Date",
        "Supplier",
        "PO Number",
        "Invoice Number",
        "GRN Number",
        "Discrepancies",
        "Calculation Evidence",
        "Potential Exposure (INR)",
        "Resolution Status",
        "Resolution Outcome",
      ],
      ...flaggedTransactions.map((t) => [
        t.id,
        t.date,
        t.supplier.name,
        t.po?.number ?? "MISSING",
        t.invoice?.number ?? "MISSING",
        t.grn?.number ?? "MISSING",
        t.analysis.discrepancies.map((d) => d.label).join(" + "),
        t.analysis.discrepancies.map((d) => d.formula).join(" | "),
        t.activeExposure,
        t.resolutionStatus,
        t.resolution?.outcome ?? "Pending Review",
      ]),
    ];
    downloadCsvFile(`procureproof-flagged-transactions-${datasetSlug}.csv`, rows);
  };

  const exportUploadAuditTrailCsv = () => {
    const rows: Array<Array<string | number>> = [
      [`ProcureProof AI — Dataset Upload Audit & Validation Trail`],
      [
        "Dataset ID",
        "File Name",
        "Type",
        "Uploaded At",
        "Total Rows",
        "Valid Rows",
        "Flagged/Warning Rows",
        "Processing Status",
        "Analysis Status",
        "Error Details",
      ],
      ...uploadHistory.map((u) => [
        u.id,
        u.fileName,
        u.fileType.toUpperCase(),
        u.uploadedAt,
        u.validationSummary.totalRows,
        u.validationSummary.validRows,
        u.validationSummary.flaggedRows + u.validationSummary.warningRows,
        u.processingStatus,
        u.analysisStatus,
        u.errorMessage ?? "—",
      ]),
    ];
    if (activeValidationSummary && activeValidationSummary.issues.length > 0) {
      rows.push([]);
      rows.push([`Active Dataset Validation Issues (${datasetLabel})`]);
      rows.push(["Row Number", "Field", "Severity", "Code", "Message"]);
      for (const issue of activeValidationSummary.issues) {
        rows.push([
          issue.rowNumber,
          issue.field,
          issue.severity,
          issue.code,
          issue.message,
        ]);
      }
    }
    downloadCsvFile(`procureproof-upload-audit-trail-${datasetSlug}.csv`, rows);
  };

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="bg-white rounded-xl border border-[#BFCFD9] shadow-sm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#345875]/12 flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-5 h-5 text-[#345875]" />
          </div>
          <div>
            <h2 className="text-[16px] font-semibold text-[#172D46]">
              Audit & Compliance Export Suite ({datasetLabel})
            </h2>
            <p className="text-[13px] text-[#5B6F82]">
              All figures reflect live application state across{" "}
              {formatNumber(portfolioSnapshot.totalTransactions)} transactions and{" "}
              {supplierRiskDna.length} suppliers.
            </p>
          </div>
        </div>
      </div>

      {/* Report 1: Transaction Summary */}
      <section className="bg-white rounded-xl border border-[#BFCFD9] shadow-sm p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-[15.5px] font-semibold text-[#172D46]">
              1. Transaction Summary Report
            </h3>
            <p className="text-[12.5px] text-[#5B6F82]">
              Complete 3-way verification volume, match rates, and aggregate PO/Invoice totals
            </p>
          </div>
          <button
            type="button"
            onClick={exportTransactionSummaryCsv}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium text-white bg-[#345875] hover:bg-[#294760] shadow-xs transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download CSV</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-3 border-t border-[#E4ECF2]">
          <div>
            <div className="text-[11.5px] text-[#5B6F82]">Total Records</div>
            <div className="text-[18px] font-semibold text-[#172D46] tabular-nums">
              {formatNumber(portfolioSnapshot.totalTransactions)}
            </div>
          </div>
          <div>
            <div className="text-[11.5px] text-[#5B6F82]">Matched</div>
            <div className="text-[18px] font-semibold text-[#2A635D] tabular-nums">
              {formatNumber(portfolioSnapshot.matchedTransactions)}
            </div>
          </div>
          <div>
            <div className="text-[11.5px] text-[#5B6F82]">Flagged</div>
            <div className="text-[18px] font-semibold text-[#964950] tabular-nums">
              {formatNumber(portfolioSnapshot.flaggedTransactions)}
            </div>
          </div>
          <div>
            <div className="text-[11.5px] text-[#5B6F82]">Total PO Value</div>
            <div className="text-[18px] font-semibold font-mono text-[#172D46] tabular-nums">
              {formatINR(totalPoValue)}
            </div>
          </div>
          <div>
            <div className="text-[11.5px] text-[#5B6F82]">Total Invoiced</div>
            <div className="text-[18px] font-semibold font-mono text-[#172D46] tabular-nums">
              {formatINR(totalInvoicedValue)}
            </div>
          </div>
          <div>
            <div className="text-[11.5px] text-[#5B6F82]">Active Exposure</div>
            <div className="text-[18px] font-semibold font-mono text-[#964950] tabular-nums">
              {formatINR(portfolioSnapshot.totalPotentialExposure)}
            </div>
          </div>
        </div>
      </section>

      {/* Report 2: Supplier Discrepancy Report */}
      <section className="bg-white rounded-xl border border-[#BFCFD9] shadow-sm overflow-hidden">
        <div className="p-5 sm:px-6 border-b border-[#D2DFE9] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-[15.5px] font-semibold text-[#172D46]">
              2. Supplier Discrepancy Report
            </h3>
            <p className="text-[12.5px] text-[#5B6F82]">
              Supplier-level verification counts, discrepancy percentages, and review priority
            </p>
          </div>
          <button
            type="button"
            onClick={exportSupplierDiscrepancyCsv}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium text-white bg-[#345875] hover:bg-[#294760] shadow-xs transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download CSV</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#C2D2DF] bg-[#EAF0F4] text-[11.5px] font-semibold text-[#5B6F82]">
                <th scope="col" className="py-2.5 px-4">Supplier</th>
                <th scope="col" className="py-2.5 px-4 text-right">Risk Score</th>
                <th scope="col" className="py-2.5 px-4">Risk Category</th>
                <th scope="col" className="py-2.5 px-4 text-right">Total Txns</th>
                <th scope="col" className="py-2.5 px-4 text-right">Flagged</th>
                <th scope="col" className="py-2.5 px-4 text-right">Discrepancy %</th>
                <th scope="col" className="py-2.5 px-4 text-right">Potential Exposure</th>
                <th scope="col" className="py-2.5 px-4">Review Priority</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7EEF3] text-[13px]">
              {supplierRiskDna.map((s) => (
                <tr key={s.supplier.id} className="hover:bg-[#EAF0F4]/60">
                  <td className="py-3 px-4 font-medium text-[#172D46]">
                    {s.supplier.name}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#172D46]">
                    {s.riskScore}/100
                  </td>
                  <td className="py-3 px-4 text-[#172D46]">
                    {s.riskCategory}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#172D46]">
                    {s.totalTransactions}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#172D46]">
                    {s.flaggedTransactions}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#172D46]">
                    {formatPercent(s.discrepancyRate)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#172D46]">
                    {formatINR(s.potentialExposure)}
                  </td>
                  <td className="py-3 px-4 font-medium text-[#172D46]">
                    {s.reviewPriority}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Report 3: Financial Exposure Report */}
      <section className="bg-white rounded-xl border border-[#BFCFD9] shadow-sm p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-[15.5px] font-semibold text-[#172D46]">
              3. Financial Exposure Report
            </h3>
            <p className="text-[12.5px] text-[#5B6F82]">
              Category-wise pre-payment exposure separated from confirmed financial loss
            </p>
          </div>
          <button
            type="button"
            onClick={exportFinancialExposureCsv}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium text-white bg-[#345875] hover:bg-[#294760] shadow-xs transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download CSV</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-[#E4ECF2]">
          <div>
            <div className="text-[11.5px] text-[#5B6F82]">
              Potential Overbilling
            </div>
            <div className="text-[18px] font-semibold font-mono text-[#172D46] tabular-nums">
              {formatINR(portfolioSnapshot.overbillingExposure)}
            </div>
          </div>
          <div>
            <div className="text-[11.5px] text-[#5B6F82]">
              Duplicate Invoices
            </div>
            <div className="text-[18px] font-semibold font-mono text-[#964950] tabular-nums">
              {formatINR(portfolioSnapshot.duplicateInvoiceExposure)}
            </div>
          </div>
          <div>
            <div className="text-[11.5px] text-[#5B6F82]">
              Disputed / Missing Docs
            </div>
            <div className="text-[18px] font-semibold font-mono text-[#172D46] tabular-nums">
              {formatINR(portfolioSnapshot.disputedUnverifiedExposure)}
            </div>
          </div>
          <div>
            <div className="text-[11.5px] text-[#5B6F82]">
              Confirmed Financial Loss
            </div>
            <div className="text-[18px] font-semibold font-mono text-[#2A635D] tabular-nums">
              {formatINR(portfolioSnapshot.confirmedLoss)}
            </div>
          </div>
        </div>
      </section>

      {/* Report 4: Flagged Transaction Report */}
      <section className="bg-white rounded-xl border border-[#BFCFD9] shadow-sm overflow-hidden">
        <div className="p-5 sm:px-6 border-b border-[#D2DFE9] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-[15.5px] font-semibold text-[#172D46]">
              4. Flagged Transaction Report ({flaggedTransactions.length} Records)
            </h3>
            <p className="text-[12.5px] text-[#5B6F82]">
              Itemized exception log with calculation formulas and resolution status
            </p>
          </div>
          <button
            type="button"
            onClick={exportFlaggedTransactionsCsv}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium text-white bg-[#345875] hover:bg-[#294760] shadow-xs transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download CSV</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#C2D2DF] bg-[#EAF0F4] text-[11.5px] font-semibold text-[#5B6F82]">
                <th scope="col" className="py-2.5 px-4">Transaction / Date</th>
                <th scope="col" className="py-2.5 px-4">Supplier</th>
                <th scope="col" className="py-2.5 px-4">Detected Variance</th>
                <th scope="col" className="py-2.5 px-4 text-right">Exposure</th>
                <th scope="col" className="py-2.5 px-4">Resolution Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7EEF3] text-[13px]">
              {flaggedTransactions.map((tx) => (
                <tr key={tx.id} className="hover:bg-[#EAF0F4]/60">
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="font-mono font-medium text-[#172D46]">
                      {tx.id}
                    </div>
                    <div className="text-[11.5px] text-[#5B6F82]">
                      {formatDateShort(tx.date)}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-[#172D46]">
                    {tx.supplier.name}
                  </td>
                  <td className="py-3 px-4 text-[#172D46]">
                    {tx.analysis.discrepancies.map((d) => d.label).join(" + ")}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#964950] whitespace-nowrap">
                    {formatINR(tx.activeExposure)}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <StatusLabel status={tx.resolutionStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Report 5: Dataset Validation & Upload Audit Trail */}
      <section className="bg-white rounded-xl border border-[#BFCFD9] shadow-sm p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-[15.5px] font-semibold text-[#172D46]">
            5. Dataset Validation & Upload Audit Trail ({uploadHistory.length} Upload{uploadHistory.length === 1 ? "" : "s"})
          </h3>
          <p className="text-[12.5px] text-[#5B6F82]">
            Full ingestion log with file timestamps, valid/flagged counts, processing/analysis status, and row-level validation alerts.
          </p>
        </div>
        <button
          type="button"
          onClick={exportUploadAuditTrailCsv}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[13px] font-medium text-white bg-[#345875] hover:bg-[#294760] shadow-xs transition-colors whitespace-nowrap cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Download Audit CSV</span>
        </button>
      </section>
    </div>
  );
};
