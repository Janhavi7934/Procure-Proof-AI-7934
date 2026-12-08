import {
  DiscrepancyDetail,
  DiscrepancyType,
  EnrichedTransaction,
  ExposureCategory,
  MatchAnalysis,
  ProcurementTransaction,
  ReviewPriority,
  RiskCategory,
  Supplier,
  SupplierRiskDna,
} from "../types/procurement";
import { formatINR } from "./formatters";

export const DISCREPANCY_LABELS: Record<DiscrepancyType, string> = {
  quantity_mismatch: "Quantity Mismatch",
  unit_price_mismatch: "Unit Price Mismatch",
  product_mismatch: "Product / SKU Mismatch",
  missing_document: "Missing Document",
  duplicate_invoice: "Duplicate Invoice",
};

function normalizeSku(value: string | undefined | null): string {
  return (value ?? "").trim().toUpperCase();
}

export function buildInvoicePrimaryLookup(
  transactions: ProcurementTransaction[]
): Map<string, string> {
  const earliestByInv = new Map<string, { id: string; date: string }>();
  for (const other of transactions) {
    const num = other.invoice?.number?.trim().toUpperCase();
    if (!num) continue;
    const prev = earliestByInv.get(num);
    if (!prev) {
      earliestByInv.set(num, { id: other.id, date: other.date });
    } else {
      const dateCmp = other.date.localeCompare(prev.date);
      if (dateCmp < 0 || (dateCmp === 0 && other.id.localeCompare(prev.id) < 0)) {
        earliestByInv.set(num, { id: other.id, date: other.date });
      }
    }
  }
  const primaryIdByInvoice = new Map<string, string>();
  for (const [inv, entry] of earliestByInv.entries()) {
    primaryIdByInvoice.set(inv, entry.id);
  }
  return primaryIdByInvoice;
}

