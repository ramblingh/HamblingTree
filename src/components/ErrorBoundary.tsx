import React from 'react';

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
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#F7F4EE] dark:bg-[#151311] text-[#1C1917] dark:text-[#F2ECE1]">
          <div className="max-w-lg w-full rounded-xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] p-8 text-center space-y-4">
            <h1 className="font-serif text-3xl font-semibold">Something Interrupted the Archive</h1>
            <p className="text-sm text-[#57534E] dark:text-[#ADA59A] break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2 rounded-lg bg-[#1B4332] dark:bg-[#52B788] text-white dark:text-[#151311] text-sm font-medium cursor-pointer"
            >
              Reload Archive
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
