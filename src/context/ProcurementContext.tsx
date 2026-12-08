import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { DEMO_SUPPLIERS, INITIAL_TRANSACTIONS } from "../data/demoData";
import {
  AiInvestigationFinding,
  ColumnMappingEntry,
  CopilotMessage,
  EnrichedTransaction,
  NavSection,
  ProcurementTransaction,
  ResolutionRecord,
  ResolutionStatus,
  Supplier,
  SupplierId,
  SupplierRiskDna,
  UploadedDatasetRecord,
  ValidationSummary,
} from "../types/procurement";
import {
  computePortfolioSnapshot,
  PortfolioSnapshot,
} from "../utils/copilotFallback";
import { processUploadedRecords } from "../utils/datasetParser";
import {
  computeSupplierRiskDna,
  enrichTransactions,
} from "../utils/matchingEngine";
import { generateDatasetRecommendations } from "../utils/recommendationsEngine";

const DEMO_STORAGE_KEY = "procureproof_transactions_v1";
const UPLOADS_STORAGE_KEY = "procureproof_uploads_v1";
const ACTIVE_DATASET_STORAGE_KEY = "procureproof_active_dataset_v1";

interface NavigationOptions {
  transactionId?: string | null;
  supplierId?: SupplierId | null;
}

export interface ActiveDatasetMeta {
  id: string;
  label: string;
  isDemo: boolean;
  record: UploadedDatasetRecord | null;
}

interface ProcurementContextValue {
  activeSection: NavSection;
  navigateTo: (section: NavSection, options?: NavigationOptions) => void;
  activeDatasetId: string;
  activeDataset: ActiveDatasetMeta;
  uploadHistory: UploadedDatasetRecord[];
  activateDataset: (datasetId: string) => void;
  registerUploadedDataset: (
    record: UploadedDatasetRecord,
    activateImmediately?: boolean
  ) => void;
  registerFailedUpload: (params: {
    fileName: string;
    fileSizeBytes: number;
    fileType: "csv" | "xlsx" | "xls" | "unknown";
    errorMessage: string;
  }) => UploadedDatasetRecord;
  remapUploadedDataset: (
    datasetId: string,
    newMappings: ColumnMappingEntry[]
  ) => { ok: boolean; error?: string };
  deleteUploadedDataset: (datasetId: string) => void;
  suppliers: Supplier[];
  rawTransactions: ProcurementTransaction[];
  transactions: EnrichedTransaction[];
  supplierRiskDna: SupplierRiskDna[];
  portfolioSnapshot: PortfolioSnapshot;
  activeValidationSummary: ValidationSummary | null;
  aiFindings: AiInvestigationFinding[];
  selectedTransactionId: string | null;
  setSelectedTransactionId: (id: string | null) => void;
  selectedSupplierId: SupplierId | null;
  setSelectedSupplierId: (id: SupplierId | null) => void;
  addInvestigationNote: (txId: string, text: string, author?: string) => void;
  updateTransactionResolution: (
    txId: string,
    status: ResolutionStatus,
    resolution?: ResolutionRecord
  ) => void;
  addSimulatedTransaction: (tx: ProcurementTransaction) => void;
  resetDemoData: () => void;
  copilotMessages: CopilotMessage[];
  setCopilotMessages: React.Dispatch<React.SetStateAction<CopilotMessage[]>>;
}

const ProcurementContext = createContext<ProcurementContextValue | null>(null);

function loadStoredDemoTransactions(): ProcurementTransaction[] {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return INITIAL_TRANSACTIONS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as ProcurementTransaction[];
    }
    return INITIAL_TRANSACTIONS;
  } catch {
    return INITIAL_TRANSACTIONS;
  }
}

function loadStoredUploads(): UploadedDatasetRecord[] {
  try {
    const raw = localStorage.getItem(UPLOADS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed as UploadedDatasetRecord[];
    }
    return [];
  } catch {
    return [];
  }
}

function loadActiveDatasetId(uploads: UploadedDatasetRecord[]): string {
  try {
    const raw = localStorage.getItem(ACTIVE_DATASET_STORAGE_KEY);
    if (!raw || raw === "demo") return "demo";
    const exists = uploads.some(
      (u) => u.id === raw && u.processingStatus !== "Failed"
    );
    return exists ? raw : "demo";
  } catch {
    return "demo";
  }
}

