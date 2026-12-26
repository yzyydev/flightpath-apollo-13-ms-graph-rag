import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Cpu,
  Database,
  Download,
  FileSearch,
  LoaderCircle,
  Search,
} from "lucide-react";
import {
  experiment,
  ModelProgress,
  ModelUsage,
  type Tokens,
} from "./Generation";
import { github, useMission } from "./model";
import { Citation, Modal } from "./ui";

export type StudyResult = {
  run: number;
  seeds: number;
  question: string;
  answer: string | null;
  model: string | null;
  sources: string[];
  records: {
    reports?: string[];
    relationships?: string[];
    entities?: string[];
    sources?: string[];
  };
  tokens: Tokens | null;
  elapsed: number;
  tokenizer: string;
  context: string;
};
export type StudyPair = [StudyResult, StudyResult];

const pressure =
  "What was the maximum allowable carbon dioxide partial pressure?";

function RawContext({ data, close }: { data: StudyResult; close: () => void }) {
  function save() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "apollo13-standard-run-" + data.run + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  return (
    <Modal
      title={"Run " + data.run + " · Search context"}
      className="study-context"
      onClose={close}
    >
      <div className="scroll-dialog">
        <h3>{data.question}</h3>
        <p>
          These are the tables Microsoft GraphRAG assembled for the prompt.
          Entity descriptions, relationships and reports came from Qwen3. The
          Sources table holds original passages.
        </p>
        <div className="run-refs">
          {data.sources.map((s, i) => (
            <span key={s}>
              Source {data.records.sources?.[i]} <Citation uid={s} />
            </span>
          ))}
        </div>
        <pre tabIndex={0} aria-label="Local search context">
          {data.context}
        </pre>
      </div>
      <div className="dialog-actions">
        <small>{data.tokenizer} tokenizer</small>
        <button className="button secondary" onClick={save}>
          <Download size={15} />
          Export JSON
        </button>
      </div>
    </Modal>
  );
}

