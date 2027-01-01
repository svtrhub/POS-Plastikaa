import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Terjadi kesalahan pada aplikasi.',
    };
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="min-h-screen bg-[#F5F5F2] text-[#141A19] flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white rounded-2xl border border-[rgba(17,24,23,0.08)] p-6 space-y-4">
          <h1 className="text-[16px] font-semibold tracking-[-0.01em]">
            Kasir perlu dimuat ulang
          </h1>
          <p className="text-[13px] text-[#525E5C] break-words">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="tactile w-full h-11 rounded-[10px] bg-[#0A3D4A] active:bg-[#062B35] text-white text-[14px] font-medium"
          >
            Muat ulang kasir
          </button>
        </div>
      </div>
    );
  }
}
