import { reduceMotion } from "../Motion";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Activity,
  List,
  Pause,
  Play,
  Radio,
  Sparkles,
  Zap,
} from "lucide-react";
import { events } from "./events";
import { Starfield } from "../Starfield";
import { seconds, speakers, useMission } from "../model";
import { Citation, Modal } from "../ui";
import { Telemetry } from "./Telemetry";
import { RadioSearch } from "./RadioSearch";

const accident = events.findIndex((e) => e.node === "accident");
const flyby = seconds("077:28:00");
const duration = seconds(events.at(-1)!.time);
const day = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
function RoutePlot({ elapsed }: { elapsed: number }) {
  const progress =
    elapsed <= flyby
      ? elapsed / flyby / 2
      : 0.5 + (elapsed - flyby) / (duration - flyby) / 2;
  const target = 0.19 + progress * (Math.PI * 2 - 0.38);
  const [angle, show] = useState(target);
  const position = useRef(target);
  useLayoutEffect(() => {
    // Interpolate the angle instead of cutting across the Moon on long hops.
    const from = position.current;
    if (from === target) return;
    const start = performance.now();
    const length = Math.min(680, 250 + Math.abs(target - from) * 95);
    let frame: number;
    function tick(now: number) {
      const t = reduceMotion()
        ? 1
        : Math.min(1, Math.max(0, (now - start) / length));
      position.current =
        t === 1 ? target : target + (from - target) * (1 - t) ** 3;
      show(position.current);
      if (t < 1) frame = requestAnimationFrame(tick);
    }
    tick(start);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  const tx = 348 - 297 * Math.cos(angle),
    ty = 106 - 71 * Math.sin(angle);
  const draw = (angle: number) =>
    "M" +
    (348 - 297 * Math.cos(0.19)) +
    " " +
    (106 - 71 * Math.sin(0.19)) +
    "A297 71 0 " +
    (angle - 0.19 > Math.PI ? 1 : 0) +
    " 1 " +
    (348 - 297 * Math.cos(angle)) +
    " " +
    (106 - 71 * Math.sin(angle));
  return (
    <svg
      className="flight-diagram"
      viewBox="0 0 700 216"
      role="img"
      aria-label="Schematic route from Earth around the Moon and back"
    >
      <defs>
        <radialGradient id="earth" cx=".28" cy=".2" r=".8">
          <stop stopColor="#a9a9a9" />
          <stop offset=".6" stopColor="#505050" />
          <stop offset=".96" stopColor="#161616" />
          <stop offset="1" stopColor="#525252" />
        </radialGradient>
        <radialGradient id="moon" cx=".2" cy=".19" r=".8">
          <stop stopColor="#f7f7f7" />
          <stop offset=".54" stopColor="#a1a1a1" />
          <stop offset="1" stopColor="#333333" />
        </radialGradient>
        <clipPath id="globe">
          <circle cx="92" cy="106" r="52" />
        </clipPath>
        <radialGradient id="halo">
          <stop stopColor="#888888" stopOpacity=".4" />
          <stop offset="1" stopColor="#686868" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="92" cy="106" r="101" fill="url(#halo)" />
      <circle
        cx="92"
        cy="106"
        r="66"
        fill="none"
        stroke="#eee"
        opacity=".17"
        strokeDasharray="2 4"
      />
      <circle cx="92" cy="106" r="52" fill="url(#earth)" stroke="#b9b9b9" />
      <g clipPath="url(#globe)" fill="#ededed">
        <path
          d="M37 68 L78 54 112 57 112 62 90 67 83 77 92 79 96 87 85 80 72 92 67 105 74 111 80 111 89 105 100 108 108 114 121 116 111 128 107 130 102 140 89 148 90 156 85 152 81 133 74 124 72 118 75 114 67 109 62 99 53 94 48 78 Z"
          opacity=".66"
        />
        <path d="M111 77 l18 -8 19 14 -13 2 -16 8 -8 -3 -4 -6z" opacity=".47" />
        <path
          d="M39 85 Q64 48 150 80 Q92 62 39 85 M30 128 Q58 139 106 120 Q57 145 30 134 M38 92 Q64 69 102 93 Q76 81 39 98"
          fill="#fff"
          opacity=".52"
        />
      </g>
      <circle
        cx="597"
        cy="106"
        r="42"
        stroke="#ffffff26"
        strokeDasharray="2 4"
        fill="none"
      />
      <circle cx="597" cy="106" r="27" fill="url(#moon)" />
      {[
        [590, 98, 8],
        [604, 92, 4],
        [579, 106, 3],
        [592, 116, 5],
        [609, 113, 8],
        [583, 89, 2],
      ].map(([x, y, r]) => (
        <circle key={x} cx={x} cy={y} r={r} fill="#111" opacity=".18" />
      ))}
      <path
        d={draw(Math.PI * 2 - 0.19)}
        fill="none"
        stroke="#bfbfbf"
        strokeOpacity=".57"
        strokeWidth="1.5"
        strokeDasharray="4 5"
      />
      <path
        className="route-trail"
        pathLength={1}
        d={draw(angle)}
        fill="none"
        stroke="var(--action)"
        strokeWidth="2"
      />
      <g transform={"translate(" + tx + "," + ty + ")"}>
        <circle r="17" fill="#ffffff25" />
        <circle r="9" stroke="#fff" strokeOpacity=".65" fill="#00000080" />
        <circle r="5" fill="#fff" stroke="#111" strokeWidth="1.8" />
      </g>
      <g
        fill="#cfcfcf"
        textAnchor="middle"
        fontFamily="var(--mono)"
        fontSize="12"
        letterSpacing="2"
      >
        <text x="92" y="188">
          EARTH
        </text>
        <text x="597" y="166">
          MOON
        </text>
      </g>
    </svg>
  );
}

export function Timeline() {
  const [current, update] = useState(accident);
  const [playing, play] = useState(false);
  const [panel, setPanel] = useState<"radio" | "list" | "telemetry" | null>(
    null,
  );
  function openPanel(name: NonNullable<typeof panel>) {
    play(false);
    setPanel(name);
  }
  function closePanel() {
    setPanel(null);
  }
  const { units, select, nodes, ask } = useMission();
  const list = useRef<HTMLDivElement>(null);
  const event = events[current];
  const elapsed = seconds(event.time);
  const quote =
    event.quote &&
    units[event.quote[0]]?.rows?.find((r) => r[0] === event.quote![1]);
  const last = events.length - 1;
  const phase =
    elapsed < seconds("002:35:46")
      ? "Departure"
      : current < accident
        ? "Outbound"
        : elapsed < seconds("061:30:00")
          ? "Emergency"
          : elapsed < flyby
            ? "Free return"
            : current === last
              ? "Recovery"
              : elapsed >= seconds("138:02:00")
                ? "Reentry"
                : "Homeward";
  useEffect(() => {
    const active = list.current?.querySelector<HTMLButtonElement>(
      "[aria-current=step]",
    );
    if (active && list.current) {
      const el = list.current;
      el.scrollTo(
        0,
        active.offsetTop - el.clientHeight / 2 + active.offsetHeight / 2,
      );
    }
  }, [current, panel]);
  useEffect(() => {
    if (!playing) return;
    if (current === last) {
      play(false);
      return;
    }
    const id = setTimeout(() => {
      if (document.querySelector("dialog[open]")) play(false);
      else update(current + 1);
    }, 7500);
    return () => clearTimeout(id);
  }, [current, playing, last]);
  function jump(idx: number) {
    play(false);
    closePanel();
    update(idx);
  }
  function toggle() {
    if (!playing && current === last) update(0);
    play(!playing);
  }
  const playLabel = playing
    ? "Pause"
    : current === last
      ? "Replay"
      : "Play timeline";
  return (
    <main className="page-scroll">
      <div className="page-content time-page">
        <div className="page-title row">
          <h1>Mission timeline</h1>
          <div className="page-actions">
            <button
              className="button secondary"
              onClick={() => openPanel("radio")}
              aria-haspopup="dialog"
            >
              <Radio size={16} /> Radio search
            </button>
            <button
              className="button secondary"
              onClick={() => openPanel("telemetry")}
              aria-haspopup="dialog"
            >
              <Activity size={16} /> Telemetry
            </button>
          </div>
        </div>
        <div className="journey surface">
          <Starfield count={280} />
          <div className="journey-top">
            <div className="flight-clock">
              <div className="eyebrow">{phase}</div>
              <time>
                {event.approximate ? "≈ " : ""}
                {event.time}
              </time>
              <p>Ground elapsed time</p>
              <span>
                {day.format(Date.UTC(1970, 3, 11, 14, 13, elapsed))} · EST
              </span>
            </div>
            <div className="route">
              <RoutePlot elapsed={elapsed} />
              <small>Approximate route</small>
            </div>
          </div>
          <div className="time-scrub">
            <button
              className="button primary play-timeline"
              onClick={toggle}
              aria-label={playLabel}
              title={playLabel}
            >
              {playing ? (
                <Pause size={15} fill="currentColor" />
              ) : (
                <Play size={14} fill="currentColor" />
              )}
              <span>{playLabel}</span>
            </button>
            <button
              className="icon"
              aria-label="Previous event"
              disabled={!current}
              onClick={() => jump(current - 1)}
            >
              <ChevronLeft size={20} />
            </button>
            <div className="slider">
              <div className="ticks" aria-hidden="true">
                {events.map((e, i) => (
                  <i
                    key={e.time}
                    className={
                      i === current ? "current" : i < current ? "past" : ""
                    }
                  />
                ))}
              </div>
              <input
                type="range"
                min="0"
                max={last}
                value={current}
                aria-label="Mission event"
                aria-valuetext={event.time + " " + event.title}
                onChange={(e) => jump(+e.target.value)}
              />
            </div>
            <button
              className="icon"
              aria-label="Next event"
              disabled={current === last}
              onClick={() => jump(current + 1)}
            >
              <ChevronRight size={20} />
            </button>
            <small>
              {current + 1} / {events.length}
            </small>
          </div>
        </div>
        <div className="mission-log">
          <div className="event-heading">
            <h2>{event.title}</h2>
            <button
              className="text-button"
              aria-haspopup="dialog"
              onClick={() => openPanel("list")}
            >
              <List size={16} /> All events
            </button>
          </div>
          <article
            className="event-detail"
            aria-live={playing ? "off" : "polite"}
            aria-label={event.title}
          >
            {/* Keep the live region and controls mounted as the story changes. */}
            <Fragment key={current}>
              <p>
                {event.story}{" "}
                {event.refs.map((r) => (
                  <Citation key={r} uid={r} />
                ))}
              </p>
              {quote && (
                <blockquote>
                  <div className="micro">
                    <Radio size={14} />
                    {speakers[quote[1]] ?? quote[1]} · {quote[0]}
                  </div>
                  <p>
                    “
                    {quote[2].length > 165
                      ? quote[2].slice(0, 165).replace(/\s+\S*$/, "") + "…"
                      : quote[2]}
                    ” <Citation uid={event.quote![0]} />
                  </p>
                </blockquote>
              )}
            </Fragment>
            <div className="event-actions">
              <button
                className="button secondary"
                onClick={() => select({ kind: "node", id: event.node })}
              >
                Explore {nodes[event.node].name}
                <ArrowUpRight size={15} />
              </button>
              <button
                className="text-button"
                onClick={() => ask(event.question, "local")}
              >
                <Sparkles size={16} />
                {event.question}
              </button>
            </div>
          </article>
        </div>
      </div>
      {panel === "radio" && (
        <RadioSearch initialTime={elapsed} close={closePanel} />
      )}
      {panel === "list" && (
        <Modal
          title="Mission events"
          className="event-picker"
          onClose={closePanel}
        >
          <div className="event-list" ref={list}>
            {events.map((e, i) => (
              <button
                key={e.time}
                onClick={() => jump(i)}
                aria-current={i === current ? "step" : undefined}
              >
                <time>{e.time}</time>
                <span>{e.title}</span>
                <ChevronRight size={15} />
              </button>
            ))}
          </div>
          {current !== accident && (
            <div className="dialog-actions">
              <button
                className="button secondary"
                onClick={() => jump(accident)}
              >
                <Zap size={15} /> Jump to accident
              </button>
            </div>
          )}
        </Modal>
      )}
      {panel === "telemetry" && (
        <Modal
          title="Accident telemetry"
          className="telemetry-dialog"
          onClose={closePanel}
        >
          <Telemetry />
        </Modal>
      )}
    </main>
  );
}
