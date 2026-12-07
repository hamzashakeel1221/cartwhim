"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Pause, Play } from "lucide-react";

type Item = { slug: string; name: string; score: number; hold?: string };
type Status = {
  source_slug: string;
  status: "done" | "skipped" | "failed";
  product_slug: string | null;
  photos: number;
  videos: number;
  message: string | null;
};
const H = { "x-cartwhim-admin": "1", "content-type": "application/json" };
const PARALLEL = 3;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any; // NOSONAR: untyped JSON from our own admin APIs, read loosely on purpose

// Imports the passed products (best score first) from HHC with all photos and videos at original quality.
// Keep this tab open while it runs. It can be paused and resumed at any time; finished products are never imported twice.
export function BulkImport() {
  const [items, setItems] = useState<Item[]>([]);
  const [progress, setProgress] = useState<Record<string, Status>>({});
  const [limit, setLimit] = useState(1000);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [media, setMedia] = useState<{ photos: number; photos4k: number; videos: number } | null>(
    null,
  );
  const stop = useRef(false);

  // Live 4K numbers: the upscale script updates them, so refresh every 5 minutes while this tab is in front.
  // (Every refresh reads all photo rows in the database, so it must not run often or in a tab left in the background.)
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      fetch("/admin/api/hhc/bulk?stats=1", { headers: H })
        .then((r) => r.json() as Promise<Loose>)
        .then((b) => b.media && setMedia(b.media))
        .catch(() => {});
    }, 5 * 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    fetch("/admin/api/hhc/bulk", { headers: H })
      .then(async (r) => {
        const b = (await r.json()) as Loose;
        if (!r.ok) throw new Error(b.error ?? "Could not load");
        setItems(b.products);
        setProgress(b.progress);
        setMedia(b.media);
      })
      .catch((e) => setError(String(e.message ?? e)));
  }, []);

  const top = items.slice(0, limit);
  const counts = { done: 0, skipped: 0, failed: 0, photos: 0, videos: 0 };
  for (const it of top) {
    const s = progress[it.slug];
    if (!s) continue;
    counts[s.status]++;
    counts.photos += s.photos;
    counts.videos += s.videos;
  }
  const finished = counts.done + counts.skipped;
  const left = top.length - finished;

  async function run(retryFailed = false) {
    setError(null);
    stop.current = false;
    setRunning(true);
    const queue = top.filter((it) => {
      const s = progress[it.slug]?.status;
      return !s || (retryFailed && s === "failed");
    });
    let i = 0;
    const worker = async () => {
      while (!stop.current && i < queue.length) {
        const it = queue[i++];
        try {
          const res = await fetch("/admin/api/hhc/bulk", {
            method: "POST",
            headers: H,
            body: JSON.stringify({ slug: it.slug }),
          });
          const b = (await res.json().catch(() => ({}))) as Loose;
          if (b.stop) {
            stop.current = true;
            setError(b.error);
            break;
          }
          if (b.source_slug) setProgress((p) => ({ ...p, [it.slug]: b }));
        } catch {
          await new Promise((r) => setTimeout(r, 3000)); // connection hiccup: wait, the product is retried next run
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    setRunning(false);
  }

  const recent = top
    .map((it) => ({ it, s: progress[it.slug] }))
    .filter((x) => x.s && (x.s.status !== "done" || x.s.message))
    .slice(-40)
    .reverse();

  return (
    <section className="rounded-3xl bg-white p-5 ring-1 ring-stone-200/70">
      <h2 className="text-lg font-bold">Import passed products</h2>
      <p className="mt-1 text-sm text-stone-500">
        {items.length.toLocaleString()} products passed the product hunt. They are imported best
        score first, at today&apos;s HHC cost plus your profit policy, with every HHC photo and
        video copied at original quality. Keep this tab open while it runs; you can pause any time.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <label className="text-sm font-semibold">
          Import the top{" "}
          <input
            type="number"
            min={1}
            max={items.length || 5000}
            value={limit}
            disabled={running}
            onChange={(e) => setLimit(Math.max(1, Number(e.target.value) || 1))}
            className="w-24 rounded-lg border border-stone-200 px-2 py-1"
          />{" "}
          products
        </label>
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
          <button
            type="button"
            onClick={() => run()}
            disabled={!items.length || left === 0}
            className="btn btn-primary"
          >
            <Play className="h-4 w-4" /> {finished ? "Resume" : "Start"} import
          </button>
        )}
        {!running && counts.failed > 0 && (
          <button
            type="button"
            onClick={() => run(true)}
            className="text-sm font-semibold text-brand-600"
          >
            Retry {counts.failed} failed
          </button>
        )}
      </div>
      {top.length > 0 && (
        <>
          <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-stone-100">
            <div
              className="h-full bg-brand-500 transition-all"
              style={{ width: `${(finished / top.length) * 100}%` }}
            />
          </div>
          <p className="mt-2 text-sm text-stone-600">
            {finished.toLocaleString()} of {top.length.toLocaleString()} handled ·{" "}
            {counts.done.toLocaleString()} in the store · {counts.skipped} skipped · {counts.failed}{" "}
            failed · {counts.photos.toLocaleString()} photos · {counts.videos.toLocaleString()}{" "}
            videos{running && " · running…"}
          </p>
        </>
      )}
      {media && (
        <div className="mt-4 grid grid-cols-3 gap-3 text-center">
          {[
            ["Photos stored", media.photos.toLocaleString()],
            [
              "Photos in 4K",
              `${media.photos4k.toLocaleString()}${media.photos ? ` (${Math.round((media.photos4k / media.photos) * 100)}%)` : ""}`,
            ],
            ["Videos stored", media.videos.toLocaleString()],
          ].map(([k, v]) => (
            <div key={k} className="rounded-2xl bg-stone-50 px-3 py-3">
              <p className="text-xl font-extrabold">{v}</p>
              <p className="text-xs text-stone-500">{k}</p>
            </div>
          ))}
        </div>
      )}
      {error && (
        <p className="mt-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{error}</p>
      )}
      {recent.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-semibold text-stone-600">
            Skipped, failed and hidden products ({recent.length} most recent)
          </summary>
          <ul className="mt-2 space-y-1">
            {recent.map(({ it, s }) => (
              <li key={it.slug} className="flex flex-wrap gap-x-2">
                <span
                  className={
                    s!.status === "failed"
                      ? "text-red-600"
                      : s!.status === "skipped"
                        ? "text-stone-500"
                        : "text-amber-700"
                  }
                >
                  {s!.status}
                </span>
                {s!.product_slug ? (
                  <Link
                    href={`/admin/products/${s!.product_slug}`}
                    className="font-medium underline"
                  >
                    {it.name}
                  </Link>
                ) : (
                  <span className="font-medium">{it.name}</span>
                )}
                <span className="text-stone-500">{s!.message}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
