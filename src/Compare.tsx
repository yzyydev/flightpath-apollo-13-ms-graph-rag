import { MissionLoader } from "./Motion";
import { useEffect, useState } from "react";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import {
  query,
  modeKeys,
  modes,
  unique,
  useMission,
  type Answer,
  type Mode,
} from "./model";
import { EvidenceOverlap } from "./Retrieval";
import { Modal } from "./ui";
import { AnswerText, MethodTrace } from "./Ask";

type Results = Partial<Record<Mode, Answer | null>>;

function excerpt(answer: Answer, results: Results) {
  const block = answer.blocks[0];
  if (!block) return "No supporting evidence";
  // A shared first sentence can disguise different claims or citations.
  // Only fold exact duplicates of the entire answer, in retrieval order.
  const same = modeKeys
    .slice(0, modeKeys.indexOf(answer.mode))
    .find(
      (key) =>
        JSON.stringify(results[key]?.blocks) === JSON.stringify(answer.blocks),
    );
  if (same) return "Same answer and sources as " + modes[same].title + ".";
  const text =
    block.text.length > 150
      ? block.text.slice(0, 150).replace(/\s+\S*$/, "") + "…"
      : block.text;
  return block.quote ? "“" + text + "”" : text;
}

function ComparisonRow({
  mode,
  results,
  openGraph,
}: {
  mode: Mode;
  results: Results;
  openGraph: () => void;
}) {
  const [open, toggle] = useState(false);
  const a = results[mode];
  const { title, icon: Icon, subtitle } = modes[mode];
  const count = a && unique(a.blocks.flatMap((b) => b.refs)).length;
  return (
    <article aria-label={title}>
      <div className="comparison-row">
        <button
          className="result-method"
          aria-label={title + " search result"}
          aria-describedby={"summary-" + mode}
          aria-expanded={open}
          disabled={!a}
          onClick={() => toggle(!open)}
        >
          <Icon size={17} />
          {title}
        </button>
        <span id={"summary-" + mode} className="result-summary">
          {a ? (
            open ? (
              subtitle
            ) : (
              <span className="answers">
                {a.engine !== mode && (
                  <strong>{modes[a.engine].title} fallback · </strong>
                )}
                {excerpt(a, results)}
              </span>
            )
          ) : a === null ? (
            <span role="alert">This search could not run.</span>
          ) : (
            <MissionLoader compact label="Searching…" />
          )}
        </span>
        {a && (
          <>
            <small>
              {count} {count === 1 ? "source" : "sources"}
            </small>
            <ChevronDown size={17} />
          </>
        )}
      </div>
      {open && a && (
        <div className="comparison-full">
          <AnswerText answer={a} />
          <MethodTrace answer={a} />
          <div className="row">
            <button className="text-button" onClick={openGraph}>
              Open in graph <ArrowUpRight size={14} />
            </button>
            <small>{a.elapsed} ms</small>
          </div>
        </div>
      )}
    </article>
  );
}

export function Compare({
  question,
  close,
}: {
  question: string;
  close: () => void;
}) {
  const [answers, update] = useState<Results>({});
  const { ask } = useMission();
  useEffect(() => {
    const abort = new AbortController();
    for (const mode of modeKeys)
      query(question, mode, abort.signal)
        .then((result) => {
          if (!abort.signal.aborted)
            update((prev) => ({ ...prev, [mode]: result }));
        })
        .catch(() => {
          if (!abort.signal.aborted)
            update((prev) => ({ ...prev, [mode]: null }));
        });
    return () => abort.abort();
  }, [question]);
  return (
    <Modal
      title="Compare search methods"
      onClose={close}
      className="comparison"
    >
      <div className="scroll-dialog">
        <h3>{question}</h3>
        <EvidenceOverlap answers={answers} />
        <div className="compare-grid">
          {modeKeys.map((mode) => (
            <ComparisonRow
              key={mode}
              mode={mode}
              results={answers}
              openGraph={() => {
                close();
                ask(question, mode);
              }}
            />
          ))}
        </div>
      </div>
    </Modal>
  );
}
