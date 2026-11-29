import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('KHUB FIGHT render error:', error, info);
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main className="w-screen h-screen bg-[#0b1312] text-[#f4f1ea] flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-lg border border-amber-400/40 bg-[#101c1a] p-6 text-center shadow-2xl">
            <h1 className="font-pixel text-xl text-amber-300">KHUB FIGHT</h1>
            <p className="mt-3 text-sm text-slate-200">
              Something interrupted the game screen while loading.
            </p>
            <p className="mt-1.5 text-xs text-slate-400 font-mono-tabular break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 px-5 py-2.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-pixel text-xs font-bold tracking-wider cursor-pointer"
            >
              RELOAD GAME
            </button>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
