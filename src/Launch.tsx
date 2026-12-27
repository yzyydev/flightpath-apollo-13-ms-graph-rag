import { useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  CirclePlay,
  FileText,
  Headphones,
  Plus,
  Radio,
} from "lucide-react";
import { Brand, Header, type Screen } from "./Navigation";
import { EntityShape } from "./EntityMark";
import { Modal } from "./ui";
import { microsoft, sources } from "./model";
import film from "../docs/flightpath.mp4?url";
import captions from "../docs/flightpath.vtt?url";
import transcript from "../docs/flightpath.vtt?raw";
import orbit from "./lunar-orbit.webp";
import smallerOrbits from "./lunar-orbit.webp?w=640;960&format=webp&quality=84&as=srcset";

const modules = {
  Odyssey: {
    type: "Command module",
    detail:
      "The crew shut down Odyssey to save its batteries after the accident. They returned to the capsule for the last leg of the journey. Only Odyssey could shield them from the heat of reentry.",
  },
  Aquarius: {
    type: "Lunar module",
    detail:
      "Built to land two astronauts on the Moon, Aquarius became a lifeboat for three. It supplied oxygen, power and the engine burns that helped guide the crew home.",
  },
} as const;

type Module = keyof typeof modules;

function Spacecraft() {
  const [detail, show] = useState<Module>();
  return (
    <>
      <div className="orbit-art">
        <img
          src={orbit}
          srcSet={smallerOrbits + ", " + orbit + " 1536w"}
          sizes="(max-width: 559px) 127vw, (max-width: 1100px) and (max-height: 560px) 68vw, (max-width: 760px) min(127vw, 95vh), (max-width: 1100px) and (max-aspect-ratio: 9/10) 95vh, 77vw"
          width="1536"
          height="1024"
          fetchPriority="high"
          alt="Illustration of the docked Apollo 13 spacecraft above the Moon."
        />
        <svg
          className="leaders"
          viewBox="0 0 1536 1024"
          fill="none"
          stroke="white"
          aria-hidden="true"
        >
          <path d="M985 281 864 107H752M1204 363l-112 191h-111" />
          {[
            [985, 281],
            [1204, 363],
          ].map(([x, y]) => (
            <g key={x}>
              <circle cx={x} cy={y} r={13} fill="black" fillOpacity=".42" />
              <circle cx={x} cy={y} r={5} fill="white" />
            </g>
          ))}
        </svg>
        {(["Odyssey", "Aquarius"] as const).map((name) => (
          <button
            key={name}
            className={"craft-label label-" + name.toLowerCase()}
            aria-label={name}
            onClick={() => show(name)}
            aria-haspopup="dialog"
          >
            <span>{name}</span>
            <Plus size={12} />
          </button>
        ))}
      </div>
      {detail && (
        <Modal
          title={detail}
          className="craft-info"
          onClose={() => show(undefined)}
        >
          <div className="scroll-dialog">
            <span className="micro">{modules[detail].type}</span>
            <p>{modules[detail].detail}</p>
            <a
              className="source-link"
              href={sources.B.url}
              target="_blank"
              rel="noreferrer"
            >
              NASA Review Board report <ArrowUpRight size={15} />
            </a>
            <p className="note">
              The spacecraft illustration is AI-generated. It is an artistic
              interpretation of the docked modules.
            </p>
          </div>
        </Modal>
      )}
    </>
  );
}

// The bundled film is silent. Its WebVTT is also a readable, seekable
// transcript when playback is disabled or the browser lacks H.264 support.
const cues = transcript
  .trim()
  .split(/\r?\n\r?\n/)
  .slice(1)
  .map((block) => {
    const [stamp, ...lines] = block.split(/\r?\n/);
    const [start, end] = stamp.split(" --> ");
    const [h, m, s] = start.split(":").map(Number);
    return {
      time: start.slice(3, 8),
      seconds: 3600 * h + 60 * m + s,
      end: end.slice(3, 8),
      text: lines.join(" "),
    };
  });
const filmDuration = cues.at(-1)?.end.replace(/^0/, "");

