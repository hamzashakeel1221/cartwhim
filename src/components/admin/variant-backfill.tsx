"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

type Counts = {
  remaining: number;
  withOptions: number;
  options: number;
  singleOption: number;
  failed: number;
};
const H = { "x-cartwhim-admin": "1", "content-type": "application/json" };

// One-time step after the sizes and colours update: loads every option of the products imported earlier
// (8 products per step). Keep this tab open while it runs; it can be paused, and finished products are skipped.
type StepBody = Counts & { error?: string; processed?: number; stop?: boolean };

/** Runs one backfill step. `b` is null when the answer was not JSON (an error page from Cloudflare). */
async function step(query: string): Promise<{ r: Response; b: StepBody | null }> {
  const r = await fetch(`/admin/api/hhc/variants${query}`, { method: "POST", headers: H });
  const text = await r.text();
  try {
    return { r, b: JSON.parse(text) as StepBody };
  } catch {
    return { r, b: null };
  }
}

/** Waits a little longer after each cut-off step; gives up after the fifth in a row. */
async function retryAfterCutOff(r: Response, b: StepBody | null, misses: number) {
  if (misses > 4)
    throw new Error(
      b?.error ?? `Cloudflare stopped the step (${r.status}). Press the button again in a minute.`,
    );
  await new Promise((res) => setTimeout(res, 3000 * misses));
}

export function VariantBackfill() {
  const [c, setC] = useState<Counts | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef(false);

  useEffect(() => {
    fetch("/admin/api/hhc/variants", { headers: H })
      .then(async (r) => {
        const b = (await r.json()) as Counts & { error?: string; processed?: number };
        if (!r.ok) throw new Error(b.error ?? "Could not load");
        setC(b);
      })
      .catch((e) => setError(e.message));
  }, []);

  async function run(mode: "" | "retry" | "redo" = "") {
    setRunning(true);
    setError(null);
    stop.current = false;
    // Only the first step carries ?retry=1 or ?redo=1.
    let query = mode ? `?${mode}=1` : "";
    try {
      let misses = 0;
      while (!stop.current) {
        const { r, b } = await step(query);
        query = "";
        // Cloudflare sometimes cuts a step off and answers with an HTML error page: wait a moment and try again.
        if (!b || (!r.ok && !b.stop)) {
          misses++;
          await retryAfterCutOff(r, b, misses);
          continue;
        }
        if (!r.ok) throw new Error(b.error ?? `Stopped (${r.status})`);
        misses = 0;
        setC(b);
        if (!b.processed || b.remaining === 0) break;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Stopped");
    }
    setRunning(false);
  }

  if (!c && !error) return null;
  return (
    <section className="rounded-3xl bg-white p-5 ring-1 ring-stone-200/70">
      <h2 className="text-lg font-bold">Sizes and colours for imported products</h2>
      <p className="mt-1 text-sm text-stone-500">
        Products imported before sizes and colours existed have only one of their HHC options. This
        loads all options, so customers can choose their size or colour. Run it once.
      </p>
      {c && (
        <p className="mt-3 text-sm">
          <b>{c.remaining}</b> to check · <b>{c.withOptions}</b> now have options ({c.options}{" "}
          options in all) · {c.singleOption} have only one option
          {c.failed > 0 && (
            <>
              {" "}
              · <span className="text-red-600">{c.failed} failed</span>
            </>
          )}
        </p>
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {running ? (
          <button
            type="button"
            onClick={() => {
              stop.current = true;
            }}
            className="btn btn-dark"
          >
            <Pause className="h-4 w-4" /> Pause
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => run()}
              disabled={!c || c.remaining === 0}
              className="btn btn-primary"
            >
              <Play className="h-4 w-4" /> Load sizes and colours
            </button>
            {c && c.withOptions + c.singleOption > 0 && (
              <button type="button" onClick={() => run("redo")} className="btn btn-ghost">
                Read option names again
              </button>
            )}
            {c && c.failed > 0 && (
              <button type="button" onClick={() => run("retry")} className="btn btn-ghost">
                Retry failed
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
