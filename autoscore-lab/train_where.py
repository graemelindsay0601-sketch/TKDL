"""
Autoscore lab: the "where's the new dart" model (dartscribe data, Ercan Akyurek, CC BY-SA 4.0).

Both pictures (before and after the dart) are straightened onto the board using the calibration: a face-on 256 x 256
view covering 1.25x the double ring, whatever phone or angle took them. In that view the tip's spot is exactly where
it landed on the board. The model looks at both and says where the new dart's tip is (x, y in 0..1 of the view).
The tip model (train.py) then pinpoints it in the real picture. Same 80/20 session split as train.py.
Writes autoscore-lab/out/where.onnx and where-results.json.
"""
import os, glob, json, math, random, time
import numpy as np, yaml, cv2
import torch, torch.nn as nn, torch.nn.functional as F
from train_common import calib, score_at, board_view, VIEW, VIEW_R

random.seed(7); np.random.seed(7); torch.manual_seed(7)
ROOT = "data/throws"; OUT = "out"
test_s = set(json.load(open(f"{OUT}/test-sessions.json"))) if os.path.exists(f"{OUT}/test-sessions.json") else None

samples = []
t0 = time.time()
for ydir in sorted(glob.glob(f"{ROOT}/*/*")):
    yml = os.path.join(ydir, "data.yaml")
    if not os.path.exists(yml): continue
    session = ydir.split("/")[-2]
    d = yaml.safe_load(open(yml))
    for cam in d.get("cameras", []):
        cal = calib(cam, d["board"])
        if not cal: continue
        toImg = cal[0]
        for t in d.get("dart_throws", []):
            n = t.get("throw_number", 0); hit = t.get("hit")
            if n < 1 or not hit or not hit.get("board_position"): continue
            bf = os.path.join(ydir, f"throw-{n-1}-{cam['name']}.jpg"); af = os.path.join(ydir, f"throw-{n}-{cam['name']}.jpg")
            if not (os.path.exists(bf) and os.path.exists(af)): continue
            B, A = cv2.imread(bf), cv2.imread(af)
            x = np.concatenate([board_view(B, toImg), board_view(A, toImg)], axis=2)  # VIEW x VIEW x 6, BGR
            bx, by = hit["board_position"]["x"] * 170, -hit["board_position"]["y"] * 170
            u, v = (bx / VIEW_R + 1) / 2, (by / VIEW_R + 1) / 2
            samples.append((session, x, (u, v), {"truth": (int(hit["segment"]), int(hit["multiplier"])), "cam": cam["name"]}))
