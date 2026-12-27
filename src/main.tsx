import { useEffect, useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { fetchJSON, type Graph } from "./model";
import { destinations, screenUrl, type Page, type Screen } from "./Navigation";
import { Overview, Introduction } from "./Launch";
import "./style.css";
import "./panels.css";
import "./navigation.css";
import "./launch.css";
import "./contrast.css";

type Bundle = { app: typeof import("./App").default; graph: Graph };
const visitKey = "flightpath-introduction-v1";
function visited() {
  try {
    return localStorage.getItem(visitKey) === "seen";
  } catch {
    return false;
  }
}
function current(seen: boolean): Screen {
  const key = location.hash.slice(1);
  if (key === "intro" || key === "intro/2" || key === "intro/3") return key;
  if (key === "explorer" && !seen) return "intro";
  return Object.hasOwn(destinations, key) ? (key as Page) : "home";
}

function Flightpath() {
  const [seen, setSeen] = useState(visited);
  const [screen, setScreen] = useState<Screen>(() => current(seen));
  const [bundle, load] = useState<Bundle>();
  const [failed, fail] = useState(false);
  const [guided, guide] = useState(false);
  const inIntro =
    screen === "intro" || screen === "intro/2" || screen === "intro/3";
  const view = screen === "home" || inIntro ? null : screen;
  useEffect(() => {
    function pop() {
      guide(false);
      setScreen(current(seen));
    }
    window.addEventListener("hashchange", pop);
    return () => window.removeEventListener("hashchange", pop);
  }, [seen]);
  useEffect(() => {
    if (!view || bundle || failed) return;
    const controller = new AbortController();
    Promise.all([
      import("./App"),
      fetchJSON<Graph>("/graph.json", { signal: controller.signal }),
    ])
      .then(([mod, graph]) => {
        if (!controller.signal.aborted) load({ app: mod.default, graph });
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [view, bundle, failed]);
  useLayoutEffect(() => {
    if (screen === "intro" && location.hash === "#explorer") {
      history.replaceState(null, "", screenUrl("intro"));
    }
    const title = inIntro
      ? "Introduction " + (screen === "intro" ? "1" : screen.at(-1)) + " of 3"
      : screen === "home"
        ? "Apollo 13"
        : destinations[screen];
    document.title =
      title +
      " · Flightpath" +
      (screen === "home" ? " — Microsoft GraphRAG" : "");
    window.scrollTo(0, 0);
    const heading = document.querySelector<HTMLElement>("main h1");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }, [screen, bundle, failed]);

  function route(target: Screen, replace = false) {
    const url = screenUrl(target);
    if (replace) history.replaceState(null, "", url);
    else if (target !== screen) history.pushState(null, "", url);
    setScreen(target);
    if (target === "home") fail(false);
  }
  function go(target: Screen, startTour = false) {
    guide(startTour);
    route(target === "explorer" && !seen ? "intro" : target);
  }
  function enter(startTour = guided) {
    try {
      localStorage.setItem(visitKey, "seen");
    } catch {
      /* Storage is optional. */
    }
    setSeen(true);
    guide(startTour);
    route("explorer", true);
  }
  return (
    <>
      {screen === "home" && <Overview go={go} seen={seen} />}
      {inIntro && (
        <Introduction
          step={screen === "intro" ? 1 : screen === "intro/2" ? 2 : 3}
          home={() => go("home")}
          change={(n) =>
            route(n === 1 ? "intro" : n === 2 ? "intro/2" : "intro/3", true)
          }
          enter={enter}
        />
      )}
      {view &&
        !bundle &&
        (failed ? (
          <main className="boot-error">
            <h1>Mission data unavailable</h1>
            <p>Check your connection and try again.</p>
            <button className="button primary" onClick={() => fail(false)}>
              Retry
            </button>
            <button className="text-button" onClick={() => go("home")}>
              Back to overview
            </button>
          </main>
        ) : (
          <main className="boot-error" role="main">
            <p role="status">Loading mission records…</p>
          </main>
        ))}
      {bundle && (
        <bundle.app
          graph={bundle.graph}
          view={view}
          navigate={go}
          guided={guided}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Flightpath />);
