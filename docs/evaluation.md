# Which evidence did each search method find?

Open **How it works → Check the evidence across methods** to inspect the saved results. Choose a question, open any target citation and use **Run this comparison** to send it through the live engines. The app always labels the actual search used in its trace.

## Reading the numbers

This is a small, deliberately transparent **development set** for this particular Apollo 13 demo. We used its failures to improve the search vocabulary, ranking, quote handling and refusal to answer. There is no independent test split. Do not extrapolate these figures to a different archive or use them as a ranking of Microsoft’s search engines.

[Thirty questions](../data/evaluation.psv) exercise four settings, for a total of 120 requests. Ten ask for a fact, ten require linked records, four address a theme and six are outside the archive’s scope. The 24 in-scope questions have 42 evidence targets in total.

| Requested setting | Targets available in context | Targets cited in answer | All targets cited | Declined outside scope | Basic fallbacks |
| --- | ---: | ---: | ---: | ---: | ---: |
| Local | 42/42 | 39/42 | 22/24 | 6/6 | 2 |
| Global | 30/42 | 29/42 | 13/24 | 6/6 | 2 |
| DRIFT | 40/42 | 37/42 | 20/24 | 6/6 | 2 |
| Basic | 15/42 | 9/42 | 4/24 | 6/6 | 0 |

- **Target.** A space separates required aspects in the `anchors` column. A slash separates acceptable passages for a single aspect. For the tape question, `A5934/A5995/A6017 B7367` asks for one construction record **and** the measured result. The app counts each target once.
- **Available.** A target was represented by a retrieved text unit or by a source linked to a relationship seen in a retrieved record. A Global report can carry a reviewed fact without containing the raw passage. The engine may have seen only that fact.
- **Cited.** At least one reference passage for that target appeared in the final answer. **All targets cited** counts questions for which every target was matched. Additional citations neither help nor incur a penalty.
- **Declined.** An out-of-scope question produced an empty list of answer blocks. Two of those six prompts used the Basic fallback in each graph setting. All the settings share the same scope filter.
- **Audit.** The evaluation also fails if an excerpt does not occur in a directly retrieved passage or a graph statement differs from its stored wording, lacks its exact reference set, or was absent from the search context.

## Why this is a limited measure

Citation coverage can miss an excellent answer that uses a different valid source. It can also reward a weak answer that cites the right passage. For example, B4041 describes the recovery location and names the ship. A sentence about only the location could match the ship question’s reference. A separate [content assertion](../tests/test_search.py) checks for “USS Iwo Jima” in the answer.

The methods have different information and answer budgets. Graph modes benefit from reviewed facts, curated aliases, mission-specific topic weights and potentially many citations per statement. Basic uses raw MiniLM neighbors and displays at most two short excerpts. A question with three targets cannot earn full coverage under that limit. The comparison does not isolate a causal effect of graph structure, measure hallucination rates or score the quality of generated prose.

Try “How did Mission Control use people and equipment to get the crew back?” Local cites two of the three target areas. It sees evidence for the other area during retrieval but omits it from the final answer. Open its search records to see where material was lost.

Now ask who said “let’s everybody keep cool”. Global sees a statement citing the flight director’s instructions in `F850`. The report paraphrases those instructions and omits the requested words. Global declines. Local and DRIFT retrieve the original line, including the time and speaker label. Basic misses this line in its eight nearest passages. You can still search the complete transcript directly in Sources.

## Reproduce

```sh
npm run evaluate
```

[The evaluator](../atlas/evaluate.py) reruns the real search engines and saves full responses under `artifacts/evaluation.json`. It checks the reference IDs, coverage and engine choices against [the saved run](../public/evaluation.json). Response times are excluded from equality checks. Differences in dependencies, CPU behavior or ranking changes can affect selection. After inspecting changed results, use `npm run evaluate -- --publish` to regenerate the tracked snapshot and update this table.

The interactive chart measures only the Explorer’s extractive answers. It excludes the separate generative model experiment.

The [starter question checks](../tests/prompts.spec.ts) exercise 12 questions from the Explorer and 22 from Timeline through the production HTTP API. Some questions recur in both places. These are regression tests for the classroom experience. Each requires a reference and an expected phrase in a Local answer. They do not form an independent benchmark.