print(f"{len(samples)} views in {time.time()-t0:.0f}s", flush=True)
if test_s is None:
    ss = sorted({s[0] for s in samples}); random.shuffle(ss); test_s = set(ss[: max(2, len(ss) // 5)])
train = [s for s in samples if s[0] not in test_s]; test = [s for s in samples if s[0] in test_s]
print(f"train {len(train)} test {len(test)}", flush=True)

def batch(items, aug=True):
    xs, ys = [], []
    for _, x, (u, v), _m in items:
        im = x.astype(np.float32) / 255.0
        if aug:
            # Spin the board (any number can be at the top) and vary the light.
            k = random.randrange(4)
            im = np.rot90(im, k, axes=(0, 1)).copy()
            for _ in range(k): u, v = v, 1 - u   # np.rot90 turns the picture anticlockwise
            im = np.clip(im * np.random.uniform(0.7, 1.3) + np.random.uniform(-0.1, 0.1), 0, 1)
        xs.append(im.transpose(2, 0, 1)); ys.append((u, v))
    return torch.tensor(np.stack(xs)), torch.tensor(np.array(ys), dtype=torch.float32)

class Where(nn.Module):
    def __init__(s):
        super().__init__()
        def blk(i, o, st): return nn.Sequential(nn.Conv2d(i, o, 3, st, 1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True))
        s.e1 = nn.Sequential(blk(6, 24, 2), blk(24, 24, 1))          # 128
        s.e2 = nn.Sequential(blk(24, 48, 2), blk(48, 48, 1))         # 64
        s.e3 = nn.Sequential(blk(48, 96, 2), blk(96, 96, 1))         # 32
        s.e4 = nn.Sequential(blk(96, 128, 2), blk(128, 128, 1), blk(128, 128, 1))  # 16
        s.d3 = nn.Sequential(blk(128 + 96, 96, 1))                   # 32
        s.d2 = nn.Sequential(blk(96 + 48, 64, 1))                    # 64
        s.head = nn.Conv2d(64, 1, 1)
        g = (torch.arange(64).float() + 0.5) / 64
        s.register_buffer("gx", g.view(1, 1, 64).expand(1, 64, 64).reshape(1, -1))
        s.register_buffer("gy", g.view(1, 64, 1).expand(1, 64, 64).reshape(1, -1))
    def forward(s, x):
        a = s.e1(x); b = s.e2(a); c = s.e3(b); d = s.e4(c)
        c2 = s.d3(torch.cat([F.interpolate(d, scale_factor=2, mode="bilinear", align_corners=False), c], 1))
        b2 = s.d2(torch.cat([F.interpolate(c2, scale_factor=2, mode="bilinear", align_corners=False), b], 1))
        p = F.softmax(s.head(b2).flatten(1), dim=1)
        xy = torch.stack([(p * s.gx).sum(1), (p * s.gy).sum(1)], dim=1)
        near = ((s.gx - xy[:, :1]) ** 2 + (s.gy - xy[:, 1:2]) ** 2) <= (3.0 / 64) ** 2
        return torch.cat([xy, (p * near).sum(1, keepdim=True)], dim=1)

model = Where(); EPOCHS = int(os.environ.get("WHERE_EPOCHS", "24")); BS = 32
opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=2e-3, total_steps=EPOCHS * math.ceil(len(train) / BS))
torch.set_num_threads(os.cpu_count() or 4)

def evaluate(items):
    if not items: return {"darts": 0}
    model.eval(); right = 0; within = 0; errs = []
    with torch.no_grad():
        for i in range(0, len(items), 64):
            ch = items[i:i + 64]; x, y = batch(ch, aug=False); p = model(x)[:, :2].numpy()
            for (_, _, (u, v), m), pp in zip(ch, p):
                bx, by = (pp[0] * 2 - 1) * VIEW_R, (pp[1] * 2 - 1) * VIEW_R
                tx, ty = (u * 2 - 1) * VIEW_R, (v * 2 - 1) * VIEW_R
                e = math.hypot(bx - tx, by - ty); errs.append(e); within += e < 30
                if score_at(bx, by) == m["truth"]: right += 1
    model.train(); errs.sort()
    return {"darts": len(items), "right": round(right / len(items), 3), "within30mm": round(within / len(items), 3), "medianMm": round(errs[len(errs) // 2], 1), "p90Mm": round(errs[int(len(errs) * .9)], 1)}

hist = []
for ep in range(EPOCHS):
    random.shuffle(train); tot = 0
    for i in range(0, len(train), BS):
        x, y = batch(train[i:i + BS]); loss = F.smooth_l1_loss(model(x)[:, :2], y, beta=0.01)
        opt.zero_grad(); loss.backward(); opt.step(); sched.step(); tot += loss.item() * len(x)
    r = evaluate(test); hist.append({"epoch": ep + 1, "loss": round(tot / len(train), 5), **r}); print(hist[-1], flush=True)

final = {"test": evaluate(test), "by_camera": {k: evaluate([s for s in test if s[3]["cam"].startswith("iphone") == (k == "iphone")]) for k in ("ring-cam", "iphone")},
         "train": len(train), "history": hist, "view": {"size": VIEW, "radiusMm": VIEW_R}}
json.dump(final, open(f"{OUT}/where-results.json", "w"), indent=1)
print(json.dumps({k: v for k, v in final.items() if k != "history"}, indent=1))
model.eval()
torch.onnx.export(model, torch.zeros(1, 6, VIEW, VIEW), f"{OUT}/where.onnx", input_names=["views"], output_names=["where"], opset_version=17,
                  dynamic_axes={"views": {0: "n"}, "where": {0: "n"}}, dynamo=False)
print("onnx bytes", os.path.getsize(f"{OUT}/where.onnx"))
