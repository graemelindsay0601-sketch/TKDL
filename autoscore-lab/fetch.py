"""Download the throw folders of the dartscribe dataset (Ercan Akyurek, CC BY-SA 4.0) to autoscore-lab/data."""
from huggingface_hub import snapshot_download
p = snapshot_download("geforcefan/dartscribe", repo_type="dataset", allow_patterns=["throws/**"], local_dir="autoscore-lab/data", max_workers=16)
print("downloaded to", p)
