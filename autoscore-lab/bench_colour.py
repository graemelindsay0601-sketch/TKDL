"""Board found from its colours (classic.py, same method as the app) vs the hand-marked board, on held-out sessions."""
import os, glob, json, math, random, yaml, numpy as np, cv2
from train_common import calib, score_at, apply
from classic import find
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
            H, cc, _ = out; r["found"] += 1
            if cc < 0.5: continue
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
print(json.dumps(summary, indent=1)); json.dump(summary, open(f"{OUT}/colour-results.json", "w"), indent=1)