export function analyzeThreeWayMatch(
  tx: ProcurementTransaction,
  allTransactions: ProcurementTransaction[],
  duplicatePrimaryTxByInvoice?: Map<string, string>
): MatchAnalysis {
  const discrepancies: DiscrepancyDetail[] = [];
  const explanationLines: string[] = [];

  const poAmount = tx.po ? tx.po.quantity * tx.po.unitPrice : 0;
  const invoicedAmount = tx.invoice ? tx.invoice.quantity * tx.invoice.unitPrice : 0;
  const receivedQty = tx.grn ? tx.grn.receivedQuantity : 0;
  const expectedPayableAtPoPrice =
    tx.po && tx.grn ? receivedQty * tx.po.unitPrice : 0;

  let duplicateOfTransactionId: string | undefined;
  if (tx.invoice?.number) {
    const invNumberNorm = tx.invoice.number.trim().toUpperCase();
    if (duplicatePrimaryTxByInvoice) {
      const primaryId = duplicatePrimaryTxByInvoice.get(invNumberNorm);
      if (primaryId && primaryId !== tx.id) {
        duplicateOfTransactionId = primaryId;
      }
    } else {
      const matches = allTransactions
        .filter(
          (other) =>
            other.invoice?.number &&
            other.invoice.number.trim().toUpperCase() === invNumberNorm
        )
        .sort((a, b) => {
          const dateCmp = a.date.localeCompare(b.date);
          return dateCmp !== 0 ? dateCmp : a.id.localeCompare(b.id);
        });

      if (matches.length > 1 && matches[0].id !== tx.id) {
        duplicateOfTransactionId = matches[0].id;
      }
    }
  }

  // 1. Check Missing Documents
  const missingDocs: string[] = [];
  if (!tx.po) missingDocs.push("Purchase Order (PO)");
  if (!tx.invoice) missingDocs.push("Supplier Invoice");
  if (!tx.grn) missingDocs.push("Goods Received Note (GRN)");

  if (missingDocs.length > 0) {
    const unverifiedAmt = invoicedAmount > 0 ? invoicedAmount : poAmount;
    const formula = !tx.grn && tx.invoice
      ? `Invoiced ${formatINR(invoicedAmount)} with 0 verified received units (GRN absent)`
      : `Missing ${missingDocs.join(", ")} prevents 3-way verification`;
    discrepancies.push({
      type: "missing_document",
      label: `Missing ${missingDocs.join(" & ")}`,
      summary: `Required verification document missing: ${missingDocs.join(", ")}. Payment cannot be verified against physical receipt.`,
      formula,
      amountImpact: unverifiedAmt,
    });
    explanationLines.push(
      `Missing ${missingDocs.join(", ")}: full billed value of ${formatINR(unverifiedAmt)} remains unverified until documentation is recorded.`
    );
  }

  // 2. Check Duplicate Invoice Number
  if (duplicateOfTransactionId && tx.invoice) {
    discrepancies.push({
      type: "duplicate_invoice",
      label: "Duplicate Invoice Number",
      summary: `Invoice ${tx.invoice.number} matches an earlier recorded submission (${duplicateOfTransactionId}).`,
      formula: `Duplicate submission exposure = ${formatINR(invoicedAmount)} (excluded from original settled entry ${duplicateOfTransactionId})`,
      amountImpact: invoicedAmount,
    });
    explanationLines.push(
      `Duplicate invoice ${tx.invoice.number} detected: already logged under ${duplicateOfTransactionId}. Full invoice amount (${formatINR(invoicedAmount)}) is held to prevent duplicate payout.`
    );
  }

  // 3. Check Product / SKU Mismatch
  if (tx.po && tx.invoice) {
    const poSku = normalizeSku(tx.po.itemCode);
    const invSku = normalizeSku(tx.invoice.itemCode);
    const grnSku = tx.grn ? normalizeSku(tx.grn.itemCode) : poSku;

    if (poSku !== invSku || (tx.grn && poSku !== grnSku)) {
      discrepancies.push({
        type: "product_mismatch",
        label: "Product / SKU Mismatch",
        summary: `PO specifies ${tx.po.itemCode} (${tx.po.itemName}), whereas Invoice bills ${tx.invoice.itemCode} (${tx.invoice.itemName})${tx.grn ? ` and GRN logged ${tx.grn.itemCode}` : ""}.`,
        formula: `Unauthorized SKU substitution across ${tx.invoice.quantity} invoiced units = ${formatINR(invoicedAmount)} disputed`,
        amountImpact: invoicedAmount,
      });
      explanationLines.push(
        `Product mismatch: PO requested ${tx.po.itemCode} (${tx.po.itemName}) but supplier billed ${tx.invoice.itemCode} (${tx.invoice.itemName}). Full billed amount (${formatINR(invoicedAmount)}) is disputed.`
      );
    }
  }

  // 4. Quantity & Unit Price Variances (evaluated independently so multi-discrepancy explains both)
  let quantityVarianceAmount = 0;
  let priceVarianceAmount = 0;
  let unreceivedUnits = 0;
  let priceDeltaPerUnit = 0;

  if (tx.po && tx.invoice && tx.grn && !duplicateOfTransactionId) {
    const poQty = tx.po.quantity;
    const invQty = tx.invoice.quantity;
    const grnQty = tx.grn.receivedQuantity;
    const poPrice = tx.po.unitPrice;
    const invPrice = tx.invoice.unitPrice;

    unreceivedUnits = Math.max(0, invQty - grnQty);
    priceDeltaPerUnit = invPrice - poPrice;

    const hasQtyDiff = invQty !== poQty || invQty !== grnQty || grnQty !== poQty;
    const hasPriceDiff = invPrice !== poPrice;

    if (hasQtyDiff) {
      quantityVarianceAmount = unreceivedUnits * poPrice;
      const qtyParts: string[] = [];
      if (invQty !== grnQty) {
        qtyParts.push(
          `${invQty - grnQty > 0 ? "+" : ""}${invQty - grnQty} units vs GRN (${invQty} invoiced vs ${grnQty} received)`
        );
      }
      if (invQty !== poQty) {
        qtyParts.push(
          `${invQty - poQty > 0 ? "+" : ""}${invQty - poQty} units vs PO (${invQty} invoiced vs ${poQty} ordered)`
        );
      }
      if (grnQty !== poQty) {
        qtyParts.push(
          `${grnQty - poQty} units received vs PO (${grnQty} received vs ${poQty} ordered)`
        );
      }

      discrepancies.push({
        type: "quantity_mismatch",
        label: "Quantity Mismatch",
        summary: `Quantity variance across PO (${poQty}), Invoice (${invQty}), and GRN (${grnQty}): ${qtyParts.join("; ")}.`,
        formula:
          unreceivedUnits > 0
            ? `${unreceivedUnits} unreceived units × ${formatINR(poPrice)} PO unit price = ${formatINR(quantityVarianceAmount)}`
            : `Received ${grnQty} units vs PO ${poQty} units (invoiced ${invQty})`,
        amountImpact: quantityVarianceAmount,
      });

      if (unreceivedUnits > 0) {
        explanationLines.push(
          `Quantity variance: Supplier billed ${invQty} units while GRN confirmed ${grnQty} units received (${unreceivedUnits} unreceived units × ${formatINR(poPrice)} PO price = ${formatINR(quantityVarianceAmount)}).`
        );
      }
    }

    if (hasPriceDiff) {
      priceVarianceAmount = invQty * priceDeltaPerUnit;
      const pct = poPrice > 0 ? ((priceDeltaPerUnit / poPrice) * 100).toFixed(1) : "0.0";
      discrepancies.push({
        type: "unit_price_mismatch",
        label: "Unit Price Mismatch",
        summary: `Invoiced unit price (${formatINR(invPrice)}) differs from agreed PO price (${formatINR(poPrice)}) by ${priceDeltaPerUnit > 0 ? "+" : ""}${formatINR(priceDeltaPerUnit)}/unit (${priceDeltaPerUnit > 0 ? "+" : ""}${pct}%).`,
        formula: `${invQty} invoiced units × (${formatINR(invPrice)} − ${formatINR(poPrice)}) = ${formatINR(priceVarianceAmount)}`,
        amountImpact: Math.max(0, priceVarianceAmount),
      });

      explanationLines.push(
        `Price variance: Unit rate billed at ${formatINR(invPrice)} vs agreed PO rate ${formatINR(poPrice)} (+${formatINR(priceDeltaPerUnit)}/unit across ${invQty} invoiced units = ${formatINR(priceVarianceAmount)}).`
      );
    }
  }

  // Deterministic anti-double-counting exposure assignment
  let potentialExposure = 0;
  let exposureCategory: ExposureCategory = "none";

  if (duplicateOfTransactionId) {
    potentialExposure = invoicedAmount;
    exposureCategory = "duplicate_invoice";
  } else if (missingDocs.length > 0) {
    potentialExposure = invoicedAmount > 0 ? invoicedAmount : poAmount;
    exposureCategory = "disputed_unverified";
  } else if (discrepancies.some((d) => d.type === "product_mismatch")) {
    potentialExposure = invoicedAmount;
    exposureCategory = "disputed_unverified";
  } else if (tx.po && tx.invoice && tx.grn) {
    const netVariance = Math.max(0, invoicedAmount - expectedPayableAtPoPrice);
    if (netVariance > 0) {
      potentialExposure = netVariance;
      exposureCategory = "overbilling";
      if (discrepancies.length > 1) {
        explanationLines.push(
          `Combined benchmark check: ${formatINR(invoicedAmount)} invoiced − (${receivedQty} received × ${formatINR(tx.po.unitPrice)} PO price) = ${formatINR(netVariance)} potential exposure (pre-payment, not confirmed loss).`
        );
      }
    }
  }

  const discrepancyTypes = Array.from(
    new Set(discrepancies.map((d) => d.type))
  );

  return {
    isFlagged: discrepancies.length > 0,
    discrepancyTypes,
    discrepancies,
    potentialExposure,
    exposureCategory,
    expectedPayableAtPoPrice,
    invoicedAmount,
    poAmount,
    overbillingBreakdown: {
      quantityVarianceAmount,
      priceVarianceAmount,
      unreceivedUnits,
      priceDeltaPerUnit,
    },
    duplicateOfTransactionId,
    explanationLines,
  };
}

