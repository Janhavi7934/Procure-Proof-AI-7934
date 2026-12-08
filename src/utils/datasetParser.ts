import type { CellValue, Row, Sheet } from "read-excel-file/browser";
import {
  CanonicalColumnKey,
  ColumnMappingEntry,
  DatasetCategory,
  ParsedDatasetRow,
  ProcurementTransaction,
  Supplier,
  UploadedDatasetRecord,
  ValidationIssue,
  ValidationSummary,
} from "../types/procurement";

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_UPLOAD_ROWS = 25000;
const BLOCKED_HEADER_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const CANONICAL_COLUMN_LABELS: Record<CanonicalColumnKey, string> = {
  transactionId: "Transaction ID",
  date: "Transaction / Invoice Date",
  supplierId: "Supplier ID",
  supplierName: "Supplier Name",
  department: "Department / Cost Center",
  category: "Supplier / Spend Category",
  city: "City / Location",
  gstin: "GSTIN / Tax ID",
  paymentTerms: "Payment Terms",
  accountManager: "Account Manager",
  poNumber: "PO Number",
  poQty: "PO Quantity",
  poUnitPrice: "PO Unit Price",
  poTotal: "PO Total Amount",
  invoiceNumber: "Invoice Number",
  invoiceQty: "Invoiced Quantity",
  invoiceUnitPrice: "Invoiced Unit Price",
  invoiceTotal: "Invoice / Transaction Amount",
  grnNumber: "GRN / Receipt Number",
  receivedQty: "GRN Received Quantity",
  itemCode: "SKU / Item Code",
  itemName: "Item Description",
  paymentStatus: "Payment Status",
  paidAmount: "Paid Amount",
  reportedTxCount: "Supplier Txn Count",
  reportedFlaggedCount: "Supplier Flagged Count",
};

const EXACT_HEADER_ALIASES: Record<string, CanonicalColumnKey> = {
  transactionid: "transactionId",
  txnid: "transactionId",
  txid: "transactionId",
  recordid: "transactionId",
  voucherid: "transactionId",
  voucherno: "transactionId",
  date: "date",
  txndate: "date",
  transactiondate: "date",
  invoicedate: "date",
  podate: "date",
  postingdate: "date",
  supplierid: "supplierId",
  suppliercode: "supplierId",
  vendorid: "supplierId",
  vendorcode: "supplierId",
  partycode: "supplierId",
  suppliername: "supplierName",
  supplier: "supplierName",
  vendorname: "supplierName",
  vendor: "supplierName",
  partyname: "supplierName",
  department: "department",
  costcenter: "department",
  dept: "department",
  businessunit: "department",
  category: "category",
  spendcategory: "category",
  suppliercategory: "category",
  commodity: "category",
  city: "city",
  location: "city",
  region: "city",
  gstin: "gstin",
  taxid: "gstin",
  vatid: "gstin",
  paymentterms: "paymentTerms",
  terms: "paymentTerms",
  creditterms: "paymentTerms",
  accountmanager: "accountManager",
  contactperson: "accountManager",
  ponumber: "poNumber",
  pono: "poNumber",
  poid: "poNumber",
  purchaseorder: "poNumber",
  purchaseorderno: "poNumber",
  purchaseordernumber: "poNumber",
  poqty: "poQty",
  poquantity: "poQty",
  orderedqty: "poQty",
  orderedquantity: "poQty",
  qtyordered: "poQty",
  quantity: "poQty",
  pounitprice: "poUnitPrice",
  poprice: "poUnitPrice",
  porate: "poUnitPrice",
  agreedprice: "poUnitPrice",
  contractprice: "poUnitPrice",
  unitprice: "poUnitPrice",
  pototal: "poTotal",
  poamount: "poTotal",
  povalue: "poTotal",
  orderedamount: "poTotal",
  invoicenumber: "invoiceNumber",
  invoiceno: "invoiceNumber",
  invno: "invoiceNumber",
  invnumber: "invoiceNumber",
  invoiceid: "invoiceNumber",
  billno: "invoiceNumber",
  billnumber: "invoiceNumber",
  invoiceqty: "invoiceQty",
  invoicedqty: "invoiceQty",
  invoicequantity: "invoiceQty",
  billedqty: "invoiceQty",
  billedquantity: "invoiceQty",
  invoiceunitprice: "invoiceUnitPrice",
  invoicedunitprice: "invoiceUnitPrice",
  invoicedprice: "invoiceUnitPrice",
  billedprice: "invoiceUnitPrice",
  billedrate: "invoiceUnitPrice",
  invoicerate: "invoiceUnitPrice",
  invoicetotal: "invoiceTotal",
  invoiceamount: "invoiceTotal",
  billedamount: "invoiceTotal",
  totalamount: "invoiceTotal",
  transactionvalue: "invoiceTotal",
  transactionamount: "invoiceTotal",
  amount: "invoiceTotal",
  totalspend: "invoiceTotal",
  spend: "invoiceTotal",
  grnnumber: "grnNumber",
  grnno: "grnNumber",
  grnid: "grnNumber",
  receiptno: "grnNumber",
  receiptnumber: "grnNumber",
  deliverynote: "grnNumber",
  receivedqty: "receivedQty",
  receivedquantity: "receivedQty",
  grnqty: "receivedQty",
  grnquantity: "receivedQty",
  deliveredqty: "receivedQty",
  qtyreceived: "receivedQty",
  itemcode: "itemCode",
  sku: "itemCode",
  skucode: "itemCode",
  productcode: "itemCode",
  materialcode: "itemCode",
  partno: "itemCode",
  itemname: "itemName",
  itemdescription: "itemName",
  productname: "itemName",
  description: "itemName",
  materialname: "itemName",
  paymentstatus: "paymentStatus",
  settlementstatus: "paymentStatus",
  paidstatus: "paymentStatus",
  paidamount: "paidAmount",
  amountpaid: "paidAmount",
  totaltransactions: "reportedTxCount",
  transactioncount: "reportedTxCount",
  txcount: "reportedTxCount",
  flaggedtransactions: "reportedFlaggedCount",
  flaggedcount: "reportedFlaggedCount",
  discrepancycount: "reportedFlaggedCount",
};

