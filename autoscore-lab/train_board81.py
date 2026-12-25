"""
Autoscore lab: the board finder, round 3 (dartscribe data, Ercan Akyurek, CC BY-SA 4.0).

Round 1 found 4 points on the double ring; points on a ring can slide along it, so it was jumpy. This finds all 81
hand-marked points (the bull and every wire where it crosses the 4 ring edges) and fits the board through them all,
dropping any that disagree, so one bad point hardly matters. Then it zooms in on the board and does it again.
  board81.onnx  picture letterboxed to 256 x 256 -> 81 points (0..1)
Writes out/board81.onnx and out/board81-results.json.
"""
import os, glob, json, math, random, time
import numpy as np, yaml, cv2
import torch, torch.nn as nn, torch.nn.functional as F
from train_common import calib, score_at, apply, ORDER

random.seed(13); np.random.seed(13); torch.manual_seed(13)
ROOT = "data/throws"; OUT = "out"; S = 256; G = 64; N = 81
RINGS = ["DoubleOuter", "DoubleInner", "TrebleOuter", "TrebleInner"]
STD_R = {"DoubleOuter": 170.0, "DoubleInner": 162.0, "TrebleOuter": 107.0, "TrebleInner": 99.0}
def std_mm():
    """Standard-board mm (y down) of the 81 points, in model order: bull, then wire i (after ORDER[i]) x 4 rings."""
    pts = [(0.0, 0.0)]
    for i in range(20):
        a = math.radians(i * 18 + 9)
        for rn in RINGS: pts.append((STD_R[rn] * math.sin(a), -STD_R[rn] * math.cos(a)))
    return np.array(pts)
STD = std_mm()
PTS5 = [(0, 0), (0, -170), (170, 0), (0, 170), (-170, 0)]
test_s = set(json.load(open(f"{OUT}/test-sessions.json")))
PER_CAM = int(os.environ.get("PER_CAM", "24")); MAXSIDE = 512

# ── load ─────────────────────────────────────────────────────────────────────────────────────────────────────────
t0 = time.time(); groups = {}
for ydir in sorted(glob.glob(f"{ROOT}/*/*")):
    yml = os.path.join(ydir, "data.yaml")
    if not os.path.exists(yml): continue
    session = ydir.split("/")[-2]; d = yaml.safe_load(open(yml))
    for cam in d.get("cameras", []):
        cal = calib(cam, d["board"])
        if not cal: continue
        bp = cam.get("board_points") or {}
        lab = np.full((N, 2), np.nan)
        if bp.get("bull"): lab[0] = (bp["bull"]["x"], bp["bull"]["y"])
        for c in bp.get("crossings", []):
            a, _ = c["radial_wire"].replace("Between", "").split("And"); i = ORDER.index(int(a))
            if c["ring_wire"] in RINGS: lab[1 + i * 4 + RINGS.index(c["ring_wire"])] = (c["position"]["x"], c["position"]["y"])
        files = sorted(glob.glob(os.path.join(ydir, f"throw-*-{cam['name']}.jpg")))
        darts = [(t["hit"]["board_position"]["x"] * 170, -t["hit"]["board_position"]["y"] * 170)
                 for t in d.get("dart_throws", []) if t.get("hit") and t["hit"].get("board_position")]
        if files: groups.setdefault((session, cam["name"]), []).append({"toImg": cal[0], "lab": lab, "files": files, "darts": darts})
frames = []
for (session, camname), cs in groups.items():
    pool = [(c, f) for c in cs for f in c["files"]]; random.shuffle(pool)
    for c, f in pool[:PER_CAM]:
        im = cv2.imread(f)
        if im is None: continue
        h, w = im.shape[:2]; k = min(1.0, MAXSIDE / max(h, w))
        if k < 1: im = cv2.resize(im, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA)
        frames.append({"session": session, "cam": camname, "img": im, "lab": c["lab"] * k, "toImg": np.diag([k, k, 1.0]) @ c["toImg"], "darts": c["darts"]})
train = [f for f in frames if f["session"] not in test_s]; test = [f for f in frames if f["session"] in test_s]
print(f"{len(groups)} camera set-ups, {len(frames)} frames ({len(train)} train / {len(test)} test); labelled points per frame "
      f"{np.mean([np.isfinite(f['lab'][:, 0]).sum() for f in frames]):.1f} in {time.time()-t0:.0f}s", flush=True)

