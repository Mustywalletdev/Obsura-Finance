"""Sentence start and end times inside each voice file, from ElevenLabs' character timings."""
import json, re


def sentences(scene_id):
    a = json.load(open(f"voice/{scene_id}.json"))
    text, start, end = "".join(a["characters"]), a["character_start_times_seconds"], a["character_end_times_seconds"]
    spans = [(m.start(), m.end()) for m in re.finditer(r"\S.*?(?<!U\.S)[.?!](?=\s|$)", text) ]
    return [(text[i:j], start[i], end[j - 1]) for i, j in spans]


if __name__ == "__main__":
    for s in json.load(open("scenes.json")):
        print(s["id"], *[f"\n   {b:5.2f}-{e:5.2f}  {t}" for t, b, e in sentences(s["id"])])
