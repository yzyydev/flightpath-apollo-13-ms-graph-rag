import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Layers3,
  Network,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  GitCompareArrows,
  History,
  Plus,
  Shuffle,
  Sparkles,
  ListTree,
  LoaderCircle,
  Check,
} from "lucide-react";
import {
  categories,
  microsoft,
  modes,
  modeKeys,
  unique,
  useMission,
  type Answer,
  type Investigation,
  type Mode,
} from "./model";
import { Back, Citation, CopyButton, Modal, SourceList } from "./ui";
import { Retrieval } from "./Retrieval";
import { DraftButton } from "./Generation";
import { suggestions } from "./questions";

type ComposerProps = {
  mode: Mode;
  changeMode: (m: Mode) => void;
  value: string;
  setValue: (v: string) => void;
};
export function Composer({ mode, changeMode, value, setValue }: ComposerProps) {
  const { ask } = useMission();
  const input = useRef<HTMLTextAreaElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, toggle] = useState(false);
  const Icon = modes[mode].icon;
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (!menu.current?.contains(e.target as HTMLElement)) toggle(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") toggle(false);
    }
    window.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", escape);
    };
  }, []);
  function submit() {
    if (!value.trim()) {
      input.current?.focus();
      return;
    }
    toggle(false);
    ask(value.trim(), mode);
  }
  return (
    <div className="composer" data-tour="ask">
      <textarea
        aria-label="Ask about Apollo 13"
        ref={input}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder="Ask anything about Apollo 13…"
        maxLength={400}
        rows={2}
      />
      <div className="row">
        <div ref={menu} className="mode-wrap">
          <button
            className="mode-trigger"
            aria-expanded={open}
            aria-label={modes[mode].title + " search, choose search method"}
            onClick={() => toggle(!open)}
            title={modes[mode].subtitle}
          >
            <Icon size={16} />
            {modes[mode].title} search
            <ChevronDown size={14} />
          </button>
          {open && (
            <div className="popover mode-list">
              <div className="micro">Search method</div>
              {modeKeys.map((key) => {
                const Method = modes[key].icon;
                return (
                  <button
                    key={key}
                    aria-pressed={key === mode}
                    onClick={() => {
                      changeMode(key);
                      toggle(false);
                    }}
                  >
                    <Method size={17} />
                    <div>
                      <strong>{modes[key].title} search</strong>
                      <small>{modes[key].subtitle}</small>
                    </div>
                    {key === mode && <Check size={14} />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <button className="send" aria-label="Ask the graph" onClick={submit}>
          <ArrowUp size={21} strokeWidth={2.25} />
        </button>
      </div>
    </div>
  );
}

export function MethodTrace({ answer }: { answer: Answer }) {
  const { trace, engine } = answer;
  const [inspecting, inspect] = useState(false);
  const [open, show] = useState(false);
  const { nodes, select, graph } = useMission();
  return (
    <div className="trace">
      <button onClick={() => show(!open)} aria-expanded={open}>
        <ListTree size={16} />
        How this answer was found
        <ChevronDown size={16} />
      </button>
      {open && (
        <div className="trace-content">
          <p>
            Microsoft GraphRAG {graph.version} · {modes[engine].title} search
          </p>
          <p>
            {modes[engine].subtitle}{" "}
            {engine === "basic"
              ? "These excerpts come from the closest passages in MiniLM vector space."
              : "A local extractive model selects reviewed statements or matching quotes from the retrieved context."}
          </p>
          {!!trace.topics.length && (
            <p>
              <b>Matched topics</b> {trace.topics.join(" · ")}
            </p>
          )}
          <ol>
            {trace.steps.map((step, i) => (
              <li key={i}>
                <strong>{step.phase}</strong>
                <small>
                  {[
                    step.reports && step.reports + " reports",
                    step.relationships && step.relationships + " links",
                    step.passages && step.passages + " passages",
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Related entity names"}
                </small>
              </li>
            ))}
          </ol>
          <button className="button secondary" onClick={() => inspect(true)}>
            <Layers3 size={15} />
            Inspect search records
          </button>
          {inspecting && (
            <Retrieval answer={answer} close={() => inspect(false)} />
          )}
          {!!trace.followups.length && (
            <div>
              <b>DRIFT follow-ups</b>
              {trace.followups.map((q) => (
                <p key={q}>{q}</p>
              ))}
            </div>
          )}
          {!!trace.nodes.length && (
            <div className="chips">
              {trace.nodes.slice(0, 9).map((n) => (
                <button key={n} onClick={() => select({ kind: "node", id: n })}>
                  {nodes[n].name}
                </button>
              ))}
            </div>
          )}
          {trace.groups.length > 0 && (
            <div className="trace-groups">
              <b>Community reports</b>
              {trace.groups.map((g) => (
                <button
                  key={g}
                  onClick={() => select({ kind: "group", id: g })}
                >
                  {graph.groups.find((c) => c.id === g)!.title}
                  <ChevronRight size={12} />
                </button>
              ))}
            </div>
          )}
          <small>
            {trace.tokens.toLocaleString("en-US")} context tokens ·{" "}
            {answer.elapsed} ms
          </small>
        </div>
      )}
    </div>
  );
}

export function AnswerText({ answer }: { answer: Answer }) {
  const refs = unique(answer.blocks.flatMap((b) => b.refs));
  const speech = answer.trace.speech;
  const scope = answer.trace.scope;
  const { go, select } = useMission();
  return (
    <>
      {answer.engine !== answer.mode && answer.blocks.length > 0 && (
        <p className="note">
          No close graph match. Showing the nearest archive passages from Basic
          search.
        </p>
      )}
      {!!answer.trace.path.length && (
        <p className="note">
          These links form a shortest path between the two entities. Each
          describes a documented association.
        </p>
      )}
      <div className="answers" aria-live="polite">
        {answer.blocks.map((block, i) => (
          <div key={i}>
            {block.quote && <div className="quote-label">{block.quote}</div>}
            <p>
              {block.quote ? "“" + block.text + "”" : block.text}{" "}
              <span className="citation-set">
                {block.refs.map((r) => (
                  <Citation
                    key={r}
                    uid={r}
                    number={refs.indexOf(r) + 1}
                    highlight={block.quote ? block.text.replace(/…$/, "") : ""}
                  />
                ))}
                {block.edge && (
                  <button
                    className="link-inspect"
                    aria-label={"Inspect relationship " + block.edge}
                    title={"Open relationship " + block.edge}
                    onClick={() => select({ kind: "edge", id: block.edge! })}
                  >
                    <Network size={13} />
                  </button>
                )}
              </span>
            </p>
          </div>
        ))}
        {!answer.blocks.length && (
          <>
            <h3>No supporting evidence</h3>
            <p>
              {scope
                ? scope.reason
                : speech
                  ? answer.engine === "global"
                    ? "Community reports could not establish the speaker’s exact words. Try Local search or check the transcripts."
                    : "No matching transmission appeared in the passages this search retrieved. You can check the full archive."
                  : "This search didn’t find enough evidence to answer. Try a different method or check the original records."}
            </p>
            <button
              className="text-button"
              onClick={() => go("archive", scope?.lookup || speech?.words)}
            >
              {scope?.lookup
                ? "Search Sources for “" + scope.lookup + "”"
                : "Search the source material"}{" "}
              <ArrowRight size={14} />
            </button>
          </>
        )}
      </div>
    </>
  );
}

type AskProps = ComposerProps & {
  answer: Answer | null;
  question: string;
  error: string;
  pending: boolean;
  clear: () => void;
  history: Investigation[];
  clearHistory: () => void;
};
export function Ask({
  answer,
  question,
  pending,
  error,
  history,
  clearHistory,
  clear,
  ...composer
}: AskProps) {
  const { ask, go, compare, graph } = useMission();
  const [page, shuffle] = useState(0);
  const [showHistory, historyOpen] = useState(false);
  const refs = unique(answer?.blocks.flatMap((b) => b.refs) ?? []);
  const { mode, changeMode } = composer;
  if (answer || pending || error)
    return (
      <div className="rail-body detail-body" key={question}>
        <div className="row">
          <Back close={clear}>Explorer</Back>
          <button
            className="icon"
            aria-label="New question"
            title="New question"
            onClick={clear}
          >
            <Plus size={19} />
          </button>
        </div>
        <div className="eyebrow">
          <Sparkles size={15} /> {modes[mode].title} search
        </div>
        <h2 className="question">{question}</h2>
        <div className="method-tabs">
          {modeKeys.map((key) => (
            <button
              key={key}
              aria-pressed={mode === key}
              disabled={pending}
              onClick={() => {
                changeMode(key);
                ask(question, key);
              }}
            >
              {modes[key].title}
            </button>
          ))}
        </div>
        {pending && (
          <div className="pending" role="status">
            <LoaderCircle size={19} className="spin" /> Searching the mission
            archive…
          </div>
        )}
        {error && (
          <div className="notice" role="alert">
            <p>{error}</p>
            <button className="text-button" onClick={() => ask(question, mode)}>
              Try again
            </button>
          </div>
        )}
        {answer && (
          <>
            <AnswerText answer={answer} />
            <div className="answer-actions">
              <button
                className="button secondary"
                onClick={() => compare(answer.question)}
              >
                <GitCompareArrows size={16} />
                Compare methods
              </button>
              {answer.blocks.length > 0 && (
                <CopyButton
                  value={
                    answer.question +
                    " · " +
                    modes[answer.engine].title +
                    " search" +
                    "\n\n" +
                    answer.blocks
                      .map(
                        (b) =>
                          (b.quote ? b.quote + "\n“" + b.text + "”" : b.text) +
                          " [" +
                          b.refs.join(", ") +
                          "]",
                      )
                      .join("\n\n")
                  }
                />
              )}
            </div>
            <DraftButton key={answer.mode + answer.question} answer={answer} />
            <MethodTrace answer={answer} />
            {refs.length > 0 && (
              <>
                <h3 className="detail-subhead">
                  Sources <span>{refs.length}</span>
                </h3>
                <SourceList refs={refs} />
              </>
            )}
          </>
        )}
        <div className="new-question">
          <h3 className="detail-subhead">Ask another question</h3>
          <Composer {...composer} />
        </div>
      </div>
    );
  return (
    <>
      <div className="hero">
        <div className="date">April 11 – 17, 1970</div>
        <h1>Apollo 13</h1>
      </div>
      <div className="rail-body home-body">
        <p className="intro">
          Explore the mission through NASA’s radio transcripts and accident
          investigation.
        </p>
        <div className="ask-heading row">
          <h2>
            <Sparkles size={19} />
            Ask the graph
          </h2>
          <button
            className="icon"
            aria-label="Question history"
            title="Question history"
            onClick={() => historyOpen(true)}
          >
            <History size={18} />
          </button>
        </div>
        <Composer {...composer} />
        <div className="row suggestions-heading">
          <span>Suggested questions</span>
          <button
            aria-label="Shuffle suggested questions"
            title="Shuffle questions"
            className="icon"
            onClick={() => shuffle((page + 1) % 3)}
          >
            <Shuffle size={16} />
          </button>
        </div>
        <div className="suggestions" data-tour="suggestions">
          {suggestions
            .slice(page * 4, page * 4 + 4)
            .map(({ q, icon: Icon, type }) => (
              <button key={q} onClick={() => ask(q, mode)}>
                <Icon size={17} color={categories[type].color} />
                <span>{q}</span>
                <ArrowUpRight size={15} />
              </button>
            ))}
        </div>
      </div>
      <div className="powered">
        <a
          href={microsoft}
          target="_blank"
          rel="noreferrer"
          title={"Microsoft GraphRAG v" + graph.version}
        >
          <span className="windows" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          Powered by <b>Microsoft GraphRAG</b>
          <ArrowUpRight size={13} />
        </a>
        <button
          onClick={() => go("guide")}
          className="icon"
          aria-label="About this demo"
          title="About this demo"
        >
          <CircleHelp size={15} />
        </button>
      </div>
      {showHistory && (
        <Modal
          onClose={() => historyOpen(false)}
          title="Question history"
          className="history"
        >
          <div className="scroll-dialog">
            {!history.length ? (
              <p className="muted">
                Questions you ask will appear here. History stays in this
                browser.
              </p>
            ) : (
              <>
                <div className="history-list">
                  {history.map(({ question, mode }, i) => (
                    <button
                      key={i}
                      onClick={() => {
                        historyOpen(false);
                        ask(question, mode);
                      }}
                    >
                      <span>
                        {question}
                        <small>{modes[mode].title} search</small>
                      </span>
                      <ChevronRight size={16} />
                    </button>
                  ))}
                </div>
                <button className="text-button" onClick={clearHistory}>
                  Clear history
                </button>
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
