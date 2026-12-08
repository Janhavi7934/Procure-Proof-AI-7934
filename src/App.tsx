import React, { Suspense, lazy, useState } from "react";
import { ErrorBoundary } from "./components/Common/ErrorBoundary";
import { ProcurementProvider, useProcurement } from "./context/ProcurementContext";
import { Sidebar } from "./components/Layout/Sidebar";
import { TopBar } from "./components/Layout/TopBar";

const DashboardView = lazy(() =>
  import("./components/Dashboard/DashboardView").then((m) => ({
    default: m.DashboardView,
  }))
);
const DocumentMatchingView = lazy(() =>
  import("./components/Matching/DocumentMatchingView").then((m) => ({
    default: m.DocumentMatchingView,
  }))
);
const TransactionsView = lazy(() =>
  import("./components/Transactions/TransactionsView").then((m) => ({
    default: m.TransactionsView,
  }))
);
const SupplierIntelligenceView = lazy(() =>
  import("./components/Suppliers/SupplierIntelligenceView").then((m) => ({
    default: m.SupplierIntelligenceView,
  }))
);
const FinancialLeakageView = lazy(() =>
  import("./components/Leakage/FinancialLeakageView").then((m) => ({
    default: m.FinancialLeakageView,
  }))
);
const InvestigationCopilotView = lazy(() =>
  import("./components/Copilot/InvestigationCopilotView").then((m) => ({
    default: m.InvestigationCopilotView,
  }))
);
const ResolutionCentreView = lazy(() =>
  import("./components/Resolution/ResolutionCentreView").then((m) => ({
    default: m.ResolutionCentreView,
  }))
);
const ReportsView = lazy(() =>
  import("./components/Reports/ReportsView").then((m) => ({
    default: m.ReportsView,
  }))
);
const DataUploadCenterView = lazy(() =>
  import("./components/DataCenter/DataUploadCenterView").then((m) => ({
    default: m.DataUploadCenterView,
  }))
);

const SectionLoader: React.FC = () => (
  <div
    role="status"
    aria-busy="true"
    aria-label="Loading workspace section"
    className="bg-white rounded-xl border border-[#CEDBE5] shadow-sm p-8 flex items-center justify-center min-h-[260px]"
  >
    <div className="flex items-center gap-3 text-[13.5px] font-medium text-[#5B6F82]">
      <span
        className="w-4 h-4 rounded-full border-2 border-[#345875] border-t-transparent animate-spin"
        aria-hidden="true"
      />
      <span>Loading workspace module…</span>
    </div>
  </div>
);

export const WorkspaceShell: React.FC = () => {
  const { activeSection } = useProcurement();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const renderSection = () => {
    switch (activeSection) {
      case "dashboard":
        return <DashboardView />;
      case "matching":
        return <DocumentMatchingView />;
      case "transactions":
        return <TransactionsView />;
      case "suppliers":
        return <SupplierIntelligenceView />;
      case "leakage":
        return <FinancialLeakageView />;
      case "copilot":
        return <InvestigationCopilotView />;
      case "resolution":
        return <ResolutionCentreView />;
      case "reports":
        return <ReportsView />;
      case "uploads":
        return <DataUploadCenterView />;
      default:
        return <DashboardView />;
    }
  };

  return (
    <div className="min-h-screen flex bg-[#D4E0E8] text-[#172D46]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#172D46] focus:text-white focus:text-[13px] focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>
      <Sidebar
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />
      <div className="flex-1 flex flex-col min-w-0">
        <TopBar onOpenMobileMenu={() => setMobileMenuOpen(true)} />
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto focus:outline-none"
        >
          <Suspense fallback={<SectionLoader />}>{renderSection()}</Suspense>
        </main>
      </div>
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ProcurementProvider>
        <WorkspaceShell />
      </ProcurementProvider>
    </ErrorBoundary>
  );
}
