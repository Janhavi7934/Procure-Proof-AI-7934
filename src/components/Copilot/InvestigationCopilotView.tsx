import React, { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  FileCheck2,
  Send,
  ShieldAlert,
  Sparkles,
  Terminal,
} from "lucide-react";
import { useProcurement } from "../../context/ProcurementContext";
import { CopilotMessage, SupplierId } from "../../types/procurement";
import {
  buildCopilotContextPayload,
  generateDeterministicCopilotResponse,
} from "../../utils/copilotFallback";
import { formatDateTime, formatINR } from "../../utils/formatters";

const QUICK_PROMPTS = [
  "What corrective actions are recommended for this dataset?",
  "Why is this supplier flagged?",
  "Which supplier has the highest discrepancy rate?",
  "What should I verify before approving this invoice?",
];

function renderFormattedLine(line: string, idx: number): React.ReactNode {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  const renderedParts = parts.map((part, pIdx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={pIdx} className="font-semibold text-[#172D46]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={pIdx}>{part}</React.Fragment>;
  });

  if (line.trim() === "") {
    return <div key={idx} className="h-2" />;
  }
  if (line.trim().startsWith("- ")) {
    const cleanLine = line.trim().slice(2);
    const bulletParts = cleanLine.split(/(\*\*[^*]+\*\*)/g).map((part, pIdx) => {
      if (part.startsWith("**") && part.endsWith("**")) {
        return (
          <strong key={pIdx} className="font-semibold text-[#172D46]">
            {part.slice(2, -2)}
          </strong>
        );
      }
      return <React.Fragment key={pIdx}>{part}</React.Fragment>;
    });
    return (
      <div
        key={idx}
        className="flex items-start gap-2 pl-2 text-[13.5px] leading-relaxed"
      >
        <span className="mt-2 w-1.5 h-1.5 rounded-full bg-[#397F78] shrink-0" />
        <span>{bulletParts}</span>
      </div>
    );
  }
  return (
    <p key={idx} className="text-[13.5px] leading-relaxed">
      {renderedParts}
    </p>
  );
}

