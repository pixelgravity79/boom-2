# Beanie Hop: round 1 review request for Gemini

You're joining a small team building **Beanie Hop**, an original voxel lane-hopping browser game for phones and desktop. The chicken's head is a real man's face from a photo.
Claude (Claude Code) is lead developer and integrates every change. ChatGPT (architecture, advanced reasoning, code review, debugging, gameplay improvements, creative direction) and Grok (gameplay mechanics, code optimisation, edge-case detection, independent technical review) are reviewing in parallel.
Your review will be compared with theirs, so be specific and disagree openly where you think someone (including Claude) is wrong.

**Your role:** Visual design, graphics, animation, performance optimisation, independent testing.

## How to work
This message reaches you through your API, so you cannot run the code or open the repo. Set `ran-it: no`. The relevant source files are included at the end of this message.
Reply only in the format below; a script reads your reply and passes it to Claude.

**Ground rules**
- Only say `ran-it: yes` if you actually executed the code or tests. Reading the code is fine; just say so.
- Point at exact files and lines. Propose concrete changes (values, code) rather than general advice.
- Rank by impact on how the game plays and looks on a phone.

## What we need from you this round
1. Face integration (no images this round, for privacy; work from the code): src/render/head.js builds a round, egg-shaped head (semi-axes 0.38 x 0.46 x 0.34) and moulds the face cut-out onto its front, lifted by the photo's depth map. chicken.js wraps a knitted dome and rolled cuff (or a hair shell, or curls) over it, open at the front, and adds a comb, a cone beak and a wattle on the chin. Will this read as one chicken's head rather than a picture stuck on a ball? Give specific changes (proportions, positions, shading, materials).
2. tools/make_face.py: review the colour grade, mask feathering, contact shadow and crop maths. The face will be about 40 CSS pixels wide on a phone. What would keep the man recognisable at that size?
3. Palette and models (models.js, lanes.js): does the world look cohesive and readable at a glance (cars vs logs vs trains vs safe grass)? Name the exact PAL colours or model sizes you would change.
4. Animation: the hop, squash-and-stretch, wing flap, idle and death poses in chicken.js. What would make them feel better?
5. Mobile performance: draw calls, shadow cost, materials, the instanced particles, the edgeShade shader patch. What will hurt on a mid-range Android phone?

## Reply format (please keep it exactly, it is read by a script)
```
reviewer: gemini
round: 1
ran-it: yes | no        (yes only if you actually executed the code or the tests)

### F1 <short title>
- severity: high | medium | low
- area: gameplay | visuals | animation | performance | mobile | code | creative
- file: src/sim/game.js:120      (or n/a)
- problem: what is wrong or weak, concretely
- fix: the exact change you propose (numbers, code, or steps)
- confidence: high | medium | low

### F2 ...

## Tests
(optional) new tests as fenced ```js blocks in the style of tests/sim.test.js
```

## Source files
#### `collab/STATUS.md`
```markdown
# Beanie Hop: project status

**What it is:** an original voxel lane-hopping game for phone and desktop browsers. A chicken has to get across endless procedurally generated grass, roads, rivers and railways. The chicken's head is a real person's head from a photo: a round 3D head with their face, skin, ears, and their real beanie or hair. The beak and wattle sit on the chin.

**Lead developer:** Claude (Claude Code). The code lives in git, which is the single source of truth: repo `pixelgravity79/boom-2`, branch `ccr-436599e2-f8j3sd`, folder `beanie-hop/`.

ChatGPT Work's earlier files for this game could not be recovered: they were not in the repo, Google Drive or the published pages. The project was therefore rebuilt from scratch.

## Done and tested

- **Face pipeline** (`tools/make_face.py`)
  - MediaPipe face landmarks level the eyes.
  - Multiclass segmentation keeps face, glasses and beanie, and removes the background.
  - The photo's hazy filter is colour-graded out, and the face is composited onto a white feather texture.
  - It also produces the matching knit beanie side and top textures and a portrait for menus.
  - Output is in `assets/`.
- **Simulation** (`src/sim/`): pure JavaScript, no DOM, fixed 120 Hz step, deterministic per seed.
  - Lane generation, in strict row order from one seeded RNG:
    - grass with trees, rocks and bushes;
    - roads with cars, vans and trucks;
    - rivers with drifting logs or still lily pads;
    - railways with timed trains and warning lights.
  - Everything that moves is an analytic function of time, so any system can ask "where is it at time t?".
  - Rules:
    - hop, bump into trees or the edge;
    - ride logs and get swept off the edge;
    - splash, get hit by a car or train;
    - the camera creeps forward and an eagle takes you if you fall behind;
    - collect corn;
    - a 2-move input buffer.
- **Fairness guarantees,** checked over 300 seeds x 700 rows by `tests/sim.test.js`:
  - an always-open path through trees and lily pads;
  - road gaps that always leave a crossing window of at least 0.38 s;
  - log gaps between about 0.9 and 4.3 tiles;
  - trains always warn before they arrive.
- **Bot** (`src/sim/bot.js`): a lookahead autopilot playing the real rules, plus a static route map. It reaches row 160 on 10 of 12 test seeds.
- **40 simulation tests pass:** `node tests/sim.test.js`. Add `--quick` for a short run. They include the round-1 regressions from ChatGPT and Grok, and the acceptance bar that the bot reaches row 150 on at least 95 of 100 seeds (it reaches 98).
- **Hazard runs are capped:** at most 3, 4, 5 or 7 dangerous rows in a row as the game progresses, with a grass row forced after.

## Playable now

- **3D renderer:** Three.js r170, orthographic camera, shadows, edge-darkened playfield, instanced particles, adaptive quality. About 80 draw calls per frame.
- **Chicken:** a classic blocky white voxel chicken (a tall body block, side wings, a stepped tail, orange legs and feet, a block beak and wattle). Its head is the person's: a round 3D head in their own skin colour with ears, their face moulded onto the front, and their real beanie or hair over it. There's no comb: real heads.
  - Animation: squash and stretch (a sub-stepped spring that is stable at any frame rate), hop lean, and it turns back to face the player.
  - Death animations: car (pancake, face up), train (launched), water (sinks), eagle (carried off).
- **Controls:** tap, swipe, and keyboard (arrows/WASD/Space). Input is buffered.
- **Sound:** synthesized effects and music, including crossing bells and train horns.
- **Screens:** title, HUD, pause, and game over with the portrait. Best score, corn and settings are saved.
- **Characters:** three characters bought with corn: Beanie, Red Tee (his real messy hair and cowlick) and Pom-Pom (teal pom-pom beanie). They're all white chickens; each one's face, hat or hair is what sets them apart. See `src/progress.js` and `src/characters.js`.
- **Secret character:** Curls (from the user's photo) unlocks once every achievement is earned; she can't be bought. Full Flock counts only the shop characters, so there is no circular unlock.
- **Round 3D heads:** `src/render/head.js` builds an egg-shaped head and moulds the photo's face cut-out (`*_head_cutout.webp`, with soft transparent edges) around its front. The face is lifted by the face detector's per-point depth (`tools/make_face.py` writes it into `*_face_meta.json`), so noses, brows and cheeks stand out and catch the light. The dog has a round head with its snout standing out.
- **Real beanies:** `tools/make_face.py` unwraps each real hat from the photo, crown to brim, into its own knit texture (`hat_knit.webp`; it reads either side of any logo and below the pom-pom), and finds where its brim meets the forehead (`cover.edge` in the face meta). `cover()` in `src/render/head.js`, style `knit`, puts it on the way people really wear one. It hugs the head and is pulled down to the brow in front (following the real brim), over the ears (bulging a little where they are) and down to the nape. It has some slack at the crown (the striped one slouches back), a folded cuff of even height all the way round with a ledge where it turns up, and knit stitch bumps. The photo's own hat front (logo, pattern) sits on the knit and fades into it at the sides. Pom-Pom's pom-pom is a fluffy ball of red and white yarn strands.
- **Real hair:** for people without a hat, `tools/make_face.py` builds a hair texture from many small patches of their real hair, blended (`hair_wrap.webp`, with uneven strand tips in its alpha). It keeps the photo's own colours and matches the hair's overall brightness. `cover()` in `src/render/head.js`, style `hair`, shapes it with some volume and messiness, meets the forehead along the real hairline, and keeps the photo's own fringe or parting on the front. Red Tee's is cut above the ears, with sideburns and a few stray cowlick strands. Curls' falls past her shoulders, fuller toward the ends, with curly locks (`ringlets()`) in her hair's colours.
- **Real heads:** heads have human proportions (narrower than they are deep, with the face filling the front) and are their own skin colour (sampled from the photo), with ears. Darker photos get a little extra light so every face reads equally well.
- **Achievements:** 21, each paying a corn bonus, with an in-run banner, a list on the game-over card and an achievements screen. Saves from before this are upgraded automatically.
- **The chaser is a dog** (from the user's photo; `tools/make_dog.py` with rembg). If you don't hop for 6 seconds (or fall too far behind), it sprints in from behind, barking. Hopping doesn't call it off: get 7 rows past where the chase began and it gives up; otherwise it pounces. It replaced the eagle; the sim still calls it `eagle` so saves and tests stay compatible.
- **Build:** a single-file build, `dist/index.html`, of about 1.1 MB.
- **Tests:**
  - `tests/progress.test.js`: 18 shop, achievement and save tests.
  - `tests/render.test.js`: 9 tests, including:
    - every face sits on its round head;
    - each beanie hugs the head, comes down over the ears and to the nape, and stops at the real brim above the eyes;
    - short hair is cut above the ears;
    - long curls fall past the head but never in front of the face.
  - `tests/e2e.cjs`: 56 browser checks on iPhone 13, Pixel 7, iPad Mini landscape and desktop, including the eagle warning, buying and wearing characters, and achievements. All pass.
- **Round 1 reviews from all three AIs are integrated;** see `collab/LOG.md`.

## Key design decision to challenge

In this genre the camera normally sits behind the character, so you mostly see the back of its head. Here the man's face must stay recognisable, so **the chicken hops toward the camera (down the screen)** and faces the player.

- Tap, or swipe down, moves forward. Swipe up moves back.
- After a sideways move the chicken turns back to look at you.
- When it's flattened by a car it lands face-up, so you can still see who it was.

The cost is that this is less conventional than hopping up the screen.

## Coordinates (for reading the code)

- Columns: x from -4 to 4 is the playfield.
- Rows: r increases forward, and world z = r. The camera is on the +z side, looking back.
- Directions: `f` forward (+r), `b` back, `l` = -x, `r` = +x.
```

#### `tools/make_face.py`
```python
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
```

#### `src/render/voxel.js`
```js
// Minimal voxel geometry builder: appends axis-aligned boxes with per-vertex colours straight into
// typed arrays, so a whole lane of scenery becomes one draw call.
import * as THREE from 'three';

// corners of each face, counter-clockwise seen from outside; order +x -x +y -y +z -z
const FACES = [
  { n: [1, 0, 0], c: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]], shade: 0.93 },
  { n: [-1, 0, 0], c: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], shade: 0.93 },
  { n: [0, 1, 0], c: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]], shade: 1 },
  { n: [0, -1, 0], c: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], shade: 0.7 },
  { n: [0, 0, 1], c: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], shade: 0.97 },
  { n: [0, 0, -1], c: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], shade: 0.88 },
];
export const NO_BOTTOM = 1 << 3;
export const ONLY_TOP = ~(1 << 2) & 63;

