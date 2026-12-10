import { Component, type ReactNode } from "react";
import { SomethingWentWrongPage } from "../features/system/index.ts";

export interface ErrorBoundaryProps {
  readonly children: ReactNode;
}

interface ErrorBoundaryState {
  readonly hasError: boolean;
  readonly requestId?: string;
}

export function extractRequestId(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("requestId" in error)) {
    return undefined;
  }
  const value = error.requestId;
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      requestId: extractRequestId(error),
    };
  }

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <SomethingWentWrongPage
          requestId={this.state.requestId}
          onRetry={() => {
            this.setState({ hasError: false, requestId: undefined });
          }}
        />
      );
    }
    return this.props.children;
  }
}
