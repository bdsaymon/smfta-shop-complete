type AppErrorOptions = {
  mechanism?: "manual" | "onerror" | "unhandledrejection" | "react_error_boundary";
  handled?: boolean;
  severity?: "error" | "warning" | "info";
};

/**
 * Optional client-side error sink.
 *
 * The host platform (if any) may inject `window.__appEvents` to receive error
 * reports. This project is fully self-hosted, so the hook is simply absent and
 * this function becomes a no-op. No third-party reporting is ever contacted.
 */
export function reportAppError(
  error: unknown,
  context: Record<string, unknown> = {},
) {
  if (typeof window === "undefined") return;
  const sink = (
    window as unknown as {
      __appEvents?: {
        captureException?: (
          error: unknown,
          context?: Record<string, unknown>,
          options?: AppErrorOptions,
        ) => void;
      };
    }
  ).__appEvents;
  sink?.captureException?.(
    error,
    { source: "react_error_boundary", route: window.location.pathname, ...context },
    { mechanism: "react_error_boundary", handled: false, severity: "error" },
  );
  if (import.meta.env.DEV) {
    console.error("[msfta] unhandled route error", error, context);
  }
}