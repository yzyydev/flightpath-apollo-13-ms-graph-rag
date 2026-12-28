import {
  fetchJSON,
  type LiveResult,
  type SearchResults,
  keepEvidence,
  query,
} from "./api";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Network, BookOpen } from "lucide-react";
import {
  Mission,
  hosted,
  indexBy,
  modeKeys,
  type Answer,
  type Focus,
  type Graph,
  type Investigation,
  type Mode,
  type Passage,
  type View,
} from "./model";
import { Header } from "./Navigation";
import { changePage } from "./Motion";
import { GuidedTour } from "./explorer/GuidedTour";
import { tourQuestion } from "./explorer/questions";
import { GraphMap } from "./graph/GraphMap";
import { pathBetween, through } from "./graph/layout";
import { Ask } from "./explorer/Ask";
import { Inspector, PathFinder } from "./explorer/Details";
import { SourceReader } from "./ui";
import { Compare } from "./explorer/Compare";
import { Timeline } from "./timeline/Timeline";
import { ArchivePage } from "./pages/ArchivePage";
import { IndexLab } from "./lab/IndexLab";
import { Guide } from "./pages/Guide";
import "./graph/graph.css";
import "./pages/pages.css";
import "./timeline/radio.css";
import "./lab/lab.css";
import "./lab/replay.css";

const historyKey = "flightpath-history-v1";
function loadHistory(): Investigation[] {
  try {
    const saved = JSON.parse(localStorage.getItem(historyKey) ?? "[]");
    return saved
      .filter(
        (h: Investigation) =>
          typeof h.question === "string" && modeKeys.includes(h.mode),
      )
      .slice(0, 20);
  } catch {
    return [];
  }
}
/** When the map and its evidence stack, keep both within one tap. */
function PanelLinks({ label }: { label: string }) {
  const [mapVisible, mark] = useState(true);
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const graph = bar.current?.parentElement?.querySelector(".graph-stage");
    if (!graph) return;
    const visibility = new IntersectionObserver(
      ([entry]) => mark(entry.intersectionRatio >= 0.38),
      { threshold: 0.38 },
    );
    visibility.observe(graph);
    return () => visibility.disconnect();
  }, []);
  function jump(map: boolean) {
    const pane = bar.current?.parentElement?.querySelector<HTMLElement>(
      map ? ".graph-stage" : ".rail",
    );
    if (!pane) return;
    pane.scrollIntoView({ block: "start" });
    pane.tabIndex = -1;
    pane.focus({ preventScroll: true });
  }
  return (
    <nav className="panel-links" ref={bar} aria-label="Explorer panels">
      <button
        aria-current={mapVisible ? "location" : undefined}
        onClick={() => jump(true)}
      >
        <Network size={15} />
        View graph
      </button>
      <button
        aria-current={!mapVisible ? "location" : undefined}
        onClick={() => jump(false)}
      >
        <BookOpen size={15} />
        {label}
      </button>
    </nav>
  );
}

