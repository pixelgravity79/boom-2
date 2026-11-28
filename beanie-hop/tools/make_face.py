"""Turn a photo of a person into Beanie Hop's round 3D head for them.

    pip install mediapipe scipy pillow numpy
    python tools/make_face.py photo.jpg --models /path/to/models --out assets
    python tools/make_face.py teen.jpg --models M --out assets --prefix redtee_ --style hair
    python tools/make_face.py hat.jpg  --models M --out assets --prefix pompom_ --style knit

Needs MediaPipe's face_landmarker.task and selfie_multiclass.tflite (the 256x256 multiclass model) in --models:
    https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task
    https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite

Pipeline
  1. face landmarks -> roll angle from the iris line; rotate so the eyes are level
  2. multiclass segmentation -> keep face skin + glasses + the beanie / hair, drop background, neck and clothes
  3. colour grade (some photos have a hazy filter): per-channel levels, mild contrast and saturation
  4. a soft-edged cut-out of the face, a depth map from the landmarks, their skin colour, and where the hat or
     hair meets the forehead
  5. the hat or hair itself, from the photo: a beanie's yarn re-knitted crown to brim, or the real hair wrapped
     round the head
Outputs (used by src/render/head.js and chicken.js):
  head_cutout.webp the face (and the photo's own hat / hair) with soft transparent edges
  hat_knit.webp    (--style knit) the real beanie's yarn, crown (top) to brim (bottom), tiling round the head
  hair_wrap.webp   (--style hair / curly) the real hair, from patches of the photo, with strand tips in its alpha
  portrait.webp    transparent cut-out for menus and the game-over card
  face_meta.json   where the chin / mouth / eyes sit in the cut-out, the face's depth, their skin colour, hair or
                   yarn colours, and where the hat or hair meets the forehead (cover.edge)
"""
import argparse, base64, json, os
import numpy as np
from PIL import Image, ImageOps, ImageFilter
from scipy import ndimage as ndi

FRONT_W, FRONT_H = 432, 624   # face cut-out; aspect matches the round head's front (0.58 wide x 0.84 tall)
SIDE = 256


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


def hat_rows(graded, hat, limit_y, n_rows=64):
    """Unwrap the front of the real hat: for each height from its crown (0) to its lower edge (1), the yarn
    colours seen across it. Reads either side of the middle, where a logo usually sits, starts below anything
    on top (a pom-pom), and drops odd colours so they don't speckle the knit."""
    hat = ndi.binary_erosion(hat, iterations=4)
    hat[int(limit_y):] = False
    med = np.median(graded[hat], 0)
    dist = np.linalg.norm(graded - med, axis=-1)
    like = hat & (dist < np.median(dist[hat]) * 2.5 + 0.05)          # the hat's own yarn, not a pom-pom
    like = ndi.binary_opening(like, iterations=2)
    cols = np.where(hat.sum(0) > 10)[0]
    x0, x1 = cols.min(), cols.max()
    span = x1 - x0
    xs = [x for x in range(x0, x1) if 0.16 <= (x - x0) / span <= 0.4 or 0.6 <= (x - x0) / span <= 0.84]
    rows = [[] for _ in range(n_rows)]
    for x in xs:
        ys = np.where(like[:, x])[0]
        hs = np.where(hat[:, x])[0]
        if len(ys) < 12:
            continue
        t, b = ys.min(), hs.max()
        for r in range(n_rows):
            y0 = int(t + (b - t) * r / n_rows)
            y1 = max(y0 + 1, int(t + (b - t) * (r + 1) / n_rows))
            rows[r].append(graded[y0:y1, x])
    out = []
    for r in rows:
        px = np.concatenate(r) if r else np.full((1, 3), 0.5)
        d = np.linalg.norm(px - np.median(px, 0), axis=1)
        out.append(px[d < np.median(d) * 2.0 + 0.03])
    return out


