# Full caller pack in the "lively" voice (Chatterbox, MIT licence), cloned from the Daniel B clip.
# Run as one of SHARDS jobs: SHARD=n picks every SHARDS-th line so the jobs share the work.
import os, json, subprocess, torch, torchaudio as ta
from chatterbox.tts import ChatterboxTTS
ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()
def w(n):
    if n < 20: return ONES[n]
    if n < 100: return TENS[n // 10] + ("" if n % 10 == 0 else "-" + ONES[n % 10])
    return "one hundred" + ("" if n % 100 == 0 else " and " + w(n % 100))
lines = {"score_0": "No score."}
for n in range(1, 181):
    t = w(n); lines[f"score_{n}"] = t[0].upper() + t[1:] + ("!" if n >= 100 else ".")
lines["score_180"] = "One hundred and eighty!"
for n in range(2, 171):
    if n in {169, 168, 166, 165, 163, 162, 159}: continue
    lines[f"require_{n}"] = f"You require {w(n)}."
lines.update({
    "game_on": "Game on!", "game_shot": "Game shot!", "game_shot_leg": "Game shot, and the leg!",
    "game_shot_first_leg": "Game shot, and the first leg!", "game_shot_set": "Game shot, and the set!",
    "game_shot_match": "Game shot, and the match!", "leg_shot": "Leg shot!", "last_leg": "Last leg. Game on!",
    "to_throw_first": "to throw first. Game on!", "bull_up": "Closest to the bull throws first.",
    "bull_50": "Bullseye!", "bull_25": "Outer bull.", "nine_darter": "Nine dart finish!",
})
for b in (3, 5, 7, 9, 11, 13): lines[f"best_of_{b}"] = f"Best of {w(b)} legs."
# Player names: spoken spelling (Graeme is said as "Graham", Sean as "Shawn").
for k, n in {"graeme": "Graham", "sean": "Shawn", "richard": "Richard", "ryan": "Ryan", "robert": "Robert", "cavan": "Cavan",
             "kyle": "Kyle", "ronnie": "Ronnie", "jamie": "Jamie", "cameron": "Cameron", "scott": "Scott", "aiden": "Aiden",
             "brodie": "Brodie", "joanna": "Joanna", "roddie": "Roddie"}.items():
    lines[f"name_{k}"] = f"{n},"
shard, shards = int(os.environ["SHARD"]), int(os.environ["SHARDS"])
keys = sorted(lines)[shard::shards]
m = ChatterboxTTS.from_pretrained(device="cpu")
os.makedirs("voice-lab/pack", exist_ok=True)
for key in keys:
    torch.manual_seed(7)
    wav = m.generate(lines[key], audio_prompt_path="voice-lab/ref_daniel.wav", exaggeration=0.8, cfg_weight=0.4)
    ta.save("/tmp/x.wav", wav, m.sr)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", "/tmp/x.wav", "-af",
                    "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,apad=pad_dur=0.08,loudnorm=I=-16",
                    "-ar", "24000", "-ac", "1", "-b:a", "80k", f"voice-lab/pack/{key}.mp3"], check=True)
if shard == 0: json.dump(lines, open("voice-lab/pack/lines.json", "w"), indent=1)
