"""Cuts the footage, places the voice and writes the captions, following edit.json.

Usage: python3 build.py [scene ids]   (ids limit which footage is re-cut)
"""
import json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from timing import sentences

FPS, RATE, SCALE = 30, 48000, 3840 / 1440
os.makedirs("public", exist_ok=True)
os.makedirs("out", exist_ok=True)
edit = json.load(open("edit.json"))
script = {s["id"]: s for s in json.load(open("scenes.json"))}
only = sys.argv[1:]


def frames(seconds):
    return round(seconds * FPS)


def cut(scene):
    """Joins a scene's pieces of real footage into one 4K file. A "hold" repeats one frame of a still page."""
    inputs, filters = [], []
    for i, (clip, start, length, *hold) in enumerate(scene["cut"]):
        inputs += ["-ss", f"{start}", "-t", f"{0.2 if hold else length + 0.1}", "-i", f"raw/{clip}.mp4"]
        n = frames(length)
        take = "trim=end_frame=1," if hold else ""
        filters.append(f"[{i}]setpts=PTS-STARTPTS,fps={FPS},{take}tpad=stop_mode=clone:stop={n},trim=end_frame={n},setpts=N/{FPS}/TB[p{i}]")
    joined = "".join(f"[p{i}]" for i in range(len(filters))) + f"concat=n={len(filters)}[v]"
    subprocess.run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join([*filters, joined]), "-map", "[v]",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "-g", "15", "-pix_fmt", "yuv420p", f"public/{scene['id']}.mp4"], check=True)


def pointer(scene):
    """The logged pointer path and clicks, moved from clip time to scene time."""
    path, clicks, at = [], [], 0.0
    for clip, start, length, *hold in scene["cut"]:
        log = json.load(open(f"raw/{clip}.json"))
        moves = [e for e in log if e["type"] == "move"]
        if moves:
            before = [m for m in moves if m["t"] <= start]
            first = before[-1] if before else moves[0]
            path.append([round(at, 3), first["x"], first["y"]])
            if not hold:
                path += [[round(at + e["t"] - start, 3), e["x"], e["y"]] for e in moves if start < e["t"] <= start + length]
                clicks += [[round(at + e["t"] - start, 3), e["x"], e["y"]] for e in log if e["type"] == "click" and start < e["t"] <= start + length]
        else:
            path.append([round(at, 3), -99, -99])
        at += length
    return path, clicks


def word_times(scene_id):
    """Times each word of the real script, even where the spoken text was spelled differently."""
    a = json.load(open(f"voice/{scene_id}.json"))
    spoken = "".join(a["characters"])
    words = [(m.group(), a["character_start_times_seconds"][m.start()], a["character_end_times_seconds"][m.end() - 1]) for m in re.finditer(r"\S+", spoken)]
    out = []
    for real in script[scene_id]["text"].split():
        word, start, end = words.pop(0)
        if real.startswith("H100") and word == "H":
            words.pop(0)
            end = words.pop(0)[2]
        out.append((real, start, end))
    assert not words, (scene_id, words)
    return out


def caption_chunks(words):
    """Splits a sentence into captions of at most two lines of 42 characters, breaking at commas where possible."""
    def lines(ws):
        rows = [""]
        for w, *_ in ws:
            if len(rows[-1]) + len(w) + 1 > 42 and rows[-1]:
                rows.append("")
            rows[-1] = (rows[-1] + " " + w).strip()
        if len(rows) == 2:  # balance the two lines
            text = " ".join(rows)
            best = min((i for i, c in enumerate(text) if c == " " and i <= 42 and len(text) - i - 1 <= 42), key=lambda i: abs(i - len(text) / 2))
            rows = [text[:best], text[best + 1:]]
        return rows
    if len(lines(words)) <= 2:
        return [(lines(words), words[0][1], words[-1][2])]
    middle = sum(len(w[0]) for w in words) / 2
    run, options = 0, []
    for i, w in enumerate(words[:-1], 1):
        run += len(w[0])
        options.append((abs(run - middle) - (14 if w[0][-1] == "," else 0), i))
    i = min(options)[1]
    return caption_chunks(words[:i]) + caption_chunks(words[i:])


def load(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ar", str(RATE), "-ac", "1", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).copy()


total = sum(s["dur"] for s in edit)
voice, captions, at = np.zeros(int((total + 1) * RATE), np.float32), [], 0.0
for scene in edit:
    sid = scene["id"]
    assert abs(sum(c[2] for c in scene["cut"]) - scene["dur"]) < 0.02, (sid, sum(c[2] for c in scene["cut"]), scene["dur"])
    spans, sound, words = sentences(sid), load(f"voice/{sid}.mp3"), word_times(sid)
    assert len(spans) == len(scene["say"]), (sid, len(spans))
    scene["path"], scene["clicks"] = pointer(scene)
    scene["captions"] = []
    for i, ((text, begin, end), place) in enumerate(zip(spans, scene["say"])):
        # Cut in the middle of the silence on each side, with a short fade so nothing clicks.
        head = max(0, begin - 0.1) if i == 0 else (spans[i - 1][2] + begin) / 2
        tail = len(sound) / RATE if i == len(spans) - 1 else (end + spans[i + 1][1]) / 2
        piece = sound[int(head * RATE):int(tail * RATE)].copy()
        fade = min(int(0.012 * RATE), len(piece) // 4)
        piece[:fade] *= np.linspace(0, 1, fade)
        piece[-fade:] *= np.linspace(1, 0, fade)
        offset = int((at + place - (begin - head)) * RATE)
        voice[offset:offset + len(piece)] += piece
        if i + 1 < len(spans):
            assert place + end - begin < scene["say"][i + 1], (sid, text)
        inside = [w for w in words if begin - 0.02 <= w[1] < end]
        for rows, b, e in caption_chunks(inside):
            assert len(rows) <= 2 and max(map(len, rows)) <= 42, rows
            scene["captions"].append([round(place + b - begin, 3), round(place + e - begin + 0.25, 3), rows])
    last = scene["captions"][-1]
    print(sid, f"{at:6.2f}", "speech ends", last[1] - 0.25, "of", scene["dur"])
    for a, b in zip(scene["captions"], scene["captions"][1:]):
        a[1] = min(a[1], b[0])
    captions += [[at + b, at + min(e, scene["dur"]), rows] for b, e, rows in scene["captions"]]
    scene["at"] = round(at, 3)
    at += scene["dur"]

json.dump(edit, open("public/timeline.json", "w"))


def stamp(t):
    ms = round(t * 1000)
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"


open("demo.srt", "w").write("\n".join(f"{i}\n{stamp(b)} --> {stamp(e)}\n" + "\n".join(rows) + "\n" for i, (b, e, rows) in enumerate(captions, 1)))
voice[: int(total * RATE)].tofile("out/voice.f32")
raw = ["-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "out/voice.f32"]
target = "loudnorm=I=-16:TP=-1.5:LRA=11"
probe = subprocess.run(["ffmpeg", "-hide_banner", *raw, "-af", target + ":print_format=json", "-f", "null", "-"], capture_output=True, text=True).stderr
m = json.loads(probe[probe.rindex("{"):])
measured = f":measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}"
subprocess.run(["ffmpeg", "-v", "error", "-y", *raw, "-af", target + measured + ",alimiter=limit=0.84:level=false", "-ar", str(RATE), "-ac", "2", "out/voice.wav"], check=True)
print("total", round(total, 2))
with ThreadPoolExecutor(2) as pool:
    list(pool.map(cut, [s for s in edit if not only or s["id"] in only]))