def letterbox(h, w):
    k = S / max(h, w); return np.array([[k, 0, (S - w * k) / 2], [0, k, (S - h * k) / 2], [0, 0, 1.0]])
def warp_pts(M, pts):
    q = np.c_[pts, np.ones(len(pts))] @ M.T; return q[:, :2] / q[:, 2:3]
def board_box(pts):
    """A similarity putting this board (its points, picture px) in the middle of the 256 square, filling ~78% of it."""
    ok = pts[np.isfinite(pts[:, 0])]; lo, hi = ok.min(0), ok.max(0); c = (lo + hi) / 2; side = max(hi - lo) / 0.78
    k = S / side; return np.array([[k, 0, S / 2 - k * c[0]], [0, k, S / 2 - k * c[1]], [0, 0, 1.0]])
def rand_warp(zoomed):
    a = math.radians(random.uniform(-25, 25) if random.random() < 0.8 else random.uniform(-60, 60))
    s = random.uniform(0.9, 1.12) if zoomed else random.uniform(0.6, 1.35)
    sh = 0.05 if zoomed else 0.18
    tx, ty = random.uniform(-sh, sh) * S, random.uniform(-sh, sh) * S; c = S / 2
    T1 = np.array([[1, 0, -c], [0, 1, -c], [0, 0, 1.0]])
    R = np.array([[s * math.cos(a), -s * math.sin(a), 0], [s * math.sin(a), s * math.cos(a), 0], [0, 0, 1.0]])
    P = np.array([[1, 0, 0], [0, 1, 0], [random.uniform(-6e-4, 6e-4), random.uniform(-6e-4, 6e-4), 1.0]])
    T2 = np.array([[1, 0, c + tx], [0, 1, c + ty], [0, 0, 1.0]])
    return T2 @ P @ R @ T1
def photo_aug(x):
    x = x.astype(np.float32)
    x = x * np.random.uniform(0.55, 1.45) + np.random.uniform(-35, 35)
    x = x * np.random.uniform(0.85, 1.15, size=(1, 1, 3))
    g = x.mean(axis=2, keepdims=True); x = g + (x - g) * np.random.uniform(0.6, 1.3)
    if random.random() < 0.35: x = cv2.GaussianBlur(x, (0, 0), random.uniform(0.4, 1.6))
    if random.random() < 0.4: x = x + np.random.normal(0, random.uniform(2, 9), x.shape)
    if random.random() < 0.3:   # JPEG artefacts, like a phone camera
        _, b = cv2.imencode(".jpg", np.clip(x, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, random.randint(40, 90)]); x = cv2.imdecode(b, 1).astype(np.float32)
    return np.clip(x, 0, 255)

def sample(f, aug):
    """Half the time the whole picture, half the time zoomed onto the board (as the second pass sees it)."""
    zoomed = random.random() < 0.5
    h, w = f["img"].shape[:2]; base = board_box(f["lab"]) if zoomed else letterbox(h, w)
    M = (rand_warp(zoomed) @ base) if aug else base
    fill = tuple(int(v) for v in np.random.randint(0, 255, 3)) if aug else (0, 0, 0)
    x = cv2.warpPerspective(f["img"], M, (S, S), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=fill)
    if aug: x = photo_aug(x)
    p = warp_pts(M, np.nan_to_num(f["lab"], nan=-1e6)) / S
    m = np.isfinite(f["lab"][:, 0]) & (p[:, 0] > 0.01) & (p[:, 0] < 0.99) & (p[:, 1] > 0.01) & (p[:, 1] < 0.99)
    return cv2.cvtColor(x.astype(np.uint8), cv2.COLOR_BGR2RGB), np.where(m[:, None], p, 0), m

