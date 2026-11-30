"use client";

import { useEffect } from "react";
import { configureBrowserErrors, reportClientError } from "@/lib/browser-errors";

/** Catches uncaught browser errors and promise rejections and sends them to Sentry. Renders nothing. */
export function ErrorReporter({
  config,
}: {
  config: { dsn: string; environment?: string; release?: string } | null;
}) {
  useEffect(() => {
    configureBrowserErrors(config);
    if (!config) return;
    const onError = (e: ErrorEvent) =>
      reportClientError(e.error ?? e.message, { source: "window.onerror" }, e.filename);
    const onRejection = (e: PromiseRejectionEvent) =>
      reportClientError(e.reason, { source: "unhandledrejection" });
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, [config]);
  return null;
}
