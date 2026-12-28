import { EntityMark } from "../EntityMark";
import { useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Boxes,
  ChevronDown,
  ChevronLeft,
  GitCompareArrows,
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
} from "../model";
import { Citation, Marked } from "../ui";
import { Evaluation } from "./Evaluation";
import {
  methodQuestions,
  tourQuestion as ductTape,
} from "../explorer/questions";

const topics = ["Example", "Methods", "Evaluation", "About"] as const;
const steps = [
  {
    name: "Passages",
    title: "Why did they need tape?",
    text: "Three astronauts shared a lander built for two. Start with Houston’s instructions for a makeshift air filter.",
  },
  {
    name: "Connections",
    title: "Two names, one object",
    text: "We linked “gray tape” and “duct tape” to the same entity. Open a connection to check the evidence.",
  },
  {
    name: "Communities",
    title: "Find the bigger story",
    text: "GraphRAG groups closely linked entities into communities. This one connects a last-minute crew change to the repair.",
  },
  {
    name: "Retrieval",
    title: "Did the repair work?",
    text: "Compare four searches. Which finds both the crew’s instructions and the measured drop in carbon dioxide?",
  },
];
const lessons: Record<Mode, { question: string; detail: string }> = {
  basic: {
    question: methodQuestions.basic,
    detail:
      "Find similar passages. Put a phrase in quotes to look for those exact words.",
  },
  local: {
    question: methodQuestions.local,
    detail:
      "Start with an entity and follow its connections to reports and passages.",
  },
  global: {
    question: methodQuestions.global,
    detail: "Combine findings from community reports for a mission-wide view.",
  },
  drift: {
    question: methodQuestions.drift,
    detail:
      "Use reports to ask follow-up questions, then run local searches for each.",
  },
};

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
              units.A5934?.rows?.[0][2].replace(
                /, the two LCGs[\s\S]*$/,
                "…",
              ) ?? (retryArchive ? "Call unavailable." : "Loading call…")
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
  const stepLabel = useRef<HTMLDivElement>(null);
  function showStep(next: number) {
    choose(next);
    requestAnimationFrame(() =>
      stepLabel.current?.scrollIntoView({ block: "nearest" }),
    );
  }
  const [topic, setTopic] = useState<(typeof topics)[number]>("Example");
  const stats = [
    [graph.units.toLocaleString("en-US"), "Passages"],
    [graph.nodes.length, "Entities"],
    [graph.edges.length, "Relationships"],
    [graph.groups.length, "Reports"],
  ];
  return (
    <main className="page-scroll">
      <div className="page-content guide">
        <div className="page-title row guide-hero">
          <h1>How GraphRAG works</h1>
          <button className="text-button replay-intro" onClick={intro}>
            <RotateCcw size={15} /> Replay introduction
          </button>
        </div>
        <div className="lesson-tabs" role="group" aria-label="Guide topics">
          {topics.map((name) => (
            <button
              key={name}
              onClick={() => setTopic(name)}
              aria-pressed={name === topic}
            >
              {name}
            </button>
          ))}
        </div>
        {topic === "Example" && (
          <section className="lesson" aria-label="Follow a roll of tape">
            <div className="lesson-stage">
              <div className="lesson-info">
                <div className="micro" aria-live="polite" ref={stepLabel}>
                  Step {step + 1} of {steps.length} · {steps[step].name}
                </div>
                <h2>{steps[step].title}</h2>
                <p>{steps[step].text}</p>
              </div>
              <div className="example">
                <Example step={step} />
              </div>
              <div className="event-actions">
                <button
                  className="icon"
                  aria-label="Previous step"
                  disabled={!step}
                  onClick={() => showStep(step - 1)}
                >
                  <ChevronLeft size={17} />
                </button>
                <button
                  className="button secondary"
                  onClick={() => showStep((step + 1) % steps.length)}
                >
                  {step === 3 ? "Start over" : steps[step + 1].name}
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>
          </section>
        )}
        {topic === "Methods" && (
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
        )}
        {topic === "Evaluation" && <Evaluation />}
        {topic === "About" && (
          <section className="guide-faq">
            <div className="guide-stats surface">
              <span className="eyebrow">
                <BookOpen size={16} /> Microsoft GraphRAG {graph.version}
              </span>
              <h2>Inside this demo</h2>
              <dl>
                {stats.map(([value, name]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <details>
              <summary>
                What does Microsoft GraphRAG do here?
                <ChevronDown size={17} />
              </summary>
              <p>
                GraphRAG stands for graph-based retrieval-augmented generation.
                We supplied reviewed entities, links and reports. Microsoft’s
                Bring Your Own Graph workflow used Leiden clustering to find{" "}
                {graph.groups.filter((g) => !g.level).length} communities and{" "}
                {graph.groups.filter((g) => g.level).length} subcommunities. The
                Basic, Local, Global and DRIFT engines retrieve evidence.
              </p>
            </details>
            <details>
              <summary>
                Could a computer find these links on its own?
                <ChevronDown size={17} />
              </summary>
              <p>
                Yes. Microsoft’s FastGraphRAG found 32,760 phrase pairs in
                individual transmissions and 82,358 in grouped passages. Try a
                pair in Index lab to see how grouping affects the result.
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
                {graph.foundry
                  ? "Flightpath uses text-embedding-3-large to match questions to the archive. GPT-6.1 Luna summarizes the evidence returned by Microsoft GraphRAG. The summary can be wrong. Select View evidence to check it against the reviewed facts and transcripts."
                  : "MiniLM matches related meanings. Mission terms help rank the results. Flightpath selects sentences from retrieved facts or transcripts. If the graph has no close match, it tries Basic search. You can inspect the evidence and, on servers running Qwen3, compare an optional generated draft."}
              </p>
            </details>
            <details>
              <summary>
                What do the map symbols mean?
                <ChevronDown size={17} />
              </summary>
              <p>
                Circles represent people, squares spacecraft, hexagons systems,
                diamonds events and triangles places. Numbered dots match answer
                citations. Select a line to inspect its sources. The layout is
                hand-positioned. A path between two points can run either way
                and does not prove causation.
              </p>
            </details>
            <details>
              <summary>
                What is historical and what is illustrative?
                <ChevronDown size={17} />
              </summary>
              <p>
                Search covers NASA’s radio calls, a partial independent
                transcript of the flight director loop and chapters 3–5 of the
                Review Board report. The photos are from NASA. The overview uses
                an AI illustration. The flight path and telemetry are
                educational reconstructions. Flightpath is independent of NASA
                and Microsoft.
              </p>
            </details>
            <details>
              <summary>
                Where do my questions go?
                <ChevronDown size={17} />
              </summary>
              <p>
                {graph.foundry
                  ? "Explorer sends your question and retrieved evidence to Microsoft Foundry. Keep personal information out of searches. Radio and the Qwen3 audit run on the demo server."
                  : "This demo’s server runs the searches locally."}{" "}
                Your browser remembers the last 20 successful searches. Clear
                them from History beside “Ask the graph”.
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
                href={
                  github
                    ? github + "/blob/main/docs/research.md"
                    : "https://arxiv.org/abs/2404.16130"
                }
                target="_blank"
                rel="noreferrer"
              >
                <Boxes size={16} />
                {github ? "Research notes" : "GraphRAG paper"}{" "}
                <ArrowUpRight size={14} />
              </a>
              <a
                className="button secondary"
                href={
                  github ? github + "/blob/main/data/README.md" : "/#archive"
                }
                target="_blank"
                rel="noreferrer"
              >
                {github ? "Source credits" : "Source archive"}{" "}
                <ArrowUpRight size={14} />
              </a>
              <a className="button secondary" href="/graph.json" download>
                <ArrowDownToLine size={16} />
                Download graph
              </a>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
