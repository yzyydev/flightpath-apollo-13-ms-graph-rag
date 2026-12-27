import { EntityMark } from "./EntityMark";
import { useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Boxes,
  ChevronDown,
  ChevronLeft,
  FileText,
  GitCompareArrows,
  Network,
  Orbit,
  Quote,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import {
  github,
  microsoft,
  modeKeys,
  modes,
  useMission,
  type Mode,
} from "./model";
import { Citation, Marked } from "./ui";
import { Evaluation } from "./Evaluation";

const steps = [
  {
    name: "Passages",
    icon: FileText,
    title: "Start with a human problem",
    text: "The lander has three people breathing in a space built for two. Houston needs a way to use spare carbon dioxide filters from the command module. Read the radio call. What was the tape for?",
  },
  {
    name: "Connections",
    icon: Network,
    title: "Connect the pieces",
    text: "In the transcript, the crew calls it gray tape. In our question it’s duct tape. A reviewed graph gives those words one shared identity, or entity. Follow its links to see what the crew built and why.",
  },
  {
    name: "Communities",
    icon: Orbit,
    title: "Look for patterns",
    text: "GraphRAG uses an algorithm called Leiden to find groups of closely connected entities. The members of this group help explain how a last-minute crew change connects to the improvised filter.",
  },
  {
    name: "Retrieval",
    icon: Sparkles,
    title: "Ask the same question four ways",
    text: "Search can start from a passage, an entity, or a wider view of the mission. Compare what each method brings back, then open a citation. Can you find both the construction instructions and the measured result?",
  },
];
const lessons: Record<Mode, { question: string; detail: string }> = {
  basic: {
    question: "Who said “that roll of gray tape”?",
    detail:
      "Search the eight nearest text passages. Quotation marks narrow the excerpts to those exact words. A close passage can still miss the line.",
  },
  local: {
    question: "What caused the explosion?",
    detail:
      "Match the question to specific entities. Gather their neighbors, links, community reports and source passages.",
  },
  global: {
    question: "What were the main challenges of Apollo 13?",
    detail:
      "Read the top-level reports in batches. Collect relevant findings from each batch, then combine the strongest ones.",
  },
  drift: {
    question: "How did the astronauts get home?",
    detail:
      "Use reports to pose three follow-up questions. Run local searches for those questions and combine the evidence.",
  },
};
const ductTape = "How did duct tape save lives?";

function Example({ step }: { step: number }) {
  const { units, nodes, edges, graph, select, ask, compare, retryArchive } =
    useMission();
  const group = graph.groups.find(
    (g) => !g.level && g.nodes.includes("mailbox"),
  )!;
  if (!step)
    return (
      <div className="radio-example">
        <div className="row">
          <span className="micro">
            <Quote size={17} />
            Houston · 090:09:17
          </span>
          <Citation uid="A5934" />
        </div>
        <p>
          <Marked
            s={
              units.A5934?.rows?.[0][2] ??
              (retryArchive ? "Call unavailable." : "Loading call…")
            }
            term="gray tape"
          />
        </p>
      </div>
    );
  if (step === 1)
    return (
      <div className="link-example">
        {["R113", "R112", "R115"].map((key) => {
          const e = edges[key];
          const node = nodes[e.target];
          return (
            <button key={key} onClick={() => select({ kind: "edge", id: key })}>
              <span>
                <EntityMark type={nodes[e.source].type} />
                {nodes[e.source].name}
              </span>
              <small>
                {e.relation}
                <ArrowRight size={14} />
              </small>
              <span>
                <EntityMark type={node.type} />
                {node.name}
              </span>
            </button>
          );
        })}
        <small>Open a link to read the passages supporting it.</small>
      </div>
    );
  if (step === 2)
    return (
      <div className="group-example">
        <span className="micro">
          Community {group.id} · {group.nodes.length} entities
        </span>
        <h3>{group.title}</h3>
        <div className="chips">
          {group.nodes.map((k) => (
            <button key={k} onClick={() => select({ kind: "node", id: k })}>
              <EntityMark type={nodes[k].type} />
              {nodes[k].name}
            </button>
          ))}
        </div>
        <button
          className="text-button"
          onClick={() => select({ kind: "group", id: group.id })}
        >
          Read the community report <ArrowUpRight size={15} />
        </button>
      </div>
    );
  return (
    <div className="question-example">
      <div className="eyebrow">
        <Sparkles size={16} />
        Your question
      </div>
      <h3>{ductTape}</h3>
      <div className="event-actions">
        <button className="button primary" onClick={() => compare(ductTape)}>
          <GitCompareArrows size={16} />
          Compare methods
        </button>
        <button className="text-button" onClick={() => ask(ductTape, "local")}>
          Open in explorer <ArrowUpRight size={14} />
        </button>
      </div>
    </div>
  );
}

export function Guide({ intro }: { intro: () => void }) {
  const { graph, ask, compare, go } = useMission();
  const [step, choose] = useState(0);
  const stats = [
    [graph.units.toLocaleString("en-US"), "Passages"],
    [graph.nodes.length, "Entities"],
    [graph.edges.length, "Relationships"],
    [graph.groups.length, "Reports"],
  ];
  return (
    <main className="page-scroll">
      <div className="page-content guide">
        <div className="guide-hero surface">
          <span className="eyebrow">
            <BookOpen size={16} /> Microsoft GraphRAG {graph.version}
          </span>
          <h1>How GraphRAG works</h1>
          <p>
            A radio call tells you what Houston asked for. A later report tells
            you if it worked. GraphRAG connects those records through the
            people, equipment and events they share.
          </p>
          <div className="guide-stats">
            {stats.map(([value, name]) => (
              <div key={name}>
                <b>{value}</b>
                <small>{name}</small>
              </div>
            ))}
          </div>
          <button className="text-button replay-intro" onClick={intro}>
            <RotateCcw size={15} /> Replay introduction
          </button>
        </div>
        <section className="lesson">
          <h2>Follow a roll of tape</h2>
          <div className="surface lesson-wrap">
            <div className="lesson-tabs">
              {steps.map(({ name, icon: Icon }, i) => (
                <button
                  key={i}
                  aria-pressed={i === step}
                  onClick={() => choose(i)}
                >
                  <Icon size={16} />
                  <span>0{i + 1}</span> {name}
                </button>
              ))}
            </div>
            <div key={step} className="lesson-stage">
              <div className="lesson-info">
                <div className="micro">
                  Step {step + 1} of {steps.length}
                </div>
                <h3>{steps[step].title}</h3>
                <p>{steps[step].text}</p>
                <div className="event-actions">
                  <button
                    className="icon"
                    aria-label="Previous step"
                    disabled={!step}
                    onClick={() => choose(step - 1)}
                  >
                    <ChevronLeft size={17} />
                  </button>
                  <button
                    className="text-button"
                    onClick={() => choose((step + 1) % steps.length)}
                  >
                    {step === 3 ? "Start over" : steps[step + 1].name}
                    <ArrowRight size={15} />
                  </button>
                </div>
              </div>
              <div className="example">
                <Example step={step} />
              </div>
            </div>
          </div>
        </section>
        <section className="method-guide">
          <h2>Choose a search method</h2>
          <div className="method-cards">
            {modeKeys.map((m) => {
              const Icon = modes[m].icon;
              const q = lessons[m].question;
              return (
                <article className="surface" key={m}>
                  <h3>
                    <Icon size={19} />
                    {modes[m].title} search
                  </h3>
                  <p>{lessons[m].detail}</p>
                  <div className="row">
                    <button onClick={() => ask(q, m)}>
                      {q} <ArrowUpRight size={15} />
                    </button>
                    <button
                      className="icon"
                      title="Compare all methods"
                      aria-label={"Compare all methods for " + q}
                      onClick={() => compare(q)}
                    >
                      <GitCompareArrows size={16} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
        <Evaluation />
        <section className="guide-faq">
          <h2>Inside this demo</h2>
          <details open>
            <summary>
              What does Microsoft GraphRAG do here?
              <ChevronDown size={17} />
            </summary>
            <p>
              GraphRAG is short for graph-based retrieval-augmented generation.
              A search gathers evidence before a model writes an answer. We use
              Microsoft’s Bring Your Own Graph workflow to cluster{" "}
              {graph.nodes.length} reviewed entities into{" "}
              {graph.groups.filter((g) => !g.level).length} communities and{" "}
              {graph.groups.filter((g) => g.level).length} subcommunities. We
              supply the links, weights and report text. Microsoft’s Basic,
              Local, Global and DRIFT engines build the search context and run
              the queries.
            </p>
          </details>
          <details>
            <summary>
              Could a computer find these links on its own?
              <ChevronDown size={17} />
            </summary>
            <p>
              Try Microsoft’s FastGraphRAG extractor in the Index lab. The same
              radio traffic produced 32,760 phrase pairs when split by
              transmission and 82,358 when grouped into passages. Open the calls
              behind a pair to see why sharing a passage can be misleading.
            </p>
            <button className="text-button" onClick={() => go("lab")}>
              Explore both indexes <ArrowRight size={15} />
            </button>
          </details>
          <details>
            <summary>
              How are answers written?
              <ChevronDown size={17} />
            </summary>
            <p>
              Flightpath runs on a local server. MiniLM converts text to
              numerical vectors so related meanings can match. A vocabulary of
              mission terms helps rank graph results. In place of a hosted
              generative model, a deterministic adapter selects sentences from
              retrieved, reviewed facts or quotes from the archive. Open “How
              this answer was found” to inspect the search. If there is no close
              graph match, the app tries Basic search. It can miss relevant
              facts or select a related passage that doesn’t answer your
              question. When you start the optional local Qwen3 service, “Draft
              with Qwen3” rewrites the selected passages in a separate panel.
              You can check the generated text against every input and source.
            </p>
          </details>
          <details>
            <summary>
              What do the map symbols mean?
              <ChevronDown size={17} />
            </summary>
            <p>
              Circles represent people, squares spacecraft, hexagons systems,
              diamonds events and triangles places. The largest icons mark
              landmarks. The small dots attached by thin lines open cited
              sources. Each shared passage appears once, near one of its
              entities. When an answer follows a link, the numbered markers
              match its citations. Use “Fit graph” to see the whole network or
              “Focus selection” to zoom back in. The layout is hand-positioned.
              A line represents a documented relationship. A shortest path can
              run either way along a link and does not prove causation.
            </p>
          </details>
          <details>
            <summary>
              What is historical and what is illustrative?
              <ChevronDown size={17} />
            </summary>
            <p>
              The evidence comes from NASA’s air-to-ground transcript, a partial
              independent transcription of the flight director loop, and
              chapters 3–5 of the Review Board report. NASA supplied the
              photographs. The lunar scene on the overview is an AI
              illustration. The flight diagram shows an approximate route. The
              telemetry chart uses an educational reconstruction. These visuals
              are excluded from search. This project has no affiliation with
              NASA or Microsoft.
            </p>
          </details>
          <details>
            <summary>
              Where do my questions go?
              <ChevronDown size={17} />
            </summary>
            <p>
              Questions are sent to the server running this demo. All searches
              use local data and models. The 20 most recent successful searches
              are kept in this browser. You can clear them using the history
              button beside “Ask the graph”.
            </p>
          </details>
          <div className="resources">
            <a
              className="button secondary"
              href={microsoft}
              target="_blank"
              rel="noreferrer"
            >
              Microsoft GraphRAG <ArrowUpRight size={14} />
            </a>
            <a
              className="button secondary"
              href={github + "/blob/main/docs/research.md"}
              target="_blank"
              rel="noreferrer"
            >
              <Boxes size={16} />
              Research notes <ArrowUpRight size={14} />
            </a>
            <a
              className="button secondary"
              href={github + "/blob/main/data/README.md"}
              target="_blank"
              rel="noreferrer"
            >
              Source credits <ArrowUpRight size={14} />
            </a>
            <a className="button secondary" href="/graph.json" download>
              <ArrowDownToLine size={16} />
              Download graph
            </a>
          </div>
        </section>
      </div>
    </main>
  );
}
