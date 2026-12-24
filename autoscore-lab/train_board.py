"""
Autoscore lab: the board finder (dartscribe data, Ercan Akyurek, CC BY-SA 4.0).

Replaces tapping the board. Two small models:
  board.onnx   whole picture (letterboxed to 256 x 256) -> 5 points: bull, then the outside of the double ring in the
               middle of the 20, 6, 3 and 11 (the same 4 points the lab asks people to tap).
  orient.onnx  the board straightened through those points (192 x 192) -> which way the 20 points. The ring is easy;
               which way up is the hard part when the phone is turned, so this checks it on the face-on view.
  refine.onnx  a 64 x 64 close-up around one rough point (+ which point it is) -> the exact spot.
The labels come from the 81 hand-marked wire crossings per camera. Training spins, tilts, zooms and shifts the
pictures so it copes with any phone position. Same held-out sessions as the other lab models.
Writes out/board.onnx, out/refine.onnx and out/board-results.json.
"""
import os, glob, json, math, random, time
import numpy as np, yaml, cv2
import torch, torch.nn as nn, torch.nn.functional as F
from train_common import calib, score_at, apply

random.seed(11); np.random.seed(11); torch.manual_seed(11)
ROOT = "data/throws"; OUT = "out"; S = 256; G = 64; C = 64
PTS_MM = [(0, 0), (0, -170), (170, 0), (0, 170), (-170, 0)]   # bull, 20, 6, 3, 11 (board mm, y down)
test_s = set(json.load(open(f"{OUT}/test-sessions.json")))
PER_CAM = int(os.environ.get("PER_CAM", "24")); MAXSIDE = 512

# ── load: a spread of frames per camera, the 5 points from the hand-marked calibration ───────────────────────────
t0 = time.time(); cams = []
for ydir in sorted(glob.glob(f"{ROOT}/*/*")):
    yml = os.path.join(ydir, "data.yaml")
    if not os.path.exists(yml): continue
    session = ydir.split("/")[-2]; d = yaml.safe_load(open(yml))
    for cam in d.get("cameras", []):
        cal = calib(cam, d["board"])
        if not cal: continue
        files = sorted(glob.glob(os.path.join(ydir, f"throw-*-{cam['name']}.jpg")))
        if not files: continue
        darts = [(t["hit"]["board_position"]["x"] * 170, -t["hit"]["board_position"]["y"] * 170, (int(t["hit"]["segment"]), int(t["hit"]["multiplier"])))
                 for t in d.get("dart_throws", []) if t.get("hit") and t["hit"].get("board_position")]
        cams.append({"session": session, "cam": cam["name"], "toImg": cal[0], "files": files, "darts": darts})
# Several folders share one camera set-up in a session; group frames by (session, camera) so a set-up is one unit.
groups = {}
for c in cams: groups.setdefault((c["session"], c["cam"]), []).append(c)
frames = []
for (session, camname), cs in groups.items():
    pool = [(c, f) for c in cs for f in c["files"]]; random.shuffle(pool)
    for c, f in pool[:PER_CAM]:
        im = cv2.imread(f)
        if im is None: continue
        h, w = im.shape[:2]; k = min(1.0, MAXSIDE / max(h, w))
        if k < 1: im = cv2.resize(im, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA)
        pts = np.array([apply(c["toImg"], p) for p in PTS_MM]) * k
        frames.append({"session": session, "cam": camname, "img": im, "pts": pts, "toImg": np.diag([k, k, 1.0]) @ c["toImg"], "darts": c["darts"]})
train = [f for f in frames if f["session"] not in test_s]; test = [f for f in frames if f["session"] in test_s]
print(f"{len(groups)} camera set-ups, {len(frames)} frames ({len(train)} train / {len(test)} test) in {time.time()-t0:.0f}s", flush=True)

def letterbox(h, w):
    k = S / max(h, w); return np.array([[k, 0, (S - w * k) / 2], [0, k, (S - h * k) / 2], [0, 0, 1.0]])

