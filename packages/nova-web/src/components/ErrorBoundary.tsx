/* SPDX-License-Identifier: AGPL-3.0-only */
import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = {
  children: ReactNode;
  /** Compact fallback for a single route or dashboard widget. */
  variant?: 'page' | 'widget';
  resetKey?: string;
};

type State = { error: Error | null };

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI error boundary', error, info.componentStack);
  }

  componentDidUpdate(prevProps: Props): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    const widget = this.props.variant === 'widget';
    return (
      <div
        role="alert"
        className={widget
          ? 'h-full rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800'
          : 'mx-auto mt-12 max-w-lg rounded-xl border border-red-200 bg-white p-6 text-sm text-gray-800 shadow-sm'}
      >
        <p className="font-semibold text-red-800">{widget ? 'This widget failed to load.' : 'Something went wrong.'}</p>
        <p className="mt-1 text-gray-600">
          {widget ? 'The rest of the dashboard is still available.' : 'Reload the page, or go back and try again.'}
        </p>
        {!widget && (
          <button
            type="button"
            className="mt-4 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
            onClick={() => this.setState({ error: null })}
          >
            Try again
          </button>
        )}
      </div>
    );
  }
}