function normalizeHeaderToken(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function detectFuzzyMapping(header: string): CanonicalColumnKey | null {
  const norm = normalizeHeaderToken(header);
  if (!norm) return null;
  if (EXACT_HEADER_ALIASES[norm]) {
    return EXACT_HEADER_ALIASES[norm];
  }

  if (norm.includes("supplier") && (norm.includes("id") || norm.includes("code")))
    return "supplierId";
  if (norm.includes("vendor") && (norm.includes("id") || norm.includes("code")))
    return "supplierId";
  if (norm.includes("supplier") || norm.includes("vendor")) return "supplierName";
  if (norm.includes("gst") || norm.includes("taxid")) return "gstin";
  if (norm.includes("po") && (norm.includes("num") || norm.includes("no") || norm.includes("id")))
    return "poNumber";
  if (norm.includes("po") && norm.includes("qty")) return "poQty";
  if (norm.includes("po") && (norm.includes("price") || norm.includes("rate")))
    return "poUnitPrice";
  if (norm.includes("po") && (norm.includes("total") || norm.includes("amt") || norm.includes("amount")))
    return "poTotal";
  if (norm.includes("inv") && (norm.includes("num") || norm.includes("no") || norm.includes("id")))
    return "invoiceNumber";
  if (norm.includes("inv") && norm.includes("qty")) return "invoiceQty";
  if (norm.includes("inv") && (norm.includes("price") || norm.includes("rate")))
    return "invoiceUnitPrice";
  if (norm.includes("inv") && (norm.includes("total") || norm.includes("amt") || norm.includes("amount")))
    return "invoiceTotal";
  if (norm.includes("grn") && (norm.includes("num") || norm.includes("no") || norm.includes("id")))
    return "grnNumber";
  if (norm.includes("receiv") && (norm.includes("qty") || norm.includes("quant")))
    return "receivedQty";
  if (norm.includes("sku") || norm.includes("itemcode") || norm.includes("part"))
    return "itemCode";
  if (norm.includes("item") || norm.includes("product") || norm.includes("desc"))
    return "itemName";
  if (norm.includes("paid") && (norm.includes("amt") || norm.includes("amount")))
    return "paidAmount";
  if (norm.includes("payment") && norm.includes("status")) return "paymentStatus";
  if (norm.includes("payment") && norm.includes("term")) return "paymentTerms";
  if (norm.includes("date")) return "date";
  if (norm.includes("spend") || norm.includes("value") || norm.includes("amount"))
    return "invoiceTotal";

  return null;
}

export function buildColumnMappings(
  headers: string[],
  rawRows: Array<Record<string, string>>
): ColumnMappingEntry[] {
  const usedTargets = new Set<CanonicalColumnKey>();

  return headers.map((header) => {
    const norm = normalizeHeaderToken(header);
    const exactMatch = EXACT_HEADER_ALIASES[norm] ?? null;
    const fuzzyMatch = exactMatch ? null : detectFuzzyMapping(header);
    let candidate: CanonicalColumnKey | null = exactMatch ?? fuzzyMatch;

    // Avoid mapping two different columns to the same canonical target automatically
    if (candidate && usedTargets.has(candidate)) {
      candidate = null;
    }
    if (candidate) {
      usedTargets.add(candidate);
    }

    const samples: string[] = [];
    for (const row of rawRows) {
      const val = (row[header] ?? "").trim();
      if (val && !samples.includes(val)) {
        samples.push(val);
        if (samples.length >= 2) break;
      }
    }

    return {
      sourceColumn: header,
      recognizedAs: candidate,
      confidence: exactMatch && candidate ? "exact" : candidate ? "fuzzy" : "unmapped",
      sampleValues: samples,
    };
  });
}

function detectDelimiter(firstLine: string): string {
  const candidates = [",", ";", "\t", "|"];
  let best = ",";
  let bestCount = -1;
  for (const delim of candidates) {
    const count = firstLine.split(delim).length - 1;
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

export function parseCsvMatrix(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!cleaned.trim()) return [];

  const firstNewline = cleaned.indexOf("\n");
  const headerSample = firstNewline === -1 ? cleaned : cleaned.slice(0, firstNewline);
  const delimiter = detectDelimiter(headerSample);

  const matrix: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field.trim());
        field = "";
      } else if (ch === "\n") {
        row.push(field.trim());
        if (row.some((cell) => cell !== "")) {
          matrix.push(row);
        }
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell !== "")) {
    matrix.push(row);
  }

  return matrix;
}