def rand_warp():
    """A random phone position: spin, zoom, shift and a bit of tilt, about the picture centre."""
    a = math.radians(random.uniform(-45, 45) if random.random() < 0.7 else random.uniform(-180, 180)); s = random.uniform(0.6, 1.35)
    tx, ty = random.uniform(-0.18, 0.18) * S, random.uniform(-0.18, 0.18) * S
    c = S / 2
    T1 = np.array([[1, 0, -c], [0, 1, -c], [0, 0, 1.0]])
    R = np.array([[s * math.cos(a), -s * math.sin(a), 0], [s * math.sin(a), s * math.cos(a), 0], [0, 0, 1.0]])
    P = np.array([[1, 0, 0], [0, 1, 0], [random.uniform(-6e-4, 6e-4), random.uniform(-6e-4, 6e-4), 1.0]])
    T2 = np.array([[1, 0, c + tx], [0, 1, c + ty], [0, 0, 1.0]])
    return T2 @ P @ R @ T1

def warp_pts(M, pts):
    q = np.c_[pts, np.ones(len(pts))] @ M.T; return q[:, :2] / q[:, 2:3]

def photo_aug(x):
    x = x.astype(np.float32)
    x = x * np.random.uniform(0.55, 1.45) + np.random.uniform(-35, 35)
    x = x * np.random.uniform(0.85, 1.15, size=(1, 1, 3))                     # colour cast
    g = x.mean(axis=2, keepdims=True); x = g + (x - g) * np.random.uniform(0.6, 1.3)
    if random.random() < 0.35: x = cv2.GaussianBlur(x, (0, 0), random.uniform(0.4, 1.6))
    if random.random() < 0.4: x = x + np.random.normal(0, random.uniform(2, 9), x.shape)
    return np.clip(x, 0, 255)

def sample_board(f, aug):
    h, w = f["img"].shape[:2]; L = letterbox(h, w)
    for _ in range(20):
        M = (rand_warp() @ L) if aug else L
        p = warp_pts(M, f["pts"])
        if not aug or (p.min() > 6 and p.max() < S - 6): break
    fill = tuple(int(v) for v in np.random.randint(0, 255, 3)) if aug else (0, 0, 0)
    x = cv2.warpPerspective(f["img"], M, (S, S), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=fill)
    if aug: x = photo_aug(x)
    return cv2.cvtColor(x.astype(np.uint8), cv2.COLOR_BGR2RGB), p / S, M

def blk(i, o, st): return nn.Sequential(nn.Conv2d(i, o, 3, st, 1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True))

def soft_argmax(logits, n, g, gx, gy):
    p = F.softmax(logits.flatten(2), dim=2)                     # B x n x g*g
    return torch.stack([(p * gx).sum(2), (p * gy).sum(2)], dim=2)   # B x n x 2 (0..1)

class Board(nn.Module):
    def __init__(s):
        super().__init__()
        s.e1 = nn.Sequential(blk(3, 24, 2), blk(24, 24, 1))           # 128
        s.e2 = nn.Sequential(blk(24, 48, 2), blk(48, 48, 1))          # 64
        s.e3 = nn.Sequential(blk(48, 96, 2), blk(96, 96, 1))          # 32
        s.e4 = nn.Sequential(blk(96, 160, 2), blk(160, 160, 1), blk(160, 160, 1))   # 16
        s.e5 = nn.Sequential(blk(160, 192, 2), blk(192, 192, 1))      # 8: sees the whole board (which way up)
        s.d4 = blk(192 + 160, 128, 1); s.d3 = blk(128 + 96, 96, 1); s.d2 = blk(96 + 48, 64, 1)
        s.head = nn.Conv2d(64, 5, 1)
        g = (torch.arange(G).float() + 0.5) / G
        s.register_buffer("gx", g.view(1, G).expand(G, G).reshape(1, 1, -1))
        s.register_buffer("gy", g.view(G, 1).expand(G, G).reshape(1, 1, -1))
    def forward(s, x):
        up = lambda t: F.interpolate(t, scale_factor=2, mode="bilinear", align_corners=False)
        a = s.e1(x); b = s.e2(a); c = s.e3(b); d = s.e4(c); e = s.e5(d)
        d2 = s.d4(torch.cat([up(e), d], 1)); c2 = s.d3(torch.cat([up(d2), c], 1)); b2 = s.d2(torch.cat([up(c2), b], 1))
        return soft_argmax(s.head(b2), 5, G, s.gx, s.gy)

