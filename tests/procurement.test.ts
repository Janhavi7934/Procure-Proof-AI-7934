import test from "node:test";
import assert from "node:assert/strict";
import { csvEscape, formatINR } from "../src/utils/formatters";
import {
  buildColumnMappings,
  parseCsvMatrix,
  processUploadedRecords,
  readUploadedTabularFile,
  SAMPLE_SUPPLIERS_CSV,
  SAMPLE_TRANSACTIONS_CSV,
} from "../src/utils/datasetParser";
import {
  computeSupplierRiskDna,
  enrichTransactions,
} from "../src/utils/matchingEngine";
import {
  computePortfolioSnapshot,
  generateDeterministicCopilotResponse,
} from "../src/utils/copilotFallback";
import { generateDatasetRecommendations } from "../src/utils/recommendationsEngine";
import { DEMO_SUPPLIERS, INITIAL_TRANSACTIONS } from "../src/data/demoData";
import { ProcurementTransaction, Supplier } from "../src/types/procurement";

function parseCsvToDataset(fileName: string, csvText: string) {
  const matrix = parseCsvMatrix(csvText);
  const headers = matrix[0];
  const rawRows = matrix.slice(1).map((cells) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = cells[i] ?? "";
    });
    return obj;
  });
  const columnMappings = buildColumnMappings(headers, rawRows);
  return processUploadedRecords({
    fileName,
    fileSizeBytes: Buffer.byteLength(csvText, "utf8"),
    fileType: "csv",
    headers,
    rawRows,
    columnMappings,
  });
}

test("Security: csvEscape neutralizes spreadsheet formula injection", () => {
  assert.equal(csvEscape("=SUM(A1:A5)"), "'=SUM(A1:A5)");
  assert.equal(csvEscape("+cmd|'/C calc'!A0"), "'+cmd|'/C calc'!A0");
  assert.equal(csvEscape("-1+1"), "'-1+1");
  assert.equal(csvEscape("@SUM(1,1)"), '"@SUM(1,1)"'.replace('"@', '"\'@'));
  assert.equal(csvEscape("  =HYPERLINK()"), "'  =HYPERLINK()");
  assert.equal(csvEscape('Normal, "Text"'), '"Normal, ""Text"""');
});

test("Security: readUploadedTabularFile blocks prototype pollution headers and binary .xls", async () => {
  const maliciousCsv =
    "__proto__,constructor,prototype,Supplier_Name,PO_Number\npolluted,x,y,Acme Corp,PO-101";
  const file = new File([maliciousCsv], "malicious.csv", { type: "text/csv" });
  const parsed = await readUploadedTabularFile(file);

  assert.equal(parsed.headers.includes("__proto__"), false);
  assert.equal(parsed.headers.includes("constructor"), false);
  assert.equal(parsed.headers.includes("prototype"), false);
  assert.equal(({} as Record<string, unknown>)["polluted"], undefined);

  const biffBytes = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0x00, 0x00, 0x00, 0x00]);
  const biffFile = new File([biffBytes], "legacy.xls", {
    type: "application/vnd.ms-excel",
  });
  await assert.rejects(
    () => readUploadedTabularFile(biffFile),
    /Legacy binary Excel/
  );
});

test("Parser: supports semicolon delimiters, multiline quoted fields, and non-destructive validation", () => {
  const csv = [
    "Transaction_ID;Date;Supplier_ID;Supplier_Name;PO_Number;PO_Qty;PO_Unit_Price;Invoice_Number;Invoiced_Qty;Invoiced_Unit_Price;GRN_Number;Received_Qty;Payment_Status",
    'TXN-1;2026-12-01;SUP-1;"Alpha ""Metals"" Ltd";PO-1;100;bad_price;INV-1;110;500;GRN-1;90;Paid',
    "TXN-1;not-a-date;;Alpha Metals Ltd;PO-2;50;200;INV-1;50;200;;0;Pending",
  ].join("\n");

  const record = parseCsvToDataset("semicolon.csv", csv);
  assert.equal(record.totalRecords, 2);
  assert.equal(record.transactions.length, 2);
  assert.equal(record.processingStatus, "Completed with Warnings");
  assert.ok(record.validationSummary.duplicateCount >= 1);
  assert.ok(record.validationSummary.invalidEntryCount >= 2);
});

test("3-Way Matching & Anti-Double-Counting: demo dataset & uploaded sample transactions", () => {
  const demoEnriched = enrichTransactions(INITIAL_TRANSACTIONS, DEMO_SUPPLIERS);
  const demoDna = computeSupplierRiskDna(DEMO_SUPPLIERS, demoEnriched);
  const demoSnap = computePortfolioSnapshot(demoEnriched, demoDna);

  assert.equal(demoSnap.totalTransactions, 47);
  assert.equal(
    demoSnap.totalPotentialExposure,
    demoSnap.overbillingExposure +
      demoSnap.duplicateInvoiceExposure +
      demoSnap.disputedUnverifiedExposure
  );

  const sampleRecord = parseCsvToDataset(
    "sample_transactions.csv",
    SAMPLE_TRANSACTIONS_CSV
  );
  const sampleEnriched = enrichTransactions(
    sampleRecord.transactions,
    sampleRecord.suppliers
  );
  const sampleDna = computeSupplierRiskDna(sampleRecord.suppliers, sampleEnriched);
  const sampleSnap = computePortfolioSnapshot(sampleEnriched, sampleDna);

  assert.equal(sampleSnap.totalTransactions, 8);
  assert.equal(sampleSnap.matchedTransactions, 4);
  assert.equal(sampleSnap.flaggedTransactions, 4);
  assert.equal(sampleSnap.overbillingExposure, 119900);
  assert.equal(sampleSnap.duplicateInvoiceExposure, 60000);
  assert.equal(sampleSnap.totalPotentialExposure, 179900);

  const topRisk = [...sampleDna].sort((a, b) => b.riskScore - a.riskScore)[0];
  assert.equal(topRisk.supplier.name, "Deccan Industrial Fasteners");
  assert.ok(topRisk.riskScore >= 70 && topRisk.riskScore <= 100);
  assert.equal(topRisk.riskCategory, "Critical Review");
  assert.ok(topRisk.confirmedInconsistencies.length > 0);
});

