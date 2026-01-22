/**
 * React Error Boundary
 * Catches unhandled errors in the component tree
 */

import React, { Component, type ReactNode } from "react";
import { ErrorPresenter } from "./ErrorPresenter";
import { UI_ERROR_CODES, type UIError } from "@/lib/errors";
import { trackErrorDisplayed } from "@/lib/observability";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: Error, errorInfo: React.ErrorInfo) => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: UIError | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const uiError: UIError = {
      code: UI_ERROR_CODES.UNKNOWN,
      title: "Application Error",
      message: error.message || "An unexpected error occurred in the application.",
      details: error.stack,
      recoverable: true,
      timestamp: Date.now(),
    };

    return {
      hasError: true,
      error: uiError,
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    // Log to console in development
    console.error("ErrorBoundary caught an error:", error, errorInfo);

    // Call optional error handler
    this.props.onError?.(error, errorInfo);

    // Track the error
    if (this.state.error) {
      trackErrorDisplayed(
        this.state.error.code,
        this.state.error.message
      );
    }
  }

  handleReset = (): void => {
    this.setState({ hasError: false, error: null });
  };

  render(): ReactNode {
    if (this.state.hasError && this.state.error) {
      // Use custom fallback if provided
      if (this.props.fallback) {
        return this.props.fallback;
      }

      // Use ErrorPresenter as default fallback
      return (
        <div className="min-h-screen flex items-center justify-center p-4">
          <ErrorPresenter
            error={this.state.error}
            onRetry={this.handleReset}
            showDetails
          />
        </div>
      );
    }

    return this.props.children;
  }
}

/**
 * HOC to wrap a component with ErrorBoundary
 */
export function withErrorBoundary<P extends object>(
  WrappedComponent: React.ComponentType<P>,
  fallback?: ReactNode
): React.FC<P> {
  return function WithErrorBoundaryWrapper(props: P) {
    return (
      <ErrorBoundary fallback={fallback}>
        <WrappedComponent {...props} />
      </ErrorBoundary>
    );
  };
}
