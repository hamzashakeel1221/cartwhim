"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Film, ImagePlus, Star, Trash2 } from "lucide-react";
import { makeThumb } from "@/lib/image-resize";

export type PhotoItem = {
  id: string;
  kind: "image" | "video";
  url: string;
  thumb: string;
  original: string;
  width: number | null;
  height: number | null;
  has4k: boolean;
  bytes: number | null;
};

const MAX_PHOTOS = 8;
const MAX_VIDEOS = 3;
const H = { "x-cartwhim-admin": "1" };

async function errorOf(res: Response, fallback: string) {
  return ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? fallback;
}

/** Uploads photos at full resolution, exactly as they are, plus a small thumbnail for product cards. */
export async function uploadPhotos(
  slug: string,
  files: File[],
  onProgress?: (done: number) => void,
): Promise<string | null> {
  let done = 0;
  for (const file of files) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type))
      return `${file.name}: use a JPG, PNG or WebP photo.`;
    if (file.size > 40_000_000) return `${file.name} is larger than 40 MB.`;
    const body = new FormData();
    body.set("photo", file, file.name);
    try {
      body.set("thumb", await makeThumb(file), "thumb.jpg");
    } catch {
      return `Could not read ${file.name}. Use a JPG, PNG or WebP photo.`;
    }
    const res = await fetch(`/admin/api/photos?slug=${encodeURIComponent(slug)}`, {
      method: "POST",
      body,
      headers: H,
    });
    if (!res.ok) return `${file.name}: ${await errorOf(res, "upload failed")}`;
    onProgress?.(++done);
  }
  return null;
}

/** Uploads videos exactly as they are (no re-encoding). */
export async function uploadVideos(
  slug: string,
  files: File[],
  onProgress?: (done: number) => void,
): Promise<string | null> {
  let done = 0;
  for (const file of files) {
    if (file.size > 95_000_000) return `${file.name} is larger than 95 MB.`;
    const res = await fetch(`/admin/api/videos?slug=${encodeURIComponent(slug)}`, {
      method: "POST",
      body: file,
      headers: { ...H, "content-type": file.type || "video/mp4" },
    });
    if (!res.ok) return `${file.name}: ${await errorOf(res, "upload failed")}`;
    onProgress?.(++done);
  }
  return null;
}

const mb = (n: number | null) => {
  if (!n) return "";
  const digits = n < 10_000_000 ? 1 : 0;
  return `${(n / 1_000_000).toFixed(digits)} MB`;
};

/** "4K" once a photo is 4K (stored or upscaled), "4K pending" for a measured photo still waiting. */
function FourKBadge({
  photo,
}: Readonly<{ photo: { has4k?: boolean; width?: number | null; height?: number | null } }>) {
  const is4k = photo.has4k || (photo.width && Math.max(photo.width, photo.height ?? 0) >= 3840);
  if (is4k)
    return <span className="rounded bg-emerald-100 px-1.5 font-semibold text-emerald-800">4K</span>;
  if (!photo.width) return null;
  return (
    <span className="rounded bg-amber-100 px-1.5 font-semibold text-amber-800">4K pending</span>
  );
}

