"""Checks demo.mp4: format, loudness, captions, and what Whisper hears against the script. Usage: python3 check.py"""
import json, re, subprocess
from wh import words


def run(*args):
    done = subprocess.run(args, capture_output=True, text=True)
    return done.stdout + done.stderr


probe = json.loads(run("ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", "demo.mp4"))
video, audio = probe["streams"]
print("video", video["codec_name"], video["profile"], video["width"], video["height"], video["r_frame_rate"], video["pix_fmt"])
print("audio", audio["codec_name"], audio["sample_rate"], audio["bit_rate"])
print("length", probe["format"]["duration"], "video", video["duration"], "audio", audio["duration"], "MB", int(probe["format"]["size"]) // 10**6)
data = open("demo.mp4", "rb").read()
print("faststart", 0 < data.find(b"moov") < data.find(b"mdat"))
loud = run("ffmpeg", "-hide_banner", "-i", "demo.mp4", "-vn", "-af", "ebur128=peak=true", "-f", "null", "-")
print("loudness", re.findall(r"I:\s+(\S+) LUFS", loud)[-1], "peak", re.findall(r"Peak:\s+(\S+) dBFS", loud)[-1])

SAME = {"absura": "obsura", "obscura": "obsura", "abscura": "obsura", "1000": "thousand", "600": "six hundred", "$600": "six hundred"}


def clean(text):
    text = re.sub(r"(?<=\d),(?=\d)", "", text.lower().replace("u.s.", "us").replace("a thousand", "1000"))
    tokens = re.findall(r"[$a-z0-9']+", text)
    return " ".join(SAME.get(t, t) for t in tokens).split()


scenes = json.load(open("scenes.json"))
real, heard_words = clean(" ".join(s["text"] for s in scenes)), words("demo.mp4")
heard = clean("".join(w.word for w in heard_words))
row = list(range(len(heard) + 1))
for i, a in enumerate(real, 1):
    last, row[0] = row[0], i
    for j, b in enumerate(heard, 1):
        last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (a != b))
print(f"word error rate {100 * row[-1] / len(real):.2f}% of {len(real)} words")

# Each caption's first word must be heard when the caption appears.
blocks = [b.split("\n") for b in open("demo.srt").read().strip().split("\n\n")]
worst = 0
for _, span, *rows in blocks:
    h, m, s = span.split(" --> ")[0].replace(",", ".").split(":")
    start = int(h) * 3600 + int(m) * 60 + float(s)
    first = clean(" ".join(rows))[0]
    near = [abs(w.start - start) for w in heard_words if clean(w.word)[:1] == [first]]
    worst = max(worst, min(near, default=9))
    if min(near, default=9) > 0.4:
        print("  caption off:", span, rows, near[:2])
print("captions", len(blocks), "longest line", max(len(r) for b in blocks for r in b[2:]), "worst start gap", round(worst, 2))
