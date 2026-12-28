# Implementation and reproducibility

Flightpath uses three approaches to indexing. The Explorer searches a reviewed graph and its source passages. Index lab has separate experiments using automatic phrase graphs and a [complete language model workflow](standard.md). See [the research rationale](research.md) and [the source manifest](../data/README.md).

```mermaid
flowchart TD
  A[Air to ground] --> P[2,545 passages]
  F[Flight director loop] --> P
  B[Review Board] --> P
  A --> N[FastGraphRAG NLP at two unit sizes]
  F --> N
  N --> I[Index lab]
  A --> T[Keep calls up to a chosen time]
  F --> T
  T --> X[Re-embed partial passages]
  X --> R[Radio search with BasicSearchContext]
  P --> S[Seven passages about the filters]
  S --> M[Two Standard GraphRAG runs with Qwen3]
  M --> D[Local search with LanceDB]
  D --> I
  P --> H[Reviewed entities and links]
  H --> L[GraphRAG hierarchical Leiden]
  L --> C[Reviewed community reports]
  P --> V[MiniLM vectors]
  C --> V
  H --> V
  V --> Q[Basic, Local, Global or DRIFT search]
  C --> Q
  H --> Q
  Q --> E[Extractive completion and record trace]
  E --> U[Answer, highlighted graph and citations]
  P --> U
```

## Rebuild the graph

