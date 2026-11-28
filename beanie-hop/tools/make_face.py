"""Turn a photo of a person into Beanie Hop's head for them: their real head, cut out sharply from the photo.

    pip install mediapipe scipy pillow numpy
    python tools/make_face.py photo.jpg --models /path/to/models --out assets
    python tools/make_face.py teen.jpg --models M --out assets --prefix redtee_

Needs MediaPipe's face_landmarker.task and selfie_multiclass.tflite (the 256x256 multiclass model) in --models:
    https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task
    https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite

Pipeline
  1. face landmarks -> how far the head leans; rotate so the face's midline (forehead to chin) is upright
  2. multiclass segmentation -> keep face skin + hair or hat + glasses, drop background, neck and clothes
  3. colour grade (some photos have a hazy filter): per-channel levels, mild contrast and saturation
  4. cut the whole head out at high resolution, with soft edges; long hair fades out below the chin
Outputs (used by src/render/chicken.js and the menus):
  head_photo.webp  their head, sharp and transparent around it: the chicken's head in the game
  portrait.webp    a smaller cut-out for menus and the game-over card
  face_meta.json   where the forehead, eyes, nose, mouth and chin sit in head_photo (0..1 across and down), and the
                   distance between the eyes as a share of its height (so every head is drawn the same size)
"""
import argparse, json, os
import numpy as np
from PIL import Image, ImageOps, ImageFilter
from scipy import ndimage as ndi

MAX_H = 768   # head_photo height in pixels (at most): sharp on a phone's screen at the game's zoom


def detect(im, models):
    import mediapipe as mp
    from mediapipe.tasks import python as mpp
    from mediapipe.tasks.python import vision
    arr = np.ascontiguousarray(np.asarray(im))
    W, H = im.size
    lm = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
        base_options=mpp.BaseOptions(model_asset_path=os.path.join(models, 'face_landmarker.task')), num_faces=1))
    res = lm.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=arr))
    if not res.face_landmarks:
        raise SystemExit('no face found')
    pts = np.array([[p.x * W, p.y * H, p.z * W] for p in res.face_landmarks[0]])   # z: depth, same scale as x
    seg = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(
        base_options=mpp.BaseOptions(model_asset_path=os.path.join(models, 'selfie_multiclass.tflite')), output_confidence_masks=True))
    r2 = seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=arr))
    C = np.stack([np.squeeze(m.numpy_view()).astype(np.float32) for m in r2.confidence_masks])
    return pts, C.argmax(0).astype(np.uint8)  # 0 bg, 1 hair, 2 body skin, 3 face skin, 4 clothes, 5 accessories


def largest(mask):
    lab, n = ndi.label(mask)
    if n == 0:
        return mask
    sizes = ndi.sum(np.ones_like(lab), lab, range(1, n + 1))
    return lab == (int(np.argmax(sizes)) + 1)


def grade(rgb, ref_mask):
    """Undo the hazy filter: per-channel levels from the subject's own pixels, then gentle contrast/saturation."""
    f = rgb.astype(np.float32) / 255
    px = f[ref_mask]
    lo = np.percentile(px, 0.3, axis=0) * 0.85
    hi = np.percentile(px, 99.8, axis=0)
    f = np.clip((f - lo) / np.maximum(hi - lo, 1e-3), 0, 1)
    f = 0.82 * f + 0.18 * (f ** 0.8)                # lift shadows a little so glasses/eyes stay readable when small
    g = f.mean(-1, keepdims=True)
    f = np.clip(g + (f - g) * 0.96, 0, 1)           # the levels already warm it up; keep skin natural
    return f


def largest(mask):
    lab, n = ndi.label(mask)
    if n == 0:
        return mask
    sizes = ndi.sum(np.ones_like(lab), lab, range(1, n + 1))
    return lab == (int(np.argmax(sizes)) + 1)


def grade(rgb, ref_mask):
    """Undo the hazy filter: per-channel levels from the subject's own pixels, then gentle contrast/saturation."""
    f = rgb.astype(np.float32) / 255
    px = f[ref_mask]
    lo = np.percentile(px, 0.3, axis=0) * 0.85
    hi = np.percentile(px, 99.8, axis=0)
    f = np.clip((f - lo) / np.maximum(hi - lo, 1e-3), 0, 1)
    f = 0.82 * f + 0.18 * (f ** 0.8)                # lift shadows a little so glasses/eyes stay readable when small
    g = f.mean(-1, keepdims=True)
    f = np.clip(g + (f - g) * 0.96, 0, 1)           # the levels already warm it up; keep skin natural
    return f


