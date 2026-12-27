# One question, four searches with Qwen3

> How did the crew use tape and a cue card to adapt the carbon dioxide filters?

In passage **A5995**, Jack Swigert reads the instructions back to Houston at `090:38:31`. He describes forming an arch with the card and taping it down. Houston confirms the readback. The Review Board places the modification at 93 hours in **B7367**, almost two days before reentry.

This experiment runs Qwen3 **inside** Microsoft's four query engines on the same seven-passage [Standard GraphRAG index](standard.md) from run 2. Open the [twelve calls](../public/model-methods.json) to see every prompt, input table and unverified reply. The main Explorer runs separately on the much larger reviewed graph.

## Inspect the evidence

Open **Index lab → Search replay** in the [default app](../README.md#run-it). Choose **All four answers** or select a method. Expand **Inspect model calls** and step through the calls in order. Each step shows the records available at that point. **Inspect call** opens the exact messages and reply. The passage buttons open the original archive. No model installation is needed for the replay.

![Search replay showing the second Local follow-up of a DRIFT search and the sources it retrieved](search-replay.jpg)

| Method | Model calls | Input tokens | Output tokens | Distinct original passages in prompts | What the answer said |
| --- | ---: | ---: | ---: | ---: | --- |
| Basic | 1 | 1,020 | 39 | 5 | Described forming an arch. Check what it left out about fastening it. |
| Local | 1 | 2,496 | 54 | 5 | Called the cue card a communication tool. |
| Global | 4 | 1,423 | 259 | 0 | Placed the fix during reentry. |
| DRIFT | 6 | 7,802 | 890 | 4 | Gave a broad purpose but omitted the construction steps. |

Token counts are from llama.cpp for the recorded run and include intermediate calls. The passage column counts only original text records supplied in a Sources table. Global's seven reports derive from mission data. Its model never saw a source table.

- **Basic and Local** received the exact same five passage IDs. The order and table formatting differed. Local also had six generated community reports, ten entities and ten relationships. The communication claim in report 6 refers to the **tape**. The final answer assigns it to the **card**.
- **Global** divided the seven generated reports into batches of three, three and one. The second map call rated a statement about reentry 85 out of 100. That statement then appeared in the reduction. A model's relevance score cannot verify the date.
- **DRIFT** asked for a hypothetical answer to find similar reports. It used the nearest three to suggest five follow-ups. Microsoft’s search selected three. In this run the local searches explored the cabin limit, lithium hydroxide canisters and spacecraft systems. All missed the readback in A5995. Read the suggested questions alongside the ones actually pursued.

## Remove one input at a time

Open **Compare prompts** to try four versions of the same request. The five source passages appear in a different order in Basic and Local. Basic also quotes multiline CSV cells differently. To study the effect of the **generated** material, [variants.py](../atlas/variants.py) takes the recorded Local prompt, preserves the instructions, question and exact Sources table, and toggles two blocks. One contains community reports. The other contains entities and relationships. All four combinations were submitted to Qwen3 directly. Retrieval stayed fixed.

| Reports | Entities and links | Input tokens | What the answer said |
| --- | --- | ---: | --- |
| Included | Included | 2,496 | Reproduced Local’s claim about communication. |
| Included | Removed | 1,809 | Repeated the communication claim. |
| Removed | Included | 1,710 | Described a modified device but gave no assembly steps. |
| Removed | Removed | 1,023 | Described a support, also claimed a change to the oxygen system. |

That claim about communication appeared in both answers with reports and neither answer without them. Removing it still did not recover the arch. The pattern is worth investigating. The whole report block changed, including its length, so this cannot isolate the effect of a particular phrase or predict how another model would behave.

`npm run compare:prompts` repeats these four generation calls and writes `artifacts/prompt-variants.json`. The script always reads the **published** Local trace. Each [saved variant](../public/prompt-variants.json) includes a SHA-256 digest of the system message. Tests reassemble each combination byte for byte from the saved trace. The browser does the same when displaying a prompt.

## Reproduce the searches

Use [the CPU setup](standard.md#run-locally) with `llama-server` on your PATH. The commands use the [packaged Standard indexes](../public/standard-indexes.zip), with no repeat of the extraction step. Allow several minutes for DRIFT.

For interactive use, run `npm run start:model` and return to **Index lab → Search replay**. Under **Run a new search with Qwen3**, choose an index and method and ask a question. **Export calls** saves your question, messages, replies, record IDs, elapsed time and token counts. A new search replaces the previous live result. The saved examples remain available above.

To run from a terminal instead, use the following commands.

```sh
npm run compare:model
npm run compare:model -- --mode global --run 1 --question "What challenges did the crew face?"
```

The first command runs all four methods on run 2. Choose `basic`, `local`, `global` or `drift` to run one. Each invocation replaces `artifacts/model-methods.json`. Custom questions, retrieved inputs and generated outputs are in that local file. The published example is unchanged. For interactive requests see [the model endpoint](implementation.md#compare-the-two-standard-indexes).

[model_methods.py](../atlas/model_methods.py) loads the native tables and restores all three LanceDB collections. It uses Microsoft's `BasicSearch`, `LocalSearch`, `GlobalSearch` and `DRIFTSearch`. Each model call goes through one local Qwen3 slot. The adapter returns a single streaming chunk when requested. It validates structured responses with Pydantic. The answer streams finish before the service returns the trace.

| Stage | Configuration |
| --- | --- |
| Basic | Five nearest passages in MiniLM vector space. A 4,500-token budget. |
| Local | Five starting entities, four ranked relationships in the expansion, 4,500 tokens, the same answer prompt as Basic. |
| Global | Level-zero full reports, 500-token batches in source order. The map schema accepts one to three points with scores of 0–100. The native reduce step filters and ranks the points. |
| DRIFT | Native expansion and primer prompts. One fold, three nearest reports, five proposed questions, three local follow-ups at depth one, then reduction. Each local context uses the Local settings above. |

The custom prompts for map, reduce, follow-up and synthesis are in the Python module. The other native prompts are covered by [Microsoft's MIT license](../public/third-party.txt). The adapter handles two differences in 3.3.0. Basic expects an asynchronous iterator immediately. Global already passes the JSON response option to its mapper, so we suppress the duplicate keyword in the constructor.

DRIFT chooses a report template at random and shuffles candidate actions. Even with temperature zero and seed 13, a fresh run can select different evidence. The model was deliberately small enough for a laptop. These observations describe one question on one index. They cannot establish a ranking of methods or an accuracy estimate.
