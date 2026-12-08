import {
  EnrichedTransaction,
  SupplierRiskDna,
  ValidationSummary,
} from "../types/procurement";
import { formatINR, formatPercent } from "./formatters";
import { generateDatasetRecommendations } from "./recommendationsEngine";

export interface PortfolioSnapshot {
  totalTransactions: number;
  matchedTransactions: number;
  flaggedTransactions: number;
  openFlaggedTransactions: number;
  totalPotentialExposure: number;
  overbillingExposure: number;
  duplicateInvoiceExposure: number;
  disputedUnverifiedExposure: number;
  confirmedLoss: number;
  preventedExposure: number;
  totalSuppliers: number;
  highRiskSuppliers: number;
  totalSpend: number;
}

export function computePortfolioSnapshot(
  transactions: EnrichedTransaction[],
  supplierRiskDna?: SupplierRiskDna[]
): PortfolioSnapshot {
  const isSupplierSummaryOnly =
    transactions.length === 0 &&
    Boolean(supplierRiskDna && supplierRiskDna.length > 0);

  if (isSupplierSummaryOnly && supplierRiskDna) {
    const totalTransactions = supplierRiskDna.reduce(
      (sum, s) => sum + s.totalTransactions,
      0
    );
    const flaggedTransactions = supplierRiskDna.reduce(
      (sum, s) => sum + s.flaggedTransactions,
      0
    );
    const matchedTransactions = Math.max(
      0,
      totalTransactions - flaggedTransactions
    );
    const totalPotentialExposure = supplierRiskDna.reduce(
      (sum, s) => sum + s.potentialExposure,
      0
    );
    const totalSpend = supplierRiskDna.reduce((sum, s) => sum + s.totalSpend, 0);
    const highRiskSuppliers = supplierRiskDna.filter(
      (s) =>
        s.riskCategory === "High Risk" ||
        s.riskCategory === "Critical Review" ||
        s.reviewPriority === "High Priority"
    ).length;

    return {
      totalTransactions,
      matchedTransactions,
      flaggedTransactions,
      openFlaggedTransactions: flaggedTransactions,
      totalPotentialExposure,
      overbillingExposure: totalPotentialExposure,
      duplicateInvoiceExposure: 0,
      disputedUnverifiedExposure: 0,
      confirmedLoss: 0,
      preventedExposure: 0,
      totalSuppliers: supplierRiskDna.length,
      highRiskSuppliers,
      totalSpend,
    };
  }

  const totalTransactions = transactions.length;
  const flaggedList = transactions.filter((t) => t.analysis.isFlagged);
  const flaggedTransactions = flaggedList.length;
  const matchedTransactions = totalTransactions - flaggedTransactions;
  const openFlaggedList = flaggedList.filter(
    (t) => t.resolutionStatus !== "Resolved"
  );

  let overbillingExposure = 0;
  let duplicateInvoiceExposure = 0;
  let disputedUnverifiedExposure = 0;

  for (const tx of openFlaggedList) {
    if (tx.analysis.exposureCategory === "overbilling") {
      overbillingExposure += tx.activeExposure;
    } else if (tx.analysis.exposureCategory === "duplicate_invoice") {
      duplicateInvoiceExposure += tx.activeExposure;
    } else if (tx.analysis.exposureCategory === "disputed_unverified") {
      disputedUnverifiedExposure += tx.activeExposure;
    }
  }

  const totalPotentialExposure =
    overbillingExposure + duplicateInvoiceExposure + disputedUnverifiedExposure;

  const confirmedLoss = transactions.reduce(
    (sum, t) => sum + t.confirmedLoss,
    0
  );

  const preventedExposure = flaggedList
    .filter((t) => t.resolutionStatus === "Resolved" && t.resolution)
    .reduce((sum, t) => sum + (t.resolution?.preventedExposureAmount ?? 0), 0);

  const totalSpend = transactions.reduce(
    (sum, t) =>
      sum +
      (t.analysis.invoicedAmount > 0
        ? t.analysis.invoicedAmount
        : t.analysis.poAmount),
    0
  );

  const highRiskSuppliers = (supplierRiskDna ?? []).filter(
    (s) =>
      s.riskCategory === "High Risk" ||
      s.riskCategory === "Critical Review" ||
      s.reviewPriority === "High Priority"
  ).length;

  return {
    totalTransactions,
    matchedTransactions,
    flaggedTransactions,
    openFlaggedTransactions: openFlaggedList.length,
    totalPotentialExposure,
    overbillingExposure,
    duplicateInvoiceExposure,
    disputedUnverifiedExposure,
    confirmedLoss,
    preventedExposure,
    totalSuppliers: supplierRiskDna?.length ?? new Set(transactions.map((t) => t.supplierId)).size,
    highRiskSuppliers,
    totalSpend,
  };
}

