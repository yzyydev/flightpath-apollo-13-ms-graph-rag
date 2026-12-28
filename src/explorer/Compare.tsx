import {
  compareMethods,
  keepEvidence,
  type LiveResult,
  type SearchResults,
} from "../api";
import { MissionLoader } from "../Motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, RotateCcw } from "lucide-react";
import {
  queryTime,
  modeKeys,
  modes,
  unique,
  useMission,
  type Answer,
  type Mode,
} from "../model";
import { EvidenceOverlap } from "./Retrieval";
import { Modal } from "../ui";
import { AnswerText, MethodTrace } from "./Ask";

type Results = Partial<Record<Mode, Answer | null>>;

function excerpt(answer: Answer, results: Results) {
  if (answer.synthesis?.status === "ready")
    return "Luna · " + answer.synthesis.claims.map((c) => c.text).join(" ");
  if (answer.synthesis?.status === "abstained")
    return "The retrieved evidence didn’t answer this question.";
  const block = answer.blocks[0];
  if (!block) return "No supporting evidence";
  // A shared first sentence can disguise different claims or citations.
  // Only fold exact duplicates of the entire answer, in retrieval order.
  const same = modeKeys
    .slice(0, modeKeys.indexOf(answer.mode))
    .find(
      (key) =>
        !results[key]?.synthesis &&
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
  retry,
  openGraph,
}: {
  mode: Mode;
  results: Results;
  retry: () => void;
  openGraph: () => void;
}) {
  const [open, toggle] = useState(false);
  const a = results[mode];
  const { title, icon: Icon, subtitle } = modes[mode];
  const count = a && unique(a.blocks.flatMap((b) => b.refs)).length;
  return (
    <article aria-label={title} data-synthesis={a?.synthesis?.status}>
      <div className="comparison-row">
        <button
          className="result-method"
          aria-label={
            a === null ? "Retry " + title + " search" : title + " search result"
          }
          aria-describedby={"summary-" + mode}
          aria-expanded={a ? open : undefined}
          disabled={a === undefined}
          onClick={() => (a === null ? retry() : toggle(!open))}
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
            <span role="alert">{title} search unavailable.</span>
          ) : (
            subtitle
          )}
        </span>
        {a === null && (
          <span className="text-button">
            <RotateCcw size={14} /> Retry
          </span>
        )}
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
            <small>{queryTime(a)}</small>
          </div>
        </div>
      )}
    </article>
  );
}

export function Compare({
  results,
  currentAnswer,
  openLive,
  close,
}: {
  results: SearchResults;
  currentAnswer: Answer | null;
  openLive: (live: LiveResult) => void;
  close: () => void;
}) {
  const { question, saved } = results;
  const [incoming, update] = useState<Results>(() => ({ ...saved }));
  // The single-search stream belongs to Explorer. Its first result may
  // still be waiting for a summary while this dialog is open.
  const answers =
    currentAnswer?.question === question && saved[currentAnswer.mode]
      ? { ...incoming, [currentAnswer.mode]: currentAnswer }
      : incoming;
  const searching = modeKeys.some((mode) => answers[mode] === undefined);
  const ready = modeKeys.filter((mode) => answers[mode]).length;
  const progress = ready + " of " + modeKeys.length;
  const requests = useRef<AbortController | null>(null);
  const transfer = useRef<LiveResult | null>(null);
  const { ask } = useMission();
  const run = useCallback(
    async (missing: Mode[]) => {
      const signal = requests.current?.signal;
      if (!signal || signal.aborted || !missing.length) return;
      const pending = new Set(missing);
      function finish(mode: Mode, answer: Answer | null) {
        if (signal?.aborted || !pending.has(mode)) return;
        if (answer?.synthesis?.status !== "pending") pending.delete(mode);
        if (answer) saved[mode] = keepEvidence(answer);
        const live = transfer.current;
        if (live) {
          if (live.preview.mode === mode && !pending.has(mode))
            live.finish?.(saved[mode] ?? keepEvidence(live.preview));
          return;
        }
        update((prev) => ({ ...prev, [mode]: answer ?? saved[mode] ?? null }));
      }
      try {
        await compareMethods(question, missing, signal, finish);
      } catch {
        // The connection can fail after a subset of methods arrived.
      } finally {
        for (const mode of pending) finish(mode, null);
      }
    },
    [question, saved],
  );
  useEffect(() => {
    const controller = new AbortController();
    requests.current = controller;
    void run(modeKeys.filter((m) => !saved[m]));
    return () => {
      if (transfer.current?.controller !== controller) controller.abort();
    };
  }, [saved, run]);
  return (
    <Modal
      title="Compare search methods"
      onClose={close}
      className="comparison"
    >
      <div className="scroll-dialog">
        <h3>{question}</h3>
        {searching || ready < modeKeys.length ? (
          <div className="overlap compare-progress">
            {searching ? (
              <MissionLoader
                compact
                label={progress + " methods ready"}
                delayed={"Still searching… · " + progress + " ready"}
              />
            ) : (
              progress + " methods ready"
            )}
          </div>
        ) : (
          <EvidenceOverlap answers={answers} />
        )}
        <div className="compare-grid">
          {modeKeys.map((mode) => (
            <ComparisonRow
              key={mode}
              mode={mode}
              results={answers}
              retry={() => {
                update((prev) => ({ ...prev, [mode]: undefined }));
                void run([mode]);
              }}
              openGraph={() => {
                close();
                const preview = answers[mode];
                const controller = requests.current;
                if (
                  preview?.synthesis?.status === "pending" &&
                  preview !== currentAnswer &&
                  controller
                ) {
                  transfer.current = { controller, preview };
                  openLive(transfer.current);
                  return;
                }
                ask(question, mode);
              }}
            />
          ))}
        </div>
      </div>
    </Modal>
  );
}
