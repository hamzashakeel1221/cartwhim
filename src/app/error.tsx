"use client";

import Link from "next/link";
import { useEffect } from "react";
import { reportClientError } from "@/lib/browser-errors";

// Shown when a page fails to render, instead of a blank screen. The error goes to Sentry with its reference code.
export default function PageError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  useEffect(() => {
    reportClientError(error, { boundary: "page", digest: error.digest });
  }, [error]);
  return (
    <div className="container-x flex flex-col items-center py-24 text-center">
      <h1 className="text-2xl font-extrabold">Something went wrong</h1>
      <p className="mt-2 text-stone-500">
        Please try again. If it keeps happening, order on WhatsApp and we will help.
      </p>
      <div className="mt-8 flex gap-3">
        <button type="button" onClick={reset} className="btn btn-primary">
          Try again
        </button>
        <Link href="/" className="btn btn-ghost">
          Back to home
        </Link>
      </div>
      {error.digest ? (
        <p className="mt-6 font-mono text-xs text-stone-400">Ref {error.digest}</p>
      ) : null}
    </div>
  );
}