const tmp = new THREE.Color();
export const col = (hex) => new THREE.Color(hex);

export class VoxelBuilder {
  constructor() {
    this.p = []; this.n = []; this.c = []; this.i = [];
    this.count = 0;
  }

  /** Box of size w,h,d whose bottom-centre sits at (x,y,z). `skip` is a bitmask of faces to leave out. */
  box(w, h, d, x, y, z, color, skip = 0) {
    const c = color.isColor ? color : tmp.set(color);
    const hx = w / 2, hy = h / 2, hz = d / 2, cy = y + hy;
    for (let f = 0; f < 6; f++) {
      if (skip & (1 << f)) continue;
      const F = FACES[f], base = this.count;
      for (const k of F.c) {
        this.p.push(x + k[0] * hx, cy + k[1] * hy, z + k[2] * hz);
        this.n.push(F.n[0], F.n[1], F.n[2]);
        this.c.push(c.r * F.shade, c.g * F.shade, c.b * F.shade);
      }
      this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
      this.count += 4;
    }
    return this;
  }

  get empty() { return this.count === 0; }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** Slightly vary a colour (deterministic from v in 0..1) so repeated props don't look stamped. */
export function vary(hex, v, amount = 0.06) {
  const c = new THREE.Color(hex);
  const k = 1 + (v - 0.5) * 2 * amount;
  return c.multiplyScalar(k);
}

/**
 * Patch a material so everything outside the playable strip (|x| > edge) is shaded darker,
 * the way the edges of the board fade in this genre. Works with instancing.
 */
export function edgeShade(material, edge = 4.5, strength = 0.38) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uEdge = { value: edge };
    shader.uniforms.uEdgeStrength = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vEdgeX;')
      .replace('#include <project_vertex>', `#include <project_vertex>
  vec4 edgeWp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    edgeWp = instanceMatrix * edgeWp;
  #endif
  edgeWp = modelMatrix * edgeWp;
  vEdgeX = edgeWp.x;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vEdgeX;\nuniform float uEdge;\nuniform float uEdgeStrength;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
  gl_FragColor.rgb *= 1.0 - uEdgeStrength * smoothstep(uEdge - 0.04, uEdge + 0.12, abs(vEdgeX));`);
  };
  material.customProgramCacheKey = () => 'edge' + edge + '_' + strength;
  return material;
}
```

#### `src/render/models.js`
```js
// Voxel models. Each returns a cached BufferGeometry with vertex colours (one draw call per object).
// Vehicles point along +x; the lane view rotates them for traffic going the other way.
import { VoxelBuilder, NO_BOTTOM, vary, col } from './voxel.js';

export const PAL = {
  grassA: 0x95d86a, grassB: 0x8bce62, grassEdge: 0x6fae4c, dirt: 0x8a6a46,
  road: 0x5b606c, roadEdge: 0x4a4e58, line: 0xf1f1ea,
  water: 0x56c3ee, waterDeep: 0x45afe0,
  gravel: 0x8d857b, sleeper: 0x6e4c36, rail: 0xc3c9d1,
  trunk: 0x7b5434, leaf: [0x4caf50, 0x5cbf4f, 0x3f9f4a, 0x69c35a], leafTop: 0x7fd36a,
  rock: 0xa3a8ad, rockTop: 0xbfc3c7, bush: 0x3e9a48, stump: 0x8a5d3a, stumpTop: 0xd2a979,
  flowers: [0xff6b8b, 0xffd166, 0xffffff, 0xb388ff],
  log: 0x8b5a3a, logDark: 0x6f4429, logEnd: 0xd1a676,
  pad: 0x4fb34f, padDark: 0x3f9a40,
  cars: [0xe8475f, 0xffb52e, 0x3fa7d6, 0x2ec4b6, 0xf2856d, 0x9f6ad4], // teal, not green: reads apart from grass (Gemini F7)
  trucks: [0xe8475f, 0x3fa7d6, 0xffb52e, 0x50b383],
  cargo: [0xf4f1ea, 0xf6a04d, 0xe9e2d0, 0x7fc8f8],
  glass: 0x2d3d5c, tire: 0x26262b, hub: 0x9aa0a6, head: 0xfff3b0, tail: 0xff4d4d,
  trainRed: 0xd7263d, trainDark: 0x2b2d42, trainCream: 0xf4efe1, trainBlue: 0x3e92cc,
  corn: 0xffcf33, cornDark: 0xf2a922, husk: 0x7ccf5b,
  white: 0xf7f4ee, orange: 0xf5a623, red: 0xe8424b,
  eagle: 0x5b3a26, eagleDark: 0x432a1b, eagleHead: 0xf6f3ea, beakYellow: 0xffc53d,
};

const cache = new Map();
const cached = (key, fn) => {
  if (!cache.has(key)) cache.set(key, fn());
  return cache.get(key);
};

function wheels(b, len, width, r = 0.15) {
  const xs = len > 2 ? [len / 2 - 0.4, -len / 2 + 0.45, -len / 2 + 0.85] : [len / 2 - 0.36, -len / 2 + 0.36];
  for (const x of xs) for (const s of [-1, 1]) {
    b.box(r * 2, r * 2, 0.12, x, 0, s * (width / 2 - 0.02), PAL.tire, NO_BOTTOM);
    b.box(r * 0.9, r * 0.9, 0.02, x, r * 0.55, s * (width / 2 + 0.05), PAL.hub);
  }
}

export const carGeo = (ci) => cached('car' + ci, () => {
  const b = new VoxelBuilder();
  const body = col(PAL.cars[ci % PAL.cars.length]);
  const L = 1.45, W = 0.8;
  b.box(L, 0.3, W, 0, 0.14, 0, body, NO_BOTTOM);
  b.box(L - 0.06, 0.06, W - 0.08, 0, 0.1, 0, col(PAL.tire));             // shadow line under the body
  b.box(0.82, 0.2, W - 0.06, -0.08, 0.44, 0, col(PAL.glass));            // windows
  b.box(0.78, 0.08, W - 0.12, -0.08, 0.64, 0, body.clone().multiplyScalar(1.08)); // roof
  b.box(0.12, 0.2, W - 0.1, -0.08, 0.44, 0, body);                       // pillar between windows
  b.box(0.04, 0.09, 0.16, L / 2, 0.28, W / 2 - 0.16, PAL.head);
  b.box(0.04, 0.09, 0.16, L / 2, 0.28, -W / 2 + 0.16, PAL.head);
  b.box(0.04, 0.08, 0.14, -L / 2, 0.28, W / 2 - 0.16, PAL.tail);
  b.box(0.04, 0.08, 0.14, -L / 2, 0.28, -W / 2 + 0.16, PAL.tail);
  wheels(b, L, W);
  return b.build();
});

export const vanGeo = (ci) => cached('van' + ci, () => {
  const b = new VoxelBuilder();
  const body = col(PAL.cars[(ci + 2) % PAL.cars.length]);
  const L = 1.75, W = 0.82;
  b.box(L, 0.62, W, 0, 0.14, 0, body, NO_BOTTOM);
  b.box(0.3, 0.22, W + 0.02, L / 2 - 0.2, 0.46, 0, PAL.glass);
  b.box(L - 0.5, 0.06, W + 0.02, -0.2, 0.5, 0, col(0xffffff));            // side stripe
  b.box(0.04, 0.1, 0.16, L / 2, 0.24, W / 2 - 0.16, PAL.head);
  b.box(0.04, 0.1, 0.16, L / 2, 0.24, -W / 2 + 0.16, PAL.head);
  b.box(0.04, 0.1, 0.14, -L / 2, 0.24, W / 2 - 0.16, PAL.tail);
  b.box(0.04, 0.1, 0.14, -L / 2, 0.24, -W / 2 + 0.16, PAL.tail);
  wheels(b, L, W);
  return b.build();
});