class Refine(nn.Module):
    """A 64 x 64 close-up (+ which of the 5 points) -> where the point is in it (0..1)."""
    def __init__(s):
        super().__init__()
        s.f = nn.Sequential(blk(3 + 5, 32, 1), blk(32, 32, 2), blk(32, 64, 1), blk(64, 64, 2), blk(64, 96, 1))   # 16
        s.head = nn.Conv2d(96, 1, 1)
        g = (torch.arange(16).float() + 0.5) / 16
        s.register_buffer("gx", g.view(1, 16).expand(16, 16).reshape(1, 1, -1))
        s.register_buffer("gy", g.view(16, 1).expand(16, 16).reshape(1, 1, -1))
    def forward(s, x):
        return soft_argmax(F.interpolate(s.head(s.f(x)), size=(16, 16), mode="bilinear", align_corners=False), 1, 16, s.gx, s.gy)[:, 0]

def crop_for(f_img, centre, size, angle=0.0, scale=1.0):
    """Affine M: picture px -> close-up px, a size x size square about centre, shown at C x C."""
    k = C / (size * scale); a = math.radians(angle); ca, sa = math.cos(a) * k, math.sin(a) * k
    cx, cy = centre
    return np.array([[ca, -sa, C / 2 - ca * cx + sa * cy], [sa, ca, C / 2 - sa * cx - ca * cy]])

def crop_size(pts):
    return 0.4 * float(np.mean([np.linalg.norm(pts[i] - pts[0]) for i in range(1, 5)]))   # ~70 mm square

def refine_input(img, A, idx):
    x = cv2.warpAffine(img, A, (C, C), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    return x, idx

def sample_refine(f, aug):
    idx = random.randrange(5); pts = f["pts"]; size = crop_size(pts)
    jit = np.random.uniform(-0.28, 0.28, 2) * size if aug else np.zeros(2)
    A = crop_for(f["img"], pts[idx] + jit, size, random.uniform(-15, 15) if aug else 0, random.uniform(0.85, 1.2) if aug else 1)
    x, _ = refine_input(f["img"], A, idx)
    if aug: x = photo_aug(x).astype(np.uint8)
    t = A @ np.array([pts[idx][0], pts[idx][1], 1.0])
    return cv2.cvtColor(x, cv2.COLOR_BGR2RGB), idx, t / C

def to_tensor(rgbs):
    return torch.tensor(np.stack([r.astype(np.float32).transpose(2, 0, 1) / 255.0 for r in rgbs]))

def with_onehot(x, idxs):
    oh = torch.zeros(x.shape[0], 5, C, C)
    for i, k in enumerate(idxs): oh[i, k] = 1
    return torch.cat([x, oh], 1)

torch.set_num_threads(os.cpu_count() or 4)
STEPS = int(os.environ.get("BOARD_STEPS", "9000")); RSTEPS = int(os.environ.get("REFINE_STEPS", "6000")); BS = 24

def train_loop(model, make, steps, name):
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=2e-3, total_steps=steps)
    t = time.time(); run = 0
    for st in range(steps):
        loss = make(); opt.zero_grad(); loss.backward(); opt.step(); sched.step()
        run = run * 0.98 + loss.item() * 0.02
        if (st + 1) % 500 == 0: print(f"{name} step {st+1}/{steps} loss {run:.5f} ({time.time()-t:.0f}s)", flush=True)

board = Board()
def board_step():
    fs = random.choices(train, k=BS); xs, ys = [], []
    for f in fs: x, p, _ = sample_board(f, True); xs.append(x); ys.append(p)
    return F.smooth_l1_loss(board(to_tensor(xs)), torch.tensor(np.stack(ys), dtype=torch.float32), beta=0.005)
train_loop(board, board_step, STEPS, "board")
board.eval()

# ── which way up: the face-on view through a slightly-off calibration, spun by phi -> (sin phi, cos phi) ──────────
O = 192; O_R = 170 * 1.3
def rot(phi):
    c, s_ = math.cos(phi), math.sin(phi); return np.array([[c, -s_, 0], [s_, c, 0], [0, 0, 1.0]])
def view_map(toImg):
    """3x3: view px -> picture px, for a face-on view of what toImg calls board mm."""
    k = 2 * O_R / O; return toImg @ np.array([[k, 0, -O_R], [0, k, -O_R], [0, 0, 1.0]])
def rectify(img, toImg):
    return cv2.cvtColor(cv2.warpPerspective(img, view_map(toImg), (O, O), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_CONSTANT), cv2.COLOR_BGR2RGB)
