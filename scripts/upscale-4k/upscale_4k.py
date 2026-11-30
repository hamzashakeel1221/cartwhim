"""
CartWhim 4K photo upscaler. Runs on your own PC, free.

It asks your store for photos that are not 4K yet (best-scoring products first), sharpens each one to 4K with the
Real-ESRGAN AI model, checks that the result still matches the original (same shape, same colours, same details),
and uploads the 4K version. The original photo is always kept in the store and nothing is deleted.

Works on AMD Ryzen laptops without a graphics card (it uses the built-in Radeon graphics through Vulkan), and on
NVIDIA / Intel graphics too. Stop it any time with Ctrl+C; run it again and it carries on where it stopped.

Usage:  python upscale_4k.py            (asks for your store address and admin password)
"""
import base64, getpass, io, json, os, subprocess, sys, tempfile, time, urllib.error, urllib.parse, urllib.request, zipfile

try:
    import numpy as np
    from PIL import Image
except ImportError:
    print("Installing Pillow and numpy (one time)...")
    subprocess.check_call([sys.executable, "-m", "pip", "install", "--quiet", "pillow", "numpy"])
    import numpy as np
    from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
TOOL_DIR = os.path.join(HERE, "realesrgan")
TOOL_ZIP = "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesrgan-ncnn-vulkan-20220424-windows.zip"
STATE = os.path.join(HERE, "upscale-state.json")
TARGET = 3840          # long edge of 4K
JPEG_QUALITY = 95      # with full colour detail (no chroma subsampling): visually identical to lossless, 5x smaller than PNG
# Quality check against the original (the 4K photo is shrunk back to the original size and compared):
MAX_COLOUR_SHIFT = 4.0  # average colour may move at most 4 of 255 per channel
MIN_SIMILARITY = 0.85   # structural similarity (SSIM, 1.0 = identical); below this the AI changed the product too much


def log(msg):
    print(time.strftime("%H:%M:%S"), msg, flush=True)


def find_tool():
    for root, _, files in os.walk(TOOL_DIR):
        for f in files:
            if f.lower() in ("realesrgan-ncnn-vulkan.exe", "realesrgan-ncnn-vulkan"):
                return os.path.join(root, f)
    return None


def ensure_tool():
    exe = find_tool()
    if exe:
        return exe
    log("Downloading the Real-ESRGAN upscaler (about 45 MB, one time)...")
    os.makedirs(TOOL_DIR, exist_ok=True)
    data = urllib.request.urlopen(TOOL_ZIP, timeout=300).read()
    zipfile.ZipFile(io.BytesIO(data)).extractall(TOOL_DIR)
    exe = find_tool()
    if not exe:
        sys.exit("Could not find realesrgan-ncnn-vulkan after download. Put it in the 'realesrgan' folder next to this script.")
    if os.name != "nt":
        os.chmod(exe, 0o755)
    return exe


class Store:
    def __init__(self, base, password):
        self.base = base.rstrip("/")
        token = base64.b64encode(f"admin:{password}".encode()).decode()
        self.headers = {"Authorization": f"Basic {token}", "x-cartwhim-admin": "1", "User-Agent": "CartWhim-Upscaler/1.0"}

    def _req(self, method, path, body=None, ctype=None, timeout=120):
        h = dict(self.headers)
        if ctype:
            h["Content-Type"] = ctype
        for attempt in range(4):
            try:
                req = urllib.request.Request(self.base + path, data=body, method=method, headers=h)
                with urllib.request.urlopen(req, timeout=timeout) as r:
                    return r.read()
            except urllib.error.HTTPError as e:
                if e.code in (401, 403):
                    sys.exit("The store refused the admin password.")
                if e.code < 500 or attempt == 3:
                    raise
            except urllib.error.URLError:
                if attempt == 3:
                    raise
            time.sleep(5 * (attempt + 1))

    def pending(self, after):
        q = f"/admin/api/media/upscale?limit=20&after={urllib.parse.quote(after)}"
        return json.loads(self._req("GET", q))

    def original(self, path):
        return self._req("GET", path, timeout=300)

    def upload(self, photo_id, jpeg):
        return json.loads(self._req("PUT", f"/admin/api/media/{photo_id}/4k", body=jpeg, ctype="image/jpeg", timeout=300))

    def keep_original(self, photo_id):
        """Tells the store this photo failed the quality check, so later runs skip it."""
        try:
            self._req("DELETE", f"/admin/api/media/{photo_id}/4k")
        except Exception as e:  # older store without this route: the photo is just tried again next run
            log(f"Could not mark {photo_id} as kept: {e}")


