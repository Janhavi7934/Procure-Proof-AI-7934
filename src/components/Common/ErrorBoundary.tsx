import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message:
        error instanceof Error
          ? error.message
          : "An unexpected rendering error occurred.",
    };
  }

  handleRecover = () => {
    this.setState({ hasError: false, message: "" });
  };

  handleResetStorageAndReload = () => {
    try {
      localStorage.removeItem("procureproof_active_dataset_v1");
    } catch {
      // Ignore storage access restrictions
    }
    this.setState({ hasError: false, message: "" });
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="min-h-screen bg-[#D4E0E8] text-[#172D46] flex items-center justify-center p-6"
      >
        <div className="max-w-lg w-full bg-white rounded-xl border border-[#BFCFD9] shadow-md p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#B9656D]/15 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-[#B9656D]" />
            </div>
            <div>
              <h1 className="text-[17px] font-semibold text-[#172D46]">
                Workspace Recovery Mode
              </h1>
              <p className="text-[13px] text-[#5B6F82] mt-1">
                ProcureProof AI encountered an unexpected issue while rendering the active view. Your uploaded records and resolution logs remain safely preserved.
              </p>
            </div>
          </div>

          {this.state.message && (
            <div className="p-3 rounded-lg bg-[#EAF0F4] border border-[#C2D2DF] text-[12px] font-mono text-[#172D46]">
              {this.state.message}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={this.handleRecover}
              className="px-4 py-2 rounded-lg text-[13px] font-medium text-white bg-[#345875] hover:bg-[#294760] cursor-pointer"
            >
              Retry View
            </button>
            <button
              type="button"
              onClick={this.handleResetStorageAndReload}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[13px] font-medium text-[#172D46] bg-[#EAF0F4] border border-[#C2D2DF] hover:bg-[#D4E0E8] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Switch to Demo Data & Reload</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
