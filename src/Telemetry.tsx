import { useEffect, useState } from "react";
import { Activity, ExternalLink } from "lucide-react";
import { clock, fetchJSON, seconds } from "./model";
import { Citation } from "./ui";

const plots = [
  {
    name: "Oxygen tanks",
    series: ["Tank 1", "Tank 2"],
    cols: [1, 2],
    unit: "psia",
    max: 1100,
    until: 201366,
    info: "Watch tank 2 rise past 1,000 psia. Both channels briefly show zero at the telemetry loss. Those zeros do not mean both tanks emptied.",
  },
  {
    name: "Main buses",
    series: ["Bus A", "Bus B"],
    cols: [3, 4],
    unit: "V",
    max: 32,
    until: 201856,
    info: "The buses distribute electricity. The traces diverge as the emergency unfolds. Main bus B falls to roughly four volts.",
  },
  {
    name: "Fuel cells",
    series: ["Cell 1", "Cell 2", "Cell 3"],
    cols: [5, 6, 7],
    unit: "A",
    max: 60,
    until: 201856,
    info: "The fuel cells supply power by combining hydrogen and oxygen. Cell 2 carries a larger share as the other currents decline.",
  },
];
const colors = ["#69b0ff", "#ff8151", "#49ddba"];
const loss = seconds("055:54:54");
type Reading = (number | null)[];
export function Telemetry() {
  const [all, load] = useState<Reading[]>([]);
  const [error, fail] = useState(false);
  const [index, choose] = useState(0);
  const [time, select] = useState(loss);
  useEffect(() => {
    fetchJSON<Reading[]>("/telemetry.json")
      .then(load)
      .catch(() => fail(true));
  }, []);
  const plot = plots[index];
  const points = all.filter(
    (row) => row[0]! <= plot.until && plot.cols.some((c) => row[c] !== null),
  );
  const from = points[0]?.[0] ?? 201180;
  const to = points.at(-1)?.[0] ?? plot.until;
  const x = (t: number) => (100 * (t - from)) / (to - from);
  const y = (v: number) => 100 * (1 - v / plot.max);
  const nearest = points.reduce(
    (best, row, i) =>
      Math.abs(time - row[0]!) < Math.abs(time - points[best][0]!) ? i : best,
    0,
  );
  const sample = points[nearest];
  return (
    <section className="telemetry surface">
      <div className="telemetry-head">
        <h2>
          <Activity size={20} />
          Inside the failure
        </h2>
        <div className="tab-buttons">
          {plots.map((p, i) => (
            <button
              key={p.name}
              aria-pressed={i === index}
              onClick={() => {
                choose(i);
                select(i ? 201400 : loss);
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>
      <p>
        {plot.info} <Citation uid={index ? "A2197" : "B4621"} />
      </p>
      {sample ? (
        <>
          <div className="sample-row">
            <time>{clock(sample[0]!)} GET</time>
            {plot.cols.map((c, i) => (
              <span key={c}>
                <i className="dot" style={{ background: colors[i] }} />
                {plot.series[i]}{" "}
                <b>{sample[c] === null ? "—" : sample[c] + " " + plot.unit}</b>
              </span>
            ))}
          </div>
          <div
            className="chart"
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              select(
                Math.round(
                  from + ((e.clientX - box.x) / box.width) * (to - from),
                ),
              );
            }}
            onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              select(
                Math.round(
                  from + ((e.clientX - box.x) / box.width) * (to - from),
                ),
              );
            }}
          >
            {[0, 1, 2, 3, 4].map((t) => (
              <div key={t} className="ruler" style={{ bottom: t * 25 + "%" }}>
                <span>{(t * plot.max) / 4}</span>
              </div>
            ))}
            <svg
              preserveAspectRatio="none"
              viewBox="0 0 100 100"
              width="100%"
              height="100%"
              aria-hidden="true"
            >
              {plot.cols.map((col, i) => {
                // Show observations at their real times, never connecting over missing data.
                return (
                  <g
                    key={col}
                    stroke={colors[i]}
                    strokeLinecap="round"
                    fill="none"
                  >
                    {points.map((row, j) => {
                      const value = row[col],
                        t = row[0]!,
                        prev = points[j - 1];
                      if (value === null) return null;
                      const joins =
                        prev &&
                        prev[col] !== null &&
                        t - prev[0]! <= (index ? 15 : 2);
                      return (
                        <path
                          key={t}
                          d={
                            "M" +
                            x(t) +
                            "," +
                            y(value) +
                            "L" +
                            (joins
                              ? x(prev[0]!) + "," + y(prev[col]!)
                              : x(t) + "," + y(value))
                          }
                          vectorEffect="non-scaling-stroke"
                          strokeWidth={joins ? 2 : 4}
                        />
                      );
                    })}
                  </g>
                );
              })}
            </svg>
            <div className="loss" style={{ left: x(loss) + "%" }}>
              <span>Signal loss</span>
            </div>
            <div className="probe" style={{ left: x(sample[0]!) + "%" }}>
              {plot.cols.map(
                (c, i) =>
                  sample[c] !== null && (
                    <i
                      key={c}
                      style={{
                        top: y(sample[c]!) + "%",
                        background: colors[i],
                      }}
                    />
                  ),
              )}
            </div>
            <div className="axis">
              {[0, 0.25, 0.5, 0.75, 1].map((n) => (
                <span key={n}>{clock(Math.round(from + (to - from) * n))}</span>
              ))}
            </div>
          </div>
          <input
            aria-label="Telemetry sample"
            type="range"
            min={0}
            max={points.length - 1}
            aria-valuetext={clock(sample[0]!)}
            value={nearest}
            onChange={(e) => select(points[+e.target.value][0]!)}
          />
          <div className="row chart-note">
            <span>
              Move across the chart or drag the slider. Gaps indicate missing
              readings.{" "}
              <a href="/telemetry.json" download>
                Get all {all.length} samples
              </a>
              .
            </span>
            <a
              target="_blank"
              rel="noreferrer"
              href="https://github.com/issa-tseng/apollo13rt/blob/84173fdcd83fab47f4be482737776cd11f69f0b5/guide/tm.csv"
            >
              Educational reconstruction · CC0 <ExternalLink size={12} />
            </a>
          </div>
        </>
      ) : (
        <p>{error ? "Readings could not be loaded." : "Loading readings…"}</p>
      )}
    </section>
  );
}
