import {
  AiInvestigationFinding,
  EnrichedTransaction,
  SupplierRiskDna,
  ValidationSummary,
} from "../types/procurement";
import { formatINR, formatPercent } from "./formatters";

export function getTransactionCorrectiveAction(tx: EnrichedTransaction): {
  action: string;
  priority: "Immediate" | "High" | "Standard";
} {
  const types = tx.analysis.discrepancyTypes;
  const steps: string[] = [];

  if (types.includes("duplicate_invoice")) {
    steps.push(
      `Place immediate payment hold on ${tx.invoice?.number ?? tx.id}; verify against original entry ${tx.analysis.duplicateOfTransactionId ?? "in ledger"} and void duplicate submission.`
    );
  }
  if (types.includes("missing_document")) {
    steps.push(
      "Request signed Proof of Delivery (POD) and record warehouse Goods Received Note (GRN) before approving disbursement."
    );
  }
  if (types.includes("product_mismatch")) {
    steps.push(
      `Escalate SKU mismatch (${tx.invoice?.itemCode} billed vs ${tx.po?.itemCode} ordered) to QA/Engineering for rejection or formal change-order approval.`
    );
  }
  if (types.includes("quantity_mismatch")) {
    steps.push(
      `Issue short-shipment debit memo or request revised invoice aligned to GRN received quantity (${tx.grn?.receivedQuantity ?? 0} units).`
    );
  }
  if (types.includes("unit_price_mismatch")) {
    steps.push(
      `Enforce contracted PO unit price (${formatINR(tx.po?.unitPrice ?? 0)}/unit) and require supplier credit note for the ${formatINR(tx.analysis.overbillingBreakdown.priceDeltaPerUnit)}/unit overcharge.`
    );
  }

  const payStat = (tx.paymentStatus ?? "").toLowerCase();
  if (payStat.includes("paid") && !payStat.includes("unpaid") && tx.analysis.isFlagged) {
    steps.unshift(
      `URGENT RECOVERY: Transaction is marked "${tx.paymentStatus}" in the uploaded dataset despite active discrepancy. Initiate supplier recovery / offset against next payable.`
    );
  }

  const priority: "Immediate" | "High" | "Standard" =
    types.includes("duplicate_invoice") ||
    (payStat.includes("paid") && !payStat.includes("unpaid")) ||
    tx.activeExposure >= 25000
      ? "Immediate"
      : tx.analysis.isFlagged
      ? "High"
      : "Standard";

  return {
    action:
      steps.join(" ") ||
      "All 3-way verification checks passed. Eligible for standard payment release.",
    priority,
  };
}

