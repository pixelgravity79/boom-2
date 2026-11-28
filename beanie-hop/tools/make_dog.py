"""Turn the dog photo into the chaser's textures (it replaces the eagle).

    pip install "rembg[cpu]" pillow numpy scipy
    python tools/make_dog.py assets-src/dog-photo.webp --out assets

MediaPipe's face models are for people, so the dog is cut out with rembg (ISNet), then the head is cropped
by hand-picked proportions of this photo (the boxes below). Outputs:
  dog_head_photo.webp   the dog's real head, ears and all, sharp and transparent around it: its head in the game
  dog_fur.webp          dark fur for the body
  dog_portrait.webp     transparent head cut-out for the game-over card
"""
import argparse, os
import numpy as np
from PIL import Image, ImageOps, ImageFilter

HEAD = (0.150, 0.245, 0.610, 0.515)   # head box as fractions of the photo (x0, y0, x1, y1): face, ears trimmed
PHOTO = (0.105, 0.19, 0.665, 0.56)     # the whole head with its ears, for the game (fades out at the neck)
MAX_H = 640


def fur(w, h, base, seed):
    """Shaggy fur: clumps of slightly varied grey with lighter wisps."""
    rng = np.random.default_rng(seed)
    cell = 6
    n = rng.normal(0, 1, (h // cell + 2, w // cell + 2))
    n = np.kron(n, np.ones((cell, cell)))[:h, :w]
    img = np.array(base)[None, None] * (1 + 0.16 * n[..., None])
    wisps = rng.random((h, w)) > 0.9965
    wisps = np.asarray(Image.fromarray((wisps * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3)), np.float32) / 255
    img = img * (1 - 0.35 * wisps[..., None]) + np.array([0.55, 0.53, 0.5])[None, None] * 0.35 * wisps[..., None]
    return np.clip(img, 0, 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('photo')
    ap.add_argument('--out', default='assets')
    o = ap.parse_args()
    from rembg import remove, new_session

    im = ImageOps.exif_transpose(Image.open(o.photo)).convert('RGB')
    W, H = im.size
    small = im.resize((W // 2, H // 2))
    mask = remove(small, session=new_session('isnet-general-use'), only_mask=True).resize((W, H), Image.LANCZOS)
    m = np.asarray(mask, np.float32) / 255
    # the phone and its cable sit just above the head in this photo: not dog
    m[: int(H * 0.235), int(W * 0.40): int(W * 0.60)] = 0
    m[: int(H * 0.222), int(W * 0.30): int(W * 0.40)] = 0          # its cable
    m[: int(H * 0.245), : int(W * 0.33)] = 0          # a fold of the white blanket above the left ear

    box = (int(HEAD[0] * W), int(HEAD[1] * H), int(HEAD[2] * W), int(HEAD[3] * H))
    a = np.asarray(im, np.float32) / 255
    sel = a[m > 0.5]
    lo, hi = np.percentile(sel, 1, axis=0), np.percentile(sel, 99.5, axis=0)
    g = np.clip((a - lo) / np.maximum(hi - lo, 1e-3), 0, 1) ** 0.82   # lift the dark fur so the eyes and nose read
    graded = Image.fromarray((g * 255).astype(np.uint8))
    fur_rgb = np.median(np.clip((sel - lo) / np.maximum(hi - lo, 1e-3), 0, 1) ** 0.82, axis=0) * 0.95

    # the dog's real head, ears and all, fading out down its neck
    pb = (int(PHOTO[0] * W), int(PHOTO[1] * H), int(PHOTO[2] * W), int(PHOTO[3] * H))
    fade = np.clip((pb[3] - np.arange(H)) / ((pb[3] - pb[1]) * 0.16), 0, 1)[:, None]
    alpha = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255 * fade
    rgba = Image.fromarray(np.dstack([(g * 255).astype(np.uint8), (alpha * 255).astype(np.uint8)]), 'RGBA').crop(pb)
    if rgba.height > MAX_H:
        rgba = rgba.resize((round(rgba.width * MAX_H / rgba.height), MAX_H), Image.LANCZOS)
    rgba.save(os.path.join(o.out, 'dog_head_photo.webp'), quality=92, method=6)
    Image.fromarray((fur(256, 256, fur_rgb, 5) * 255).astype(np.uint8)).save(os.path.join(o.out, 'dog_fur.webp'), quality=88)

    pbox = (box[0] - 20, box[1] - 30, box[2] + 20, box[3] + 40)
    pc = graded.crop(pbox)
    pm = Image.fromarray((m * 255).astype(np.uint8)).crop(pbox).filter(ImageFilter.GaussianBlur(2))
    pc.putalpha(pm)
    pc.thumbnail((320, 320), Image.LANCZOS)
    pc.save(os.path.join(o.out, 'dog_portrait.webp'), quality=90, method=6)
    print('fur colour', [round(float(v), 3) for v in fur_rgb])


if __name__ == '__main__':
    main()
