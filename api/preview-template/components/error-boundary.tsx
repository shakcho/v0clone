'use client';

import React, { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    this.setState({ errorInfo });
    
    // Parse error message for additional context
    let details: string | undefined;
    let errorType: string = 'runtime';
    const message = error.message || '';
    
    // Check for import/export errors
    if (message.includes('is not exported from') || message.includes('Element type is invalid')) {
      errorType = 'module';
      details = 'A component or function is not being imported correctly. Check default vs named exports.';
    } else if (message.includes('is not a function')) {
      const match = message.match(/(\w+)\s+is not a function/);
      if (match) {
        details = `'${match[1]}' exists but is not a function. Check the import statement.`;
      }
    } else if (message.includes('is not defined')) {
      const match = message.match(/(\w+)\s+is not defined/);
      if (match) {
        details = `'${match[1]}' is not defined. Check if it's imported or declared.`;
      }
    }
    
    // Extract file from stack trace
    let file: string | undefined;
    let line: number | undefined;
    if (error.stack) {
      const fileMatch = error.stack.match(/([a-zA-Z0-9_\-\/\.]+\.[tj]sx?):(\d+)/);
      if (fileMatch) {
        file = fileMatch[1];
        line = parseInt(fileMatch[2]);
      }
    }
    
    // Report error to parent window (if in iframe)
    if (typeof window !== 'undefined' && window.parent !== window) {
      window.parent.postMessage({
        type: 'preview-error',
        error: {
          type: errorType,
          message: error.message,
          stack: error.stack,
          componentStack: errorInfo.componentStack,
          file: file,
          line: line,
          details: details,
        }
      }, '*');
    }
    
    console.error('[ErrorBoundary] Caught error:', error, errorInfo);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-red-50 flex items-center justify-center p-4">
          <div className="max-w-2xl w-full bg-white rounded-lg shadow-lg p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center">
                <svg className="w-6 h-6 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
              <div>
                <h1 className="text-lg font-semibold text-red-700">Runtime Error</h1>
                <p className="text-sm text-red-600">{this.state.error?.name || 'Error'}</p>
              </div>
            </div>
            <div className="bg-red-50 rounded p-4 mb-4">
              <p className="font-mono text-sm text-red-800 break-all">
                {this.state.error?.message}
              </p>
            </div>
            {this.state.error?.stack && (
              <details className="text-xs">
                <summary className="cursor-pointer text-gray-600 hover:text-gray-900">Stack trace</summary>
                <pre className="mt-2 p-2 bg-gray-100 rounded overflow-auto max-h-48 text-gray-700">
                  {this.state.error.stack}
                </pre>
              </details>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