export function buildCopilotContextPayload(
  transactions: EnrichedTransaction[],
  suppliers: SupplierRiskDna[],
  focusedTxId: string | null,
  focusedSupplierId: string | null,
  datasetLabel = "DEMO DATA",
  validationSummary?: ValidationSummary | null
): string {
  const summary = computePortfolioSnapshot(transactions, suppliers);
  const focusedTx = focusedTxId
    ? transactions.find((t) => t.id === focusedTxId)
    : null;
  const focusedSupplier = focusedSupplierId
    ? suppliers.find((s) => s.supplier.id === focusedSupplierId)
    : null;

  const flaggedSummary = transactions
    .filter((t) => t.analysis.isFlagged)
    .slice(0, 40)
    .map((t) => ({
      id: t.id,
      date: t.date,
      supplier: t.supplier.name,
      paymentStatus: t.paymentStatus ?? null,
      po: t.po
        ? {
            number: t.po.number,
            itemCode: t.po.itemCode,
            itemName: t.po.itemName,
            qty: t.po.quantity,
            unitPrice: t.po.unitPrice,
            total: t.po.totalAmount,
          }
        : null,
      invoice: t.invoice
        ? {
            number: t.invoice.number,
            itemCode: t.invoice.itemCode,
            itemName: t.invoice.itemName,
            qty: t.invoice.quantity,
            unitPrice: t.invoice.unitPrice,
            total: t.invoice.totalAmount,
          }
        : null,
      grn: t.grn
        ? {
            number: t.grn.number,
            itemCode: t.grn.itemCode,
            receivedQty: t.grn.receivedQuantity,
          }
        : null,
      discrepancies: t.analysis.discrepancies.map((d) => ({
        type: d.type,
        label: d.label,
        formula: d.formula,
      })),
      potentialExposure: t.activeExposure,
      exposureCategory: t.analysis.exposureCategory,
      resolutionStatus: t.resolutionStatus,
      confirmedLoss: t.confirmedLoss,
    }));

  const findings = generateDatasetRecommendations({
    transactions,
    supplierRiskDna: suppliers,
    validationSummary,
  }).slice(0, 12);

  const payload = {
    dataClassification: datasetLabel,
    portfolioSummary: summary,
    validationSummary: validationSummary
      ? {
          totalRows: validationSummary.totalRows,
          validRows: validationSummary.validRows,
          flaggedRows: validationSummary.flaggedRows + validationSummary.warningRows,
          duplicateCount: validationSummary.duplicateCount,
          missingFieldCount: validationSummary.missingFieldCount,
          invalidEntryCount: validationSummary.invalidEntryCount,
        }
      : null,
    suppliers: suppliers.map((s) => ({
      id: s.supplier.id,
      name: s.supplier.name,
      totalTransactions: s.totalTransactions,
      flaggedTransactions: s.flaggedTransactions,
      openFlaggedTransactions: s.openFlaggedTransactions,
      discrepancyRatePercent: Number(s.discrepancyRate.toFixed(1)),
      riskScore: s.riskScore,
      riskCategory: s.riskCategory,
      concentrationSharePercent: Number(s.concentrationSharePercent.toFixed(1)),
      reviewPriority: s.reviewPriority,
      potentialExposure: s.potentialExposure,
      confirmedLoss: s.confirmedLoss,
      recurringPatterns: s.recurringPatterns,
      confirmedInconsistencies: s.confirmedInconsistencies,
      potentialRisks: s.potentialRisks,
    })),
    focusedTransaction: focusedTx
      ? {
          id: focusedTx.id,
          supplier: focusedTx.supplier.name,
          po: focusedTx.po,
          invoice: focusedTx.invoice,
          grn: focusedTx.grn,
          analysis: focusedTx.analysis,
          resolutionStatus: focusedTx.resolutionStatus,
          activeExposure: focusedTx.activeExposure,
          paymentStatus: focusedTx.paymentStatus,
        }
      : null,
    focusedSupplier: focusedSupplier
      ? {
          name: focusedSupplier.supplier.name,
          riskScore: focusedSupplier.riskScore,
          riskCategory: focusedSupplier.riskCategory,
          discrepancyRatePercent: Number(
            focusedSupplier.discrepancyRate.toFixed(1)
          ),
          evidenceSummary: focusedSupplier.evidenceSummary,
          confirmedInconsistencies: focusedSupplier.confirmedInconsistencies,
          potentialRisks: focusedSupplier.potentialRisks,
        }
      : null,
    flaggedTransactions: flaggedSummary,
    keyRecommendations: findings,
  };

  return JSON.stringify(payload, null, 2);
}

