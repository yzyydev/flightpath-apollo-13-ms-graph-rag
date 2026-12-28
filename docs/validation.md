# Flightpath verification

See [how to run the checks](#reproduce-the-checks) on your own build. The hosted timings below were measured on 27 December 2026 against baseline `5c3ae68`. The updated [search revision](https://github.com/yzyydev/ms-graph-rag-demo/commit/1c929b870d5ee12dfab574a9364497ed8a529356) kept the existing sign-in gate.

## What made search feel stuck

After an idle period, a live visit took 8.49 seconds to reveal the guided result. GraphRAG reported 82 ms of search time. Opening Compare made four concurrent requests, including a repeat of Local. Three responses took between 11.8 and 15.3 seconds even though the engines reported just 15–209 ms of computation. Opening an answer in the graph repeated the request yet again. A separate failure case left the browser waiting indefinitely after it received response headers.

The [new request flow](implementation.md#comparing-methods) asks once for only the missing methods and displays each result when it arrives. The hosted app prepares the main index separately from the research indexes. While the worker starts, the 29 built-in prompts can draw on the same build’s saved GraphRAG results. The trace identifies these. A new question always uses live retrieval.

### Time until the next interaction

| Browser action | Previous visit after idle | Updated visit after idle | Immediate repeat on a new browser profile |
| --- | ---: | ---: | ---: |
| Ask the guided question | 8.49 s | 0.32 s | 0.49 s |
| See all four previews | 16.09 s | 1.00 s | 1.00 s |
| Open DRIFT in Explorer | 0.76 s | 0.19 s | 0.27 s |
| Ask a custom question with DRIFT | 0.59 s | 7.68 s | 0.41 s |
| Compare the custom oxygen question | 0.76 s | 0.59 s | 0.79 s |

These are individual visits from Chromium at 1440 × 900 in a Vercel Sandbox. The timer includes the click and the interface transition. The third question was “How did the astronauts deal with broken oxygen equipment?” The previous visit had already spent about 25 seconds on the first two actions. The updated visit used saved runs while the server initialized. Its first custom search still spent 6.78 s waiting for startup. The next visit used live retrieval for every question. The [browser benchmark](../scripts/measure-search.mjs) reports network timing separately. These samples describe this setup, and individual browsers, regions and cold starts can differ.

Opening a comparison now needs one API call when only one method is available. Inspecting its answers, switching to DRIFT and reopening the comparison require no further requests for the same question.

A completely new search can still wait for the worker. The protected app starts loading the index at sign-in and on the first graph download, then shares that task within the worker. Local profiling identified imports of GraphRAG, LiteLLM, OpenAI and pandas as a major part of initialization. On the final protected staging image, separate HTTP checks returned the guided answer in 17 ms and the other three methods in 25 ms. A custom search submitted right away took 8.42 s, with 8.03 s spent waiting for the index. A direct four-method request submitted immediately after login took 7.0 s in the local protected container, including 6.1 s of initialization. Under heavy disk contention the same test took 16.9 s and a separate index health check timed out. A fresh worker passed the complete check after that load cleared.

The protected production site also passed a full guided visit at widths of 1440, 390 and 320 px. These checks included the Board report, the 14 starting landmarks, the signed-out state and back navigation. The all-section visits at 1440 and 390 px included real comparisons, radio calls and both study runs.

The [graph revision](https://github.com/yzyydev/ms-graph-rag-demo/commit/1de49f90e6d5e7f8aa6a53cf487e3e771ef1969c) passed the private HTTPS container checks and the protected production visits again. On production, the initial API checks returned the saved guided answer in 19 ms and the other three methods in 26 ms. An immediate custom request for all four methods took 8.09 s, including 7.71 s waiting for startup. These are HTTP measurements, separate from the click-to-result table.

A [paced visit](../scripts/measure-search.mjs) to a fresh local private container left time for the introduction and typed both follow-up questions. The first result appeared about 23 seconds after the landing page opened. The server reported 0.2 ms of startup wait for that request and 0.0 ms for the custom one. Every query ran live. Opening DRIFT and reopening each comparison used no additional search requests. This test shared a machine with a video render. It checks background loading in the container and cannot establish how long Vercel gives a worker between requests.

Two further local checks started four different custom questions at the same time. Each sent a Local search and then compared the remaining three methods. All 32 answers matched the intended question and method. The two batches finished in 1.59 and 1.50 seconds. These were short checks on an initialized worker, separate from the live timings above.

### When a connection stops delivering data

Three Chromium sessions shared a local private container limited to one CPU. An HTTPS proxy on the same machine forwarded the real response headers and then held a connection open in each session. These checks used test credentials and real elapsed time. The proxy logged the interval from forwarding headers until the client closed the connection.

| Viewport and interruption | What happened |
| --- | --- |
| 320 × 568 · no guided answer body | **Continue** closed the stalled connection after 2.97 s. The report opened at the highlighted 7.5 mm Hg measurement without a second search. |
| 390 × 844 · no guided answer body | The browser closed the connection after 22.06 s. **Retry** sent one new Local request. The visitor could inspect the link and open the same report. |
| 1440 × 900 · only Global and DRIFT arrived during comparison | Local was already available. All three previews appeared within 1.07 s of opening Compare. Local expanded while Basic was still pending. The browser closed the stream after 21.99 s. Retrying Basic made the citation table available. Reopening Compare made no requests. |

The [automated interruption tests](../tests/browser/search.spec.ts) exercise these states with a controlled browser clock. They also cover cancellation before the deadline, switching methods during a request, a mid-character split in the stream and retrying an unavailable archive independently of a search.

## Reading the graph

The answer to “What was venting into space?” exposed a misleading line. At 1,344 × 1,100 the curve from gas venting to tank 1 crossed the label for tank 2. At other widths the same line passed under the tank 2 symbol. The graph now routes selected links around unrelated nodes. It checks every highlighted curve when placing a name. If space is tight it can measure the text in Inter, wrap it or add a thin line back to its node. The same SVG path is used for the stroke and the click target.

The first Local sweep flagged 172 of the 319 question and viewport pairs. These flags include even a brief intersection with a label’s bounding rectangle. The [browser test](../tests/browser/graph.spec.ts) samples the actual SVG curves every two pixels, checks unrelated node centers and checks label rectangles against other labels, glyphs, source numbers, controls and chart boundaries. With the fix, the Local sweep passed all 319 combinations with no flagged overlap. Global and DRIFT also passed for every linked result at the same 11 sizes. All three sweeps queried each of the 29 prompts. A quotation or an abstention has no highlighted relationships. Basic searches source passages directly.

To repeat the full browser sweep on the production build, run `npm run build` and then `FLIGHTPATH_LAYOUT_AUDIT=1 npx playwright test tests/browser/graph.spec.ts -g "answer labels"`. The shorter default suite includes both questions in the new film.

## Coverage

The [Microsoft Foundry benchmark](foundry.md) extends the original evaluation with ten questions and measures the time to evidence and to a final answer separately. The [Foundry browser tests](../tests/browser/foundry.spec.ts) exercise delayed and interrupted responses, switching between summary and sources, keyboard focus, the guided repair and opening Compare during generation. Their controlled responses test the interface only. Model quality requires the live comparison.

| Area | How it was checked |
| --- | --- |
| Overview and introduction | Spacecraft hotspots, keyboard and touch, video playback, captions, transcript, unavailable media, overview links, every step, Back, Skip, direct links and disabled storage. |
| Guided tour | All five steps, keyboard focus, opening a relationship, reading the report, a broken archive, pending and failed searches, retry, Continue and exiting to the graph. |
| Explorer | All four modes, switching while busy, comparison streaming, exact and differing evidence, retrying one row, citation matrix, graph handoff, copy, history, record inspector and exports. |
| Map | Landmark and full views, pan, drag cancellation, keyboard activation after dragging, zoom, fit, filters, communities, neighbors, source dots, and all 4,225 start and end pairs. |
| Timeline | Playback, scrubber, event selection, telemetry, record links, radio search before and after the first mention, channel selection, request failure and late responses. |
| Sources | Time, phrase and identifier search, exact filters, next page, empty states, speaker and section filters, neighboring passages and recovery after a failed download. |
| Index lab | Phrase pairs, both index sizes, the audit, queries on both Standard indexes, context changes, citations, replayed prompts and downloadable artifacts. |
| How it works | Example walkthrough, methods, coverage examples, source links, explanations, handoff to the answer or graph and exports. |
| Access | Anonymous access checks for data, media and APIs, wrong credentials, sign-in, session flags, authenticated video seeking, disabled hosted generation, sign-out and Back. |

The [interaction checklist](interaction-checks.csv) maps 324 JSX controls and handlers across 25 files. An instrumented browser run recorded 321 locations. The sign-out form was checked separately in the private build at three widths. Two more handlers switch between evidence and a summary and preserve keyboard focus when a summary arrives. [Foundry browser tests](../tests/browser/foundry.spec.ts) exercise both with local evidence and a simulated response stream. Repeated controls share a location.

The browser checks used Chromium, with additional end-to-end sessions in Firefox ESR 153 and WebKitGTK 2.52.6. The venting search, the link between the sighting and tank 1, the three report citations and the report itself passed on both engines. In these checks the Linux WebKit window enforced a 447 px minimum width. Firefox and Chromium also ran at 320 and 390 px. Automated accessibility scans used axe. The delayed-search checks measured all four button positions before and after the response. None moved at 320 × 568, 390 × 844, 667 × 375, 768 × 1024, 1180 × 720 or 1440 × 900. External links were checked for their intended HTTPS destination and opening behavior. Downloaded app artifacts were compared byte for byte with their originals.

## Reproduce the checks

- After [local setup](../README.md#run-from-source), install Chromium as described in [Contributing](../CONTRIBUTING.md#check-a-change). `npm run verify` checks formatting, the encoder, Python tests, 120 searches against the [published results](evaluation.md), the production build and the browser suite. Use `FLIGHTPATH_LAYOUT_AUDIT=1 npm run verify` for the expanded map checks. The upstream LanceDB integration may emit deprecation warnings.
- The [home screen tests](../tests/browser/motion.spec.ts) hold back both fonts until the title is visible. They measure the “Apollo 13” text itself before and after the fonts arrive. A change in the letters can be visible even when the heading box stays still.
- [Search regression tests](../tests/browser/search.spec.ts) interrupt a real response after its headers, split a partial comparison into multiple byte chunks and end a stream early. The tests check that completed answers survive, that stale results cannot replace a new method and that an unfinished request can be canceled or retried. One rerun exposed a race in the test. Its clock advanced by 23 seconds before an unrelated archive transfer completed. The isolated timeout checks now wait for the transfer. An additional phone test deliberately interrupts both operations, retries each separately and verifies the highlighted Board passage. Another mobile test opens a streamed result in Explorer while two methods are stalled. Reopening Compare requests only the missing methods and the inspected result stays in place. Each of the nine search cases passed five consecutive runs.
- The [private-image tests](../tests/test_responsiveness.py) check startup behavior, retry, timeouts and result provenance. The [evidence check](../scripts/check_examples.py) found matching engines, answer blocks, quotations, source IDs and retrieved record sets in all 116 comparisons, including six answers with no supporting evidence. The order of internal trace records and token counts can vary. Run `npm run check:examples` from the repository root with Node.js 24 and the local encoder. It generates the 29 example prompts and compares each saved answer with a new search through the streaming API.
- `npm run test:model` exercises the optional local Qwen3 setup, including generation on both indexes and exporting fresh search calls. It requires the [local model dependencies](standard.md#run-locally).
- The first staged build passed functional checks but still took 8.31 seconds to return the guided answer. It depended on the runtime home directory. The replacement image copies the runs into the application tree. A new test changes the home directory and working directory. The protected smoke test checks for 29 saved prompts, rejects an index startup delay of at least one second on the guided answer and verifies that the file cannot be downloaded.
- [Protected deployment checks](implementation.md#password-protected-vercel-deployment) use a private file for credentials. Keep that file outside the repository.

Automated coverage cannot establish how every person will use the app. Mobile dimensions were emulated. The cross-browser checks used Linux engines, and the timing samples are separate from sustained capacity testing.

## Social film

The [82-second demo](social/README.md) uses real results and compresses the waiting time. There are two framings, each with an open-caption version and an alternate version for selectable captions. The checked-in files have open captions.

All four exports decoded to 2,460 frames at 30 fps. No black or frozen intervals were detected. The four AAC streams were identical at −15.8 LUFS integrated and −1.7 dB true peak. Each file passed 15 browser seeks and played through the end. On the alternate edits the browser loaded all 29 English cues and displayed the right caption, or no caption, at every seek. These tests cover the exported MP4s before any social network processes them.
