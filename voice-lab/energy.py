# Voice lab: more energy. Same test lines in four versions so Graeme can pick.
#  A: excitement turned up (exaggeration 1.0), copying the Daniel B clip
#  B: excitement turned up, copying our own lively calls (180, game shot...) so it learns the energy
#  C: B plus a slightly higher pitch and punchier sound
#  D: excitement turned right up (1.3) copying our lively calls
import os, subprocess, torch, torchaudio as ta
from chatterbox.tts import ChatterboxTTS
m = ChatterboxTTS.from_pretrained(device="cpu")
lines = ["Graham, to throw first. Game on!", "Sixty!", "One hundred!", "Twenty-six!", "One hundred and forty!", "No score!",
         "One hundred and eighty!", "Shawn,", "You require thirty-two!", "Game shot, and the match!"]
cfgs = {"A": ("voice-lab/ref_daniel.wav", 1.0, 0.3), "B": ("voice-lab/ref_lively.wav", 1.0, 0.3), "D": ("voice-lab/ref_lively.wav", 1.3, 0.3)}
os.makedirs("voice-lab/energy", exist_ok=True)
def finish(src, dst, extra=""):
    af = "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,apad=pad_dur=0.08" + extra + ",loudnorm=I=-15"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", src, "-af", af, "-ar", "24000", "-ac", "1", "-b:a", "96k", dst], check=True)
for name, (ref, ex, cfg) in cfgs.items():
    for i, t in enumerate(lines):
        torch.manual_seed(7)
        w = m.generate(t, audio_prompt_path=ref, exaggeration=ex, cfg_weight=cfg)
        ta.save("/tmp/x.wav", w, m.sr)
        finish("/tmp/x.wav", f"voice-lab/energy/{name}_{i:02d}.mp3")
        if name == "B":  # C = B, pitched up a touch (about a semitone, same speed) and compressed harder
            finish("/tmp/x.wav", f"voice-lab/energy/C_{i:02d}.mp3",
                   ",asetrate=24000*1.06,atempo=1/1.06,aresample=24000,acompressor=threshold=-20dB:ratio=4:attack=3:release=80:makeup=2")
