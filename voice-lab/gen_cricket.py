# Cricket and other games: extra calls, version B (Graeme's pick): excitement 1.0, copying our own lively calls.
# Each of SHARDS jobs makes its share, checks every clip with Whisper and remakes any it can't hear right (up to 6 takes).
import os, re, json, subprocess, torch, torchaudio as ta, whisper
from chatterbox.tts import ChatterboxTTS
ONES = "zero one two three four five six seven eight nine".split()
lines = {}
for n, w in enumerate(ONES):
    if n == 0: continue
    lines[f"marks_{n}"] = ("One mark!" if n == 1 else f"{w.capitalize()} marks!")
for t, w in [(15, "Fifteens"), (16, "Sixteens"), (17, "Seventeens"), (18, "Eighteens"), (19, "Nineteens"), (20, "Twenties")]:
    lines[f"closed_{t}"] = f"{w} closed!"
lines["closed_bull"] = "Bull closed!"
lines["white_horse"] = "White horse!"
lines["round_the_board"] = "Round the board!"
lines["bullseye_finish"] = "Bullseye to finish!"
shard, shards = int(os.environ.get("SHARD", "0")), int(os.environ.get("SHARDS", "1"))
keys = sorted(lines)[shard::shards]
asr = whisper.load_model("small.en")
W = {w: i for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split())}
T = {w: (i + 2) * 10 for i, w in enumerate("twenty thirty forty fifty sixty seventy eighty ninety".split())}
def nums(text):
    t = text.lower().replace("-", " ").replace(",", "")
    out, cur, seen = [], 0, False
    for tok in re.findall(r"[a-z]+|\d+", t):
        if tok.isdigit(): out.append(int(tok)); continue
        if tok in W: cur += W[tok]; seen = True
        elif tok in T: cur += T[tok]; seen = True
        elif tok == "hundred": cur = (cur or 1) * 100; seen = True
        elif tok in ("and", "a") and seen: continue
        elif seen: out.append(cur); cur, seen = 0, False
    if seen: out.append(cur)
    return out
def heard(path): return asr.transcribe(path, language="en", fp16=False, temperature=0)["text"].strip()
def dur(path): return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path]))
def ok(key, text, d):
    want = lines[key]; words = max(1, len(want.replace("-", " ").split()))
    if d > 0.75 + 0.55 * words: return False          # too long: extra noise or babble
    if key.startswith(("score_", "require_")):
        n = int(key.split("_")[1])
        if n == 0: return "no score" in text.lower()
        return n in nums(text)
    if key.startswith("marks_"): return int(key.split("_")[1]) in nums(text) and "mark" in text.lower()
    if key.startswith("closed_"):
        t = key.split("_")[1]; stem = {"15": "fifteen", "16": "sixteen", "17": "seventeen", "18": "eighteen", "19": "nineteen", "20": "twent", "bull": "bull"}[t]
        return "clos" in text.lower() and (stem in text.lower() or t in text)
    keep = [w for w in re.findall(r"[a-z]+", want.lower()) if len(w) > 2]
    return sum(w in text.lower() for w in keep) >= max(1, len(keep) - 1)
m = ChatterboxTTS.from_pretrained(device="cpu")
os.makedirs("voice-lab/packc", exist_ok=True)
report = {}
for key in keys:
    for seed in (7, 11, 23, 42, 99, 123):
        torch.manual_seed(seed)
        wav = m.generate(lines[key], audio_prompt_path="voice-lab/ref_lively.wav", exaggeration=1.0, cfg_weight=0.3)
        ta.save("/tmp/x.wav", wav, m.sr)
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", "/tmp/x.wav", "-af",
                        "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,apad=pad_dur=0.08,loudnorm=I=-15",
                        "-ar", "24000", "-ac", "1", "-b:a", "80k", "/tmp/try.mp3"], check=True)
        text, d = heard("/tmp/try.mp3"), dur("/tmp/try.mp3")
        good = ok(key, text, d)
        if good or seed == 123:
            subprocess.run(["cp", "/tmp/try.mp3", f"voice-lab/packc/{key}.mp3"], check=True)
            report[key] = {"heard": text, "secs": round(d, 2), "ok": good, "seed": seed}
            break
json.dump(report, open(f"voice-lab/packc/report_{shard}.json", "w"), indent=1)
if shard == 0: json.dump(lines, open("voice-lab/packc/lines.json", "w"), indent=1)
