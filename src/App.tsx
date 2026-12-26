import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  FlaskConical,
  Library,
  Network,
  Play,
  X,
  Menu,
  ArrowRight,
  ChevronLeft,
} from "lucide-react";
import {
  Mission,
  fetchJSON,
  github,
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

const destinations = [
  { id: "explorer", icon: Network, label: "Explorer" },
  { id: "timeline", icon: CalendarClock, label: "Timeline" },
  { id: "archive", icon: Library, label: "Sources" },
  { id: "lab", icon: FlaskConical, label: "Index lab" },
  { id: "guide", icon: BookOpen, label: "How it works" },
] as const;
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
function currentView() {
  return (
    destinations.find((p) => p.id === window.location.hash.slice(1))?.id ??
    "explorer"
  );
}

function Header({
  view,
  go,
  tour,
}: {
  view: View;
  go: (view: View) => void;
  tour: () => void;
}) {
  const [open, menu] = useState(false);
  return (
    <header className="topbar">
      <button
        className="brand"
        onClick={() => {
          go("explorer");
          menu(false);
        }}
        aria-label="Flightpath home"
      >
        <img src="/mark.svg" width="38" height="38" alt="" />
        Flightpath
      </button>
      <nav aria-label="Main" className={open ? "nav-open" : ""}>
        {destinations.map(({ icon: Icon, label, id }) => (
          <button
            key={id}
            onClick={() => {
              go(id);
              menu(false);
            }}
            aria-current={view === id ? "page" : undefined}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </nav>
      <div className="header-end">
        <a
          className="repo-link"
          href={github}
          target="_blank"
          rel="noreferrer"
          aria-label="View source on GitHub"
        >
          <svg
            viewBox="0 0 16 16"
            height="19"
            width="19"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.49c-2.23.49-2.7-1.07-2.7-1.07-.36-.93-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.22.83 1.22.83.71 1.22 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.88.31-1.59.82-2.15-.08-.2-.35-1.02.08-2.12 0 0 .67-.21 2.2.82A7.6 7.6 0 0 1 8 3.74c.68 0 1.35.09 1.99.27 1.53-1.04 2.2-.82 2.2-.82.43 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.32c0 .21.15.46.55.38A8 8 0 0 0 8 0Z" />
          </svg>
          <ArrowUpRight size={13} />
        </a>
        <div className="header-divider" />
        <button
          className="tour-button"
          onClick={() => {
            menu(false);
            tour();
          }}
        >
          <Play size={14} fill="currentColor" />
          Guided tour
        </button>
        <button
          className="menu-toggle icon"
          aria-label="Menu"
          aria-expanded={open}
          onClick={() => menu(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  );
}

const stops = [
  [
    "Welcome to Flightpath",
    "Start with a question about Apollo 13. GraphRAG can connect things the crew said in flight with findings NASA published later.",
    "Ask a question",
  ],
  [
    "Trace a rescue",
    "The highlighted links explain the improvised carbon dioxide filter. Each numbered citation opens a source passage.",
    "Inspect a link",
  ],
  [
    "Check the evidence",
    "This connection links the makeshift adapter to the drop in carbon dioxide. Open the first supporting passage to see the measured change.",
    "See the report",
  ],
  [
    "Compare records",
    "The Review Board records the effect at hour 93. The crew’s radio transcript gives the instructions for that same workaround nearly three hours earlier.",
    "View communities",
  ],
  [
    "From details to themes",
    "Microsoft GraphRAG groups connected entities into communities. The report here collects the links behind one theme. Try Global search for a wider view.",
    "Start exploring",
  ],
];
export default function App({ graph }: { graph: Graph }) {
  const [archive, load] = useState<Passage[]>([]);
  const [archiveTerm, setArchiveTerm] = useState("");
  const [missing, fail] = useState(false);
  const [view, setView] = useState<View>(currentView);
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
    fetchJSON<Passage[]>("/archive.json")
      .then(load)
      .catch(() => fail(true));
    const update = () => {
      setView(currentView());
      step(-1);
      openSource("");
      compare("");
    };
    window.addEventListener("hashchange", update);
    return () => {
      window.removeEventListener("hashchange", update);
      request.current?.abort();
    };
  }, []);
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
      window.history.pushState(null, "", "#" + v);
      setView(v);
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
  async function ask(raw: string, method: Mode = mode) {
    const q = raw.trim();
    if (!q) return;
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
    if (n === 1) void ask("How did duct tape save lives?", "local");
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
  const activeTour = tour >= 0 && stops[tour];
  return (
    <Mission.Provider
      value={{
        graph,
        nodes,
        edges,
        units,
        archive,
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
      <Header view={view} go={go} tour={() => tourTo(0)} />
      {missing && (
        <div className="service-error" role="alert">
          Source archive unavailable.{" "}
          <button onClick={() => window.location.reload()}>Reload</button>
        </div>
      )}
      {view === "explorer" ? (
        <main className="workspace" ref={main}>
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
                  clear,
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
        <Guide />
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
      {activeTour && !reader && (
        <div className="tour-tip" role="region" aria-label="Guided tour">
          <div className="row">
            <span className="micro">
              Guided tour · {tour + 1} / {stops.length}
            </span>
            <button
              className="icon"
              aria-label="End tour"
              onClick={() => step(-1)}
            >
              <X size={16} />
            </button>
          </div>
          <h3>{activeTour[0]}</h3>
          <p>{activeTour[1]}</p>
          <div className="row">
            <button className="back-button" onClick={() => tourTo(tour - 1)}>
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
              onClick={() => tourTo(tour === 4 ? -1 : tour + 1)}
            >
              {activeTour[2]}
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      )}
    </Mission.Provider>
  );
}