export function PhotoManager({
  slug,
  photos: media,
  builtInCount = 0,
}: Readonly<{
  slug: string;
  photos: PhotoItem[];
  builtInCount?: number;
}>) {
  const router = useRouter();
  const photoInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const photos = media.filter((m) => m.kind !== "video");
  const videos = media.filter((m) => m.kind === "video");

  async function add(list: FileList | null, kind: "image" | "video") {
    if (!list?.length) return;
    setError(null);
    const room = kind === "image" ? MAX_PHOTOS - photos.length : MAX_VIDEOS - videos.length;
    const files = Array.from(list).slice(0, Math.max(0, room));
    const label = kind === "image" ? "photos" : "videos";
    setBusy(`Uploading ${label} 0/${files.length}…`);
    const progress = (d: number) => setBusy(`Uploading ${label} ${d}/${files.length}…`);
    const err =
      kind === "image"
        ? await uploadPhotos(slug, files, progress)
        : await uploadVideos(slug, files, progress);
    setBusy(null);
    if (err) setError(err);
    if (photoInput.current) photoInput.current.value = "";
    if (videoInput.current) videoInput.current.value = "";
    router.refresh();
  }

  async function act(id: string, method: "DELETE" | "PATCH") {
    if (method === "DELETE" && !confirm("Delete this file? This cannot be undone.")) return;
    setBusy("Saving…");
    const res = await fetch(`/admin/api/photos/${id}`, { method, headers: H });
    setBusy(null);
    if (!res.ok) setError("Something went wrong, please try again.");
    router.refresh();
  }

  return (
    <div>
      <h3 className="mb-2 text-sm font-bold">
        Photos{" "}
        <span className="font-normal text-stone-500">
          ({photos.length}/{MAX_PHOTOS})
        </span>
      </h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {photos.map((p, i) => (
          <div key={p.id} className="overflow-hidden rounded-2xl bg-white ring-1 ring-stone-200">
            <a
              href={p.original}
              target="_blank"
              rel="noreferrer"
              title="Open the full-quality original"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={p.thumb}
                alt={`Product view ${i + 1}`}
                className="aspect-square w-full object-contain"
              />
            </a>
            <p className="flex items-center gap-1.5 px-2 pt-1.5 text-[11px] text-stone-500">
              {p.width && p.height ? `${p.width}×${p.height}` : "Older photo"}
              <FourKBadge photo={p} />
            </p>
            <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-xs">
              {i === 0 ? (
                <span className="font-semibold text-brand-600">Main photo</span>
              ) : (
                <button
                  type="button"
                  onClick={() => act(p.id, "PATCH")}
                  className="inline-flex items-center gap-1 text-stone-600 hover:text-ink"
                >
                  <Star className="h-3.5 w-3.5" /> Make main
                </button>
              )}
              <button
                type="button"
                onClick={() => act(p.id, "DELETE")}
                aria-label="Delete photo"
                className="text-stone-400 hover:text-red-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
        {photos.length < MAX_PHOTOS && (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => photoInput.current?.click()}
            className="grid aspect-square place-items-center rounded-2xl border-2 border-dashed border-stone-300 text-sm text-stone-500 hover:border-brand-500 hover:text-brand-600"
          >
            <span className="flex flex-col items-center gap-1">
              <ImagePlus className="h-6 w-6" />
              Add photos
            </span>
          </button>
        )}
      </div>
      <input
        ref={photoInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        onChange={(e) => add(e.target.files, "image")}
      />
      <p className="mt-3 text-xs text-stone-500">
        {builtInCount > 0 && photos.length > 0 ? "These photos replace the built-in ones. " : ""}
        Photos are saved at full resolution, exactly as you upload them (up to 40 MB each). Add 3 to
        8 from different angles; with 3 or more, the 3D scroll section appears on the product page.
      </p>

      <h3 className="mt-6 mb-2 text-sm font-bold">
        Videos{" "}
        <span className="font-normal text-stone-500">
          ({videos.length}/{MAX_VIDEOS})
        </span>
      </h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {videos.map((v, i) => (
          <div key={v.id} className="overflow-hidden rounded-2xl bg-white ring-1 ring-stone-200">
            <video
              src={v.url}
              controls
              playsInline
              preload="metadata"
              className="aspect-video w-full bg-black object-contain"
              aria-label={`Video ${i + 1}`}
            >
              <track kind="captions" />
            </video>
            <div className="flex items-center justify-between px-2 py-1.5 text-xs text-stone-500">
              <span>
                Video {i + 1} {mb(v.bytes) && `· ${mb(v.bytes)}`}
              </span>
              <button
                type="button"
                onClick={() => act(v.id, "DELETE")}
                aria-label="Delete video"
                className="text-stone-400 hover:text-red-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
        {videos.length < MAX_VIDEOS && (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => videoInput.current?.click()}
            className="grid aspect-video place-items-center rounded-2xl border-2 border-dashed border-stone-300 text-sm text-stone-500 hover:border-brand-500 hover:text-brand-600"
          >
            <span className="flex flex-col items-center gap-1">
              <Film className="h-6 w-6" />
              Add video
            </span>
          </button>
        )}
      </div>
      <input
        ref={videoInput}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        multiple
        hidden
        onChange={(e) => add(e.target.files, "video")}
      />
      <p className="mt-3 text-xs text-stone-500">
        MP4, MOV or WebM up to 95 MB. Videos are kept exactly as you upload them and play after the
        photos on the product page.
      </p>

      {busy && <p className="mt-3 text-sm font-medium text-brand-600">{busy}</p>}
      {error && <p className="mt-3 text-sm font-medium text-red-600">{error}</p>}
    </div>
  );
}
