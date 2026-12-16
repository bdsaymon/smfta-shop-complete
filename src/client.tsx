import { StrictMode, startTransition } from "react";
import { hydrateRoot } from "react-dom/client";
import { StartClient } from "@tanstack/react-start/client";

if (typeof window !== "undefined") {
  // Never force an automatic full-page reload on transient chunk/network hiccups.
  // Let route error boundaries display a clean manual retry button instead.
  window.addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
  });
}

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <StartClient />
    </StrictMode>,
  );
});