export function generateDeterministicCopilotResponse(
  question: string,
  transactions: EnrichedTransaction[],
  suppliers: SupplierRiskDna[],
  focusedTxId: string | null,
  focusedSupplierId: string | null,
  datasetLabel = "DEMO DATA",
  validationSummary?: ValidationSummary | null
): string {
  const q = question.toLowerCase();
  const snapshot = computePortfolioSnapshot(transactions, suppliers);

  const matchedTxFromQuery = transactions.find(
    (t) =>
      q.includes(t.id.toLowerCase()) ||
      (t.po && q.includes(t.po.number.toLowerCase())) ||
      (t.invoice && q.includes(t.invoice.number.toLowerCase()))
  );
  const targetTx =
    matchedTxFromQuery ??
    (focusedTxId ? transactions.find((t) => t.id === focusedTxId) : null) ??
    transactions.find((t) => t.analysis.isFlagged) ??
    transactions[0] ??
    null;

  const matchedSupFromQuery = suppliers.find(
    (s) =>
      q.includes(s.supplier.id.toLowerCase()) ||
      q.includes(s.supplier.name.toLowerCase()) ||
      q.includes(s.supplier.code.toLowerCase()) ||
      (q.includes("supplier a") && s.supplier.id === "SUP-A") ||
      (q.includes("supplier b") && s.supplier.id === "SUP-B") ||
      (q.includes("supplier c") && s.supplier.id === "SUP-C") ||
      (q.includes("apex") && s.supplier.id === "SUP-A") ||
      (q.includes("vanguard") && s.supplier.id === "SUP-B") ||
      (q.includes("meridian") && s.supplier.id === "SUP-C")
  );
  const highestRiskSupplier = [...suppliers].sort(
    (a, b) =>
      b.riskScore - a.riskScore || b.discrepancyRate - a.discrepancyRate
  )[0];
  const targetSupplier =
    matchedSupFromQuery ??
    (focusedSupplierId
      ? suppliers.find((s) => s.supplier.id === focusedSupplierId)
      : null) ??
    highestRiskSupplier;

  // 0. Recommendations / anomalies question
  if (
    q.includes("recommend") ||
    q.includes("action") ||
    q.includes("anomal") ||
    q.includes("finding") ||
    q.includes("priorit")
  ) {
    const findings = generateDatasetRecommendations({
      transactions,
      supplierRiskDna: suppliers,
      validationSummary,
    });
    if (findings.length === 0) {
      return `**Verification Findings (${datasetLabel})**\n\nNo discrepancies, validation errors, or elevated concentration risks were detected across ${snapshot.totalTransactions} records and ${suppliers.length} suppliers.`;
    }
    return [
      `**Top Recommended Actions (${datasetLabel})**`,
      "",
      ...findings.slice(0, 5).map(
        (f, i) =>
          `${i + 1}. **[${f.severity} · ${f.priority} Priority] ${f.issueTitle}** — ${f.supplierName}${f.transactionId ? ` (${f.transactionId})` : ""}\n- Distinction: ${f.distinction}\n- Impact: ${f.estimatedFinancialImpact !== null ? formatINR(f.estimatedFinancialImpact) : "Not directly calculable"} (${f.impactBasis})\n- Recommended Action: ${f.recommendedAction}`
      ),
    ].join("\n");
  }

  // 1. Highest discrepancy rate / risk comparison question
  if (
    q.includes("highest") ||
    q.includes("worst") ||
    q.includes("discrepancy rate") ||
    q.includes("compare supplier") ||
    q.includes("risk")
  ) {
    if (suppliers.length === 0) {
      return `No supplier records are present in **${datasetLabel}**.`;
    }
    const ranked = [...suppliers].sort(
      (a, b) =>
        b.discrepancyRate - a.discrepancyRate || b.riskScore - a.riskScore
    );
    const lines = [
      `**Supplier Risk & Discrepancy Comparison (${datasetLabel})**`,
      "",
      `Based on ${snapshot.totalTransactions} recorded transactions across ${suppliers.length} supplier(s), **${ranked[0].supplier.name}** ranks highest with a **${formatPercent(ranked[0].discrepancyRate)}** discrepancy rate and a **${ranked[0].riskScore}/100 (${ranked[0].riskCategory})** risk score.`,
      "",
      ...ranked.slice(0, 8).map(
        (s, idx) =>
          `${idx + 1}. **${s.supplier.name}**: ${s.flaggedTransactions}/${s.totalTransactions} flagged (**${formatPercent(s.discrepancyRate)}**) · Risk Score: **${s.riskScore}/100 (${s.riskCategory})** · Exposure: **${formatINR(s.potentialExposure)}**`
      ),
      "",
      `**Confirmed Evidence & Potential Risks for ${ranked[0].supplier.name}:**`,
      ...ranked[0].confirmedInconsistencies.map((c) => `- Confirmed: ${c}`),
      ...ranked[0].potentialRisks.map((r) => `- Risk Signal: ${r}`),
    ];
    return lines.join("\n");
  }

  // 2. Amount under review / financial exposure question
  if (
    q.includes("amount") ||
    q.includes("exposure") ||
    q.includes("under review") ||
    q.includes("leakage") ||
    q.includes("overbill")
  ) {
    const openFlagged = transactions.filter(
      (t) => t.analysis.isFlagged && t.resolutionStatus !== "Resolved"
    );
    const lines = [
      `**Pre-Payment Exposure & Amounts Under Review (${datasetLabel})**`,
      "",
      `- **Total Potential Financial Exposure (Active):** ${formatINR(snapshot.totalPotentialExposure)} across ${snapshot.openFlaggedTransactions} open/under-review items.`,
      `- **Potential Overbilling (Qty & Price Variances):** ${formatINR(snapshot.overbillingExposure)}`,
      `- **Duplicate Invoice Amounts Held:** ${formatINR(snapshot.duplicateInvoiceExposure)}`,
      `- **Disputed / Unverified Delivery Amounts (Missing GRN & SKU Mismatch):** ${formatINR(snapshot.disputedUnverifiedExposure)}`,
      `- **Confirmed Financial Loss:** ${formatINR(snapshot.confirmedLoss)}`,
      "",
      ...(openFlagged.length > 0
        ? [
            `**Breakdown by Open Flagged Transaction (Top ${Math.min(openFlagged.length, 10)}):**`,
            ...openFlagged.slice(0, 10).map(
              (t) =>
                `- **${t.id}** (${t.supplier.code} · ${t.invoice?.number ?? "No Invoice"}): **${formatINR(t.activeExposure)}** — ${t.analysis.discrepancies.map((d) => d.label).join(" + ")} [${t.resolutionStatus}]`
            ),
          ]
        : [
            "No line-item transactions with active pre-payment discrepancies are currently open.",
          ]),
    ];
    return lines.join("\n");
  }

  // 3. Why is this supplier flagged?
  if (
    q.includes("why") &&
    (q.includes("supplier") || matchedSupFromQuery || focusedSupplierId) &&
    targetSupplier
  ) {
    const s = targetSupplier;
    const supFlagged = transactions.filter(
      (t) => t.supplierId === s.supplier.id && t.analysis.isFlagged
    );
    if (s.flaggedTransactions === 0 && s.potentialRisks.every((r) => r.includes("No concentration"))) {
      return [
        `**Supplier Verification Status: ${s.supplier.name} (${datasetLabel})**`,
        "",
        `${s.supplier.name} currently has **0 flagged transactions** out of ${s.totalTransactions} total records (0.0% discrepancy rate), Risk Score **${s.riskScore}/100 (${s.riskCategory})**, and ${formatINR(0)} active potential exposure.`,
      ].join("\n");
    }

    return [
      `**Risk & Discrepancy Profile: ${s.supplier.name} (${datasetLabel})**`,
      "",
      `Assigned **${s.riskCategory}** (${s.riskScore}/100) and **${s.reviewPriority}** review priority · **${s.flaggedTransactions} of ${s.totalTransactions} (${formatPercent(s.discrepancyRate)})** flagged · Potential Exposure: **${formatINR(s.potentialExposure)}** · Spend Share: **${formatPercent(s.concentrationSharePercent)}**.`,
      "",
      `**Confirmed Data Inconsistencies:**`,
      ...s.confirmedInconsistencies.map((c) => `- ${c}`),
      "",
      `**Potential Risks Requiring Investigation:**`,
      ...s.potentialRisks.map((r) => `- ${r}`),
      ...(supFlagged.length > 0
        ? [
            "",
            `**Flagged Transactions (Top ${Math.min(supFlagged.length, 6)}):**`,
            ...supFlagged.slice(0, 6).map(
              (t) =>
                `- **${t.id}** (${t.date}): ${t.analysis.discrepancies.map((d) => d.label).join(", ")} — Potential Exposure **${formatINR(t.activeExposure)}** (${t.resolutionStatus})`
            ),
          ]
        : []),
    ].join("\n");
  }

  // 4. Transaction-specific pre-approval verification check
  if (
    q.includes("verify") ||
    q.includes("approv") ||
    q.includes("invoice") ||
    q.includes("check") ||
    matchedTxFromQuery
  ) {
    if (!targetTx) {
      return `No line-item transactions are available in **${datasetLabel}** for invoice-level 3-way inspection. Review supplier-level risk indicators in Supplier Intelligence.`;
    }

    const poSummary = targetTx.po
      ? `${targetTx.po.number}: ${targetTx.po.quantity} units @ ${formatINR(targetTx.po.unitPrice)} = ${formatINR(targetTx.po.totalAmount)}`
      : "Missing PO";
    const invSummary = targetTx.invoice
      ? `${targetTx.invoice.number}: ${targetTx.invoice.quantity} units @ ${formatINR(targetTx.invoice.unitPrice)} = ${formatINR(targetTx.invoice.totalAmount)}`
      : "Missing Invoice";
    const grnSummary = targetTx.grn
      ? `${targetTx.grn.number}: ${targetTx.grn.receivedQuantity} units received`
      : "Missing GRN (0 units verified received)";

    const checklist: string[] = [];
    if (targetTx.analysis.discrepancyTypes.includes("missing_document")) {
      checklist.push(
        "Obtain signed Goods Received Note (GRN) and physical delivery docket before releasing payment."
      );
    }
    if (targetTx.analysis.discrepancyTypes.includes("duplicate_invoice")) {
      checklist.push(
        `Confirm whether ${targetTx.invoice?.number} is an accidental resubmission of ${targetTx.analysis.duplicateOfTransactionId} and void duplicate entry.`
      );
    }
    if (targetTx.analysis.discrepancyTypes.includes("quantity_mismatch")) {
      checklist.push(
        `Reconcile invoiced quantity (${targetTx.invoice?.quantity}) against GRN received quantity (${targetTx.grn?.receivedQuantity ?? 0}) and request a revised invoice or credit note.`
      );
    }
    if (targetTx.analysis.discrepancyTypes.includes("unit_price_mismatch")) {
      checklist.push(
        `Verify contract rate authorization: invoice bills ${formatINR(targetTx.invoice?.unitPrice ?? 0)}/unit vs PO agreed ${formatINR(targetTx.po?.unitPrice ?? 0)}/unit.`
      );
    }
    if (targetTx.analysis.discrepancyTypes.includes("product_mismatch")) {
      checklist.push(
        `Confirm QA acceptance or return authorization for substituted SKU (${targetTx.invoice?.itemCode} billed vs ${targetTx.po?.itemCode} ordered).`
      );
    }
    if (checklist.length === 0) {
      checklist.push(
        "All 3-way matching checks passed (PO, Invoice, and GRN quantities, unit rates, and SKUs match). Ready for standard payment batch."
      );
    }

    return [
      `**Pre-Approval Verification Brief: ${targetTx.id} (${datasetLabel})**`,
      `Supplier: **${targetTx.supplier.name}** · Status: **${targetTx.resolutionStatus}**`,
      "",
      `**Document Snapshot:**`,
      `- **Purchase Order:** ${poSummary}`,
      `- **Supplier Invoice:** ${invSummary}`,
      `- **Goods Receipt:** ${grnSummary}`,
      "",
      `**Discrepancy Calculation:**`,
      ...(targetTx.analysis.explanationLines.length > 0
        ? targetTx.analysis.explanationLines.map((l) => `- ${l}`)
        : ["- Zero discrepancy detected across PO, Invoice, and GRN."]),
      `- **Potential Financial Exposure:** ${formatINR(targetTx.activeExposure)} (pre-payment hold; confirmed financial loss: ${formatINR(targetTx.confirmedLoss)})`,
      "",
      `**Recommended Verification Steps Before Approval:**`,
      ...checklist.map((step, i) => `${i + 1}. ${step}`),
    ].join("\n");
  }

  // Default portfolio investigation summary
  return [
    `**ProcureProof AI Portfolio Summary (${datasetLabel})**`,
    "",
    `- **Suppliers Analyzed:** ${snapshot.totalSuppliers} (${snapshot.highRiskSuppliers} high/critical risk)`,
    `- **Total Transactions:** ${snapshot.totalTransactions} (${snapshot.matchedTransactions} matched, ${snapshot.flaggedTransactions} flagged, ${snapshot.openFlaggedTransactions} currently open/under review)`,
    `- **Total Active Potential Exposure:** ${formatINR(snapshot.totalPotentialExposure)} (Overbilling: ${formatINR(snapshot.overbillingExposure)} · Duplicate Invoices: ${formatINR(snapshot.duplicateInvoiceExposure)} · Disputed/Unverified: ${formatINR(snapshot.disputedUnverifiedExposure)})`,
    `- **Confirmed Financial Loss:** ${formatINR(snapshot.confirmedLoss)}`,
    ...(highestRiskSupplier
      ? [
          `- **Highest Risk Supplier:** ${highestRiskSupplier.supplier.name} (${highestRiskSupplier.riskScore}/100 · ${formatPercent(highestRiskSupplier.discrepancyRate)} discrepancy rate)`,
        ]
      : []),
    "",
    `Try asking about recommended corrective actions, exposure breakdown, or a specific supplier or transaction from this dataset.`,
  ].join("\n");
}
