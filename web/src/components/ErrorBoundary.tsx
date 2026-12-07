import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** At most one automatic reload per tab session, so a permanently broken
 *  deploy cannot trap the user in a reload loop. */
const CHUNK_RELOAD_KEY = 'shopzy.chunk-reload';

const CHUNK_FAILURE = /dynamically imported module|Loading chunk|Importing a module script failed/i;

/**
 * Catches render-time crashes so a single broken component cannot white-screen
 * the app. Also recovers from the deploy case: an open tab holds the old
 * index.html, its route chunks were replaced with new hashes, and the lazy
 * import 404s — one reload picks up the fresh manifest.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled render error', error, info.componentStack);
    if (!CHUNK_FAILURE.test(error.message)) return;
    try {
      if (!sessionStorage.getItem(CHUNK_RELOAD_KEY)) {
        sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
        window.location.reload();
      }
    } catch {
      /* sessionStorage blocked — fall through to the manual reload UI */
    }
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-lg font-bold text-slate-900">Something went wrong</h1>
          <p className="mt-2 text-sm text-slate-600">
            The page hit an unexpected error. Reloading usually fixes it — if it keeps happening, please try again in a
            few minutes.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex items-center justify-center rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Reload page
          </button>
        </div>
      </div>
    );
  }
}
