"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, EyeOff } from "lucide-react";

/**
 * Approve / Unapprove a product for the store, right from the admin product list.
 * Approved products are shown to customers; everything else stays in the admin only.
 */
export function ApproveButton({
  slug,
  name,
  approved,
}: Readonly<{ slug: string; name: string; approved: boolean }>) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, startTransition] = useTransition();

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/admin/api/products/${encodeURIComponent(slug)}/approval`, {
        method: "PUT",
        headers: { "content-type": "application/json", "x-cartwhim-admin": "1" },
        body: JSON.stringify({ approved: !approved }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? "Could not save. Try again.");
        return;
      }
      startTransition(() => router.refresh());
    } catch {
      setError("Could not save. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  const working = busy || refreshing;
  const action = approved ? "Unapprove" : "Approve";
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={toggle}
        disabled={working}
        aria-label={`${action} ${name}`}
        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold transition disabled:opacity-60 ${
          approved
            ? "bg-white text-stone-700 ring-1 ring-stone-300 hover:bg-stone-50"
            : "bg-emerald-600 text-white hover:bg-emerald-700"
        }`}
      >
        {approved ? <EyeOff className="h-4 w-4" /> : <Check className="h-4 w-4" />}
        {working ? "Saving…" : action}
      </button>
      {error && (
        <span role="alert" className="text-xs font-medium text-red-600">
          {error}
        </span>
      )}
    </span>
  );
}