def sample_orient(f, aug):
    phi = random.uniform(-math.pi, math.pi)
    E = np.eye(3)
    if aug:   # the board finder is never exact: a few mm out, a few % off in size, a little tilt
        sc = random.uniform(0.93, 1.07); E = np.array([[sc * random.uniform(0.96, 1.04), random.uniform(-0.04, 0.04), random.uniform(-7, 7)],
                                                         [random.uniform(-0.04, 0.04), sc * random.uniform(0.96, 1.04), random.uniform(-7, 7)],
                                                         [random.uniform(-2e-4, 2e-4), random.uniform(-2e-4, 2e-4), 1.0]])
    x = rectify(f["img"], f["toImg"] @ E @ rot(-phi))
    if aug: x = photo_aug(x[:, :, ::-1]).astype(np.uint8)[:, :, ::-1]
    return x, (math.sin(phi), math.cos(phi))
class Orient(nn.Module):
    def __init__(s):
        super().__init__()
        s.f = nn.Sequential(blk(3, 24, 2), blk(24, 32, 1), blk(32, 48, 2), blk(48, 48, 1), blk(48, 96, 2), blk(96, 96, 1),
                            blk(96, 128, 2), blk(128, 128, 1), blk(128, 160, 2), nn.AdaptiveAvgPool2d(1), nn.Flatten(), nn.Linear(160, 2))
    def forward(s, x): return s.f(x)
orient = Orient()
def orient_step():
    fs = random.choices(train, k=BS * 2); xs, ys = [], []
    for f in fs: x, t = sample_orient(f, True); xs.append(x); ys.append(t)
    p = orient(to_tensor(xs)); t = torch.tensor(np.array(ys), dtype=torch.float32)
    return (1 - F.cosine_similarity(p, t, dim=1)).mean() + 0.01 * ((p.norm(dim=1) - 1) ** 2).mean()
OSTEPS = int(os.environ.get("ORIENT_STEPS", "5000"))
train_loop(orient, orient_step, OSTEPS, "orient")
orient.eval()

refine = Refine()
def refine_step():
    fs = random.choices(train, k=BS * 2); xs, ids, ys = [], [], []
    for f in fs: x, i, t = sample_refine(f, True); xs.append(x); ids.append(i); ys.append(t)
    return F.smooth_l1_loss(refine(with_onehot(to_tensor(xs), ids)), torch.tensor(np.stack(ys), dtype=torch.float32), beta=0.005)
train_loop(refine, refine_step, RSTEPS, "refine")
refine.eval()

# ── evaluate on held-out sessions: point error in mm, and does a perfectly-found dart still score right? ──────────
def fit_h(src, dst):
    A = []
    for (x, y), (u, v) in zip(src, dst):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y, -u]); A.append([0, 0, 0, x, y, 1, -v * x, -v * y, -v])
    _, _, Vt = np.linalg.svd(np.array(A)); H = Vt[-1].reshape(3, 3); return H / H[2, 2]

def find(f_img, use_orient=True):
    """The whole pipeline as the app runs it: rough points, then each sharpened. Returns 5 points in picture px."""
    h, w = f_img.shape[:2]; L = letterbox(h, w)
    x = cv2.cvtColor(cv2.warpPerspective(f_img, L, (S, S), borderValue=(0, 0, 0)), cv2.COLOR_BGR2RGB)
    with torch.no_grad(): p = board(to_tensor([x]))[0].numpy() * S
    rough = warp_pts(np.linalg.inv(L), p)
    if use_orient:
        H0 = fit_h(PTS_MM, rough)
        with torch.no_grad(): d = orient(to_tensor([rectify(f_img, H0)]))[0].numpy()
        H1 = H0 @ rot(math.atan2(d[0], d[1]))
        rough = np.array([apply(H1, q) for q in PTS_MM])
    size = crop_size(rough); fine = rough.copy()
    xs, As = [], []
    for i in range(5):
        A = crop_for(f_img, rough[i], size); As.append(A); xs.append(cv2.cvtColor(refine_input(f_img, A, i)[0], cv2.COLOR_BGR2RGB))
    with torch.no_grad(): q = refine(with_onehot(to_tensor(xs), list(range(5)))).numpy() * C
    for i in range(5):
        Af = np.vstack([As[i], [0, 0, 1]]); fine[i] = warp_pts(np.linalg.inv(Af), q[i:i + 1])[0]
    return rough, fine

