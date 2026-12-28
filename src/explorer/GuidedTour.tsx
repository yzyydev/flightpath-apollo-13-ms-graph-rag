import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, RotateCcw } from "lucide-react";
import { DotIcon } from "../graph/GraphGlyph";
import { Starfield } from "../Starfield";
import { unique, useMission, type Answer } from "../model";
import { changePage, MissionLoader, useDelayed } from "../Motion";
import { Modal, Citation } from "../ui";
import { tourQuestion } from "./questions";
import "./tour.css";

const stops = [
  {
    title: tourQuestion,
    detail:
      "Three astronauts had to breathe in a lander built for two. Follow one search through NASA’s records.",
    action: "Ask the graph",
  },
  { title: "A makeshift air filter", detail: "", action: "Inspect a link" },
  {
    title: "Did the repair work?",
    detail:
      "Carbon dioxide pressure fell from 7.5 to about 0.1 mm Hg. Open the source to check the measurement.",
    action: "See the report",
  },
  {
    title: "Two records, one repair",
    detail:
      "Jack Swigert repeated the instructions over the radio. The Review Board later documented the result.",
    action: "View community",
  },
  {
    title: "Beyond the repair",
    detail:
      "GraphRAG groups connected people and events into communities. Jack Swigert links this repair to a last-minute crew change.",
    action: "Explore on my own",
  },
];

// Positions are art directed. Names, links, citations and membership come
// from the same index and Local search as the unrestricted Explorer.
type Layout = Record<string, [left: number, top: number]>;
const crew: Layout = {
  apollo: [50, 46],
  lovell: [20, 20],
  swigert: [82, 27],
  haise: [31, 78],
};
const repair: Layout = {
  tape: [12, 19],
  mailbox: [27, 68],
  filter: [66, 19],
  co2: [81, 68],
};
const outcome: Layout = { mailbox: [20, 39], co2: [80, 39], B7367: [50, 73] };
const compare: Layout = { mailbox: [50, 45], A5995: [20, 18], B7367: [78, 75] };
const community: Layout = {
  duke: [16, 12],
  mattingly: [48, 11],
  swigert: [82, 14],
  tape: [83, 47],
  mailbox: [49, 49],
  engineers: [15, 45],
  filter: [29, 80],
  co2: [71, 80],
};
const layouts = [crew, repair, outcome, compare, community];
const sourceNames: Record<string, string> = {
  A5995: "Crew radio",
  B7367: "Review Board",
};

function point(layout: Layout, id: string) {
  const [x, y] = layout[id];
  return { x: x * 7, y: y * 5.6 };
}

