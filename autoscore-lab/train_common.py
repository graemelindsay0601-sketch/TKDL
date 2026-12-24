"""Shared by the autoscore lab's training scripts: calibration from the 81 labelled board points, scoring, and the
straightened face-on board view. Data: dartscribe by Ercan Akyurek, CC BY-SA 4.0."""
import math
import numpy as np, cv2

ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]
VIEW = 256            # the face-on view, pixels
VIEW_R = 170 * 1.25   # it covers this radius in mm (a bit past the double ring)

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
    """(board mm -> picture px, picture px -> board mm, board radius in px), or None."""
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

def view_to_board():
    """3x3: face-on view pixel -> board mm (pixel centres)."""
    k = 2 * VIEW_R / VIEW
    return np.array([[k, 0, k / 2 - VIEW_R], [0, k, k / 2 - VIEW_R], [0, 0, 1.0]])

def board_view(img_bgr, toImg):
    """The face-on view (VIEW x VIEW, RGB uint8) of a picture with this calibration."""
    M = toImg @ view_to_board()   # view px -> picture px
    out = cv2.warpPerspective(img_bgr, M, (VIEW, VIEW), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_CONSTANT)
    return cv2.cvtColor(out, cv2.COLOR_BGR2RGB)
