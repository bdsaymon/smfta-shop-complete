// Captures the original Error out-of-band so server.ts can recover the stack
// when h3 has already swallowed the throw into a generic 500 Response.

let lastCapturedError: { error: unknown; at: number } | undefined;
const TTL_MS = 5_000;

/**
 * Client disconnects (browser navigates away, stream canceled) surface as
 * `Error: aborted` from Node's http server. They are not app bugs, so they must
 * not be captured or reported as runtime errors.
 */
export function isClientAbort(error: unknown): boolean {
  const message = String((error as { message?: unknown })?.message ?? error ?? "");
  const code = String((error as { code?: unknown })?.code ?? "");
  const name = String((error as { name?: unknown })?.name ?? "");
  return (
    /^aborted$/i.test(message.trim()) ||
    /aborted|ECONNRESET|ERR_STREAM_PREMATURE_CLOSE/i.test(code) ||
    name === "AbortError"
  );
}

function record(error: unknown) {
  if (isClientAbort(error)) return;
  lastCapturedError = { error, at: Date.now() };
}

if (typeof globalThis.addEventListener === "function") {
  globalThis.addEventListener("error", (event) => record((event as ErrorEvent).error ?? event));
  globalThis.addEventListener("unhandledrejection", (event) =>
    record((event as PromiseRejectionEvent).reason),
  );
}

export function consumeLastCapturedError(): unknown {
  if (!lastCapturedError) return undefined;
  if (Date.now() - lastCapturedError.at > TTL_MS) {
    lastCapturedError = undefined;
    return undefined;
  }
  const { error } = lastCapturedError;
  lastCapturedError = undefined;
  return error;
}