export function enrichTransactions(
  transactions: ProcurementTransaction[],
  suppliers: Supplier[]
): EnrichedTransaction[] {
  const supplierMap = new Map(suppliers.map((s) => [s.id, s]));
  const invoicePrimaryLookup = buildInvoicePrimaryLookup(transactions);

  return transactions.map((tx) => {
    const supplier = supplierMap.get(tx.supplierId) ?? suppliers[0];
    const analysis = analyzeThreeWayMatch(
      tx,
      transactions,
      invoicePrimaryLookup
    );

    const isResolved = tx.resolutionStatus === "Resolved";
    const confirmedLoss =
      isResolved && tx.resolution ? tx.resolution.confirmedLossAmount : 0;
    const activeExposure = isResolved ? 0 : analysis.potentialExposure;

    return {
      ...tx,
      supplier,
      analysis,
      activeExposure,
      confirmedLoss,
    };
  });
}

export function computeSupplierRiskDna(
  suppliers: Supplier[],
  enrichedTransactions: EnrichedTransaction[]
): SupplierRiskDna[] {
  // Group transactions once in O(N) instead of filtering inside suppliers.map O(S*N)
  const txBySupplier = new Map<string, EnrichedTransaction[]>();
  for (const tx of enrichedTransactions) {
    const list = txBySupplier.get(tx.supplierId);
    if (list) {
      list.push(tx);
    } else {
      txBySupplier.set(tx.supplierId, [tx]);
    }
  }

  // Compute total portfolio spend across all suppliers for concentration risk calculation
  const spendBySupplier = new Map<string, number>();
  for (const supplier of suppliers) {
    const supTxns = txBySupplier.get(supplier.id) ?? [];
    const txSpend = supTxns.reduce(
      (sum, t) =>
        sum +
        (t.analysis.invoicedAmount > 0
          ? t.analysis.invoicedAmount
          : t.analysis.poAmount),
      0
    );
    const effectiveSpend =
      supTxns.length > 0 ? txSpend : (supplier.reportedTotalSpend ?? 0);
    spendBySupplier.set(supplier.id, effectiveSpend);
  }

  const totalPortfolioSpend = Array.from(spendBySupplier.values()).reduce(
    (sum, val) => sum + val,
    0
  );

  return suppliers.map((supplier) => {
    const supTxns = txBySupplier.get(supplier.id) ?? [];

    const isSummaryOnly = Boolean(supplier.isSummaryOnly && supTxns.length === 0);
    const totalTransactions = isSummaryOnly
      ? (supplier.reportedTransactionCount ?? 0)
      : supTxns.length;
    const flaggedTxns = supTxns.filter((t) => t.analysis.isFlagged);
    const flaggedTransactions = isSummaryOnly
      ? Math.min(totalTransactions, supplier.reportedFlaggedCount ?? 0)
      : flaggedTxns.length;
    const matchedTransactions = Math.max(
      0,
      totalTransactions - flaggedTransactions
    );
    const openFlaggedTransactions = isSummaryOnly
      ? flaggedTransactions
      : flaggedTxns.filter((t) => t.resolutionStatus !== "Resolved").length;

    const discrepancyRate =
      totalTransactions > 0
        ? (flaggedTransactions / totalTransactions) * 100
        : 0;

    const patternCounts = new Map<DiscrepancyType, number>();
    for (const tx of flaggedTxns) {
      for (const dtype of tx.analysis.discrepancyTypes) {
        patternCounts.set(dtype, (patternCounts.get(dtype) ?? 0) + 1);
      }
    }

    const recurringPatterns = Array.from(patternCounts.entries())
      .map(([type, count]) => ({
        type,
        label: DISCREPANCY_LABELS[type],
        count,
      }))
      .sort((a, b) => b.count - a.count);

    const potentialExposure = isSummaryOnly
      ? (supplier.reportedExposure ?? 0)
      : supTxns.reduce((sum, t) => sum + t.activeExposure, 0);
    const confirmedLoss = supTxns.reduce((sum, t) => sum + t.confirmedLoss, 0);
    const totalSpend = spendBySupplier.get(supplier.id) ?? 0;
    const concentrationSharePercent =
      totalPortfolioSpend > 0 ? (totalSpend / totalPortfolioSpend) * 100 : 0;

    // Cross-order SKU unit price variation analysis (even when matched to PO)
    const skuUnitPrices = new Map<string, number[]>();
    for (const tx of supTxns) {
      const sku = tx.invoice?.itemCode ?? tx.po?.itemCode;
      const unitPrice = tx.invoice?.unitPrice ?? tx.po?.unitPrice ?? 0;
      if (sku && unitPrice > 0) {
        const list = skuUnitPrices.get(sku) ?? [];
        list.push(unitPrice);
        skuUnitPrices.set(sku, list);
      }
    }
    const priceDriftSkus: string[] = [];
    for (const [sku, prices] of skuUnitPrices.entries()) {
      if (prices.length >= 2) {
        const minP = Math.min(...prices);
        const maxP = Math.max(...prices);
        if (minP > 0 && (maxP - minP) / minP >= 0.1) {
          priceDriftSkus.push(
            `${sku} (${formatINR(minP)}–${formatINR(maxP)}/unit, +${(((maxP - minP) / minP) * 100).toFixed(0)}%)`
          );
        }
      }
    }

    const priceVarianceCount =
      (patternCounts.get("unit_price_mismatch") ?? 0) + priceDriftSkus.length;
    const duplicateInvoiceCount = patternCounts.get("duplicate_invoice") ?? 0;

    // Payment irregularities: Marked Paid despite missing GRN / active discrepancy, or paidAmount > invoicedAmount
    const paymentIrregularities: string[] = [];
    for (const tx of supTxns) {
      const payStat = (tx.paymentStatus ?? "").toLowerCase();
      const isPaid = payStat.includes("paid") && !payStat.includes("unpaid");
      if (isPaid && tx.analysis.isFlagged) {
        paymentIrregularities.push(
          `${tx.id} marked "${tx.paymentStatus}" despite ${tx.analysis.discrepancies.map((d) => d.label).join(" + ")}`
        );
      } else if (
        typeof tx.paidAmount === "number" &&
        tx.analysis.invoicedAmount > 0 &&
        tx.paidAmount > tx.analysis.invoicedAmount + 1
      ) {
        paymentIrregularities.push(
          `${tx.id} paid amount (${formatINR(tx.paidAmount)}) exceeds invoiced (${formatINR(tx.analysis.invoicedAmount)})`
        );
      }
    }

    // Unusual transaction value patterns (>2.5x median spend within supplier with >= 3 txns)
    const txAmounts = supTxns
      .map((t) =>
        t.analysis.invoicedAmount > 0 ? t.analysis.invoicedAmount : t.analysis.poAmount
      )
      .filter((a) => a > 0)
      .sort((a, b) => a - b);
    const unusualValueTxIds: string[] = [];
    if (txAmounts.length >= 3) {
      const median = txAmounts[Math.floor(txAmounts.length / 2)];
      if (median > 0) {
        for (const tx of supTxns) {
          const amt =
            tx.analysis.invoicedAmount > 0
              ? tx.analysis.invoicedAmount
              : tx.analysis.poAmount;
          if (amt >= median * 2.5) {
            unusualValueTxIds.push(`${tx.id} (${formatINR(amt)} vs ${formatINR(median)} median)`);
          }
        }
      }
    }

    const confirmedInconsistencies: string[] = [];
    const potentialRisks: string[] = [];

    if (isSummaryOnly) {
      if (flaggedTransactions > 0) {
        confirmedInconsistencies.push(
          `${flaggedTransactions} of ${totalTransactions} reported transactions (${discrepancyRate.toFixed(1)}%) were flagged in the uploaded supplier dataset.`
        );
      }
      if (!supplier.gstin || supplier.gstin === "Not Provided") {
        potentialRisks.push(
          "Missing GSTIN / Tax registration identifier in uploaded supplier record."
        );
      }
      if (!supplier.paymentTerms || supplier.paymentTerms === "Not Specified") {
        potentialRisks.push(
          "Payment terms not specified in uploaded supplier record."
        );
      }
    } else if (flaggedTransactions === 0) {
      confirmedInconsistencies.push(
        `Zero confirmed 3-way matching inconsistencies across ${totalTransactions} recorded transactions.`
      );
    } else {
      confirmedInconsistencies.push(
        `${flaggedTransactions} of ${totalTransactions} transactions (${discrepancyRate.toFixed(1)}%) exhibit verifiable 3-way matching variances totaling ${formatINR(potentialExposure)} in active pre-payment exposure.`
      );
      for (const pattern of recurringPatterns) {
        confirmedInconsistencies.push(
          `${pattern.label} documented in ${pattern.count} transaction${pattern.count > 1 ? "s" : ""}.`
        );
      }
      for (const irr of paymentIrregularities) {
        confirmedInconsistencies.push(`Payment irregularity: ${irr}.`);
      }
    }

    if (concentrationSharePercent >= 35 && suppliers.length > 1) {
      potentialRisks.push(
        `Spend concentration risk: supplier accounts for ${concentrationSharePercent.toFixed(1)}% (${formatINR(totalSpend)}) of total portfolio procurement spend.`
      );
    }
    if (priceDriftSkus.length > 0) {
      potentialRisks.push(
        `Cross-order unit price variation detected on ${priceDriftSkus.join("; ")}.`
      );
    }
    if (unusualValueTxIds.length > 0) {
      potentialRisks.push(
        `Unusual transaction value spike (>2.5× supplier median): ${unusualValueTxIds.join(", ")}.`
      );
    }
    if (
      potentialRisks.length === 0 &&
      flaggedTransactions === 0 &&
      !isSummaryOnly
    ) {
      potentialRisks.push(
        "No concentration, price volatility, or payment timing anomalies observed in current dataset."
      );
    }

    // Deterministic transparent risk score (0-100)
    const rateComponent = Math.min(45, discrepancyRate * 0.9);
    const duplicateComponent = Math.min(18, duplicateInvoiceCount * 12);
    const paymentComponent = Math.min(15, paymentIrregularities.length * 10);
    const priceDriftComponent = Math.min(
      12,
      (patternCounts.get("unit_price_mismatch") ?? 0) * 5 + priceDriftSkus.length * 6
    );
    const concentrationComponent =
      suppliers.length > 1 && concentrationSharePercent >= 50
        ? 10
        : suppliers.length > 1 && concentrationSharePercent >= 35
        ? 6
        : 0;
    const missingComplianceComponent =
      isSummaryOnly && (!supplier.gstin || supplier.gstin === "Not Provided") ? 8 : 0;

    const riskScore = Math.min(
      100,
      Math.round(
        rateComponent +
          duplicateComponent +
          paymentComponent +
          priceDriftComponent +
          concentrationComponent +
          missingComplianceComponent
      )
    );

    let riskCategory: RiskCategory = "Low Risk";
    if (riskScore >= 70) {
      riskCategory = "Critical Review";
    } else if (riskScore >= 45) {
      riskCategory = "High Risk";
    } else if (riskScore >= 20) {
      riskCategory = "Moderate Risk";
    }

    let reviewPriority: ReviewPriority = "Routine";
    if (
      discrepancyRate >= 25 ||
      openFlaggedTransactions >= 3 ||
      riskScore >= 55
    ) {
      reviewPriority = "High Priority";
    } else if (
      discrepancyRate >= 4 ||
      openFlaggedTransactions >= 1 ||
      riskScore >= 25
    ) {
      reviewPriority = "Elevated";
    }

    const evidenceSummary: string[] = [];
    if (isSummaryOnly) {
      evidenceSummary.push(
        `Uploaded supplier summary reports ${totalTransactions} transactions with ${flaggedTransactions} flagged (${discrepancyRate.toFixed(1)}%) and ${formatINR(totalSpend)} total spend.`
      );
      if (concentrationSharePercent >= 35 && suppliers.length > 1) {
        evidenceSummary.push(
          `Concentration share: ${concentrationSharePercent.toFixed(1)}% of total uploaded supplier spend.`
        );
      }
      if (!supplier.gstin || supplier.gstin === "Not Provided") {
        evidenceSummary.push("GSTIN / tax identifier missing in uploaded supplier record.");
      }
    } else if (flaggedTransactions === 0) {
      evidenceSummary.push(
        `All ${totalTransactions} recorded transactions matched 3-way verification rules (PO, Invoice, and GRN) with zero price, quantity, or SKU variances.`
      );
      if (concentrationSharePercent >= 35 && suppliers.length > 1) {
        evidenceSummary.push(
          `Note: Supplier represents ${concentrationSharePercent.toFixed(1)}% of total procurement spend (concentration monitoring recommended).`
        );
      } else {
        evidenceSummary.push(
          "No duplicate invoice submissions, missing receipt records, or payment irregularities observed in current audit history."
        );
      }
    } else {
      evidenceSummary.push(
        `${flaggedTransactions} of ${totalTransactions} transactions (${discrepancyRate.toFixed(1)}%) exhibited verifiable 3-way matching variances.`
      );
      for (const pattern of recurringPatterns) {
        evidenceSummary.push(
          `${pattern.label} documented in ${pattern.count} transaction${pattern.count > 1 ? "s" : ""}.`
        );
      }
      evidenceSummary.push(
        `Active pre-payment exposure under review stands at ${formatINR(potentialExposure)} (potential discrepancy, not confirmed loss).`
      );
    }

    return {
      supplier,
      totalTransactions,
      matchedTransactions,
      flaggedTransactions,
      openFlaggedTransactions,
      discrepancyRate,
      recurringPatterns,
      potentialExposure,
      confirmedLoss,
      reviewPriority,
      evidenceSummary,
      riskScore,
      riskCategory,
      totalSpend,
      concentrationSharePercent,
      priceVarianceCount,
      duplicateInvoiceCount,
      paymentIrregularityCount: paymentIrregularities.length,
      unusualPatternCount: unusualValueTxIds.length,
      confirmedInconsistencies,
      potentialRisks,
    };
  });
}
