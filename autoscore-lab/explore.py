"""Autoscore lab, step 1: map out the dartscribe dataset and keep a small sample.
Data: dartscribe by Ercan Akyurek (huggingface.co/datasets/geforcefan/dartscribe), CC BY-SA 4.0."""
import os, json, collections, shutil
from huggingface_hub import HfApi, hf_hub_download
from PIL import Image

REPO = "geforcefan/dartscribe"
OUT = "autoscore-lab/out"
os.makedirs(OUT, exist_ok=True)
files = HfApi().list_repo_files(REPO, repo_type="dataset")
info = {"files": len(files), "top": dict(collections.Counter(f.split("/")[0] for f in files))}
boards = sorted({f.split("/")[1] for f in files if f.startswith("boards/") and f.count("/") >= 2})
groups = sorted({"/".join(f.split("/")[1:3]) for f in files if f.startswith("throws/") and f.count("/") >= 3})
info.update(boards=len(boards), sessions=len({g.split("/")[0] for g in groups}), groups=len(groups))
info["throw_file_kinds"] = dict(collections.Counter(os.path.basename(f).rsplit("-", 1)[0] for f in files if f.startswith("throws/")).most_common(30))
info["sample_paths"] = [f for f in files if f.startswith("throws/")][:80]
info["board_paths"] = [f for f in files if f.startswith("boards/")][:20]
json.dump(info, open(f"{OUT}/manifest.json", "w"), indent=1)

def grab(path, dest):
    p = hf_hub_download(REPO, path, repo_type="dataset")
    if path.endswith((".jpg", ".png")):
        im = Image.open(p); print(path, im.size); im.save(dest, quality=90)
    else: shutil.copy(p, dest)

for f in files:
    if f.lower() == "readme.md": grab(f, f"{OUT}/README.md")
seen, picked = set(), []
for g in groups:
    s = g.split("/")[0]
    if s in seen: continue
    seen.add(s); picked.append(g)
    if len(picked) >= 3: break
for g in picked:
    d = f"{OUT}/throws/{g.replace('/', '__')}"; os.makedirs(d, exist_ok=True)
    for f in files:
        if f.startswith(f"throws/{g}/"): grab(f, f"{d}/{os.path.basename(f)}")
for b in boards[:2]:
    d = f"{OUT}/boards/{b}"; os.makedirs(d, exist_ok=True)
    for f in files:
        if f.startswith(f"boards/{b}/"): grab(f, f"{d}/{os.path.basename(f)}")
print(json.dumps({k: v for k, v in info.items() if k not in ("sample_paths", "board_paths")}, indent=1))
