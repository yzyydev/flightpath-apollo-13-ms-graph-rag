import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Orbit,
  Pause,
  Play,
  Radio,
  Rocket,
  Sparkles,
  Zap,
} from "lucide-react";
import { events } from "./events";
import { stars } from "./layout";
import { seconds, speakers, useMission } from "./model";
import { Citation } from "./ui";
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
  const angle = 0.19 + progress * (Math.PI * 2 - 0.38);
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
          <stop stopColor="#80c2f2" />
          <stop offset=".6" stopColor="#245996" />
          <stop offset=".96" stopColor="#111f3c" />
          <stop offset="1" stopColor="#386394" />
        </radialGradient>
        <radialGradient id="moon" cx=".2" cy=".19" r=".8">
          <stop stopColor="#f4f3ea" />
          <stop offset=".54" stopColor="#a1a1a1" />
          <stop offset="1" stopColor="#303545" />
        </radialGradient>
        <clipPath id="globe">
          <circle cx="92" cy="106" r="52" />
        </clipPath>
        <radialGradient id="halo">
          <stop stopColor="#589edf" stopOpacity=".4" />
          <stop offset="1" stopColor="#437ad8" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="92" cy="106" r="101" fill="url(#halo)" />
      <circle
        cx="92"
        cy="106"
        r="66"
        fill="none"
        stroke="#90cfff"
        opacity=".17"
        strokeDasharray="2 4"
      />
      <circle cx="92" cy="106" r="52" fill="url(#earth)" stroke="#82b9df" />
      <g clipPath="url(#globe)" fill="#b0d7d9">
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
        <circle key={x} cx={x} cy={y} r={r} fill="#111622" opacity=".18" />
      ))}
      <path
        d={draw(Math.PI * 2 - 0.19)}
        fill="none"
        stroke="#b3bbce"
        strokeOpacity=".57"
        strokeWidth="1.5"
        strokeDasharray="4 5"
      />
      <path
        d={draw(angle)}
        fill="none"
        stroke="var(--orange)"
        strokeWidth="2"
      />
      <g transform={"translate(" + tx + "," + ty + ")"}>
        <circle r="17" fill="#ff804730" />
        <circle r="9" stroke="#ff966f" strokeOpacity=".65" fill="#ff764855" />
        <circle r="5" fill="#ff8458" stroke="#ffece6" strokeWidth="1.8" />
      </g>
      <g
        fill="#c1ccdc"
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
  const [radioOpen, setRadioOpen] = useState(false);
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
  }, [current]);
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
    update(idx);
  }
  function toggle() {
    if (!playing && current === last) update(0);
    play(!playing);
  }
  return (
    <main className="page-scroll">
      <div className="page-content time-page">
        <div className="page-title row">
          <div>
            <span className="eyebrow">
              <Orbit size={15} /> Apollo 13 · April 11–17, 1970
            </span>
            <h1>Mission timeline</h1>
          </div>
          <div className="page-actions">
            <button
              className="button secondary"
              onClick={() => {
                play(false);
                setRadioOpen(true);
              }}
            >
              <Radio size={16} />
              Radio search
            </button>
            <button className="button secondary" onClick={() => jump(accident)}>
              <Zap size={15} />
              Jump to accident
            </button>
            <button className="button primary" onClick={toggle}>
              {playing ? (
                <>
                  <Pause size={15} fill="currentColor" />
                  Pause
                </>
              ) : (
                <>
                  <Play size={14} fill="currentColor" />
                  {current === last ? "Replay" : "Play timeline"}
                </>
              )}
            </button>
          </div>
        </div>
        <div className="journey surface">
          <svg className="stars" width="100%" height="100%" aria-hidden="true">
            {stars.slice(0, 280).map((s, i) => (
              <circle
                key={i}
                cx={s.x + "%"}
                cy={s.y + "%"}
                r={s.r}
                fill="#ddd"
                opacity={s.opacity}
              />
            ))}
          </svg>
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
              <small>Illustrative route · approximate position</small>
            </div>
          </div>
          <div className="time-scrub">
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
        <section className="mission-log surface">
          <div className="event-list" ref={list} aria-label="Mission events">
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
          <article
            key={current}
            className="event-detail"
            aria-live={playing ? "off" : "polite"}
          >
            <span className="eyebrow">
              <Rocket size={15} />
              {phase} · Event {String(current + 1).padStart(2, "0")}
            </span>
            <h2>{event.title}</h2>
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
                  “{quote[2]}” <Citation uid={event.quote![0]} />
                </p>
              </blockquote>
            )}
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
        </section>
        <Telemetry />
      </div>
      {radioOpen && (
        <RadioSearch initialTime={elapsed} close={() => setRadioOpen(false)} />
      )}
    </main>
  );
}
