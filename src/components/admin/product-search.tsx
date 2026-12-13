"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { matchesSearch } from "@/lib/admin-search";

export type SearchRow = { key: string; text: string; node: ReactNode };

/** Builds a link that keeps the current search (?q=) when switching filter tabs. */
export function FilterTab({
  params,
  active,
  className,
  children,
}: Readonly<{ params: string; active: boolean; className: string; children: ReactNode }>) {
  const pathname = usePathname();
  const q = useSearchParams().get("q");
  const qs = new URLSearchParams(params);
  if (q) qs.set("q", q);
  const s = qs.toString();
  return (
    <Link
      href={s ? `${pathname}?${s}` : pathname}
      className={className}
      aria-current={active ? "page" : undefined}
    >
      {children}
    </Link>
  );
}

/**
 * Live search over the admin product list. Filters as you type, keeps the query in the URL
 * (?q=) so it survives reloads and filter tabs, and works with the server-rendered rows.
 */
export function ProductSearchList({
  rows,
  initialQuery = "",
}: Readonly<{ rows: SearchRow[]; initialQuery?: string }>) {
  const [query, setQuery] = useState(initialQuery);
  const inputRef = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => rows.filter((r) => matchesSearch(r.text, query)), [rows, query]);

  // Mirror the query into the URL without a server round trip.
  useEffect(() => {
    const url = new URL(window.location.href);
    const trimmed = query.trim();
    if (trimmed) url.searchParams.set("q", trimmed);
    else url.searchParams.delete("q");
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [query]);

  const clear = () => {
    setQuery("");
    inputRef.current?.focus();
  };

  return (
    <>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div
          role="search"
          className="flex w-full max-w-xl items-center gap-2 rounded-full bg-white px-4 py-2 ring-1 ring-stone-200 focus-within:ring-2 focus-within:ring-brand-600/40"
        >
          <Search className="h-4 w-4 shrink-0 text-stone-400" aria-hidden />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.preventDefault();
                setQuery("");
              }
            }}
            placeholder="Search products by name, SKU or slug"
            aria-label="Search products"
            autoComplete="off"
            enterKeyHint="search"
            className="w-full bg-transparent py-0.5 text-base outline-none focus-visible:outline-none sm:text-sm [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={clear}
              aria-label="Clear search"
              className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-stone-400 hover:bg-stone-100 hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {query.trim() && (
          <p className="text-sm text-stone-500" aria-live="polite">
            {shown.length} of {rows.length} match
          </p>
        )}
      </div>
      {query.trim() && rows.length > 0 && shown.length === 0 && (
        <p className="mt-6 rounded-2xl bg-white px-4 py-3 text-sm text-stone-500 ring-1 ring-stone-200/70">
          No products match <b>“{query.trim()}”</b>.{" "}
          <button type="button" onClick={clear} className="font-semibold text-brand-600">
            Clear search
          </button>
        </p>
      )}
      {shown.length > 0 && (
        <div className="mt-6 divide-y divide-stone-200 overflow-hidden rounded-3xl bg-white ring-1 ring-stone-200/70">
          {shown.map((r) => (
            <div key={r.key}>{r.node}</div>
          ))}
        </div>
      )}
    </>
  );
}