function Walkthrough({ close }: { close: () => void }) {
  const player = useRef<HTMLVideoElement>(null);
  const [failed, fail] = useState(false);
  const [opened, open] = useState(false);
  const visible = opened || failed;
  return (
    <Modal title="Apollo 13 walkthrough" className="watch" onClose={close}>
      <div className="film-frame">
        {failed ? (
          <p role="status">
            Video unavailable. You can read the full walkthrough below.
          </p>
        ) : (
          <video
            ref={player}
            src={film}
            autoPlay
            controls
            muted
            playsInline
            onError={() => fail(true)}
            aria-label="Flightpath demo"
          >
            <track
              kind="captions"
              src={captions}
              srcLang="en"
              label="English"
            />
          </video>
        )}
        {!failed && (
          <button
            className="source-link"
            aria-expanded={visible}
            aria-controls="transcript"
            onClick={() => open(!opened)}
          >
            {visible ? "Hide transcript" : "Read the transcript"}
            <ChevronRight size={16} />
          </button>
        )}
        <ol
          id="transcript"
          hidden={!visible}
          aria-label="Walkthrough transcript"
        >
          {cues.map((c) => (
            <li key={c.time}>
              {failed ? (
                <span>{c.time}</span>
              ) : (
                <button
                  aria-label={"Jump to " + c.time}
                  onClick={() => {
                    const el = player.current;
                    if (!el) return;
                    el.currentTime = c.seconds;
                    el.scrollIntoView({ block: "nearest" });
                    el.focus({ preventScroll: true });
                    void el.play().catch(() => {
                      /* Native play remains available. */
                    });
                  }}
                >
                  {c.time}
                </button>
              )}
              <p>{c.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </Modal>
  );
}

export function Overview({
  go,
  seen,
}: {
  go: (target: Screen) => void;
  seen: boolean;
}) {
  const [watch, play] = useState(false);
  return (
    <div className="launch-page">
      <Header view="home" go={go} />
      <main className="launch">
        <Spacecraft />
        <div className="launch-copy">
          <div className="mission-date">April 11–17, 1970</div>
          <h1>Apollo 13</h1>
          <p>
            Explore the rescue through NASA’s radio calls and accident report,
            connected with <strong>Microsoft GraphRAG</strong>.
          </p>
          <div className="launch-actions">
            <button className="launch-cta" onClick={() => go("explorer")}>
              {seen ? "Open Explorer" : "Start exploring"}
              <ArrowRight size={19} />
            </button>
            <button
              className="watch-film"
              aria-haspopup="dialog"
              onClick={() => play(true)}
            >
              <CirclePlay size={23} strokeWidth={1.5} />
              Watch demo<span aria-hidden="true">{filmDuration}</span>
            </button>
          </div>
          <dl className="mission-stats" aria-label="Archive at a glance">
            <div>
              <dt>Passages</dt>
              <dd>2,545</dd>
            </div>
            <div>
              <dt>Entities</dt>
              <dd>65</dd>
            </div>
            <div>
              <dt>Connections</dt>
              <dd>144</dd>
            </div>
          </dl>
        </div>
      </main>
      {watch && <Walkthrough close={() => play(false)} />}
    </div>
  );
}

type Step = 1 | 2 | 3;
type IntroProps = {
  step: Step;
  home: () => void;
  change: (n: Step) => void;
  enter: (guided?: boolean) => void;
};

/** A small, labelled subgraph from the reviewed mission index. */
function ConnectionFigure() {
  return (
    <figure className="connection-figure">
      <svg
        viewBox="0 0 480 356"
        fill="none"
        aria-labelledby="sample-graph"
        role="img"
      >
        <title id="sample-graph">
          The crew assembled the mailbox with gray tape. It reduced carbon
          dioxide in the cabin.
        </title>
        <g stroke="currentColor" strokeWidth={1.1} className="context-links">
          <path d="M4 197 79 164 129 36 246 204 79 164 126 316 246 204 367 310 399 89 246 204 463 184 399 89 278 18" />
          <path d="M79 164 13 71M26 303 126 316M246 204 218 350M399 89 447 18" />
          {[
            [4, 197],
            [129, 36],
            [126, 316],
            [367, 310],
            [463, 184],
            [278, 18],
            [13, 71],
            [26, 303],
            [218, 350],
            [447, 18],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r={4} fill="currentColor" />
          ))}
        </g>
        <path
          d="M79 164 246 204 399 89"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <g fill="currentColor">
          <path d="M114 172l12-3-3 11zM367 113l-12 2 7 9z" />
        </g>
        <g className="relation-labels">
          <text transform="translate(166 164) rotate(13)">used</text>
          <text transform="translate(310 129) rotate(-37)">reduced</text>
        </g>
        {(
          [
            [79, 164, "Gray tape", "system"],
            [246, 204, "The mailbox", "event"],
            [399, 89, "Carbon dioxide", "system"],
          ] as const
        ).map(([x, y, label, type]) => (
          <g key={label} transform={"translate(" + x + " " + y + ")"}>
            <EntityShape type={type} r={38} large />
            <text y={70}>{label}</text>
          </g>
        ))}
        <g
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <g transform="translate(79 163)">
            <ellipse rx={16} ry={9} cy={-5} />
            <ellipse rx={7} ry={3.5} cy={-5} />
            <path d="M-16-5V6c0 12 32 12 32 0V-5M4 4l14 7v-9l-5-2" />
          </g>
          <path d="m246 186-16 9v18l16 9 16-9v-18zM230 195l16 9 16-9M246 204v18M238 190.5l16 9v8" />
          <g transform="translate(399 89)">
            <circle r="8" />
            <circle cx={-17} r={6} />
            <circle cx={17} r={6} />
            <path d="M-11 0h3m16 0h3" />
          </g>
        </g>
      </svg>
    </figure>
  );
}

function TranscriptFigure() {
  return (
    <figure className="record-figure">
      <figcaption className="micro">
        <Radio size={17} /> Air to ground <time>090:38:31</time>
      </figcaption>
      <blockquote>
        “Take a cue card, form an arch over the top, bringing it under the side
        here. When we’re through, run a piece of <strong>tape</strong> from the
        sides across the top of that to anchor to the other side.”
      </blockquote>
      <div className="row">
        <span>Jack Swigert</span>
        <span className="micro">A5995</span>
      </div>
    </figure>
  );
}

function CitationFigure() {
  const [open, reveal] = useState(false);
  return (
    <section
      className="record-figure sample-answer"
      aria-label="Example answer"
    >
      <div className="micro">
        <Headphones size={17} />
        Example question
      </div>
      <h2>How did duct tape save lives?</h2>
      <p>
        The crew used tape to build an adapter for spare air filters. Carbon
        dioxide levels in the lunar module then dropped sharply.{" "}
        <button
          className="sample-citation"
          aria-expanded={open}
          aria-controls="sample-report"
          aria-label="Citation 1, Review Board report"
          onClick={() => reveal(!open)}
        >
          1
        </button>
      </p>
      <button
        className="source-link"
        aria-expanded={open}
        aria-controls="sample-report"
        onClick={() => reveal(!open)}
      >
        {open ? (
          <>
            <Check size={16} /> Hide source
          </>
        ) : (
          <>
            Try opening citation 1 <ChevronRight size={15} />
          </>
        )}
      </button>
      <div id="sample-report" hidden={!open}>
        <div className="micro">
          <FileText size={15} />
          Review Board · B7367
        </div>
        <blockquote>
          “The crew made the modification at 93 hours, and carbon dioxide
          partial pressure in the LM dropped rapidly…”
        </blockquote>
      </div>
    </section>
  );
}

export function Introduction({ step, home, change, enter }: IntroProps) {
  return (
    <div className="launch-page">
      <header className="intro-header">
        <Brand home={home} />
        <button className="skip-intro" onClick={() => enter()}>
          Skip intro <ArrowRight size={16} />
        </button>
      </header>
      <main className="onboarding">
        <div className="intro-copy" key={step}>
          <div
            className="progress"
            aria-label={"Introduction, step " + step + " of 3"}
            role="group"
          >
            <span className="bars" aria-hidden="true">
              {[1, 2, 3].map((n) => (
                <i key={n} className={n <= step ? "filled" : ""} />
              ))}
            </span>
            <span>0{step} / 03</span>
          </div>
          {step === 1 ? (
            <>
              <h1>Meet Microsoft GraphRAG</h1>
              <p>
                Microsoft’s open-source project connects people, objects and
                events in a knowledge graph. When you ask a question, GraphRAG
                can follow those links to find evidence across different
                documents.
              </p>
              <a
                className="source-link"
                href={microsoft}
                target="_blank"
                rel="noreferrer"
              >
                Microsoft GraphRAG on GitHub <ArrowUpRight size={16} />
              </a>
            </>
          ) : step === 2 ? (
            <>
              <h1>Inside Apollo 13</h1>
              <p>
                How did three astronauts survive in a lander built for two? We
                indexed 15,143 radio transmissions and NASA’s accident report.
              </p>
              <p>
                GraphRAG groups the connections we checked into themes. One
                tells the story of an air filter adapter nicknamed the
                “mailbox.”
              </p>
            </>
          ) : (
            <>
              <h1>Follow the evidence</h1>
              <p>
                Ask a question. On the graph, select a shape to inspect a person
                or object, a line to explore a connection, or a number to read
                the source.
              </p>
              <p>
                You can also compare answers, rewind the mission or search the
                radio calls.
              </p>
            </>
          )}
        </div>
        <div key={"figure" + step} className="lesson-visual">
          {step === 1 ? (
            <ConnectionFigure />
          ) : step === 2 ? (
            <TranscriptFigure />
          ) : (
            <CitationFigure />
          )}
        </div>
        <div className="lesson-actions">
          <button
            className="lesson-back"
            onClick={() => (step === 1 ? home() : change(step === 2 ? 1 : 2))}
          >
            <ArrowLeft size={17} />
            Back
          </button>
          {step < 3 ? (
            <button
              className="launch-cta"
              onClick={() => change(step === 1 ? 2 : 3)}
            >
              Next
              <ArrowRight size={18} />
            </button>
          ) : (
            <>
              <button className="launch-cta" onClick={() => enter()}>
                Open Explorer
                <ArrowRight size={18} />
              </button>
              <button className="tour-link" onClick={() => enter(true)}>
                Start guided tour
              </button>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