def to_img(f, alpha=None):
    a = (np.clip(f, 0, 1) * 255 + 0.5).astype(np.uint8)
    if alpha is not None:
        a = np.dstack([a, (np.clip(alpha, 0, 1) * 255 + 0.5).astype(np.uint8)])
    return Image.fromarray(a)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('photo')
    ap.add_argument('--models', required=True)
    ap.add_argument('--out', default='assets')
    ap.add_argument('--debug', default=None)
    ap.add_argument('--prefix', default='', help='output file prefix, e.g. redtee_')
    o = ap.parse_args()
    os.makedirs(o.out, exist_ok=True)

    im = ImageOps.exif_transpose(Image.open(o.photo)).convert('RGB')
    pts, lab = detect(im, o.models)

    # 1. straighten the head: turn the photo so the line down the middle of the face (top of the forehead and the
    # bridge of the nose to the chin) is upright. For a head turned to one side that reads as straight where
    # levelling the eyes doesn't.
    eL, eR = pts[468, :2], pts[473, :2]
    down = np.degrees([np.arctan2(pts[152, 0] - pts[i, 0], pts[152, 1] - pts[i, 1]) for i in (10, 168)]).mean()
    ang = -float(down)
    cx, cy = (eL + eR) / 2
    rot = im.rotate(ang, resample=Image.BICUBIC, center=(cx, cy))
    labr = np.asarray(Image.fromarray(lab).rotate(ang, resample=Image.NEAREST, center=(cx, cy)))
    a = np.deg2rad(ang); c, s = np.cos(a), np.sin(a)
    P = np.stack([(pts[:, 0] - cx) * c + (pts[:, 1] - cy) * s + cx, -(pts[:, 0] - cx) * s + (pts[:, 1] - cy) * c + cy], -1)
    eye_d = np.linalg.norm(eR - eL)

    # 2. masks
    face = largest(labr == 3)
    acc = labr == 5
    beanie = largest(acc | (labr == 1))
    fy0, fx0 = np.argwhere(face).min(0); fy1, fx1 = np.argwhere(face).max(0)
    glasses = acc & ~beanie
    gl_zone = np.zeros_like(glasses); gl_zone[fy0:fy1, fx0:fx1 + int(0.02 * eye_d)] = True
    glasses &= gl_zone                                      # keep the lenses, trim the arm poking past the cheek
    keep = face | beanie | glasses
    keep = ndi.binary_fill_holes(keep)
    keep = ndi.binary_opening(keep, iterations=6)
    keep = ndi.binary_closing(keep, iterations=10)
    keep = largest(keep)

    graded = grade(np.asarray(rot), keep)
    out = lambda name: os.path.join(o.out, o.prefix + name)

    # 3. their head, cut out: everything kept above the chin (hair, hat, pom-pom), and long hair fading out below it
    chin_y = P[152, 1]
    ys, xs = np.nonzero(keep)
    bottom = chin_y + 0.9 * eye_d
    pad = int(0.08 * eye_d)
    sel = ys < bottom
    box = (max(0, int(xs[sel].min()) - pad), max(0, int(ys.min()) - pad), min(keep.shape[1], int(xs[sel].max()) + pad), int(bottom))
    # Above the eyes (hair, hat, pom-pom) the edge comes from a background remover, which follows hair and
    # yarn much more finely and keeps things the face model doesn't know about, like a pom-pom; it's limited to
    # just around what the face model kept, so nothing from the background comes along. Below the eyes it's the
    # face model's head, without clothes or neck. Long hair fades out below the chin.
    from rembg import remove, new_session
    W, H = rot.size
    k = 2 if max(W, H) > 2400 else 1
    fg = remove(rot.resize((W // k, H // k)), session=new_session('isnet-general-use'), only_mask=True).resize((W, H), Image.LANCZOS)
    fg = np.asarray(fg, np.float32) / 255
    near = ndi.distance_transform_edt(~keep) < 0.35 * eye_d
    soft = np.asarray(Image.fromarray((keep * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(float(max(1.0, eye_d * 0.006)))), np.float32) / 255
    eye_y = (P[468, 1] + P[473, 1]) / 2
    rows = np.arange(H)[:, None]
    up = np.clip((eye_y - rows) / (0.3 * eye_d), 0, 1)                        # 1 above the eyes, 0 below
    alpha = up * np.maximum(fg * near, soft * 0.0) + (1 - up) * soft
    alpha = np.maximum(alpha, soft * (rows > eye_y - 0.3 * eye_d))
    not_head = ndi.binary_dilation((labr == 4) | (labr == 2), iterations=3)
    g = np.asarray(rot, np.float32) / 255
    bluish = (g[..., 2] > g[..., 0] + 0.04) & (g[..., 2] > g[..., 1]) & (rows > P[13, 1])   # a shirt the model took for hair
    not_head |= ndi.binary_dilation(ndi.binary_opening(bluish, iterations=2), iterations=4)
    alpha = alpha * ~not_head
    fade = np.clip((bottom - np.arange(H)) / (0.55 * eye_d), 0, 1)[:, None]
    alpha = alpha * fade
    ys2, xs2 = np.nonzero(alpha > 0.1)
    box = (max(0, int(xs2.min()) - pad), max(0, int(ys2.min()) - pad), min(W, int(xs2.max()) + pad), int(bottom))
    rgba = to_img(graded, alpha).crop(box)
    if rgba.height > MAX_H:
        rgba = rgba.resize((round(rgba.width * MAX_H / rgba.height), MAX_H), Image.LANCZOS)
    rgba.save(out('head_photo.webp'), quality=92, method=6)

    # portrait cut-out for the UI
    pb = (box[0], box[1], box[2], int(chin_y + 0.35 * eye_d))
    pc = to_img(graded, alpha).crop(pb)
    pc.thumbnail((320, 320), Image.LANCZOS)
    pc.save(out('portrait.webp'), quality=90, method=6)

    def uv(p):
        return [round((p[0] - box[0]) / (box[2] - box[0]), 4), round((p[1] - box[1]) / (box[3] - box[1]), 4)]
    meta = {'forehead': uv(P[10]), 'chin': uv(P[152]), 'mouth': uv((P[13] + P[14]) / 2), 'nose': uv(P[1]), 'eyeL': uv(P[468]), 'eyeR': uv(P[473]),
            'eyeD': round(float(eye_d / (box[3] - box[1])), 4), 'aspect': round((box[2] - box[0]) / (box[3] - box[1]), 4)}
    with open(out('face_meta.json'), 'w') as fh:
        json.dump(meta, fh, indent=1)
    print(json.dumps(meta), rgba.size)
    if o.debug:
        rgba.save(os.path.join(o.debug, o.prefix + 'head_photo.png'))


if __name__ == '__main__':
    main()
