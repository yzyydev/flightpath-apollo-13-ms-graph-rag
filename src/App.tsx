import { useEffect, useMemo, useRef, useState } from "react";
import { X, ArrowRight, ChevronLeft, Network, BookOpen } from "lucide-react";
import {
  Mission,
  fetchJSON,
  indexBy,
  modeKeys,
  query,
  type Answer,
  type Focus,
  type Graph,
  type Investigation,
  type Mode,
  type Passage,
  type View,
} from "./model";
import { Header } from "./Navigation";
import { GraphMap } from "./GraphMap";
import { pathBetween, through } from "./layout";
import { Ask } from "./Ask";
import { Inspector, PathFinder } from "./Details";
import { SourceReader } from "./ui";
import { Compare } from "./Compare";
import { Timeline } from "./Timeline";
import { ArchivePage } from "./ArchivePage";
import { IndexLab } from "./IndexLab";
import { Guide } from "./Guide";
import "./graph.css";
import "./pages.css";
import "./radio.css";
import "./lab.css";
import "./replay.css";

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
const stops = [
  [
    "Welcome to Flightpath",
    "Start with “How did duct tape save lives?” We’ll use Local search to follow the tape from a radio call to NASA’s accident report.",
    "Ask a question",
  ],
  [
    "Trace a rescue",
    "The bright lines connect the tape to the filter adapter. The numbers on the graph match citations in the answer.",
    "Inspect a link",
  ],
  [
    "Check the evidence",
    "This connection links the makeshift adapter to the drop in carbon dioxide. Open the first supporting passage to see the measured change.",
    "See the report",
  ],
  [
    "Compare records",
    "The report puts the repair at hour 93. Jack Swigert repeated the instructions at 90:38:31. The two records tell different parts of the story.",
    "View communities",
  ],
  [
    "From details to themes",
    "A community groups closely linked people and events. This one connects a crew change to the filter repair. Try Global search to compare themes.",
    "Start exploring",
  ],
];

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
  navigate: (view: View | "home" | "intro", startTour?: boolean) => void;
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
  const [languageModel, setModel] = useState<string | null>(null);
  const [highlight, setHighlight] = useState("");
  function openSource(uid: string, term = "") {
    markSource("");
    setReader(uid);
    setHighlight(term);
  }
  const [comparison, compare] = useState("");
  const [tour, step] = useState(-1);
  const tip = useRef<HTMLDivElement>(null);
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
    fetchJSON<{ languageModel: string | null }>("/api/health")
      .then((health) => setModel(health.languageModel))
      .catch(() => setModel(null));
    return () => request.current?.abort();
  }, []);
  // Keep the answer, open passage and tour step intact on a network retry.
  useEffect(() => {
    const request = new AbortController();
    fetchJSON<Passage[]>("/archive.json", {
      signal: request.signal,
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
  }, [focus, question, paths, view]);
  useEffect(() => {
    window.scrollTo(0, 0);
    main.current?.scrollTo(0, 0);
  }, [view]);
  function clear() {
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
    if (window.innerWidth <= 760) window.scrollTo(0, 0);
  }
  function route(v: View) {
    if (v !== view) {
      navigate(v);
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
    step(-1);
  }
  function select(f: Focus) {
    step(-1);
    route("explorer");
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
  async function ask(raw: string, method: Mode = mode, touring = false) {
    const q = raw.trim();
    if (!q) return;
    if (!touring) step(-1);
    const controller = new AbortController();
    clear();
    request.current = controller;
    route("explorer");
    changeMode(method);
    setQuestion(q);
    wait(true);
    try {
      const data = await query(q, method, controller.signal);
      if (!controller.signal.aborted) {
        setAnswer(data);
        save((previous) =>
          [
            { question: q, mode: method },
            ...previous.filter((v) => v.question !== q || v.mode !== method),
          ].slice(0, 20),
        );
      }
    } catch {
      if (!controller.signal.aborted)
        setError(
          "The search service is unavailable. Try again in a moment. You can still browse the graph and source archive.",
        );
    } finally {
      if (!controller.signal.aborted) wait(false);
    }
  }
  function tourTo(n: number) {
    route("explorer");
    step(n);
    if (n === 0 || n === -1) {
      clear();
      resetMap((v) => v + 1);
    }
    if (n === 1) void ask("How did duct tape save lives?", "local", true);
    if (n === 2) {
      setStack([]);
      setFocus({ kind: "edge", id: "R115" });
    }
    if (n === 3) openSource("B7367", "7.5mm Hg");
    if (n === 4) {
      setStack([]);
      setFocus({
        kind: "group",
        id: graph.groups.find((g) => g.highlights.includes("R115"))!.id,
      });
    }
  }
  useEffect(() => {
    if (guided && view === "explorer") tourTo(0);
  }, [guided, view]);
  function endTour() {
    step(-1);
    document
      .querySelector<HTMLElement>(".tour-button")
      ?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (tour < 0 || reader || view !== "explorer" || !tip.current) return;
    const frame = requestAnimationFrame(() => {
      rail.current?.scrollTo(0, 0);
      if (window.innerWidth <= 760)
        rail.current?.scrollIntoView({ block: "start" });
      tip.current?.focus({ preventScroll: true });
    });
    function escape(event: KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        document.querySelector("dialog[open],.popover,.wide-map")
      )
        return;
      event.stopPropagation();
      endTour();
    }
    document.addEventListener("keydown", escape, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", escape, true);
    };
  }, [tour, reader, view]);
  if (!view) return null;
  const activeTour = tour >= 0 && stops[tour];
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
        languageModel,
        select,
        ask,
        go,
        compare,
      }}
    >
      <Header
        view={view}
        go={(target) => (target === "home" ? navigate(target) : go(target))}
        tour={() =>
          view === "explorer" ? tourTo(0) : navigate("explorer", true)
        }
      />
      {missing && (
        <div className="service-error" role="alert">
          Source archive unavailable.{" "}
          <button onClick={retryArchive}>Retry archive</button>
        </div>
      )}
      {view === "explorer" ? (
        <main
          className="workspace"
          ref={main}
          data-tour-step={tour >= 0 ? tour + 1 : undefined}
        >
          {(focus || question || paths || activeTour) && (
            <PanelLinks
              label={
                focus
                  ? "View details"
                  : question
                    ? "View answer"
                    : paths
                      ? "View path"
                      : "View tour"
              }
            />
          )}
          <aside className="rail" ref={rail} aria-label="Mission explorer">
            {activeTour && !reader && (
              <div
                ref={tip}
                tabIndex={-1}
                className="tour-tip"
                role="region"
                aria-label="Guided tour"
                aria-describedby="tour-instruction"
              >
                <div className="row">
                  <span className="micro">
                    Guided tour · {tour + 1} / {stops.length}
                  </span>
                  <button
                    className="icon"
                    aria-label="End tour"
                    onClick={endTour}
                  >
                    <X size={16} />
                  </button>
                </div>
                <h2>{activeTour[0]}</h2>
                <p id="tour-instruction">
                  {tour === 1 && error
                    ? "Live search is unavailable. You can still inspect the reviewed connection and read the report."
                    : activeTour[1]}
                </p>
                <div className="row">
                  <button
                    className="back-button"
                    onClick={() => (tour === 0 ? endTour() : tourTo(tour - 1))}
                  >
                    {tour > 0 ? (
                      <>
                        <ChevronLeft size={14} /> Back
                      </>
                    ) : (
                      "Skip tour"
                    )}
                  </button>
                  <button
                    className="button primary"
                    disabled={pending}
                    onClick={() => {
                      if (tour === 4) {
                        tourTo(-1);
                        endTour();
                      } else tourTo(tour + 1);
                    }}
                  >
                    {activeTour[2]}
                    <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            )}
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
        <Compare question={comparison} close={() => compare("")} />
      )}
      {reader && (
        <SourceReader
          uid={reader}
          highlight={highlight}
          change={setReader}
          close={() => openSource("")}
        />
      )}
    </Mission.Provider>
  );
}
