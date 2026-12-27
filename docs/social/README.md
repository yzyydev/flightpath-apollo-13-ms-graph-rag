# Nine Seconds

Jim Lovell looks out the hatch. He sees Apollo 13 “venting something.” Nine seconds later, those words appear in the flight director’s log. Which gas was it, and why did the crew lose power?

| Edition | Video | Cover |
| --- | --- | --- |
| X · landscape | [1920 × 1080](flightpath-x.mp4) | [16∶9 JPEG](flightpath-x.jpg) |
| LinkedIn · feed | [1080 × 1350](flightpath-linkedin.mp4) | [4∶5 JPEG](flightpath-linkedin.jpg) |

Both edits run 82 seconds. They have English narration, original music and open captions for silent playback. Use the matching cover when the platform offers a thumbnail upload. The [English SRT](nine-seconds.en.srt) is for reference or a separate export without open captions. Adding a second caption layer over these MP4s can duplicate the words. [Post drafts](posts.txt) and a [descriptive transcript](transcript.txt) are included.

## Follow the investigation

| Film time | Action in Flightpath | What to check |
| --- | --- | --- |
| 00:08 | Select **Timeline → Radio search → Venting**. | The search starts with the words “venting something.” |
| 00:18 | Press **Next mention** twice. | The crew in `A2239` at 056:09:07 and the flight director in `F777` at 056:09:16. These are elapsed times in two transcripts. The gap says nothing about transmission delay. |
| 00:29 | Choose **What was venting into space?** | Local connects the sighting to the two oxygen tanks via `R77`, `R76` and `R75`. |
| 00:38 | Open **Compare methods → Compare citations**. | In this run Basic cites `A5897` and `A6821`. Local, Global and DRIFT all cite `B4633`. |
| 00:47 | Open `B4633`. | The Review Board describes oxygen escaping from tank 2 and a slower leak in tank 1 or its lines or valves. The paragraph leaves the exact leak site open. |
| 00:57 | Ask **How did oxygen loss affect power?** in Local. | `B5216` explains why fuel cells 1 and 3 stopped supplying power after about three minutes. `B7186` explains the move to the lunar module. |
| 01:15 | Return to Timeline and go to **Safe in the Pacific**. | The recovery record `B4041` gives the landing time as 142:54:41 on April 17, 1970. |

This is one comparison on a reviewed Apollo 13 graph. [Microsoft GraphRAG 3.3.0](https://github.com/microsoft/graphrag/tree/v3.3.0) performs the searches. Flightpath uses its own extractive adapter and local MiniLM embeddings. [How the index works](../implementation.md#follow-a-search) and [the evaluation](../evaluation.md) cover method differences and limitations. Agreement between search methods does not establish historical accuracy. Read the underlying records.

NASA provided the air-to-ground transcript, Review Board report and mission photography. The partial flight director loop is from Issa Tseng and contributors’ *Apollo 13 Real-time* transcription, released under CC0. See the [sources and credits](../../data/README.md). This is an independent educational project. Neither NASA nor Microsoft sponsors it.

## Production

A [Playwright session](../../scripts/social/capture.mjs) drives each path against a local build. The returning-visitor setting skips onboarding. The script captures each responsive layout, SVG curves, source numbers, exact text rectangles and every keystroke. It asserts the question, timestamps, returned edges, citation table and quoted evidence. The demo uses real search results. The [JavaScript edit](../../scripts/social/studio.mjs) compresses navigation and wait times, adds camera moves, a pointer, a clock comparison, and animated highlights. Use the [separate measurements](../validation.md) for search performance.

The app occupies about 69 of the 82 seconds. The spacecraft, particle plume, parachutes and ocean are illustrative animations made for the film with [Blender](../../scripts/social/flight.py) and [JavaScript](../../scripts/social/horizon.mjs). No historical flight audio is used. The English narration and original score were generated with Sound, edited and mixed with interface effects. The lossless mix is in [score.flac](../../scripts/social/score.flac).

### Rebuild

Run from the repository root. The optional film tools are isolated from the website build. The checked-in MP4s require no rendering setup. The export used Node.js 24, Chromium, FFmpeg and ffprobe 7.1 with libx264, Blender 5.2, and the same Inter and IBM Plex Mono fonts as the app.

Start the [local app](../../README.md#run-it) with the production UI. Keep this terminal running.

```sh
npm ci
uv sync --locked --python 3.12
uv run --locked python -m atlas.embeddings
npm run build
uv run --locked python -m atlas.server --port 4277
```

In a second terminal, install only the optional rendering dependencies and record the shots. Use `CHROMIUM_PATH` to choose another installed Chromium executable.

```sh
npm install --prefix artifacts/nine/studio --no-save --package-lock=false @napi-rs/canvas@0.1.100
export NODE_PATH="$PWD/artifacts/nine/studio/node_modules"
uv run --no-project --python 3.12 --with 'fonttools[woff]==4.62.1' python scripts/social/fonts.py
node scripts/social/capture.mjs
node scripts/social/studio.mjs wide --check
node scripts/social/studio.mjs feed --check
```

Render the two Blender scenes once for both formats. The arguments select the scene, inclusive frame range, render width, samples per pixel and output directory. These CPU renders can take hours. Resume a partial run by changing the first frame number.

```sh
uv run --no-project --python 3.13 --with bpy==5.2.0 python scripts/social/flight.py -- orbit 0 259 1680 8 artifacts/nine/plate
uv run --no-project --python 3.13 --with bpy==5.2.0 python scripts/social/flight.py -- recovery 0 138 990 10 artifacts/nine/plate
```

The [edit list](../../scripts/social/edit.mjs) drives the narration captions, chapter markers and transitions. Render covers and videos, then decode and verify both masters.

```sh
node scripts/social/studio.mjs wide --cover
node scripts/social/studio.mjs feed --cover
node scripts/social/studio.mjs wide
node scripts/social/studio.mjs feed
node scripts/social/verify.mjs
node scripts/social/playback.mjs
```

To review a few frames, use `node scripts/social/studio.mjs feed --frames 19.8,24.5,35.9,45.6,52.4,68.6,80.8`. Stills go to `artifacts/nine/review/`.

The [release check](../../scripts/social/verify.mjs) requires Node.js and FFmpeg only. It checks all presentation timestamps, frame count, dimensions, color tags, fast start, cover sizes, caption timing and reading speed, audio levels and matching encoded soundtracks. It decodes both files and flags black or frozen intervals.

The [playback check](../../scripts/social/playback.mjs) uses Playwright and a Chromium build with H.264 and AAC support. It serves only the films and optional caption track over loopback. It seeks to 15 points per edit, tests HTTP range requests, checks for a visible picture in each frame and plays through the end.

### Selectable captions

For platforms that support a separate subtitle file, render without open captions and attach the English SRT when uploading. The opening titles, chapter names and evidence labels remain visible. The browser check converts the SRT to WebVTT in memory, compares all 29 cues to the script and checks the active words after each seek.

```sh
mkdir -p artifacts/nine/native
cp docs/social/*.jpg docs/social/*.txt docs/social/*.srt artifacts/nine/native/
node scripts/social/studio.mjs wide --clean --out artifacts/nine/native/flightpath-x
node scripts/social/studio.mjs feed --clean --out artifacts/nine/native/flightpath-linkedin
node scripts/social/verify.mjs artifacts/nine/native
node scripts/social/playback.mjs artifacts/nine/native --captions
```
