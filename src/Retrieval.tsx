import { useState } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Download,
  GitCompareArrows,
  Layers3,
} from "lucide-react";
import {
  book,
  locationOf,
  modes,
  modeKeys,
  sources,
  unique,
  useMission,
  type Answer,
  type Mode,
} from "./model";
import { Modal } from "./ui";

const stageNotes: Record<string, string> = {
  "Expand query":
    "Use the question and nearby entity names to look for related reports.",
  Primer:
    "Use the closest reports to form a first answer and three follow-up questions.",
  "Follow up": "A local search gathers supporting facts for one follow-up.",
  Synthesize: "Combine the findings that survived the earlier searches.",
  Neighborhood:
    "Bring together nearby entities, their links, community reports and supporting text.",
  "Map reports":
    "Read one batch of community reports and keep the most relevant findings.",
  "Reduce reports": "Combine the individual batches and reduce repetition.",
  Passages:
    "Retrieve passages near the question in MiniLM vector space. Extract lines from these passages.",
};

const recordTypes = ["Links", "Reports", "Passages"] as const;
type RecordType = (typeof recordTypes)[number];
function saveTrace(answer: Answer, version: string) {
  const url = URL.createObjectURL(
    new Blob(
      [JSON.stringify({ graphRagVersion: version, ...answer }, null, 2)],
      { type: "application/json" },
    ),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "apollo13-" + answer.mode + "-trace.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function Retrieval({
  answer,
  close,
}: {
  answer: Answer;
  close: () => void;
}) {
  const { graph, select, nodes, edges, openSource, units } = useMission();
  const { trace } = answer;
  const [stage, setStage] = useState(-1);
  const [type, choose] = useState<RecordType>(
    trace.edges.length ? "Links" : "Passages",
  );
  const step = trace.steps[stage];
  const selectedEdges = new Set(answer.blocks.map((b) => b.edge));
  const cited = new Set(answer.blocks.flatMap((b) => b.refs));
  function records(i: number) {
    const step = trace.steps[i];
    return step
      ? {
          Links: step.edgeIds ?? [],
          Reports: step.groupIds ?? [],
          Passages: step.passageIds ?? [],
        }
      : { Links: trace.edges, Reports: trace.groups, Passages: trace.units };
  }
  function change(i: number) {
    const data = records(i);
    const first = recordTypes.find((k) => data[k].length > 0);
    if (first && !data[type].length) choose(first);
    setStage(i);
  }
  const data = records(stage);
  const isEmpty = recordTypes.every((t) => !data[t].length);
  const followup = step?.question;
  return (
    <Modal title="Search records" className="inspect-retrieval" onClose={close}>
      <div className="scroll-dialog">
        <div className="eyebrow">
          <Layers3 size={15} />
          {modes[answer.engine].title} search · GraphRAG {graph.version}
        </div>
        <h3>{answer.question}</h3>
        <label className="phase-select">
          Search step
          <select value={stage} onChange={(e) => change(+e.target.value)}>
            <option value={-1}>All steps</option>
            {trace.steps.map((s, i) => (
              <option key={i} value={i}>
                {i + 1}. {s.phase}
              </option>
            ))}
          </select>
        </label>
        <p>
          {step
            ? stageNotes[step.phase]
            : "These are the distinct records retrieved at any step. A check marks a link or passage used in the answer."}
        </p>
        {followup && <p className="followup">{followup}</p>}
        {isEmpty ? (
          <p className="muted">No records were loaded at this step.</p>
        ) : (
          <>
            <div className="tab-buttons">
              {recordTypes.map((k) => (
                <button
                  key={k}
                  aria-pressed={k === type}
                  disabled={!data[k].length}
                  onClick={() => choose(k)}
                >
                  {k} ({data[k].length})
                </button>
              ))}
            </div>
            <div className="inspected-items">
              {type === "Links" &&
                data.Links.map((key) => {
                  const e = edges[key];
                  return (
                    <button
                      key={key}
                      onClick={() => {
                        close();
                        select({ kind: "edge", id: key });
                      }}
                    >
                      <span className="ref-code">{key}</span>
                      <span>
                        <b>
                          {nodes[e.source].name} · {e.relation} ·{" "}
                          {nodes[e.target].name}
                        </b>
                        <small>{e.description}</small>
                      </span>
                      {selectedEdges.has(key) ? (
                        <Check
                          className="included"
                          size={16}
                          aria-label="Used in answer"
                        />
                      ) : (
                        <ArrowUpRight size={15} />
                      )}
                    </button>
                  );
                })}
              {type === "Reports" &&
                data.Reports.map((id) => {
                  const g = graph.groups.find((c) => c.id === id)!;
                  return (
                    <button
                      key={id}
                      onClick={() => {
                        close();
                        select({ kind: "group", id });
                      }}
                    >
                      <span className="ref-code F">C{id}</span>
                      <span>
                        <b>{g.title}</b>
                        <small>{g.summary}</small>
                      </span>
                      <ArrowUpRight size={15} />
                    </button>
                  );
                })}
              {type === "Passages" &&
                data.Passages.map((id) => (
                  <button key={id} onClick={() => openSource(id)}>
                    <span className={"ref-code " + book(id)}>{id}</span>
                    <span>
                      <b>{sources[book(id)].label}</b>
                      <small>{units[id] && locationOf(units[id])}</small>
                    </span>
                    {cited.has(id) ? (
                      <Check
                        size={16}
                        className="included"
                        aria-label="Used in answer"
                      />
                    ) : (
                      <ArrowUpRight size={15} />
                    )}
                  </button>
                ))}
            </div>
          </>
        )}
      </div>
      <div className="dialog-actions">
        <small>
          {trace.tokens.toLocaleString("en-US")} context tokens ·{" "}
          {answer.elapsed} ms
        </small>
        <button
          className="button secondary"
          onClick={() => saveTrace(answer, graph.version)}
        >
          <Download size={15} />
          Export JSON
        </button>
      </div>
    </Modal>
  );
}

export function EvidenceOverlap({
  answers,
}: {
  answers: Partial<Record<Mode, Answer | null>>;
}) {
  const { units, openSource } = useMission();
  if (!modeKeys.every((k) => answers[k])) return null;
  const refs = modeKeys.map(
    (k) => new Set(answers[k]!.blocks.flatMap((b) => b.refs)),
  );
  const count = (ref: string) => refs.filter((s) => s.has(ref)).length;
  const ids = unique(refs.flatMap((s) => Array.from(s))).sort(
    (a, b) => count(b) - count(a),
  );
  if (!ids.length) return null;
  const shared = ids.filter((id) => count(id) === modeKeys.length).length;
  return (
    <details className="overlap">
      <summary>
        <GitCompareArrows size={16} />
        Compare citations{" "}
        <small>
          {shared} of {ids.length} shared by all four
        </small>
        <ChevronDown size={16} />
      </summary>
      <div>
        <table>
          <thead>
            <tr>
              <th>Source</th>
              {modeKeys.map((k) => (
                <th key={k}>{modes[k].title}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ids.map((id) => (
              <tr key={id}>
                <td>
                  <button onClick={() => openSource(id)}>
                    <span className={"ref-code " + book(id)}>{id}</span>
                    <small>{units[id] && locationOf(units[id])}</small>
                  </button>
                </td>
                {refs.map((s, i) => (
                  <td key={i}>
                    {s.has(id) ? (
                      <>
                        <Check size={15} aria-hidden="true" />
                        <span className="sr-only">Cited</span>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        These are the citations in the final answers. Shared citations tell you
        which records the methods have in common. Agreement alone cannot
        establish accuracy.
      </p>
    </details>
  );
}
