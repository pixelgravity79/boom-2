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
1. Face integration (no images this round, for privacy; work from the code): each character's head is a sharp, unlit photo cut-out of their real head (src/render/photo.js), hung from the chin on a blocky white chicken body and turned to face the camera every frame, with a block beak and wattle under the chin (chicken.js). Does a camera-facing photo head on a 3D voxel body read well from this game's camera, and does it hold up while hopping, turning and in the death poses? Give specific changes (size, placement, edge treatment, shading, shadow).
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

**What it is:** an original voxel lane-hopping game for phone and desktop browsers. A chicken has to get across endless procedurally generated grass, roads, rivers and railways. The chicken's head is a real person's head: a sharp cut-out of their photo (hair, hat and all) that always turns to face you, like a photo bobblehead. The beak and wattle sit under the chin.

**Lead developer:** Claude (Claude Code). The code lives in git, which is the single source of truth: repo `pixelgravity79/boom-2`, branch `ccr-436599e2-f8j3sd`, folder `beanie-hop/`.

**Where it runs:**
- Online for anyone at https://beanie-hop-live.stillnylon4.chatgpt.site. The user built this with ChatGPT; it is hosted on chatgpt.site with ChatGPT's race server at `/api/race`. The page is `dist/live.html`.
- On claude.ai: https://claude.ai/artifact/VxvTRtJ4oRTmoPAramvLPV, from `dist/artifact.html`.

ChatGPT's online layer was ported back into this source from the deployed page (its source wasn't shared), so both builds come from the same code. The server is ChatGPT's and is not in this repo. See `collab/LOG.md`.

ChatGPT Work's earlier files for this game could not be recovered: they were not in the repo, Google Drive or the published pages. The project was therefore rebuilt from scratch.

## Done and tested

- **Face pipeline** (`tools/make_face.py`)
  - MediaPipe face landmarks straighten the head: the photo is turned so the line from forehead to chin is upright, which reads as straight even for a head turned to one side.
  - Multiclass segmentation keeps face, glasses and hair or hat, without the background, neck or clothes.
  - Above the eyes, a background remover (rembg ISNet) traces hair and yarn more finely and keeps things like a pom-pom.
  - The photo's hazy filter is colour-graded out.
  - It writes the head cut out at up to 768 px tall (`*head_photo.webp`), where the eyes and chin are (`*face_meta.json`), and a portrait for menus.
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
- **47 simulation tests pass:** `node tests/sim.test.js`. Add `--quick` for a short run. They include the round-1 regressions from ChatGPT and Grok, and the acceptance bar that the bot reaches row 150 on at least 95 of 100 seeds (it reaches 98).
- **Hazard runs are capped:** at most 3, 4, 5 or 7 dangerous rows in a row as the game progresses, with a grass row forced after.

## Playable now