test("Supplier-Summary-Only Upload: computes portfolio without fabricating line-item transactions", () => {
  const supRecord = parseCsvToDataset(
    "sample_suppliers.csv",
    SAMPLE_SUPPLIERS_CSV
  );
  assert.equal(supRecord.datasetCategory, "supplier");
  assert.equal(supRecord.transactions.length, 0);

  const enriched = enrichTransactions(supRecord.transactions, supRecord.suppliers);
  const dna = computeSupplierRiskDna(supRecord.suppliers, enriched);
  const snap = computePortfolioSnapshot(enriched, dna);

  assert.equal(snap.totalSuppliers, 4);
  assert.equal(snap.totalTransactions, 63);
  assert.equal(snap.flaggedTransactions, 10);
  assert.equal(snap.totalSpend, 5400000);
});

test("Recommendations & Copilot Fallback: distinguishes confirmed vs potential risks", () => {
  const sampleRecord = parseCsvToDataset(
    "sample_transactions.csv",
    SAMPLE_TRANSACTIONS_CSV
  );
  const enriched = enrichTransactions(
    sampleRecord.transactions,
    sampleRecord.suppliers
  );
  const dna = computeSupplierRiskDna(sampleRecord.suppliers, enriched);

  const findings = generateDatasetRecommendations({
    transactions: enriched,
    supplierRiskDna: dna,
    validationSummary: sampleRecord.validationSummary,
  });

  assert.ok(
    findings.some((f) => f.distinction === "Confirmed Inconsistency")
  );
  assert.ok(
    findings.some((f) => f.distinction === "Potential Risk Requiring Investigation")
  );

  const response = generateDeterministicCopilotResponse(
    "What corrective actions are recommended for this dataset?",
    enriched,
    dna,
    enriched[2].id,
    dna[0].supplier.id,
    "sample_transactions.csv",
    sampleRecord.validationSummary
  );
  assert.ok(response.includes("sample_transactions.csv"));
  assert.ok(response.includes("Deccan Industrial Fasteners"));
  assert.ok(formatINR(179900).includes("1,79,900"));
});

test("Efficiency: O(N) matching & risk aggregation processes 2,000 records quickly", () => {
  const suppliers: Supplier[] = [
    {
      id: "SUP-1",
      code: "SUP-1",
      name: "Supplier One",
      category: "Industrial",
      city: "Pune",
      gstin: "27AAAAA0000A1Z5",
      paymentTerms: "Net 30",
      accountManager: "Audit",
    },
    {
      id: "SUP-2",
      code: "SUP-2",
      name: "Supplier Two",
      category: "Components",
      city: "Chennai",
      gstin: "33BBBBB0000B1Z5",
      paymentTerms: "Net 30",
      accountManager: "Audit",
    },
  ];

  const bulk: ProcurementTransaction[] = Array.from({ length: 2000 }, (_, i) => ({
    id: `TXN-BULK-${i}`,
    date: "2026-12-01",
    supplierId: i % 2 === 0 ? "SUP-1" : "SUP-2",
    department: "Operations",
    po: {
      number: `PO-${i}`,
      date: "2026-12-01",
      itemCode: "SKU-1",
      itemName: "Widget",
      quantity: 10,
      unitPrice: 100,
      totalAmount: 1000,
    },
    invoice: {
      number: i === 1500 ? "INV-0" : `INV-${i}`,
      date: "2026-12-01",
      itemCode: "SKU-1",
      itemName: "Widget",
      quantity: i % 10 === 0 ? 11 : 10,
      unitPrice: 100,
      totalAmount: i % 10 === 0 ? 1100 : 1000,
    },
    grn: {
      number: `GRN-${i}`,
      date: "2026-12-01",
      itemCode: "SKU-1",
      itemName: "Widget",
      receivedQuantity: 10,
    },
    resolutionStatus: i % 10 === 0 || i === 1500 ? "Open" : "Matched",
    notes: [],
  }));

  const start = performance.now();
  const enriched = enrichTransactions(bulk, suppliers);
  const dna = computeSupplierRiskDna(suppliers, enriched);
  const snap = computePortfolioSnapshot(enriched, dna);
  const elapsedMs = performance.now() - start;

  assert.equal(enriched.length, 2000);
  assert.equal(snap.duplicateInvoiceExposure, 1100);
  assert.ok(elapsedMs < 400, `Expected <400ms, got ${elapsedMs.toFixed(1)}ms`);
});
