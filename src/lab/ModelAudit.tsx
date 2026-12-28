import { fetchJSON } from "../api";
import { MissionLoader } from "../Motion";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  FileText,
  RotateCcw,
} from "lucide-react";
import { useMission, github } from "../model";
import { Back, Citation, Marked } from "../ui";
import { Study, type StudyPair } from "./Study";

type Claim = { source: string; target: string; description: string };
type ModelQuery = {
  answer: string;
  question: string;
  sources: string[];
  records: { reports: string[]; relationships: string[] };
};
type Generated = {
  minimum: number;
  version: string;
  model: string;
  passages: string[];
  workflows: string[];
  nodes: { id: number; name: string }[];
  edges: (Claim & { refs: string[]; id: number })[];
  reports: {
    community: number;
    title: string;
    summary: string;
    refs: string[];
  }[];
  proposals: Record<string, Claim[]>;
  query: ModelQuery;
  lookup: ModelQuery;
  tokens: { prompt: number; output: number };
};
type AuditData = [Generated, Generated];
const runNames = ["No minimum", "At least two"];
const runSubtitles = ["0–3 proposals per passage", "2–3 proposals per passage"];
const options = ["oxygen", "below", "2 mm Hg", "carriages"];
const problems = [options[0], options[3]];

function FactCheck({ run }: { run: Generated }) {
  const { units, retryArchive } = useMission();
  const [selected, update] = useState<string[]>([]);
  const [reveal, show] = useState(false);
  const report = run.reports.find((r) =>
    r.summary.includes("additional carriages"),
  )!;
  const source = units.B7367?.text?.match(
    /attaching additional cartridges.*?below 2mm Hg/,
  )?.[0];
  function reset() {
    update([]);
    show(false);
  }
  const accurate = problems.every((k) => selected.includes(k));
  function toggle(word: string) {
    update(
      selected.includes(word)
        ? selected.filter((s) => s !== word)
        : [...selected.slice(-1), word],
    );
  }
  return (
    <section className="surface fact-check">
      <header>
        <h2>Select the two incorrect terms</h2>
      </header>
      <div className="fact-rows">
        <div className="generated-quote">
          <div className="micro">Qwen3 summary · Report {report.community}</div>
          <p>
            {report.summary
              .split(/(oxygen|below|2 mm Hg|carriages)/g)
              .map((w, i) =>
                options.includes(w) ? (
                  <button
                    key={i}
                    aria-pressed={selected.includes(w)}
                    onClick={() => toggle(w)}
                    disabled={reveal}
                    className={
                      reveal
                        ? problems.includes(w)
                          ? "wrong-word"
                          : "right-word"
                        : ""
                    }
                  >
                    {w}
                  </button>
                ) : (
                  w
                ),
              )}
          </p>
        </div>
        <div className="record-quote">
          <div className="micro">
            NASA Review Board <Citation uid="B7367" />
          </div>
          <p>
            {source
              ? "…" + source + "…"
              : retryArchive || units.B7367
                ? "Source unavailable."
                : "Loading the source…"}
          </p>
        </div>
      </div>
      {reveal ? (
        <div className="audit-feedback">
          <div role="status">
            <h3>
              {accurate
                ? "You caught both changes."
                : "Check the gas and the equipment."}
            </h3>
            <p>
              The Board measured <strong>carbon dioxide</strong>. The crew added{" "}
              <strong>cartridges</strong>. The model got the pressure right.
            </p>
          </div>
          <button className="button secondary" onClick={reset}>
            <RotateCcw size={15} /> Try again
          </button>
        </div>
      ) : (
        <div className="row quiz-actions">
          <span role="status">{selected.length} of 2 selected</span>
          <button
            className="button primary"
            disabled={selected.length !== 2}
            onClick={() => show(true)}
          >
            Check answer <ArrowRight size={16} />
          </button>
        </div>
      )}
    </section>
  );
}