def blk(i, o, st): return nn.Sequential(nn.Conv2d(i, o, 3, st, 1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True))
class Board81(nn.Module):
    def __init__(s):
        super().__init__()
        s.e1 = nn.Sequential(blk(3, 24, 2), blk(24, 24, 1))
        s.e2 = nn.Sequential(blk(24, 48, 2), blk(48, 48, 1))
        s.e3 = nn.Sequential(blk(48, 96, 2), blk(96, 96, 1))
        s.e4 = nn.Sequential(blk(96, 160, 2), blk(160, 160, 1), blk(160, 160, 1))
        s.e5 = nn.Sequential(blk(160, 192, 2), blk(192, 192, 1), blk(192, 192, 1))
        s.d4 = blk(192 + 160, 160, 1); s.d3 = blk(160 + 96, 128, 1); s.d2 = blk(128 + 48, 128, 1)
        s.head = nn.Conv2d(128, N, 1)
        g = (torch.arange(G).float() + 0.5) / G
        s.register_buffer("gx", g.view(1, G).expand(G, G).reshape(1, 1, -1))
        s.register_buffer("gy", g.view(G, 1).expand(G, G).reshape(1, 1, -1))
    def forward(s, x):
        up = lambda t: F.interpolate(t, scale_factor=2, mode="bilinear", align_corners=False)
        a = s.e1(x); b = s.e2(a); c = s.e3(b); d = s.e4(c); e = s.e5(d)
        d2 = s.d4(torch.cat([up(e), d], 1)); c2 = s.d3(torch.cat([up(d2), c], 1)); b2 = s.d2(torch.cat([up(c2), b], 1))
        p = F.softmax(s.head(b2).flatten(2), dim=2)
        return torch.stack([(p * s.gx).sum(2), (p * s.gy).sum(2)], dim=2)

def to_tensor(rgbs): return torch.tensor(np.stack([r.astype(np.float32).transpose(2, 0, 1) / 255.0 for r in rgbs]))
torch.set_num_threads(os.cpu_count() or 4)
STEPS = int(os.environ.get("BOARD_STEPS", "8000")); BS = int(os.environ.get("BS", "16"))
model = Board81()
opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=2e-3, total_steps=STEPS)
t = time.time(); run = 0
for st in range(STEPS):
    xs, ys, ms = [], [], []
    for f in random.choices(train, k=BS): x, y, m = sample(f, True); xs.append(x); ys.append(y); ms.append(m)
    pred = model(to_tensor(xs)); y = torch.tensor(np.stack(ys), dtype=torch.float32); m = torch.tensor(np.stack(ms), dtype=torch.float32)
    l = (F.smooth_l1_loss(pred, y, beta=0.004, reduction="none").sum(2) * m).sum() / m.sum().clamp(min=1)
    opt.zero_grad(); l.backward(); opt.step(); sched.step(); run = run * 0.98 + l.item() * 0.02
    if (st + 1) % 500 == 0: print(f"step {st+1}/{STEPS} loss {run:.5f} ({time.time()-t:.0f}s)", flush=True)
    if (st + 1) % 1000 == 0: torch.save(model.state_dict(), f"{OUT}/board81.pt")
model.eval()
# Save straight away, before any testing, so a run stopped later still keeps the model.
torch.save(model.state_dict(), f"{OUT}/board81.pt")
torch.onnx.export(model, torch.zeros(1, 3, S, S), f"{OUT}/board81.onnx", input_names=["image"], output_names=["points"], opset_version=17, dynamo=False)
print("exported", os.path.getsize(f"{OUT}/board81.onnx"), flush=True)


# ── the pipeline the app runs ────────────────────────────────────────────────────────────────────────────────────
def fit_h(src, dst, w=None):
    A = []
    for (x, y), (u, v) in zip(src, dst): A.append([x, y, 1, 0, 0, 0, -u * x, -u * y, -u]); A.append([0, 0, 0, x, y, 1, -v * x, -v * y, -v])
    _, _, Vt = np.linalg.svd(np.array(A)); H = Vt[-1].reshape(3, 3); return H / H[2, 2]
def robust_fit(pts):
    """Fit board mm -> picture px through the 81 points, then drop the ones far off and fit again (twice)."""
    keep = np.ones(N, bool)
    for _ in range(3):
        H = fit_h(STD[keep], pts[keep]); res = np.linalg.norm(warp_pts(H, STD) - pts, axis=1)
        r = np.median(res[keep]); keep = res < max(2.5 * r, 1.5)
        if keep.sum() < 12: break
    return H, keep, float(np.median(res))
