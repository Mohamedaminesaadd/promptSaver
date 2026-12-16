import { Component, type ErrorInfo, type ReactNode } from "react";

import { ErrorState } from "@/components/common/ErrorState";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Last-resort boundary for render errors outside the router (providers, router setup). */
export class AppErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Unhandled render error", error, info.componentStack);
  }

  override render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="mx-auto max-w-2xl px-4 py-12">
          <ErrorState
            title="PromptOS hit an unexpected error"
            error={this.state.error}
            onRetry={() => {
              window.location.reload();
            }}
          />
        </div>
      );
    }
    return this.props.children;
  }
}
