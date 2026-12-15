# Full caller pack, version B (Graeme's pick): excitement 1.0, copying our own lively calls.
# Each of SHARDS jobs makes its share, checks every clip with Whisper and remakes any it can't hear right (up to 6 takes).
import os, re, json, subprocess, torch, torchaudio as ta, whisper
from chatterbox.tts import ChatterboxTTS
ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()
def w(n):
    if n < 20: return ONES[n]
    if n < 100: return TENS[n // 10] + ("" if n % 10 == 0 else "-" + ONES[n % 10])
    return "one hundred" + ("" if n % 100 == 0 else " and " + w(n % 100))
lines = {"score_0": "No score!"}
for n in range(1, 181):
    t = w(n); lines[f"score_{n}"] = t[0].upper() + t[1:] + "!"
lines["score_180"] = "One hundred and eighty!"
for n in range(2, 171):
    if n in {169, 168, 166, 165, 163, 162, 159}: continue
    lines[f"require_{n}"] = f"You require {w(n)}!"
lines.update({
    "game_on": "Game on!", "game_shot": "Game shot!", "game_shot_leg": "Game shot, and the leg!",
    "game_shot_first_leg": "Game shot, and the first leg!", "game_shot_set": "Game shot, and the set!",
    "game_shot_match": "Game shot, and the match!", "leg_shot": "Leg shot!", "last_leg": "Last leg. Game on!",
    "to_throw_first": "to throw first. Game on!", "bull_up": "Closest to the bull throws first!",
    "bull_50": "Bullseye!", "bull_25": "Outer bull!", "nine_darter": "Nine dart finish!",
})
for b in (3, 5, 7, 9, 11, 13): lines[f"best_of_{b}"] = f"Best of {w(b)} legs!"
# Player names: spoken spelling (Graeme is said as "Graham", Sean as "Shawn").
for k, n in {"graeme": "Graham", "sean": "Shawn", "richard": "Richard", "ryan": "Ryan", "robert": "Robert", "cavan": "Cavan",
             "kyle": "Kyle", "ronnie": "Ronnie", "jamie": "Jamie", "cameron": "Cameron", "scott": "Scott", "aiden": "Aiden",
             "brodie": "Brodie", "joanna": "Joanna", "roddie": "Roddie"}.items():
    lines[f"name_{k}"] = f"{n},"
shard, shards = int(os.environ["SHARD"]), int(os.environ["SHARDS"])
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
    if key.startswith("name_"): return d < 1.2 and len(text.split()) <= 2
    keep = [w for w in re.findall(r"[a-z]+", want.lower()) if len(w) > 2]
    return sum(w in text.lower() for w in keep) >= max(1, len(keep) - 1)
m = ChatterboxTTS.from_pretrained(device="cpu")
os.makedirs("voice-lab/packb", exist_ok=True)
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
            subprocess.run(["cp", "/tmp/try.mp3", f"voice-lab/packb/{key}.mp3"], check=True)
            report[key] = {"heard": text, "secs": round(d, 2), "ok": good, "seed": seed}
            break
json.dump(report, open(f"voice-lab/packb/report_{shard}.json", "w"), indent=1)
if shard == 0: json.dump(lines, open("voice-lab/packb/lines.json", "w"), indent=1)