export const truckGeo = (ci) => cached('truck' + ci, () => {
  const b = new VoxelBuilder();
  const cab = col(PAL.trucks[ci % PAL.trucks.length]);
  const cargo = col(PAL.cargo[ci % PAL.cargo.length]);
  const L = 2.7, W = 0.86;
  b.box(0.78, 0.66, W, L / 2 - 0.39, 0.16, 0, cab, NO_BOTTOM);
  b.box(0.06, 0.22, W - 0.1, L / 2, 0.5, 0, PAL.glass);
  b.box(0.5, 0.2, W + 0.02, L / 2 - 0.4, 0.5, 0, PAL.glass);
  b.box(0.04, 0.1, 0.16, L / 2, 0.22, W / 2 - 0.16, PAL.head);
  b.box(0.04, 0.1, 0.16, L / 2, 0.22, -W / 2 + 0.16, PAL.head);
  b.box(1.84, 0.9, W + 0.04, -L / 2 + 0.92, 0.2, 0, cargo, NO_BOTTOM);
  b.box(1.86, 0.1, W + 0.06, -L / 2 + 0.92, 0.62, 0, cab);               // stripe on the box
  b.box(L - 0.1, 0.1, W - 0.2, 0, 0.1, 0, col(PAL.tire));
  wheels(b, L, W, 0.16);
  return b.build();
});

export const vehicleGeo = (m) => (m.kind === 'truck' ? truckGeo(m.color) : m.kind === 'van' ? vanGeo(m.color) : carGeo(m.color));

export const logGeo = (len) => cached('log' + len, () => {
  const b = new VoxelBuilder();
  b.box(len - 0.06, 0.3, 0.74, 0, 0, 0, PAL.log, NO_BOTTOM);
  for (let x = -len / 2 + 0.45; x < len / 2 - 0.2; x += 0.62) b.box(0.1, 0.302, 0.742, x, 0, 0, PAL.logDark, NO_BOTTOM); // bark bands
  b.box(0.04, 0.24, 0.62, len / 2 - 0.02, 0.03, 0, PAL.logEnd, NO_BOTTOM);
  b.box(0.04, 0.24, 0.62, -len / 2 + 0.02, 0.03, 0, PAL.logEnd, NO_BOTTOM);
  b.box(0.3, 0.08, 0.1, -len / 4, 0.3, -0.12, PAL.logDark, NO_BOTTOM);   // a little stub
  return b.build();
});

export const cornGeo = () => cached('corn', () => {
  const b = new VoxelBuilder();
  b.box(0.2, 0.36, 0.2, 0, 0, 0, PAL.corn);
  for (let y = 0.04; y < 0.34; y += 0.08) for (const s of [-1, 1]) b.box(0.21, 0.03, 0.08, 0, y, s * 0.05, PAL.cornDark);
  b.box(0.06, 0.26, 0.22, -0.12, -0.02, 0, PAL.husk);
  b.box(0.06, 0.22, 0.22, 0.12, -0.02, 0, PAL.husk);
  b.box(0.08, 0.08, 0.08, 0, 0.36, 0, PAL.husk);
  return b.build();
});

/** Static scenery item into a builder at tile (x, z=0), varied by v in 0..1 */
export function addProp(b, kind, x, v, z = 0, tall = false) {
  const jitter = (v - 0.5) * 0.12;
  switch (kind) {
    case 'tree': {
      const h = tall ? 0.7 + v * 1.1 : [0.45, 0.62, 0.8][Math.floor(v * 3) % 3];   // kept short in play so they never hide the chicken
      const leaf = vary(PAL.leaf[Math.floor(v * 7) % PAL.leaf.length], v, 0.05);
      b.box(0.28, 0.3, 0.28, x, 0, z, PAL.trunk, NO_BOTTOM);
      b.box(0.8, h, 0.8, x + jitter * 0.3, 0.3, z, leaf);
      b.box(0.6, 0.1, 0.6, x + jitter * 0.3, 0.3 + h, z, vary(PAL.leafTop, v, 0.05), NO_BOTTOM);
      break;
    }
    case 'rock':
      b.box(0.72, 0.34, 0.62, x + jitter, 0, z, vary(PAL.rock, v), NO_BOTTOM);
      b.box(0.42, 0.16, 0.38, x + jitter - 0.06, 0.34, z - 0.04, PAL.rockTop, NO_BOTTOM);
      break;
    case 'bush':
      b.box(0.7, 0.36, 0.66, x, 0, z, vary(PAL.bush, v), NO_BOTTOM);
      b.box(0.46, 0.16, 0.44, x + jitter, 0.36, z, vary(PAL.leaf[1], v), NO_BOTTOM);
      break;
    case 'stump':
      b.box(0.48, 0.24, 0.48, x, 0, z, PAL.stump, NO_BOTTOM);
      b.box(0.38, 0.02, 0.38, x, 0.24, z, PAL.stumpTop, NO_BOTTOM);
      break;
    case 'flowers': {
      const c = PAL.flowers[Math.floor(v * 13) % PAL.flowers.length];
      for (let k = 0; k < 3; k++) {
        const fx = x + Math.sin(v * 50 + k * 2.1) * 0.3, fz = z + Math.cos(v * 37 + k * 1.7) * 0.3;
        b.box(0.03, 0.1, 0.03, fx, 0, fz, PAL.leaf[2], NO_BOTTOM);
        b.box(0.09, 0.07, 0.09, fx, 0.1, fz, c, NO_BOTTOM);
      }
      break;
    }
    case 'tuft':
      for (let k = 0; k < 3; k++) {
        const fx = x + Math.sin(v * 31 + k * 2.4) * 0.3, fz = z + Math.cos(v * 23 + k * 1.3) * 0.3;
        b.box(0.05, 0.12 + k * 0.03, 0.05, fx, 0, fz, PAL.leaf[k % 3], NO_BOTTOM);
      }
      break;
    default: break;
  }
}

export const signalGeo = () => cached('signal', () => {
  const b = new VoxelBuilder();
  b.box(0.08, 0.95, 0.08, 0, 0, 0, 0x9aa0a6, NO_BOTTOM);
  b.box(0.4, 0.22, 0.1, 0, 0.88, 0, PAL.trainDark);
  b.box(0.5, 0.06, 0.06, 0, 0.62, 0.0, 0xf1f1ea);   // crossbuck
  b.box(0.22, 0.04, 0.04, 0, 0, 0, 0x6e6e6e, NO_BOTTOM);
  return b.build();
});

export const lampGeo = () => cached('lamp', () => new VoxelBuilder().box(0.1, 0.1, 0.04, 0, 0, 0, 0xffffff).build());

export const locoGeo = () => cached('loco', () => {
  const b = new VoxelBuilder();
  const L = 3.3, W = 0.92;
  b.box(L, 0.2, W, 0, 0.05, 0, PAL.trainDark, NO_BOTTOM);
  b.box(L - 0.5, 0.86, W, -0.25, 0.25, 0, PAL.trainRed);
  b.box(0.5, 0.56, W - 0.1, L / 2 - 0.25, 0.25, 0, PAL.trainRed);           // nose
  b.box(0.06, 0.3, W - 0.2, L / 2 - 0.5, 0.75, 0, PAL.glass);               // front windows
  b.box(0.8, 0.26, W + 0.02, L / 2 - 1.0, 0.72, 0, PAL.glass);              // cab side windows
  b.box(L - 0.5, 0.1, W + 0.02, -0.25, 0.4, 0, PAL.trainCream);             // stripe
  b.box(0.06, 0.12, 0.2, L / 2, 0.36, 0.25, PAL.head);
  b.box(0.06, 0.12, 0.2, L / 2, 0.36, -0.25, PAL.head);
  b.box(0.3, 0.14, 0.3, -0.9, 1.11, 0, PAL.trainDark);                      // roof unit
  for (const x of [-1.2, -0.4, 0.5, 1.2]) for (const s of [-1, 1]) b.box(0.32, 0.26, 0.08, x, 0, s * (W / 2), PAL.tire, NO_BOTTOM);
  return b.build();
});

export const carriageGeo = (v) => cached('carriage' + v, () => {
  const b = new VoxelBuilder();
  const L = 3.2, W = 0.9;
  const body = v % 2 ? PAL.trainBlue : PAL.trainCream;
  b.box(L, 0.2, W, 0, 0.05, 0, PAL.trainDark, NO_BOTTOM);
  b.box(L, 0.86, W, 0, 0.25, 0, body);
  for (let x = -L / 2 + 0.45; x < L / 2 - 0.2; x += 0.55) b.box(0.34, 0.24, W + 0.02, x, 0.68, 0, PAL.glass);
  b.box(L, 0.08, W + 0.02, 0, 0.42, 0, v % 2 ? PAL.trainCream : PAL.trainRed);
  b.box(L - 0.2, 0.06, W - 0.2, 0, 1.11, 0, 0xd9d9d9);
  for (const x of [-1.1, -0.6, 0.6, 1.1]) for (const s of [-1, 1]) b.box(0.32, 0.26, 0.08, x, 0, s * (W / 2), PAL.tire, NO_BOTTOM);
  return b.build();
});
```

#### `src/render/chicken.js`
```js
// The hero: a blocky white chicken whose head is a real person's head from a photo, round and sculpted in 3D.
// The body is the classic voxel chicken (a tall white block, little wings, a tail, orange legs). On top sits a
// round head (src/render/head.js) in their skin colour, with ears and their face moulded onto its front; their
// real beanie or hair covers it, made from the same photo. The chicken's beak and wattle sit on the chin. Each
// character (src/characters.js) picks the face and how their hat or hair sits.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PAL } from './models.js';
import { springStep } from './spring.js';
import { VoxelBuilder, NO_BOTTOM } from './voxel.js';
import { roundHead, cover, ringlets } from './head.js';

const HEAD_A = 0.29, HEAD_B = 0.42, HEAD_C = 0.37;   // round head: half width, half height, half depth (a real head is deeper than wide)
const SCALE = 1.1;
export const RELIEF = 0.3;   // how far faces stand out from the round head: share of the measured depth
const BODY_W = 0.56, BODY_H = 0.6, BODY_D = 0.52, BODY_Z = -0.05;
const LEG_H = 0.15;
const HEAD_Y = LEG_H + BODY_H - 0.1;   // the bottom of the round head, tucked into the body
const HEAD_Z = 0.04;
const WHITE = 0xfbf9f4, LEG = 0xe0632e, WATTLE = 0xd8452c;
const YAW = { f: 0, b: Math.PI, l: -Math.PI / 2, r: Math.PI / 2 };