def knit_unwrap(rows, w=512, h=256, seed=5):
    """The real hat's yarn, re-knitted: stitch rows run from the crown (top) to the brim (bottom), each one
    picking its yarn colours from the same height on the photo's hat. Tiles around the hat seamlessly."""
    rng = np.random.default_rng(seed)
    st = 8
    hc, hr = (w // st) * 2, (h // st) * 2
    img = np.zeros((hr, hc, 3))
    for r in range(hr):
        src = rows[min(len(rows) - 1, r * len(rows) // hr)]
        img[r] = src[rng.integers(0, len(src), hc)]
    img = np.kron(img, np.ones((st // 2, st // 2, 1)))[:h, :w]
    yy, xx = np.mgrid[0:h, 0:w]
    gx = (xx % st) / st
    gy = ((yy + (np.abs(gx - 0.5) * st).astype(int)) % st) / st
    shade = 1 - 0.16 * (np.abs(gx - 0.5) > 0.42) - 0.08 * (gy > 0.8) + 0.05 * (gy < 0.3)
    return np.clip(img * shade[..., None], 0, 1)


OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149,
        150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]


def depth_grid(P, Z, box, mask, gw=48, gh=58):
    """How far each point of the head's front stands out, from the landmarks' depth (in head heights).
    The face outline is flush with the head; nose, brow and cheeks come forward; hair and hats stay flat."""
    from scipy.interpolate import griddata
    bx0, by0, bx1, by1 = box
    u = (P[:, 0] - bx0) / (bx1 - bx0)
    v = (P[:, 1] - by0) / (by1 - by0)
    d = (Z[OVAL].mean() - Z) / (by1 - by0)                 # toward the camera is positive
    gu, gv = np.meshgrid(np.linspace(0, 1, gw), np.linspace(0, 1, gh))
    D = griddata((u, v), d, (gu, gv), method='cubic')
    D = np.clip(np.nan_to_num(D, nan=0.0), 0, None)
    # taper to nothing over a few cells at the edge of the face, so it rises out of the head instead of a step
    ramp = np.clip(ndi.distance_transform_edt(D > 0) / 5.0, 0, 1)
    D = D * ramp * ramp * (3 - 2 * ramp)
    mm = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).resize((gw, gh), Image.BILINEAR), np.float32) / 255
    D = ndi.gaussian_filter(D, 0.7) * np.clip(mm * 1.3, 0, 1)
    D[0, :] = D[-1, :] = D[:, 0] = D[:, -1] = 0           # edges meet the head flush
    return D


def encode_depth(D):
    mx = float(D.max()) or 1.0
    q = np.round(D / mx * 255).astype(np.uint8)
    return {'w': int(D.shape[1]), 'h': int(D.shape[0]), 'max': round(mx, 4), 'data': base64.b64encode(q.tobytes()).decode()}


def hair_texture(graded, hair, limit_y, eye_d, w=512, h=256, seed=9):
    """The real hair, as a texture to wrap round the head: many small patches of pure hair from the photo, picked
    at random and blended softly together (so it never repeats and has no seams, including round the back).
    Rows run from the crown (top) down to the hair's edge (bottom), whose ends are cut into uneven strand tips
    (alpha) so the 3D hair's lower edge isn't a hard line."""
    rng = np.random.default_rng(seed)
    pure = ndi.binary_erosion(hair, iterations=max(3, int(eye_d * 0.06)))
    pure[int(limit_y):] = False
    ps = max(24, int(eye_d * 0.55))
    ii = np.pad(pure.astype(np.int32).cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    lum = graded.mean(-1)
    typical = np.median(lum[pure])
    cands = []
    for y in range(0, pure.shape[0] - ps, max(1, ps // 4)):
        for x in range(0, pure.shape[1] - ps, max(1, ps // 4)):
            if ii[y + ps, x + ps] - ii[y, x + ps] - ii[y + ps, x] + ii[y, x] < 0.985 * ps * ps:
                continue
            l = lum[y:y + ps:2, x:x + ps:2]
            if np.percentile(l, 97) > typical + 0.3 or abs(l.mean() - typical) > 0.12:
                continue   # the wall showing through a gap in the hair, or a shine
            cands.append((y, x))
    if len(cands) < 4:
        raise SystemExit('not enough clear hair in the photo for a hair texture')
    T = 64
    win = np.outer(np.hanning(T + 2)[1:-1], np.hanning(T + 2)[1:-1])[..., None] + 1e-4
    acc = np.zeros((h + T, w, 3)); wsum = np.zeros((h + T, w, 1))
    for gy in range(-T // 2, h, T // 2):
        for gx in range(0, w, T // 2):
            y, x = cands[rng.integers(len(cands))]
            patch = np.asarray(to_img(graded[y:y + ps, x:x + ps]).resize((T, T), Image.LANCZOS), np.float32) / 255
            if rng.random() < 0.5:
                patch = patch[:, ::-1]
            ys = slice(max(0, gy) + 0, gy + T + 0) if gy >= 0 else slice(0, gy + T)
            py = slice(0, T) if gy >= 0 else slice(-gy, T)
            xs = (np.arange(T) + gx) % w
            acc[ys, xs] += (patch * win)[py]
            wsum[ys, xs] += win[py]
    img = np.zeros((h, w, 4))
    img[..., :3] = (acc / np.maximum(wsum, 1e-6))[:h]
    # clear patches come from the shadowy middle of the hair; match the hair's overall brightness, highlights and all
    seen = graded[hair & (lum < 0.85)].mean(-1).mean()
    img[..., :3] = np.clip(img[..., :3] * np.clip(seen / max(img[..., :3].mean(), 1e-3), 0.85, 1.6), 0, 1)
    tips = np.repeat(rng.uniform(0.0, 0.16, w // 2 + 1), 2)[:w]
    img[..., 3] = ((np.arange(h)[:, None] + 0.5) / h < 1 - tips[None, :]).astype(float)
    return img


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
    ap.add_argument('--style', default='knit', choices=['knit', 'hair', 'curly'], help='what covers the top of the head: a knit beanie or hair')
    o = ap.parse_args()
    os.makedirs(o.out, exist_ok=True)

    im = ImageOps.exif_transpose(Image.open(o.photo)).convert('RGB')
    pts, lab = detect(im, o.models)

    # 1. level the eyes
    eL, eR = pts[468, :2], pts[473, :2]
    ang = np.degrees(np.arctan2(eR[1] - eL[1], eR[0] - eL[0]))
    cx, cy = (eL + eR) / 2
    rot = im.rotate(ang, resample=Image.BICUBIC, center=(cx, cy))
    labr = np.asarray(Image.fromarray(lab).rotate(ang, resample=Image.NEAREST, center=(cx, cy)))
    a = np.deg2rad(ang); c, s = np.cos(a), np.sin(a)
    P = np.stack([(pts[:, 0] - cx) * c + (pts[:, 1] - cy) * s + cx, -(pts[:, 0] - cx) * s + (pts[:, 1] - cy) * c + cy], -1)
    Z = pts[:, 2]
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

    # 3. crop box: chin at the bottom, the beanie cuff at the top, centred on the visible head
    chin_y = P[152, 1]
    top_y = chin_y - eye_d * 3.55
    bottom_y = chin_y + eye_d * 0.42                # a strip of feathers under the chin for the beak
    hh = bottom_y - top_y
    ww = hh * FRONT_W / FRONT_H
    eyes_mid = (P[468, 0] + P[473, 0]) / 2
    mid_x = eyes_mid + 0.28 * (P[1, 0] - eyes_mid)  # lean toward the nose: centres 3/4 views, no change for frontal ones
    box = (int(mid_x - ww / 2), int(top_y), int(mid_x + ww / 2), int(bottom_y))

    graded = grade(np.asarray(rot), keep)
    crop = to_img(graded).crop(box).resize((FRONT_W, FRONT_H), Image.LANCZOS)
    m = Image.fromarray((keep * 255).astype(np.uint8)).crop(box).resize((FRONT_W, FRONT_H), Image.LANCZOS)
    m = np.asarray(m.filter(ImageFilter.GaussianBlur(1.6)), np.float32) / 255
    m = np.clip((m - 0.5) * 1.6 + 0.5, 0, 1)

    out = lambda name: os.path.join(o.out, o.prefix + name)
    cf = np.asarray(crop, np.float32) / 255

    # 4. cut-out for the round head: the face (and the photo's own hat / hair) with a soft oval edge. Outside the
    # mask the colours carry on from the nearest kept pixel, so the soft edge fades into the head's skin rather
    # than into the photo's background
    _, (iy, ix) = ndi.distance_transform_edt(m < 0.5, return_indices=True)
    filled = cf[iy, ix]
    yy, xx = np.mgrid[0:FRONT_H, 0:FRONT_W]
    r = np.hypot((xx + 0.5) / FRONT_W * 2 - 1, (yy + 0.5) / FRONT_H * 2 - 1)
    oval = np.clip((0.97 - r) / 0.14, 0, 1)
    a_cut = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3)), np.float32) / 255
    to_img(filled, a_cut * oval).save(out('head_cutout.webp'), quality=90, method=6)

    # 5. colours: their skin (for the rest of the head and the ears) and three hair / yarn colours
    skin = np.median(graded[ndi.binary_erosion(face, iterations=12)], 0)
    bp = graded[ndi.binary_erosion(beanie, iterations=25) & (np.random.default_rng(0).random(beanie.shape) < 0.05)]
    lum = bp.mean(-1)
    q = np.percentile(lum, [25, 60, 90])
    pal = [bp[np.abs(lum - qi) < 0.05].mean(0).tolist() for qi in q]

    # 6. where the hat / hair meets the forehead across the face texture (v at 33 evenly spaced u)
    face_c = np.asarray(Image.fromarray((face * 255).astype(np.uint8)).crop(box).resize((FRONT_W, FRONT_H), Image.BILINEAR)) > 127
    hat_c = np.asarray(Image.fromarray((beanie * 255).astype(np.uint8)).crop(box).resize((FRONT_W, FRONT_H), Image.BILINEAR)) > 127
    eye_v = ((P[468, 1] + P[473, 1]) / 2 - box[1]) / (box[3] - box[1])
    lim = int((eye_v - 0.05) * FRONT_H)
    N = 33
    edge = []
    for i in range(N):
        x = min(FRONT_W - 1, int(i / (N - 1) * FRONT_W))
        sk = np.where(face_c[:lim, max(0, x - 3):x + 4].any(1))[0]
        ht = np.where(hat_c[:lim, max(0, x - 3):x + 4].any(1))[0]
        edge.append(sk.min() / FRONT_H if len(sk) else (ht.max() / FRONT_H if len(ht) else np.nan))
    edge = np.array(edge)
    ok = ~np.isnan(edge)
    edge = np.interp(np.arange(N), np.where(ok)[0], edge[ok])
    edge = np.convolve(np.pad(edge, 2, mode='edge'), np.ones(5) / 5, mode='valid')
    if o.debug:
        from PIL import ImageDraw
        dbg = to_img(filled).convert('RGB')
        ImageDraw.Draw(dbg).line([(i / (N - 1) * FRONT_W, v * FRONT_H) for i, v in enumerate(edge)], fill=(255, 0, 0), width=3)
        dbg.save(os.path.join(o.debug, o.prefix + 'cover_edge.png'))

    # 7. what covers the head, from the photo itself: a beanie's yarn re-knitted crown to brim, or the real hair
    eye_y = min(P[468, 1], P[473, 1])
    if o.style == 'knit':
        to_img(knit_unwrap(hat_rows(graded, beanie, eye_y - 0.35 * eye_d)), None).save(out('hat_knit.webp'), quality=90, method=6)
    else:
        # hair keeps the photo's own colours (the grade is tuned for faces; it darkens and reddens hair)
        raw = np.asarray(rot, np.float32) / 255
        hw = hair_texture(raw, beanie & ~ndi.binary_dilation(face, iterations=int(eye_d * 0.1)), P[152, 1] + eye_d, eye_d)
        hp = hw[..., :3][hw[..., 3] > 0.5]
        lum = hp.mean(-1)
        pal = [hp[np.abs(lum - qi) < 0.04].mean(0).tolist() for qi in np.percentile(lum, [20, 55, 88])]
        to_img(hw[..., :3], hw[..., 3]).save(out('hair_wrap.webp'), quality=90, method=6)

    # portrait cut-out for the UI
    pb = (box[0] - int(ww * 0.22), box[1] - int(hh * 0.18), box[2] + int(ww * 0.22), box[3] + int(hh * 0.02))
    pc = to_img(graded).crop(pb)
    pm = Image.fromarray((keep * 255).astype(np.uint8)).crop(pb).filter(ImageFilter.GaussianBlur(3))
    pc.putalpha(pm)
    pc.thumbnail((320, 320), Image.LANCZOS)
    pc.save(out('portrait.webp'), quality=90, method=6)

    def uv(p):
        return [round((p[0] - box[0]) / (box[2] - box[0]), 4), round((p[1] - box[1]) / (box[3] - box[1]), 4)]
    meta = {'chin': uv(P[152]), 'mouth': uv((P[13] + P[14]) / 2), 'nose': uv(P[1]), 'eyeL': uv(P[468]),
            'eyeR': uv(P[473]), 'skin': [round(float(v), 3) for v in skin],
            'palette': [[round(v, 3) for v in col] for col in pal],
            'cover': {'edge': [round(float(v), 4) for v in edge]},
            'depth': encode_depth(depth_grid(P, Z, box, m))}
    with open(out('face_meta.json'), 'w') as fh:
        json.dump(meta, fh, indent=1)
    print(json.dumps({k: v for k, v in meta.items() if k != 'depth'}), 'depth max', meta['depth']['max'])
    if o.debug:
        to_img(graded).crop(box).resize((FRONT_W, FRONT_H)).save(os.path.join(o.debug, o.prefix + 'graded_crop.png'))


if __name__ == '__main__':
    main()