export const ProcurementProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [activeSection, setActiveSection] = useState<NavSection>("dashboard");
  const [demoTransactions, setDemoTransactions] = useState<
    ProcurementTransaction[]
  >(() => loadStoredDemoTransactions());
  const [uploadHistory, setUploadHistory] = useState<UploadedDatasetRecord[]>(
    () => loadStoredUploads()
  );
  const [activeDatasetId, setActiveDatasetId] = useState<string>(() =>
    loadActiveDatasetId(loadStoredUploads())
  );

  const [selectedTransactionId, setSelectedTransactionId] = useState<
    string | null
  >("TXN-2026-1046");
  const [selectedSupplierId, setSelectedSupplierId] =
    useState<SupplierId | null>("SUP-B");

  const [copilotMessages, setCopilotMessages] = useState<CopilotMessage[]>([
    {
      id: "welcome-msg",
      role: "assistant",
      content:
        "Welcome to **ProcureProof AI Investigation Copilot**. Ask about any flagged transaction, supplier risk pattern, pre-payment exposure breakdown, or recommended corrective actions across the active dataset.",
      timestamp: new Date().toISOString(),
      source: "deterministic-fallback",
      modelLabel: "System Brief",
    },
  ]);

  useEffect(() => {
    try {
      localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(demoTransactions));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [demoTransactions]);

  useEffect(() => {
    try {
      localStorage.setItem(UPLOADS_STORAGE_KEY, JSON.stringify(uploadHistory));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [uploadHistory]);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_DATASET_STORAGE_KEY, activeDatasetId);
    } catch {
      // Ignore storage errors
    }
  }, [activeDatasetId]);

  const activeUploadedRecord = useMemo(
    () =>
      activeDatasetId === "demo"
        ? null
        : uploadHistory.find(
            (u) => u.id === activeDatasetId && u.processingStatus !== "Failed"
          ) ?? null,
    [activeDatasetId, uploadHistory]
  );

  const activeDataset: ActiveDatasetMeta = useMemo(
    () =>
      activeUploadedRecord
        ? {
            id: activeUploadedRecord.id,
            label: activeUploadedRecord.fileName,
            isDemo: false,
            record: activeUploadedRecord,
          }
        : {
            id: "demo",
            label: "DEMO DATA (Built-in Audit Suite)",
            isDemo: true,
            record: null,
          },
    [activeUploadedRecord]
  );

  const suppliers = useMemo(
    () =>
      activeUploadedRecord
        ? activeUploadedRecord.suppliers
        : DEMO_SUPPLIERS,
    [activeUploadedRecord]
  );

  const rawTransactions = useMemo(
    () =>
      activeUploadedRecord
        ? activeUploadedRecord.transactions
        : demoTransactions,
    [activeUploadedRecord, demoTransactions]
  );

  const transactions = useMemo(
    () => enrichTransactions(rawTransactions, suppliers),
    [rawTransactions, suppliers]
  );

  const supplierRiskDna = useMemo(
    () => computeSupplierRiskDna(suppliers, transactions),
    [suppliers, transactions]
  );

  const portfolioSnapshot = useMemo(
    () => computePortfolioSnapshot(transactions, supplierRiskDna),
    [transactions, supplierRiskDna]
  );

  const activeValidationSummary = activeUploadedRecord
    ? activeUploadedRecord.validationSummary
    : null;

  const aiFindings = useMemo(
    () =>
      generateDatasetRecommendations({
        transactions,
        supplierRiskDna,
        validationSummary: activeValidationSummary,
      }),
    [transactions, supplierRiskDna, activeValidationSummary]
  );

  const syncSelectionForDataset = useCallback(
    (
      nextTransactions: ProcurementTransaction[],
      nextSuppliers: Supplier[]
    ) => {
      const preferredTx =
        nextTransactions.find((t) => t.id === "TXN-2026-1046") ??
        nextTransactions.find((t) => t.resolutionStatus !== "Matched") ??
        nextTransactions[0] ??
        null;
      setSelectedTransactionId(preferredTx?.id ?? null);

      const preferredSup =
        nextSuppliers.find((s) => s.id === "SUP-B") ??
        nextSuppliers[0] ??
        null;
      setSelectedSupplierId(preferredSup?.id ?? null);
    },
    []
  );

  const activateDataset = useCallback(
    (datasetId: string) => {
      if (datasetId === "demo") {
        setActiveDatasetId("demo");
        setUploadHistory((prev) =>
          prev.map((u) =>
            u.analysisStatus === "Active"
              ? { ...u, analysisStatus: "Analyzed" }
              : u
          )
        );
        syncSelectionForDataset(demoTransactions, DEMO_SUPPLIERS);
        return;
      }

      const target = uploadHistory.find(
        (u) => u.id === datasetId && u.processingStatus !== "Failed"
      );
      if (!target) return;

      setActiveDatasetId(target.id);
      setUploadHistory((prev) =>
        prev.map((u) => {
          if (u.id === target.id) {
            return { ...u, analysisStatus: "Active" };
          }
          if (u.analysisStatus === "Active") {
            return { ...u, analysisStatus: "Analyzed" };
          }
          return u;
        })
      );
      syncSelectionForDataset(target.transactions, target.suppliers);
    },
    [demoTransactions, uploadHistory, syncSelectionForDataset]
  );

  const registerUploadedDataset = useCallback(
    (record: UploadedDatasetRecord, activateImmediately = true) => {
      const finalized: UploadedDatasetRecord = {
        ...record,
        analysisStatus: activateImmediately ? "Active" : "Analyzed",
      };

      setUploadHistory((prev) => {
        const updatedPrev = activateImmediately
          ? prev.map((u) =>
              u.analysisStatus === "Active"
                ? { ...u, analysisStatus: "Analyzed" as const }
                : u
            )
          : prev;
        return [finalized, ...updatedPrev.filter((u) => u.id !== finalized.id)];
      });

      if (activateImmediately) {
        setActiveDatasetId(finalized.id);
        syncSelectionForDataset(finalized.transactions, finalized.suppliers);
      }
    },
    [syncSelectionForDataset]
  );

  const registerFailedUpload = useCallback(
    (params: {
      fileName: string;
      fileSizeBytes: number;
      fileType: "csv" | "xlsx" | "xls" | "unknown";
      errorMessage: string;
    }): UploadedDatasetRecord => {
      const failedRecord: UploadedDatasetRecord = {
        id: `DS-ERR-${Date.now()}`,
        name: params.fileName,
        fileName: params.fileName,
        fileSizeBytes: params.fileSizeBytes,
        fileType: params.fileType,
        datasetCategory: "transaction",
        uploadedAt: new Date().toISOString(),
        processingStatus: "Failed",
        analysisStatus: "Not Analyzed",
        errorMessage: params.errorMessage,
        totalRecords: 0,
        validRecords: 0,
        flaggedRecords: 0,
        headers: [],
        rawRows: [],
        columnMappings: [],
        validationSummary: {
          totalRows: 0,
          validRows: 0,
          warningRows: 0,
          flaggedRows: 0,
          duplicateCount: 0,
          missingFieldCount: 0,
          invalidEntryCount: 0,
          inconsistentEntryCount: 0,
          recognizedColumns: [],
          unmappedColumns: [],
          issues: [],
        },
        previewRows: [],
        suppliers: [],
        transactions: [],
      };
      setUploadHistory((prev) => [failedRecord, ...prev]);
      return failedRecord;
    },
    []
  );

  const remapUploadedDataset = useCallback(
    (
      datasetId: string,
      newMappings: ColumnMappingEntry[]
    ): { ok: boolean; error?: string } => {
      const target = uploadHistory.find((u) => u.id === datasetId);
      if (!target || target.rawRows.length === 0) {
        return { ok: false, error: "Original uploaded rows not found." };
      }
      try {
        const reprocessed = processUploadedRecords({
          fileName: target.fileName,
          fileSizeBytes: target.fileSizeBytes,
          fileType: target.fileType === "unknown" ? "csv" : target.fileType,
          headers: target.headers,
          rawRows: target.rawRows,
          columnMappings: newMappings,
          existingRecordId: target.id,
          uploadedAt: target.uploadedAt,
        });
        const updatedRecord: UploadedDatasetRecord = {
          ...reprocessed,
          analysisStatus:
            activeDatasetId === target.id ? "Active" : "Analyzed",
        };
        setUploadHistory((prev) =>
          prev.map((u) => (u.id === target.id ? updatedRecord : u))
        );
        if (activeDatasetId === target.id) {
          syncSelectionForDataset(
            updatedRecord.transactions,
            updatedRecord.suppliers
          );
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : "Column mapping could not be applied.",
        };
      }
    },
    [uploadHistory, activeDatasetId, syncSelectionForDataset]
  );

  const deleteUploadedDataset = useCallback(
    (datasetId: string) => {
      setUploadHistory((prev) => prev.filter((u) => u.id !== datasetId));
      if (activeDatasetId === datasetId) {
        setActiveDatasetId("demo");
        syncSelectionForDataset(demoTransactions, DEMO_SUPPLIERS);
      }
    },
    [activeDatasetId, demoTransactions, syncSelectionForDataset]
  );

  const navigateTo = useCallback(
    (section: NavSection, options?: NavigationOptions) => {
      if (options?.transactionId !== undefined) {
        setSelectedTransactionId(options.transactionId);
      }
      if (options?.supplierId !== undefined) {
        setSelectedSupplierId(options.supplierId);
      }
      setActiveSection(section);
    },
    []
  );

  const updateActiveTransactions = useCallback(
    (updater: (prev: ProcurementTransaction[]) => ProcurementTransaction[]) => {
      if (activeUploadedRecord) {
        setUploadHistory((prev) =>
          prev.map((u) =>
            u.id === activeUploadedRecord.id
              ? { ...u, transactions: updater(u.transactions) }
              : u
          )
        );
      } else {
        setDemoTransactions(updater);
      }
    },
    [activeUploadedRecord]
  );

  const addInvestigationNote = useCallback(
    (txId: string, text: string, author = "Priya Nair") => {
      const trimmed = text.trim();
      if (!trimmed) return;

      updateActiveTransactions((prev) =>
        prev.map((tx) => {
          if (tx.id !== txId) return tx;
          const newNote = {
            id: `note-${Date.now()}`,
            author,
            timestamp: new Date().toISOString(),
            text: trimmed,
          };
          return {
            ...tx,
            notes: [...tx.notes, newNote],
          };
        })
      );
    },
    [updateActiveTransactions]
  );

  const updateTransactionResolution = useCallback(
    (
      txId: string,
      status: ResolutionStatus,
      resolution?: ResolutionRecord
    ) => {
      updateActiveTransactions((prev) =>
        prev.map((tx) => {
          if (tx.id !== txId) return tx;
          return {
            ...tx,
            resolutionStatus: status,
            resolution:
              status === "Resolved"
                ? resolution ?? tx.resolution
                : undefined,
          };
        })
      );
    },
    [updateActiveTransactions]
  );

  const addSimulatedTransaction = useCallback(
    (tx: ProcurementTransaction) => {
      updateActiveTransactions((prev) => [tx, ...prev]);
      setSelectedTransactionId(tx.id);
    },
    [updateActiveTransactions]
  );

  const resetDemoData = useCallback(() => {
    try {
      localStorage.removeItem(DEMO_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
    setDemoTransactions(INITIAL_TRANSACTIONS);
    setActiveDatasetId("demo");
    setUploadHistory((prev) =>
      prev.map((u) =>
        u.analysisStatus === "Active" ? { ...u, analysisStatus: "Analyzed" } : u
      )
    );
    setSelectedTransactionId("TXN-2026-1046");
    setSelectedSupplierId("SUP-B");
  }, []);

  const contextValue = useMemo<ProcurementContextValue>(
    () => ({
      activeSection,
      navigateTo,
      activeDatasetId,
      activeDataset,
      uploadHistory,
      activateDataset,
      registerUploadedDataset,
      registerFailedUpload,
      remapUploadedDataset,
      deleteUploadedDataset,
      suppliers,
      rawTransactions,
      transactions,
      supplierRiskDna,
      portfolioSnapshot,
      activeValidationSummary,
      aiFindings,
      selectedTransactionId,
      setSelectedTransactionId,
      selectedSupplierId,
      setSelectedSupplierId,
      addInvestigationNote,
      updateTransactionResolution,
      addSimulatedTransaction,
      resetDemoData,
      copilotMessages,
      setCopilotMessages,
    }),
    [
      activeSection,
      navigateTo,
      activeDatasetId,
      activeDataset,
      uploadHistory,
      activateDataset,
      registerUploadedDataset,
      registerFailedUpload,
      remapUploadedDataset,
      deleteUploadedDataset,
      suppliers,
      rawTransactions,
      transactions,
      supplierRiskDna,
      portfolioSnapshot,
      activeValidationSummary,
      aiFindings,
      selectedTransactionId,
      selectedSupplierId,
      addInvestigationNote,
      updateTransactionResolution,
      addSimulatedTransaction,
      resetDemoData,
      copilotMessages,
    ]
  );

  return (
    <ProcurementContext.Provider value={contextValue}>
      {children}
    </ProcurementContext.Provider>
  );
};

export function useProcurement(): ProcurementContextValue {
  const ctx = useContext(ProcurementContext);
  if (!ctx) {
    throw new Error("useProcurement must be used within ProcurementProvider");
  }
  return ctx;
}