function parseSpreadsheetMlXml(xmlText: string): string[][] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, "application/xml");
  if (doc.querySelector("parsererror")) {
    throw new Error("Invalid XML spreadsheet structure.");
  }
  const rows = Array.from(doc.getElementsByTagName("Row"));
  if (rows.length === 0) {
    throw new Error("No table rows found in XML spreadsheet.");
  }
  const matrix: string[][] = [];
  for (const rowNode of rows) {
    const cells = Array.from(rowNode.getElementsByTagName("Cell"));
    const rowValues: string[] = [];
    let colIdx = 0;
    for (const cell of cells) {
      const idxAttr = cell.getAttribute("ss:Index") || cell.getAttribute("Index");
      if (idxAttr) {
        const target = Math.max(0, parseInt(idxAttr, 10) - 1);
        while (colIdx < target) {
          rowValues.push("");
          colIdx++;
        }
      }
      const dataNode = cell.getElementsByTagName("Data")[0];
      rowValues.push((dataNode?.textContent ?? cell.textContent ?? "").trim());
      colIdx++;
    }
    if (rowValues.some((v) => v !== "")) {
      matrix.push(rowValues);
    }
  }
  return matrix;
}

function cellValueToString(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return "";
    return val.toISOString().slice(0, 10);
  }
  return String(val).trim();
}

export async function readUploadedTabularFile(file: File): Promise<{
  fileType: "csv" | "xlsx" | "xls";
  headers: string[];
  rawRows: Array<Record<string, string>>;
}> {
  if (file.size === 0) {
    throw new Error("The selected file is empty (0 bytes). Please upload a valid CSV or Excel file.");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("File exceeds the 15 MB browser processing limit. Please upload a smaller dataset.");
  }

  const lowerName = file.name.toLowerCase();
  const ext = lowerName.includes(".") ? lowerName.split(".").pop() ?? "" : "";

  let matrix: string[][] = [];
  let fileType: "csv" | "xlsx" | "xls" = "csv";

  if (ext === "csv" || ext === "tsv" || ext === "txt") {
    fileType = "csv";
    const text = await file.text();
    matrix = parseCsvMatrix(text);
  } else if (ext === "xlsx") {
    fileType = "xlsx";
    try {
      const { default: readXlsxFile } = await import("read-excel-file/browser");
      const sheets = await readXlsxFile(file);
      const firstPopulated =
        sheets.find((s: Sheet) => s.data && s.data.length > 0) ?? sheets[0];
      if (!firstPopulated || firstPopulated.data.length === 0) {
        throw new Error("The Excel workbook contains no populated rows.");
      }
      matrix = firstPopulated.data
        .map((row: Row) =>
          row.map((cell: CellValue | null) => cellValueToString(cell))
        )
        .filter((row: string[]) => row.some((cell: string) => cell !== ""));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not parse .xlsx workbook.";
      throw new Error(`Unable to read Excel (.xlsx) file: ${msg}`);
    }
  } else if (ext === "xls") {
    fileType = "xls";
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer.slice(0, 8));
    const isBinaryBiff =
      bytes.length >= 4 &&
      bytes[0] === 0xd0 &&
      bytes[1] === 0xcf &&
      bytes[2] === 0x11 &&
      bytes[3] === 0xe0;

    if (isBinaryBiff) {
      throw new Error(
        "Legacy binary Excel (.xls BIFF8) files are not supported in-browser. Please save the workbook as .xlsx (Excel Workbook) or .csv and re-upload."
      );
    }

    // Many ERP .xls exports are XML Spreadsheet 2003 or delimited text
    const text = new TextDecoder("utf-8").decode(buffer);
    if (text.trim().startsWith("<")) {
      matrix = parseSpreadsheetMlXml(text);
    } else {
      matrix = parseCsvMatrix(text);
    }
  } else {
    throw new Error(
      `Unsupported file format ".${ext || "unknown"}". Please upload a .csv, .xlsx, or compatible .xls file.`
    );
  }

  if (matrix.length < 2) {
    throw new Error(
      "The file must contain a header row and at least one data record."
    );
  }
  if (matrix.length - 1 > MAX_UPLOAD_ROWS) {
    throw new Error(
      `File contains ${matrix.length - 1} rows, exceeding the ${MAX_UPLOAD_ROWS.toLocaleString()} row browser audit limit.`
    );
  }

  const rawHeaders = matrix[0].map((h, idx) => {
    const clean = (h ?? "").trim();
    if (!clean || BLOCKED_HEADER_KEYS.has(clean.toLowerCase())) {
      return `Column_${idx + 1}`;
    }
    return clean;
  });
  // Ensure unique header names
  const seenCounts = new Map<string, number>();
  const headers = rawHeaders.map((h) => {
    const count = seenCounts.get(h) ?? 0;
    seenCounts.set(h, count + 1);
    return count === 0 ? h : `${h}_${count + 1}`;
  });

  const rawRows: Array<Record<string, string>> = [];
  for (let r = 1; r < matrix.length; r++) {
    const rowCells = matrix[r];
    if (!rowCells.some((c) => c.trim() !== "")) continue;
    const record: Record<string, string> = {};
    headers.forEach((h, idx) => {
      Object.defineProperty(record, h, {
        value: (rowCells[idx] ?? "").trim(),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    });
    rawRows.push(record);
  }

  if (rawRows.length === 0) {
    throw new Error("No non-empty data rows were found below the header row.");
  }

  return { fileType, headers, rawRows };
}

function parseNumericValue(raw: string | undefined): {
  valid: boolean;
  empty: boolean;
  value: number;
} {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return { valid: true, empty: true, value: 0 };
  const cleaned = trimmed
    .replace(/[₹$,\s]/g, "")
    .replace(/^(INR|USD|EUR|GBP)/i, "")
    .trim();
  if (!cleaned) return { valid: false, empty: false, value: 0 };
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return { valid: false, empty: false, value: 0 };
  return { valid: true, empty: false, value: num };
}

function normalizeDateString(raw: string | undefined): {
  valid: boolean;
  empty: boolean;
  iso: string;
} {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return { valid: true, empty: true, iso: "2026-12-01" };

  // ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const dt = new Date(trimmed);
    if (!Number.isNaN(dt.getTime())) {
      return { valid: true, empty: false, iso: trimmed };
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const dt = new Date(iso);
      if (!Number.isNaN(dt.getTime())) {
        return { valid: true, empty: false, iso };
      }
    }
  }

  const fallback = new Date(trimmed);
  if (!Number.isNaN(fallback.getTime())) {
    return {
      valid: true,
      empty: false,
      iso: fallback.toISOString().slice(0, 10),
    };
  }

  return { valid: false, empty: false, iso: trimmed };
}