export function Study({
  nodes,
  pair,
  show,
}: {
  nodes: { id: number; name: string }[][];
  pair: StudyPair | null;
  show: (results: StudyPair) => void;
}) {
  const { languageModel, ask } = useMission();
  const [value, setValue] = useState(pair?.[0].question ?? pressure);
  const [seeds, count] = useState(pair?.[0].seeds ?? 5);
  const [raw, inspect] = useState<StudyResult | null>(null);
  const [distinct, setDistinct] = useState(false);
  const [error, fail] = useState("");
  const [busy, wait] = useState<number | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function search(generate = 0) {
    if (busy !== null || !value.trim()) return;
    const abort = new AbortController();
    controller.current = abort;
    wait(generate);
    fail("");
    const run = (index: number) =>
      experiment<StudyResult>(
        "study",
        {
          run: index + 1,
          seeds,
          question: value.trim(),
          generate: generate > 0,
        },
        abort.signal,
      );
    try {
      const data: StudyPair =
        generate && pair
          ? generate === 1
            ? [await run(0), pair[1]]
            : [pair[0], await run(1)]
          : await Promise.all([run(0), run(1)]);
      if (!abort.signal.aborted) show(data);
    } catch (e) {
      if (!abort.signal.aborted)
        fail(e instanceof Error ? e.message : "Unable to compare the indexes.");
    } finally {
      if (!abort.signal.aborted) wait(null);
    }
  }
  const dirty =
    pair && (pair[0].question !== value.trim() || pair[0].seeds !== seeds);
  const shared =
    pair?.[0].sources.filter((s) => pair[1].sources.includes(s)) ?? [];
  const entities =
    pair?.map((result, i) =>
      (result.records.entities ?? []).map(
        (id) => nodes[i].find((n) => String(n.id) === id)!.name,
      ),
    ) ?? [];
  return (
    <>
      <form
        className="study-form surface"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <label>
          Question about the seven filter passages
          <textarea
            rows={1}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void search();
              }
            }}
            maxLength={400}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={busy !== null}
            required
          />
        </label>
        <label>
          Starting entities
          <select
            value={seeds}
            disabled={busy !== null}
            onChange={(e) => count(Number(e.target.value))}
          >
            {Array.from({ length: 8 }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </select>
        </label>
        <button
          className="button primary"
          disabled={!value.trim() || busy !== null}
        >
          {busy === 0 ? (
            <LoaderCircle size={16} className="spin" />
          ) : (
            <Search size={16} />
          )}
          {busy === 0 ? "Searching…" : "Search both"}
        </button>
        <p>
          MiniLM finds the nearest starting entities. GraphRAG adds neighbors,
          reports and passages. Try one starting entity, then five. A close
          match can still be irrelevant.
        </p>
      </form>
      {error && (
        <div className="notice" role="alert">
          {error}
        </div>
      )}
      {pair && (
        <>
          <h3 aria-live="polite">{pair[0].question}</h3>
          <div className="study-caption">
            <span>
              {pair[0].seeds} starting{" "}
              {pair[0].seeds === 1 ? "entity" : "entities"} ·{" "}
              {pair[0].tokenizer} tokenizer · Unreviewed indexes
            </span>
            <label>
              <input
                type="checkbox"
                checked={distinct}
                onChange={(e) => setDistinct(e.target.checked)}
              />
              Hide shared names and passages
            </label>
          </div>
          {dirty && (
            <p className="new-settings">
              Choose “Search both” to apply your changes.
            </p>
          )}
          <div className="run-cards live-results">
            {pair.map((data, i) => {
              const { records, run } = data;
              const names = entities[i];
              const listed = distinct
                ? names.filter((n) => !entities[1 - i].includes(n))
                : names;
              const refs = distinct
                ? data.sources.filter((s) => !shared.includes(s))
                : data.sources;
              return (
                <article
                  className="surface"
                  key={run}
                  aria-label={"Results for run " + run}
                >
                  <div className="micro">
                    <Database size={14} />
                    Run {run} · {i ? "2–3" : "0–3"} proposals per passage
                  </div>
                  <div className="run-metrics">
                    {[
                      [names.length, "Entities"],
                      [records.relationships?.length ?? 0, "Links"],
                      [records.reports?.length ?? 0, "Reports"],
                      [data.sources.length, "Passages"],
                    ].map(([n, label]) => (
                      <span key={label}>
                        <b>{n}</b>
                        {label}
                      </span>
                    ))}
                  </div>
                  <div className="record-label">
                    {distinct
                      ? "Names unique to this result"
                      : "Entities in this search"}
                  </div>
                  <div className="retrieved-entities">
                    {listed.length === 0 && (
                      <small>
                        {names.length
                          ? "All names appear in both results."
                          : "No entities retrieved."}
                      </small>
                    )}
                    {listed.map((name, j) => (
                      <span key={j}>{name}</span>
                    ))}
                  </div>
                  <div className="record-label">
                    {distinct
                      ? "Passages unique to this result"
                      : "Passages in the search context"}
                  </div>
                  <div className="run-refs">
                    {refs.length === 0 && (
                      <small>
                        {data.sources.length
                          ? "All passages appear in both results."
                          : "No passages fit this context."}
                      </small>
                    )}
                    {refs.map((id) => (
                      <Citation uid={id} key={id} />
                    ))}
                  </div>
                  {data.answer && data.tokens && (
                    <div className="live-answer">
                      <div className="micro unverified">
                        Qwen3 answer · Unverified
                      </div>
                      <p>{data.answer}</p>
                      <ModelUsage tokens={data.tokens} elapsed={data.elapsed} />
                    </div>
                  )}
                  {busy === run && <ModelProgress />}
                  <div className="study-actions">
                    <button
                      className="button secondary"
                      onClick={() => inspect(data)}
                      aria-label={"Inspect context for run " + run}
                    >
                      <FileSearch size={15} />
                      Inspect context
                    </button>
                    {languageModel && !data.answer && (
                      <button
                        className="text-button"
                        disabled={
                          busy !== null || !!dirty || !data.sources.length
                        }
                        onClick={() => search(run)}
                        aria-label={"Generate with Qwen3 for run " + run}
                      >
                        <Cpu size={15} />
                        Generate with Qwen3
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          <div className="audit-insight">
            <div>
              <h3>
                {shared.length
                  ? shared.length +
                    " shared " +
                    (shared.length === 1 ? "passage" : "passages")
                  : "No shared passages"}
              </h3>
              <p>
                {shared.length > 0 && (
                  <>
                    Both searches retrieved{" "}
                    {shared.map((id) => (
                      <Citation key={id} uid={id} />
                    ))}
                    .{" "}
                  </>
                )}
                {languageModel
                  ? pair.every((result) => result.answer)
                    ? "Check both answers against the sources. A passage in the context does not guarantee a correct answer."
                    : "Choose a run to see what Qwen3 writes from those records. Check its answer against the passages."
                  : "These live searches stop after retrieval. "}
                {!languageModel && (
                  <a
                    href={
                      github +
                      "/blob/main/docs/standard.md#ask-new-questions-without-rebuilding"
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    Enable local Qwen3 <ArrowUpRight size={13} />
                  </a>
                )}
              </p>
            </div>
            <button
              className="button secondary"
              onClick={() => ask(pair[0].question, "local")}
            >
              Ask the Explorer <ArrowUpRight size={15} />
            </button>
          </div>
        </>
      )}
      {raw && <RawContext data={raw} close={() => inspect(null)} />}
    </>
  );
}