function Scene({
  index,
  answer,
  advance,
}: {
  index: number;
  answer: Answer | null;
  advance: () => void;
}) {
  const { graph, nodes, edges, select, openSource } = useMission();
  const [peek, inspect] = useState("");
  const layout = layouts[index];
  const group = graph.groups.find((g) => g.highlights.includes("R115"))!;
  const records = answer ? unique(answer.blocks.flatMap((b) => b.refs)) : [];
  const repairLinks =
    answer?.blocks.flatMap((b) => (b.edge ? [b.edge] : [])) ?? [];
  const edgeIds = [
    ["R1", "R2", "R3"],
    ["R113", "R112", "R115"].filter((id) => repairLinks.includes(id)),
    ["R115"],
    [],
    group.edges,
  ][index];
  const links = edgeIds
    .map((id) => edges[id])
    .filter((e) => e && layout[e.source] && layout[e.target]);
  const paths = links.map((e) => {
    const a = point(layout, e.source),
      b = point(layout, e.target);
    // Start the answer reveal on the tape, then fan out from the adapter.
    const [from, to] = index === 1 && e.id === "R113" ? [b, a] : [a, b];
    return {
      id: e.id,
      d: "M" + from.x + " " + from.y + " L" + to.x + " " + to.y,
    };
  });
  const sceneNodes = Object.keys(layout).filter((id) => {
    if (index === 4) return group.nodes.includes(id);
    return (
      index !== 1 ||
      links.some((edge) => edge.source === id || edge.target === id)
    );
  });
  for (const id of sceneNodes.filter((key) => sourceNames[key])) {
    const start =
      index === 2 ? { x: 350, y: 39 * 5.6 } : point(layout, "mailbox");
    const { x, y } = point(layout, id);
    paths.push({ id, d: "M" + start.x + " " + start.y + " L" + x + " " + y });
  }

  return (
    <div
      className="story-diagram"
      role="group"
      aria-label={
        [
          "The Apollo 13 crew",
          "Links in the Local answer",
          "How the mailbox reduced carbon dioxide",
          "The two source records",
          group.title,
        ][index]
      }
    >
      <svg viewBox="0 0 700 560" className="story-wires" aria-hidden="true">
        {index === 0 && (
          <g className="orbit-traces" transform="translate(350 257.6)">
            <circle r="175" />
            <circle r="236" strokeDasharray="1 9" />
          </g>
        )}
        {paths.map(({ id, d }, i) => (
          <g
            key={index + id}
            style={{ "--order": i } as CSSProperties}
            data-link={id}
            className={sourceNames[id] ? "story-wire to-record" : "story-wire"}
          >
            <path className="link-rest" d={d} pathLength={1} />
            <path className="link-light" d={d} pathLength={1} />
          </g>
        ))}
      </svg>
      {sceneNodes.map((id, i) => {
        const source = sourceNames[id];
        const node = nodes[id];
        const [left, top] = layout[id];
        const number = records.indexOf(id) + 1;
        return (
          <button
            type="button"
            className={
              "story-node" +
              (id === "apollo" ? " insignia" : "") +
              (source ? " story-citation" : "")
            }
            style={
              {
                left: left + "%",
                top: top + "%",
                "--order": i,
              } as CSSProperties
            }
            key={id}
            data-node={id}
            data-citation={number || undefined}
            aria-label={source ? undefined : "About " + node.name}
            aria-haspopup="dialog"
            onClick={() =>
              source
                ? openSource(id, id === "B7367" ? "7.5mm Hg" : "form an arch")
                : inspect(id)
            }
          >
            <span
              className="story-core"
              aria-hidden={source ? undefined : true}
            >
              {source ? (
                <b>{number || id}</b>
              ) : (
                <svg viewBox="-50 -50 100 100">
                  <DotIcon node={node} r={id === "apollo" ? 35 : 44} large />
                </svg>
              )}
            </span>
            <span className="story-name">{source || node.name}</span>
            {source && <span className="sr-only"> · Open source {id}</span>}
          </button>
        );
      })}
      {index === 2 && (
        <span className="story-verb">
          {edges.R115.relation}
          <ArrowRight size={16} />
        </span>
      )}
      {index === 1 && links.some((e) => e.id === "R115") && (
        <button
          className="story-verb"
          onClick={advance}
          aria-label="Inspect the reduced link"
        >
          {edges.R115.relation}
          <ArrowUpRight size={14} />
        </button>
      )}
      {peek && (
        <Modal
          title={nodes[peek].name}
          onClose={() => inspect("")}
          className="tour-peek"
        >
          <div className="scroll-dialog">
            <p>
              {nodes[peek].description} <Citation uid={nodes[peek].refs[0]} />
            </p>
            <button
              className="text-button"
              onClick={() => select({ kind: "node", id: peek })}
            >
              Explore this entity <ArrowUpRight size={15} />
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

type TourProps = {
  index: number;
  answer: Answer | null;
  pending: boolean;
  error: string;
  go: (step: number) => void;
  exit: () => void;
};

export function GuidedTour({
  index,
  answer,
  pending,
  error,
  go,
  exit,
}: TourProps) {
  const page = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const showLoad = index === 1 && pending;
  const delayed = useDelayed(showLoad);
  // Keep the question and its graph in place during the real Local request.
  const scene = showLoad ? 0 : index;
  const current = stops[scene];
  const firstClaim = answer?.blocks.find((b) => b.edge === "R112");
  const unavailable = index === 1 && !pending && (error || !firstClaim);
  function next() {
    if (index === stops.length - 1) {
      changePage(() => {
        go(-1);
        exit();
      });
    } else go(index + 1);
  }
  useLayoutEffect(() => {
    page.current?.scrollTo(0, 0);
    title.current?.focus({ preventScroll: true });
  }, [index, showLoad]);
  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        document.querySelector("dialog[open],.nav-open")
      )
        return;
      event.stopPropagation();
      changePage(exit);
    }
    document.addEventListener("keydown", escape, true);
    return () => document.removeEventListener("keydown", escape, true);
  }, [exit]);
  return (
    <main
      className="tour-stage"
      ref={page}
      data-tour-step={scene + 1}
      data-searching={showLoad || undefined}
      data-synthesis={answer?.synthesis?.status}
    >
      <div className="tour-frame">
        <section className="tour-tip" aria-label="Guided tour">
          <div className="tour-meter micro">
            <div className="tour-ticks" aria-hidden="true">
              {stops.map((s, i) => (
                <i key={s.title} className={i <= scene ? "lit" : ""} />
              ))}
            </div>
            Guided tour · {scene + 1} / {stops.length}
          </div>
          <div className="tour-copy" key={scene}>
            <h1 ref={title} tabIndex={-1}>
              {unavailable ? "Search unavailable" : current.title}
            </h1>
            {unavailable ? (
              <p role="alert">
                Try again, or continue with the original mission records.
              </p>
            ) : (
              <p>
                {delayed
                  ? "You can keep waiting or go straight to the evidence."
                  : scene === 1
                    ? firstClaim?.text
                    : current.detail}
              </p>
            )}
          </div>
          <div className="tour-actions">
            {index > 0 && (
              <button
                className="lesson-back"
                onClick={() => go(index - 1)}
                aria-label="Back"
              >
                <ArrowLeft size={17} /> Back
              </button>
            )}
            {unavailable && (
              <button className="text-button" onClick={() => go(1)}>
                <RotateCcw size={14} /> Retry
              </button>
            )}
            {showLoad ? (
              <>
                <MissionLoader
                  compact
                  label={delayed ? "Still searching…" : "Searching the graph…"}
                />
                {delayed && (
                  <button className="text-button" onClick={next}>
                    Continue <ArrowRight size={16} />
                  </button>
                )}
              </>
            ) : (
              <button className="launch-cta" onClick={next}>
                {unavailable ? "Continue" : current.action}
                <ArrowRight size={18} />
              </button>
            )}
          </div>
        </section>
        <div className="tour-figure">
          <Starfield count={210} story />
          <Scene
            index={unavailable ? 0 : scene}
            answer={answer}
            advance={next}
          />
        </div>
      </div>
    </main>
  );
}
