# Archive sources

The corpus is frozen. No visitor prompt is sent to these sources. The app can search all 2,545 passages locally. Run `python scripts/fetch_archive.py` to recreate `public/archive.json` and `public/telemetry.json`. SHA-256 digests and Git revisions are pinned in the script. Its local cache is in `artifacts/downloads`.

| ID | Material | Provenance and transformations |
| --- | --- | --- |
| A | 10,876 transmissions, 1,736 passages | NASA, Test Division, Apollo Spacecraft Program Office, [Technical Air-to-Ground Voice Transcription](https://www.nasa.gov/wp-content/uploads/static/history/alsj/a13/AS13_TEC.PDF), April 1970. NASA's public radio record via Heiko Kueffen and [the JSON transcription](https://github.com/paddyredbeard/apollo-13.json/tree/420525c168d4109131f5a39b8126ef9e95cdf56f). Keep NASA words, clock and speaker only. IDs are one-based starting turn numbers. |
| F | 4,267 flight director loop lines, 389 passages | [Apollo 13 Real-time](https://github.com/issa-tseng/apollo13rt/tree/84173fdcd83fab47f4be482737776cd11f69f0b5), by Issa Tseng and contributors, CC0. A partial independent transcription of NASA Mission Control audio, approximately 055:47–062:07 mission time. IDs are lines in the source script. Annotation markup is stripped. 95 resumed turns reuse their initial start time. |
| B | 420 passages, chapters 3 through 5 | NASA, [Report of Apollo 13 Review Board](https://ntrs.nasa.gov/citations/20170000913), 15 June 1970. NASA [plain text](https://nssdc.gsfc.nasa.gov/planetary/lunar/apollo_13_review_board.txt) via [a versioned mirror](https://github.com/abeljgeorge/Mission-Lessons-RAG/blob/6b712cd7544dcacdc9f7afdaa5b9f7ee12cfe207/data/REPORT%20OF%20APOLLO%2013%20REVIEW%20BOARD.txt). The included material covers spacecraft, mission, analysis, findings and recommendations. IDs give the opening line in that file. Soft line breaks are joined and damaged degree symbols after digits restored. Chapters 1–2 and appendices are outside the corpus. |
| Chart | 247 samples of varying completeness | [Apollo 13 Real-time telemetry guide](https://github.com/issa-tseng/apollo13rt/blob/84173fdcd83fab47f4be482737776cd11f69f0b5/guide/tm.csv), CC0. Columns are elapsed seconds, tank 1 and 2 absolute pressure in psi, bus A and B voltage and fuel cell 1, 2 and 3 current in amps. These are illustrative readings from the guide, not flight-certified measurements. Empty values stay null. |

Times are ground elapsed time, in hours, minutes and seconds from liftoff. NASA's transcription contains typos, dropouts, uncertain speaker attributions and three nonstandard clock values (094:60:02, 094:60:09 and 127:26:61). The display preserves the source. Comparisons are in elapsed seconds. A mission event's time, the time of a call and a later reconstruction of the event can differ. The exact second of touchdown comes from the Board. The radio confirmation comes later.

The U.S. federal material is used for education. NASA does not endorse this independent demo. The [NASA media guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/) cover agency imagery and marks. Credit for the Apollo 13 mission insignia, crew recovery and Mission Control photographs goes to NASA via the [CC0 archive](https://github.com/issa-tseng/apollo13rt/tree/84173fdcd83fab47f4be482737776cd11f69f0b5/assets). The [spacecraft scene on the overview](../src/lunar-orbit.webp) is an AI-generated illustration and is excluded from retrieval.

## Reviewed graph

The pipe-delimited files are part of the index and can be inspected with a text editor. `entities.psv` provides names and aliases. `relationships.psv` is a table of reviewed factual links between them. The 1-based position of a row after the header is its stable relationship number. Weights from 1 to 10 express editorial emphasis for clustering. They do not measure truth or statistical confidence. `reports.psv` contains short editorial summaries and supporting relationships within the communities returned by Microsoft's algorithm. `topics.psv` is a retrieval vocabulary. It boosts concepts and their associated links inside matching native query contexts, including cases like “duct tape” where the astronaut actually said “gray tape”. The Basic baseline ignores these boosts.

`vectors.npz` contains only normalized MiniLM vectors and input digests. The upstream [all-MiniLM-L6-v2 encoder](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) is Apache-2.0 licensed. The local setup verifies a pinned [ONNX distribution](https://www.npmjs.com/package/@ryanstark24/sfgraph-models/v/1.10.0) and both files inside it. The model weights, notice and license are cached outside Git in `artifacts/minilm`.

## Index lab

`npm run index:lab` runs the Microsoft GraphRAG 3.3.0 `extract_graph_nlp` workflow twice. It uses spaCy’s [en_core_web_sm 3.8.0](https://github.com/explosion/spacy-models/releases/tag/en_core_web_sm-3.8.0) syntactic parser with named entities and raw co-occurrence weights. The verified model, logs and intermediate Parquet tables stay in `artifacts/`. The experiment uses only spoken text, with the same words at both scales.

| Unit | Units | Extracted phrases | Distinct pairs |
| --- | ---: | ---: | ---: |
| Radio transmission | 15,143 | 8,413 | 32,760 |
| Group of transmissions | 2,125 | 8,499 | 82,358 |

The lab stores an incidence list in `public/phrases.json`. Each integer in a unit points to its entry in that index’s sorted phrase list. The suffix in `A1.3` means the fourth line in passage `A1`. Units without phrases are counted but omitted from the list. Rebuilding checks every pair, weight and set of references against the native GraphRAG outputs. A pair scores once per unit, regardless of repeated mentions within the unit. The display offers phrases that have at least one neighbor.

These are two automatic extractions. Grouping changes both what the parser recognizes and which phrases are counted together. For example, “Houston” and “Roger” occur together in 28 single transmissions and 321 grouped passages. A high count can reflect radio procedure. The lab’s unreviewed connections never enter the evidence used by the Explorer.

## Local language model

The [five-set benchmark](../docs/selection/README.md) uses [evaluation fixtures](selection) separate from the index. The two new Apollo sets quote `relationships.psv`. The two everyday sets are fictional scenarios. Their facts never enter Explorer.

The [optional Explorer draft](../docs/small-models.md#tuning-draft) uses Liquid AI’s [LFM2.5-230M Q4_K_M](https://huggingface.co/LiquidAI/LFM2.5-230M-GGUF/tree/03502067c64ce32ac4fe87b0cec0310a1a13d3e9). Review the [LFM Open License](https://huggingface.co/LiquidAI/LFM2.5-230M-GGUF/blob/03502067c64ce32ac4fe87b0cec0310a1a13d3e9/LICENSE) before use. The [downloader](../scripts/slm/download.py) checks the revision, size and SHA-256 against the [pinned metadata](../scripts/slm/models.json). To supply the verified file locally, place it at `artifacts/LFM2.5-230M-Q4_K_M.gguf`.

The [optional Standard experiment](../docs/standard.md) uses [Qwen3-0.6B by Qwen](https://huggingface.co/Qwen/Qwen3-0.6B), quantized as [Q4_K_M by Unsloth](https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/blob/50968a4468ef4233ed78cd7c3de230dd1d61a56b/Qwen3-0.6B-Q4_K_M.gguf). Its Apache 2.0 license and notice are saved alongside the file when downloaded. The [loader](../atlas/llama.py) reads five pinned [TriPilot data fragments](https://www.npmjs.com/package/tripilot-model-qwen/v/0.1.0-alpha.1) from npm. It verifies the SHA-256 of each fragment and the reassembled file before use. It never runs code from those packages.

If you have the exact 396,705,472-byte file already, put it at `artifacts/Qwen3-0.6B-Q4_K_M.gguf`. The expected SHA-256 is `ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a`. Model weights stay outside source control. The saved output in `public/model-study.json` contains unverified model text, including demonstrable errors. Use the linked archive passages for historical claims.

The [four-method comparison](../docs/model-methods.md) uses the same model on the second seven-passage index. `public/model-methods.json` contains actual prompt messages and replies. `public/prompt-variants.json` records four additional prompt combinations with fixed source rows. Both include unverified model text. The [notices](../public/third-party.txt) cover prompt text supplied by Microsoft GraphRAG.
