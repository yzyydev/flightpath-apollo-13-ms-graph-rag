import { fetchJSON, experiment } from "../api";
import { MissionLoader } from "../Motion";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Download,
  FileSearch,
  GitCompareArrows,
  Layers3,
  SlidersHorizontal,
} from "lucide-react";
import {
  github,
  modes,
  modeKeys,
  saveJSON,
  unique,
  useMission,
  type Mode,
} from "../model";
import { ModelProgress, ModelUsage, type Tokens } from "../Generation";
import { Citation, Marked, Modal } from "../ui";

type Message = { role: string; content: string };
type Stage = "answer" | "map" | "reduce" | "expand" | "primer" | "follow";
type Call = Tokens & {
  stage: Stage;
  messages: Message[];
  reply: string;
  records: Partial<
    Record<"sources" | "entities" | "relationships" | "reports", string[]>
  >;
  sources: string[];
};
export type ModelTrace = {
  graphrag: string;
  run: number;
  mode: Mode;
  question: string;
  model: string;
  answer: string;
  calls: Call[];
  elapsed: number;
};
type Variant = Tokens & {
  reports: boolean;
  graph: boolean;
  answer: string;
  sha256: string;
  elapsed: number;
};
type Prompts = { sources: string[]; variants: Variant[] };
type Replay = [ModelTrace[], Prompts];

const stages = {
  answer: ["Answer", "Write an answer from the retrieved records."],
  map: [
    "Map",
    "Turn one batch of reports into scored statements. These are the model’s estimates of relevance.",
  ],
  reduce: [
    "Reduce",
    "Write a final answer from the earlier model replies. The original source tables are absent from this step.",
  ],
  expand: [
    "Expand",
    "Write a hypothetical answer in the style of a sample report. This helps locate reports. It can contain invented details.",
  ],
  primer: [
    "Primer",
    "Use the nearest reports to propose five follow-up questions. The engine selects three to pursue.",
  ],
  follow: [
    "Local",
    "Run a Local search for this follow-up. Score its relevance to the original question.",
  ],
};
const observations = {
  basic: ["form an arch", "How did the crew keep the arch in place?"],
  local: [
    "communication tool",
    "Report 6 calls the tape a communication tool. The answer applies this claim to the card.",
  ],
  global: [
    "during reentry",
    "The repair took place around hour 93, nearly two days before reentry.",
  ],
  drift: [
    "mission survival",
    "None of the three follow-ups found the crew’s instructions. Which steps are missing?",
  ],
};
const fmt = (n: number) => n.toLocaleString("en-US");
function total(trace: ModelTrace): Tokens {
  return trace.calls.reduce(
    ({ prompt, output }, c) => ({
      prompt: prompt + c.prompt,
      output: output + c.output,
    }),
    { prompt: 0, output: 0 },
  );
}
function count(trace: ModelTrace) {
  const { prompt, output } = total(trace);
  return prompt + output;
}
function stageName(trace: ModelTrace, index: number) {
  const stage = trace.calls[index].stage;
  const number = trace.calls
    .slice(0, index + 1)
    .filter((c) => c.stage === stage).length;
  return (
    stages[stage][0] + (["follow", "map"].includes(stage) ? " " + number : "")
  );
}

function Sources({ ids }: { ids: string[] }) {
  return (
    <div className="replay-sources">
      {ids.length ? (
        <>
          <small>Original passages</small>
          {ids.map((id) => (
            <Citation key={id} uid={id} />
          ))}
        </>
      ) : (
        <small>No original passages in this prompt.</small>
      )}
    </div>
  );
}

function Messages({
  title,
  messages,
  reply,
  close,
}: {
  title: string;
  messages: Message[];
  reply: string;
  close: () => void;
}) {
  return (
    <Modal title={title} className="replay-messages" onClose={close}>
      <div className="scroll-dialog">
        <p>
          These are the messages sent to Qwen3 and its unverified reply. The
          tables use GraphRAG’s own record numbers.
        </p>
        {messages.map((m, i) => (
          <div key={i}>
            <div className="micro">{m.role} message</div>
            <pre tabIndex={0}>{m.content}</pre>
          </div>
        ))}
        <div className="micro">Qwen3 reply · Unverified</div>
        <pre tabIndex={0}>{reply}</pre>
      </div>
    </Modal>
  );
}