def predict(img, M):
    x = cv2.cvtColor(cv2.warpPerspective(img, M, (S, S), borderValue=(0, 0, 0)), cv2.COLOR_BGR2RGB)
    with torch.no_grad(): p = model(to_tensor([x]))[0].numpy() * S
    return warp_pts(np.linalg.inv(M), p)
def find(img, passes=2):
    h, w = img.shape[:2]; pts = predict(img, letterbox(h, w)); H, keep, res = robust_fit(pts)
    for _ in range(passes - 1):
        pts = predict(img, board_box(warp_pts(H, STD))); H, keep, res = robust_fit(pts)
    return H, int(keep.sum()), res

def evaluate(items):
    out = {}
    for passes in (1, 2, 3):
        errs, right, total, kept, resid = [], 0, 0, [], []
        for f in items:
            H, k, r = find(f["img"], passes); kept.append(k); resid.append(r); tInv = np.linalg.inv(f["toImg"])
            for p in PTS5:
                mm = apply(tInv, apply(H, p)); errs.append(float(np.hypot(mm[0] - p[0], mm[1] - p[1])))
            Hi = np.linalg.inv(H)
            for (bx, by) in f["darts"][:12]:
                mm = apply(Hi, apply(f["toImg"], (bx, by))); total += 1; right += score_at(mm[0], mm[1]) == score_at(bx, by)
        errs.sort()
        out[f"passes{passes}"] = {"frames": len(items), "pointMedianMm": round(errs[len(errs) // 2], 2), "pointP90Mm": round(errs[int(len(errs) * .9)], 2),
                                  "pointMaxMm": round(errs[-1], 1), "dartsSameScore": round(right / max(1, total), 4), "darts": total,
                                  "keptMedian": int(np.median(kept)), "residMedianPx": round(float(np.median(resid)), 2)}
    return out
res = {"test": evaluate(test), "test_by_camera": {}, "train_sample": evaluate(random.sample(train, min(150, len(train)))), "frames": {"train": len(train), "test": len(test)}, "steps": STEPS}
for kind in ("ring-cam", "iphone"):
    sub = [f for f in test if f["cam"].startswith("iphone") == (kind == "iphone")]
    if sub: res["test_by_camera"][kind] = evaluate(sub)
# Stability: nudge the picture half a pixel; how far does the 20 point move?
mv = []
for f in random.sample(test, min(60, len(test))):
    H1, _, _ = find(f["img"]); M = np.array([[1, 0, 0.5], [0, 1, 0.5], [0, 0, 1.0]])
    H2, _, _ = find(cv2.warpAffine(f["img"], M[:2], (f["img"].shape[1], f["img"].shape[0]), borderMode=cv2.BORDER_REPLICATE))
    p1 = apply(H1, (0, -170)); p2 = apply(H2, (0, -170)) - 0.5; mv.append(float(np.hypot(*(p1 - p2))))
mv.sort(); res["stability_px"] = {"median": round(mv[len(mv) // 2], 2), "p90": round(mv[int(len(mv) * .9)], 2)}
print(json.dumps(res, indent=1), flush=True)
json.dump(res, open(f"{OUT}/board81-results.json", "w"), indent=1)

os.makedirs(f"{OUT}/board81-shots", exist_ok=True)
for j, f in enumerate(random.sample(test, min(12, len(test)))):
    im = f["img"].copy(); H, _, _ = find(im)
    for r in (170, 162, 107, 99, 16):
        poly = np.array([apply(H, (r * math.sin(a), -r * math.cos(a))) for a in np.linspace(0, 2 * math.pi, 90)], np.int32)
        cv2.polylines(im, [poly], True, (0, 255, 255), 1, cv2.LINE_AA)
    for kk in range(20):
        a = math.radians(kk * 18 + 9); cv2.line(im, tuple(np.int32(apply(H, (16 * math.sin(a), -16 * math.cos(a))))), tuple(np.int32(apply(H, (170 * math.sin(a), -170 * math.cos(a))))), (0, 255, 255), 1, cv2.LINE_AA)
    cv2.putText(im, "20", tuple(np.int32(apply(H, (0, -195)))), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 255), 2)
    cv2.imwrite(f"{OUT}/board81-shots/{j:02d}-{f['cam']}.jpg", im)
