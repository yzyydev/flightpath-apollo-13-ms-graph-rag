import { useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  CirclePlay,
  FileText,
  Plus,
  Radio,
} from "lucide-react";
import { Brand, Header, type Screen } from "./Navigation";
import { EntityShape, RepairMark } from "./EntityMark";
import { Modal } from "./ui";
import { microsoft, sources } from "./model";
import film from "../docs/flightpath.mp4?url";
import captions from "../docs/flightpath.vtt?url";
import transcript from "../docs/flightpath.vtt?raw";
import orbit from "./lunar-orbit.webp";
import preview from "./lunar-orbit.webp?w=240&quality=60&inline&format=webp";
import smallerOrbits from "./lunar-orbit.webp?w=640;960&format=webp&quality=84&as=srcset";

const modules = {
  Odyssey: {
    type: "Command module",
    detail:
      "The crew shut down Odyssey to save its batteries. They returned to the capsule for its heat shield on reentry.",
  },
  Aquarius: {
    type: "Lunar module",
    detail:
      "Built to land two astronauts on the Moon, Aquarius became a lifeboat for three. It supplied oxygen, power and propulsion.",
  },
} as const;

type Module = keyof typeof modules;

function Spacecraft() {
  const [detail, show] = useState<Module>();
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      <div className="orbit-art">
        <div
          className="orbit-photo"
          style={{ backgroundImage: "url(" + preview + ")" }}
        >
          <img
            src={orbit}
            data-ready={loaded || undefined}
            onLoad={() => setLoaded(true)}
            onError={() => setLoaded(false)}
            srcSet={smallerOrbits + ", " + orbit + " 1536w"}
            sizes="(max-width: 559px) 127vw, (max-width: 1100px) and (max-height: 560px) 68vw, (max-width: 760px) min(127vw, 95vh), (max-width: 1100px) and (max-aspect-ratio: 9/10) 95vh, 77vw"
            width="1536"
            height="1024"
            fetchPriority="high"
            alt="Illustration of the docked Apollo 13 spacecraft above the Moon."
          />
        </div>
        <svg
          className="leaders"
          viewBox="0 0 1536 1024"
          fill="none"
          stroke="white"
          aria-hidden="true"
        >
          <path pathLength={1} d="M985 281 864 107H752" />
          <path pathLength={1} d="M1204 363l-112 191h-111" />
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
            How did three astronauts get home? Explore NASA’s records with{" "}
            <strong>Microsoft GraphRAG</strong>.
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
  enter: (guided: boolean) => void;
  skip: () => void;
  guided: boolean;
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
          className="intro-route"
          pathLength={1}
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
            [79, 164, "Gray tape", "system", "tape"],
            [246, 204, "The mailbox", "event", "mailbox"],
            [399, 89, "Carbon dioxide", "system", "co2"],
          ] as const
        ).map(([x, y, label, type, id]) => (
          <g
            className="intro-node"
            key={label}
            transform={"translate(" + x + " " + y + ")"}
          >
            <EntityShape type={type} r={38} large />
            <RepairMark id={id} />
            <text y={70}>{label}</text>
          </g>
        ))}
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
        “When we’re through, run a piece of <strong>tape</strong> from the sides
        across the top of that to anchor to the other side.”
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
      <h2>How did duct tape save lives?</h2>
      <p>
        The crew taped together an adapter for spare air filters. Carbon dioxide
        levels fell.
      </p>
      <button
        className="sample-citation source-link"
        aria-expanded={open}
        aria-controls="sample-report"
        aria-description="Apollo 13 Review Board report"
        onClick={() => reveal(!open)}
      >
        <span>1</span> {open ? "Hide source" : "Open source"}{" "}
        <ChevronRight size={15} />
      </button>
      <div id="sample-report" hidden={!open}>
        <div className="micro">
          <FileText size={15} />
          Review Board · B7367
        </div>
        <blockquote>
          “…carbon dioxide partial pressure in the LM dropped rapidly…”
        </blockquote>
      </div>
    </section>
  );
}

export function Introduction({
  step,
  home,
  change,
  enter,
  guided,
  skip,
}: IntroProps) {
  return (
    <div className="launch-page">
      <header className="intro-header">
        <Brand home={home} />
        <button className="skip-intro" onClick={skip}>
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
                events in a graph. It follows those links to answer questions
                across documents.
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
                We linked 15,143 radio calls to NASA’s accident report. Follow
                the tape the crew used to build a filter adapter nicknamed the
                “mailbox.”
              </p>
            </>
          ) : (
            <>
              <h1>Follow the evidence</h1>
              <p>
                {guided ? "Start with a guided search. " : "Ask a question. "}
                Pick a shape to explore it, a line to follow a link or a number
                to read the source.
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
              <button className="launch-cta" onClick={() => enter(guided)}>
                Open Explorer
                <ArrowRight size={18} />
              </button>
              <button className="tour-link" onClick={() => enter(!guided)}>
                {guided ? "Explore on my own" : "Start guided tour"}
              </button>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