export const InvestigationCopilotView: React.FC = () => {
  const {
    activeDataset,
    activeValidationSummary,
    aiFindings,
    transactions,
    supplierRiskDna,
    selectedTransactionId,
    setSelectedTransactionId,
    selectedSupplierId,
    setSelectedSupplierId,
    copilotMessages,
    setCopilotMessages,
    navigateTo,
  } = useProcurement();

  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [findingFilter, setFindingFilter] = useState<
    "ALL" | "CONFIRMED" | "POTENTIAL"
  >("ALL");
  const bottomRef = useRef<HTMLDivElement>(null);

  const flaggedTransactions = useMemo(
    () => transactions.filter((t) => t.analysis.isFlagged),
    [transactions]
  );

  const focusedTx = useMemo(
    () =>
      transactions.find((t) => t.id === selectedTransactionId) ??
      flaggedTransactions[0] ??
      transactions[0] ??
      null,
    [transactions, selectedTransactionId, flaggedTransactions]
  );

  const focusedSupplier = useMemo(
    () =>
      supplierRiskDna.find((s) => s.supplier.id === selectedSupplierId) ??
      supplierRiskDna[1] ??
      supplierRiskDna[0] ??
      null,
    [supplierRiskDna, selectedSupplierId]
  );

  const visibleFindings = useMemo(() => {
    if (findingFilter === "CONFIRMED") {
      return aiFindings.filter(
        (f) => f.distinction === "Confirmed Inconsistency"
      );
    }
    if (findingFilter === "POTENTIAL") {
      return aiFindings.filter(
        (f) => f.distinction === "Potential Risk Requiring Investigation"
      );
    }
    return aiFindings;
  }, [aiFindings, findingFilter]);

  const handleAsk = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || isLoading) return;

    const userMsg: CopilotMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: trimmed,
      timestamp: new Date().toISOString(),
    };

    setCopilotMessages((prev) => [...prev, userMsg]);
    setInput("");
    setIsLoading(true);

    const supplierName = focusedSupplier?.supplier.name ?? "Active Portfolio";
    const supplierIdForContext = focusedSupplier?.supplier.id ?? null;
    const scopeLabel = `${supplierName} | Focus TXN: ${focusedTx?.id ?? "Portfolio"}`;
    const datasetLabel = activeDataset.isDemo ? "DEMO DATA" : activeDataset.label;

    const contextSnapshot = buildCopilotContextPayload(
      transactions,
      supplierRiskDna,
      focusedTx?.id ?? null,
      supplierIdForContext,
      datasetLabel,
      activeValidationSummary
    );

    try {
      const response = await fetch("/api/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: trimmed,
          contextSnapshot,
          focusLabel: scopeLabel,
        }),
      });

      const data = (await response.json()) as {
        ok?: boolean;
        answer?: string;
        model?: string;
        reason?: string;
      };

      if (response.ok && data.ok && data.answer) {
        const assistantMsg: CopilotMessage = {
          id: `asst-${Date.now()}`,
          role: "assistant",
          content: data.answer,
          timestamp: new Date().toISOString(),
          source: "gemini",
          modelLabel: data.model ?? "Gemini",
          scopeLabel,
        };
        setCopilotMessages((prev) => [...prev, assistantMsg]);
      } else {
        const fallbackText = generateDeterministicCopilotResponse(
          trimmed,
          transactions,
          supplierRiskDna,
          focusedTx?.id ?? null,
          supplierIdForContext,
          datasetLabel,
          activeValidationSummary
        );
        const fallbackMsg: CopilotMessage = {
          id: `asst-${Date.now()}`,
          role: "assistant",
          content: fallbackText,
          timestamp: new Date().toISOString(),
          source: "deterministic-fallback",
          modelLabel: `Deterministic Fallback Engine (${
            data.reason ? "Gemini API unavailable" : "Offline mode"
          })`,
          scopeLabel,
        };
        setCopilotMessages((prev) => [...prev, fallbackMsg]);
      }
    } catch {
      const fallbackText = generateDeterministicCopilotResponse(
        trimmed,
        transactions,
        supplierRiskDna,
        focusedTx?.id ?? null,
        supplierIdForContext,
        datasetLabel,
        activeValidationSummary
      );
      const fallbackMsg: CopilotMessage = {
        id: `asst-${Date.now()}`,
        role: "assistant",
        content: fallbackText,
        timestamp: new Date().toISOString(),
        source: "deterministic-fallback",
        modelLabel: "Deterministic Fallback Engine (Network/API unavailable)",
        scopeLabel,
      };
      setCopilotMessages((prev) => [...prev, fallbackMsg]);
    } finally {
      setIsLoading(false);
      setTimeout(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 60);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Context Panel */}
        <aside className="lg:col-span-4 bg-white rounded-xl border border-[#BFCFD9] shadow-sm p-5 space-y-5">
          <div>
            <h2 className="text-[15.5px] font-semibold text-[#172D46]">
              Investigation Context Scope
            </h2>
            <p className="text-[12.5px] text-[#5B6F82] mt-1">
              Responses are strictly grounded in{" "}
              <strong className="text-[#172D46]">
                {activeDataset.isDemo ? "DEMO DATA" : activeDataset.label}
              </strong>{" "}
              without fabrication.
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-[11.5px] font-medium text-[#5B6F82] mb-1">
                Focus Supplier
              </label>
              {supplierRiskDna.length === 0 ? (
                <div className="px-3 py-2 text-[12.5px] bg-[#EAF0F4] border border-[#C2D2DF] rounded-lg text-[#5B6F82]">
                  No suppliers in current dataset
                </div>
              ) : (
                <select
                  value={focusedSupplier?.supplier.id ?? ""}
                  onChange={(e) =>
                    setSelectedSupplierId(e.target.value as SupplierId)
                  }
                  className="w-full px-3 py-2 text-[13px] bg-[#EAF0F4] border border-[#C2D2DF] rounded-lg text-[#172D46] focus:outline-none focus:border-[#345875]"
                >
                  {supplierRiskDna.map((s) => (
                    <option key={s.supplier.id} value={s.supplier.id}>
                      {s.supplier.name} ({s.flaggedTransactions}/
                      {s.totalTransactions} flagged · Risk {s.riskScore}/100)
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="block text-[11.5px] font-medium text-[#5B6F82] mb-1">
                Focus Invoice / Transaction
              </label>
              {transactions.length === 0 ? (
                <div className="px-3 py-2 text-[12.5px] bg-[#EAF0F4] border border-[#C2D2DF] rounded-lg text-[#5B6F82]">
                  Supplier-summary dataset (no line items)
                </div>
              ) : (
                <select
                  value={focusedTx?.id ?? ""}
                  onChange={(e) => setSelectedTransactionId(e.target.value)}
                  className="w-full px-3 py-2 text-[13px] bg-[#EAF0F4] border border-[#C2D2DF] rounded-lg text-[#172D46] focus:outline-none focus:border-[#345875]"
                >
                  {transactions.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.id} · {t.invoice?.number ?? "No Inv"} (
                      {t.analysis.isFlagged
                        ? formatINR(t.activeExposure)
                        : "Matched"}
                      )
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-[#E4ECF2] space-y-2">
            <div className="text-[12px] font-semibold text-[#172D46]">
              Suggested Investigation Queries
            </div>
            <div className="space-y-2">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={isLoading}
                  onClick={() => handleAsk(q)}
                  className="w-full text-left px-3 py-2 rounded-lg text-[12.5px] text-[#172D46] bg-[#EAF0F4] border border-[#CEDCE6] hover:bg-[#D4E0E8] hover:border-[#345875]/50 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Right Chat Stream */}
        <section className="lg:col-span-8 bg-white rounded-xl border border-[#BFCFD9] shadow-sm flex flex-col h-[560px]">
          <div className="px-5 py-3.5 border-b border-[#D2DFE9] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#345875]/12 flex items-center justify-center">
                <Bot className="w-4.5 h-4.5 text-[#345875]" />
              </div>
              <div>
                <h2 className="text-[15px] font-semibold text-[#172D46]">
                  Investigation Dialogue
                </h2>
                <p className="text-[11.5px] text-[#5B6F82]">
                  Grounded in{" "}
                  {transactions.length > 0
                    ? `${transactions.length} transactions`
                    : `${supplierRiskDna.length} supplier profiles`}{" "}
                  · {focusedTx?.id ?? focusedSupplier?.supplier.code ?? "Portfolio"}
                </p>
              </div>
            </div>
          </div>

          {/* Message List */}
          <div
            role="log"
            aria-live="polite"
            aria-label="Investigation dialogue messages"
            className="flex-1 overflow-y-auto p-5 space-y-4"
          >
            {copilotMessages.map((msg) => {
              const isUser = msg.role === "user";
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[88%] rounded-xl px-4 py-3 ${
                      isUser
                        ? "bg-[#172D46] text-white shadow-xs"
                        : "bg-[#EAF0F4] border border-[#C2D2DF] text-[#172D46]"
                    }`}
                  >
                    {!isUser && (
                      <div className="flex flex-wrap items-center gap-2 pb-2 mb-2 border-b border-[#CDDCE7] text-[11px] text-[#5B6F82]">
                        {msg.source === "gemini" ? (
                          <Sparkles className="w-3.5 h-3.5 text-[#397F78]" />
                        ) : (
                          <Terminal className="w-3.5 h-3.5 text-[#C39A59]" />
                        )}
                        <span className="font-semibold text-[#172D46]">
                          {msg.modelLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateTime(msg.timestamp)}</span>
                      </div>
                    )}

                    <div className="space-y-1">
                      {isUser ? (
                        <p className="text-[13.5px] leading-relaxed">
                          {msg.content}
                        </p>
                      ) : (
                        msg.content
                          .split("\n")
                          .map((line, i) => renderFormattedLine(line, i))
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {isLoading && (
              <div className="flex justify-start">
                <div className="bg-[#EAF0F4] border border-[#C2D2DF] rounded-xl px-4 py-3 text-[13px] text-[#5B6F82]">
                  Analyzing live procurement records...
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Input Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAsk(input);
            }}
            className="p-4 border-t border-[#D2DFE9] flex items-center gap-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about flagged suppliers, exposure math, or corrective actions..."
              aria-label="Ask AI Investigation Copilot"
              className="flex-1 px-3.5 py-2.5 text-[13.5px] bg-[#EAF0F4] border border-[#C2D2DF] rounded-lg text-[#172D46] placeholder-[#5B6F82] focus:outline-none focus:bg-white focus:border-[#345875]"
            />
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-[13px] font-medium text-white bg-[#345875] hover:bg-[#294760] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>Ask</span>
            </button>
          </form>
        </section>
      </div>

      {/* AI-Powered Findings & Corrective Recommendations */}
      <section className="bg-white rounded-xl border border-[#BFCFD9] shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-[#D2DFE9] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-semibold text-[#172D46]">
              AI-Powered Findings & Recommended Corrective Actions ({visibleFindings.length})
            </h2>
            <p className="text-[12.5px] text-[#5B6F82] mt-0.5">
              Evidence-backed audit findings separated into Confirmed Inconsistencies vs. Potential Risks Requiring Investigation
            </p>
          </div>
          <div
            role="tablist"
            aria-label="Filter investigation findings"
            className="inline-flex p-1 bg-[#EAF0F4] rounded-lg border border-[#C2D2DF] text-[12px] shrink-0"
          >
            {(
              [
                { id: "ALL", label: `All (${aiFindings.length})` },
                { id: "CONFIRMED", label: "Confirmed Inconsistencies" },
                { id: "POTENTIAL", label: "Potential Risks" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={findingFilter === tab.id}
                onClick={() => setFindingFilter(tab.id)}
                className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                  findingFilter === tab.id
                    ? "bg-[#345875] text-white shadow-xs"
                    : "text-[#5B6F82] hover:text-[#172D46]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {visibleFindings.length === 0 ? (
          <div className="py-10 px-6 text-center space-y-2">
            <CheckCircle2 className="w-7 h-7 text-[#397F78] mx-auto" />
            <p className="text-[14px] font-medium text-[#172D46]">
              No active discrepancy findings in this view.
            </p>
            <p className="text-[12.5px] text-[#5B6F82]">
              All inspected transactions and supplier records pass deterministic verification rules.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E7EEF3]">
            {visibleFindings.map((finding) => {
              const isConfirmed =
                finding.distinction === "Confirmed Inconsistency";
              const sevColor =
                finding.severity === "Critical"
                  ? "text-[#964950]"
                  : finding.severity === "High"
                  ? "text-[#9E7836]"
                  : "text-[#345875]";

              return (
                <div key={finding.id} className="p-5 space-y-3">
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[12px]">
                        {isConfirmed ? (
                          <ShieldAlert className="w-4 h-4 text-[#B9656D] shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-[#C39A59] shrink-0" />
                        )}
                        <span className="font-semibold text-[#172D46]">
                          {finding.distinction}
                        </span>
                        <span className="text-[#BDCEDB]" aria-hidden="true">·</span>
                        <span className={`font-semibold ${sevColor}`}>
                          {finding.severity} Severity
                        </span>
                        <span className="text-[#BDCEDB]" aria-hidden="true">·</span>
                        <span className="text-[#5B6F82]">
                          Priority: <strong className="text-[#172D46]">{finding.priority}</strong>
                        </span>
                      </div>
                      <h3 className="text-[14.5px] font-semibold text-[#172D46]">
                        {finding.issueTitle}
                      </h3>
                      <p className="text-[12.5px] text-[#5B6F82]">
                        {finding.supplierName}
                        {finding.transactionId ? (
                          <>
                            {" "}
                            · Transaction{" "}
                            <span className="font-mono text-[#172D46]">
                              {finding.transactionId}
                            </span>
                          </>
                        ) : null}
                      </p>
                    </div>

                    <div className="md:text-right shrink-0">
                      <div className="text-[11px] text-[#5B6F82]">
                        Estimated Financial Impact
                      </div>
                      <div
                        className={`text-[16px] font-mono font-semibold tabular-nums ${
                          finding.estimatedFinancialImpact !== null
                            ? "text-[#964950]"
                            : "text-[#5B6F82]"
                        }`}
                      >
                        {finding.estimatedFinancialImpact !== null
                          ? formatINR(finding.estimatedFinancialImpact)
                          : "Not directly calculable"}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 text-[12.5px]">
                    <div className="space-y-1">
                      <div className="font-semibold text-[#5B6F82]">
                        Supporting Evidence
                      </div>
                      <ul className="space-y-1 text-[#172D46]">
                        {finding.supportingEvidence.map((line, i) => (
                          <li key={i} className="leading-snug">
                            • {line}
                          </li>
                        ))}
                      </ul>
                      <p className="text-[11.5px] text-[#5B6F82] pt-1">
                        Basis: {finding.impactBasis}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="font-semibold text-[#2A635D]">
                        Recommended Corrective Action
                      </div>
                      <p className="text-[#172D46] leading-relaxed">
                        {finding.recommendedAction}
                      </p>
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            handleAsk(
                              `Explain the evidence and corrective steps for ${
                                finding.transactionId ?? finding.supplierName
                              }: ${finding.issueTitle}`
                            )
                          }
                          className="text-[12px] font-semibold text-[#345875] hover:text-[#172D46] hover:underline cursor-pointer"
                        >
                          Investigate in Chat
                        </button>
                        {finding.transactionId && (
                          <button
                            type="button"
                            onClick={() =>
                              navigateTo("resolution", {
                                transactionId: finding.transactionId,
                              })
                            }
                            className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#2A635D] hover:underline cursor-pointer"
                          >
                            <FileCheck2 className="w-3.5 h-3.5" />
                            <span>Open Resolution Case</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
