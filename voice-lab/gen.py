# Voice lab: player-name calls in the lively voice (Chatterbox, MIT licence), cloned from the Daniel B clip.
import torchaudio as ta, os
from chatterbox.tts import ChatterboxTTS
m = ChatterboxTTS.from_pretrained(device="cpu")
# Spoken spelling for each name (the written name can mislead the voice).
names = {"graeme_a": "Graeme", "graeme_b": "Graham", "graeme_c": "Gray-um", "graeme_d": "Grame",
         "sean": "Shawn", "richard": "Richard", "ryan": "Ryan", "robert": "Robert", "cavan": "Cavan", "kyle": "Kyle",
         "ronnie": "Ronnie", "jamie": "Jamie", "cameron": "Cameron", "scott": "Scott", "aiden": "Aiden",
         "brodie": "Brodie", "joanna": "Joanna", "roddie": "Roddie"}
os.makedirs("voice-lab/out", exist_ok=True)
for k, n in names.items():
    w = m.generate(f"{n}, you require forty.", audio_prompt_path="voice-lab/ref_daniel.wav", exaggeration=0.8, cfg_weight=0.4)
    ta.save(f"voice-lab/out/name_{k}.wav", w, m.sr)