function CallViewer({ trace }: { trace: ModelTrace }) {
  const [index, select] = useState(0);
  const [raw, open] = useState(false);
  const { calls, mode } = trace;
  const c = calls[index];
  const records = Object.entries(c.records).filter(
    ([k, ids]) => k !== "sources" && ids.length,
  );
  const label = stageName(trace, index);
  return (
    <div className="call-viewer">
      <div className="row">
        <h3>Model calls</h3>
        <small>
          {index + 1} / {calls.length}
        </small>
      </div>
      {calls.length > 1 && (
        <div className="call-path" role="group" aria-label="Choose model call">
          {calls.map((call, i) => (
            <button
              key={i}
              aria-pressed={i === index}
              onClick={() => select(i)}
              title={stages[call.stage][1]}
            >
              {stageName(trace, i)}
            </button>
          ))}
        </div>
      )}
      <div aria-live="polite">
        <p>
          {c.stage === "answer" ? modes[mode].subtitle + " " : ""}
          {stages[c.stage][1]}
        </p>
        {c.stage === "follow" && <q>{c.messages.at(-1)!.content}</q>}
        {!!records.length && (
          <div className="call-tables">
            {records.map(([kind, ids]) => (
              <span key={kind}>
                {ids.length}{" "}
                {ids.length === 1 && kind === "reports" ? "report" : kind}
              </span>
            ))}
          </div>
        )}
        <Sources ids={c.sources} />
        <div className="call-stats">
          {fmt(c.prompt)} input tokens · {fmt(c.output)} output tokens
        </div>
      </div>
      <div className="row">
        <button className="button secondary" onClick={() => open(true)}>
          <FileSearch size={15} /> Inspect call
        </button>
        {calls.length > 1 && (
          <div>
            <button
              className="icon"
              aria-label="Previous model call"
              onClick={() => select(index - 1)}
              disabled={index === 0}
            >
              <ChevronLeft size={17} />
            </button>
            <button
              className="icon"
              aria-label="Next model call"
              onClick={() => select(index + 1)}
              disabled={index === calls.length - 1}
            >
              <ChevronRight size={17} />
            </button>
          </div>
        )}
      </div>
      {raw && (
        <Messages
          title={modes[mode].title + " · " + label}
          messages={c.messages}
          reply={c.reply}
          close={() => open(false)}
        />
      )}
    </div>
  );
}

function MethodAnswer({
  trace,
  saved = false,
}: {
  trace: ModelTrace;
  saved?: boolean;
}) {
  const { mode, calls } = trace;
  const Icon = modes[mode].icon;
  const [highlight, note] = observations[mode];
  const sources = unique(calls.flatMap((c) => c.sources));
  return (
    <div className="method-answer">
      <div className="micro">
        <Icon size={16} /> {modes[mode].title} answer · Unverified
      </div>
      <p>
        <Marked s={trace.answer} term={saved ? highlight : ""} />
      </p>
      {!saved && <ModelUsage tokens={total(trace)} elapsed={trace.elapsed} />}
      {saved ? (
        <div className="replay-caption">
          <strong>What to check</strong>
          <p>
            {note} <Citation uid={mode === "global" ? "B7367" : "A5995"} />
          </p>
        </div>
      ) : (
        <div className="replay-caption">
          <small>
            {sources.length} distinct original passages across {calls.length}{" "}
            model {calls.length === 1 ? "call" : "calls"}
          </small>
          {!!sources.length && <Sources ids={sources} />}
        </div>
      )}
    </div>
  );
}

