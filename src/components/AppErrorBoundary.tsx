import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  error: Error | null;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('AppErrorBoundary caught an unexpected render error', error, errorInfo);
  }

  private handleRetry = () => {
    this.setState({ error: null });
    window.location.reload();
  };

  render() {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-dvh items-center justify-center bg-app-bg px-6 py-10 text-label">
        <div className="w-full max-w-md rounded-[28px] border border-separator bg-panel/95 p-6 shadow-[0_24px_80px_rgba(0,0,0,0.28)] backdrop-blur-xl">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-accent/12 text-accent">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-semibold">Something went wrong</h1>
          <p className="mt-2 text-sm leading-6 text-label-2">
            Minnatus Samee hit an unexpected screen error. Your library and playback state are safe.
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="mt-5 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-white transition active:scale-[0.98]"
          >
            <RotateCcw className="h-4 w-4" />
            Reload app
          </button>
        </div>
      </div>
    );
  }
}