def evaluate(items):
    out = {}
    for stage in ("rough", "fine", "fine-no-orient"):
        errs, right, total = [], 0, 0
        for f in items:
            rough, fine = find(f["img"], stage != "fine-no-orient"); pts = rough if stage == "rough" else fine
            truthInv = np.linalg.inv(f["toImg"])
            for i in range(5):
                mm = apply(truthInv, pts[i]); errs.append(float(np.hypot(mm[0] - PTS_MM[i][0], mm[1] - PTS_MM[i][1])))
            H = fit_h(PTS_MM, pts); Hi = np.linalg.inv(H)
            for (bx, by, truth) in f["darts"][:12]:
                px = apply(f["toImg"], (bx, by)); mm = apply(Hi, px); total += 1
                right += score_at(mm[0], mm[1]) == score_at(bx, by)
        errs.sort()
        out[stage] = {"frames": len(items), "pointMedianMm": round(errs[len(errs) // 2], 2), "pointP90Mm": round(errs[int(len(errs) * .9)], 2),
                      "pointMaxMm": round(errs[-1], 1), "dartsSameScore": round(right / max(1, total), 4), "darts": total}
    return out

res = {"test": evaluate(test), "test_by_camera": {}, "train_sample": evaluate(random.sample(train, min(150, len(train)))),
       "frames": {"train": len(train), "test": len(test)}, "steps": {"board": STEPS, "refine": RSTEPS, "orient": OSTEPS}}
# How often is the 20 the right way round (to the nearest segment)?
ok = []
for f in test:
    x, t = sample_orient(f, False)
    with torch.no_grad(): d = orient(to_tensor([x]))[0].numpy()
    ok.append(abs((math.degrees(math.atan2(d[0], d[1]) - math.atan2(t[0], t[1])) + 180) % 360 - 180))
ok.sort(); res["orient_test"] = {"within9deg": round(sum(e < 9 for e in ok) / len(ok), 4), "medianDeg": round(ok[len(ok) // 2], 2), "p90Deg": round(ok[int(len(ok) * .9)], 2)}
for kind in ("ring-cam", "iphone"):
    sub = [f for f in test if f["cam"].startswith("iphone") == (kind == "iphone")]
    if sub: res["test_by_camera"][kind] = evaluate(sub)
print(json.dumps(res, indent=1), flush=True)
json.dump(res, open(f"{OUT}/board-results.json", "w"), indent=1)

# Pictures of what it found on some held-out frames, for a look.
os.makedirs(f"{OUT}/board-shots", exist_ok=True)
for j, f in enumerate(random.sample(test, min(12, len(test)))):
    im = f["img"].copy(); rough, fine = find(im); H = fit_h(PTS_MM, fine)
    for r in (170, 160, 107, 97, 17):
        poly = np.array([apply(H, (r * math.sin(a), -r * math.cos(a))) for a in np.linspace(0, 2 * math.pi, 90)], np.int32)
        cv2.polylines(im, [poly], True, (0, 255, 255), 1, cv2.LINE_AA)
    for k in range(20):
        a = math.radians(k * 18 + 9); cv2.line(im, tuple(np.int32(apply(H, (17 * math.sin(a), -17 * math.cos(a))))), tuple(np.int32(apply(H, (170 * math.sin(a), -170 * math.cos(a))))), (0, 255, 255), 1, cv2.LINE_AA)
    cv2.putText(im, "20", tuple(np.int32(apply(H, (0, -195)))), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 255), 2)
    cv2.imwrite(f"{OUT}/board-shots/{j:02d}-{f['cam']}.jpg", im)

# ONNX for the browser.
torch.onnx.export(board, torch.zeros(1, 3, S, S), f"{OUT}/board.onnx", input_names=["image"], output_names=["points"], opset_version=17, dynamo=False)
torch.onnx.export(orient, torch.zeros(1, 3, O, O), f"{OUT}/orient.onnx", input_names=["view"], output_names=["dir"], opset_version=17, dynamo=False)
torch.onnx.export(refine, torch.zeros(1, 8, C, C), f"{OUT}/refine.onnx", input_names=["crop"], output_names=["point"], opset_version=17, dynamic_axes={"crop": {0: "n"}, "point": {0: "n"}}, dynamo=False)
print("exported", os.path.getsize(f"{OUT}/board.onnx"), os.path.getsize(f"{OUT}/orient.onnx"), os.path.getsize(f"{OUT}/refine.onnx"), flush=True)
# A few untouched held-out phone pictures, for testing the app with a fake camera.
os.makedirs(f"{OUT}/raw", exist_ok=True)
for j, f in enumerate([f for f in test if f["cam"].startswith("iphone")][:4] + random.sample(test, 4)):
    cv2.imwrite(f"{OUT}/raw/{j:02d}-{f['cam']}.jpg", f["img"])
