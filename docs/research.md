# Why a flight archive fits GraphRAG

Research snapshot, 26 December 2026

[Microsoft's current README](https://github.com/microsoft/graphrag#graphrag) describes a research project in maintenance mode. The [3.3.0 PyPI release](https://pypi.org/project/graphrag/3.3.0/) is from 8 October 2026. This project targets that exact [source revision](https://github.com/microsoft/graphrag/tree/5faaaf4f5685fa2056fa8c3bf9342cb089f2942f). Its [changelog](https://github.com/microsoft/graphrag/blob/v3.3.0/CHANGELOG.md) covers streaming and table providers in 3.0.x, Cosmos support in 3.1, SQLite caching in 3.2 and bulk reads in 3.3. Pinning matters because workflows, schemas and model configuration have changed between releases.

## What to demonstrate

- The [original paper](https://arxiv.org/abs/2404.16130) addresses questions about an entire collection. A passage can tell you when the crew reported trouble. Understanding how they survived takes multiple accounts, a timeline and connections across engineering systems.
- [Microsoft's query documentation](https://github.com/microsoft/graphrag/tree/v3.3.0/docs/query) distinguishes Basic (nearest chunks), Local (entity context, relationships and evidence), Global (map and reduce community reports) and DRIFT (report primer and local follow-ups). Compare the same question across these methods. A short exact quote can be a better answer than a broad synthesis.
- [Bring Your Own Graph](https://github.com/microsoft/graphrag/blob/v3.3.0/docs/index/byog.md) permits a reviewed graph before Leiden clustering. The [indexing guide](https://github.com/microsoft/graphrag/blob/v3.3.0/docs/index/methods.md) describes the cost of standard extraction and the noise in co-occurrence graphs. In radio traffic, two mentions of “Houston” are particularly weak evidence for a causal link. Use explicit claims and preserve their source locations.
- The [model protocol](https://github.com/microsoft/graphrag/blob/v3.3.0/docs/config/models.md#model-protocol) allows local adapters. An extractive adapter can keep a classroom demonstration repeatable, show citations verbatim and avoid a recurring bill. This trade-off limits the flexibility of the writing.
- [Microsoft's benchmarking datasets](https://github.com/microsoft/graphrag-benchmarking-datasets), [GraphRAG-Bench (ICLR 2026)](https://github.com/GraphRAG-Bench/GraphRAG-Benchmark) and [WildGraphBench (ACL 2026 Findings)](https://github.com/BstWPY/WildGraphBench) motivate testing single facts, cross-source questions and themes separately. Include unanswerable prompts. Show the artifacts and give readers a way to check claims. No performance numbers are borrowed from these benchmarks.

## Why Apollo 13

A crew trying to breathe, keep warm and return home presents a familiar goal. One failure put three resources at risk. People and machines recur across a public, time-stamped record, allowing visitors to verify why a path is meaningful. The flight loop documents guesses and improvised work. The Board describes evidence assembled afterward. Confusing the two would erase the conditions under which the crew had to make decisions.

Three useful investigations are the origin of the undervoltage call, the improvised carbon dioxide filter and the reason a course correction could change how long supplies had to last. Readers can test whether retrieval changes with the scale of their question. A path is a sequence of documented associations. Its existence alone never establishes causation.

## What the experiments reveal

Two different questions can fail at different stages. In the [phrase experiment](../data/README.md#index-lab), a parser can mistake a radio acknowledgment for a name. Increasing the chunk size then multiplies the number of nearby phrases. In the [language model experiment](standard.md), the larger graph brought a missing passage into Local search, yet a model that correctly copied a time still misunderstood an instruction. This is why Flightpath exposes proposed links, retrieved context, final citations and the underlying words separately.

The [120-search check](evaluation.md) tests whether the live engines cite a set of selected sources and decline unsupported questions. It is an inspection tool for this archive. There is no independent test set or blind grading of answer quality.
