# Demo video

`demo.mp4` is the finished video. [`script.md`](script.md) has the narration and [`report.md`](report.md) says how it was made and checked.

To rebuild it you need Node 22, Python 3 with `numpy` and `faster-whisper`, ffmpeg, Xvfb, xterm and Chromium.

```bash
npm ci
ELEVENLABS_API_KEY=... python3 tts.py      # voice files, from scenes.json
DEMO_KEYS=<file> node record.mjs <job>     # raw clips, from the live app on BNB testnet
python3 build.py                           # cuts, voice mix, captions, from edit.json
npm run render                             # demo.mp4
python3 check.py                           # format, loudness, captions, word error rate
```

`DEMO_KEYS` is a file outside the repository with two throwaway testnet private keys, one per line: the trader and the rival.