export function inferDatasetCategory(
  mappings: ColumnMappingEntry[],
  preferred?: DatasetCategory
): DatasetCategory {
  if (preferred) return preferred;
  const targets = new Set(
    mappings.map((m) => m.recognizedAs).filter(Boolean) as CanonicalColumnKey[]
  );

  const hasPoOrGrn =
    targets.has("poNumber") ||
    targets.has("grnNumber") ||
    targets.has("poQty") ||
    targets.has("receivedQty");
  const hasInvoice =
    targets.has("invoiceNumber") ||
    targets.has("invoiceQty") ||
    targets.has("invoiceTotal");
  const hasSupplierRosterMetrics =
    (targets.has("supplierName") || targets.has("supplierId")) &&
    !targets.has("transactionId") &&
    !targets.has("poNumber") &&
    !targets.has("invoiceNumber");

  if (hasSupplierRosterMetrics) return "supplier";
  if (hasPoOrGrn && hasInvoice) return "procurement";
  if (hasInvoice && !hasPoOrGrn) return "invoice";
  return "transaction";
}

export function processUploadedRecords(params: {
  fileName: string;
  fileSizeBytes: number;
  fileType: "csv" | "xlsx" | "xls";
  headers: string[];
  rawRows: Array<Record<string, string>>;
  columnMappings: ColumnMappingEntry[];
  datasetCategory?: DatasetCategory;
  existingRecordId?: string;
  uploadedAt?: string;
}): UploadedDatasetRecord {
  const {
    fileName,
    fileSizeBytes,
    fileType,
    headers,
    rawRows,
    columnMappings,
    existingRecordId,
    uploadedAt = new Date().toISOString(),
  } = params;

  const category = inferDatasetCategory(columnMappings, params.datasetCategory);

  const targetToHeader = new Map<CanonicalColumnKey, string>();
  for (const m of columnMappings) {
    if (m.recognizedAs && !targetToHeader.has(m.recognizedAs)) {
      targetToHeader.set(m.recognizedAs, m.sourceColumn);
    }
  }

  const getVal = (row: Record<string, string>, key: CanonicalColumnKey): string => {
    const col = targetToHeader.get(key);
    return col ? (row[col] ?? "").trim() : "";
  };

  const recognizedColumns = columnMappings
    .filter((m) => m.recognizedAs !== null)
    .map((m) => `${m.sourceColumn} → ${CANONICAL_COLUMN_LABELS[m.recognizedAs!]}`);
  const unmappedColumns = columnMappings
    .filter((m) => m.recognizedAs === null)
    .map((m) => m.sourceColumn);

  const hasAnyRecognizedKeyField =
    targetToHeader.has("supplierName") ||
    targetToHeader.has("supplierId") ||
    targetToHeader.has("invoiceNumber") ||
    targetToHeader.has("poNumber") ||
    targetToHeader.has("transactionId") ||
    targetToHeader.has("invoiceTotal") ||
    targetToHeader.has("poTotal");

  if (!hasAnyRecognizedKeyField) {
    throw new Error(
      "No recognizable procurement columns (such as Supplier Name/ID, Transaction ID, PO Number, Invoice Number, or Amount) were detected in this file. Please map at least one core column or use a standard procurement CSV/XLSX template."
    );
  }

  const seenTxnIds = new Map<string, number>();
  const seenInvoiceNumbers = new Map<string, number>();
  const seenSupplierRosterKeys = new Map<string, number>();

  const supplierMap = new Map<string, Supplier>();
  const transactions: ProcurementTransaction[] = [];
  const previewRows: ParsedDatasetRow[] = [];
  const allIssues: ValidationIssue[] = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 2; // 1-indexed spreadsheet row (header is row 1)
    const rowIssues: ValidationIssue[] = [];

    const rawSupId = getVal(raw, "supplierId");
    const rawSupName = getVal(raw, "supplierName");
    const rawTxnId = getVal(raw, "transactionId");
    const rawDate = getVal(raw, "date");
    const rawDept = getVal(raw, "department");
    const rawCat = getVal(raw, "category");
    const rawCity = getVal(raw, "city");
    const rawGstin = getVal(raw, "gstin");
    const rawTerms = getVal(raw, "paymentTerms");
    const rawManager = getVal(raw, "accountManager");

    const rawPoNum = getVal(raw, "poNumber");
    const rawPoQty = getVal(raw, "poQty");
    const rawPoPrice = getVal(raw, "poUnitPrice");
    const rawPoTotal = getVal(raw, "poTotal");

    const rawInvNum = getVal(raw, "invoiceNumber");
    const rawInvQty = getVal(raw, "invoiceQty");
    const rawInvPrice = getVal(raw, "invoiceUnitPrice");
    const rawInvTotal = getVal(raw, "invoiceTotal");

    const rawGrnNum = getVal(raw, "grnNumber");
    const rawRecQty = getVal(raw, "receivedQty");

    const rawSku = getVal(raw, "itemCode");
    const rawItemName = getVal(raw, "itemName");
    const rawPayStatus = getVal(raw, "paymentStatus");
    const rawPaidAmt = getVal(raw, "paidAmount");

    const rawReportedTxCount = getVal(raw, "reportedTxCount");
    const rawReportedFlagged = getVal(raw, "reportedFlaggedCount");

    // 1. Missing supplier identification check
    if (!rawSupId && !rawSupName) {
      rowIssues.push({
        rowNumber,
        field: "Supplier",
        severity: "error",
        code: "missing_field",
        message: "Missing both Supplier ID and Supplier Name.",
      });
    }

    // Build stable supplier key & metadata (never drop record)
    const supplierKey = (
      rawSupId ||
      rawSupName.toUpperCase().replace(/[^A-Z0-9]+/g, "-").slice(0, 18) ||
      `SUP-ROW-${rowNumber}`
    ).trim();

    const displaySupplierName =
      rawSupName || (rawSupId ? `Supplier ${rawSupId}` : `Unspecified Supplier (Row ${rowNumber})`);

    const existingSup = supplierMap.get(supplierKey);
    const parsedTxCount = parseNumericValue(rawReportedTxCount);
    const parsedFlaggedCount = parseNumericValue(rawReportedFlagged);
    const parsedInvTotal = parseNumericValue(rawInvTotal);
    const parsedPoTotal = parseNumericValue(rawPoTotal);
    const parsedPaidAmt = parseNumericValue(rawPaidAmt);

    if (!existingSup) {
      supplierMap.set(supplierKey, {
        id: supplierKey,
        code: rawSupId || supplierKey,
        name: displaySupplierName,
        category: rawCat || "General Procurement",
        city: rawCity || "Not Specified",
        gstin: rawGstin || "Not Provided",
        paymentTerms: rawTerms || "Not Specified",
        accountManager: rawManager || "Unassigned",
        isSummaryOnly: category === "supplier",
        reportedTotalSpend:
          category === "supplier" && !parsedInvTotal.empty && parsedInvTotal.valid
            ? parsedInvTotal.value
            : undefined,
        reportedTransactionCount:
          category === "supplier" && !parsedTxCount.empty && parsedTxCount.valid
            ? parsedTxCount.value
            : undefined,
        reportedFlaggedCount:
          category === "supplier" && !parsedFlaggedCount.empty && parsedFlaggedCount.valid
            ? parsedFlaggedCount.value
            : undefined,
      });
    }

    if (category === "supplier") {
      if (seenSupplierRosterKeys.has(supplierKey)) {
        const firstRow = seenSupplierRosterKeys.get(supplierKey)!;
        rowIssues.push({
          rowNumber,
          field: "Supplier ID / Name",
          severity: "warning",
          code: "duplicate_record",
          message: `Duplicate supplier entry for "${supplierKey}" (previously appeared on row ${firstRow}).`,
        });
      } else {
        seenSupplierRosterKeys.set(supplierKey, rowNumber);
      }

      if (!rawGstin && targetToHeader.has("gstin")) {
        rowIssues.push({
          rowNumber,
          field: "GSTIN",
          severity: "warning",
          code: "missing_field",
          message: "Missing supplier GSTIN / Tax ID.",
        });
      }

      if (!parsedInvTotal.valid || parsedInvTotal.value < 0) {
        rowIssues.push({
          rowNumber,
          field: "Spend / Amount",
          severity: "error",
          code: "invalid_value",
          message: `Invalid spend amount "${rawInvTotal}".`,
        });
      }

      if (
        !parsedTxCount.empty &&
        !parsedFlaggedCount.empty &&
        parsedFlaggedCount.value > parsedTxCount.value
      ) {
        rowIssues.push({
          rowNumber,
          field: "Flagged Count",
          severity: "error",
          code: "inconsistent_entry",
          message: `Flagged count (${parsedFlaggedCount.value}) exceeds total transactions (${parsedTxCount.value}).`,
        });
      }

      const supStatus: ParsedDatasetRow["status"] = rowIssues.some(
        (i) => i.severity === "error"
      )
        ? "flagged"
        : rowIssues.length > 0
        ? "warning"
        : "valid";

      previewRows.push({
        rowNumber,
        raw,
        status: supStatus,
        issues: rowIssues,
      });
      allIssues.push(...rowIssues);
      return;
    }

    // Transaction / Procurement / Invoice record validation
    const dateCheck = normalizeDateString(rawDate);
    if (targetToHeader.has("date") && dateCheck.empty) {
      rowIssues.push({
        rowNumber,
        field: "Date",
        severity: "warning",
        code: "missing_field",
        message: "Transaction date is blank; defaulted to 2026-12-01 for chronological grouping.",
      });
    } else if (!dateCheck.valid) {
      rowIssues.push({
        rowNumber,
        field: "Date",
        severity: "error",
        code: "invalid_value",
        message: `Unrecognized date format "${rawDate}".`,
      });
    }

    const txnId = rawTxnId || `UPL-${String(idx + 1).padStart(4, "0")}`;
    if (rawTxnId) {
      if (seenTxnIds.has(rawTxnId)) {
        rowIssues.push({
          rowNumber,
          field: "Transaction ID",
          severity: "warning",
          code: "duplicate_record",
          message: `Duplicate Transaction ID "${rawTxnId}" (first seen at row ${seenTxnIds.get(rawTxnId)}).`,
        });
      } else {
        seenTxnIds.set(rawTxnId, rowNumber);
      }
    }

    if (rawInvNum) {
      const normInv = rawInvNum.toUpperCase();
      if (seenInvoiceNumbers.has(normInv)) {
        rowIssues.push({
          rowNumber,
          field: "Invoice Number",
          severity: "error",
          code: "duplicate_record",
          message: `Duplicate Invoice Number "${rawInvNum}" (first recorded at row ${seenInvoiceNumbers.get(normInv)}).`,
        });
      } else {
        seenInvoiceNumbers.set(normInv, rowNumber);
      }
    } else if (targetToHeader.has("invoiceNumber")) {
      rowIssues.push({
        rowNumber,
        field: "Invoice Number",
        severity: "warning",
        code: "missing_field",
        message: "Invoice number is missing.",
      });
    }

    const poQtyCheck = parseNumericValue(rawPoQty);
    const poPriceCheck = parseNumericValue(rawPoPrice);
    const invQtyCheck = parseNumericValue(rawInvQty);
    const invPriceCheck = parseNumericValue(rawInvPrice);
    const recQtyCheck = parseNumericValue(rawRecQty);

    const numericFields: Array<[string, { valid: boolean; empty: boolean; value: number }, string]> = [
      ["PO Quantity", poQtyCheck, rawPoQty],
      ["PO Unit Price", poPriceCheck, rawPoPrice],
      ["PO Total", parsedPoTotal, rawPoTotal],
      ["Invoiced Quantity", invQtyCheck, rawInvQty],
      ["Invoiced Unit Price", invPriceCheck, rawInvPrice],
      ["Invoice Amount", parsedInvTotal, rawInvTotal],
      ["Received Quantity", recQtyCheck, rawRecQty],
      ["Paid Amount", parsedPaidAmt, rawPaidAmt],
    ];

    for (const [label, parsed, rawStr] of numericFields) {
      if (!parsed.valid) {
        rowIssues.push({
          rowNumber,
          field: label,
          severity: "error",
          code: "invalid_value",
          message: `Non-numeric ${label} value "${rawStr}".`,
        });
      } else if (!parsed.empty && parsed.value < 0) {
        rowIssues.push({
          rowNumber,
          field: label,
          severity: "error",
          code: "invalid_value",
          message: `Negative ${label} value (${parsed.value}).`,
        });
      }
    }

    // Reconcile PO doc
    const hasPoSignals = Boolean(rawPoNum || !poQtyCheck.empty || !poPriceCheck.empty || !parsedPoTotal.empty);
    const effectivePoQty = !poQtyCheck.empty && poQtyCheck.valid ? Math.max(0, poQtyCheck.value) : 1;
    const effectivePoPrice =
      !poPriceCheck.empty && poPriceCheck.valid
        ? Math.max(0, poPriceCheck.value)
        : !parsedPoTotal.empty && parsedPoTotal.valid && effectivePoQty > 0
        ? Math.max(0, parsedPoTotal.value / effectivePoQty)
        : 0;
    const computedPoTotal =
      !parsedPoTotal.empty && parsedPoTotal.valid
        ? Math.max(0, parsedPoTotal.value)
        : effectivePoQty * effectivePoPrice;

    // Reconcile Invoice doc
    const hasInvSignals = Boolean(
      rawInvNum || !invQtyCheck.empty || !invPriceCheck.empty || !parsedInvTotal.empty
    );
    const effectiveInvQty =
      !invQtyCheck.empty && invQtyCheck.valid
        ? Math.max(0, invQtyCheck.value)
        : !poQtyCheck.empty && poQtyCheck.valid
        ? Math.max(0, poQtyCheck.value)
        : 1;

    const effectiveInvPrice =
      !invPriceCheck.empty && invPriceCheck.valid
        ? Math.max(0, invPriceCheck.value)
        : !parsedInvTotal.empty && parsedInvTotal.valid && effectiveInvQty > 0
        ? Math.max(0, parsedInvTotal.value / effectiveInvQty)
        : effectivePoPrice;

    const computedInvTotal =
      !parsedInvTotal.empty && parsedInvTotal.valid
        ? Math.max(0, parsedInvTotal.value)
        : effectiveInvQty * effectiveInvPrice;

    // Check internal invoice line arithmetic inconsistency if qty, price, AND total are all supplied
    if (
      !invQtyCheck.empty &&
      invQtyCheck.valid &&
      !invPriceCheck.empty &&
      invPriceCheck.valid &&
      !parsedInvTotal.empty &&
      parsedInvTotal.valid
    ) {
      const product = invQtyCheck.value * invPriceCheck.value;
      if (Math.abs(product - parsedInvTotal.value) > 1) {
        rowIssues.push({
          rowNumber,
          field: "Invoice Total",
          severity: "warning",
          code: "inconsistent_entry",
          message: `Invoice total (${parsedInvTotal.value}) differs from Qty × Unit Price (${invQtyCheck.value} × ${invPriceCheck.value} = ${product}).`,
        });
      }
    }

    // Reconcile GRN doc
    const hasGrnSignals = Boolean(rawGrnNum || (!recQtyCheck.empty && recQtyCheck.valid));
    const effectiveRecQty =
      !recQtyCheck.empty && recQtyCheck.valid ? Math.max(0, recQtyCheck.value) : 0;

    if (targetToHeader.has("grnNumber") && !rawGrnNum && recQtyCheck.empty) {
      rowIssues.push({
        rowNumber,
        field: "GRN",
        severity: "warning",
        code: "missing_field",
        message: "Goods Received Note (GRN) reference and received quantity are missing.",
      });
    }

    // Payment irregularity check: Paid while missing GRN or Paid > Invoiced
    const normalizedPayStatus = rawPayStatus.toLowerCase();
    if (
      (normalizedPayStatus.includes("paid") && !normalizedPayStatus.includes("unpaid")) &&
      !hasGrnSignals &&
      hasInvSignals
    ) {
      rowIssues.push({
        rowNumber,
        field: "Payment Status",
        severity: "warning",
        code: "inconsistent_entry",
        message: "Marked Paid despite missing GRN delivery confirmation.",
      });
    }
    if (!parsedPaidAmt.empty && parsedPaidAmt.valid && parsedPaidAmt.value > computedInvTotal + 1) {
      rowIssues.push({
        rowNumber,
        field: "Paid Amount",
        severity: "error",
        code: "inconsistent_entry",
        message: `Paid amount (${parsedPaidAmt.value}) exceeds invoiced amount (${computedInvTotal}).`,
      });
    }

    const itemCode = rawSku || `ITEM-${String(idx + 1).padStart(3, "0")}`;
    const itemName = rawItemName || "Procurement Line Item";

    const tx: ProcurementTransaction = {
      id: seenTxnIds.get(txnId) && seenTxnIds.get(txnId) !== rowNumber ? `${txnId}-R${rowNumber}` : txnId,
      date: dateCheck.valid ? dateCheck.iso : "2026-12-01",
      supplierId: supplierKey,
      department: rawDept || "Procurement Operations",
      po: hasPoSignals
        ? {
            number: rawPoNum || `PO-ROW-${rowNumber}`,
            date: dateCheck.valid ? dateCheck.iso : "2026-12-01",
            itemCode,
            itemName,
            quantity: effectivePoQty,
            unitPrice: effectivePoPrice,
            totalAmount: computedPoTotal,
          }
        : null,
      invoice: hasInvSignals
        ? {
            number: rawInvNum || `INV-ROW-${rowNumber}`,
            date: dateCheck.valid ? dateCheck.iso : "2026-12-01",
            itemCode,
            itemName,
            quantity: effectiveInvQty,
            unitPrice: effectiveInvPrice,
            totalAmount: computedInvTotal,
          }
        : null,
      grn: hasGrnSignals
        ? {
            number: rawGrnNum || `GRN-ROW-${rowNumber}`,
            date: dateCheck.valid ? dateCheck.iso : "2026-12-01",
            itemCode,
            itemName,
            receivedQuantity: effectiveRecQty,
          }
        : null,
      resolutionStatus: "Matched", // updated below by matchingEngine check
      notes: [],
      paymentStatus: rawPayStatus || undefined,
      paidAmount: !parsedPaidAmt.empty && parsedPaidAmt.valid ? parsedPaidAmt.value : undefined,
      sourceRowNumber: rowNumber,
      validationIssues: rowIssues,
    };

    const rowStatus: ParsedDatasetRow["status"] = rowIssues.some(
      (i) => i.severity === "error"
    )
      ? "flagged"
      : rowIssues.length > 0
      ? "warning"
      : "valid";

    transactions.push(tx);
    previewRows.push({
      rowNumber,
      raw,
      status: rowStatus,
      issues: rowIssues,
    });
    allIssues.push(...rowIssues);
  });

  // Set initial resolutionStatus for transactions with potential matching variances
  const invSeen = new Set<string>();
  const finalTransactions = transactions.map((tx) => {
    const invNorm = tx.invoice?.number.trim().toUpperCase();
    const isDup = Boolean(invNorm && invSeen.has(invNorm));
    if (invNorm) invSeen.add(invNorm);

    const hasDocGap = !tx.po || !tx.invoice || !tx.grn;
    const hasMismatch =
      tx.po &&
      tx.invoice &&
      tx.grn &&
      (tx.po.quantity !== tx.invoice.quantity ||
        tx.invoice.quantity !== tx.grn.receivedQuantity ||
        Math.abs(tx.po.unitPrice - tx.invoice.unitPrice) > 0.01 ||
        tx.po.itemCode !== tx.invoice.itemCode);

    const isFlagged = isDup || hasDocGap || Boolean(hasMismatch);
    return {
      ...tx,
      resolutionStatus: isFlagged ? ("Open" as const) : ("Matched" as const),
    };
  });

  const validRows = previewRows.filter((r) => r.status === "valid").length;
  const warningRows = previewRows.filter((r) => r.status === "warning").length;
  const flaggedRows = previewRows.filter((r) => r.status === "flagged").length;

  const validationSummary: ValidationSummary = {
    totalRows: previewRows.length,
    validRows,
    warningRows,
    flaggedRows,
    duplicateCount: allIssues.filter((i) => i.code === "duplicate_record").length,
    missingFieldCount: allIssues.filter((i) => i.code === "missing_field").length,
    invalidEntryCount: allIssues.filter((i) => i.code === "invalid_value").length,
    inconsistentEntryCount: allIssues.filter((i) => i.code === "inconsistent_entry").length,
    recognizedColumns,
    unmappedColumns,
    issues: allIssues,
  };

  const hasErrorsOrWarnings = allIssues.length > 0 || flaggedRows > 0;

  return {
    id: existingRecordId ?? `DS-${Date.now()}`,
    name: fileName.replace(/\.(csv|xlsx|xls|tsv|txt)$/i, ""),
    fileName,
    fileSizeBytes,
    fileType,
    datasetCategory: category,
    uploadedAt,
    processingStatus: hasErrorsOrWarnings ? "Completed with Warnings" : "Completed",
    analysisStatus: "Pending Review",
    totalRecords: previewRows.length,
    validRecords: validRows,
    flaggedRecords: warningRows + flaggedRows,
    headers,
    rawRows,
    columnMappings,
    validationSummary,
    previewRows,
    suppliers: Array.from(supplierMap.values()),
    transactions: finalTransactions,
  };
}

