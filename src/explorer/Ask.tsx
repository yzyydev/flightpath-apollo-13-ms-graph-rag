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
  Shuffle,
  ListTree,
  Check,
} from "lucide-react";
import {
  microsoft,
  queryTime,
  modes,
  modeKeys,
  unique,
  useMission,
  type Answer,
  type Investigation,
  type Mode,
} from "../model";
import { MissionLoader } from "../Motion";
import { Back, Citation, CopyButton, Modal, SourceList } from "../ui";
import { Retrieval } from "./Retrieval";
import { GuideButton, methodGuide, SearchGuide } from "./SearchGuide";
import { DraftButton } from "../Generation";
import { suggestions } from "./questions";

type ComposerProps = {
  mode: Mode;
  changeMode: (m: Mode) => void;
  value: string;
  setValue: (v: string) => void;
};
export function Composer({ mode, changeMode, value, setValue }: ComposerProps) {
  const { ask, graph } = useMission();
  const input = useRef<HTMLTextAreaElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [panel, setPanel] = useState<"menu" | "guide" | null>(null);
  const Icon = modes[mode].icon;
  useEffect(() => {
    if (panel !== "menu") return;
    function outside(e: PointerEvent | FocusEvent) {
      if (!menu.current?.contains(e.target as HTMLElement)) setPanel(null);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setPanel(null);
        trigger.current?.focus();
      }
    }
    window.addEventListener("pointerdown", outside);
    window.addEventListener("focusin", outside);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("focusin", outside);
      window.removeEventListener("keydown", escape);
    };
  }, [panel]);
  function choose(key: Mode) {
    changeMode(key);
    setPanel(null);
    trigger.current?.focus();
  }
  function submit() {
    if (!value.trim()) {
      input.current?.focus();
      return;
    }
    setPanel(null);
    ask(value.trim(), mode);
  }
  return (
    <div className="composer">
      <textarea
        aria-label="Ask about Apollo 13"
        aria-describedby={graph.foundry ? "search-privacy" : undefined}
        ref={input}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder="Ask about Apollo 13…"
        maxLength={400}
        rows={2}
      />
      <div className="row">
        <div ref={menu} className="mode-wrap">
          <button
            ref={trigger}
            className="mode-trigger"
            aria-expanded={panel === "menu"}
            aria-label={modes[mode].title + " search, choose search method"}
            onClick={() => setPanel(panel === "menu" ? null : "menu")}
            title={modes[mode].subtitle}
          >
            <Icon size={16} />
            {modes[mode].title} search
            <ChevronDown size={14} />
          </button>
          {panel === "menu" && (
            <div className="popover mode-list">
              <div className="row mode-heading">
                <span className="micro">Search method</span>
                <GuideButton
                  onClick={() => {
                    // The launcher disappears when the menu closes.
                    trigger.current?.focus();
                    setPanel("guide");
                  }}
                />
              </div>
              {modeKeys.map((key) => {
                const Method = modes[key].icon;
                return (
                  <button
                    key={key}
                    aria-pressed={key === mode}
                    onClick={() => choose(key)}
                  >
                    <Method size={17} />
                    <span>
                      <strong>{modes[key].title} search</strong>
                      <small>{methodGuide[key].title}</small>
                    </span>
                    {key === mode && <Check size={14} />}
                  </button>
                );
              })}
            </div>
          )}
          {panel === "guide" && (
            <SearchGuide
              mode={mode}
              action="Use"
              onChoose={choose}
              onClose={() => setPanel(null)}
            />
          )}
        </div>
        <button className="send" aria-label="Ask the graph" onClick={submit}>
          <ArrowUp size={21} strokeWidth={2.25} />
        </button>
      </div>
      {graph.foundry && (
        <small id="search-privacy" className="search-privacy">
          Questions are sent to Microsoft Foundry.
        </small>
      )}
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
            {answer.embedding
              ? "Microsoft Foundry embeds the question with " +
                answer.embedding +
                ". GPT-6.1 Luna can summarize the selected evidence. Check each claim against its sources."
              : engine === "basic"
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
            {queryTime(answer)}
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
  const { synthesis } = answer;
  const [reading, setReading] = useState(false);
  const generated = synthesis?.status === "ready" && !reading;
  const shown: Answer["blocks"] = generated ? synthesis.claims : answer.blocks;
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
      {synthesis && synthesis.status !== "no-evidence" && (
        <div className="synthesis" data-synthesis={synthesis.status}>
          {synthesis.status === "ready" ? (
            <>
              <span className="micro">
                {reading ? "Evidence" : "GPT-6.1 Luna · AI"}
              </span>
              <button
                type="button"
                className="text-button"
                onClick={() => setReading(!reading)}
              >
                {reading ? "View AI summary" : "View evidence"}
              </button>
            </>
          ) : synthesis.status === "pending" ? (
            <MissionLoader compact label="Luna is reading the evidence…" />
          ) : (
            <small role="status">
              {synthesis.status === "abstained"
                ? "Luna found no direct answer. These records may help."
                : "AI summary unavailable. Showing the retrieved evidence."}
            </small>
          )}
        </div>
      )}
      <div
        className="answers"
        aria-live="polite"
        onFocusCapture={() => {
          // A late summary must never remove a focused citation.
          if (synthesis?.status === "pending") setReading(true);
        }}
      >
        {shown.map((block, i) => (
          <div key={i}>
            {block.quote && <div className="quote-label">{block.quote}</div>}
            <p>
              {block.quote ? "“" + block.text + "”" : block.text}{" "}
              <span className={generated ? "claim-citations" : "citation-set"}>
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
  const [guideOpen, showGuide] = useState(false);
  const refs = unique(answer?.blocks.flatMap((b) => b.refs) ?? []);
  const { mode } = composer;
  // The next question can have a different method from the visible answer.
  const answerMode = answer?.mode ?? mode;
  const showingAnswer = !!(answer || pending || error);
  const guide = (
    <>
      <GuideButton onClick={() => showGuide(true)} />
      {guideOpen && (
        <SearchGuide
          mode={answerMode}
          action={showingAnswer ? "Run" : "Use"}
          onClose={() => showGuide(false)}
          onChoose={(key) => {
            showGuide(false);
            if (showingAnswer) ask(question, key);
            else composer.changeMode(key);
          }}
        />
      )}
    </>
  );
  if (showingAnswer)
    return (
      <div className="rail-body detail-body" key={question}>
        <div className="row">
          <Back close={clear}>New question</Back>
          {guide}
        </div>
        <h2 className="question">{question}</h2>
        <div className="method-tabs">
          {modeKeys.map((key) => (
            <button
              key={key}
              aria-pressed={answerMode === key}
              title={methodGuide[key].title}
              disabled={pending && answerMode === key}
              onClick={() => ask(question, key)}
            >
              {modes[key].title}
            </button>
          ))}
        </div>
        {pending && (
          <div className="pending">
            <MissionLoader
              compact
              label="Searching the mission archive…"
              delayed="Still searching. You can switch methods."
            />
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
            <AnswerText key={answer.mode} answer={answer} />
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
                  key={answer.mode}
                  value={
                    answer.question +
                    " · " +
                    modes[answer.engine].title +
                    " search" +
                    "\n\n" +
                    (answer.synthesis?.status === "ready"
                      ? "GPT-6.1 Luna · AI summary\n" +
                        answer.synthesis.claims
                          .map((c) => c.text + " [" + c.refs.join(", ") + "]")
                          .join("\n") +
                        "\n\nEvidence\n"
                      : "") +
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
              <details className="answer-sources">
                <summary>
                  Sources ({refs.length})<ChevronDown size={16} />
                </summary>
                <SourceList refs={refs} limit={refs.length} />
              </details>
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
      <div className="rail-body home-body">
        <div className="row ask-intro">
          <div className="mission-date">Apollo 13</div>
          {guide}
        </div>
        <div className="ask-heading row">
          <h1>Ask the graph</h1>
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
        <div className="suggestions">
          {suggestions
            .slice(page * 4, page * 4 + 4)
            .map(({ q, icon: Icon }) => (
              <button key={q} onClick={() => ask(q, mode)}>
                <Icon size={17} />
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
