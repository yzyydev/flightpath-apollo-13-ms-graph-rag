import { experiment } from "./api";
import { useEffect, useState } from "react";
import { Cpu, LoaderCircle, RotateCcw, TriangleAlert } from "lucide-react";
import { modes, useMission, type Answer } from "./model";
import { Citation, CopyButton, Modal } from "./ui";

export type Tokens = { prompt: number; output: number };
type Draft = Pick<Answer, "blocks" | "question" | "engine" | "elapsed"> & {
  model: string;
  draft: string;
  newNumbers: string[];
  tokens: Tokens;
};

export function ModelProgress({ name = "Qwen3" }: { name?: string }) {
  const [seconds, set] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => set((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="model-progress">
      <LoaderCircle size={16} className="spin" />
      <span role="status">{name} is reading the evidence on this CPU…</span>
      <time>{seconds}s</time>
    </div>
  );
}

export function ModelUsage({
  tokens,
  elapsed,
}: {
  tokens: Tokens;
  elapsed: number;
}) {
  return (
    <div className="model-usage">
      {tokens.prompt.toLocaleString("en-US")} input tokens ·{" "}
      {tokens.output.toLocaleString("en-US")} output tokens ·{" "}
      {(elapsed / 1000).toFixed(1)}&nbsp;s
    </div>
  );
}

export function DraftButton({ answer }: { answer: Answer }) {
  const { draftModel } = useMission();
  const [open, show] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  async function generate() {
    show(true);
    if (busy || draft) return;
    wait(true);
    fail("");
    try {
      const data = await experiment<Draft>("draft", {
        question: answer.question,
        mode: answer.mode,
      });
      setDraft(data);
    } catch (e) {
      fail(e instanceof Error ? e.message : "Could not create a draft.");
    } finally {
      wait(false);
    }
  }
  if (!draftModel || !answer.blocks.length) return null;
  const liquid = draftModel.startsWith("LFM");
  const name = liquid ? draftModel.replace(/-Q4_K_M$/, "") : "Qwen3";
  const blocks = draft?.blocks ?? answer.blocks;
  const method = draft?.engine ?? answer.engine;
  return (
    <>
      <button className="button secondary write-draft" onClick={generate}>
        <Cpu size={15} />
        {draft
          ? "Read " + name + " draft"
          : busy
            ? "View progress"
            : "Draft with " + name}
      </button>
      {open && (
        <Modal
          title="Check a model draft"
          className="model-draft"
          onClose={() => show(false)}
        >
          <div className="scroll-dialog">
            <h3>{answer.question}</h3>
            <div className="draft-result">
              <div className="micro">
                <Cpu size={15} />
                {draft?.model ?? draftModel} · Unverified
              </div>
              {busy && (
                <>
                  <ModelProgress name={name} />
                  <small>You can close this panel while the model works.</small>
                </>
              )}
              {!!error && (
                <div role="alert">
                  <p>{error}</p>
                  <button className="text-button" onClick={generate}>
                    <RotateCcw size={14} />
                    Try again
                  </button>
                </div>
              )}
              {draft && (
                <>
                  <p role="status">{draft.draft}</p>
                  <ModelUsage tokens={draft.tokens} elapsed={draft.elapsed} />
                  {draft.newNumbers.length > 0 && (
                    <div className="number-check">
                      <TriangleAlert size={16} />
                      <div>
                        <b>Check these numbers</b>
                        <p>{draft.newNumbers.join(" · ")}</p>
                        These exact figures don’t appear in the evidence below.
                        Rounding or a change of format can also trigger this
                        warning.
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
            <h4>What the model received</h4>
            <p>
              {liquid
                ? "The model selects evidence. Flightpath checks for missing details and assembles excerpts. Check that they answer your question."
                : "Qwen3 gets your question and the " +
                  modes[method].title +
                  " search excerpts below. Check names, numbers and cause and effect. The sources support the input excerpts. The draft can still be wrong."}
            </p>
            <ol className="draft-inputs">
              {blocks.map((b, i) => (
                <li key={i}>
                  {b.quote && <div className="quote-label">{b.quote}</div>}
                  {b.text}{" "}
                  {b.refs.map((id) => (
                    <Citation key={id} uid={id} />
                  ))}
                </li>
              ))}
            </ol>
            {draft && (
              <CopyButton
                label="Copy draft and evidence"
                value={[
                  answer.question,
                  "Unverified draft · " + draft.model,
                  draft.draft,
                  "Input evidence · " + modes[method].title + " search",
                  ...blocks.map((b) => b.text + " [" + b.refs.join(", ") + "]"),
                ].join("\n\n")}
              />
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
