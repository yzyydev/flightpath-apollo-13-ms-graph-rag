import { useEffect, useState } from "react";
import { LoaderCircle, ArrowUpRight } from "lucide-react";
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

export function Compare({
  question,
  close,
}: {
  question: string;
  close: () => void;
}) {
  const [answers, update] = useState<Partial<Record<Mode, Answer | null>>>({});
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
        <p className="muted">
          Same archive, same question. Check the evidence behind each result.
        </p>
        <EvidenceOverlap answers={answers} />
        <div className="compare-grid">
          {modeKeys.map((mode) => {
            const Icon = modes[mode].icon;
            const a = answers[mode];
            return (
              <article key={mode}>
                <div className="row">
                  <h4>
                    <Icon size={17} />
                    {modes[mode].title}
                  </h4>
                  {a && (
                    <small>
                      {unique(a.blocks.flatMap((b) => b.refs)).length} sources ·{" "}
                      {a.elapsed} ms
                    </small>
                  )}
                </div>
                <p className="muted">{modes[mode].subtitle}</p>
                {a ? (
                  <>
                    <AnswerText answer={a} />
                    <MethodTrace answer={a} />
                    <button
                      className="text-button"
                      onClick={() => {
                        close();
                        ask(question, mode);
                      }}
                    >
                      Open in graph <ArrowUpRight size={14} />
                    </button>
                  </>
                ) : a === null ? (
                  <p role="alert">This search could not run.</p>
                ) : (
                  <LoaderCircle className="spin" size={18} />
                )}
              </article>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}
