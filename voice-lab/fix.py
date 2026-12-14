# Checks every clip with speech recognition (Whisper), then remakes the ones that came out wrong:
# up to 5 fresh takes each, keeping the first one Whisper hears correctly at a sensible length.
import os, re, json, glob, subprocess, torch, torchaudio as ta, whisper
asr = whisper.load_model("small.en")
lines = json.load(open("voice-lab/pack/lines.json"))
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
report, bad = {}, []
for key in sorted(lines):
    p = f"voice-lab/pack/{key}.mp3"; text = heard(p); d = dur(p)
    report[key] = {"heard": text, "secs": round(d, 2), "ok": ok(key, text, d)}
    if not report[key]["ok"]: bad.append(key)
print("bad", len(bad), bad)
from chatterbox.tts import ChatterboxTTS
m = ChatterboxTTS.from_pretrained(device="cpu")
for key in bad:
    for seed in (11, 23, 42, 99, 123):
        torch.manual_seed(seed)
        wav = m.generate(lines[key], audio_prompt_path="voice-lab/ref_daniel.wav", exaggeration=0.8, cfg_weight=0.4)
        ta.save("/tmp/x.wav", wav, m.sr)
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", "/tmp/x.wav", "-af",
                        "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,apad=pad_dur=0.08,loudnorm=I=-16",
                        "-ar", "24000", "-ac", "1", "-b:a", "80k", "/tmp/try.mp3"], check=True)
        text, d = heard("/tmp/try.mp3"), dur("/tmp/try.mp3")
        if ok(key, text, d):
            subprocess.run(["cp", "/tmp/try.mp3", f"voice-lab/pack/{key}.mp3"], check=True)
            report[key].update({"fixed": True, "heard_after": text, "secs_after": round(d, 2), "seed": seed}); break
    else:
        report[key]["fixed"] = False
json.dump(report, open("voice-lab/pack/report.json", "w"), indent=1)