- **3D renderer:** Three.js r170, orthographic camera, shadows, edge-darkened playfield, instanced particles, adaptive quality. About 80 draw calls per frame.
- **Software renderer** (`src/render/soft.js`, ChatGPT's design): devices without WebGL2 still get the full game, drawn with a z-buffered quad rasteriser on a 2D canvas. Photo heads are drawn as images. It keeps shadows and see-through ghosts; the water is plainer.
- **Chicken:** a classic blocky white voxel chicken (a tall body block, side wings, a stepped tail, orange legs and feet, a block beak and wattle). Its head is the person's real photo (see Photo heads).
  - Animation: squash and stretch (a sub-stepped spring that is stable at any frame rate), hop lean, and it turns back to face the player.
  - Death animations: car (pancake, face up), train (launched), water (sinks), eagle (carried off).
- **Controls:** tap, swipe, and keyboard (arrows/WASD/Space). Input is buffered. Keyboard users can Tab between buttons (with a visible focus ring) and press them with Enter or Space.
- **Sound:** synthesized effects and music, including crossing bells and train horns.
- **Screens:** title, HUD, pause, and game over with the portrait. Best score, corn and settings are saved. On a phone held sideways (short, wide screens) the title, menus and game-over card go side by side, so the chicken and every button stay in view. The race countdown sits below your chicken, never over it.
- **Characters:** three characters bought with corn: Beanie, Red Tee and Pom-Pom. They're all white chickens; each one's photo head is what sets them apart. See `src/progress.js` and `src/characters.js`.
- **Secret character:** Curls (from the user's photo) unlocks once every achievement is earned; she can't be bought. Full Flock counts only the shop characters, so there is no circular unlock.
- **Photo heads** (`src/render/photo.js`): each head is the real photo, sharp and unlit, so it looks exactly like them. It sits on top of the body, on the axis the chicken turns round, and faces the camera every frame. So when the chicken turns, the body, wings and tail turn underneath while the face stays put, always visible whichever way it hops. All heads are sized so the eyes are the same distance apart. Heads never tilt in the game. When run over, the photo lies face-up on the road. The dog is blocky like the chickens, in the real dog's charcoal with its white chest, and its head is its photo too. It turns smoothly, and running away from you it shows the back of its head (its photo darkened to its fur colour). (Earlier versions rebuilt the heads in 3D. The user found that looked too low-resolution, so it was replaced; it's in the git history.)
- **Achievements:** 21, each paying a corn bonus, with an in-run banner, a list on the game-over card and an achievements screen. Saves from before this are upgraded automatically.
- **Versus** (`src/versus/`, `src/render/ghosts.js`): competing on different devices.
  - *Challenge codes* work anywhere: a 5-character code (Crockford base32 of a 25-bit seed) names a course, and the deterministic sim gives everyone the same world. An optional `-score` is a score to beat.
  - *Online races* (`server.js`, the online site only) go through ChatGPT's race server by HTTP polling. QUICK RACE matches strangers; rooms have a 5-character code and need no account or invite. The server picks the seed and the start time, and each page's countdown is synced to it. If the connection drops, the game retries with back-off, then says so and carries on as a solo run, or keeps your results if you were already out.
  - *Race rules* (ChatGPT's, for every live race): pause opens a LEAVE RACE? menu and the race keeps running behind it; no fast-forward or autopilot; the clock runs from GO, so the dog catches anyone standing still and every race ends; closing the page leaves the race.
  - *Live races on claude.ai* use the artifact `room` capability, presence only, so no player needs a special role. Each player shares their name, character and run (score, row, x, out). The host shares a race number, seed and an "open" flag for 4 s. Every page that sees a new race while it's open counts down and runs that course; later joiners wait for the next one. Other racers are drawn as translucent ghost chickens with name tags, with a live board and results. Everything other players share is validated (`readPlayer`); a forged start from a non-host is ignored. Only signed-in people the platform admits (the owner's organisation and invited guests) can connect, so anyone else gets a PLAY LIVE ONLINE button for the online site.
  - Ghosts fade almost away while they stand on your chicken (everyone starts on the same spot), so they never hide your own head.
- **The chaser is a dog** (from the user's photo; `tools/make_dog.py` with rembg). If you don't hop for 6 seconds (or fall too far behind), it sprints in from behind, barking. Hopping doesn't call it off: get 7 rows past where the chase began and it gives up; otherwise it pounces. It replaced the eagle; the sim still calls it `eagle` so saves and tests stay compatible.
- **Build:** three single-file pages of about 1.3 MB each: `dist/index.html`, `dist/artifact.html` (claude.ai) and `dist/live.html` (the online site, marked `data-live`).
  - The standalone and online pages carry their own tab icon and phone home-screen icon: the logo's "BH" in yellow and cream on green, drawn by `tools/make_icon.cjs`.
  - On claude.ai the tab icon comes from claude.ai itself, so it can't be a custom picture.
- **Tests:**
  - `tests/progress.test.js`: 18 shop, achievement and save tests.
  - `tests/render.test.js`: 5 tests:
    - the spring stays stable at any frame rate;
    - every head is a sharp, transparent cut-out;
    - each face's landmarks are sane;
    - the photo always turns to face the camera, and lies face-up when run over.
  - `tests/versus.test.js`: 20 tests (codes, untrusted presence, multi-device races on an in-memory room, and online races against `tests/race-server-mock.cjs`: matching, rooms, host hand-over, back-off and giving up).
  - `tests/e2e-versus.cjs`: 12 browser checks, including a full live race between two tabs through a stand-in room (`tests/fake-room-browser.js`) and the race menu.
  - `tests/e2e-live.cjs`: 12 browser checks of `dist/live.html` against the stand-in server: Quick Race, rooms, race rules, results, a dropped connection, the `#versus` link and the software renderer.
  - `tests/e2e.cjs`: 70 browser checks on iPhone 13, Pixel 7, iPad Mini landscape, iPhone 13 landscape and desktop. They include the eagle warning, buying and wearing characters, achievements, the chicken not hidden behind the title text, and the game-over card fitting on screen. All pass.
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
// The hero: a blocky white chicken whose head is a real person's head: a sharp cut-out of their photo (hair, hat
// and all) that always turns to face you, like a photo bobblehead (src/render/photo.js). The body is the classic
// voxel chicken (a tall white block, little wings, a tail, orange legs); its beak and wattle sit on their chin.
import * as THREE from 'three';
import { PAL } from './models.js';
import { springStep } from './spring.js';
import { VoxelBuilder, NO_BOTTOM } from './voxel.js';
import { photoPlane, faceCamera } from './photo.js';

const EYE_SPACING = 0.21;   // every head is drawn so the eyes are this far apart (world units): same size for all
const SCALE = 1.1;
export const RELIEF = 0.3;   // how far faces stand out from the round head: share of the measured depth
const BODY_W = 0.56, BODY_H = 0.6, BODY_D = 0.52, BODY_Z = -0.05;
const LEG_H = 0.15;
const HEAD_Y = LEG_H + BODY_H + 0.02;   // the chin, just above the top of the body
const HEAD_Z = 0;                        // on the axis the chicken turns round, so the head stays put as it turns
const FORWARD = 0.34;                    // the photo sits this far toward the camera, in front of the body at any angle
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

export class Chicken {
  /**
   * char: { id, tex: { photo } (THREE.Texture: their head cut out), meta (face_meta.json: where the eyes and chin are) }
   */
  constructor(char) {
    const { tex, meta } = char;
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

    // head: their real head, a sharp cut-out of the photo, on top of the body and always facing you; the body
    // turns underneath it
    const pm = meta || {};
    const ph = EYE_SPACING / (pm.eyeD || 0.21), pw = ph * (pm.aspect || 0.7), chin = pm.chin || [0.5, 0.82];
    this.head = new THREE.Group();          // bobs and tilts with the chicken
    this.head.position.set(0, HEAD_Y, HEAD_Z);
    this.photoPivot = new THREE.Group();    // turns to face the camera (faceCamera), round the chin
    this.head.add(this.photoPivot);
    this.photo = photoPlane(tex.photo, pw, ph);
    this.photo.position.set((0.5 - chin[0]) * pw, (chin[1] - 0.5) * ph, FORWARD);
    this.photoPivot.add(this.photo);
    // beak + wattle: orange and red blocks under their chin
    this.beak = boxMesh(0.15, 0.08, 0.13, orange, 0, -0.075, FORWARD + 0.07);
    this.photoPivot.add(this.beak);
    this.photoPivot.add(boxMesh(0.09, 0.11, 0.06, lambert({ color: WATTLE }), 0, -0.18, FORWARD + 0.05));
    this.pose.add(this.head);

    // only the big volumes cast shadows; small details are too small to matter (Gemini review F4)
    const major = new Set([this.body, this.photo, ...this.wings.map((w) => w.pivot.children[0]), ...this.legs.map((l) => l.children[0])]);
    this.root.traverse((o) => { if (o.isMesh) { o.castShadow = major.has(o); o.receiveShadow = false; } });
    this.root.scale.setScalar(SCALE);

    this.yaw = 0;
    this.headYaw = 0;
    this.sq = { v: 1, vel: 0, target: 1 };   // squash spring on Y
    this.lastHopT = -9;
    this.deathT = -1;
    this.flight = null;
    this.flat = false;
  }

  reset() {
    this.yaw = 0; this.headYaw = 0;
    this.sq.v = 1; this.sq.vel = 0; this.sq.target = 1;
    this.deathT = -1; this.flight = null; this.flat = false;
    this.root.visible = true;
    this.root.rotation.set(0, 0, 0);
    this.pose.rotation.set(0, 0, 0);
    this.pose.scale.set(1, 1, 1);
    this.pose.position.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
  }

  /** Turn their photo to face the camera (call every frame, after the camera moves). Lying flat when run over. */
  faceCamera(camera) {
    if (this.flat) this.photoPivot.quaternion.identity();
    else faceCamera(this.photoPivot, camera);   // always upright: heads stay straight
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
    // idle life: a little head bob
    const idle = view.hopping ? 0 : 1;
    this.head.position.y = HEAD_Y + idle * Math.sin(view.now * 2.4) * 0.008;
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
      this.flat = true;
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

#### `src/render/photo.js`
```js
// Heads are real photos: a sharp cut-out of the person's (or the dog's) head that always turns to face the
// camera, like a photo bobblehead on a blocky body. Drawn unlit, so it looks exactly like the photo.
import * as THREE from 'three';

/** A width x height picture of `tex` (with its transparent surroundings), facing +z, centred on its middle. */
export function photoPlane(tex, width, height) {
  if (tex) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: tex || null, transparent: true, alphaTest: 0.04 }));
  // its shadow has the head's shape, not the picture's rectangle
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex || null, alphaTest: 0.5 });
  mesh.castShadow = true;
  return mesh;
}

const qParent = new THREE.Quaternion(), qCam = new THREE.Quaternion(), qRoll = new THREE.Quaternion();
const Z = new THREE.Vector3(0, 0, 1);

/** Turn `obj` (inside whatever moves it) to face the camera square on, then tilt it by `roll` radians. */
export function faceCamera(obj, camera, roll = 0) {
  obj.parent.getWorldQuaternion(qParent).invert();
  camera.getWorldQuaternion(qCam);
  obj.quaternion.copy(qParent.multiply(qCam));
  if (roll) obj.quaternion.multiply(qRoll.setFromAxisAngle(Z, roll));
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

