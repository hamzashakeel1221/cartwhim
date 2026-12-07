import Link from "next/link";

export const PAGE_SIZE = 48;

export function pageOf<T>(list: T[], page: number | string | undefined) {
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const current = Math.min(pages, Math.max(1, Math.floor(Number(page) || 1)));
  return { items: list.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE), current, pages };
}

/** Previous / next links with page numbers. `href(n)` builds the link for page n. */
export function Pager({
  current,
  pages,
  href,
}: Readonly<{
  current: number;
  pages: number;
  href: (n: number) => string;
}>) {
  if (pages <= 1) return null;
  const nums = [...new Set([1, current - 1, current, current + 1, pages])]
    .filter((n) => n >= 1 && n <= pages)
    .sort((a, b) => a - b);
  const cls = (active: boolean) =>
    `grid h-10 min-w-10 place-items-center rounded-full px-3 text-sm font-semibold ${active ? "bg-ink text-white" : "bg-white text-stone-700 ring-1 ring-line hover:ring-stone-400"}`;
  return (
    <nav aria-label="Pages" className="mt-8 flex flex-wrap items-center justify-center gap-2">
      {current > 1 && (
        <Link href={href(current - 1)} rel="prev" className={cls(false)}>
          Previous
        </Link>
      )}
      {nums.map((n, i) => (
        <span key={n} className="contents">
          {i > 0 && n - nums[i - 1] > 1 && <span className="px-1 text-stone-400">…</span>}
          <Link
            href={href(n)}
            aria-current={n === current ? "page" : undefined}
            className={cls(n === current)}
          >
            {n}
          </Link>
        </span>
      ))}
      {current < pages && (
        <Link href={href(current + 1)} rel="next" className={cls(false)}>
          Next
        </Link>
      )}
    </nav>
  );
}
