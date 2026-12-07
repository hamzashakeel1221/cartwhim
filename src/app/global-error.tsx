"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/browser-errors";

// Last-resort page when the root layout itself fails. It replaces the whole document, so it has its own <html>.
export default function GlobalError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  useEffect(() => {
    reportClientError(error, { boundary: "global", digest: error.digest });
  }, [error]);
  return (
    <html lang="en-PK">
      <body
        style={{ fontFamily: "system-ui, sans-serif", textAlign: "center", padding: "6rem 1rem" }}
      >
        <h1>Something went wrong</h1>
        <p>Please reload the page. If it keeps happening, order on WhatsApp and we will help.</p>
        <button type="button" onClick={reset} style={{ marginTop: 16, padding: "8px 16px" }}>
          Try again
        </button>
      </body>
    </html>
  );
}
