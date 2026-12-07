"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/browser-errors";

// Shown instead of a blank "Application error" page when something on an admin page fails in the browser.
// Your change has usually been saved already; reloading shows the latest version.
export default function AdminError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  useEffect(() => {
    console.error(error);
    reportClientError(error, { boundary: "admin", digest: error.digest });
  }, [error]);
  return (
    <div className="container-x max-w-2xl pt-16">
      <h1 className="text-2xl font-extrabold tracking-tight">Something went wrong on this page</h1>
      <p className="mt-2 text-sm text-stone-600">
        Your last change was most likely saved. Reload the page to see the latest version.
      </p>
      <div className="mt-5 flex gap-3">
        <button type="button" onClick={() => window.location.reload()} className="btn btn-primary">
          Reload page
        </button>
        <button type="button" onClick={reset} className="btn btn-ghost">
          Try again
        </button>
      </div>
      <p className="mt-6 rounded-xl bg-stone-100 px-3 py-2 font-mono text-xs break-words text-stone-600">
        {error.message || "Unknown error"}
        {error.digest ? ` (ref ${error.digest})` : ""}
      </p>
    </div>
  );
}
