import { Plus } from "lucide-react";

// Accordion in the style of Watermelon UI's FAQ block: dashed dividers, a plus that turns into a cross.
export function Faq({
  items,
  boxed,
}: Readonly<{ items: { q: string; a: string }[]; boxed?: boolean }>) {
  return (
    <div
      className={`divide-y divide-dashed divide-line ${boxed ? "rounded-2xl bg-white ring-1 ring-line" : ""}`}
    >
      {items.map((f) => (
        <details key={f.q} className="group">
          <summary className="flex cursor-pointer list-none items-start justify-between gap-6 px-1 py-5 text-[15px] leading-snug font-semibold sm:px-8 sm:py-6 sm:text-base [&::-webkit-details-marker]:hidden">
            {f.q}
            <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ring-1 ring-line transition duration-300 group-open:rotate-45 group-open:bg-ink group-open:text-white group-open:ring-ink">
              <Plus className="h-3.5 w-3.5" />
            </span>
          </summary>
          <p className="max-w-[62ch] px-1 pb-6 text-sm leading-relaxed text-stone-600 sm:px-8 sm:text-[15px]">
            {f.a}
          </p>
        </details>
      ))}
    </div>
  );
}