The app reads the checked-in snapshot at startup. To reproduce it, complete [local setup](../README.md#run-from-source) and run these commands from the repository root. They download the pinned inputs and regenerate tracked files. Check the resulting diff before committing.

```sh
uv run --locked python scripts/fetch_archive.py
npm run index
npm run index:lab
```

1. [fetch_archive.py](../scripts/fetch_archive.py) verifies the four source files. A radio passage ends before the next transmission when the gap exceeds 90 seconds, the accumulated word count has reached 110 or there are 12 lines. Review Board passages follow paragraphs and sections. The reader preserves the original words, elapsed time and speaker label. The source manifest lists transformations and gaps.
2. [corpus.py](../atlas/corpus.py) validates the reviewed graph against these stable passage IDs. A relationship has two named endpoints, a label, a weight, a description and references. Entity references include the sources for incident relationships.
3. [index.py](../atlas/index.py) writes upstream schemas and runs `graphrag.api.build_index` with `create_communities`. The seed is 13, maximum cluster size is 11 and the largest-component filter is disabled. A large top-level community can be partitioned into smaller children. Matching a reviewed report requires its anchor and all highlighted links to belong to the community. Recheck the reports if membership changes.
4. [embeddings.py](../atlas/embeddings.py) runs a verified quantized ONNX version of all-MiniLM-L6-v2 on CPU. It pools over unmasked tokens and normalizes 384-dimensional vectors. The embedding tokenizer truncates to 256 tokens. The complete passage remains available in the reader. The stored float16 vectors include hashes of their input text. Different CPU instruction sets may produce small numerical changes.
5. [lab.py](../atlas/lab.py) uses the upstream `extract_graph_nlp` workflow on just the radio dialogue. It checks every reconstructed pair against the Parquet output, including weight and source IDs. The browser builds a selected phrase’s neighborhood on demand from the compact incidence lists.

### Where to look

| File or directory | Purpose |
| --- | --- |
| `public/archive.json` | All source passages. `A`, `F` and `B` distinguish the three records. |
| `public/graph.json` | Entity, relationship and community records shared between Python and React. |
| `public/phrases.json` | Both automatic indexes, with references to exact transmissions or groups. |
| `public/model-study.json` | Two generated graphs, report summaries, link proposals, questions, answers and context IDs for the model audit. |
| `public/model-methods.json` | Messages, model replies, token counts and context records for four different searches over the second Standard index. |
| `public/prompt-variants.json` | Four Qwen3 results with the same Local sources and different generated tables, with prompt hashes. |
| `public/evaluation.json` | [Citation coverage](evaluation.md) for all 120 searches in the development set. |
| `public/telemetry.json` | Chart samples in elapsed seconds. Missing measurements are null. |
| `data/*.psv` | Human-readable entity list, links, community summaries and term vocabulary. |
| `data/vectors.npz` | Normalized passage, entity, relationship and report vectors. |
| `artifacts/index/` | Rebuilt `documents`, `text_units`, `entities`, `relationships`, `communities` and `community_reports` Parquet files. |
| `artifacts/lab/{turns,passages}/` | NLP text units, entities and relationships, created by `npm run index:lab`. |

For instance, after rebuilding, inspect the statement behind the carbon dioxide reading.

```sh
uv run --locked python -c "import pandas as pd; df = pd.read_parquet('artifacts/index/relationships.parquet'); print(df[df.id == 'R115'].T)"
```

The checked-in layout and report prose are specific to Apollo 13. Adding a new entity means updating the entity file, links, [map coordinates](../src/graph/layout.ts), related topic vocabulary and possibly report assignments. Preserve existing relationship row order because it determines the `R` IDs. Rebuild and rerun tests after changing the data.

## Follow a search

This section describes the default MiniLM backend. The [Microsoft Foundry comparison](foundry.md) uses the same reviewed graph with an independently embedded archive and a second stage for cited summaries.

[search.py](../atlas/search.py) creates the Microsoft GraphRAG data models and query engines. [ranking.py](../atlas/ranking.py) scores candidates and [adapters.py](../atlas/adapters.py) implements the model, tokenizer and read-only vector search interfaces. This application uses library imports pinned to 3.3.0. Upstream internals can change across releases.

| Requested mode | Native implementation | What the local adapter does |
| --- | --- | --- |
| Basic | `BasicSearch` and `BasicSearchContext` | Return the eight nearest source passages by cosine similarity. Choose up to two representative sentences or radio lines with a preference for distinctive terms. |
| Local | `LocalSearch` and `LocalSearchMixedContext` | Rank entities with MiniLM, distinctive terms and scores of relevant incident links. Request four mapped entities. For quoted radio speech, look for matching words in retrieved lines. Select findings from the neighborhood, community reports and associated evidence. |
| Global | `GlobalSearch` and `GlobalCommunityContext` | Partition the seven top-level reports into batches. The adapter returns scored findings in the map step and reduces repeated evidence in the final selection. |
| DRIFT | `DRIFTSearch` and `DRIFTSearchContextBuilder` | Expand the query using entity names. Select three follow-up questions from the report primer. Run one level of Local searches. Synthesize the resulting findings. |

For graph searches, [topics.psv](../data/topics.psv) gives extra weight to relevant links for Apollo-specific vocabulary. For explicit connections between two known entities the ranker can boost a shortest undirected path. The path is reported only when all its links are present in order in the answer. The separate **Find path** tool traverses the reviewed graph directly.

Explorer answers are extractive. The adapter returns whole reviewed statements or source excerpts from records present in the search context. The graph statements cite the underlying records used to curate the links. A Global search can therefore cite a passage without retrieving its raw text during the query. A citation in the final answer and a record in the search context mean different things.

The [scope checks](../atlas/scope.py) flag known gaps such as personal preferences and the total mission budget. A recognized limit leaves the retrieved records available for inspection and suppresses the answer. Where possible, the UI offers a related phrase to find in Sources. A request to identify an exact quotation is checked against the wording itself. If no graph match is found, the query uses Basic. These heuristics can miss real answers and let unrelated material through. An empty answer describes the limits of this search.

For direct requests such as “What did Houston say about gray tape?”, the excerpt selector checks the speaker code on individual transmissions. For quote attribution, put two or more words in double quotation marks and ask who said them. Matching ignores punctuation and case. A quote disconnected from reviewed links can fall back to Basic. Only matching lines within the chosen search context qualify. Local and DRIFT can use retrieved radio turns. Global requires the wording in the report itself and cannot verify individual speaker codes. On a miss, the Sources button carries the quoted words into the full archive’s substring search. Check punctuation there.

## API

For a local production build, stop Vite and run `npm run build` followed by `npm start`. With either server running, inspect `GET /api/health` and submit a search to `POST /api/ask`.

The [browser client](../src/api.ts) handles request deadlines and reads the comparison stream. [Request validation](../atlas/web.py) limits the body and checks the fields before the [API routes](../atlas/server.py) call the [shared search code](../atlas/dispatch.py). The benchmark calls that same code without HTTP.

```sh
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS http://127.0.0.1:3000/api/ask \
  -H 'Content-Type: application/json' \
  -d '{"question":"How did duct tape save lives?","mode":"local"}' | python -m json.tool
```

The question must contain 1–400 characters after trimming. The mode is `local` by default. Other valid values are `global`, `drift` and `basic`. Extra fields are rejected. Inspect these response fields.

| Field | Meaning |
| --- | --- |
| `mode` and `engine` | Requested method and actual engine, including fallback. |
| `blocks` | Answer statements or excerpts with `refs` and either `edge` or `quote`. An empty list means no answer. |
| `trace.steps` | Per-stage counts and IDs observed in the native search context. A DRIFT follow-up includes its question. |
| `trace.nodes`, `edges`, `groups`, `units` | Distinct mapped entity seeds, relationships, community reports and directly retrieved passages. |
| `trace.path`, `topics`, `followups` | Matched path, topic labels and DRIFT questions when applicable. |
| `trace.scope` | A declared collection limit with a plain-language `reason` and optional search term in `lookup`. Null when no explicit limit matched. |
| `trace.tokens` and `elapsed` | The engine’s reported prompt count with a WordPiece budget and server-side elapsed milliseconds. These diagnostic figures use local token counts and timing. |
| `example` | Present and true for an exact built-in question served while a hosted worker starts. Its trace and elapsed time describe the build-time GraphRAG run. |

### Comparing methods

In the opt-in Foundry mode, sending `Accept: text/event-stream` to either question endpoint enables an early `stage: "evidence"` event for each answer that needs synthesis. The final event for a method omits `stage`. It includes the same `blocks` and a separate `synthesis` object with its status, claims, references and timing. Clients without that header receive the final answer as JSON from `/api/ask` and one final event per method from `/api/compare`.

`POST /api/compare` takes one question and one to four distinct methods. Try it after running Local.

```sh
curl -N http://127.0.0.1:3000/api/compare \
  -H 'Content-Type: application/json' \
  -d '{"question":"How did duct tape save lives?","modes":["global","drift","basic"]}'
```

The response is a UTF-8 event stream. Each `data` line carries a JSON object with `mode` and `answer`. The latter has the same shape as `/api/ask`. A failed method returns `null`. An unsupported question returns a normal answer with an empty `blocks` array. The arrival order depends on which search finishes first.

The browser holds successful responses for the current question in memory. A comparison requests only missing methods. **Open in graph** and the method tabs display the original result, including its citations and search trace. Choosing **New question** clears these responses. A retry in Compare requests just that row. Closing the dialog cancels unfinished work in the browser.

On the hosted service, `Server-Timing` separates the index wait from the single-method search time. The server allows 15 seconds for index startup and six seconds for an individual search. If the connection or response body stalls, the browser stops waiting at 22 seconds. The guided tour also offers **Continue** after 2.5 seconds, so the visitor can open the report right away.

To time the actual controls, start Flightpath and run `node scripts/measure-search.mjs` in a second terminal. The script uses a new Chromium profile at 1440 × 900. For a private instance, supply its HTTPS origin and the password file from outside the repository.

```sh
node scripts/measure-search.mjs https://your-project.vercel.app < /path/to/private-password
```

Each JSON line records a step, elapsed milliseconds and the number of API requests. The timer starts before the click or Enter key and stops when the next control is visible or all four previews have arrived. `networkMs` covers the request through the end of the response. `server` shows any timing data the host supplied. The script checks the guided example, another suggested question and a custom question. It fails on unexpected requests, including a second search for an answer already in memory. Compare an idle first visit with an immediate repeat on the same connection.

Add `--paced` to repeat this journey with reading and typing time. The script pauses 3.4 seconds on the overview, 3.9 seconds before each introduction click, 3.1 seconds before the guided search and 2.1 seconds before leaving the tour. It types the two follow-up questions at 89 ms per character. `visitMs` includes these pauses and starts after the initial navigation. The per-action `ms` excludes them. Run the two patterns on fresh workers when comparing startup delays.

### Search the radio record at a point in the flight

`POST /api/radio` accepts a `question`, `until` in whole seconds after liftoff (0–514512 inclusive) and an optional `channel` of `A`, `F` or `both`. Try Lovell’s call at `055:55:35`, then subtract one second.

```sh
curl -fsS http://127.0.0.1:3000/api/radio \
  -H 'Content-Type: application/json' \
  -d '{"question":"MAIN B BUS UNDERVOLT","until":201335,"channel":"both"}' | python -m json.tool
```

[radio.py](../atlas/radio.py) filters individual lines by **start time**. It preserves source order, even when timestamps are out of sequence. It converts the three nonstandard time fields arithmetically to seconds while preserving the original labels. Whole eligible passages reuse checked-in MiniLM vectors. A passage spanning the cutoff gets a fresh embedding of only the eligible lines. No post-flight report, reviewed relationship or entity enters this search. It is an application of Microsoft’s `BasicSearchContext` to a changing collection. It does not rebuild a historical knowledge graph.

The response describes the eligible `calls` and `passages`. `clipped` counts passages containing both eligible and later lines, and `excluded` counts the later lines **in those passages**. `results` gives the top three records retained by the native context builder ordered by cosine similarity, with their actual filtered text rows. At `201335` the two affected passages lose eight lines in total. `A2197` ends on the warning, seven seconds before Houston repeats it. Results can be topically related yet refer to a different incident.

The browser also runs a separate substring search of the spoken words, ignoring case and normalizing curly apostrophes and subscript 2. That index can locate the next match so the clock can jump forward. Only calls through the current cutoff appear in the comparison. The phrase buttons come from the single-call FastGraphRAG index. They show up to five terms present verbatim in the last matching line. The transcript contains the full flight on the client. The clock limits the search results and offers no access control.

### Compare the two Standard indexes

`POST /api/study` runs a fresh Local search on one of the bundled Standard indexes. The service recreates the LanceDB entity collections in a temporary directory at startup. Set `run` to 1 or 2 and `seeds` to an integer from 1 to 8. The default is five. The number of entities in the final context may be higher because the search expands to neighbors.

```sh
curl -fsS http://127.0.0.1:3000/api/study \
  -H 'Content-Type: application/json' \
  -d '{"question":"What was the maximum allowable carbon dioxide partial pressure?","run":2,"seeds":1}' | python -m json.tool
```

By default the response includes the native context text, record IDs, original passage IDs and elapsed milliseconds. `answer` is null. The default tokenizer for the context budget is MiniLM WordPiece. The optional [local model](standard.md) service uses Qwen3’s tokenizer for this experiment. Tokenization can affect which records fit.

`npm run start:model` enables `POST /api/draft` on loopback with LFM2.5-230M. Send a normal search request. The server repeats retrieval and refuses empty evidence. The [selector](../atlas/excerpts.py) lets the model choose a sentence or decline. It checks word overlap and requested attributes and can overrule the choice or keep neighboring sentences. It can miss relevant facts or select irrelevant ones. The response includes the original evidence. `newNumbers` flags number strings absent from the input, without checking meaning or units. `GET /api/health` identifies this optional service in `draftModel`.

`npm run start:qwen` enables the three original Qwen3 experiments. Health reports this model in `languageModel`.

- Set `"generate": true` in the study request to run Microsoft’s `LocalSearch` with the local Qwen3 completion adapter. The prompt includes the unreviewed **model-built** graph, reports and retrieved sources.
- Send a normal search request to `POST /api/draft` for a free-form summary of the same evidence.
- Send a `question`, `mode` and `run` to `POST /api/model-method` to put Qwen3 inside the selected upstream engine. The run defaults to 2. This uses one of the two seven-passage Standard indexes. [The method experiment](model-methods.md) describes the prompts, score formats, settings and limitations. The result includes every model call as well as the final answer. DRIFT can take several minutes on CPU.

```sh
curl -fsS http://127.0.0.1:3000/api/model-method \
  -H 'Content-Type: application/json' \
  -d '{"question":"What did Houston ask the crew to gather?","run":2,"mode":"basic"}' | python -m json.tool
```

Generation is off by default. These requests require the local model server. One generation can run at a time. A busy service returns 429. Questions in the browser are separate from the CLI model cache. All POST bodies must use JSON and fit in 8,000 bytes, including whitespace.

## How the Explorer opens

[GuidedTour](../src/explorer/GuidedTour.tsx) draws a small subset of the reviewed graph for each step. The crew portraits, relationship labels and community come from the same records as [GraphMap](../src/graph/GraphMap.tsx). The opening question goes through the normal Local search endpoint. Its response supplies the answer, links and citation numbers. If the service is unavailable, the visitor can retry or read the original records by ID.

[Page changes](../src/Motion.tsx) use a 240 ms dissolve in browsers with same-document view transitions. [Tour links](../src/explorer/tour.css) draw over 740 ms, starting 120 ms apart. The [camera](../src/graph/useCamera.ts) eases a single SVG group to its destination in 540 ms. Direct manipulation takes over from the current transform. Reduced motion skips those effects. Search, navigation and reading never wait on animation timers.

Vite runs [the passage layout](../src/graph/layout.ts) against `public/graph.json` at build time. The Explorer bundle contains the resulting coordinates, so opening the map skips the search for space around each landmark. Numbered citations still follow the live answer and camera. Rebuild the app after changing the index.

## Recreate the captioned tour

The [recording script](../scripts/record.mjs) drives Chromium against the running demo. It makes real requests to each search engine, checks the cited records and visits the saved Qwen3 experiments. The chapter captions and cursor overlay sit outside the app. The recorder samples browser animations at 25 frames per second, holds scenes for reading and shows one second of the first pending search. The timing is for presentation and cannot be used to benchmark search speed.

Start the default demo on port 3000. Use a second terminal in the project directory with Node dependencies, Chromium and FFmpeg with libx264 available.

```sh
node scripts/record.mjs --check
node scripts/record.mjs
```

The first command checks the interactions and saves still frames and timed captions under `artifacts/recording-check/`. The second saves PNG frames, a silent H.264 MP4 with six chapters and a WebVTT transcript under `artifacts/recording/`. Allow a few minutes. Set `CHROMIUM_PATH` if needed and `FLIGHTPATH_PORT` if using a different local port. Rerunning the script leaves the published recording untouched.

The recorder checks for a two-minute run time. After capture, verify the chapters, copy both `flightpath.mp4` and `flightpath.vtt` from `artifacts/recording/` into `docs/` and rebuild. The browser requests the movie only when the visitor opens the player. The [introductory screens](design.md) use small verified excerpts and defer the graph bundle and data until a visitor enters the workspace.

The two short review clips stay outside the web build. The [phone recording](phone.mp4) uses Chromium’s emulated 390 × 844 touch viewport at double pixel density. The [desktop clip](explorer.mp4) runs from 00:14 to 01:03 of the walkthrough and crops out the chapter bar. To reproduce the desktop clip from the project root, run

```sh
ffmpeg -ss 14 -i docs/flightpath.mp4 -t 49 -map 0:v:0 -vf crop=1600:900:0:0 \
  -map_chapters -1 -c:v libx264 -pix_fmt yuv420p -crf 15 -preset fast -threads 3 \
  -an -movflags +faststart artifacts/flightpath-explorer.mp4
```

## Operations and privacy

- The React app needs the Python API for search. Static file hosting alone supports only the prebuilt data views. The Vite plugin forwards requests to a loopback process. The production FastAPI service serves same-origin assets and limits simultaneous query execution to three.
- During the Vite build, `vite-imagetools` produces 640 and 960 pixel versions of the 1,536 pixel spacecraft illustration. A small inline preview stays visible until the chosen image arrives. The [portrait crops](../src/portraits.ts) come from the original [NASA photographs and insignia](../src/photos). The Explorer requests the patch alongside the graph. The three crew images load as their nodes appear. Icons remain usable when downloads fail.
- The local production build marks fingerprinted `assets/` URLs immutable for a year. Stable URLs such as the HTML and mission JSON revalidate on each visit. The private deployment below overrides these policies with `private, no-store`. Preserve byte-range requests for the movie at any reverse proxy.
- In the default setup, searches stay on the demo server. Enabling [Microsoft Foundry](foundry.md) sends Explorer questions, generated follow-ups and relevant evidence to the configured resource. Local storage holds up to 20 successful searches and a separate `flightpath-introduction-v1` preference after someone completes or skips the introduction. Clear searches from **Question history**. The server may retain a bounded in-memory embedding cache until restart. Exported JSON contains the question. Treat it accordingly.
- Compose binds to `127.0.0.1` on port 3000 by default. Change the host port with `FLIGHTPATH_PORT`. For public access, use an HTTPS reverse proxy with per-client limits. One **Compare methods** request can start up to four searches. For a private client review, add sign-in at the proxy or use the protected server below. The app has no user accounts. Keep the optional Qwen3 server on loopback.
- Check `/api/health` after deployment. From a fresh browser, verify the path from **Start exploring** to a numbered source. Confirm that a shared device can clear its question history and that the video can seek without a full reload.
- If a network uses a private certificate authority, supply the trusted CA bundle only during the Docker build. For example, on a machine whose system bundle already includes that CA, run the following. BuildKit keeps the secret out of the image layers.

```sh
docker build --secret id=ca-bundle,src=/etc/ssl/certs/ca-certificates.crt --tag flightpath-graphrag:local .
docker compose up --no-build
```

## Password-protected Vercel deployment

The [Foundry release procedure](foundry.md#private-release) applies before switching search providers. It requires a completed, reviewed comparison and keeps credentials outside the build.

The [Vercel configuration](../vercel.json) routes the entire origin to the `private` Docker stage. [The hosted entrypoint](../atlas/hosted.py) checks the session before serving the app, videos, files or API. Keep the project’s Vercel Authentication settings in place for generated deployment URLs. The production domain uses the demo password. Use the private stage behind HTTPS only.

1. Use the repository root as the project root and let `vercel.json` configure the container. Set `PORT` to `3000` in the project settings.
2. Generate a random shared password in a password manager. Use 24 or more random URL-safe characters. Set `FLIGHTPATH_PASSWORD` as a production **Secret**. Give preview builds a separate secret. Keep both out of Git, Docker build arguments, URLs and any `VITE_` variable. Missing settings, passwords under 20 or over 128 characters and surrounding whitespace keep the site locked.
3. Run `npm run verify` and build the private image with `docker build --target private -t flightpath-graphrag:private .`. Deploy the tested revision. Sign-in or loading the graph starts the Explorer index in the background. The hosted image [runs GraphRAG](../atlas/examples.py) against the [example prompts](../scripts/examples.mjs) during the build. While an instance starts, an exact match can use its saved answer, labeled **Saved GraphRAG run** in the trace. All other prompts use live search. The worker reads those results from an image layer in `artifacts/warm`, outside the web root and independent of the host’s home directory. The file never contains visitor questions. The two Standard indexes load separately when a study or a full health check needs them. Live text generation stays on the loopback installation.
4. Open the production domain in a clean browser. Test an incorrect password, sign in, follow **Start exploring** to a numbered source, then sign out. At narrow widths, **Sign out** is in the menu. Run the check below with Node.js 24 and the password supplied on standard input from a private file outside the repository. Substitute your own HTTPS origin without a trailing slash.

```sh
node scripts/check-hosted.mjs https://your-project.vercel.app < /path/to/private-password
```

The check verifies anonymous denials, cookie flags, protected media seeking, all four GraphRAG searches, radio, both indexes, input handling and sign-out. It checks that 29 saved questions are available, that even signed-in visitors cannot download the private results file, and that the guided request did not spend a second or more waiting for the index. It sends fixed Apollo 13 questions and does not print credentials.

Sessions expire after 12 hours. The cookie is host-only, Secure, HttpOnly and SameSite=Lax. Sign-out deletes the browser’s session cookie and asks it to clear local site data. To revoke access for everyone on the production URL, replace the secret and redeploy. Existing immutable deployments retain the settings from their build, so keep old URLs covered by Vercel Authentication. This is shared access for a private review. It does not provide per-client accounts or revocation.
