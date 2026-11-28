"""Turn the hero photo into the chicken's head textures for Beanie Hop.

    pip install mediapipe scipy pillow numpy
    python tools/make_face.py photo.jpg --models /path/to/models --out assets
    python tools/make_face.py teen.jpg --models M --out assets --prefix redtee_ --style hair
    python tools/make_face.py hat.jpg  --models M --out assets --prefix pompom_ --style knit

Needs MediaPipe's face_landmarker.task and selfie_multiclass_256x256.tflite in --models:
    https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task
    https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite

Pipeline
  1. face landmarks -> roll angle from the iris line; rotate so the eyes are level
  2. multiclass segmentation -> keep face skin + glasses + the beanie, drop background, neck and clothes
  3. colour grade (the source has a hazy sepia filter): per-channel levels, mild contrast and saturation
  4. composite onto a white "feather" texture with a soft shadow where feathers meet the face
Outputs (all used by src/render/chicken.js):
  head_front.webp  front of the head cube: beanie cuff + face, feathers elsewhere
  head_side_l.webp / head_side_r.webp / head_back.webp / head_top.webp  knit beanie over feathers
  portrait.webp    transparent cut-out for menus and the game-over card
  face_meta.json   where the chin / mouth sit in the front texture (for placing the beak), the face's depth,
                   and for hats where the brim meets the forehead
  head_cutout.webp the face with soft transparent edges, moulded onto the round 3D head
  hat_knit.webp    (--style knit) the real hat's yarn unwrapped from crown to brim, for the 3D beanie
"""
import argparse, base64, json, os
import numpy as np
from PIL import Image, ImageOps, ImageFilter
from scipy import ndimage as ndi

FRONT_W, FRONT_H = 512, 624   # head front texture; aspect matches the head box (0.64 x 0.78)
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


