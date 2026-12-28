# Can LFM2.5-230M select several sentences?

**Keep the current Draft.** The proposed prompt never returned a pair or triple in 1,000 calls. The current system can still answer a multi-part question because Flightpath adds context from the supplied passages. It passed 227 of the 405 trials that needed two or three sentences. The rules alone passed 231.

For example, [l02](../../data/selection/links.jsonl) asks when the PC+2 maneuver took place and how long the engine fired. The first run needed A (079:28) and C (263.4 seconds). The new prompt picked F, a different burn. The current draft included both required facts and an extra maneuver.

## Five runs on five sets

Each row counts passes across 40 questions × 5 runs. The first set was used for earlier tuning. The other four were written and audited before inference. No question from the new sets was used to change either system.

| Set | Current draft | Proposed excerpts | New prompt with current rules | Rules alone |
| --- | ---: | ---: | ---: | ---: |
| [Original Apollo](../small-models-review.csv) | 194 | 57 | 165 | 184 |
| [Apollo lookups](../../data/selection/facts.jsonl) | 159 | 91 | 147 | 160 |
| [Apollo connections](../../data/selection/links.jsonl) | 112 | 6 | 105 | 107 |
| [Everyday situations](../../data/selection/transfer.jsonl) | 90 | 26 | 66 | 98 |
| [Missing details and close alternatives](../../data/selection/gaps.jsonl) | 68 | 82 | 95 | 37 |
| **Passes out of 1,000** | **623** | **262** | **578** | **586** |

The current prompt selects one sentence or X. [Flightpath’s rules](../../atlas/excerpts.py) can replace the choice, keep surrounding evidence or decline. The proposal displays the chosen sentences in passage order. We also replayed its choices through the same rules to compare selectors while holding assembly fixed. The instruction, grammar and token limit changed together. This comparison was possible because every output was a single label. The rules-only control receives no choice. Both replays took no additional model calls.

| Recorded choices | Passage order | Seed | Current / 200 | Proposed / 200 | New with rules / 200 | Rules / 200 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [Run 1](run1.csv) | Original | 13 | 129 | 57 | 127 | 119 |
| [Run 2](run2.csv) | Original | 41 | 129 | 57 | 127 | 119 |
| [Run 3](run3.csv) | Reversed | 97 | 118 | 47 | 100 | 113 |
| [Run 4](run4.csv) | Shuffled | 137 | 124 | 48 | 108 | 116 |
| [Run 5](run5.csv) | Shuffled | 211 | 123 | 53 | 116 | 119 |

Repeated displays gave identical choices. These runs cover 200 questions and 605 distinct question/order pairs. Giving each question equal weight, then each distinct order equal weight within a question, the 160 new questions scored **53.1% current, 24.6% proposed, 50.6% new with rules and 50.2% rules alone**. The proposal lost 28.5 percentage points against current (paired 95% bootstrap interval −36.8 to −20.1). With assembly held fixed the difference was −2.5 points (−7.1 to +2.2). We resampled whole questions 50,000 times with seed 84291. Some questions share source records. These intervals describe this test mix and cannot establish general accuracy.

## What the model actually selected

The [runner](../../scripts/slm/selection.py) kept the user message identical, including the lettered evidence and `X. None of the above.`

The current system asks for one letter.

```text
Which sentence best answers the question? Reply with the letter only.
```

The proposed instruction asks for all necessary sentences.

```text
Select all sentences needed to answer the question.
Return only their letters. Return X if insufficient.
```

| Exact evidence set before assembly | Single | Multi |
| --- | ---: | ---: |
| One sentence needed | 222 / 320 | 174 / 320 |
| Two or three needed | 0 / 405 | 0 / 405 |
| Decline required | 33 / 275 | 88 / 275 |
| **Total** | **255 / 1,000** | **262 / 1,000** |

Multi gained 55 correct declines and lost 48 one-sentence answers. It declined 110 of 725 answerable trials, compared with 16 for single. Always declining would score 275 on this metric. Reordering the same evidence changed which sentence or X was chosen on 140 of 200 questions with multi and 105 with single. In a separate [200-call diagnostic](format.csv), appending `Use commas between letters. Example output: A,C` produced 47 exact hits and zero multi-letter replies.

The grammar allowed one letter or X for single, and one to three distinct letters in any order separated by commas or X alone for multi. We checked the grammar with llama.cpp across 28,828 valid and invalid strings. Both prompts used two tokens per reply including the stop token, well below their limits of four and twelve.

One Vercel Sandbox CPU, 2 GiB RAM, llama.cpp b13723, [pinned Q4_K_M weights](../../scripts/slm/models.json), temperature zero, thinking off, 2,048-token context, one thread and slot, no prompt cache. Each pair saw the same passage order. The first method alternated within each run. All 2,000 paired calls completed. Single took **533 ms median / 726 ms p95** and multi **538 / 730 ms**. Timings cover preparing the request, inference and validating the choice, excluding startup, retrieval and draft assembly.

## Review and reproduction

Two agents wrote the new sets. Separate agents checked them before testing and graded anonymous drafts. Another reviewer scored all 709 distinct question/draft pairs independently. The [grades](review.csv) agreed on 699. We accepted nine declines where only part of the question was supported and one reading above 100% where the question identified the gauge. G requires all essential facts or a warranted explicit decline, P marks an incomplete answer and U marks an unsupported assertion. One distinct U draft, t36, framed a shop’s return policy as an alternative to new packaging. The CSV retains both AI judgments and the final grade.

The [original labels](../../data/selection/original.jsonl) refer to the 40 Local requests from [the previous study](../small-models.md#tuning-draft). Seven missing-answer cases keep its deliberate distractors. The next 80 use verbatim [reviewed graph records](../../data/relationships.psv), identified by one-based row number after the header. The last 80 are synthetic. New sets supply evidence directly to isolate selection from retrieval. Gold strings list alternative minimal sets in original order. Context may resolve a pronoun. X means at least one required fact is missing. Recorded choices use displayed letters with commas removed. The [scorer](../../scripts/slm/selection_review.py) maps them back by passage and sentence position.

After [source setup](../../README.md#run-from-source), replay the saved results without an LLM.

```sh
uv run --locked python -m scripts.slm.prepare
uv run --locked python -m scripts.slm.selection_review --csv artifacts/pairs.csv
```

The export pairs each question with both choices, timings, four drafts, grades and original evidence. Its letter columns always use original order so you can compare runs. The per-run files above retain the letters as displayed during inference.

For fresh inference install [llama.cpp](../standard.md#run-locally) and review the [model license](../../data/README.md#local-language-model). Use a new output directory. The diagnostic runs separately.

```sh
uv run --locked python -m scripts.slm.download LFM2.5-230M
out=artifacts/selection-repeat
uv run --locked python -m scripts.slm.selection --out "$out" --prepare
uv run --locked python -m scripts.slm.selection --out "$out"
uv run --locked python -m scripts.slm.selection --out "$out" --format-probe
uv run --locked python -m scripts.slm.selection_review --results "$out" --packet "$out/blind.jsonl"
```

Review the anonymous drafts against the supplied evidence. Save `id,ticket,grade` as `review.csv` in that folder, then run `uv run --locked python -m scripts.slm.selection_review --results "$out"`. A ticket identifies a question and its exact draft text. The scorer rejects missing grades, changed inputs, cached responses and incomplete runs.
