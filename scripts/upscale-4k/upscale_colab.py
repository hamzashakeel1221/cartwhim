"""
CartWhim 4K upscaler for Google Colab (free cloud GPU, about 20x faster than a laptop).
Open colab.ipynb in Colab, pick Runtime → Change runtime type → T4 GPU, then Run all.
On Kaggle, pick Accelerator "GPU T4 x2": every GPU found is used (two GPUs, about twice as fast).
Same AI model (Real-ESRGAN x4plus) and the same quality check as upscale_4k.py; the original photo is always kept.
"""
import getpass, io, os, queue, sys, threading, time, urllib.request

import numpy as np
import torch
from PIL import Image
from spandrel import ModelLoader

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from upscale_4k import JPEG_QUALITY, TARGET, Store, check, log  # noqa: E402

MODEL_URL = "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth"
TILE, PAD = 512, 24


def load_models():
    """One copy of the model per GPU (Kaggle's "GPU T4 x2" has two, Colab one)."""
    if not torch.cuda.is_available():
        sys.exit("No GPU: choose Runtime → Change runtime type → T4 GPU, then run again.")
    path = "/content/RealESRGAN_x4plus.pth"
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        urllib.request.urlretrieve(MODEL_URL, path)
    return [ModelLoader().load_from_file(path).eval().to(f"cuda:{i}").half() for i in range(torch.cuda.device_count())]


@torch.inference_mode()
def upscale(model, flat, dev="cuda:0"):
    x = torch.from_numpy(np.asarray(flat, dtype=np.float32) / 255).permute(2, 0, 1)[None].to(dev).half()
    _, _, h, w = x.shape
    out = torch.zeros((1, 3, h * 4, w * 4), dtype=torch.float16, device=dev)
    # Tiles with an overlap, so big photos fit in GPU memory and show no seams.
    for y in range(0, h, TILE):
        for x0 in range(0, w, TILE):
            ys, xs = max(0, y - PAD), max(0, x0 - PAD)
            ye, xe = min(h, y + TILE + PAD), min(w, x0 + TILE + PAD)
            t = model(x[:, :, ys:ye, xs:xe])
            oy, ox = (y - ys) * 4, (x0 - xs) * 4
            th, tw = (min(h, y + TILE) - y) * 4, (min(w, x0 + TILE) - x0) * 4
            out[:, :, y * 4:y * 4 + th, x0 * 4:x0 * 4 + tw] = t[:, :, oy:oy + th, ox:ox + tw]
    img = (out[0].float().clamp(0, 1).permute(1, 2, 0).cpu().numpy() * 255).round().astype(np.uint8)
    big = Image.fromarray(img)
    scale = TARGET / max(big.size)
    if abs(scale - 1) > 0.001:
        big = big.resize((round(big.width * scale), round(big.height * scale)), Image.LANCZOS)
    return big


def flatten(data):
    src = Image.open(io.BytesIO(data))
    src.load()
    flat = Image.new("RGB", src.size, "white")
    flat.paste(src.convert("RGBA"), mask=src.convert("RGBA").split()[3])
    return flat


def main(store_url="https://cartwhim.hamza-web.workers.dev"):
    password = os.environ.get("CARTWHIM_ADMIN_PASSWORD") or getpass.getpass("Admin password (not saved): ")
    store = Store(store_url, password)
    models = load_models()
    log(f"Model loaded on {len(models)} GPU(s): " + ", ".join(torch.cuda.get_device_name(i) for i in range(len(models))))
    todo, done_q = queue.Queue(maxsize=12), queue.Queue(maxsize=12)
    stats = {"done": 0, "kept": 0, "remaining": 0}
    started = time.time()

    def fetcher():  # downloads originals ahead of the GPU
        after, seen = "", set()
        while True:
            page = store.pending(after)
            stats["remaining"] = page["remaining"]
            if not page["jobs"]:
                break
            after = page["jobs"][-1]["cursor"]
            for j in page["jobs"]:
                if j["id"] in seen:
                    continue
                seen.add(j["id"])
                try:
                    todo.put((j, store.original(j["original"])))
                except Exception as e:
                    log(f"Could not download {j['slug']}: {e}")
        for _ in models:
            todo.put(None)

    def uploader():  # sends finished 4K photos while the GPU works on the next one
        while (item := done_q.get()) is not None:
            j, jpeg, why, secs = item
            try:
                res = store.upload(j["id"], jpeg)
                if res.get("error"):
                    raise RuntimeError(res["error"])
                stats["done"] += 1
                rate = (time.time() - started) / stats["done"]
                left = max(0, stats["remaining"] - stats["done"] - stats["kept"])
                log(f"4K {j['slug']} in {secs:.1f}s ({why}) · {stats['done']} done, ~{left} left, ~{rate * left / 3600:.1f} h to go")
            except Exception as e:
                log(f"Upload failed for {j['slug']}: {e}")

    def gpu_worker(i):  # one per GPU, all taking photos from the same queue
        dev = f"cuda:{i}"
        while (item := todo.get()) is not None:
            j, data = item
            t = time.time()
            try:
                flat = flatten(data)
                big = upscale(models[i], flat, dev)
                ok, why = check(flat, big)
                if not ok:
                    stats["kept"] += 1
                    store.keep_original(j["id"])
                    log(f"Kept original for {j['slug']} ({why})")
                    continue
                buf = io.BytesIO()
                big.save(buf, "JPEG", quality=JPEG_QUALITY, subsampling=0, optimize=True)
                done_q.put((j, buf.getvalue(), why, time.time() - t))
            except Exception as e:
                stats["kept"] += 1
                log(f"Skipped {j['slug']}: {e}")
                with torch.cuda.device(dev):
                    torch.cuda.empty_cache()

    threading.Thread(target=fetcher, daemon=True).start()
    ups = [threading.Thread(target=uploader) for _ in models]  # one uploader per GPU, so uploads keep up
    for u in ups:
        u.start()
    workers = [threading.Thread(target=gpu_worker, args=(i,)) for i in range(len(models))]
    for w in workers:
        w.start()
    for w in workers:
        w.join()
    for u in ups:
        done_q.put(None)
    for u in ups:
        u.join()
    log(f"Finished: {stats['done']} photos now 4K, {stats['kept']} kept as original. Run again later to pick up newly imported products.")


if __name__ == "__main__":
    main()