export const SAMPLE_TRANSACTIONS_CSV = `Transaction_ID,Date,Supplier_ID,Supplier_Name,Category,City,GSTIN,Department,PO_Number,SKU,Item_Name,PO_Qty,PO_Unit_Price,Invoice_Number,Invoiced_Qty,Invoiced_Unit_Price,Invoice_Total,GRN_Number,Received_Qty,Payment_Status
TXN-UPL-201,2026-11-18,SUP-KR-01,Kaveri Precision Robotics,Automation Modules,Pune,27AAACK8812L1Z4,Plant Automation,PO-8801,SKU-ACT-100,Servo Linear Actuator,50,1800,INV-KR-301,50,1800,90000,GRN-4401,50,Paid
TXN-UPL-202,2026-11-22,SUP-KR-01,Kaveri Precision Robotics,Automation Modules,Pune,27AAACK8812L1Z4,Plant Automation,PO-8802,SKU-SNS-200,Laser Proximity Sensor,100,950,INV-KR-302,100,950,95000,GRN-4402,100,Paid
TXN-UPL-203,2026-11-25,SUP-DX-02,Deccan Industrial Fasteners,Hardware & Alloys,Hyderabad,36AAACD4421M1Z9,Mechanical Assembly,PO-8803,SKU-BLT-90,Titanium Hex Flange Bolt,120,600,INV-DX-710,135,660,89100,GRN-4403,110,Pending Approval
TXN-UPL-204,2026-11-28,SUP-DX-02,Deccan Industrial Fasteners,Hardware & Alloys,Hyderabad,36AAACD4421M1Z9,Mechanical Assembly,PO-8804,SKU-VLV-40,High-Pressure Relief Valve,40,2200,INV-DX-711,40,2200,88000,,0,Paid
TXN-UPL-205,2026-11-30,SUP-DX-02,Deccan Industrial Fasteners,Hardware & Alloys,Hyderabad,36AAACD4421M1Z9,Structural Bay,PO-8805,SKU-BLT-90,Titanium Hex Flange Bolt,100,600,INV-DX-710,100,600,60000,GRN-4405,100,Pending Approval
TXN-UPL-206,2026-12-02,SUP-NV-03,Navarang Polymer Seals,Seals & Gaskets,Chennai,33AAACN1190P1Z1,Fluid Systems,PO-8806,SKU-GSK-55,PTFE Spiral Gasket Set,200,350,INV-NV-512,200,350,70000,GRN-4406,200,Paid
TXN-UPL-207,2026-12-04,SUP-DX-02,Deccan Industrial Fasteners,Hardware & Alloys,Hyderabad,36AAACD4421M1Z9,Mechanical Assembly,PO-8807,SKU-BLT-90,Titanium Hex Flange Bolt,80,600,INV-DX-719,80,710,56800,GRN-4407,80,Pending Approval
TXN-UPL-208,2026-12-05,SUP-NV-03,Navarang Polymer Seals,Seals & Gaskets,Chennai,33AAACN1190P1Z1,Fluid Systems,PO-8808,SKU-SL-88,Fluoroelastomer Shaft Seal,150,420,INV-NV-518,150,420,63000,GRN-4408,150,Paid`;

export const SAMPLE_SUPPLIERS_CSV = `Supplier_ID,Supplier_Name,Category,City,GSTIN,Payment_Terms,Account_Manager,Total_Spend,Total_Transactions,Flagged_Transactions
SUP-101,Bharat Heavy Castings Ltd,Castings & Forgings,Coimbatore,33AAACB5512N1Z2,Net 45 Days,Vikram Iyer,1450000,24,1
SUP-102,Surya Alloy & Fasteners,Precision Fasteners,Vadodara,24AAACS9102R1Z6,Net 30 Days,Neha Joshi,2840000,18,7
SUP-103,Meghna Control Systems,Industrial Electronics,Bengaluru,,Net 30 Days,Arvind Rao,620000,12,0
SUP-104,Indus Packaging & Logistics,Packaging Materials,Mumbai,27AAACI7741K1Z8,Net 60 Days,Ritu Sharma,490000,9,2`;
