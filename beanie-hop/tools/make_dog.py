"""Turn the dog photo into the chaser's textures (it replaces the eagle).

    pip install "rembg[cpu]" pillow numpy scipy
    python tools/make_dog.py assets-src/dog-photo.webp --out assets

MediaPipe's face models are for people, so the dog is cut out with rembg (ISNet), then the head is cropped
by hand-picked proportions of this photo (the head box below). Outputs:
  dog_head_front.webp   front of the dog's head cube: the real face, fur filling the rest
  dog_fur.webp          dark fur for the head's sides/top/back and the body
  dog_portrait.webp     transparent head cut-out for the game-over card
"""
import argparse, base64, json, os
import numpy as np
from PIL import Image, ImageOps, ImageFilter

HEAD = (0.150, 0.245, 0.610, 0.515)   # head box as fractions of the photo (x0, y0, x1, y1): face, ears trimmed
FRONT_W, FRONT_H = 512, 400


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
    m[: int(H * 0.245), : int(W * 0.33)] = 0          # a fold of the white blanket above the left ear

    box = (int(HEAD[0] * W), int(HEAD[1] * H), int(HEAD[2] * W), int(HEAD[3] * H))
    a = np.asarray(im, np.float32) / 255
    sel = a[m > 0.5]
    lo, hi = np.percentile(sel, 1, axis=0), np.percentile(sel, 99.5, axis=0)
    g = np.clip((a - lo) / np.maximum(hi - lo, 1e-3), 0, 1) ** 0.82   # lift the dark fur so the eyes and nose read
    graded = Image.fromarray((g * 255).astype(np.uint8))
    fur_rgb = np.median(np.clip((sel - lo) / np.maximum(hi - lo, 1e-3), 0, 1) ** 0.82, axis=0) * 0.95

    crop = np.asarray(graded.crop(box).resize((FRONT_W, FRONT_H), Image.LANCZOS), np.float32) / 255
    mc = Image.fromarray((m * 255).astype(np.uint8)).crop(box).resize((FRONT_W, FRONT_H), Image.LANCZOS)
    mc = np.asarray(mc.filter(ImageFilter.GaussianBlur(1.5)), np.float32) / 255
    bgf = fur(FRONT_W, FRONT_H, fur_rgb, 3)
    front = crop * mc[..., None] + bgf * (1 - mc[..., None])
    Image.fromarray((front * 255).astype(np.uint8)).save(os.path.join(o.out, 'dog_head_front.webp'), quality=90, method=6)
    # cut-out for the round head: the dog's face with a soft oval edge, its own fur all around
    yy, xx = np.mgrid[0:FRONT_H, 0:FRONT_W]
    r = np.hypot((xx + 0.5) / FRONT_W * 2 - 1, (yy + 0.5) / FRONT_H * 2 - 1)
    oval = np.clip((0.97 - r) / 0.16, 0, 1)
    alpha = np.clip(mc * 1.15, 0, 1) * oval
    rgba = np.dstack([front, alpha])
    Image.fromarray((rgba * 255).astype(np.uint8), 'RGBA').save(os.path.join(o.out, 'dog_cutout.webp'), quality=90, method=6)
    Image.fromarray((fur(256, 256, fur_rgb, 5) * 255).astype(np.uint8)).save(os.path.join(o.out, 'dog_fur.webp'), quality=88)

    pbox = (box[0] - 20, box[1] - 30, box[2] + 20, box[3] + 40)
    pc = graded.crop(pbox)
    pm = Image.fromarray((m * 255).astype(np.uint8)).crop(pbox).filter(ImageFilter.GaussianBlur(2))
    pc.putalpha(pm)
    pc.thumbnail((320, 320), Image.LANCZOS)
    pc.save(os.path.join(o.out, 'dog_portrait.webp'), quality=90, method=6)
    # a sculpted snout (and a little brow) so the dog's face is 3D too; same format as make_face.py's depth
    gw, gh = 40, 31
    gu, gv = np.meshgrid(np.linspace(0, 1, gw), np.linspace(0, 1, gh))
    snout = np.exp(-(((gu - 0.45) / 0.19) ** 2 + ((gv - 0.66) / 0.16) ** 2))
    brow = np.exp(-(((gu - 0.45) / 0.3) ** 2 + ((gv - 0.36) / 0.1) ** 2))
    dome = np.clip(1 - ((gu - 0.45) / 0.55) ** 2 - ((gv - 0.55) / 0.55) ** 2, 0, 1)
    D = 0.24 * snout + 0.05 * brow + 0.06 * dome
    D[0, :] = D[-1, :] = D[:, 0] = D[:, -1] = 0
    mx = float(D.max())
    q = np.round(D / mx * 255).astype(np.uint8)
    with open(os.path.join(o.out, 'dog_face_meta.json'), 'w') as fh:
        json.dump({'depth': {'w': gw, 'h': gh, 'max': round(mx, 4), 'data': base64.b64encode(q.tobytes()).decode()}}, fh)
    print('fur colour', [round(float(v), 3) for v in fur_rgb])


if __name__ == '__main__':
    main()
