import { fetchJSON } from "../api";
import { MissionLoader } from "../Motion";
import { useState, useEffect } from "react";
import { ArrowDownToLine, ArrowUpRight, GitCompareArrows } from "lucide-react";
import { github, type Mode, modeKeys, modes, useMission } from "../model";
import { Citation } from "../ui";

const kinds = {
  lookup: "One fact",
  linked: "Linked evidence",
  theme: "Mission themes",
  missing: "Outside the archive",
};
type Case = {
  question: string;
  kind: keyof typeof kinds;
  reason: string;
  anchors: string[][];
  results: Record<
    Mode,
    { covered: boolean[]; available: boolean[]; cited: string[]; engine: Mode }
  >;
};
type Snapshot = {
  rows: Case[];
  summary: Record<
    Mode,
    {
      available: number;
      covered: number;
      total: number;
      missingSet: number;
      abstained: number;
      answeredSet: number;
      fallbacks: number;
    }
  >;
};

function Chart({ snapshot }: { snapshot: Snapshot }) {
  const { compare, ask, graph } = useMission();
  const [selected, select] = useState(-1);
  const row = snapshot.rows[selected];
  const absent = row?.kind === "missing";
  const stats = snapshot.summary.local;
  const n = row ? row.anchors.length : stats.total;
  return (
    <div className="surface scorecard">
      <div className="score-controls">
        <label htmlFor="question-set" className="micro">
          Reference questions
        </label>
        <select
          id="question-set"
          value={selected}
          onChange={(e) => select(+e.target.value)}
        >
          <option value={-1}>All {snapshot.rows.length} questions</option>
          {Object.entries(kinds).map(([k, label]) => (
            <optgroup key={k} label={label}>
              {snapshot.rows.map(
                (r, i) =>
                  r.kind === k && (
                    <option key={i} value={i}>
                      {r.question}
                    </option>
                  ),
              )}
            </optgroup>
          ))}
        </select>
        {row ? (
          <>
            <h3>{row.question}</h3>
            <p>{row.reason}</p>
            {row.anchors.map((group, i) => (
              <div className="target-row" key={i}>
                Target {i + 1}{" "}
                {group.map((uid, j) => (
                  <span key={uid}>
                    {j > 0 && " or "}
                    <Citation uid={uid} />
                  </span>
                ))}
              </div>
            ))}
            <button
              className="text-button"
              onClick={() => compare(row.question)}
            >
              <GitCompareArrows size={16} /> Run this comparison
            </button>
          </>
        ) : (
          <>
            <h3>Which records made it into the answer?</h3>
            <p>
              Select a question to check its sources. We tracked {stats.total}{" "}
              evidence targets for {stats.answeredSet} questions. All four
              settings declined the other {stats.missingSet}.
            </p>
          </>
        )}
      </div>
      <div className="score-viz" aria-live="polite">
        <div className="micro">
          {graph.foundry ? "MiniLM baseline" : "Saved run"} ·{" "}
          {absent ? "Expected no answer" : "Evidence targets"}
        </div>
        {!absent && (
          <div className="score-legend">
            <span>Available in context</span>
            <span>Cited in answer</span>
          </div>
        )}
        {modeKeys.map((mode) => {
          const Icon = modes[mode].icon;
          const saved = row?.results[mode];
          const available = saved
            ? saved.available.filter(Boolean).length
            : snapshot.summary[mode].available;
          const covered = saved
            ? saved.covered.filter(Boolean).length
            : snapshot.summary[mode].covered;
          const label = (
            <>
              <Icon size={15} />
              {modes[mode].title}
            </>
          );
          return (
            <div key={mode} className="metric">
              <div className="row">
                {row ? (
                  <button
                    className="text-button"
                    onClick={() => ask(row.question, mode)}
                  >
                    {label}
                    <ArrowUpRight size={13} />
                  </button>
                ) : (
                  <span>{label}</span>
                )}
                {absent ? (
                  <span>
                    {saved?.cited.length ? "Returned evidence" : "No answer"}
                    {saved?.engine !== mode ? " · Basic fallback" : ""}
                  </span>
                ) : (
                  <span>
                    <b>
                      {available}/{n} available
                    </b>
                    <strong>
                      {covered}/{n} cited
                    </strong>
                  </span>
                )}
              </div>
              {!absent && (
                <div className="coverage-bar" aria-hidden="true">
                  <div style={{ width: (100 * available) / n + "%" }} />
                  <div style={{ width: (100 * covered) / n + "%" }} />
                </div>
              )}
              {!!saved?.cited.length && (
                <div className="metric-refs">
                  {saved.cited.map((uid) => (
                    <Citation key={uid} uid={uid} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <footer>
        <p>
          These questions helped tune the demo. Citation coverage includes
          fallbacks and does not measure answer quality.
        </p>
        <div className="event-actions">
          {github && (
            <a
              className="text-button"
              href={github + "/blob/main/docs/evaluation.md"}
              target="_blank"
              rel="noreferrer"
            >
              Read the method <ArrowUpRight size={14} />
            </a>
          )}
          <a className="text-button" href="/evaluation.json" download>
            <ArrowDownToLine size={15} /> Download results
          </a>
        </div>
      </footer>
    </div>
  );
}
export function Evaluation() {
  const [snapshot, save] = useState<Snapshot | null>(null);
  const [error, fail] = useState(false);
  useEffect(() => {
    fetchJSON<Snapshot>("/evaluation.json")
      .then(save)
      .catch(() => fail(true));
  }, []);
  return (
    <section className="evaluation">
      <h2>Check the evidence across methods</h2>
      {snapshot ? (
        <Chart snapshot={snapshot} />
      ) : error ? (
        <p role="status">Couldn’t load the evaluation.</p>
      ) : (
        <MissionLoader compact label="Loading the evaluation…" />
      )}
    </section>
  );
}
