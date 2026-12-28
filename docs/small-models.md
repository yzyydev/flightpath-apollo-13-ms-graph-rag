# Can a small model explain the Apollo 13 repair?

**28 December 2026** · [Local Draft](standard.md#ask-new-questions-without-rebuilding) now uses LFM2.5-230M to help select excerpts. Explorer keeps its reviewed answers and citations. Qwen3-0.6B remains available for the original draft and Standard experiments.

## Tuning Draft

**[Follow-up on 200 questions](selection/README.md)** · The current draft scored 623/1,000 across five runs. A prompt allowing up to three sentences returned one letter or X every time. The 40/40 below refers to the original Apollo set in its original passage order.

**The best prompt alone fell short of 40.** On the same [40 Local questions](small-models-review.csv), the 16-word instruction “Answer the Apollo 13 question briefly using only the evidence. Say when a fact is missing.” lost one pass for Liquid and three for Qwen. Liquid sometimes reversed the 28 V flight and 65 V ground supplies. Qwen sometimes invented a tape serial number.

| Passes out of 40 | Qwen3-0.6B | LFM2.5-230M |
| --- | ---: | ---: |
| Original, temperature 0 | 22 | 21 |
| Brief, temperature 0 | 19 | 20 |
| Original, publisher sampling | 24 / 21 / 19 | 20 / 21 / 18 |
| 36-word instruction, temperature 0 | 23 | 20 |
| Same instruction, temperature 0.1, repetition penalty 1.00 | 24 / 24 / 24 | 20 / 22 / 20 |
| Same instruction, temperature 0.1, repetition penalty 1.05 | 25 / 25 / 24 | 19 / 18 / 21 |
| Sentence selection and assembly, temperature 0 | 30 | **40** |
| Same selection with passage order reversed | 27 | 38 |

Liquid recommends [extraction](https://huggingface.co/LiquidAI/LFM2.5-230M) and [temperature 0.1, top-k 50 and repetition penalty 1.05](https://huggingface.co/LiquidAI/LFM2.5-230M-GGUF). [Qwen’s non-thinking guidance](https://huggingface.co/Qwen/Qwen3-0.6B#best-practices) suggests 0.7, top-p 0.8, top-k 20 and min-p 0. We tested both, then held top-k 50, top-p 0.95 and min-p 0.05 fixed for the penalty comparison. Both used the checkpoint’s [chat template](https://docs.liquid.ai/lfm/key-concepts/text-generation-and-prompting). Sampled trials ran on the development CPU for Qwen and in a Vercel Sandbox for Liquid, in seed order 13, 41, 97.

**What earned 40.** The [11-word instruction](../atlas/excerpts.py) asks “Which sentence best answers the question? Reply with the letter only.” A grammar permits one label or X for none. Flightpath checks for missing attributes, ranks passages using word overlap and the selection, and keeps context for explanations. It can override a choice, join two timed steps or label a plan and its alternative. The [same rules without a model](draft-review.csv) scored **38/40**. Liquid changed six drafts and resolved the fuel-cell shutdown and quantity-gauge questions. All nine warranted declines came from the rules. Seven were stress cases that the app normally stops before inference.

**Limits.** The Apollo panel is a tuned development set. An AI reviewer assessed the new drafts against the original criteria with model names visible. Reversing the passages cost Liquid two passes. In [separate synthetic checks](draft-probes.csv), Liquid passed 28/30 during tuning (h) and 23/30 on fresh cases (u). On the fresh set Qwen passed 20/30 and the rules alone passed 23/30. Liquid found 13 of 15 expected facts but returned an excerpt for five of 15 unanswered questions. A passage can mention the subject and still lack the requested fact.

The [review](draft-review.csv) uses `q` for Qwen, `l` for Liquid, `pub` for publisher settings, `balanced` for the 36-word prompt, `low` and `pen` for the two penalties. G means pass, P partial, U unsupported. The last four columns record the selected letters before assembly. In the synthetic checks, `\n` marks a line break. A hit requires every `|`-separated phrase, ignoring case, or an explicit decline when Expected is blank.

| One Vercel Sandbox CPU, 2 GiB · median / p95 | Qwen | Liquid |
| --- | ---: | ---: |
| Original | 2.85 / 4.34 s | 1.00 / 1.68 s |
| Brief | 2.19 / 3.82 s | 0.84 / 1.52 s |
| Selection and assembly | 1.57 / 2.00 s | 0.55 / 0.67 s |

The [paired runner](../scripts/slm/tune.py) used llama.cpp b13723, Q4_K_M, one CPU thread, a 2,048-token context and no prompt cache. Free-form drafts allowed 240 output tokens. Selection allowed four and used two. All timings in this table cover one pass on the same Sandbox after readiness, excluding retrieval. Three further Liquid passes in shuffled order reproduced every draft. Including retrieval, the local app returned the same 33 drafts in 0.63 s median in an in-process test. No production traffic was involved.

After the [source setup](#repeat-the-experiment), prepare the panel, download just these two checkpoints and use a fresh output directory. Review the JSONL against the actual evidence. The runner reports timing and answer digests, leaving judgment to the reader.

```sh
uv run --locked python -m scripts.slm.prepare
uv run --locked python -m scripts.slm.download Qwen3-0.6B LFM2.5-230M
uv run --locked python -m scripts.slm.tune --trials original brief publisher balanced balanced-low balanced-penalty select reverse
```

## The same 40 questions

The original free-form comparison ran on one [Vercel Sandbox](https://vercel.com/docs/sandbox) CPU with 2 GiB of RAM in Washington, D.C. Each model saw the same passage text, question order and token budget. Times include unsuccessful attempts. Peak memory covers the model process across all 50 prompts, including seven extractions and three additional tour modes.

| Model · 8,192 tokens | Median | p95 | Pass | Partial | Unsupported | Rejected | Peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Qwen3-0.6B](../data/README.md#local-language-model) | 4.38 s | 7.16 s | 22 | 8 | 10 | 0 | 1,581 |
| [LFM2.5-230M](https://huggingface.co/LiquidAI/LFM2.5-230M) | 1.30 s | 2.24 s | 21 | 5 | 14 | 0 | 385 |
| [LFM2.5-350M](https://huggingface.co/LiquidAI/LFM2.5-350M) | 1.83 s | 3.33 s | 12 | 7 | 21 | 0 | 513 |
| [LFM2-700M](https://huggingface.co/LiquidAI/LFM2-700M) | 4.64 s | 8.28 s | 20 | 4 | 15 | 1 | 907 |
| [LFM2.5-1.2B-Instruct](https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct) | 6.76 s | 9.18 s | 25 | 2 | 13 | 0 | 1,338 |
| [LFM2-1.2B-RAG](https://huggingface.co/LiquidAI/LFM2-1.2B-RAG) | 6.86 s | 11.11 s | 21 | 3 | 16 | 0 | 1,339 |

230M was faster on all 40 questions. It passed five questions Qwen missed and missed six Qwen passed. Instruct passed seven that Qwen missed and lost four. On the heater voltage question the RAG specialist supplied both expected numbers but reversed their meaning. The ground circuit used 65 V and the spacecraft used 28 V.

**How to read the [question review](small-models-review.csv).** An AI reviewer read drafts by question with model labels hidden during grading. Some examples were visible during debugging. Pass requires a grounded answer or a warranted refusal. Partial means an omission or vague answer. A material invented or incorrect detail takes precedence as unsupported. Rejected includes cutoffs, empty text or reasoning tags in the answer. This is one qualitative review on a small development set. Small differences are inconclusive.

[Thirty questions](../data/evaluation.psv) and [ten extra checks](../data/foundry_checks.psv) used the reviewed graph and MiniLM. Local returned evidence for 33. On those, Qwen passed 16 with 9 unsupported, 230M passed 17 with 11 unsupported and Instruct passed 20 with 11 unsupported. Seven missing-answer questions would normally stop before drafting. For these stress tests only, every model received the same unrelated filter evidence. Question 37 tests a different gap. The archive has a splashdown date but the retrieved text omits it.

## What fits beside Flightpath?

The [Vercel container](https://vercel.com/docs/functions/runtimes/container) uses a standard [Function allocation](https://vercel.com/docs/functions/limitations) of one vCPU and 2,048 MiB. The following is an in-process API test in an equally sized Sandbox. It loaded MiniLM, Explorer and both research indexes, then ran five drafts and one four-mode comparison per model. The two process peaks may occur at different times. Their sum is a conservative planning estimate for these requests.

| Model · 2,048 tokens | Guided draft | Median of five drafts | App + model peak sum | Compare after drafting |
| --- | ---: | ---: | ---: | ---: |
| Qwen3-0.6B | 3.96 s | 3.64 s | 1,486 MiB | 234 ms |
| LFM2.5-230M | 1.85 s | 1.31 s | 904 MiB | 384 ms |
| LFM2.5-350M | 2.32 s | 1.91 s | 1,036 MiB | 237 ms |
| LFM2-700M | 4.48 s | 4.42 s | 1,427 MiB | 242 ms |
| LFM2.5-1.2B-Instruct | 5.71 s | 5.71 s | 1,862 MiB | 277 ms |
| LFM2-1.2B-RAG | 5.75 s | 7.08 s | 1,862 MiB | 267 ms |

All six completed. The 1.2B models leave little margin. Before adding a model, warm Local took 66 ms and Compare 308 ms on the tour question. The model slot handles one request at a time. This test excludes HTTP transport, the password gate, image startup and concurrent visitors. The hosted image ships without llama.cpp or GGUF files. Deploying a new model would require separate packaging, load testing and a license check.

A separate 2,048-token replay of all 300 prompts across the six models produced identical answer text and stop status to the main run. Qwen's peak fell from 1,581 to 907 MiB. The shorter window fits these drafts. Standard queries can need substantially more. The two Sandboxes reported different Xeon clock rates, 2.50 and 2.90 GHz, so speed changes cannot be attributed to context alone.

## Latest models and mixture of experts

- [LFM3-1.7B](https://huggingface.co/LiquidAI/LFM3-1.7B) was the latest standalone general text model found in [Liquid’s catalog](https://huggingface.co/LiquidAI/models?sort=created). On a second 1-vCPU Sandbox it took 27.02 s median and 46.68 s p95, versus 3.07 s and 4.63 s for Qwen. Only eight drafts were usable, six passed. Twenty-two exposed reasoning tags despite thinking being disabled, and ten hit the 240-token cap.
- December’s [DSpark](https://huggingface.co/LiquidAI/LFM3-1.7B-DSpark-GGUF) and [DFlash2](https://huggingface.co/LiquidAI/LFM3-1.7B-DFlash2-GGUF) are companion models for speculative decoding. In a separate six-question test on two CPUs with a zero reasoning budget, each took 20.51 s median and over 2,300 MiB. LFM3 alone took 10.64 s and 1,860 MiB. These CPU results depend on the runtime and hardware.
- [LFM2.5-8B-A1B](https://huggingface.co/LiquidAI/LFM2.5-8B-A1B) used 8,068 MiB in a 4-vCPU, 8-GiB Sandbox. The 4.80 GiB of Q4 weights alone exceed the 4 GB Function ceiling. Eleven drafts finished, ten passed and 29 hit the cap. Median time was 15.65 s against 1.10 s for Qwen **on that machine**. The number of active parameters per token understates the memory needed for the experts.
- A five-request screen of [LFM2.5-2.6B](https://huggingface.co/LiquidAI/LFM2.5-2.6B) reached 2,963 MiB. Four requests hit their caps. The [24B MoE](https://huggingface.co/LiquidAI/LFM2.5-24B-A2B) stayed untested. Its 13.53 GiB Q4 file exceeds the [Sandbox budget](https://vercel.com/docs/sandbox/pricing) before inference.

### A structured answer changed LFM3

A single required JSON string called `answer` and a 2,048-token context yielded 40 nonempty answers per model on a fresh 1-vCPU, 2-GiB Sandbox. Both the format and the context changed from the main run. Only aggregates were retained for this pass.

| Model | Median | p95 | Peak MiB | Lookup matches / 16 | Gap phrases / 8 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Qwen3-0.6B | 3.22 s | 6.21 s | 909 | 11 | 2 |
| LFM2.5-230M | 1.39 s | 3.34 s | 310 | 11 | 3 |
| LFM2.5-1.2B-Instruct | 5.37 s | 6.91 s | 1,266 | 12 | 6 |
| LFM3-1.7B | 9.47 s | 18.26 s | 1,885 | 15 | 8 |

[Literal checks](../scripts/slm/results.py) count answers containing all expected markers on 16 lookups with evidence and expressions such as “does not mention” on eight unsupported questions. They can miss paraphrases or reward contradictory claims. They cannot establish accuracy or be compared with the graded pass counts. LFM3 is a candidate for structured output on a separate worker. Its process alone leaves only 163 MiB for an app that used about 600 MiB.

## Can they build the index?

The [seven-passage Standard study](standard.md) ran separately on 2 vCPUs and 4 GiB, with Microsoft GraphRAG 3.3.0, fresh storage and the original extraction schema. The repair question asks how tape and a cue card adapted the filters.

| Model | Index | Entities / links / reports | Empty extractions | Repair | Hour lookup |
| --- | ---: | ---: | ---: | ---: | ---: |
| Qwen3-0.6B | 73.49 s | 9 / 5 / 4 | 4 | 9.83 s | 8.34 s |
| LFM2.5-1.2B-Instruct | 127.41 s | 24 / 15 / 9 | 0 | 27.14 s | 24.32 s |

Both found hour 93. Qwen missed the crew’s readback (`A5995`) and confused carbon dioxide removal with oxygen control. Instruct retrieved all seven passages and described the arch but claimed it kept the canisters from being sucked in. The arch kept the **bag** from collapsing. LFM2.5-230M never finished indexing. Four report generations reached 768 tokens.

A separate seven-prompt extraction check included [350M Extract](https://huggingface.co/LiquidAI/LFM2-350M-Extract) and [1.2B Extract](https://huggingface.co/LiquidAI/LFM2-1.2B-Extract). Both returned seven schema-valid objects, but the first linked Swigert to his speaker code and the second used “Okay” as a target. More triples alone do not demonstrate better evidence.

## Repeat the experiment

Use Linux, the [source setup](../README.md#run-from-source) and [llama.cpp b13723](standard.md#run-locally). Review each model’s terms before downloading. The [Liquid license](https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF/blob/cd0c74c575b5c416f3011b5b4c298077f26ca8c2/LICENSE) includes a US$10 million annual revenue condition for commercial use. The repository’s MIT license covers Flightpath code. Model weights stay outside Git.

```sh
uv run --locked python -m scripts.slm.prepare
uv run --locked python -m scripts.slm.download Qwen3-0.6B LFM2.5-230M LFM2.5-1.2B-Instruct
uv run --locked python -m scripts.slm.run Qwen3-0.6B LFM2.5-230M LFM2.5-1.2B-Instruct
uv run --locked python -m scripts.slm.results artifacts/slm/results/*.jsonl
uv run --locked python -m scripts.slm.resident Qwen3-0.6B LFM2.5-230M
uv run --locked python -m scripts.slm.standard LFM2.5-1.2B-Instruct
```

- [Pins](../scripts/slm/models.json) specify revisions, byte counts and SHA-256 for Q4_K_M weights. Download each additional model by name. Use a fresh `--out` directory per run. `--repeats N` applies to both the runner and results reader.
- [Preparation](../scripts/slm/prepare.py) uses the original Qwen3 Draft and Standard prompts. [The runner](../scripts/slm/run.py) starts an authenticated loopback server, one slot and one thread by default. It disables prompt reuse and thinking, sets seed 13 and temperature zero, then shuffles prompts identically across models. First-pass timings include the first request after readiness. Startup, checksum verification and downloads are excluded. p95 uses nearest rank. Each profile is one pass.
- For structured drafts add `--context 2048 --questions --json-answer`. For the MoE use `--threads 4` and include Qwen on the same host. For the companion probes use `LFM3-1.7B --threads 2 --context 2048 --zero-budget --only q01 q11 q15 q25 q34 q40` with and without `--drafter DSpark` or `--drafter DFlash2`. Download the matching companion first.
- Raw local outputs are untrusted model text. Keep them private. Re-read answers against their actual evidence after any rerun. CPU settings can change individual outputs even at temperature zero.
