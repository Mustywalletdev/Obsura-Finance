"""Transcribe a sound file with Whisper. Usage: python3 wh.py file [...]"""
import subprocess, sys, numpy as np
from faster_whisper import WhisperModel

model = WhisperModel("small.en", compute_type="int8")


def words(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ar", "16000", "-ac", "1", "-f", "s16le", "-"], capture_output=True).stdout
    segments, _ = model.transcribe(np.frombuffer(raw, np.int16).astype(np.float32) / 32768, word_timestamps=True)
    return [w for s in segments for w in s.words]


if __name__ == "__main__":
    for path in sys.argv[1:]:
        print(path, "|", "".join(w.word for w in words(path)).strip())