type Activity = "query" | "lookup" | "live";
function Runs({
  runs,
  initial,
  back,
}: {
  runs: AuditData;
  initial: Activity;
  back: () => void;
}) {
  const { units, ask, openSource, retryArchive } = useMission();
  const [uid, choose] = useState("A5995");
  const [raw, showRaw] = useState(false);
  const [kind, select] = useState<Activity>(initial);
  const [results, setResults] = useState<StudyPair | null>(null);
  const live = kind === "live";
  const queries = kind === "live" ? results : runs.map((r) => r[kind]);
  const subject = live
    ? "your question"
    : kind === "lookup"
      ? "the time question"
      : "the filter question";
  const lookup = kind === "lookup";
  const [first, second] = runs;
  const p = units[uid];
  return (
    <>
      <section className="query-experiment">
        <Back close={back}>Back to source check</Back>
        <h2>Compare two model runs</h2>
        <p>
          Standard GraphRAG indexed the same seven passages twice. In run 2,
          Qwen3 had to propose at least two links per passage.
        </p>
        <div className="tab-buttons query-choice">
          <button
            aria-pressed={kind === "query"}
            onClick={() => select("query")}
          >
            Explain the fix
          </button>
          <button aria-pressed={lookup} onClick={() => select("lookup")}>
            Look up a time
          </button>
          <button aria-pressed={live} onClick={() => select("live")}>
            Ask your own
          </button>
        </div>
        {kind === "live" ? (
          <Study
            pair={results}
            show={setResults}
            nodes={runs.map((r) => r.nodes)}
          />
        ) : (
          <>
            <h3 aria-live="polite">{first[kind].question}</h3>
            <div className="run-cards">
              {runs.map((run, i) => (
                <article className="surface" key={i}>
                  <div className="micro">
                    Run {i + 1} · {runSubtitles[i]}
                  </div>
                  <div className="run-metrics">
                    {[
                      [run.nodes.length, "Entities"],
                      [run.edges.length, "Links"],
                      [run.reports.length, "Reports"],
                    ].map(([value, label]) => (
                      <span key={label}>
                        <b>{value}</b>
                        {label}
                      </span>
                    ))}
                  </div>
                  <div className="micro unverified">
                    Generated answer · Unverified
                  </div>
                  <p className={lookup ? "lookup-answer" : ""}>
                    <Marked
                      s={run[kind].answer}
                      term={
                        lookup
                          ? "93 hours"
                          : i
                            ? "communication tool"
                            : "carriages"
                      }
                    />
                  </p>
                  <div className="record-label">Retrieved passages</div>
                  <div className="run-refs">
                    {run[kind].sources.map((uid) => (
                      <Citation key={uid} uid={uid} />
                    ))}
                  </div>
                </article>
              ))}
            </div>
            {lookup ? (
              <div className="audit-insight">
                <div>
                  <h3>Both answers match the report.</h3>
                  <p>
                    Both searches retrieved <Citation uid="B7367" />. The Review
                    Board gives the time in one sentence.
                  </p>
                </div>
                <button
                  className="button secondary"
                  onClick={() => openSource("B7367")}
                >
                  Inspect the record <ArrowRight size={16} />
                </button>
              </div>
            ) : (
              <div className="audit-insight">
                <div>
                  <h3>What was the cue card for?</h3>
                  <p>
                    Only run 2 retrieved <Citation uid="A5995" />. Swigert
                    described an arch, yet the model called the cue card a
                    communication tool.
                  </p>
                </div>
                <button
                  className="button secondary"
                  onClick={() => ask(first.query.question, "local")}
                >
                  See reviewed answer <ArrowUpRight size={16} />
                </button>
              </div>
            )}
          </>
        )}
      </section>
      {queries && (
        <details className="lab-fold model-records">
          <summary>
            Trace a passage into the graph <ChevronDown size={16} />
          </summary>
          <p>
            Check which links survived filtering and whether Local search
            retrieved the passage for {subject}. Duplicate pairs, self-links and
            empty names are filtered out.
          </p>
          <div className="chips">
            {first.passages.map((id) => (
              <button
                key={id}
                onClick={() => choose(id)}
                aria-pressed={id === uid}
              >
                {id}
              </button>
            ))}
          </div>
          <div className="surface source-diff">
            <div className="diff-source">
              <div className="micro">
                <FileText size={14} />
                {p?.section ?? "Air to ground"} <Citation uid={uid} />
              </div>
              <p>
                {p?.text ??
                  p?.rows?.[0][2] ??
                  (retryArchive ? "Passage unavailable." : "Loading passage…")}
              </p>
              {p?.rows && <small>First transmission · {p.rows[0][0]}</small>}
            </div>
            <div className="row diff-controls">
              <h3>Compare links</h3>
              <div className="tab-buttons">
                {["Kept", "Proposed"].map((s, i) => (
                  <button
                    key={s}
                    onClick={() => showRaw(!!i)}
                    aria-pressed={raw === !!i}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
            <div className="diff-grid">
              {runs.map((run, i) => {
                const edges = run.edges.filter((e) => e.refs.includes(uid));
                const list = raw ? run.proposals[uid] : edges;
                const seen = queries[i].sources.includes(uid);
                return (
                  <div key={i}>
                    <h3>
                      Run {i + 1} · {runNames[i]}
                    </h3>
                    <p>
                      {run.proposals[uid].length} proposed · {edges.length} kept
                    </p>
                    <div
                      className={"context-status" + (seen ? " included" : "")}
                    >
                      {seen ? (
                        <>
                          <Check size={15} /> Passage retrieved
                        </>
                      ) : (
                        "Passage absent from search"
                      )}
                    </div>
                    {list.map((link, n) => (
                      <div className="proposal" key={n}>
                        <div>
                          {link.source}
                          <ArrowRight size={14} />
                          {link.target}
                        </div>
                        <p>{link.description}</p>
                        {"id" in link &&
                          queries[i].records.relationships?.includes(
                            String(link.id),
                          ) && (
                            <small className="context-status included">
                              <Check size={14} /> Link retrieved
                            </small>
                          )}
                      </div>
                    ))}
                    {!list.length && (
                      <p className="no-links">
                        {raw
                          ? "No links proposed."
                          : "No links kept for this record."}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </details>
      )}
      <section className="audit-recipe">
        <details>
          <summary>
            See all {first.reports.length + second.reports.length} generated
            community summaries <ChevronDown size={16} />
          </summary>
          {runs.map((r, i) => (
            <div key={i}>
              <h3>
                Run {i + 1} · {runNames[i]}
              </h3>
              {r.reports.map((g) => (
                <article key={g.community}>
                  <div className="micro">
                    Report {g.community} ·{" "}
                    {!queries
                      ? "Run a search to check retrieval"
                      : queries[i].records.reports?.includes(
                            String(g.community),
                          )
                        ? "Retrieved for " + subject
                        : "Not retrieved"}
                  </div>
                  <p>{g.summary}</p>
                  <div className="run-refs">
                    <span>Community sources</span>
                    {g.refs.map((id) => (
                      <Citation key={id} uid={id} />
                    ))}
                  </div>
                </article>
              ))}
            </div>
          ))}
        </details>
        <details>
          <summary>
            How to reproduce these runs <ChevronDown size={16} />
          </summary>
          <p>
            These are saved outputs of two local CPU runs using Microsoft
            GraphRAG {first.version}, {first.model}, MiniLM embeddings and
            LanceDB. The same custom prompt and model were used with different
            minimum array lengths in the JSON schema. The results illustrate
            this example only. They never enter the Explorer’s reviewed graph.
          </p>
          <ol>
            {first.workflows.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p>
            Run 1 used {first.tokens.prompt.toLocaleString("en-US")} input and{" "}
            {first.tokens.output.toLocaleString("en-US")} output tokens. Run 2
            used {second.tokens.prompt.toLocaleString("en-US")} input and{" "}
            {second.tokens.output.toLocaleString("en-US")} output tokens.
          </p>
        </details>
        <div className="event-actions">
          {github && (
            <a
              className="text-button"
              href={github + "/blob/main/docs/standard.md"}
              target="_blank"
              rel="noreferrer"
            >
              Run the model locally <ArrowUpRight size={15} />
            </a>
          )}
          <a className="text-button" href="/model-study.json" download>
            <ArrowDownToLine size={15} />
            Results (JSON)
          </a>
          <a className="text-button" href="/standard-indexes.zip" download>
            <ArrowDownToLine size={15} />
            Tables and vectors (ZIP)
          </a>
        </div>
      </section>
    </>
  );
}

export function ModelAudit() {
  const [runs, set] = useState<AuditData | null>(null);
  const [activity, start] = useState<Activity | null>(null);
  const launchingButton = useRef<HTMLButtonElement | null>(null);
  const comparison = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activity) comparison.current?.querySelector("button")?.focus();
    else launchingButton.current?.focus();
  }, [activity]);
  const [error, fail] = useState(false);
  useEffect(() => {
    fetchJSON<AuditData>("/model-study.json")
      .then(set)
      .catch(() => fail(true));
  }, []);
  if (!runs)
    return error ? (
      <p role="status">The model outputs could not be loaded.</p>
    ) : (
      <MissionLoader compact label="Loading the model outputs…" />
    );
  return (
    <div className="model-audit">
      <div hidden={activity !== null}>
        <FactCheck run={runs[0]} />
        <div className="audit-choices">
          <button
            className="text-button"
            onClick={(e) => {
              launchingButton.current = e.currentTarget;
              start("query");
            }}
          >
            Compare two runs <ArrowRight size={16} />
          </button>
          <button
            className="text-button"
            onClick={(e) => {
              launchingButton.current = e.currentTarget;
              start("live");
            }}
          >
            Ask your own <ArrowRight size={16} />
          </button>
        </div>
      </div>
      {activity && (
        <div ref={comparison}>
          <Runs runs={runs} initial={activity} back={() => start(null)} />
        </div>
      )}
    </div>
  );
}