const lambert = (opts) => new THREE.MeshLambertMaterial(opts);
const boxMesh = (w, h, d, mat, x, y, z) => {   // bottom-centre at (x, y, z)
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  return m;
};
const angleDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** sRGB [r, g, b] in 0..1 (from face_meta.json) -> THREE.Color / CSS colour. */
const srgb = (c) => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
const css = (c) => `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`;

/** A few stray strands standing up from the crown, like the real cowlick in the photo. */
function cowlick(color, top) {
  const parts = [];
  for (const [x, z, h, lean, curl] of [[-0.05, -0.02, 0.2, -0.5, 0.6], [-0.01, -0.06, 0.24, -0.25, -0.5], [0.04, -0.03, 0.17, 0.35, 0.7],
    [0.0, 0.02, 0.14, 0.1, -0.8], [-0.08, -0.08, 0.13, -0.8, 0.4]]) {
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push(new THREE.Vector3(x + Math.sin(lean) * h * t + curl * 0.05 * t * t, top - 0.03 + Math.cos(lean) * h * t - 0.05 * t * t, z - 0.06 * t + curl * 0.03 * t * t));
    }
    parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.009, 4, false));
  }
  const m = new THREE.Mesh(mergeGeometries(parts), lambert({ color, emissive: color, emissiveIntensity: 0.2 }));
  m.castShadow = true;
  return m;
}

/** A yarn pom-pom: a dense ball of short strands in two colours, fluffed out in every direction. */
function pomPom(r, colors, seed = 3) {
  let x = seed;
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
  const parts = [], strand = new THREE.CylinderGeometry(0.012, 0.02, 1, 5, 1);
  strand.translate(0, 0.5, 0);
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), q = new THREE.Quaternion();
  const n = 260;
  for (let i = 0; i < n; i++) {
    const yy = 1 - (2 * (i + 0.5)) / n, rr = Math.sqrt(1 - yy * yy), ph = i * 2.39996 + rnd() * 0.5;
    dir.set(Math.cos(ph) * rr + (rnd() - 0.5) * 0.25, yy + (rnd() - 0.5) * 0.25, Math.sin(ph) * rr + (rnd() - 0.5) * 0.25).normalize();
    const g = strand.clone();
    g.scale(1, r * (0.42 + rnd() * 0.3), 1);
    q.setFromUnitVectors(up, dir);
    g.applyQuaternion(q);
    g.translate(dir.x * r * 0.5, dir.y * r * 0.5, dir.z * r * 0.5);
    const col = new THREE.Color(colors[rnd() < 0.5 ? 0 : 1]).multiplyScalar(0.85 + rnd() * 0.15);
    const arr = new Float32Array(g.attributes.position.count * 3);
    for (let k = 0; k < arr.length; k += 3) { arr[k] = col.r; arr[k + 1] = col.g; arr[k + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    g.deleteAttribute('uv'); g.deleteAttribute('normal');
    parts.push(g);
  }
  const core = new THREE.IcosahedronGeometry(r * 0.85, 2);
  const cc = new THREE.Color(colors[1]).multiplyScalar(0.75), ca = new Float32Array(core.attributes.position.count * 3);
  for (let k = 0; k < ca.length; k += 3) { ca[k] = cc.r; ca[k + 1] = cc.g; ca[k + 2] = cc.b; }
  core.setAttribute('color', new THREE.BufferAttribute(ca, 3));
  core.deleteAttribute('uv'); core.deleteAttribute('normal');
  parts.push(core);
  const geo = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  geo.computeVertexNormals();
  return geo;
}
export class Chicken {
  /**
   * char: { id, tex: { cutout, knit (beanie) or hair } (THREE.Textures), meta (face_meta.json),
   *         look: { cover: 'knit' | 'hair', back / side (how far down the head it comes at the back / over the ears),
 *                 cuff (share of the beanie's yarn texture that is cuff), cuffAng (cuff height), slouch, thick, lift,
 *                 mess, flare, hang, curls (ringlets),
 *                 topper: 'pom' | 'cowlick', pomColors } }
   */
  constructor(char) {
    const { tex, meta } = char;
    const look = char.look || {};
    this.charId = char.id;
    this.root = new THREE.Group();       // world position + facing
    this.pose = new THREE.Group();       // squash & stretch, death poses
    this.root.add(this.pose);

    const white = lambert({ color: WHITE });
    const orange = lambert({ color: PAL.orange });
    const red = lambert({ color: PAL.red });
    const legMat = lambert({ color: LEG });
    const vc = lambert({ vertexColors: true });   // merged detail meshes
    this.mats = { white, orange, red };

    // legs + flat three-toed feet
    this.legs = [];
    for (const s of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(s * 0.13, LEG_H, BODY_Z + 0.04);
      leg.add(boxMesh(0.07, LEG_H, 0.07, legMat, 0, -LEG_H, 0));
      const foot = new VoxelBuilder();
      foot.box(0.16, 0.04, 0.1, 0, 0, 0.06, LEG, NO_BOTTOM);
      for (const dx of [-0.05, 0.05]) foot.box(0.05, 0.04, 0.06, dx, 0, 0.14, LEG, NO_BOTTOM);
      foot.box(0.06, 0.035, 0.06, 0, 0, -0.04, LEG, NO_BOTTOM);
      const fm = new THREE.Mesh(foot.build(), vc);
      fm.position.y = -LEG_H;
      leg.add(fm);
      this.pose.add(leg);
      this.legs.push(leg);
    }
    // body: one tall white block
    this.body = boxMesh(BODY_W, BODY_H, BODY_D, white, 0, LEG_H, BODY_Z);
    this.pose.add(this.body);
    // tail: two stepped blocks at the back
    const back = BODY_Z - BODY_D / 2;
    this.pose.add(boxMesh(0.36, 0.2, 0.1, white, 0, LEG_H + BODY_H - 0.3, back - 0.04));
    this.pose.add(boxMesh(0.22, 0.14, 0.09, white, 0, LEG_H + BODY_H - 0.14, back - 0.08));
    // wings: small blocks on each side that flap on a hop
    this.wings = [];
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * (BODY_W / 2), LEG_H + BODY_H - 0.14, BODY_Z - 0.02);
      pivot.add(boxMesh(0.08, 0.22, 0.32, white, s * 0.04, -0.22, 0));
      this.pose.add(pivot);
      this.wings.push({ pivot, s });
    }

    // head: round, in their own skin colour, with their face moulded onto its front
    for (const t of Object.values(tex)) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }
    const knit = look.cover === 'knit', hair = look.cover === 'hair';
    const skin = meta && meta.skin ? meta.skin : [0.82, 0.66, 0.58];
    const pal = meta && meta.palette ? meta.palette : [[0.2, 0.15, 0.1], [0.35, 0.25, 0.18], [0.55, 0.42, 0.3]];
    const A = HEAD_A, B = HEAD_B, Cc = HEAD_C;
    const lum = 0.3 * skin[0] + 0.59 * skin[1] + 0.11 * skin[2];
    const glow = 0.24 + 0.35 * Math.max(0, 0.55 - lum);   // darker photos get a little more light on the face
    let under = null;   // under the hair the scalp is hair-coloured, so gaps between strands don't show skin
    if (hair && typeof document !== 'undefined') {
      under = document.createElement('canvas');
      under.width = under.height = 4;
      const g = under.getContext('2d');
      g.fillStyle = css(pal[0]); g.fillRect(0, 0, 4, 4);
    }
    const backFrac = look.back || 0.56;
    const H = roundHead({ a: A, b: B, c: Cc, cutout: tex.cutout, depth: meta && meta.depth, relief: RELIEF, emissive: glow,
      featherColor: css(skin), baseEmissive: glow, capImg: under, capFrac: hair ? (look.side || backFrac) - 0.06 : 0 });
    this.head = new THREE.Group();
    this.head.position.set(0, HEAD_Y, HEAD_Z);
    H.group.position.y = B;
    this.head.add(H.group);
    this.faceMat = H.faceMat;
    this.face = H.face;
    // ears, halfway between the eyes and the nose (a beanie is pulled down over them; long hair hides them)
    if (!look.curls && !knit && meta && meta.eyeL) {
      const v = (meta.eyeL[1] + meta.nose[1]) / 2;
      const earMat = lambert({ color: srgb(skin).multiplyScalar(0.93), emissive: srgb(skin), emissiveIntensity: glow * 0.85 });
      for (const sgn of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), earMat);
        ear.scale.set(0.032, 0.08, 0.056);
        ear.position.set(sgn * (A - 0.006), B + (0.5 - v) * 2 * B, -0.03);
        ear.rotation.y = sgn * 0.35;
        this.head.add(ear);
      }
    }
    let top = 2 * B;
    const edge = meta && meta.cover && meta.cover.edge;
    if (knit || hair) {   // their real beanie or hair, made from the photo, meeting the forehead where the real one does
      const C = cover({ style: knit ? 'knit' : 'hair', a: A, b: B, c: Cc, edge, tex: knit ? tex.knit : tex.hair, cutout: tex.cutout, emissive: glow,
        cuff: look.cuff || 0.34, cuffAng: look.cuffAng || 0.48, backFrac, sideFrac: look.side || null, slouch: look.slouch || 0,
        thick: look.thick || (knit ? 0.014 : 0.02), lift: look.lift ?? 0.04, mess: look.mess || 0, flare: look.flare || 0, hang: look.hang || 0 });
      C.group.position.y = B;
      this.head.add(C.group);
      this.hat = C.mesh;
      top = B + C.crownY;
    }
    if (look.curls) {   // long curly hair: ringlets falling past the shoulders
      const r = ringlets({ a: A, b: B, c: Cc, colors: pal.map((c) => srgb(c)), standOff: (look.thick || 0.06) + (look.flare || 0) * 0.3, reach: (look.hang || 0.3) + 0.1, glow });
      r.position.y = B;
      this.head.add(r);
      this.curlsMesh = r;
    }
    if (look.topper === 'pom') {
      const pom = new THREE.Mesh(pomPom(0.12, look.pomColors || [0xd9303c, 0xf4f1ec]), vc);
      pom.position.set(0, top + 0.07, -0.03);
      pom.castShadow = true;
      this.head.add(pom);
    } else if (look.topper === 'cowlick') {
      this.head.add(cowlick(srgb(pal[1]), top));
    }
    // beak + wattle: orange and red blocks on the chin of the moulded face
    const chin = meta && meta.chin ? meta.chin : [0.55, 0.9];
    const at = H.surface(chin[0], Math.min(0.97, chin[1] + 0.03));
    this.beak = boxMesh(0.17, 0.09, 0.15, orange, at.x, at.y + B - 0.05, at.z + 0.03);
    this.head.add(this.beak);
    this.head.add(boxMesh(0.1, 0.13, 0.07, lambert({ color: WATTLE }), at.x, at.y + B - 0.17, at.z + 0.02));
    this.pose.add(this.head);

    // only the big volumes cast shadows; small details are too small to matter (Gemini review F4)
    const major = new Set([this.body, H.base, ...this.wings.map((w) => w.pivot.children[0]), ...this.legs.map((l) => l.children[0])]);
    if (this.curlsMesh) major.add(this.curlsMesh);
    if (this.hat) major.add(this.hat);
    this.root.traverse((o) => { if (o.isMesh) { o.castShadow = major.has(o); o.receiveShadow = false; } });
    this.root.scale.setScalar(SCALE);

    this.yaw = 0;
    this.headYaw = 0;
    this.sq = { v: 1, vel: 0, target: 1 };   // squash spring on Y
    this.lastHopT = -9;
    this.deathT = -1;
    this.flight = null;
  }

  reset() {
    this.yaw = 0; this.headYaw = 0;
    this.sq.v = 1; this.sq.vel = 0; this.sq.target = 1;
    this.deathT = -1; this.flight = null;
    this.root.visible = true;
    this.root.rotation.set(0, 0, 0);
    this.pose.rotation.set(0, 0, 0);
    this.pose.scale.set(1, 1, 1);
    this.pose.position.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
  }

  press() { this.sq.target = 0.82; }
  release() { this.sq.target = 1; }
  kick(v) { this.sq.vel += v; }

  /**
   * view: { x, y, z, hopK (0..1 or 1 when grounded), hopping, face, idleFor, bumpK, now, dt, title }
   */
  update(view) {
    const { dt } = view;
    // squash spring
    const s = this.sq;
    springStep(s, s.target, 380, 18, dt, 0.55, 1.45);

    this.root.position.set(view.x, view.y, view.z);

    // facing: turn toward the move; after a moment of standing still, turn back to look at the player
    let target = YAW[view.face] ?? 0;
    if (!view.hopping && view.idleFor > 0.55) target = 0;
    const turnRate = view.hopping ? 26 : 9;
    this.yaw += angleDiff(this.yaw, target) * (1 - Math.exp(-turnRate * dt));   // same feel at 30, 60 or 120 fps
    this.root.rotation.y = this.yaw;

    // the head leads the body when looking back at the camera
    const headTarget = !view.hopping && view.idleFor > 0.3 ? angleDiff(this.yaw, 0) : 0;
    this.headYaw += (headTarget - this.headYaw) * (1 - Math.exp(-14 * dt));
    this.head.rotation.y = this.headYaw;

    // squash & stretch + hop pose
    const sy = s.v * (view.hopping ? 1 + Math.sin(view.hopK * Math.PI) * 0.12 : 1);
    const sxz = 1 / Math.sqrt(Math.max(0.5, sy));
    this.pose.scale.set(sxz, sy, sxz);
    const flap = view.hopping ? Math.sin(view.hopK * Math.PI) : 0;
    for (const w of this.wings) w.pivot.rotation.z = w.s * (0.1 + flap * 1.1 + (view.title ? Math.max(0, Math.sin(view.now * 9)) * 0.15 * (Math.sin(view.now * 0.7) > 0.6 ? 1 : 0) : 0));
    for (let i = 0; i < 2; i++) this.legs[i].rotation.x = view.hopping ? (i ? 1 : -1) * Math.sin(view.hopK * Math.PI) * 0.4 : 0;
    // idle life: breathing, a little head bob and the odd curious tilt
    const idle = view.hopping ? 0 : 1;
    this.head.position.y = HEAD_Y + idle * Math.sin(view.now * 2.4) * 0.008;
    this.head.rotation.z = idle * Math.sin(view.now * 0.9) * 0.05 * (Math.sin(view.now * 0.31) > 0.4 ? 1 : 0.2);
    this.head.rotation.x = view.hopping ? -0.08 * flap : -0.04;
    // bump: lean into the obstacle and pop back
    this.pose.rotation.x = view.bumpK > 0 ? Math.sin(view.bumpK * Math.PI) * 0.25 : view.hopping ? Math.sin(view.hopK * Math.PI) * 0.16 : 0;
    this.pose.position.y = view.bumpK > 0 ? Math.sin(view.bumpK * Math.PI) * 0.12 : 0;
  }

  /** Death poses. kind: car | train | splash | swept | eagle; k = seconds since death */
  updateDeath(death, k, dt, baseY) {
    const p = this.pose;
    this.head.rotation.set(0, 0, 0);
    if (death.kind === 'car') {
      // pancake, face up, so you can still see who it was
      this.root.rotation.y = 0;
      const e = Math.min(1, k / 0.08);
      p.rotation.x = -Math.PI / 2 * e;
      p.scale.set(1.25, 1.25, 1 - 0.86 * e);
      p.position.set(0, 0.03, 0.04 * e);
      this.root.position.y = baseY;
    } else if (death.kind === 'train') {
      if (!this.flight) this.flight = { vx: death.dir * 16, vy: 7, vz: -1.5, spin: 14 };
      const f = this.flight;
      f.vy -= 22 * dt;
      this.root.position.x += f.vx * dt;
      this.root.position.y += f.vy * dt;
      this.root.position.z += f.vz * dt;
      p.rotation.z += f.spin * dt * -death.dir;
      p.rotation.x += f.spin * 0.6 * dt;
      if (k > 2) this.root.visible = false;
    } else if (death.kind === 'splash' || death.kind === 'swept') {
      const e = Math.min(1, k / 0.6);
      this.root.position.y = baseY - 0.15 - e * e * 1.0;
      p.rotation.z = Math.sin(k * 18) * 0.25 * (1 - e);
      p.rotation.x = -0.4 * e;
      if (k > 0.9) this.root.visible = false;
    } else if (death.kind === 'eagle') {
      // pinned under the dog (the chaser): squashed, face still peeking out toward the camera
      const e = Math.min(1, k / 0.08);
      p.scale.set(1 + 0.12 * e, 1 - 0.3 * e, 1 + 0.12 * e);
      p.rotation.x = -0.32 * e;                 // knocked back: the face tips up toward the camera
      p.rotation.z = Math.sin(k * 14) * 0.06;
      this.root.rotation.y = 0;
    }
  }
}
```

#### `src/render/head.js`
```js
// Round 3D heads, as real as we can make them from one photo. A smooth egg-shaped head in the person's own skin
// colour, with their face cut-out moulded onto its front: it follows the curve of the head plus the photo's own
// depth (nose, brow, cheeks), and fades out softly where the head turns away. Over it goes what covers their
// head in the photo: a knitted beanie (cover, style 'knit') or their hair (cover, style 'hair'; plus ringlets
// for curls), both made from the photo and meeting the forehead exactly where the real ones do.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { decodeDepth, sampleDepth } from './relief.js';

