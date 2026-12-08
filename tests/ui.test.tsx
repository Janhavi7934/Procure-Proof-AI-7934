import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ErrorBoundary } from "../src/components/Common/ErrorBoundary";
import { ProcurementProvider } from "../src/context/ProcurementContext";
import { WorkspaceShell } from "../src/App";
import { DashboardView } from "../src/components/Dashboard/DashboardView";
import { TransactionsView } from "../src/components/Transactions/TransactionsView";
import { DocumentMatchingView } from "../src/components/Matching/DocumentMatchingView";
import { SupplierIntelligenceView } from "../src/components/Suppliers/SupplierIntelligenceView";
import { FinancialLeakageView } from "../src/components/Leakage/FinancialLeakageView";
import { InvestigationCopilotView } from "../src/components/Copilot/InvestigationCopilotView";
import { ResolutionCentreView } from "../src/components/Resolution/ResolutionCentreView";
import { ReportsView } from "../src/components/Reports/ReportsView";
import { DataUploadCenterView } from "../src/components/DataCenter/DataUploadCenterView";

function renderInProvider(node: React.ReactElement): string {
  return renderToStaticMarkup(
    React.createElement(ProcurementProvider, null, node)
  );
}

test("UI: WorkspaceShell renders skip-to-content link, navigation, and main landmark", () => {
  const html = renderInProvider(React.createElement(WorkspaceShell));
  assert.ok(html.includes('href="#main-content"'));
  assert.ok(html.includes("Skip to main content"));
  assert.ok(html.includes('id="main-content"'));
  assert.ok(html.includes('aria-current="page"'));
  assert.ok(html.includes("ProcureProof AI"));
});

test("UI & Accessibility: all 9 workspace views render cleanly with semantic ARIA attributes", () => {
  const dash = renderInProvider(React.createElement(DashboardView));
  assert.ok(dash.includes("Total Transactions"));
  assert.ok(dash.includes('role="img"'));
  assert.ok(dash.includes('scope="col"'));

  const txView = renderInProvider(React.createElement(TransactionsView));
  assert.ok(txView.includes('for="tx-filter-supplier"'));
  assert.ok(txView.includes('aria-pressed="true"'));
  assert.ok(txView.includes('scope="col"'));

  const matchView = renderInProvider(React.createElement(DocumentMatchingView));
  assert.ok(matchView.includes('aria-label="Document matching mode"'));
  assert.ok(matchView.includes("Purchase Order (PO)"));

  const supView = renderInProvider(React.createElement(SupplierIntelligenceView));
  assert.ok(supView.includes('role="button"'));
  assert.ok(supView.includes('aria-pressed='));
  assert.ok(supView.includes('role="img"'));

  const leakageView = renderInProvider(React.createElement(FinancialLeakageView));
  assert.ok(leakageView.includes("Potential Overbilling"));
  assert.ok(leakageView.includes('role="img"'));
  assert.ok(leakageView.includes('scope="col"'));

  const copilotView = renderInProvider(React.createElement(InvestigationCopilotView));
  assert.ok(copilotView.includes('role="log"'));
  assert.ok(copilotView.includes('aria-live="polite"'));
  assert.ok(copilotView.includes('role="tablist"'));

  const resolutionView = renderInProvider(React.createElement(ResolutionCentreView));
  assert.ok(resolutionView.includes('role="tablist"'));
  assert.ok(resolutionView.includes('for="res-outcome"'));
  assert.ok(resolutionView.includes('aria-label="Investigation note"'));

  const reportsView = renderInProvider(React.createElement(ReportsView));
  assert.ok(reportsView.includes("Transaction Summary Report"));
  assert.ok(reportsView.includes('scope="col"'));

  const uploadsView = renderInProvider(React.createElement(DataUploadCenterView));
  assert.ok(uploadsView.includes('role="tablist"'));
  assert.ok(uploadsView.includes("Data Upload Center"));
});

test("UI: ErrorBoundary renders children cleanly when healthy", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      ErrorBoundary,
      null,
      React.createElement("div", null, "Healthy workspace content")
    )
  );
  assert.ok(html.includes("Healthy workspace content"));
});
