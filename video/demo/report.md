# Demo report

`demo.mp4` is 2:18, inside the 3 minute limit.

## Voice

Eric, on ElevenLabs `eleven_v4`, with stability 0.5 and similarity 0.75 in every scene. Three voices read the same line. Chris misread "Hedge" and was dropped. Eric and River were both accurate at about 170 words a minute, and Eric sounded more conversational. This model has no speed control, so pauses between sentences set the pace: 132 words a minute across the video, including the silence at the payoff. That is a little under the 140 to 150 target.

## Tools

Remotion 4.0.551, ffmpeg 6.1.1, Playwright with Chromium on a 3840 by 2160 virtual display, faster-whisper 1.2.1 (`small.en`), Node 22.24.

## Checks

| Check | Result |
| --- | --- |
| Video | 1920 by 1080, 30 fps, H.264 High, yuv420p, CRF 18, faststart |
| Audio | AAC 48 kHz, encoded at a 192k target (measured average 155k) |
| Loudness | -16.3 LUFS, peak -4.3 dBTP |
| Transcript | 0% word error rate over 303 words, ignoring spellings of the product name and number formats |
| Captions | 38, at most two lines of 42 characters, 42 px. They come from the voice timings. Three differed from Whisper by more than 0.4 s. One was measured against the audio and was within 0.02 s |
| Frames | One every 2 seconds, all inspected. No errors, placeholders, blur or personal data. Short in-app progress labels remain where a button was just pressed |
| Claims | Each spoken claim was checked against the running app, the transaction or Sourcify |

Two rounds of rendering were needed.

## Footage

The product is on screen for 90% of the video. The rest is the terminal reading the order from BNB testnet (8 seconds) and Sourcify (5 seconds), both real recordings. The closing panel covers the lower third of live footage for the last 7 seconds.

- The cursor is drawn afterwards from the logged pointer positions, because the screen capture leaves it out.
- 10.5 seconds hold a single frame of a still page so a sentence can finish. One hover in scene 2 also holds its last frame for about a second.
- Waits for encryption, confirmation and decryption are cut. Nothing is sped up.
- The wallet is a scripted test wallet that signs without a popup.
- Test BNB came from the project's existing testnet wallet instead of a faucet.
- H100 price updates were published with the app's own button between opening and closing. The +$6.52 result was not chosen.
- The browser scale factor was 2.67 instead of 2, for sharper text.

## Cut, and why

- BscScan: it blocks automated visits. The transaction is read from a public node instead.
- Settlement at expiry on the live contracts: the first contracts expire in March 2027.
- Phone wallets: a trade signed on a real phone has not been tested.
- "Everything else is encrypted" in the rival scene: the market and times are public too, so the line now names what is encrypted.
- Music: no track with a confirmed licence was available.

## Before publishing

The voice was made on ElevenLabs' free plan. Check its terms: the free plan asks for attribution and does not cover commercial use.