def feathers(w, h, seed, cell=8):
    """White feather texture: cream base, blocky soft noise (voxel feel), faint feather scallops."""
    rng = np.random.default_rng(seed)
    base = np.array([0.965, 0.955, 0.93])
    n = rng.normal(0, 1, ((h + cell - 1) // cell, (w + cell - 1) // cell))
    n = np.kron(n, np.ones((cell, cell)))[:h, :w]
    yy, xx = np.mgrid[0:h, 0:w]
    scallop = 0.5 + 0.5 * np.sin((xx + (yy // (cell * 2)) % 2 * cell) / cell * np.pi)
    shade = 1 - 0.025 * n - 0.018 * scallop * ((yy % (cell * 2)) > cell * 1.4)
    return np.clip(base[None, None] * shade[..., None], 0, 1)


def knit(w, h, palette, seed, rows=None):
    """Heathered knit: vertical stitches of randomly mixed yarn colours (sampled from the photo's beanie)."""
    rng = np.random.default_rng(seed)
    st = 8  # stitch size in texels
    cols, rws = (w + st - 1) // st, (h + st - 1) // st
    k = len(palette)
    probs = np.array([0.22, 0.38, 0.40])[:k]; probs /= probs.sum()
    idx = rng.choice(k, size=(rws * 2, cols * 2), p=probs)
    img = np.array(palette)[idx]
    img = np.kron(img, np.ones((st // 2, st // 2, 1)))[:h, :w]
    yy, xx = np.mgrid[0:h, 0:w]
    # V-stitch shading: darker groove between stitch columns, lighter crown of each stitch
    gx = (xx % st) / st
    gy = ((yy + (np.abs(gx - 0.5) * st).astype(int)) % st) / st
    shade = 1 - 0.18 * (np.abs(gx - 0.5) > 0.42) - 0.10 * (gy > 0.8) + 0.05 * (gy < 0.3)
    img = img * shade[..., None]
    if rows:
        for (y0, y1, c) in rows:
            m = (yy >= y0) & (yy < y1)
            img[m] = np.array(c) * shade[m][:, None]
    return np.clip(img, 0, 1)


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


def hair(w, h, palette, seed):
    """Hair: soft vertical strands in the sampled hair colours, darker at the roots."""
    rng = np.random.default_rng(seed)
    pal = np.array(palette)
    cols = rng.normal(0, 1, w // 4 + 1)
    cols = np.convolve(cols, np.ones(3) / 3, mode='same')
    strand = np.repeat(cols, 4)[:w]
    yy = np.mgrid[0:h, 0:w][0] / h
    base = pal[1][None, None] * (1 + 0.10 * strand[None, :, None])
    hi = (strand > 0.9)[None, :, None] * (pal[2] - pal[1])[None, None] * 0.25
    img = base + hi + rng.normal(0, 0.012, (h, w, 1))
    img *= (0.88 + 0.12 * yy)[..., None]
    return np.clip(img, 0, 1)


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


def curly(w, h, palette, seed):
    """Curly hair: the hair base covered in small ringlets, dark inside, light on the rim."""
    img = hair(w, h, palette, seed)
    rng = np.random.default_rng(seed + 100)
    pal = np.array(palette)
    yy, xx = np.mgrid[0:h, 0:w]
    for _ in range(int(w * h / 90)):
        cx, cy, r = rng.uniform(0, w), rng.uniform(0, h), rng.uniform(3.5, 6.5)
        d = np.hypot(xx - cx, yy - cy)
        ring = (d > r - 1.6) & (d < r)
        img[ring] = img[ring] * 0.55 + pal[2] * 0.45 * rng.uniform(0.8, 1.1)
        img[d < r - 2.5] *= 0.93
    return np.clip(img, 0, 1)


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
    ap.add_argument('--style', default='knit', choices=['knit', 'hair', 'curly'], help='what covers the top and sides of the head')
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

    # 4. composite on feathers with a soft contact shadow around the face
    fe = feathers(FRONT_W, FRONT_H, 7)
    sh = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(9)), np.float32) / 255
    fe = fe * (1 - 0.22 * sh[..., None])
    cf = np.asarray(crop, np.float32) / 255
    front = cf * m[..., None] + fe * (1 - m[..., None])
    front_cover = None   # filled in below once the hair / knit palette is known
    out = lambda name: os.path.join(o.out, o.prefix + name)
    pending_front = front

    # beanie palette from the graded beanie pixels (3 yarn colours: dark, mid, light)
    bp = graded[ndi.binary_erosion(beanie, iterations=25) & (np.random.default_rng(0).random(beanie.shape) < 0.05)]
    lum = bp.mean(-1)
    q = np.percentile(lum, [25, 60, 90])
    pal = [bp[np.abs(lum - qi) < 0.05].mean(0).tolist() for qi in q]
    if o.style in ('hair', 'curly'):  # graded dark hair drifts grey-green; pull it back to the warm brown seen in the photo
        warm = np.array([1.22, 1.0, 0.8])
        pal = [np.clip(np.array(c) * warm * 1.1, 0, 1).tolist() for c in pal]
    stripe_dark = (np.array(pal[0]) * 0.75).tolist()
    stripe_light = [0.92, 0.89, 0.83]

    # where the beanie meets the feathers along each edge of the front texture (fraction from top)
    def edge_frac(col):
        rows = np.where(m[:, col] > 0.5)[0]
        bean_rows = rows[rows < FRONT_H * 0.75]
        return float(bean_rows.max()) / FRONT_H if len(bean_rows) else 0.35
    fl = min(edge_frac(6), 0.62)
    fr = min(edge_frac(FRONT_W - 7), 0.62)

    def side(f_front, f_back, seed):
        fe2 = feathers(SIDE, SIDE, seed)
        kn = knit(SIDE, SIDE, pal, seed + 1) if o.style == 'knit' else (curly if o.style == 'curly' else hair)(SIDE, SIDE, pal, seed + 1)
        yy, xx = np.mgrid[0:SIDE, 0:SIDE] / SIDE
        line = f_front + (f_back - f_front) * xx
        wob = 0.012 * np.sin(xx * 40)
        mm = (yy < line + wob).astype(np.float32)
        mm = np.asarray(Image.fromarray((mm * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255
        rim = np.clip(1 - np.abs(yy - line) * 45, 0, 1) * 0.18          # folded cuff edge shadow
        out = kn * mm[..., None] + fe2 * (1 - mm[..., None])
        return out * (1 - rim[..., None])

    # side textures are mapped so u runs back->front on the left face and front->back on the right face
    # above the hair / hat in the photo, the front of the head is the same hair / knit as the top, not feathers
    cover = knit(FRONT_W, FRONT_H, pal, 23) if o.style == 'knit' else (curly if o.style == 'curly' else hair)(FRONT_W, FRONT_H, pal, 23)
    above = np.zeros((FRONT_H, FRONT_W), np.float32)
    rows = np.arange(FRONT_H)[:, None]
    has = m > 0.5
    first = np.where(has.any(0), has.argmax(0), int(FRONT_H * 0.35))
    first = np.minimum(first, int(FRONT_H * 0.55))
    first = np.round(np.convolve(np.pad(first.astype(np.float32), 6, mode='edge'), np.ones(13) / 13, mode='valid')).astype(int)
    above[rows < first[None, :]] = 1
    above = np.asarray(Image.fromarray((above * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2.5)), np.float32) / 255
    above = above * (1 - m)
    front_final = pending_front * (1 - above[..., None]) + cover * above[..., None]
    to_img(front_final).save(out('head_front.webp'), quality=90, method=6)
    # cut-out for round heads: the face (and the photo's own hat/hair) with a soft oval edge; the round
    # head's own hair / knit / feathers show around it
    yy, xx = np.mgrid[0:FRONT_H, 0:FRONT_W]
    r = np.hypot((xx + 0.5) / FRONT_W * 2 - 1, (yy + 0.5) / FRONT_H * 2 - 1)
    oval = np.clip((0.97 - r) / 0.14, 0, 1)
    a_cut = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3)), np.float32) / 255
    to_img(front_final, a_cut * oval).save(out('head_cutout.webp'), quality=90, method=6)
    back_line = 0.42 if o.style == 'knit' else 0.5
    to_img(side(fl, back_line, 11)[:, ::-1]).save(out('head_side_l.webp'), quality=88)
    to_img(side(fr, back_line, 13)).save(out('head_side_r.webp'), quality=88)
    to_img(side(back_line, back_line, 17)).save(out('head_back.webp'), quality=88)
    if o.style == 'knit':
        stripe_light = [min(1, v * 1.1) for v in pal[2]]
        top = knit(SIDE, SIDE, pal, 19, rows=[(0, 40, stripe_dark), (40, 56, stripe_light), (200, 216, stripe_light), (216, 256, stripe_dark)])
    else:
        top = (curly if o.style == 'curly' else hair)(SIDE, SIDE, pal, 19)
    to_img(top).save(out('head_top.webp'), quality=88)

    # portrait cut-out for the UI
    pb = (box[0] - int(ww * 0.06), box[1] - int(hh * 0.18), box[2] + int(ww * 0.06), box[3] + int(hh * 0.02))
    pc = to_img(graded).crop(pb)
    pm = Image.fromarray((keep * 255).astype(np.uint8)).crop(pb).filter(ImageFilter.GaussianBlur(3))
    pc.putalpha(pm)
    pc.thumbnail((320, 320), Image.LANCZOS)
    pc.save(out('portrait.webp'), quality=90, method=6)

    def uv(p):
        return [round((p[0] - box[0]) / (box[2] - box[0]), 4), round((p[1] - box[1]) / (box[3] - box[1]), 4)]
    meta = {'chin': uv(P[152]), 'mouth': uv((P[13] + P[14]) / 2), 'nose': uv(P[1]), 'eyeL': uv(P[468]),
            'eyeR': uv(P[473]), 'beanieEdgeLeft': fl, 'beanieEdgeRight': fr,
            'palette': [[round(v, 3) for v in col] for col in pal], 'stripeDark': [round(v, 3) for v in stripe_dark],
            'depth': encode_depth(depth_grid(P, Z, box, m))}
    if o.style == 'knit':
        # the real hat, for the 3D beanie: its yarn unwrapped from crown to brim, and where its brim meets
        # the forehead across the face texture
        eye_y = min(P[468, 1], P[473, 1])
        rows = hat_rows(graded, beanie, eye_y - 0.35 * eye_d)
        to_img(knit_unwrap(rows)).save(out('hat_knit.webp'), quality=90, method=6)
        face_c = np.asarray(Image.fromarray((face * 255).astype(np.uint8)).crop(box).resize((FRONT_W, FRONT_H), Image.BILINEAR)) > 127
        hat_c = np.asarray(Image.fromarray((beanie * 255).astype(np.uint8)).crop(box).resize((FRONT_W, FRONT_H), Image.BILINEAR)) > 127
        eye_v = (meta['eyeL'][1] + meta['eyeR'][1]) / 2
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
        meta['hat'] = {'edge': [round(float(v), 4) for v in edge]}
        print('hat edge', meta['hat']['edge'][::4])
        if o.debug:
            dbg = to_img(front_final).convert('RGB')
            from PIL import ImageDraw
            dr = ImageDraw.Draw(dbg)
            dr.line([(i / (N - 1) * FRONT_W, v * FRONT_H) for i, v in enumerate(edge)], fill=(255, 0, 0), width=3)
            dbg.save(os.path.join(o.debug, o.prefix + 'hat_edge.png'))
    with open(out('face_meta.json'), 'w') as fh:
        json.dump(meta, fh, indent=1)
    print(json.dumps({k: v for k, v in meta.items() if k != 'depth'}), 'depth max', meta['depth']['max'])
    if o.debug:
        to_img(graded).crop(box).resize((FRONT_W, FRONT_H)).save(os.path.join(o.debug, o.prefix + 'graded_crop.png'))


if __name__ == '__main__':
    main()
