"use client";

import { ArrowUp } from "lucide-react";
import { useEffect, useState } from "react";

/** Appears after scrolling two screens down. Sits above the phone tab bar and sticky buy bar. */
export function BackToTop() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(window.scrollY > window.innerHeight * 2);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-label="Back to top"
      tabIndex={show ? 0 : -1}
      className={`fixed right-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-30 grid h-11 w-11 place-items-center rounded-full bg-white text-ink shadow-float ring-1 ring-line transition-all duration-300 hover:text-brand-600 lg:right-6 lg:bottom-6 ${show ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-3 opacity-0"}`}
    >
      <ArrowUp className="h-5 w-5" />
    </button>
  );
}
