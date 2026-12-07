// Sends browser errors (crashes, unhandled promise rejections, error boundaries) to Sentry. See sentry-envelope.ts
// for why this is not the official SDK. Configured by <ErrorReporter> in the root layout; does nothing until then.
import {
  buildEnvelope,
  fingerprintOf,
  makeThrottle,
  parseDsn,
  sendEnvelope,
  type Dsn,
} from "./sentry-envelope";

type Config = { dsn: string; environment?: string; release?: string };

let target: (Dsn & { environment?: string; release?: string }) | null = null;
let sent = 0;
const MAX_PER_PAGE = 5;
const allow = makeThrottle(MAX_PER_PAGE);

export function configureBrowserErrors(cfg: Config | null) {
  const dsn = parseDsn(cfg?.dsn);
  target = dsn && cfg ? { ...dsn, environment: cfg.environment, release: cfg.release } : null;
}

// Noise that isn't a bug in this site: browser extensions, cross-origin scripts, benign layout warnings.
const IGNORE =
  /ResizeObserver loop|^Script error\.?$|Non-Error promise rejection captured|AbortError|The operation was aborted|Load failed$|Failed to fetch$|NetworkError when attempting/i;

function messageOf(error: unknown) {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "";
}

export function shouldIgnore(error: unknown, filename?: string) {
  const message = messageOf(error);
  if (IGNORE.test(message)) return true;
  const stack = error instanceof Error ? (error.stack ?? "") : "";
  if (/(chrome|moz|safari(-web)?)-extension:\/\//.test(stack + " " + (filename ?? ""))) return true;
  if (
    filename &&
    typeof location !== "undefined" &&
    filename.startsWith("http") &&
    !filename.startsWith(location.origin)
  )
    return true;
  return false;
}

/** Reports one browser error. Returns the Sentry event id, or undefined when not sent. */
export function reportClientError(
  error: unknown,
  extra?: Record<string, unknown>,
  filename?: string,
) {
  if (
    !target ||
    sent >= MAX_PER_PAGE ||
    shouldIgnore(error, filename) ||
    !allow(fingerprintOf(error))
  )
    return undefined;
  sent++;
  const { eventId, body } = buildEnvelope(target, {
    error,
    platform: "javascript",
    environment: target.environment,
    release: target.release,
    // Path only: query strings can carry order ids or phone numbers (track-order).
    request: {
      url: location.origin + location.pathname,
      headers: { "User-Agent": navigator.userAgent },
    },
    tags: { runtime: "browser" },
    extra,
  });
  void sendEnvelope(target, body);
  return eventId;
}
