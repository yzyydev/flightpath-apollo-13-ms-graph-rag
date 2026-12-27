# Why a flight archive fits GraphRAG

Research snapshot, 26 December 2026

[Microsoft's current README](https://github.com/microsoft/graphrag#graphrag) describes a research project in maintenance mode. The [3.3.0 PyPI release](https://pypi.org/project/graphrag/3.3.0/) is from 8 October 2026. This project targets that exact [source revision](https://github.com/microsoft/graphrag/tree/5faaaf4f5685fa2056fa8c3bf9342cb089f2942f). Its [changelog](https://github.com/microsoft/graphrag/blob/v3.3.0/CHANGELOG.md) covers streaming and table providers in 3.0.x, Cosmos support in 3.1, SQLite caching in 3.2 and bulk reads in 3.3. Pinning matters because workflows, schemas and model configuration have changed between releases.

## What to demonstrate

- The [original paper](https://arxiv.org/abs/2404.16130) addresses questions about an entire collection. A passage can tell you when the crew reported trouble. Understanding how they survived takes multiple accounts, a timeline and connections across engineering systems.
- [Microsoft's query documentation](https://github.com/microsoft/graphrag/tree/v3.3.0/docs/query) distinguishes Basic (nearest chunks), Local (entity context, relationships and evidence), Global (map and reduce community reports) and DRIFT (report primer and local follow-ups). Compare the same question across these methods. A short exact quote can be a better answer than a broad synthesis.
- [Bring Your Own Graph](https://github.com/microsoft/graphrag/blob/v3.3.0/docs/index/byog.md) permits a reviewed graph before Leiden clustering. The [indexing guide](https://github.com/microsoft/graphrag/blob/v3.3.0/docs/index/methods.md) describes the cost of standard extraction and the noise in co-occurrence graphs. In radio traffic, two mentions of “Houston” are particularly weak evidence for a causal link. Use explicit claims and preserve their source locations.
- The [model protocol](https://github.com/microsoft/graphrag/blob/v3.3.0/docs/config/models.md#model-protocol) allows local adapters. An extractive adapter can keep a classroom demonstration repeatable, show citations verbatim and avoid a recurring bill. This trade-off limits the flexibility of the writing.

## What the 2026 benchmarks change about the demo

[Microsoft’s evaluation datasets](https://github.com/microsoft/graphrag-benchmarking-datasets) pair multi-hop HotpotQA with 125 open-ended questions about podcast interviews. A good test needs both a question with a specific answer and a question that asks for a pattern. In the flight archive, “Which ship recovered the crew?” and “How did the mission change?” exercise different capabilities.

[GraphRAG-Bench (ICLR 2026)](https://github.com/GraphRAG-Bench/GraphRAG-Benchmark) examines construction, retrieval and generation separately. Flightpath lets you inspect those stages. If an answer omits a fact, first look for the proposed link in **Model audit**. Next check which passages reached the prompt. Finally read the generated answer in **Search replay**. Fixing an omission during extraction can still leave a wrong answer.

[WildGraphBench (ACL 2026 Findings)](https://github.com/BstWPY/WildGraphBench) uses Wikipedia’s references to test single facts, multi-fact questions and summaries. A multi-fact question can require *both* an instruction and a measurement. We give those two pieces of evidence separate targets. We also include questions the collection cannot settle. These are design choices for our own [development set](evaluation.md), with no borrowed benchmark scores.

## Why Apollo 13

A crew trying to breathe, keep warm and return home presents a familiar goal. One failure put three resources at risk. People and machines recur across a public, time-stamped record, allowing visitors to verify why a path is meaningful. The flight loop documents guesses and improvised work. The Board describes evidence assembled afterward. Confusing the two would erase the conditions under which the crew had to make decisions.

Three useful investigations are the origin of the undervoltage call, the improvised carbon dioxide filter and the reason a course correction could change how long supplies had to last. Readers can test whether retrieval changes with the scale of their question. A path is a sequence of documented associations. Its existence alone never establishes causation.

## What the experiments reveal

Two different questions can fail at different stages. In the [phrase experiment](../data/README.md#index-lab), a parser can mistake a radio acknowledgment for a name. Increasing the chunk size then multiplies the number of nearby phrases. In the [language model experiment](standard.md), the larger graph brought a missing passage into Local search, yet a model that correctly copied a time still misunderstood an instruction. This is why Flightpath exposes proposed links, retrieved context, final citations and the underlying words separately.

In the [four-method replay](model-methods.md), Basic and Local both supplied the crew’s instructions. Only Basic’s answer described the arch. Removing the generated reports from the Local prompt eliminated one false claim but failed to recover the missing step. Better source coverage is only one part of answer quality.

| What the reader needs | Where to start | What to check before trusting it |
| --- | --- | --- |
| A particular transmission | Sources or time-limited Radio search | Look at the speaker code, exact words and cutoff. A similar phrase can refer to a different vent. |
| Evidence for one narrow question | Basic | Do the nearest passages answer the question or simply repeat its vocabulary? |
| A link between systems | Local | Read each link’s evidence. Did oxygen loss affect power directly or through the fuel cells? |
| Themes across the archive | Global | Compare the community reports with original records. Which voices disappeared in the summaries? |
| An open question with several parts | DRIFT | Read its proposed and selected follow-ups. Check how much new evidence the extra calls found. |

The [120-search check](evaluation.md) tests whether the live engines cite a set of selected sources and decline unsupported questions. It is an inspection tool for this archive. There is no independent test set or blind grading of answer quality.