const lambert = (o) => new THREE.MeshLambertMaterial(o);

/** Polar angle (0 at the crown) of the line `frac` of the head's height down from the top. */
export const capAngle = (frac) => Math.acos(1 - 2 * Math.min(Math.max(frac, 0), 1));

/** Point on an ellipsoid's front surface (or 0 outside its outline). x, y relative to the head's centre. */
export function frontZ(a, b, c, x, y) {
  const r2 = (x / a) ** 2 + (y / b) ** 2;
  return r2 < 1 ? c * Math.sqrt(1 - r2) : 0;
}

/** Equirectangular wrap: the cap (hair colour / fur image) down to `capFrac`, their skin (or white) below. */
function wrapTexture(capImg, capFrac, featherColor = '#fbf9f4') {
  if (typeof document === 'undefined') return null;   // unit tests (no canvas): plain material
  const W = 512, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = featherColor; g.fillRect(0, 0, W, H);
  if (capImg && capFrac > 0) {
    const edge = (capAngle(capFrac) / Math.PI) * H;
    g.save();
    g.beginPath(); g.moveTo(0, 0);
    for (let x = 0; x <= W; x += 8) g.lineTo(x, edge + Math.sin(x * 0.09) * 4 + Math.sin(x * 0.023) * 3);
    g.lineTo(W, 0); g.closePath(); g.clip();
    for (let x = 0; x < W; x += 128) for (let y = 0; y < edge + 12; y += 128) g.drawImage(capImg, x, y, 128, 128);
    g.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * opts: { a, b, c (semi-axes: half width, half height, half depth), cutout (face texture with alpha),
 *         depth (from *_face_meta.json), relief (share of measured depth), capImg, capFrac, emissive,
 *         featherColor (CSS colour of the rest of the head: their skin), baseEmissive }
 * Returns { group, face, surface(u, v) -> point on the moulded face in head coordinates }.
 * The group's origin is the centre of the head.
 */
export function roundHead({ a, b, c, cutout, depth, relief = 0.3, capImg, capFrac = 0, emissive = 0.14, featherColor, baseEmissive = 0 }) {
  const group = new THREE.Group();
  const skull = new THREE.SphereGeometry(1, 48, 32);
  skull.scale(a, b, c);
  const wrap = wrapTexture(capImg, capFrac, featherColor);
  const base = new THREE.Mesh(skull, lambert({ map: wrap, emissive: baseEmissive ? 0xffffff : 0, emissiveMap: baseEmissive ? wrap : null, emissiveIntensity: baseEmissive }));
  base.castShadow = true;
  group.add(base);

  const D = depth && depth.data ? decodeDepth(depth) : null;
  const gw = D ? D.w : 40, gh = D ? D.h : 48;
  const plane = new THREE.PlaneGeometry(2 * a, 2 * b, gw - 1, gh - 1);   // rows from the top, like the depth map
  const pos = plane.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = frontZ(a, b, c, pos.getX(i), pos.getY(i));
    pos.setZ(i, z + (D ? D.a[i] * 2 * b * relief : 0) + 0.004);
  }
  plane.computeVertexNormals();
  const faceMat = lambert({
    map: cutout || null, transparent: true, alphaTest: 0.02, emissive: 0xffffff, emissiveMap: cutout || null, emissiveIntensity: emissive,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const face = new THREE.Mesh(plane, faceMat);
  face.renderOrder = 1;
  group.add(face);

  const surface = (u, v) => {
    const x = (u - 0.5) * 2 * a, y = (0.5 - v) * 2 * b;
    return new THREE.Vector3(x, y, frontZ(a, b, c, x, y) + (D ? sampleDepth(D, u, v) * 2 * b * relief : 0));
  };
  return { group, base, face, faceMat, surface };
}

let stitchBump = null;
/** Knit stitch relief (columns of V-shaped stitches), 8 x 8 stitches per tile, for a bump map. */
function stitchTexture() {
  if (stitchBump || typeof document === 'undefined') return stitchBump;
  const N = 64, st = 8, cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d'), img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const d = Math.abs((x % st + 0.5) / st - 0.5);              // 0 between a stitch's two legs, 0.5 between columns
      const gy = ((y + d * st) % st) / st;                        // legs lean in: a V
      const h = Math.sin(Math.PI * 2 * d) * (0.72 + 0.28 * Math.sin(Math.PI * gy));
      const i = (y * N + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(40 + 215 * Math.max(0, h));
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  stitchBump = new THREE.CanvasTexture(cv);
  stitchBump.wrapS = stitchBump.wrapT = THREE.RepeatWrapping;
  stitchBump.repeat.set(8, 4);   // 64 x 32 stitches round the hat, matching the knit texture's stitch grid
  return stitchBump;
}

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/**
 * What covers the head, shaped round it (the head's centre is the origin). style 'knit', a real beanie:
 *  - a soft dome a little taller than the head, slouching back if asked;
 *  - pulled down the way people really wear one: to the brow in front, over the ears (bulging a little where
 *    they are) and down to the nape at the back, hugging the head;
 *  - a folded cuff of even height all the way round (cuffAng, as an angle down the head), with a ledge where it
 *    turns up and a rounded lower edge resting on the head; cuff: the share of the yarn texture that is cuff;
 *  - knit stitch bumps.
 * style 'hair': a layer of hair with some volume (mess: clumps; flare: fuller toward the ends at the sides and
 * back) whose lower edge is cut into strand tips by its texture's alpha, and which can be cut higher over the
 * ears (sideFrac), or fall past the head round the sides and back as long hair (hang: how far). Either way its lower edge follows where the real hat / hair meets the forehead across the
 * face (edge: v down the face texture at evenly spaced u, from tools/make_face.py), and sits backFrac of the
 * head's height down round the back. tex: the photo's yarn (crown to brim) or hair. The front also shows the
 * photo's own hat / hair (cutout), fading into the 3D one toward the sides, so a logo, a pattern or a fringe
 * stays exactly where it really is.
 * Returns { group, mesh, crownY, edgeTheta(phi) }.
 */
export function cover({ style = 'knit', a, b, c, edge = null, backFrac = 0.56, sideFrac = null, cuff = 0.34, cuffAng = 0.48,
  thick = 0.014, cuffThick = 0.044, earBulge = 0.014, lift = 0.05, slouch = 0, mess = 0, flare = 0, hang = 0, tex = null,
  cutout = null, emissive = 0.24 }) {
  const hair = style === 'hair';
  if (hair) cuff = 0;
  const thetaBack = (phi) => {
    if (sideFrac === null) return capAngle(backFrac);
    const w = Math.exp(-(((Math.abs(phi) - 1.66) / 0.5) ** 2));    // cut up over and round the ears
    return capAngle(backFrac + (sideFrac - backFrac) * w);
  };
  const E = (u) => {   // the photo's hairline / brim at u (a little low, so none of the photo's hat peeks out under the 3D one)
    const t = Math.min(0.85, Math.max(0.15, u)) * (edge.length - 1), i = Math.min(edge.length - 2, Math.floor(t));
    return edge[i] + (edge[i + 1] - edge[i]) * (t - i) + 0.008;
  };
  const edgeTheta = (phi) => {
    if (!edge) return thetaBack(phi);
    let lo = 0.3, hi = 2.3;
    for (let k = 0; k < 32; k++) {
      const th = (lo + hi) / 2;
      if (0.5 - 0.5 * Math.cos(th) < E(0.5 + 0.5 * Math.sin(th) * Math.sin(phi))) lo = th; else hi = th;
    }
    const w = 1 - smooth(0.6, 1.25, Math.abs(phi));
    return thetaBack(phi) + ((lo + hi) / 2 - thetaBack(phi)) * w;
  };
  const T = (s, phi, round = 1, sc = 1 - cuff) => {   // how far the knit / hair stands off the head
    let t;
    if (hair) {
      const end = Math.min(1, (1 - s) / 0.08), sides = 1 - Math.max(0, Math.cos(phi));
      t = (thick + flare * s * s * sides) * (1 - round + round * Math.sqrt(1 - (1 - end) ** 2));
      t += mess * (0.6 * Math.sin(7 * phi + 4 * s) + 0.4 * Math.sin(13 * phi - 7 * s + 1)) * smooth(0, 0.3, s) * (0.5 + 0.5 * end);
    } else if (s < sc - 0.004) t = thick;
    else if (s < sc + 0.02) t = thick + (cuffThick * 0.82 - thick) * Math.sin(((s - sc + 0.004) / 0.024) * Math.PI / 2);   // the fold
    else {
      const w = (s - sc) / (1 - sc), end = Math.min(1, (1 - s) / 0.05);
      t = cuffThick * (0.9 + 0.1 * Math.sin(Math.PI * w)) * Math.sqrt(1 - (1 - end) ** 2);
    }
    if (!hair) t += earBulge * Math.exp(-(((Math.abs(phi) - 1.62) / 0.3) ** 2)) * smooth(sc - 0.15, sc + 0.05, s) * smooth(1, 0.9, s);
    t += lift * Math.max(0, 1 - s / 0.45) ** 2;                              // a little room at the crown
    t += 0.005 * Math.sin(6 * phi + 9 * s) * Math.sin(Math.PI * s);          // soft fabric unevenness
    return Math.max(0.006, t);
  };
  // rows from the crown (r = 0) to the brim / the ends of the hair (r = 1), packed tighter at the fold and the
  // rounded lower edge. Long hair: the first rH of the rows cover the head (s = r / rH), the rest hang below it.
  // A beanie's rows: the first rF of them run from the crown to the fold, the rest down the cuff, so the yarn
  // texture's cuff lands on the cuff whatever its height down the head at that point.
  const rH = hang > 0 ? 0.72 : 1, rF = 1 - cuff;
  const S = new Set();
  for (let i = 0; i <= 40; i++) S.add(+(i / 40).toFixed(4));
  for (const x of hair ? [0.95, 0.97, 0.985, 0.995] : [rF - 0.004, rF + 0.002, rF + 0.008, rF + 0.014, rF + 0.02, 0.97, 0.985, 0.995]) S.add(+(x * rH).toFixed(4));
  S.add(rH);
  if (hang > 0) for (let i = 1; i <= 14; i++) S.add(+(rH + (1 - rH) * (i / 14)).toFixed(4));
  const rows = [...S].sort((p, q) => p - q);
  const NP = 96;
  const pos = [], uv = [], photoUv = [], alpha = [], idx = [];
  const n = new THREE.Vector3(), out = new THREE.Vector3();
  const headPoint = (s, phi, te, round, target, sc) => {
    const th = Math.max(1e-3, s * te);
    const x0 = a * Math.sin(th) * Math.sin(phi), y0 = b * Math.cos(th), z0 = c * Math.sin(th) * Math.cos(phi);
    n.set(x0 / (a * a), y0 / (b * b), z0 / (c * c)).normalize();
    const k = Math.max(0, 1 - s / 0.6) ** 2, t = T(Math.min(1, s), phi, round, sc);
    target.set(x0 + n.x * t, y0 + n.y * t - slouch * 0.3 * k, z0 + n.z * t - slouch * k);
    return target;
  };
  const p = new THREE.Vector3();
  for (let j = 0; j <= NP; j++) {
    const phi = -Math.PI + (j / NP) * Math.PI * 2;
    const te = edgeTheta(phi);
    const h = hang * smooth(0.5, 1.45, Math.abs(phi));      // long hair falls at the sides and back, not over the face
    const round = 1 - smooth(0.02, 0.12, h);                // where it falls, it doesn't tuck in at the head's edge
    const sc = hair ? 1 : Math.min(0.85, Math.max(0.3, 1 - cuffAng / te));   // where this column's cuff turns up
    let endPoint = null;
    for (const r of rows) {
      if (r <= rH + 1e-6) {
        const u = r / rH, s = hair ? u : u < rF ? (u / rF) * sc : sc + ((u - rF) / cuff) * (1 - sc);
        headPoint(s, phi, te, round, p, sc);
        if (r >= rH - 1e-6) endPoint = p.clone();
      } else {
        const q = (r - rH) / (1 - rH);
        out.set(Math.sin(phi), 0, Math.cos(phi));
        p.copy(endPoint).add(new THREE.Vector3(0, -h * q, 0)).addScaledVector(out, (flare * 0.5 * q
          + mess * 0.8 * (0.5 + 0.5 * Math.sin(9 * phi + 6 * q)) * q) * smooth(0.02, 0.12, h));
      }
      pos.push(p.x, p.y, p.z);
      if (hair) {   // hair seen from above: no pinch at the crown, where a wrap round the head would bunch up
        const w = 1 - smooth(0.1, 0.3, r / rH);
        uv.push((j / NP) * (1 - w) + (0.5 + p.x / (2.6 * a)) * w, (1 - r) * (1 - w) + (0.62 - p.z / (2.6 * c) * 0.5) * w);
      } else uv.push(j / NP, 1 - r);
      photoUv.push(0.5 + p.x / (2 * a), 0.5 + p.y / (2 * b));
      alpha.push((1 - smooth(0.45, 0.95, Math.abs(phi))) * smooth(hair ? 0.4 : 0.2, hair ? 0.75 : 0.55, r <= rH ? n.z : 0));
    }
  }
  const R = rows.length;
  for (let j = 0; j < NP; j++) {
    for (let i = 0; i < R - 1; i++) {
      const p = j * R + i, q = (j + 1) * R + i;
      idx.push(p, p + 1, q, q, p + 1, q + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const nm = geo.attributes.normal;
  for (let i = 0; i < R; i++) {   // no visible seam down the back
    const p = i, q = NP * R + i;
    const x = nm.getX(p) + nm.getX(q), y = nm.getY(p) + nm.getY(q), z = nm.getZ(p) + nm.getZ(q), l = Math.hypot(x, y, z) || 1;
    nm.setXYZ(p, x / l, y / l, z / l); nm.setXYZ(q, x / l, y / l, z / l);
  }
  const group = new THREE.Group();
  if (tex) { tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; }
  const mesh = new THREE.Mesh(geo, lambert({
    map: tex, bumpMap: hair ? null : stitchTexture(), bumpScale: 2.2, alphaTest: hair ? 0.5 : 0,
    emissive: tex ? 0xffffff : 0, emissiveMap: tex, emissiveIntensity: emissive * (hair ? 0.9 : 0.7),
  }));
  mesh.castShadow = true;
  group.add(mesh);
  if (cutout) {   // the real hat's front, from the photo, on the knit (only where the hat faces forward)
    const front = new THREE.BufferGeometry();
    const fp = [], fu = [], fc = [], fi = [], keep = new Map();
    const N = new THREE.Vector3();
    const nrm = geo.attributes.normal;
    for (let v = 0; v < pos.length / 3; v++) {
      if (alpha[v] <= 0.001) continue;
      N.fromBufferAttribute(nrm, v);
      keep.set(v, fp.length / 3);
      fp.push(pos[v * 3] + N.x * 0.003, pos[v * 3 + 1] + N.y * 0.003, pos[v * 3 + 2] + N.z * 0.003);
      fu.push(photoUv[v * 2], photoUv[v * 2 + 1]);
      fc.push(1, 1, 1, alpha[v]);
    }
    for (let t = 0; t < idx.length; t += 3) {
      const A = keep.get(idx[t]), B = keep.get(idx[t + 1]), C = keep.get(idx[t + 2]);
      if (A !== undefined && B !== undefined && C !== undefined) fi.push(A, B, C);
    }
    front.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    front.setAttribute('uv', new THREE.Float32BufferAttribute(fu, 2));
    front.setAttribute('color', new THREE.Float32BufferAttribute(fc, 4));
    front.setIndex(fi);
    front.computeVertexNormals();
    const decal = new THREE.Mesh(front, lambert({
      map: cutout, vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.01,
      emissive: 0xffffff, emissiveMap: cutout, emissiveIntensity: emissive,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }));
    decal.renderOrder = 2;
    group.add(decal);
  }
  let crownY = 0;
  for (let i = 1; i < pos.length; i += 3) crownY = Math.max(crownY, pos[i]);
  return { group, mesh, crownY, edgeTheta };
}

/**
 * Long curly hair: spiral ringlets hanging from the hair round the sides and back of the head, falling past the
 * shoulders, plus a few framing the face. colors: hair colours (darkest first). Returns one merged mesh.
 */
export function ringlets({ a, b, c, colors, standOff = 0.07, count = 34, seed = 11, reach = 0.45, glow = 0.24 }) {
  let x = seed;
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
  const parts = [];
  const n = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0), side = new THREE.Vector3(), out = new THREE.Vector3();
  for (let k = 0; k < count; k++) {
    const framing = k < 6;   // the first few hang beside the face
    const sgn = k % 2 ? 1 : -1;
    const phi = framing ? sgn * (1.0 + rnd() * 0.25) : sgn * (1.2 + rnd() * (Math.PI - 1.2));
    const th = framing ? 1.15 + rnd() * 0.3 : 1.35 + rnd() * 0.75;
    const p0 = new THREE.Vector3(a * Math.sin(th) * Math.sin(phi), b * Math.cos(th), c * Math.sin(th) * Math.cos(phi));
    n.set(p0.x / (a * a), 0, p0.z / (c * c)).normalize();   // outward, level
    p0.addScaledVector(n, standOff * (0.6 + 0.4 * rnd()));
    out.copy(n); side.crossVectors(down, out).normalize();
    const L = (framing ? 0.55 : 0.7 + rnd() * 0.35) * reach + (Math.abs(phi) > 2.2 ? 0.05 : 0);
    const turns = L / (0.065 + rnd() * 0.03), rh = 0.02 + rnd() * 0.012, ph0 = rnd() * 6.28, wob = rnd() * 6.28;
    const pts = [];
    for (let i = 0; i <= 40; i++) {   // loose, uneven spirals that open up toward the ends
      const t = i / 40, ang = ph0 + t * turns * Math.PI * 2 + 0.6 * Math.sin(t * 9 + wob), r = rh * (0.7 + 0.6 * t);
      pts.push(p0.clone().addScaledVector(down, L * t).addScaledVector(out, 0.01 + 0.06 * t * t)
        .addScaledVector(side, Math.cos(ang) * r + 0.02 * Math.sin(t * 5 + wob)).addScaledVector(out, Math.sin(ang) * r));
    }
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 72, 0.024 + rnd() * 0.008, 6, false);
    const c0 = new THREE.Color(colors[1]).lerp(new THREE.Color(colors[2] || colors[1]), rnd() * 0.5).multiplyScalar(0.9 + rnd() * 0.2);
    const dark = new THREE.Color(colors[0]);
    const col = new Float32Array(g.attributes.position.count * 3), P = g.attributes.position, tmp = new THREE.Color();
    for (let v = 0; v < P.count; v++) {
      const ring = Math.floor(v / 7) / 72;                                  // 0 at the root, 1 at the tip
      tmp.copy(dark).lerp(c0, Math.min(1, 0.45 + ring * 1.4));
      col[v * 3] = tmp.r; col[v * 3 + 1] = tmp.g; col[v * 3 + 2] = tmp.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    parts.push(g);
  }
  const geo = mergeGeometries(parts);
  const mesh = new THREE.Mesh(geo, lambert({ vertexColors: true, emissive: new THREE.Color(colors[1]), emissiveIntensity: glow }));
  mesh.castShadow = true;
  return mesh;
}
```

#### `src/render/lanes.js`
```js
// One LaneView per visible row: a single merged mesh for ground + scenery, plus meshes for whatever moves.
import * as THREE from 'three';
import * as C from '../sim/config.js';
import { moverX, trainState } from '../sim/world.js';
import { VoxelBuilder, NO_BOTTOM, vary } from './voxel.js';
import { springStep } from './spring.js';
import { PAL, addProp, vehicleGeo, logGeo, cornGeo, signalGeo, lampGeo, locoGeo, carriageGeo } from './models.js';

export const GROUND_HALF = 36;   // ground strips extend this far to the sides
export const TOP = { grass: 0, road: -0.06, rail: -0.04, river: -0.3 };
export const LOG_TOP = -0.1, PAD_TOP = -0.25;

/** Height the chicken stands at on this lane. */
export function standY(lane, onLog, onPad) {
  if (lane.type === 'river') return onLog ? LOG_TOP : onPad ? PAD_TOP : TOP.river;
  return TOP[lane.type];
}

function buildStatic(lane, prev, next) {
  const ground = new VoxelBuilder(), props = new VoxelBuilder();
  const W = GROUND_HALF * 2, odd = lane.row & 1;
  const base = -0.9;
  if (lane.type === 'grass') {
    ground.box(W, 0.78, 1, 0, base, 0, PAL.dirt, NO_BOTTOM);
    ground.box(W, 0.12, 1, 0, -0.12, 0, odd ? PAL.grassA : PAL.grassB, NO_BOTTOM);
    for (const o of lane.decor) addProp(props, o.kind, o.x, o.v, 0, Math.abs(o.x) > C.COL_MAX + 1);
    if (lane.row < C.BACK_LIMIT) ground.box(W, 0.02, 1, 0, 0, 0, PAL.grassEdge, NO_BOTTOM);
  } else if (lane.type === 'road') {
    ground.box(W, 0.84, 1, 0, base, 0, PAL.road, NO_BOTTOM);
    if (next && next.type === 'road') {
      for (let x = -GROUND_HALF + 0.5; x < GROUND_HALF; x += 1.7) ground.box(0.75, 0.012, 0.07, x, TOP.road, 0.5, PAL.line, NO_BOTTOM);
    }
    if (!prev || prev.type !== 'road') ground.box(W, 0.012, 0.05, 0, TOP.road, -0.47, PAL.roadEdge, NO_BOTTOM);
    if (!next || next.type !== 'road') ground.box(W, 0.012, 0.05, 0, TOP.road, 0.47, PAL.roadEdge, NO_BOTTOM);
  } else if (lane.type === 'rail') {
    ground.box(W, 0.86, 1, 0, base, 0, PAL.gravel, NO_BOTTOM);
    for (let x = -GROUND_HALF + 0.3; x < GROUND_HALF; x += 0.6) props.box(0.2, 0.04, 0.84, x, TOP.rail, 0, PAL.sleeper, NO_BOTTOM);
    for (const z of [-0.24, 0.24]) props.box(W, 0.07, 0.07, 0, TOP.rail + 0.02, z, PAL.rail, NO_BOTTOM);
  } else { // river: bed below, water surface is its own animated mesh
    ground.box(W, 0.3, 1, 0, base, 0, PAL.waterDeep, NO_BOTTOM);
    if (lane.pads) {
      for (const x of [...lane.pads, ...(lane.decorPads || [])]) {   // playable + scenery pads
        const v = ((x * 7919 + lane.row * 104729) % 1000) / 1000;
        props.box(0.8, 0.05, 0.8, x, PAD_TOP - 0.05, 0, vary(PAL.pad, v, 0.08), NO_BOTTOM);
        props.box(0.22, 0.052, 0.12, x + 0.22, PAD_TOP - 0.05, 0.25, PAL.padDark, NO_BOTTOM);
        if (v > 0.7) props.box(0.12, 0.08, 0.12, x - 0.2, PAD_TOP, -0.15, 0xff8fb1, NO_BOTTOM);
      }
    }
  }
  return { ground: ground.build(), props: props.empty ? null : props.build() };
}

export class LaneView {
  constructor(lane, prev, next, mats) {
    this.lane = lane;
    this.mats = mats;
    this.group = new THREE.Group();
    this.group.position.z = lane.row;
    const { ground, props } = buildStatic(lane, prev, next);
    this.geos = [ground];
    const g = new THREE.Mesh(ground, mats.world);
    g.receiveShadow = true;
    this.group.add(g);
    if (props) {
      this.geos.push(props);
      const pm = new THREE.Mesh(props, mats.world);
      pm.castShadow = true; pm.receiveShadow = true;
      this.group.add(pm);
    }
    if (lane.type === 'river') {
      const water = new THREE.Mesh(mats.waterGeo, mats.water[lane.speed ? lane.dir : 0]);
      water.position.y = TOP.river;
      water.receiveShadow = true;
      this.group.add(water);
    }
    // movers
    this.movers = lane.movers.map((m) => {
      const mesh = new THREE.Mesh(m.kind === 'log' ? logGeo(m.len) : vehicleGeo(m), mats.world);
      mesh.castShadow = true;
      mesh.receiveShadow = m.kind === 'log';
      mesh.position.y = m.kind === 'log' ? LOG_TOP - 0.3 : TOP.road;
      if (lane.dir < 0) mesh.rotation.y = Math.PI;
      this.group.add(mesh);
      return { m, mesh, sink: 0, sinkV: 0 };
    });
    // trains + crossing signals
    if (lane.type === 'rail') {
      this.train = new THREE.Group();
      const loco = new THREE.Mesh(locoGeo(), mats.world);
      loco.position.x = -1.65;
      loco.castShadow = true;
      this.train.add(loco);
      for (let i = 0; i < lane.train.cars; i++) {
        const c = new THREE.Mesh(carriageGeo(i + lane.row), mats.world);
        c.position.x = -(3.4 + 1.6 + i * 3.3);
        c.castShadow = true;
        this.train.add(c);
      }
      if (lane.dir < 0) this.train.rotation.y = Math.PI;
      this.train.position.y = TOP.rail;
      this.train.visible = false;
      this.group.add(this.train);
      this.lamps = [];
      for (const sx of [C.COL_MAX + 0.62, C.COL_MIN - 0.62]) {   // inside a phone-width view (Gemini F6)
        const s = new THREE.Mesh(signalGeo(), mats.world);
        s.position.set(sx, TOP.rail, -0.42);
        s.castShadow = true;
        this.group.add(s);
        for (const lx of [-0.1, 0.1]) {
          const lamp = new THREE.Mesh(lampGeo(), mats.lampOff);
          lamp.position.set(sx + lx, TOP.rail + 0.95, -0.36);
          this.group.add(lamp);
          this.lamps.push(lamp);
        }
      }
      this.warn = false;
    }
    // corn
    this.coins = lane.coins.map((x) => {
      const mesh = new THREE.Mesh(cornGeo(), mats.world);
      mesh.castShadow = true;
      mesh.position.set(x, standY(lane, false, false) + 0.12, 0);
      this.group.add(mesh);
      return { x, mesh, key: lane.row + ':' + x };
    });
  }

  update(t, game, viewHalf, dt) {
    const lane = this.lane;
    for (let i = 0; i < this.movers.length; i++) {
      const mv = this.movers[i];
      const x = moverX(lane, mv.m, t);
      mv.mesh.position.x = x;
      mv.mesh.visible = Math.abs(x) < viewHalf + mv.m.len;
      if (mv.m.kind === 'log') {
        const ridden = game.p.log && game.p.r === lane.row && game.p.log.i === i && game.state === 'playing';
        if (ridden && !mv.rider) mv.sinkV -= 0.9;        // dips when you land on it
        mv.rider = ridden;
        const sp = { v: mv.sink, vel: mv.sinkV };
        springStep(sp, 0, 140, 9, dt, -1.5, 1.5);
        mv.sink = sp.v; mv.sinkV = sp.vel;
        mv.mesh.position.y = LOG_TOP - 0.3 + mv.sink * 0.06 + Math.sin(t * 2 + i * 1.7 + lane.row) * 0.012;
      }
    }
    if (this.train) {
      const s = trainState(lane, t);
      this.train.visible = s.active;
      if (s.active) this.train.position.x = s.head;
      this.warn = s.warn;
      const blink = s.warn && Math.floor(t * 6) % 2 === 0;
      for (let i = 0; i < this.lamps.length; i++) {
        this.lamps[i].material = s.warn && (i % 2 === 0) === blink ? this.mats.lampOn : this.mats.lampOff;
      }
    }
    for (const c of this.coins) {
      const got = game.collected.has(c.key);
      if (got && c.mesh.visible) c.mesh.visible = false;
      if (!got) {
        c.mesh.rotation.y = t * 2.4 + c.x;
        c.mesh.position.y = standY(lane, false, false) + 0.14 + Math.sin(t * 3 + c.x) * 0.05;
      }
    }
  }

  dispose() {
    for (const g of this.geos) g.dispose();
  }
}
```

#### `src/render/particles.js`
```js
// Pooled voxel particles in a single InstancedMesh: dust puffs, feathers, splashes, sparkles.
import * as THREE from 'three';

const MAX = 320;
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
const zero = new THREE.Matrix4().makeScale(0, 0, 0);

export class Particles {
  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    for (let i = 0; i < MAX; i++) { this.mesh.setMatrixAt(i, zero); this.mesh.setColorAt(i, new THREE.Color(1, 1, 1)); }
    this.list = [];
    this.free = [];
    for (let i = MAX - 1; i >= 0; i--) this.free.push(i);
    this.color = new THREE.Color();
    this.scale = 1;   // lowered on weak devices
  }

  spawn(x, y, z, o) {
    const n = Math.max(1, Math.round((o.n || 1) * this.scale));
    for (let k = 0; k < n; k++) {
      if (!this.free.length) return;
      const i = this.free.pop();
      const a = Math.random() * Math.PI * 2;
      const sp = (o.speed || 1) * (0.5 + Math.random() * 0.7);
      const up = (o.up || 0) * (0.6 + Math.random() * 0.6);
      const part = {
        i, x: x + (Math.random() - 0.5) * (o.spread || 0), y, z: z + (Math.random() - 0.5) * (o.spread || 0),
        vx: Math.cos(a) * sp + (o.vx || 0), vy: up, vz: Math.sin(a) * sp * (o.flatZ ? 0.4 : 1) + (o.vz || 0),
        g: o.gravity ?? 9, drag: o.drag ?? 1.5, life: 0, max: (o.life || 0.6) * (0.7 + Math.random() * 0.6),
        size: (o.size || 0.08) * (0.7 + Math.random() * 0.6), rx: Math.random() * 6, ry: Math.random() * 6,
        spin: (o.spin || 0) * (Math.random() - 0.5), floor: o.floor ?? -10, flutter: o.flutter || 0,
      };
      const cs = o.colors || [0xffffff];
      this.mesh.setColorAt(i, this.color.set(cs[Math.floor(Math.random() * cs.length)]));
      this.list.push(part);
    }
    this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt) {
    for (let k = this.list.length - 1; k >= 0; k--) {
      const P = this.list[k];
      P.life += dt;
      if (P.life >= P.max) {
        this.mesh.setMatrixAt(P.i, zero);
        this.free.push(P.i);
        this.list.splice(k, 1);
        continue;
      }
      const d = Math.exp(-P.drag * dt);
      P.vx *= d; P.vz *= d;
      P.vy -= P.g * dt;
      if (P.flutter) { P.vy = Math.max(P.vy, -P.flutter); P.vx += Math.sin(P.life * 9 + P.rx) * 2 * dt; }
      P.x += P.vx * dt; P.y += P.vy * dt; P.z += P.vz * dt;
      if (P.y < P.floor) { P.y = P.floor; P.vy *= -0.3; P.vx *= 0.6; P.vz *= 0.6; }
      P.rx += P.spin * dt; P.ry += P.spin * 0.7 * dt;
      const k01 = P.life / P.max;
      const sc = P.size * (k01 < 0.15 ? k01 / 0.15 : 1 - Math.pow((k01 - 0.15) / 0.85, 2));
      m4.compose(p.set(P.x, P.y, P.z), q.setFromEuler(e.set(P.rx, P.ry, 0)), s.set(sc, sc, sc));
      this.mesh.setMatrixAt(P.i, m4);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    for (const P of this.list) { this.mesh.setMatrixAt(P.i, zero); this.free.push(P.i); }
    this.list.length = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
```

