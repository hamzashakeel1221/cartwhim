// Next.js calls onRequestError for every uncaught error in route handlers, server actions, pages and middleware.
// They are logged as JSON (Workers Logs) and sent to Sentry when SENTRY_DSN is set.
import type { Instrumentation } from "next";

export function register() {
  // Nothing to set up at start-up; this file only exists for onRequestError below.
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  const { log } = await import("./lib/log");
  const digest = (error as { digest?: string } | null)?.digest;
  // Redirects and notFound() are thrown as errors but are not failures.
  if (
    typeof digest === "string" &&
    /^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK)/.test(digest)
  )
    return;
  const path = request.path.split("?")[0];
  log.error(
    "request.failed",
    error,
    {
      method: request.method,
      path,
      routePath: context.routePath,
      routeType: context.routeType,
      renderSource: context.renderSource,
      digest,
    },
    { url: path, method: request.method },
  );
};
