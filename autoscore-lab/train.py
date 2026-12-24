"""
Autoscore lab: train a small tip-finding model on the dartscribe dataset (Ercan Akyurek, CC BY-SA 4.0).

The hybrid the best home-made scorers use: comparing the pictures before and after a dart finds roughly where the new
dart is; this model then looks at a close-up of both pictures there and says exactly where the tip went in.

  input   6 x 128 x 128  (before RGB + after RGB, a square around the expected tip, sized to the board in the picture)
  output  2              (tip x, y inside the square, 0..1)

Training squares are centred on the true tip plus a random offset (as the comparison step would leave it). Sessions
are split 80/20 so the test darts come from sessions the model never saw. CPU only, no GPU needed.
Writes autoscore-lab/out/tip.onnx and train-results.json.
"""
import os, glob, json, math, random, time
import numpy as np, yaml
from PIL import Image
import torch, torch.nn as nn, torch.nn.functional as F

random.seed(7); np.random.seed(7); torch.manual_seed(7)
ROOT = "autoscore-lab/data/throws"; OUT = "autoscore-lab/out"; os.makedirs(OUT, exist_ok=True)
ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]
IN = 128; BIG = 176          # stored square (bigger, so training can shift it), model square
SIDE = 0.55                  # square side as a fraction of the board's radius in the picture
JIT = 0.36                   # random offset, as a fraction of the square side
MAX_PER_SESSION = int(os.environ.get("MAX_PER_SESSION", "100000"))

def ring_r(b):
    return {"DoubleOuter": b["double_outer_diameter"] / 2, "DoubleInner": b["double_outer_diameter"] / 2 - b["double_bed_size"],
            "TrebleOuter": b["treble_outer_diameter"] / 2, "TrebleInner": b["treble_outer_diameter"] / 2 - b["treble_bed_size"]}

def homography(src, dst):
    A = []
    for (x, y), (u, v) in zip(src, dst):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y, -u]); A.append([0, 0, 0, x, y, 1, -v * x, -v * y, -v])
    _, _, Vt = np.linalg.svd(np.array(A)); H = Vt[-1].reshape(3, 3); return H / H[2, 2]

def apply(H, p):
    q = H @ np.array([p[0], p[1], 1.0]); return q[:2] / q[2]

def calib(cam, board):
    rr = ring_r(board); src, dst = [], []
    bp = cam.get("board_points") or {}
    if bp.get("bull"): src.append((bp["bull"]["x"], bp["bull"]["y"])); dst.append((0, 0))
    for c in bp.get("crossings", []):
        a, b = c["radial_wire"].replace("Between", "").split("And"); i = ORDER.index(int(a))
        ang = math.radians(i * 18 + 9); r = rr[c["ring_wire"]]
        src.append((c["position"]["x"], c["position"]["y"])); dst.append((r * math.sin(ang), -r * math.cos(ang)))
    if len(src) < 8: return None
    toImg = homography(dst, src)
    centre = apply(toImg, (0, 0))
    rpx = np.mean([np.linalg.norm(apply(toImg, (170 * math.sin(a), -170 * math.cos(a))) - centre) for a in np.linspace(0, 2 * math.pi, 16, endpoint=False)])
    return toImg, np.linalg.inv(toImg), rpx

