"""Board found from its colours (classic.py, same method as the app) vs the hand-marked board, on held-out sessions."""
import os, glob, json, math, random, yaml, numpy as np, cv2
from train_common import calib, score_at, apply
from classic import find
import onnxruntime as ort
SESS = ort.InferenceSession("models/board81.onnx")
R4 = [170., 162., 107., 99.]
STD = np.array([(0., 0.)] + [(r * math.sin(math.radians(i * 18 + 9)), -r * math.cos(math.radians(i * 18 + 9))) for i in range(20) for r in R4])
def wp(M, p): q = np.c_[p, np.ones(len(p))] @ M.T; return q[:, :2] / q[:, 2:3]
def fit_h(src, dst):
    A = []
    for (x, y), (u, v) in zip(src, dst): A.append([x, y, 1, 0, 0, 0, -u * x, -u * y, -u]); A.append([0, 0, 0, x, y, 1, -v * x, -v * y, -v])
    _, _, Vt = np.linalg.svd(np.array(A)); H = Vt[-1].reshape(3, 3); return H / H[2, 2]
def robust(pts):
    keep = np.ones(81, bool)
    for _ in range(3):
        H = fit_h(STD[keep], pts[keep]); res = np.linalg.norm(wp(H, STD) - pts, axis=1); r = np.median(res[keep]); nk = res < max(2.5 * r, 1.5)
        if nk.sum() < 12: break
        keep = nk
    return H
def model_find(img):
    S = 256; h, w = img.shape[:2]
    def run(M):
        x = cv2.warpPerspective(img, M, (S, S), borderValue=(0, 0, 0))[:, :, ::-1].astype(np.float32).transpose(2, 0, 1)[None] / 255
        return wp(np.linalg.inv(M), SESS.run(None, {"image": np.ascontiguousarray(x)})[0][0] * S)
    k = S / max(h, w); H = robust(run(np.array([[k, 0, (S - w * k) / 2], [0, k, (S - h * k) / 2], [0, 0, 1.]])))
    p = wp(H, STD); lo, hi = p.min(0), p.max(0); c = (lo + hi) / 2; k = S / (max(hi - lo) / 0.78)
    return robust(run(np.array([[k, 0, S / 2 - k * c[0]], [0, k, S / 2 - k * c[1]], [0, 0, 1.]])))
def rot(a): c, s_ = math.cos(a), math.sin(a); return np.array([[c, -s_, 0], [s_, c, 0], [0, 0, 1.]])
random.seed(5); OUT = "out"; test_s = set(json.load(open(f"{OUT}/test-sessions.json")))
PTS5 = [(0, 0), (0, -170), (170, 0), (0, 170), (-170, 0)]
res = {}
for ydir in sorted(glob.glob("data/throws/*/*")):
    yml = os.path.join(ydir, "data.yaml"); session = ydir.split("/")[-2]
    if session not in test_s or not os.path.exists(yml): continue
    d = yaml.safe_load(open(yml))
    for cam in d.get("cameras", []):
        cal = calib(cam, d["board"])
        if not cal: continue
        files = sorted(glob.glob(os.path.join(ydir, f"throw-*-{cam['name']}.jpg")))[:4]
        darts = [(t["hit"]["board_position"]["x"] * 170, -t["hit"]["board_position"]["y"] * 170) for t in d.get("dart_throws", []) if t.get("hit") and t["hit"].get("board_position")]
        kind = "iphone" if cam["name"].startswith("iphone") else "ring-cam"
        for f in files:
            im = cv2.imread(f); h, w = im.shape[:2]; k = min(1.0, 512 / max(h, w))
            if k < 1: im = cv2.resize(im, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA)
            toImg = np.diag([k, k, 1.0]) @ cal[0]; r = res.setdefault(kind, {"frames": 0, "found": 0, "errs": [], "right": 0, "darts": 0, "sure": 0})
            r["frames"] += 1
            out = find(im)
            if out is None: continue
            Hc, cc, _ = out; r["found"] += 1
            if cc < 0.5: continue
            # Same rings, every way round the colours allow (two segments apart).
            turns = [Hc @ rot(math.radians(36 * j)) for j in range(10)]
            truth20 = apply(toImg, (0, -170))
            geo = min(turns, key=lambda T: np.hypot(*(apply(T, (0, -170)) - truth20)))     # best possible way round
            Hm = model_find(im); m20 = apply(Hm, (0, -170))
            combo = min(turns, key=lambda T: np.hypot(*(apply(T, (0, -170)) - m20)))     # way round the model says
            for name, HH in (("colourGeometry", geo), ("model", Hm), ("colour+model", combo)):
                q = r.setdefault(name, {"errs": [], "right": 0, "darts": 0}); tI = np.linalg.inv(toImg); HHi = np.linalg.inv(HH)
                for p in PTS5:
                    mm = apply(tI, apply(HH, p)); q["errs"].append(float(np.hypot(mm[0] - p[0], mm[1] - p[1])))
                for (bx, by) in darts[:12]:
                    mm = apply(HHi, apply(toImg, (bx, by))); q["darts"] += 1; q["right"] += score_at(mm[0], mm[1]) == score_at(bx, by)
            H = Hc
            r["sure"] += 1; tInv = np.linalg.inv(toImg)
            for p in PTS5:
                mm = apply(tInv, apply(H, p)); r["errs"].append(float(np.hypot(mm[0] - p[0], mm[1] - p[1])))
            Hi = np.linalg.inv(H)
            for (bx, by) in darts[:12]:
                mm = apply(Hi, apply(toImg, (bx, by))); r["darts"] += 1; r["right"] += score_at(mm[0], mm[1]) == score_at(bx, by)
summary = {}
for kind, r in res.items():
    e = sorted(r["errs"]) or [float("nan")]
    summary[kind] = {"frames": r["frames"], "sureFrames": r["sure"], "pointMedianMm": round(e[len(e) // 2], 2), "pointP90Mm": round(e[int(len(e) * .9)], 2),
                     "dartsSameScore": round(r["right"] / max(1, r["darts"]), 4), "darts": r["darts"]}
    for name in ("colourGeometry", "model", "colour+model"):
        q = r.get(name)
        if not q: continue
        e = sorted(q["errs"]); summary[kind][name] = {"pointMedianMm": round(e[len(e) // 2], 2), "pointP90Mm": round(e[int(len(e) * .9)], 2), "pointMaxMm": round(e[-1], 1), "dartsSameScore": round(q["right"] / max(1, q["darts"]), 4)}
print(json.dumps(summary, indent=1)); json.dump(summary, open(f"{OUT}/colour-results.json", "w"), indent=1)