def ssim(a, b):
    """Structural similarity of two same-size greyscale images (8x8 windows)."""
    a = a.astype(np.float64)
    b = b.astype(np.float64)
    h, w = (a.shape[0] // 8) * 8, (a.shape[1] // 8) * 8
    a, b = a[:h, :w].reshape(h // 8, 8, w // 8, 8), b[:h, :w].reshape(h // 8, 8, w // 8, 8)
    ma, mb = a.mean(axis=(1, 3)), b.mean(axis=(1, 3))
    va, vb = a.var(axis=(1, 3)), b.var(axis=(1, 3))
    cov = ((a - ma[:, None, :, None]) * (b - mb[:, None, :, None])).mean(axis=(1, 3))
    c1, c2 = (0.01 * 255) ** 2, (0.03 * 255) ** 2
    m = (((2 * ma * mb + c1) * (2 * cov + c2)) / ((ma ** 2 + mb ** 2 + c1) * (va + vb + c2)))
    # Only judge the parts of the photo with detail (the product), not the plain white background.
    busy = (va > 25) | (vb > 25)
    return float(m[busy].mean()) if busy.any() else float(m.mean())


def check(original, big):
    """Shrink the 4K photo back to the original size and compare: same shape, colours and details."""
    if abs(big.width / big.height - original.width / original.height) > 0.01 * (original.width / original.height):
        return False, "shape changed"
    small = big.resize(original.size, Image.LANCZOS)
    o = np.asarray(original.convert("RGB"), dtype=np.float64)
    s = np.asarray(small.convert("RGB"), dtype=np.float64)
    shift = float(np.abs(o.mean(axis=(0, 1)) - s.mean(axis=(0, 1))).max())
    if shift > MAX_COLOUR_SHIFT:
        return False, f"colour changed ({shift:.1f})"
    sim = ssim(np.asarray(original.convert("L")), np.asarray(small.convert("L")))
    if sim < MIN_SIMILARITY:
        return False, f"details changed (similarity {sim:.2f})"
    return True, f"colour shift {shift:.1f}, similarity {sim:.2f}"


def upscale(exe, data, work):
    src = Image.open(io.BytesIO(data))
    src.load()
    flat = Image.new("RGB", src.size, "white")  # transparent PNGs go on white, as in the store
    flat.paste(src.convert("RGBA"), mask=src.convert("RGBA").split()[3])
    inp, out = os.path.join(work, "in.png"), os.path.join(work, "out.png")
    flat.save(inp)
    # -t 192: small tiles so it fits the shared memory of built-in graphics. -n realesrgan-x4plus: the model for real photos.
    subprocess.run([exe, "-i", inp, "-o", out, "-n", "realesrgan-x4plus", "-s", "4", "-t", "192", "-f", "png"],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, cwd=os.path.dirname(exe))
    big = Image.open(out).convert("RGB")
    scale = TARGET / max(big.size)
    if abs(scale - 1) > 0.001:
        big = big.resize((max(1, round(big.width * scale)), max(1, round(big.height * scale))), Image.LANCZOS)
    return flat, big


def main():
    state = json.load(open(STATE)) if os.path.exists(STATE) else {}
    base = state.get("store") or input("Store address (for example https://cartwhim.pk): ").strip()
    if not base.startswith("http"):
        base = "https://" + base
    password = os.environ.get("CARTWHIM_ADMIN_PASSWORD") or getpass.getpass("Admin password (not saved): ")
    store = Store(base, password)
    exe = ensure_tool()
    state["store"] = base
    skipped = set(state.get("skipped", []))
    after = ""  # always start from the best products; ones already done are no longer listed
    done = fails = 0
    started = time.time()
    with tempfile.TemporaryDirectory() as work:
        while True:
            page = store.pending(after)
            jobs = [j for j in page["jobs"] if j["id"] not in skipped]
            if not page["jobs"]:
                break
            after = page["jobs"][-1]["cursor"]
            for j in jobs:
                t = time.time()
                try:
                    data = store.original(j["original"])
                    original, big = upscale(exe, data, work)
                    ok, why = check(original, big)
                    if not ok:
                        skipped.add(j["id"])
                        store.keep_original(j["id"])
                        fails += 1
                        log(f"Kept original for {j['slug']} ({why})")
                        continue
                    buf = io.BytesIO()
                    big.save(buf, "JPEG", quality=JPEG_QUALITY, subsampling=0, optimize=True)
                    res = store.upload(j["id"], buf.getvalue())
                    if res.get("error"):
                        raise RuntimeError(res["error"])
                    done += 1
                    rate = (time.time() - started) / done
                    log(f"4K {big.width}x{big.height} {j['slug']} in {time.time() - t:.0f}s ({why}) · {done} done, about {page['remaining'] - 1} left, ~{rate * max(0, page['remaining'] - 1) / 3600:.1f} h to go")
                except KeyboardInterrupt:
                    raise
                except Exception as e:  # one bad photo never stops the run
                    skipped.add(j["id"])
                    fails += 1
                    log(f"Skipped {j['slug']}: {e}")
                finally:
                    state["skipped"] = sorted(skipped)
                    json.dump(state, open(STATE, "w"))
    log(f"Finished: {done} photos now 4K, {fails} kept as original (see messages above).")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        log("Stopped. Run it again to carry on.")