def score_at(x, y):
    r = math.hypot(x, y); a = (math.degrees(math.atan2(x, -y)) + 360) % 360
    seg = ORDER[int(((a + 9) % 360) // 18)]
    if r <= 7: return (25, 2)
    if r <= 17: return (25, 1)
    if r > 170: return (0, 1)
    if r >= 160: return (seg, 2)
    if 97 <= r <= 107: return (seg, 3)
    return (seg, 1)

def crop(img, cx, cy, side, out):
    half = side / 2
    return np.asarray(img.transform((out, out), Image.Transform.EXTENT, (cx - half, cy - half, cx + half, cy + half), Image.Resampling.BILINEAR))

# ── Build the squares ────────────────────────────────────────────────────────
samples = []   # (session, x uint8 [BIG,BIG,6], tip in BIG pixels, meta)
t0 = time.time()
for ydir in sorted(glob.glob(f"{ROOT}/*/*")):
    yml = os.path.join(ydir, "data.yaml")
    if not os.path.exists(yml): continue
    session = ydir.split("/")[-2]
    if sum(1 for s in samples if s[0] == session) >= MAX_PER_SESSION: continue
    d = yaml.safe_load(open(yml))
    for cam in d.get("cameras", []):
        cal = calib(cam, d["board"])
        if not cal: continue
        toImg, toBoard, rpx = cal
        side_big = SIDE * rpx * BIG / IN
        for t in d.get("dart_throws", []):
            n = t.get("throw_number", 0); hit = t.get("hit")
            if n < 1 or not hit or not hit.get("board_position"): continue
            bf = os.path.join(ydir, f"throw-{n-1}-{cam['name']}.jpg"); af = os.path.join(ydir, f"throw-{n}-{cam['name']}.jpg")
            if not (os.path.exists(bf) and os.path.exists(af)): continue
            bx, by = hit["board_position"]["x"] * 170, -hit["board_position"]["y"] * 170
            tx, ty = apply(toImg, (bx, by))
            B, A = Image.open(bf).convert("RGB"), Image.open(af).convert("RGB")
            x = np.concatenate([crop(B, tx, ty, side_big, BIG), crop(A, tx, ty, side_big, BIG)], axis=2)
            samples.append((session, x, (BIG / 2, BIG / 2), {"cam": cam["name"], "toBoard": toBoard.tolist(), "cx": tx, "cy": ty, "side": side_big,
                                                            "truth": (int(hit["segment"]), int(hit["multiplier"]))}))
print(f"{len(samples)} squares from {len({s[0] for s in samples})} sessions in {time.time()-t0:.0f}s", flush=True)

sessions = sorted({s[0] for s in samples}); random.shuffle(sessions)
test_s = set(sessions[: max(2, len(sessions) // 5)])
train = [s for s in samples if s[0] not in test_s]; test = [s for s in samples if s[0] in test_s]
print(f"train {len(train)}  test {len(test)} ({len(test_s)} held-out sessions)", flush=True)
json.dump(sorted(test_s), open(f"{OUT}/test-sessions.json", "w"))

def batch(items, jitter=True):
    xs, ys = [], []
    for _, x, (px, py), _m in items:
        if jitter:
            dx, dy = np.random.uniform(-JIT, JIT, 2) * IN
        else:
            dx = dy = 0.0
        ox = int(round((BIG - IN) / 2 + dx)); oy = int(round((BIG - IN) / 2 + dy))
        ox = min(max(ox, 0), BIG - IN); oy = min(max(oy, 0), BIG - IN)
        sq = x[oy:oy + IN, ox:ox + IN].astype(np.float32) / 255.0
        if jitter:
            sq = sq * np.random.uniform(0.75, 1.25) + np.random.uniform(-0.08, 0.08)
        xs.append(sq.transpose(2, 0, 1)); ys.append(((px - ox) / IN, (py - oy) / IN))
    return torch.tensor(np.stack(xs)).clamp(0, 1), torch.tensor(np.array(ys), dtype=torch.float32)

class Tip(nn.Module):
    def __init__(s):
        super().__init__()
        def blk(i, o, st): return nn.Sequential(nn.Conv2d(i, o, 3, st, 1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True))
        s.enc = nn.Sequential(blk(6, 32, 2), blk(32, 32, 1), blk(32, 64, 2), blk(64, 64, 1), blk(64, 96, 2), blk(96, 96, 1))  # 16x16
        s.up = nn.Sequential(nn.Upsample(scale_factor=2, mode="bilinear", align_corners=False), blk(96, 64, 1), blk(64, 64, 1))  # 32x32
        s.head = nn.Conv2d(64, 1, 1)
        g = (torch.arange(32).float() + 0.5) / 32
        s.register_buffer("gx", g.view(1, 1, 32).expand(1, 32, 32).reshape(1, -1))
        s.register_buffer("gy", g.view(1, 32, 1).expand(1, 32, 32).reshape(1, -1))
    def forward(s, x):
        h = s.head(s.up(s.enc(x))).flatten(1)   # [N, 1024]
        p = F.softmax(h, dim=1)
        # x, y of the tip (0..1) and how sure: the share of the heat within 2 cells of the peak.
        xy = torch.stack([(p * s.gx).sum(1), (p * s.gy).sum(1)], dim=1)
        near = ((s.gx - xy[:, :1]) ** 2 + (s.gy - xy[:, 1:2]) ** 2) <= (2.5 / 32) ** 2
        return torch.cat([xy, (p * near).sum(1, keepdim=True)], dim=1)

model = Tip(); opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
EPOCHS = int(os.environ.get("EPOCHS", "36")); BS = 64
steps = EPOCHS * math.ceil(len(train) / BS); sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=2e-3, total_steps=steps)
torch.set_num_threads(os.cpu_count() or 4)

def evaluate(items, jitter):
    if not items: return {"darts": 0}
    model.eval(); right = 0; errs = []
    with torch.no_grad():
        for i in range(0, len(items), 128):
            chunk = items[i:i + 128]
            # Fixed offsets for a fair, repeatable test.
            np.random.seed(i)
            x, y = batch(chunk, jitter=jitter)
            p = model(x)[:, :2].numpy()
            for (_, _, _, m), pp, yy in zip(chunk, p, y.numpy()):
                # Back to the full picture, then onto the board.
                side = m["side"] * IN / BIG
                ix = m["cx"] + (pp[0] - yy[0]) * side; iy = m["cy"] + (pp[1] - yy[1]) * side
                tb = np.array(m["toBoard"]) @ np.array([ix, iy, 1.0]); bx, by = tb[:2] / tb[2]
                tt = np.array(m["toBoard"]) @ np.array([m["cx"], m["cy"], 1.0]); tx, ty = tt[:2] / tt[2]
                errs.append(math.hypot(bx - tx, by - ty))
                if score_at(bx, by) == m["truth"] or (m["truth"][0] == 0 and score_at(bx, by)[0] == 0): right += 1
    model.train(); errs.sort()
    return {"darts": len(items), "right": round(right / max(1, len(items)), 3), "medianMm": round(errs[len(errs) // 2], 1), "p90Mm": round(errs[int(len(errs) * 0.9)], 1)}

hist = []
for ep in range(EPOCHS):
    random.shuffle(train); tot = 0
    for i in range(0, len(train), BS):
        x, y = batch(train[i:i + BS]); loss = F.smooth_l1_loss(model(x)[:, :2], y, beta=0.02)
        opt.zero_grad(); loss.backward(); opt.step(); sched.step(); tot += loss.item() * len(x)
    r = evaluate(test, jitter=True)
    hist.append({"epoch": ep + 1, "loss": round(tot / len(train), 5), **r}); print(hist[-1], flush=True)

final = {"test_centred": evaluate(test, jitter=False), "test_offset": evaluate(test, jitter=True),
         "by_camera": {k: evaluate([s for s in test if (s[3]["cam"].startswith("iphone")) == (k == "iphone")], jitter=True) for k in ("ring-cam", "iphone")},
         "train_darts": len(train), "test_darts": len(test), "epochs": EPOCHS, "history": hist,
         "square": {"in": IN, "side_of_radius": SIDE}, "data": "dartscribe by Ercan Akyurek, CC BY-SA 4.0"}
json.dump(final, open(f"{OUT}/train-results.json", "w"), indent=1)
print(json.dumps({k: v for k, v in final.items() if k != "history"}, indent=1))
model.eval()
torch.onnx.export(model, torch.zeros(1, 6, IN, IN), f"{OUT}/tip.onnx", input_names=["squares"], output_names=["tip"], opset_version=17, dynamic_axes={"squares": {0: "n"}, "tip": {0: "n"}}, dynamo=False)
print("onnx bytes", os.path.getsize(f"{OUT}/tip.onnx"))
