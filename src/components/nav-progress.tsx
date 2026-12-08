"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * A thin bar along the top of the window from the moment a link to another page is clicked until that page shows,
 * so a slow connection never feels like a dead tap. Only same-site links in the same tab start it.
 */
export function NavProgress() {
  const path = usePathname();
  const search = useSearchParams().toString();
  const [busy, setBusy] = useState(false);

  useEffect(() => setBusy(false), [path, search]);
  // Never left hanging if a navigation is cancelled.
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => setBusy(false), 10_000);
    return () => clearTimeout(t);
  }, [busy]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const el = e.target as Element | null;
      // Buttons inside a product card link (quick add, wishlist, quick view) don't leave the page.
      if (el?.closest?.("button, [role=button]")) return;
      const a = el?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      setBusy(true);
    };
    // Capture phase: Next's <Link> cancels the native click before it would bubble up to the document.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  if (!busy) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px] overflow-hidden"
    >
      <div className="nav-progress h-full w-full rounded-r-full bg-brand-600 shadow-[0_0_8px_rgb(200_67_26/0.6)]" />
    </div>
  );
}