export function generateDatasetRecommendations(params: {
  transactions: EnrichedTransaction[];
  supplierRiskDna: SupplierRiskDna[];
  validationSummary?: ValidationSummary | null;
}): AiInvestigationFinding[] {
  const { transactions, supplierRiskDna, validationSummary } = params;
  const findings: AiInvestigationFinding[] = [];

  // 1. High-impact flagged transactions (confirmed 3-way inconsistencies)
  const openFlagged = transactions
    .filter((t) => t.analysis.isFlagged && t.resolutionStatus !== "Resolved")
    .sort((a, b) => b.activeExposure - a.activeExposure);

  for (const tx of openFlagged.slice(0, 8)) {
    const payStat = (tx.paymentStatus ?? "").toLowerCase();
    const paidDespiteFlag =
      payStat.includes("paid") && !payStat.includes("unpaid");
    const { action, priority } = getTransactionCorrectiveAction(tx);

    const isCritical =
      tx.analysis.discrepancyTypes.includes("duplicate_invoice") ||
      paidDespiteFlag ||
      tx.activeExposure >= 40000;

    findings.push({
      id: `finding-tx-${tx.id}`,
      issueTitle: paidDespiteFlag
        ? `Paid Discrepancy Alert: ${tx.analysis.discrepancies.map((d) => d.label).join(" + ")}`
        : tx.analysis.discrepancies.map((d) => d.label).join(" + "),
      entityType: "transaction",
      supplierId: tx.supplierId,
      supplierName: tx.supplier.name,
      transactionId: tx.id,
      supportingEvidence: [
        ...tx.analysis.explanationLines,
        ...(paidDespiteFlag
          ? [`Uploaded payment status indicates "${tx.paymentStatus}" despite unresolved variance.`]
          : []),
      ],
      severity: isCritical ? "Critical" : tx.activeExposure >= 10000 ? "High" : "Medium",
      estimatedFinancialImpact: tx.activeExposure > 0 ? tx.activeExposure : null,
      impactBasis:
        tx.activeExposure > 0
          ? `Exact pre-payment variance calculated from PO/Invoice/GRN values (${tx.analysis.discrepancies[0]?.formula ?? "3-way match formula"}).`
          : "No direct monetary impact calculable from available columns.",
      recommendedAction: action,
      priority,
      distinction: "Confirmed Inconsistency",
    });
  }

  // 2. Supplier-level systemic risks (recurring patterns, concentration risk, price volatility, missing compliance)
  for (const dna of supplierRiskDna) {
    if (dna.discrepancyRate >= 25 && dna.totalTransactions >= 2) {
      findings.push({
        id: `finding-sup-pattern-${dna.supplier.id}`,
        issueTitle: `Elevated Recurring Discrepancy Rate (${formatPercent(dna.discrepancyRate)})`,
        entityType: "supplier",
        supplierId: dna.supplier.id,
        supplierName: dna.supplier.name,
        supportingEvidence: [
          `${dna.flaggedTransactions} of ${dna.totalTransactions} records flagged (${formatPercent(dna.discrepancyRate)}).`,
          ...dna.recurringPatterns.map(
            (p) => `${p.label}: ${p.count} occurrence${p.count > 1 ? "s" : ""}`
          ),
        ],
        severity: dna.discrepancyRate >= 40 ? "Critical" : "High",
        estimatedFinancialImpact:
          dna.potentialExposure > 0 ? dna.potentialExposure : null,
        impactBasis:
          dna.potentialExposure > 0
            ? `Sum of active pre-payment discrepancies across ${dna.openFlaggedTransactions} open case(s).`
            : "Aggregate supplier summary flags reported without line-item invoice delta.",
        recommendedAction:
          "Place supplier invoices on mandatory 100% pre-payment GRN & contract-rate audit hold; schedule supplier billing reconciliation review.",
        priority: "Immediate",
        distinction: "Confirmed Inconsistency",
      });
    }

    if (
      dna.concentrationSharePercent >= 40 &&
      supplierRiskDna.length > 1
    ) {
      findings.push({
        id: `finding-sup-conc-${dna.supplier.id}`,
        issueTitle: `High Supplier Spend Concentration (${formatPercent(dna.concentrationSharePercent)})`,
        entityType: "supplier",
        supplierId: dna.supplier.id,
        supplierName: dna.supplier.name,
        supportingEvidence: [
          `Supplier accounts for ${formatINR(dna.totalSpend)} (${formatPercent(dna.concentrationSharePercent)}) of total dataset procurement spend.`,
          `Risk category: ${dna.riskCategory} (Score ${dna.riskScore}/100).`,
        ],
        severity: dna.concentrationSharePercent >= 55 ? "High" : "Medium",
        estimatedFinancialImpact: null,
        impactBasis:
          "Concentration exposure is a structural supply-chain risk; direct monetary loss is not implied unless paired with billing variances.",
        recommendedAction:
          "Qualify secondary backup vendor for top SKUs to reduce single-supplier dependency and strengthen rate negotiation leverage.",
        priority: dna.concentrationSharePercent >= 55 ? "High" : "Standard",
        distinction: "Potential Risk Requiring Investigation",
      });
    }

    if (dna.potentialRisks.some((r) => r.includes("Cross-order unit price variation"))) {
      const priceRiskLine = dna.potentialRisks.find((r) =>
        r.includes("Cross-order unit price variation")
      );
      findings.push({
        id: `finding-sup-drift-${dna.supplier.id}`,
        issueTitle: "Cross-Order Unit Price Volatility Detected",
        entityType: "supplier",
        supplierId: dna.supplier.id,
        supplierName: dna.supplier.name,
        supportingEvidence: [
          priceRiskLine ?? "Unit price shifted >10% across orders for the same SKU.",
        ],
        severity: "Medium",
        estimatedFinancialImpact: null,
        impactBasis:
          "Reflects PO/Invoice rate spread across separate dates; requires contract rate confirmation before quantifying overcharge.",
        recommendedAction:
          "Audit master rate card and verify whether price escalation clauses were formally approved for the affected SKUs.",
        priority: "High",
        distinction: "Potential Risk Requiring Investigation",
      });
    }
  }

  // 3. Uploaded Dataset Validation Anomalies (missing fields, invalid numbers, etc.)
  if (
    validationSummary &&
    (validationSummary.invalidEntryCount > 0 ||
      validationSummary.missingFieldCount > 0)
  ) {
    findings.push({
      id: "finding-dataset-validation",
      issueTitle: `Uploaded Dataset Quality Gaps (${validationSummary.flaggedRows + validationSummary.warningRows} Rows Flagged)`,
      entityType: "dataset",
      supplierName: "Dataset-Wide Audit",
      supportingEvidence: [
        `${validationSummary.missingFieldCount} missing field warning(s), ${validationSummary.duplicateCount} duplicate record(s), and ${validationSummary.invalidEntryCount + validationSummary.inconsistentEntryCount} invalid/inconsistent value(s) detected during ingestion.`,
        ...validationSummary.issues.slice(0, 3).map(
          (i) => `Row ${i.rowNumber} (${i.field}): ${i.message}`
        ),
      ],
      severity: validationSummary.invalidEntryCount > 0 ? "High" : "Medium",
      estimatedFinancialImpact: null,
      impactBasis:
        "Data completeness/validity issue; financial impact cannot be calculated on rows with missing or non-numeric figures.",
      recommendedAction:
        "Review flagged rows in the Data Upload Center, obtain missing GRN/Invoice identifiers or corrected numeric fields from ERP source, and re-validate.",
      priority: validationSummary.invalidEntryCount > 0 ? "High" : "Standard",
      distinction: "Potential Risk Requiring Investigation",
    });
  }

  return findings;
}
