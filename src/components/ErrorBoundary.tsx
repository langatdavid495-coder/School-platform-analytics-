import React from 'react';
import { FIREBASE_DATABASE_ID, FIREBASE_PROJECT_ID } from '../lib/firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', isQuotaError: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = error.message || 'An unexpected error occurred.';
    let isQuotaError = false;
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string; path?: string };
      if (parsed?.error) {
        message = `${parsed.error}${parsed.path ? ` (${parsed.operationType || 'op'} on ${parsed.path})` : ''}`;
        if (parsed.error.includes('Free daily') || parsed.error.includes('Quota exceeded')) {
          isQuotaError = true;
        }
      }
    } catch {
      if (message.includes('Free daily') || message.includes('Quota exceeded')) {
        isQuotaError = true;
      }
    }
    return { hasError: true, message, isQuotaError };
  }

  render() {
    if (this.state.hasError) {
      const upgradeUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIREBASE_DATABASE_ID}/data?openUpgradeDialog=true`;
      return (
        <div className="min-h-screen bg-[#F5F7FA] flex items-center justify-center p-6">
          <div className="max-w-lg w-full rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h1 className="text-lg font-bold text-[#0F1F33]">
              {this.state.isQuotaError ? 'Daily database quota reached' : 'Something went wrong'}
            </h1>
            <p className="text-sm leading-relaxed text-slate-600">{this.state.message}</p>
            {this.state.isQuotaError && (
              <p className="text-xs leading-relaxed text-slate-600">
                Free-tier daily quota resets at midnight Pacific. You can check usage or upgrade in the{' '}
                <a
                  href={upgradeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-[#0F627A] underline"
                >
                  Firebase Console
                </a>
                .
              </p>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center rounded-lg bg-[#0F627A] px-4 py-2 text-sm font-medium text-white hover:bg-[#0B4D61]"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