function Recorded({ traces }: { traces: ModelTrace[] }) {
  const [active, select] = useState(0);
  const [compare, show] = useState(false);
  const trace = traces[active];
  const max = Math.max(...traces.map(count));
  return (
    <section className="surface recorded">
      <div className="row replay-title">
        <div className="micro">
          <Cpu size={15} /> Saved · Qwen3
        </div>
        <button className="text-button" onClick={() => show(true)}>
          <GitCompareArrows size={15} /> All four answers
        </button>
      </div>
      <h2>{trace.question}</h2>
      <div
        className="method-selector"
        role="group"
        aria-label="Recorded method"
        aria-description="The bars compare total input and output tokens across all calls."
      >
        {traces.map((item, i) => {
          const Icon = modes[item.mode].icon;
          return (
            <button
              key={item.mode}
              aria-pressed={active === i}
              onClick={() => select(i)}
            >
              <strong>
                <Icon size={17} />
                {modes[item.mode].title}
              </strong>
              <small>
                {item.calls.length} {item.calls.length === 1 ? "call" : "calls"}{" "}
                · {fmt(count(item))} tokens
              </small>
              <span className="token-scale">
                <span style={{ width: (100 * count(item)) / max + "%" }} />
              </span>
            </button>
          );
        })}
      </div>
      <MethodAnswer trace={trace} saved />
      <details className="lab-fold recorded-calls">
        <summary>
          Inspect model calls <ChevronDown size={16} />
        </summary>
        <CallViewer key={trace.mode} trace={trace} />
        <ModelUsage tokens={total(trace)} elapsed={trace.elapsed} />
      </details>
      {compare && (
        <Modal
          title="Four answers from Qwen3"
          className="recorded-grid"
          onClose={() => show(false)}
        >
          <div className="scroll-dialog">
            <h3>{trace.question}</h3>
            <p>
              Check the four answers against Swigert’s instructions{" "}
              <Citation uid="A5995" />.
            </p>
            <div>
              {traces.map((item) => (
                <MethodAnswer key={item.mode} trace={item} saved />
              ))}
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

function Variants({ local, prompts }: { local: ModelTrace; prompts: Prompts }) {
  const [reports, includeReports] = useState(true);
  const [graph, includeGraph] = useState(true);
  const [inspect, open] = useState(false);
  const { units } = useMission();
  const chosen = prompts.variants.find(
    (v) => v.graph === graph && v.reports === reports,
  )!;
  const [system, user] = local.calls[0].messages;
  const text = system.content;
  const r = text.indexOf("-----Reports-----"),
    g = text.indexOf("-----Entities-----"),
    s = text.indexOf("-----Sources-----");
  // Use the exact original whitespace around tables. The Playwright suite
  // checks all four reconstructed messages against the server-side hashes.
  const content =
    text.slice(0, r) +
    (reports ? text.slice(r, g) : "") +
    (graph ? text.slice(g, s) : "") +
    text.slice(s);
  const readback = units.A5995?.rows?.[0];
  return (
    <section className="variants">
      <h2>Which inputs changed the answer?</h2>
      <p>
        Switch off a table to replay a saved Local answer. The five source
        passages stay in the same order.
      </p>
      <div className="surface replay-panes">
        <div className="variant-picker">
          <div className="micro">
            <SlidersHorizontal size={15} /> Include in the prompt
          </div>
          <label>
            <span>
              Community reports<small>Six full reports</small>
            </span>
            <input
              type="checkbox"
              checked={reports}
              onChange={(e) => includeReports(e.target.checked)}
              aria-label="Community reports"
            />
          </label>
          <label>
            <span>
              Entities and relationships
              <small>Ten entities and ten links</small>
            </span>
            <input
              type="checkbox"
              checked={graph}
              onChange={(e) => includeGraph(e.target.checked)}
              aria-label="Entities and relationships"
            />
          </label>
          <Sources ids={prompts.sources} />
        </div>
        <div className="variant-answer">
          <div className="micro">
            <Cpu size={15} /> Saved answer · Unverified
          </div>
          <div aria-live="polite">
            <p>
              <Marked
                s={chosen.answer}
                term={
                  reports
                    ? "communication tool"
                    : graph
                      ? "modified device"
                      : "oxygen system"
                }
              />
            </p>
            <ModelUsage tokens={chosen} elapsed={chosen.elapsed} />
          </div>
          <button className="button secondary" onClick={() => open(true)}>
            <FileSearch size={15} /> Inspect prompt
          </button>
        </div>
      </div>
      <div className="readback">
        <div className="micro">
          Crew readback · Jack Swigert{" "}
          <Citation uid="A5995" highlight="form an arch" />
        </div>
        {readback && (
          <p>
            “{readback[2].replace(/^.*?(Take a cue card.*?here\.).*$/, "…$1…")}”
          </p>
        )}
      </div>
      <p className="note">
        Both answers with reports mentioned communication. None described the
        arch. This experiment covers one question and one model.
      </p>
      {inspect && (
        <Messages
          title="Local prompt experiment"
          messages={[{ ...system, content }, user]}
          reply={chosen.answer}
          close={() => open(false)}
        />
      )}
    </section>
  );
}

function LiveMethod({ initial }: { initial: string }) {
  const [question, setQuestion] = useState(initial);
  const [mode, choose] = useState<Mode>("basic");
  const [run, setRun] = useState(2);
  const [trace, setTrace] = useState<ModelTrace>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  async function generate() {
    if (!question.trim() || busy) return;
    wait(true);
    fail("");
    setTrace(undefined);
    try {
      setTrace(
        await experiment<ModelTrace>("model-method", { question, run, mode }),
      );
    } catch (e) {
      fail(e instanceof Error ? e.message : "The model request failed.");
    } finally {
      wait(false);
    }
  }
  return (
    <section className="live-method">
      <h2>Run a new search with Qwen3</h2>
      <p>
        Choose a Standard index for the seven filter passages. Stay on this tab
        while the CPU runs your search. DRIFT can take several minutes.
      </p>
      <form
        className="surface"
        onSubmit={(e) => {
          e.preventDefault();
          void generate();
        }}
      >
        <input
          aria-label="Question for the model"
          maxLength={400}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={busy}
        />
        <div>
          <select
            aria-label="Standard index"
            value={run}
            onChange={(e) => setRun(+e.target.value)}
            disabled={busy}
          >
            <option value="1">Run 1</option>
            <option value="2">Run 2</option>
          </select>
          <select
            aria-label="Method for this run"
            value={mode}
            onChange={(e) => choose(e.target.value as Mode)}
            disabled={busy}
          >
            {modeKeys.map((m) => (
              <option key={m} value={m}>
                {modes[m].title}
              </option>
            ))}
          </select>
          <button
            className="button primary"
            disabled={!question.trim() || busy}
          >
            <Cpu size={15} /> Run with Qwen3
          </button>
        </div>
      </form>
      {busy && <ModelProgress />}
      {error && <p role="alert">{error}</p>}
      {trace && (
        <div className="surface fresh-method">
          <div className="row">
            <h3>
              Run {trace.run} · {trace.question}
            </h3>
            <button
              className="text-button"
              onClick={() =>
                saveJSON(trace, "apollo13-" + trace.mode + "-calls.json")
              }
            >
              <Download size={15} /> Export calls
            </button>
          </div>
          <div className="replay-panes">
            <MethodAnswer trace={trace} />
            <CallViewer trace={trace} />
          </div>
        </div>
      )}
    </section>
  );
}

export function ModelReplay() {
  const { languageModel } = useMission();
  const [data, set] = useState<Replay>();
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.all([
      fetchJSON<ModelTrace[]>("/model-methods.json", options),
      fetchJSON<Prompts>("/prompt-variants.json", options),
    ])
      .then(set)
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [attempt]);
  if (failed)
    return (
      <p role="alert">
        Couldn’t load the saved calls.{" "}
        <button
          className="text-button"
          onClick={() => {
            fail(false);
            retry(attempt + 1);
          }}
        >
          Retry
        </button>
      </p>
    );
  if (!data) return <MissionLoader compact label="Loading model calls…" />;
  const [traces, prompts] = data;
  const local = traces.find((t) => t.mode === "local")!;
  return (
    <div className="model-replay">
      <Recorded traces={traces} />
      <details className="lab-fold prompt-experiment">
        <summary>
          Compare prompts <ChevronDown size={16} />
        </summary>
        <Variants local={local} prompts={prompts} />
      </details>
      {languageModel && (
        <details className="lab-fold live-experiment">
          <summary>
            Run a live search <ChevronDown size={16} />
          </summary>
          <LiveMethod initial={local.question} />
        </details>
      )}
      <details className="lab-fold">
        <summary>
          Model details and downloads <ChevronDown size={16} />
        </summary>
        <footer>
          <Layers3 size={16} />{" "}
          <span>
            Run {local.run} · Microsoft GraphRAG {local.graphrag} ·{" "}
            {local.model} · MiniLM · LanceDB
          </span>
          <div>
            {github && (
              <a
                className="text-button"
                href={github + "/blob/main/docs/model-methods.md"}
                target="_blank"
                rel="noreferrer"
              >
                Run locally <ArrowUpRight size={14} />
              </a>
            )}
            <a className="text-button" href="/model-methods.json" download>
              <Download size={15} /> Model calls
            </a>
            <a className="text-button" href="/prompt-variants.json" download>
              <Download size={15} /> Prompt variants
            </a>
          </div>
        </footer>
      </details>
    </div>
  );
}