export default function App({
  graph,
  view,
  navigate,
  guided,
}: {
  graph: Graph;
  view: View | null;
  navigate: (view: View | "home" | "intro", intent?: "tour" | "resume") => void;
  guided: boolean;
}) {
  const [archive, load] = useState<Passage[]>([]);
  const [archiveTerm, setArchiveTerm] = useState("");
  const [missing, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const [focus, setFocus] = useState<Focus>(null);
  const [stack, setStack] = useState<NonNullable<Focus>[]>([]);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [history, save] = useState(loadHistory);
  const [mode, changeMode] = useState<Mode>("local");
  const [value, setValue] = useState("");
  const [question, setQuestion] = useState("");
  const [pending, wait] = useState(false);
  const [error, setError] = useState("");
  const [reader, setReader] = useState("");
  const [activeSource, markSource] = useState("");
  const [models, setModels] = useState<{
    languageModel: string | null;
    draftModel: string | null;
  } | null>(null);
  const [highlight, setHighlight] = useState("");
  const continueTour = useRef(false);
  function openSource(uid: string, term = "") {
    continueTour.current = false;
    markSource("");
    setReader(uid);
    setHighlight(term);
  }
  // Keep at most four successful answers for this one question. Switching
  // methods and opening the graph use exactly what the visitor inspected.
  const current = useRef<SearchResults | null>(null);
  const [comparison, showComparison] = useState<SearchResults | null>(null);
  function resultsFor(q: string) {
    if (current.current?.question !== q)
      current.current = { question: q, saved: {} };
    return current.current;
  }
  function compare(q: string) {
    showComparison(q ? resultsFor(q) : null);
  }
  const [tour, step] = useState(guided ? 0 : -1);
  const [paths, setPaths] = useState(false);
  const [visit, resetMap] = useState(0);
  const [pair, pick] = useState(["tank2", "entry"]);
  const [selecting, setSelecting] = useState<"start" | "end">("start");
  const rail = useRef<HTMLElement>(null);
  const main = useRef<HTMLElement>(null);
  const request = useRef<AbortController | null>(null);
  const nodes = useMemo(() => indexBy(graph.nodes), [graph]);
  const edges = useMemo(() => indexBy(graph.edges), [graph]);
  const units = useMemo(() => indexBy(archive), [archive]);
  const path = useMemo(
    () => (paths ? pathBetween(graph.edges, pair[0], pair[1]) : []),
    [graph, pair, paths],
  );
  const pathNodes = paths ? through(pair[0], path) : [];
  useEffect(() => {
    if (!hosted)
      fetchJSON<typeof models>("/api/health")
        .then(setModels)
        .catch(() => setModels(null));
    return () => request.current?.abort();
  }, []);
  // Keep the answer, open passage and tour step intact on a network retry.
  useEffect(() => {
    const request = new AbortController();
    fetchJSON<Passage[]>("/archive.json", {
      signal: request.signal,
      priority: attempt ? "auto" : "low",
      cache: attempt ? "reload" : "default",
    })
      .then((data) => {
        if (request.signal.aborted) return;
        if (!Array.isArray(data) || data.length !== graph.units) fail(true);
        else load(data);
      })
      .catch(() => {
        if (!request.signal.aborted) fail(true);
      });
    return () => request.abort();
  }, [attempt, graph.units]);
  function retryArchive() {
    fail(false);
    retry((n) => n + 1);
  }
  useEffect(() => {
    openSource("");
    compare("");
    if (view !== "explorer") step(-1);
  }, [view]);
  useEffect(() => {
    try {
      localStorage.setItem(historyKey, JSON.stringify(history));
    } catch {
      /* Private browsing may disable storage. */
    }
  }, [history]);
  useEffect(() => {
    rail.current?.scrollTo(0, 0);
    if (
      (focus || question || paths) &&
      window.innerWidth <= 760 &&
      view === "explorer"
    ) {
      requestAnimationFrame(() =>
        rail.current?.scrollIntoView({ block: "start" }),
      );
    }
  }, [focus, question, paths, view, tour]);
  useEffect(() => {
    window.scrollTo(0, 0);
    main.current?.scrollTo(0, 0);
  }, [view]);
  function clear(keepResults = false) {
    if (!keepResults) current.current = null;
    markSource("");
    request.current?.abort();
    wait(false);
    setAnswer(null);
    setQuestion("");
    setError("");
    setFocus(null);
    setStack([]);
    setPaths(false);
    setValue("");
    if (window.innerWidth <= 760) main.current?.scrollTo(0, 0);
  }
  function route(v: View, resume = false) {
    if (v !== view) {
      navigate(v, resume ? "resume" : undefined);
    }
    openSource("");
    compare("");
  }
  function go(v: View, term = "") {
    if (v === "archive") setArchiveTerm(term);
    if (v === "explorer" && view === "explorer") {
      clear();
      resetMap((n) => n + 1);
    }
    route(v);
    if (v === view) step(-1);
  }
  function select(f: Focus) {
    step(-1);
    route("explorer", true);
    if (f && focus && f.id === focus.id && focus.kind === f.kind) return;
    if (f && focus) setStack((p) => [...p.slice(-9), focus]);
    if (!f) setStack([]);
    setFocus(f);
  }
  function back() {
    setFocus(stack.at(-1) ?? null);
    setStack(stack.slice(0, -1));
  }
  function togglePath(key?: string) {
    step(-1);
    const opening = !!key || !paths;
    clear();
    setPaths(opening);
    setSelecting(key ? "end" : "start");
    if (key) pick([key, key === "entry" ? "tank2" : "entry"]);
  }
  function chooseNode(id: string) {
    if (paths) {
      pick(selecting === "start" ? [id, pair[1]] : [pair[0], id]);
      setSelecting(selecting === "start" ? "end" : "start");
    } else select({ kind: "node", id });
  }
  async function ask(
    raw: string,
    method: Mode = mode,
    touring = false,
    live?: LiveResult,
  ) {
    const q = raw.trim();
    if (!q) return;
    if (!touring) step(-1);
    // Reopening the graph from Compare must keep the original stream alive.
    if (
      answer?.question === q &&
      answer.mode === method &&
      answer.synthesis?.status === "pending"
    ) {
      route("explorer", true);
      setFocus(null);
      setStack([]);
      return;
    }
    const controller = live?.controller ?? new AbortController();
    clear(true);
    const results = resultsFor(q);
    request.current = controller;
    route("explorer", true);
    changeMode(method);
    setQuestion(q);
    wait(true);
    let latest: Answer;
    let revealed = false;
    let scheduled = false;
    function show(data: Answer) {
      if (controller.signal.aborted || latest === data) return;
      latest = data;
      results.saved[method] = keepEvidence(data);
      if (revealed) {
        setAnswer(data);
        return;
      }
      if (scheduled) return;
      scheduled = true;
      function reveal() {
        if (controller.signal.aborted) return;
        revealed = true;
        setAnswer(latest);
        wait(false);
        save((previous) =>
          [
            { question: q, mode: method },
            ...previous.filter((v) => v.question !== q || v.mode !== method),
          ].slice(0, 20),
        );
      }
      // Only transition once, even if a summary arrives during the dissolve.
      if (touring && document.querySelector(".tour-stage[data-searching]"))
        changePage(reveal);
      else reveal();
    }
    if (live) {
      live.finish = show;
      show(live.preview);
      return;
    }
    try {
      show(
        results.saved[method] ??
          (await query(q, method, controller.signal, show)),
      );
    } catch (reason) {
      if (controller.signal.aborted) return;
      setError(
        reason instanceof DOMException && reason.name === "TimeoutError"
          ? "The search took too long. Try again or choose another method."
          : "The search service is unavailable. Try again in a moment. You can still browse the graph and source archive.",
      );
      wait(false);
      return;
    }
  }
  function tourTo(n: number) {
    route("explorer");
    // Keep the relationship behind the report. The next step can reveal
    // both records once the reader is closed, in the visitor's own time.
    if (n === 3 && tour === 2) {
      openSource("B7367", "7.5mm Hg");
      continueTour.current = true;
      return;
    }
    step(n);
    if (n === 0 || n === -1) {
      clear();
      resetMap((v) => v + 1);
    }
    if (n === 1) {
      if (
        answer?.question === tourQuestion &&
        answer.mode === "local" &&
        answer.blocks.some((b) => b.edge === "R112")
      )
        setFocus(null);
      else void ask(tourQuestion, "local", true);
    }
    if (n === 2 || n === 3) {
      if (pending) clear();
      setStack([]);
      setFocus({ kind: "edge", id: "R115" });
    }
    if (n === 4) {
      setStack([]);
      setFocus({
        kind: "group",
        id: graph.groups.find((g) => g.highlights.includes("R115"))!.id,
      });
    }
  }
  useLayoutEffect(() => {
    if (guided && view === "explorer") tourTo(0);
  }, [guided, view]);
  function endTour() {
    step(-1);
    document
      .querySelector<HTMLElement>(".tour-button")
      ?.focus({ preventScroll: true });
  }
  if (!view) return null;
  const activeTour = view === "explorer" && tour >= 0;
  return (
    <Mission.Provider
      value={{
        graph,
        nodes,
        edges,
        units,
        archive,
        retryArchive: missing ? retryArchive : undefined,
        openSource,
        activeSource,
        markSource,
        languageModel: models?.languageModel ?? null,
        draftModel: models?.draftModel ?? models?.languageModel ?? null,
        select,
        ask,
        go,
        compare,
      }}
    >
      <Header
        view={view}
        go={(target) => (target === "home" ? navigate(target) : go(target))}
        touring={activeTour}
        tour={
          activeTour
            ? () => changePage(endTour)
            : () =>
                view === "explorer"
                  ? changePage(() => tourTo(0))
                  : navigate("explorer", "tour")
        }
      />
      {missing && (
        <div className="service-error" role="alert">
          Source archive unavailable.{" "}
          <button onClick={retryArchive}>Retry archive</button>
        </div>
      )}
      {activeTour ? (
        <GuidedTour
          index={tour}
          go={tourTo}
          exit={endTour}
          answer={answer}
          pending={pending}
          error={error}
        />
      ) : view === "explorer" ? (
        <main className="workspace" ref={main}>
          {(focus || question || paths) && (
            <PanelLinks
              label={
                focus ? "View details" : question ? "View answer" : "View path"
              }
            />
          )}
          <aside className="rail" ref={rail} aria-label="Mission explorer">
            {(focus || question || paths) && (
              <h1 className="sr-only">Apollo 13 mission explorer</h1>
            )}
            {focus ? (
              <Inspector
                key={focus.id}
                focus={focus}
                back={back}
                startPath={togglePath}
                backLabel={
                  stack.length ? "Back" : answer ? "Back to answer" : "Explorer"
                }
              />
            ) : paths ? (
              <PathFinder
                start={pair[0]}
                end={pair[1]}
                change={(a, b) => pick([a, b])}
                path={path}
                close={() => togglePath()}
                selecting={selecting}
                setSelecting={setSelecting}
              />
            ) : (
              <Ask
                {...{
                  mode,
                  changeMode,
                  value,
                  setValue,
                  question,
                  answer,
                  history,
                  pending,
                  error,
                  clear: () => {
                    step(-1);
                    clear();
                  },
                }}
                clearHistory={() => save([])}
              />
            )}
          </aside>
          <GraphMap
            key={visit}
            focus={focus}
            answer={answer}
            paths={paths}
            togglePath={() => togglePath()}
            pathNodes={pathNodes}
            pathEdges={path.map((e) => e.id)}
            chooseNode={chooseNode}
          />
        </main>
      ) : view === "timeline" ? (
        <Timeline />
      ) : view === "archive" ? (
        <ArchivePage initialTerm={archiveTerm} />
      ) : view === "lab" ? (
        <IndexLab />
      ) : (
        <Guide intro={() => navigate("intro")} />
      )}
      {comparison && (
        <Compare
          results={comparison}
          currentAnswer={answer}
          openLive={(live) =>
            void ask(live.preview.question, live.preview.mode, false, live)
          }
          close={() => compare("")}
        />
      )}
      {reader && (
        <SourceReader
          uid={reader}
          highlight={highlight}
          change={setReader}
          close={() => {
            if (continueTour.current && tour === 2) step(3);
            openSource("");
          }}
        />
      )}
    </Mission.Provider>
  );
}
