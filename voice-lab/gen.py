# Voice lab: makes a few caller lines with Chatterbox (MIT licence), cloned from the Daniel B clip.
import torchaudio as ta, os
from chatterbox.tts import ChatterboxTTS
m = ChatterboxTTS.from_pretrained(device="cpu")
lines = {"180": "One hundred and eighty!", "140": "One hundred and forty!", "60": "Sixty.", "noscore": "No score.",
         "req121": "Graeme, you require one hundred and twenty-one.", "gameshot": "Game shot, and the leg!", "gameon": "Game on!"}
os.makedirs("voice-lab/out", exist_ok=True)
for ex in (0.5, 0.8):
    for k, t in lines.items():
        w = m.generate(t, audio_prompt_path="voice-lab/ref_daniel.wav", exaggeration=ex, cfg_weight=0.4 if ex > 0.6 else 0.5)
        ta.save(f"voice-lab/out/ex{int(ex*10)}_{k}.wav", w, m.sr)
