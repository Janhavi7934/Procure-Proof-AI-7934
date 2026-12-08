import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  FileSearch,
  Info,
  Search,
  ShieldAlert,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useProcurement } from "../../context/ProcurementContext";
import {
  formatDateShort,
  formatINR,
  formatNumber,
  formatPercent,
} from "../../utils/formatters";
import { PriorityLabel, StatusLabel } from "../Common/StatusIndicator";

export const SupplierIntelligenceView: React.FC = () => {
  const {
    activeDataset,
    supplierRiskDna,
    transactions,
    selectedSupplierId,
    setSelectedSupplierId,
    navigateTo,
  } = useProcurement();

  const [searchQuery, setSearchQuery] = useState("");

  const filteredDna = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return supplierRiskDna;
    return supplierRiskDna.filter(
      (s) =>
        s.supplier.name.toLowerCase().includes(q) ||
        s.supplier.code.toLowerCase().includes(q) ||
        s.supplier.category.toLowerCase().includes(q) ||
        s.riskCategory.toLowerCase().includes(q)
    );
  }, [supplierRiskDna, searchQuery]);

  const selectedDna = useMemo(
    () =>
      supplierRiskDna.find((s) => s.supplier.id === selectedSupplierId) ??
      supplierRiskDna[1] ??
      supplierRiskDna[0] ??
      null,
    [supplierRiskDna, selectedSupplierId]
  );

  const selectedSupplierTransactions = useMemo(() => {
    if (!selectedDna) return [];
    return transactions
      .filter((t) => t.supplierId === selectedDna.supplier.id)
      .sort((a, b) => {
        if (a.analysis.isFlagged !== b.analysis.isFlagged) {
          return a.analysis.isFlagged ? -1 : 1;
        }
        return b.date.localeCompare(a.date);
      });
  }, [transactions, selectedDna]);

  const chartData = useMemo(
    () =>
      [...supplierRiskDna]
        .sort((a, b) => b.riskScore - a.riskScore || b.discrepancyRate - a.discrepancyRate)
        .slice(0, 8)
        .map((s) => ({
          name: s.supplier.code,
          fullName: s.supplier.name,
          rate: Number(s.discrepancyRate.toFixed(1)),
          riskScore: s.riskScore,
          flagged: s.flaggedTransactions,
          total: s.totalTransactions,
        })),
    [supplierRiskDna]
  );

  const maxRate = Math.max(60, ...chartData.map((d) => Math.ceil(d.rate / 10) * 10));

  if (supplierRiskDna.length === 0 || !selectedDna) {
    return (
      <div className="bg-white rounded-xl border border-[#BFCFD9] shadow-sm p-8 text-center space-y-3">
        <ShieldAlert className="w-8 h-8 text-[#345875] mx-auto" />
        <h2 className="text-[16px] font-semibold text-[#172D46]">
          No Supplier Profiles Found in {activeDataset.label}
        </h2>
        <p className="text-[13px] text-[#5B6F82] max-w-lg mx-auto">
          Upload a procurement or supplier spreadsheet in the Data Upload Center to compute dynamic Supplier Risk DNA profiles.
        </p>
        <button
          type="button"
          onClick={() => navigateTo("uploads")}
          className="px-4 py-2 rounded-lg text-[13px] font-medium text-white bg-[#345875] hover:bg-[#294760] cursor-pointer"
        >
          Open Data Upload Center
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Governance / Neutrality Principle Note */}
      <div className="bg-white rounded-xl border border-[#BFCFD9] shadow-sm px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <Info className="w-4.5 h-4.5 text-[#345875] shrink-0 mt-0.5" />
          <p className="text-[13px] text-[#172D46]">
            <strong className="font-semibold text-[#172D46]">
              Supplier Risk DNA Methodology ({activeDataset.isDemo ? "DEMO DATA" : activeDataset.label}):
            </strong>{" "}
            Risk scores (0–100) combine documented 3-way matching variances, spend concentration, price volatility, and payment anomalies. Confirmed data inconsistencies are explicitly separated from potential risks requiring investigation.
          </p>
        </div>
        {supplierRiskDna.length > 3 && (
          <div className="relative shrink-0 w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#5B6F82] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter suppliers..."
              aria-label="Filter supplier cards"
              className="w-full pl-8 pr-3 py-1.5 text-[12.5px] bg-[#EAF0F4] border border-[#C2D2DF] rounded-lg text-[#172D46] placeholder-[#5B6F82] focus:outline-none focus:bg-white focus:border-[#345875]"
            />
          </div>
        )}
      </div>

      {/* Supplier Risk DNA Profile Cards */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {filteredDna.map((dna) => {
          const isSelected = dna.supplier.id === selectedDna.supplier.id;
          const scoreColor =
            dna.riskScore >= 60
              ? "text-[#964950]"
              : dna.riskScore >= 30
              ? "text-[#9E7836]"
              : "text-[#2A635D]";
          return (
            <div
              key={dna.supplier.id}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              aria-label={`Inspect evidence for ${dna.supplier.name}, risk score ${dna.riskScore} out of 100`}
              onClick={() => setSelectedSupplierId(dna.supplier.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelectedSupplierId(dna.supplier.id);
                }
              }}
              className={`bg-white rounded-xl border transition-all p-5 flex flex-col justify-between cursor-pointer ${
                isSelected
                  ? "border-[#345875] ring-1 ring-[#345875] shadow-md"
                  : "border-[#BFCFD9] shadow-sm hover:border-[#345875]/60"
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11.5px] font-mono text-[#5B6F82]">
                      {dna.supplier.code} · {dna.supplier.city}
                    </span>
                    <h2 className="text-[15.5px] font-semibold text-[#172D46] mt-0.5 truncate">
                      {dna.supplier.name}
                    </h2>
                    <p className="text-[12px] text-[#5B6F82] truncate">
                      {dna.supplier.category}
                    </p>
                  </div>
                  <PriorityLabel priority={dna.reviewPriority} />
                </div>

                {/* Risk Score & Category Strip */}
                <div className="mt-3 pt-3 border-t border-[#E4ECF2] flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="text-[#5B6F82]">
                    Risk Score:{" "}
                    <strong className={`font-mono tabular-nums ${scoreColor}`}>
                      {dna.riskScore}/100
                    </strong>
                    <span className="text-[#5B6F82]"> · {dna.riskCategory}</span>
                  </span>
                  <span className="font-mono tabular-nums text-[12px] text-[#5B6F82]">
                    Share: {formatPercent(dna.concentrationSharePercent)}
                  </span>
                </div>

                {/* Key Metrics Grid */}
                <div className="grid grid-cols-2 gap-3 mt-3 pt-3 border-t border-[#E4ECF2]">
                  <div>
                    <div className="text-[11.5px] text-[#5B6F82]">
                      Total Transactions
                    </div>
                    <div className="text-[20px] font-semibold text-[#172D46] tabular-nums">
                      {formatNumber(dna.totalTransactions)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-[#5B6F82]">
                      Flagged Transactions
                    </div>
                    <div
                      className={`text-[20px] font-semibold tabular-nums ${
                        dna.flaggedTransactions > 0
                          ? "text-[#964950]"
                          : "text-[#2A635D]"
                      }`}
                    >
                      {formatNumber(dna.flaggedTransactions)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-[#5B6F82]">
                      Discrepancy Rate
                    </div>
                    <div className="text-[18px] font-semibold font-mono tabular-nums text-[#172D46]">
                      {formatPercent(dna.discrepancyRate)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-[#5B6F82]">
                      Potential Exposure
                    </div>
                    <div className="text-[18px] font-semibold font-mono tabular-nums text-[#172D46]">
                      {formatINR(dna.potentialExposure)}
                    </div>
                  </div>
                </div>

                {/* Recurring Patterns */}
                <div className="mt-4 pt-3 border-t border-[#E4ECF2]">
                  <div className="text-[11.5px] font-semibold text-[#5B6F82] mb-1.5">
                    Recurring Discrepancy Patterns
                  </div>
                  {dna.recurringPatterns.length === 0 ? (
                    <p className="text-[12.5px] text-[#2A635D] flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#397F78] shrink-0" />
                      <span>Zero recurring variances observed</span>
                    </p>
                  ) : (
                    <ul className="space-y-1 text-[12.5px] text-[#172D46]">
                      {dna.recurringPatterns.map((p) => (
                        <li
                          key={p.type}
                          className="flex items-center justify-between"
                        >
                          <span>{p.label}</span>
                          <span className="font-mono text-[12px] text-[#5B6F82] tabular-nums">
                            {p.count} case{p.count > 1 ? "s" : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-[#E4ECF2] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedSupplierId(dna.supplier.id);
                  }}
                  className="text-[12.5px] font-semibold text-[#345875] hover:text-[#172D46] hover:underline cursor-pointer"
                >
                  {isSelected ? "Inspecting Evidence Below" : "Inspect Evidence"}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    navigateTo("copilot", { supplierId: dna.supplier.id });
                  }}
                  className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#172D46] hover:text-[#345875] cursor-pointer"
                >
                  <Bot className="w-3.5 h-3.5 text-[#397F78]" />
                  <span>Ask Copilot</span>
                </button>
              </div>
            </div>
          );
        })}
      </section>

      {/* Comparative Chart & Selected Supplier Evidence Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Discrepancy Rate Comparison Chart */}
        <section className="lg:col-span-5 bg-white rounded-xl border border-[#BFCFD9] shadow-sm p-5">
          <h2 className="text-[16px] font-semibold text-[#172D46]">
            Discrepancy Rate by Supplier (%)
          </h2>
          <p className="text-[12.5px] text-[#5B6F82] mt-0.5 mb-4">
            Flagged transactions as a share of audit volume{supplierRiskDna.length > 8 ? " (Top 8 by Risk Score)" : ""}
          </p>

          <div
            className="h-[240px] w-full"
            role="img"
            aria-label="Bar chart showing percentage discrepancy rate by supplier"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 10, right: 16, left: 0, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#DDE6ED" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: "#5B6F82", fontSize: 12 }}
                  axisLine={{ stroke: "#BDCEDB" }}
                  tickLine={false}
                />
                <YAxis
                  unit="%"
                  domain={[0, maxRate]}
                  tick={{ fill: "#5B6F82", fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value) => [`${value}%`, "Discrepancy Rate"]}
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    borderColor: "#BDCEDB",
                    borderRadius: "8px",
                    fontSize: "12px",
                    color: "#172D46",
                  }}
                />
                <Bar dataKey="rate" radius={[4, 4, 0, 0]} maxBarSize={56}>
                  {chartData.map((entry) => (
                    <Cell
                      key={entry.name}
                      fill={
                        entry.rate >= 25
                          ? "#B9656D"
                          : entry.rate > 0
                          ? "#C39A59"
                          : "#397F78"
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Evidence Behind Risk Indicators */}
        <section className="lg:col-span-7 bg-white rounded-xl border border-[#BFCFD9] shadow-sm p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#E4ECF2]">
            <div>
              <h2 className="text-[16px] font-semibold text-[#172D46]">
                Evidence Log: {selectedDna.supplier.name}
              </h2>
              <p className="text-[12.5px] text-[#5B6F82]">
                Risk Score: <strong className="font-mono text-[#172D46]">{selectedDna.riskScore}/100</strong> ({selectedDna.riskCategory}) · Total Spend: <strong className="font-mono text-[#172D46]">{formatINR(selectedDna.totalSpend)}</strong> · Concentration: <strong className="font-mono text-[#172D46]">{formatPercent(selectedDna.concentrationSharePercent)}</strong>
              </p>
            </div>
            <PriorityLabel priority={selectedDna.reviewPriority} />
          </div>

          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="text-[12px] font-semibold text-[#964950]">
                Confirmed Data Inconsistencies
              </div>
              {selectedDna.confirmedInconsistencies.length === 0 ? (
                <p className="text-[12.5px] text-[#2A635D] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#397F78] shrink-0" />
                  <span>No confirmed document or billing inconsistencies.</span>
                </p>
              ) : (
                selectedDna.confirmedInconsistencies.map((line, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-2 text-[12.5px] text-[#172D46]"
                  >
                    <ShieldAlert className="w-4 h-4 text-[#B9656D] shrink-0 mt-0.5" />
                    <span>{line}</span>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2">
              <div className="text-[12px] font-semibold text-[#9E7836]">
                Potential Risks Requiring Investigation
              </div>
              {selectedDna.potentialRisks.length === 0 ? (
                <p className="text-[12.5px] text-[#5B6F82]">
                  No concentration, price-drift, or payment anomalies flagged.
                </p>
              ) : (
                selectedDna.potentialRisks.map((line, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-2 text-[12.5px] text-[#172D46]"
                  >
                    <AlertTriangle className="w-4 h-4 text-[#C39A59] shrink-0 mt-0.5" />
                    <span>{line}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-[#E4ECF2]">
            <h3 className="text-[13.5px] font-semibold text-[#172D46] mb-3">
              Transaction History ({selectedSupplierTransactions.length} Records)
            </h3>
            {selectedSupplierTransactions.length === 0 ? (
              <div className="p-4 rounded-lg bg-[#EAF0F4] border border-[#C2D2DF] text-[12.5px] text-[#5B6F82]">
                Uploaded dataset contains supplier-level summary figures only ({selectedDna.totalTransactions} reported orders, {selectedDna.flaggedTransactions} flagged). No individual PO/Invoice/GRN rows were provided.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-64 overflow-y-auto border border-[#C2D2DF] rounded-lg">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-[#EAF0F4] border-b border-[#C2D2DF] text-[11.5px] font-semibold text-[#5B6F82]">
                    <tr>
                      <th scope="col" className="py-2 px-3">ID / Date</th>
                      <th scope="col" className="py-2 px-3">Verification Finding</th>
                      <th scope="col" className="py-2 px-3 text-right">Exposure</th>
                      <th scope="col" className="py-2 px-3">Status</th>
                      <th scope="col" className="py-2 px-3 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7EEF3] text-[12.5px]">
                    {selectedSupplierTransactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-[#EAF0F4]/75">
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-mono font-medium text-[#172D46]">
                            {tx.id}
                          </div>
                          <div className="text-[11px] text-[#5B6F82]">
                            {formatDateShort(tx.date)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-[#172D46]">
                          {tx.analysis.isFlagged
                            ? tx.analysis.discrepancies
                                .map((d) => d.label)
                                .join(" + ")
                            : "Verified 3-Way Match"}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                            tx.activeExposure > 0
                              ? "text-[#964950] font-semibold"
                              : "text-[#5B6F82]"
                          }`}
                        >
                          {formatINR(tx.activeExposure)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <StatusLabel status={tx.resolutionStatus} />
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              navigateTo("matching", { transactionId: tx.id })
                            }
                            className="inline-flex items-center gap-1 text-[#345875] hover:text-[#172D46] hover:underline font-semibold cursor-pointer"
                          >
                            <FileSearch className="w-3.5 h-3.5" />
                            <span>Match</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
