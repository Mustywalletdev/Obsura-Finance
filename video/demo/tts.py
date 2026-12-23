"""Voice every scene with ElevenLabs. Usage: python3 tts.py [scene ids]. Reads ELEVENLABS_API_KEY."""
import base64, json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

VOICE = "cjVigY5qzO86Huf0OWal"  # Eric
MODEL = "eleven_v4"
os.makedirs("voice", exist_ok=True)
scenes = [s for s in json.load(open("scenes.json")) if len(sys.argv) == 1 or s["id"] in sys.argv[1:]]


def speak(scene):
    body = {"text": scene.get("tts", scene["text"]), "model_id": MODEL, "seed": 7,
            "voice_settings": {"stability": 0.5, "similarity_boost": 0.75}}
    # curl reads the key from a config on stdin, so it never appears in the process list.
    config = f'header = "xi-api-key: {os.environ["ELEVENLABS_API_KEY"]}"\n'
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{VOICE}/with-timestamps?output_format=mp3_44100_128"
    out = subprocess.run(["curl", "-sS", "-K", "-", url, "-H", "content-type: application/json", "-d", json.dumps(body)],
                         input=config, capture_output=True, text=True)
    reply = json.loads(out.stdout)
    if "audio_base64" not in reply:
        return scene["id"], out.stdout[:300]
    open(f"voice/{scene['id']}.mp3", "wb").write(base64.b64decode(reply["audio_base64"]))
    json.dump(reply["alignment"], open(f"voice/{scene['id']}.json", "w"))
    return scene["id"], round(reply["alignment"]["character_end_times_seconds"][-1], 2)


with ThreadPoolExecutor(2) as pool:  # the free plan allows two requests at once
    for result in pool.map(speak, scenes):
        print(*result)
