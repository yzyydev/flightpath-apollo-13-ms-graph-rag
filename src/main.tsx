import { loadGraph } from "./api";
import { useEffect, useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { preload } from "react-dom";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/react";
import { portraits } from "./portraits";
import { type Graph } from "./model";
import { destinations, screenUrl, type Page, type Screen } from "./Navigation";
import { Overview, Introduction } from "./Launch";
import { changePage, MissionLoader } from "./Motion";
import "./style.css";
import "./explorer/panels.css";
import "./navigation.css";
import "./launch.css";
import "./contrast.css";
import "./motion.css";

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
  const [intent, setIntent] = useState<"tour" | "resume">();
  const inIntro =
    screen === "intro" || screen === "intro/2" || screen === "intro/3";
  const view = screen === "home" || inIntro ? null : screen;
  useEffect(() => {
    function pop() {
      setIntent(undefined);
      setScreen(current(seen));
    }
    window.addEventListener("hashchange", pop);
    return () => window.removeEventListener("hashchange", pop);
  }, [seen]);
  useEffect(() => {
    if (!view || bundle || failed) return;
    const controller = new AbortController();
    // Load the scene's first landmark alongside the graph, before the
    // portraits and archive compete for bandwidth.
    if (view === "explorer") preload(portraits.apollo, { as: "image" });
    Promise.all([import("./App"), loadGraph(controller.signal)])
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
  function go(target: Screen, next?: "tour" | "resume") {
    changePage(() => {
      setIntent(next);
      route(target === "explorer" && !seen ? "intro" : target);
    });
  }
  function enter(startTour: boolean) {
    try {
      localStorage.setItem(visitKey, "seen");
    } catch {
      /* Storage is optional. */
    }
    changePage(() => {
      setSeen(true);
      setIntent(startTour ? "tour" : "resume");
      route("explorer", true);
    });
  }
  return (
    <>
      {screen === "home" && <Overview go={go} seen={seen} />}
      {inIntro && (
        <Introduction
          step={screen === "intro" ? 1 : screen === "intro/2" ? 2 : 3}
          home={() => go("home")}
          guided={intent === "tour" || (!seen && intent !== "resume")}
          skip={() => enter(intent === "tour")}
          change={(n) =>
            changePage(() =>
              route(n === 1 ? "intro" : n === 2 ? "intro/2" : "intro/3", true),
            )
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
            <MissionLoader label="Loading mission records…" />
          </main>
        ))}
      {bundle && (
        <bundle.app
          graph={bundle.graph}
          view={view}
          navigate={go}
          guided={intent === "tour"}
        />
      )}
      <Analytics />
      <SpeedInsights />
    </>
  );
}

// Choose each font once, before rendering the overview. Browsers can still
// change text metrics in the first few frames with font-display: optional.
async function prepareOverviewFonts() {
  if (current(false) !== "home" || !document.fonts) return;
  const sans = "580 16px Inter";
  const mono = '500 16px "IBM Plex Mono"';
  const { fonts, documentElement } = document;
  await Promise.race([
    Promise.allSettled([fonts.load(sans), fonts.load(mono)]),
    new Promise((resolve) => setTimeout(resolve, 80)),
  ]);
  if (!fonts.check(sans)) documentElement.classList.add("system-sans");
  if (!fonts.check(mono)) documentElement.classList.add("system-mono");
}

void prepareOverviewFonts().finally(() => {
  createRoot(document.getElementById("root")!).render(<Flightpath />);
});
